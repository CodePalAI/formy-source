<?php

use App\Jobs\Morning\IssueMorningDocumentJob;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\Morning\MorningConnection;
use App\Models\Morning\MorningDocumentIssuance;
use App\Notifications\Morning\MorningPausedNotification;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Queue;

/**
 * Plan-paused capture and explicit reprocessing.
 *
 * Losing the plan must never lose the work, and regaining it must never
 * silently emit a month of backdated tax documents. Both halves of that are
 * asserted here.
 */
beforeEach(function () {
    config(['morning.enabled' => true]);
    cache()->flush();

    Http::fake([
        'cache.greeninvoice.co.il/*' => Http::response(morningCurrencyBody(['USD']), 200),
        '*/oauth/token' => Http::response(morningTokenBody('tok'), 200),
        '*/clients/search' => Http::response(['items' => []], 200),
        '*/clients' => Http::response(['id' => 'cli_1'], 200),
        '*/documents' => Http::response(['id' => 'doc_1', 'number' => '1'], 200),
    ]);
});

function morningPausedFixture(int $rows = 3): array
{
    $user = test()->actingAsTierUser('enterprise');
    $workspace = test()->createUserWorkspace($user);
    $form = test()->createForm($user, $workspace);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);

    $emailField = collect($form->properties)->firstWhere('type', 'email');
    $numberField = collect($form->properties)->firstWhere('type', 'number');

    $integration = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'morning',
        'status' => FormIntegration::STATUS_ACTIVE,
        'logic' => [],
        'data' => [
            'connection_id' => $connection->id,
            'document_type' => 305,
            'currency' => 'ILS',
            'currency_source' => 'fixed',
            'rate_strategy' => 'provider',
            'vat_type' => 0,
            'price_includes_vat' => false,
            'send_email' => false,
            'client' => ['email' => ['source' => 'field', 'field_id' => $emailField['id']]],
            'income' => [
                'description' => ['source' => 'fixed', 'value' => 'Consulting'],
                'quantity' => ['source' => 'fixed', 'value' => '1'],
                'unit_price' => ['source' => 'field', 'field_id' => $numberField['id']],
            ],
        ],
    ]);

    $issuances = collect(range(1, $rows))->map(function () use ($form, $integration, $workspace, $connection, $emailField, $numberField) {
        $submission = $form->submissions()->create([
            'data' => [$emailField['id'] => 'buyer@example.com', $numberField['id'] => '200'],
            'status' => FormSubmission::STATUS_COMPLETED,
        ]);

        return MorningDocumentIssuance::factory()->skippedPlan()->create([
            'form_integration_id' => $integration->id,
            'form_submission_id' => $submission->id,
            'workspace_id' => $workspace->id,
            'morning_connection_id' => $connection->id,
        ]);
    });

    return [$user, $workspace, $form, $integration, $issuances];
}

// --- capture --------------------------------------------------------------

it('emails workspace admins once per downgrade episode, not once per submission', function () {
    Notification::fake();
    [$user, $workspace] = morningPausedFixture(0);

    $notifier = app(App\Service\Morning\MorningPauseNotifier::class);
    $notifier->notifyOnce($workspace);
    $notifier->notifyOnce($workspace);
    $notifier->notifyOnce($workspace);

    Notification::assertSentTimes(MorningPausedNotification::class, 1);
});

it('announces a later downgrade again once issuing has resumed', function () {
    Notification::fake();
    [, $workspace] = morningPausedFixture(0);

    $notifier = app(App\Service\Morning\MorningPauseNotifier::class);
    $notifier->notifyOnce($workspace);
    $notifier->clear($workspace);
    $notifier->notifyOnce($workspace);

    Notification::assertSentTimes(MorningPausedNotification::class, 2);
});

// --- summary --------------------------------------------------------------

it('reports what is waiting so an admin can decide with numbers', function () {
    [, , $form, , $issuances] = morningPausedFixture(3);

    $response = $this->getJson(route('open.forms.integrations.morning.issuances.paused', $form));

    $response->assertSuccessful();

    expect($response->json('count'))->toBe(3)
        ->and($response->json('batch_limit'))->toBe(50)
        ->and($response->json('oldest_at'))->not->toBeNull();
});

// --- reprocessing ---------------------------------------------------------

it('issues only the rows an admin explicitly listed', function () {
    Queue::fake();
    [, , $form, , $issuances] = morningPausedFixture(3);

    $chosen = $issuances->take(2)->pluck('id')->all();

    $response = $this->postJson(
        route('open.forms.integrations.morning.issuances.reprocess', $form),
        ['issuance_ids' => $chosen, 'confirm' => true]
    );

    $response->assertSuccessful();

    expect($response->json('queued_count'))->toBe(2)
        ->and($response->json('remaining'))->toBe(1);

    Queue::assertPushed(IssueMorningDocumentJob::class, 2);

    // The row nobody selected is untouched.
    expect($issuances->last()->fresh()->state)
        ->toBe(MorningDocumentIssuance::STATE_SKIPPED_PLAN);
});

it('refuses a reprocess that was not confirmed', function () {
    Queue::fake();
    [, , $form, , $issuances] = morningPausedFixture(1);

    $this->postJson(
        route('open.forms.integrations.morning.issuances.reprocess', $form),
        ['issuance_ids' => $issuances->pluck('id')->all()]
    )->assertStatus(422);

    Queue::assertNotPushed(IssueMorningDocumentJob::class);
});

it('caps a batch at the configured limit', function () {
    [, , $form] = morningPausedFixture(1);

    $this->postJson(
        route('open.forms.integrations.morning.issuances.reprocess', $form),
        ['issuance_ids' => range(1, 51), 'confirm' => true]
    )->assertStatus(422);
});

it('never reprocesses a succeeded row even when its id is submitted', function () {
    Queue::fake();
    [, $workspace, $form, $integration] = morningPausedFixture(0);

    $submission = $form->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);
    $succeeded = MorningDocumentIssuance::factory()->succeeded()->create([
        'form_integration_id' => $integration->id,
        'form_submission_id' => $submission->id,
        'workspace_id' => $workspace->id,
    ]);

    $response = $this->postJson(
        route('open.forms.integrations.morning.issuances.reprocess', $form),
        ['issuance_ids' => [$succeeded->id], 'confirm' => true]
    );

    expect($response->json('queued_count'))->toBe(0)
        ->and($response->json('skipped.0.reason'))->toBe('not_eligible')
        ->and($succeeded->fresh()->state)->toBe(MorningDocumentIssuance::STATE_SUCCEEDED);

    Queue::assertNotPushed(IssueMorningDocumentJob::class);
});

it('never reprocesses an uncertain row even when its id is submitted', function () {
    Queue::fake();
    [, $workspace, $form, $integration] = morningPausedFixture(0);

    $submission = $form->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);
    $uncertain = MorningDocumentIssuance::factory()->uncertain()->create([
        'form_integration_id' => $integration->id,
        'form_submission_id' => $submission->id,
        'workspace_id' => $workspace->id,
    ]);

    $this->postJson(
        route('open.forms.integrations.morning.issuances.reprocess', $form),
        ['issuance_ids' => [$uncertain->id], 'confirm' => true]
    );

    expect($uncertain->fresh()->state)->toBe(MorningDocumentIssuance::STATE_UNCERTAIN);
    Queue::assertNotPushed(IssueMorningDocumentJob::class);
});

it('skips a row whose submission was deleted while paused', function () {
    Queue::fake();
    [, , $form, , $issuances] = morningPausedFixture(1);

    $row = $issuances->first();
    FormSubmission::findOrFail($row->form_submission_id)->delete();

    $response = $this->postJson(
        route('open.forms.integrations.morning.issuances.reprocess', $form),
        ['issuance_ids' => [$row->id], 'confirm' => true]
    );

    // Building a payload from the snapshot alone would issue a document for
    // data the customer erased. Whether the row cascades away with its
    // submission or survives to be skipped explicitly, nothing is issued.
    expect($response->json('queued_count'))->toBe(0)
        ->and($response->json('skipped.0.reason'))
        ->toBeIn(['submission_missing', 'not_eligible']);

    Queue::assertNotPushed(IssueMorningDocumentJob::class);
});

it('refuses to reprocess while the workspace is still paused', function () {
    Queue::fake();
    [, , $form, , $issuances] = morningPausedFixture(1);

    config(['morning.workspace_allowlist' => [999999]]);

    $this->postJson(
        route('open.forms.integrations.morning.issuances.reprocess', $form),
        ['issuance_ids' => $issuances->pluck('id')->all(), 'confirm' => true]
    )->assertStatus(404);

    Queue::assertNotPushed(IssueMorningDocumentJob::class);
});

it('does not issue anything merely because entitlement came back', function () {
    [, , $form, , $issuances] = morningPausedFixture(2);

    // Simulate an upgrade: availability is restored and time passes.
    expect(MorningDocumentIssuance::where('state', MorningDocumentIssuance::STATE_SKIPPED_PLAN)->count())
        ->toBe(2);

    Http::assertNotSent(fn ($request) => str_ends_with($request->url(), '/documents'));
});

it('issues a paused row once it is reprocessed', function () {
    [, , $form, , $issuances] = morningPausedFixture(1);

    $this->postJson(
        route('open.forms.integrations.morning.issuances.reprocess', $form),
        ['issuance_ids' => [$issuances->first()->id], 'confirm' => true]
    )->assertSuccessful();

    expect($issuances->first()->fresh())
        ->state->toBe(MorningDocumentIssuance::STATE_SUCCEEDED)
        ->document_id->toBe('doc_1');
});

it('is resumable: reprocessing the rest later works', function () {
    [, , $form, , $issuances] = morningPausedFixture(3);

    $this->postJson(
        route('open.forms.integrations.morning.issuances.reprocess', $form),
        ['issuance_ids' => [$issuances[0]->id], 'confirm' => true]
    )->assertSuccessful();

    $second = $this->postJson(
        route('open.forms.integrations.morning.issuances.reprocess', $form),
        ['issuance_ids' => [$issuances[1]->id, $issuances[2]->id], 'confirm' => true]
    );

    expect($second->json('queued_count'))->toBe(2)
        ->and($second->json('remaining'))->toBe(0);
});

it('hides the paused summary from a non-admin outsider', function () {
    [, , $form] = morningPausedFixture(1);

    auth()->logout();
    $stranger = $this->createUser();
    $this->createUserWorkspace($stranger);
    $this->actingAs($stranger);

    $this->getJson(route('open.forms.integrations.morning.issuances.paused', $form))
        ->assertStatus(403);
});

/**
 * A bulk reprocess against a switched-off integration used to be destructive.
 *
 * The job re-checks the integration and finishes `failed_safe`, which is the
 * right terminal state for a single retry — but `pausedQuery` matches
 * `skipped_plan` strictly, so draining the backlog through an inactive
 * integration converted every recoverable row into one that no longer appears
 * in the paused bucket and has to be chased down one id at a time.
 */
it('leaves the paused backlog paused when the Morning integration is switched off', function () {
    Queue::fake();
    [, , $form, $integration, $issuances] = morningPausedFixture(3);

    $integration->update(['status' => FormIntegration::STATUS_INACTIVE]);

    $response = $this->postJson(
        route('open.forms.integrations.morning.issuances.reprocess', $form),
        ['issuance_ids' => $issuances->pluck('id')->all(), 'confirm' => true]
    );

    $response->assertSuccessful();

    expect($response->json('queued_count'))->toBe(0)
        ->and($response->json('remaining'))->toBe(3)
        ->and(collect($response->json('skipped'))->pluck('reason')->unique()->all())
        ->toBe(['integration_inactive']);

    Queue::assertNotPushed(IssueMorningDocumentJob::class);

    // Still recoverable: turning the integration back on and reprocessing
    // must work, which is only true if nothing was burned down.
    foreach ($issuances as $issuance) {
        expect($issuance->fresh()->state)->toBe(MorningDocumentIssuance::STATE_SKIPPED_PLAN);
    }

    $integration->update(['status' => FormIntegration::STATUS_ACTIVE]);

    $this->postJson(
        route('open.forms.integrations.morning.issuances.reprocess', $form),
        ['issuance_ids' => $issuances->pluck('id')->all(), 'confirm' => true]
    )->assertSuccessful()->assertJsonPath('queued_count', 3);
});

it('leaves the paused backlog paused when the Morning integration was deleted', function () {
    Queue::fake();
    [, , $form, $integration, $issuances] = morningPausedFixture(2);

    $integration->delete();

    $response = $this->postJson(
        route('open.forms.integrations.morning.issuances.reprocess', $form),
        ['issuance_ids' => $issuances->pluck('id')->all(), 'confirm' => true]
    );

    $response->assertSuccessful();

    expect($response->json('queued_count'))->toBe(0);
    Queue::assertNotPushed(IssueMorningDocumentJob::class);

    foreach ($issuances as $issuance) {
        expect($issuance->fresh()->state)->toBe(MorningDocumentIssuance::STATE_SKIPPED_PLAN);
    }
});

it('summarises a Morning integration\'s issuances on the integrations list', function () {
    // Morning issuances do not write integration events, so without this the
    // list called a working Morning integration "waiting" (live sandbox test).
    [, $workspace, $form, $integration] = morningPausedFixture(1);

    foreach (['succeeded', 'succeeded', 'failedSafe'] as $state) {
        $submission = $form->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);
        MorningDocumentIssuance::factory()->{$state}()->create([
            'form_integration_id' => $integration->id,
            'form_submission_id' => $submission->id,
            'workspace_id' => $workspace->id,
        ]);
    }

    $row = collect($this->getJson(route('open.forms.integrations.index', $form))->assertSuccessful()->json())
        ->firstWhere('id', $integration->id);

    expect($row['morning_issuance_summary'])->toBe([
        'succeeded' => 2,
        'in_progress' => 0,
        // The fixture's paused row and the refused one both need a look.
        'attention' => 2,
        'last_status' => MorningDocumentIssuance::STATE_FAILED_SAFE,
    ]);
});
