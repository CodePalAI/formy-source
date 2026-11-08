<?php

use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Data\SpreadsheetTarget;
use App\Jobs\Form\StoreFormSubmissionJob;
use App\Jobs\Integrations\DeliverSheetsItemRowsJob;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\SheetsSubmissionDelivery;
use App\Models\OAuthProvider;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;

/**
 * Recording, exactly once, that a response owes rows to a spreadsheet.
 *
 * A spreadsheet append has no idempotency key and cannot be undone. The
 * generic integration listener re-runs every integration from scratch on
 * retry, which is survivable when the result is a second email and is not when
 * the result is a second set of budget lines in someone's accounts — and
 * splitting one response into three rows makes a partial retry worse still.
 *
 * So the decision to deliver is made once, in the transaction that accepts the
 * response, and it is made only for a first completion. Everything in this file
 * exists to hold that line.
 */
function deliveryForm($test, $user, $workspace)
{
    $form = $test->createForm($user, $workspace);

    $form->update([
        'properties' => [
            ['id' => 'supplier', 'name' => 'ספק', 'type' => 'text'],
            [
                'id' => 'lines',
                'name' => 'סעיפים תקציביים',
                'type' => 'repeater',
                'repeater' => [
                    'fields' => [
                        ['id' => 'budget', 'name' => 'סעיף תקציבי', 'type' => 'text'],
                        ['id' => 'amount', 'name' => 'סכום', 'type' => 'number'],
                    ],
                ],
            ],
        ],
    ]);

    return $form->fresh();
}

function deliveryIntegration($form, OAuthProvider $provider, array $overrides = [], array $row = []): FormIntegration
{
    return FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create(array_merge([
            'integration_id' => 'google_sheets',
            'status' => FormIntegration::STATUS_ACTIVE,
            'data' => new SpreadsheetData(...array_merge([
                'url' => 'https://docs.google.com/spreadsheets/d/target',
                'spreadsheet_id' => 'target',
                'columns' => [],
                'sheet_id' => 7,
                'sheet_name' => 'פריטים',
                'mode' => 'new',
                'row_mode' => SpreadsheetTarget::ROW_MODE_ITEMS,
                'repeater_field_id' => 'lines',
            ], $overrides)),
        ], $row));
}

/** Runs a real submission through the job that owns the transaction. */
function submitWithLines($form, array $lines, array $extra = []): FormSubmission
{
    $job = new StoreFormSubmissionJob($form, array_merge([
        'supplier' => 'ספק לדוגמה',
        'lines' => $lines,
    ], $extra));

    $job->handle();

    return FormSubmission::query()->findOrFail($job->submissionId);
}

beforeEach(function () {
    Queue::fake();
});

it('records one delivery per response, sized to the entries', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = deliveryForm($this, $user, $workspace);
    $integration = deliveryIntegration($form, $provider);

    $submission = submitWithLines($form, [
        ['budget' => 'א', 'amount' => 100],
        ['budget' => 'ב', 'amount' => 100],
        ['budget' => 'ג', 'amount' => 100],
    ]);

    $delivery = SheetsSubmissionDelivery::query()->firstOrFail();

    expect($delivery->form_integration_id)->toBe($integration->id)
        ->and($delivery->form_submission_id)->toBe($submission->id)
        ->and($delivery->state)->toBe(SheetsSubmissionDelivery::STATE_PENDING)
        ->and($delivery->expected_rows)->toBe(3)
        ->and($delivery->response_ref)->toBe('R-' . $submission->id);

    Queue::assertPushed(
        DeliverSheetsItemRowsJob::class,
        fn ($job) => $job->deliveryId === (int) $delivery->getKey(),
    );
});

it('still gives a response with no entries one row, so it cannot vanish', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = deliveryForm($this, $user, $workspace);
    deliveryIntegration($form, $provider);

    // Writing nothing would make the response invisible in the only place its
    // owner is looking, and they would find out from a total that came out
    // short rather than from anything pointing at the response itself.
    submitWithLines($form, []);

    expect(SheetsSubmissionDelivery::query()->firstOrFail()->expected_rows)->toBe(1);
});

it('freezes the answers as first completed', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = deliveryForm($this, $user, $workspace);
    deliveryIntegration($form, $provider);

    submitWithLines($form, [['budget' => 'א', 'amount' => 100]]);

    $payload = SheetsSubmissionDelivery::query()->firstOrFail()->payload;

    expect($payload['answers']['supplier'])->toBe('ספק לדוגמה')
        ->and($payload['answers']['lines'])->toHaveCount(1)
        ->and($payload['answers']['lines'][0]['amount'])->toBe(100);
});

it('enrols a partial first completed after an item connection was created', function () {
    try {
        $this->travelTo(now()->startOfSecond());
        $user = $this->actingAsBusinessUser();
        $form = deliveryForm($this, $user, $this->createUserWorkspace($user));
        $form->update(['enable_partial_submissions' => true]);
        expect($form->enable_partial_submissions)->toBeTrue()
            ->and($form->hasFeature('partial_submissions'))->toBeTrue();
        $provider = OAuthProvider::factory()->for($user)->create();
        $partial = submitWithLines($form, [['amount' => 10]], ['is_partial' => true]);

        expect($partial->status)->toBe(FormSubmission::STATUS_PARTIAL)
            ->and($partial->completed_at)->toBeNull()
            ->and(SheetsSubmissionDelivery::query()->count())->toBe(0);
        expect(Str::isUuid($partial->public_id))->toBeTrue()
            ->and($partial->submission_revision)->toBeGreaterThan(0);

        $this->travel(1)->minutes();
        $integration = deliveryIntegration($form, $provider);
        $this->travel(1)->minutes();
        $submission = submitWithLines($form, [['amount' => 100], ['amount' => 200]], [
            'submission_id' => $partial->public_id,
            'expected_form_revision' => $form->definition_revision,
            'expected_submission_revision' => $partial->submission_revision,
        ]);

        $delivery = SheetsSubmissionDelivery::query()->sole();

        expect($submission->id)->toBe($partial->id)
            ->and($submission->status)->toBe(FormSubmission::STATUS_COMPLETED)
            ->and($submission->created_at->eq($partial->created_at))->toBeTrue()
            ->and($submission->created_at->lt($integration->created_at))->toBeTrue()
            ->and($submission->completed_at->gt($integration->created_at))->toBeTrue()
            ->and($delivery->form_integration_id)->toBe($integration->id)
            ->and($delivery->form_submission_id)->toBe($submission->id)
            ->and($delivery->state)->toBe(SheetsSubmissionDelivery::STATE_PENDING)
            ->and($delivery->expected_rows)->toBe(2)
            ->and(array_column($delivery->payload['answers']['lines'], 'amount'))->toBe([100, 200]);
        Queue::assertPushed(DeliverSheetsItemRowsJob::class, 1);
    } finally {
        $this->travelBack();
    }
});

it('does not enrol an already completed response into an item connection added before its edit', function (bool $legacy) {
    try {
        $this->travelTo(now()->startOfSecond());
        $user = $this->actingAsUser();
        $form = deliveryForm($this, $user, $this->createUserWorkspace($user));
        $provider = OAuthProvider::factory()->for($user)->create();
        if ($legacy) {
            $submission = $form->submissions()->create([
                'data' => ['supplier' => 'ספק לדוגמה', 'lines' => [['amount' => 100]]],
                'status' => FormSubmission::STATUS_COMPLETED,
                'completed_at' => null,
            ])->refresh();
            expect($submission->completed_at)->toBeNull();
        } else {
            $submission = submitWithLines($form, [['amount' => 100]]);
            expect($submission->completed_at)->not->toBeNull();
        }
        $completedAt = $submission->completed_at;

        $this->travel(1)->minutes();
        $integration = deliveryIntegration($form, $provider);
        $this->travel(1)->minutes();
        $form->refresh();
        $submission->refresh()->setRelation('form', $form);
        $edit = StoreFormSubmissionJob::forOwner(
            $user,
            $submission,
            $form->definition_revision,
            $submission->submission_revision,
            array_replace($submission->data, ['lines' => [['amount' => 200]]]),
        );
        $edit->handle();
        $submission->refresh();

        expect($submission->completed_at?->toDateTimeString())->toBe($completedAt?->toDateTimeString())
            ->and($submission->updated_at->gt($integration->created_at))->toBeTrue()
            ->and($submission->data['lines'][0]['amount'])->toBe(200)
            ->and(SheetsSubmissionDelivery::query()->count())->toBe(0);
        Queue::assertNotPushed(DeliverSheetsItemRowsJob::class);
    } finally {
        $this->travelBack();
    }
})->with([
    'first-completion timestamp' => false,
    'legacy completed response' => true,
]);

it('does not enrol a response a second time when it is edited', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = deliveryForm($this, $user, $workspace);
    deliveryIntegration($form, $provider);

    $submission = submitWithLines($form, [['budget' => 'א', 'amount' => 100]]);

    $form->refresh();
    $submission->refresh()->setRelation('form', $form);
    $edit = StoreFormSubmissionJob::forOwner(
        $user,
        $submission,
        $form->definition_revision,
        $submission->submission_revision,
        [
            'supplier' => 'ספק אחר',
            'lines' => [
                ['budget' => 'א', 'amount' => 500],
                ['budget' => 'ב', 'amount' => 500],
            ],
        ],
    );
    $edit->handle();
    expect($submission->fresh()->data)->toMatchArray([
        'supplier' => 'ספק אחר',
        'lines' => [
            ['budget' => 'א', 'amount' => 500],
            ['budget' => 'ב', 'amount' => 500],
        ],
    ]);

    $deliveries = SheetsSubmissionDelivery::query()->get();

    // One delivery, still describing the response as it was first completed.
    // An edit that enrolled again would put five rows in the sheet for one
    // invoice, and there is no way to take the first three back.
    expect($deliveries)->toHaveCount(1)
        ->and($deliveries->first()->expected_rows)->toBe(1)
        ->and($deliveries->first()->payload['answers']['supplier'])->toBe('ספק לדוגמה');
});

it('leaves per-response connections entirely alone', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = deliveryForm($this, $user, $workspace);
    deliveryIntegration($form, $provider, [
        'row_mode' => SpreadsheetTarget::ROW_MODE_SUBMISSION,
        'repeater_field_id' => null,
    ]);

    submitWithLines($form, [['budget' => 'א', 'amount' => 100]]);

    // These keep being delivered by the generic listener exactly as they were
    // before any of this existed.
    expect(SheetsSubmissionDelivery::query()->count())->toBe(0);
    Queue::assertNotPushed(DeliverSheetsItemRowsJob::class);
});

it('ignores a paused connection until it is resumed', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = deliveryForm($this, $user, $workspace);
    deliveryIntegration($form, $provider, [], ['status' => FormIntegration::STATUS_INACTIVE]);

    submitWithLines($form, [['budget' => 'א', 'amount' => 100]]);

    // Pausing means "stop", not "queue it all up and surprise me later".
    expect(SheetsSubmissionDelivery::query()->count())->toBe(0);
});

it('records a skipped delivery when the connection conditions exclude the response', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = deliveryForm($this, $user, $workspace);

    deliveryIntegration($form, $provider, [], [
        'logic' => [
            'conditions' => [
                'operatorIdentifier' => 'and',
                'children' => [[
                    'identifier' => 'supplier',
                    'value' => [
                        'operator' => 'equals',
                        'property_meta' => ['id' => 'supplier', 'type' => 'text'],
                        'value' => 'ספק אחר לגמרי',
                    ],
                ]],
            ],
            'actions' => [],
        ],
    ]);

    submitWithLines($form, [['budget' => 'א', 'amount' => 100]]);

    $delivery = SheetsSubmissionDelivery::query()->firstOrFail();

    // Kept rather than dropped: an owner who cannot find a response in their
    // sheet deserves a better answer than silence, and the row also occupies
    // the unique key so a replay cannot decide differently later.
    expect($delivery->state)->toBe(SheetsSubmissionDelivery::STATE_SKIPPED)
        ->and($delivery->error_code)->toBe('conditions_not_met')
        ->and($delivery->payload)->toBeNull();

    Queue::assertNotPushed(DeliverSheetsItemRowsJob::class);
});

it('refuses a second delivery row for the same response and connection', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = deliveryForm($this, $user, $workspace);
    $integration = deliveryIntegration($form, $provider);

    $submission = submitWithLines($form, [['budget' => 'א', 'amount' => 100]]);

    // The database constraint is the guarantee, not the code path above it.
    // Two workers racing, a redelivered event, and a manual replay all end up
    // here, and only one of them may win.
    expect(fn () => SheetsSubmissionDelivery::create([
        'form_integration_id' => $integration->id,
        'form_submission_id' => $submission->id,
        'workspace_id' => $workspace->id,
        'response_ref' => 'R-' . $submission->id,
        'expected_rows' => 1,
    ]))->toThrow(Illuminate\Database\QueryException::class);
});
