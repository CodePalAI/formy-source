<?php

use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Data\SpreadsheetTarget;
use App\Jobs\Integrations\DeliverSheetsItemRowsJob;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\SheetsSubmissionDelivery;
use App\Models\OAuthProvider;
use App\Service\Integrations\Sheets\SheetsDeliveryAlerter;
use App\Service\Integrations\Sheets\SheetsDeliveryOutcome;
use App\Service\Integrations\Sheets\SheetsDeliveryTelemetry;
use App\Service\Integrations\Sheets\SheetsItemRowWriter;
use Illuminate\Queue\MaxAttemptsExceededException;
use Illuminate\Support\Facades\Queue;

/**
 * The part of the delivery that decides whether Google may be called twice.
 *
 * Every rule here comes from the same fact: an append cannot be taken back. A
 * retry after a request that actually landed does not fix anything, it adds a
 * second set of amounts to the customer's books, and the customer finds out
 * when a total is wrong rather than when the retry happens. So a claim is a
 * conditional transition, an ambiguous outcome is never retried, and a worker
 * that lost its claim is never allowed to overwrite the winner's result.
 */
// Provisioning a spreadsheet is a queued job. Without this every fixture in
// this file would try to reach Google to build a destination none of these
// tests care about.
beforeEach(fn () => Queue::fake());

function lifecycleDelivery(array $overrides = []): SheetsSubmissionDelivery
{
    $user = test()->actingAsUser();
    $workspace = test()->createUserWorkspace($user);
    $provider = OAuthProvider::factory()->for($user)->create();
    $form = test()->createForm($user, $workspace);

    $form->update([
        'properties' => [
            ['id' => 'supplier', 'name' => 'ספק', 'type' => 'text'],
            [
                'id' => 'lines',
                'name' => 'סעיפים',
                'type' => 'repeater',
                'repeater' => ['fields' => [['id' => 'amount', 'name' => 'סכום', 'type' => 'number']]],
            ],
        ],
    ]);

    $integration = FormIntegration::factory()
        ->for($form->fresh())
        ->for($provider, 'provider')
        ->create([
            'integration_id' => 'google_sheets',
            'status' => FormIntegration::STATUS_ACTIVE,
            'data' => new SpreadsheetData(
                url: 'https://docs.google.com/spreadsheets/d/target',
                spreadsheet_id: 'target',
                columns: [],
                sheet_id: 7,
                sheet_name: 'פריטים',
                row_mode: SpreadsheetTarget::ROW_MODE_ITEMS,
                repeater_field_id: 'lines',
            ),
        ]);

    $submission = $form->submissions()->create([
        'status' => FormSubmission::STATUS_COMPLETED,
        'data' => ['supplier' => 'ספק', 'lines' => [['amount' => 100]]],
    ]);

    return SheetsSubmissionDelivery::create(array_merge([
        'form_integration_id' => $integration->id,
        'form_submission_id' => $submission->id,
        'workspace_id' => $workspace->id,
        'response_ref' => SheetsSubmissionDelivery::referenceFor($submission->id),
        'expected_rows' => 1,
        'payload' => ['version' => 1, 'answers' => ['supplier' => 'ספק'], 'meta' => null],
    ], $overrides));
}

/** Replaces the writer with one that returns a fixed outcome. */
function fakeWriter(SheetsDeliveryOutcome $outcome): void{
    app()->instance(SheetsItemRowWriter::class, new class ($outcome) extends SheetsItemRowWriter {
        public function __construct(private SheetsDeliveryOutcome $outcome)
        {
        }

        public function write(SheetsSubmissionDelivery $delivery): SheetsDeliveryOutcome
        {
            return $this->outcome;
        }
    });
}

it('lets exactly one worker claim a delivery', function () {
    $delivery = lifecycleDelivery();

    $first = $delivery->claim();
    $second = SheetsSubmissionDelivery::query()->findOrFail($delivery->getKey())->claim();

    // A read-then-write would let both through and append the same rows twice.
    expect($first)->not->toBeNull()
        ->and($second)->toBeNull()
        ->and($delivery->fresh()->attempts)->toBe(1);
});

it('refuses to record an outcome from a worker that lost its claim', function () {
    $delivery = lifecycleDelivery();
    $token = $delivery->claim();

    // The sweep decided this worker was gone and settled the row.
    SheetsSubmissionDelivery::query()->whereKey($delivery->getKey())->update([
        'state' => SheetsSubmissionDelivery::STATE_UNCERTAIN,
        'claim_token' => null,
    ]);

    expect($delivery->finish($token, SheetsSubmissionDelivery::STATE_SUCCEEDED))->toBeFalse()
        ->and($delivery->fresh()->state)->toBe(SheetsSubmissionDelivery::STATE_UNCERTAIN);
});

it('never offers a retry for an outcome that may already have landed', function () {
    $delivery = lifecycleDelivery(['state' => SheetsSubmissionDelivery::STATE_UNCERTAIN]);

    expect($delivery->isRetryable())->toBeFalse()
        ->and($delivery->needsRecheck())->toBeTrue()
        ->and($delivery->requeue())->toBeFalse()
        ->and($delivery->fresh()->state)->toBe(SheetsSubmissionDelivery::STATE_UNCERTAIN);

    foreach ([SheetsSubmissionDelivery::STATE_FAILED_SAFE, SheetsSubmissionDelivery::STATE_BLOCKED] as $state) {
        $delivery->forceFill(['state' => $state])->save();

        // Both carry evidence that nothing was written, which is the only
        // thing that makes another attempt safe to offer.
        expect($delivery->isRetryable())->toBeTrue()
            ->and($delivery->requeue())->toBeTrue()
            ->and($delivery->fresh()->state)->toBe(SheetsSubmissionDelivery::STATE_PENDING);
    }
});

it('will not requeue a delivery whose answers were cleared', function () {
    $delivery = lifecycleDelivery([
        'state' => SheetsSubmissionDelivery::STATE_FAILED_SAFE,
        'payload' => null,
    ]);

    // Re-deriving the answers from the response would mean sending whatever it
    // says now, which is exactly what freezing them prevented.
    expect($delivery->canStillDeliver())->toBeFalse()
        ->and($delivery->requeue())->toBeFalse()
        ->and($delivery->fresh()->state)->toBe(SheetsSubmissionDelivery::STATE_FAILED_SAFE);
});

it('records a confirmed write and lets the frozen answers go', function () {
    $delivery = lifecycleDelivery();
    fakeWriter(SheetsDeliveryOutcome::succeeded(3));

    (new DeliverSheetsItemRowsJob((int) $delivery->getKey()))->handle(app(SheetsItemRowWriter::class), app(SheetsDeliveryTelemetry::class), app(SheetsDeliveryAlerter::class));

    $delivery->refresh();

    expect($delivery->state)->toBe(SheetsSubmissionDelivery::STATE_SUCCEEDED)
        ->and($delivery->confirmed_rows)->toBe(3)
        ->and($delivery->delivered_at)->not->toBeNull()
        ->and($delivery->payload)->toBeNull()
        ->and($delivery->payload_cleared_at)->not->toBeNull();
});

it('keeps the frozen answers when the outcome can still be retried', function () {
    $delivery = lifecycleDelivery();
    fakeWriter(SheetsDeliveryOutcome::blocked('destination_not_ready'));

    (new DeliverSheetsItemRowsJob((int) $delivery->getKey()))->handle(app(SheetsItemRowWriter::class), app(SheetsDeliveryTelemetry::class), app(SheetsDeliveryAlerter::class));

    $delivery->refresh();

    // The response is waiting for its tab, not lost. It has to still have
    // something to deliver when the tab arrives.
    expect($delivery->state)->toBe(SheetsSubmissionDelivery::STATE_BLOCKED)
        ->and($delivery->review_reason)->toBe('destination_not_ready')
        ->and($delivery->canStillDeliver())->toBeTrue();
});

it('treats a crash mid-delivery as ambiguous rather than failed', function () {
    $delivery = lifecycleDelivery();

    app()->instance(SheetsItemRowWriter::class, new class () extends SheetsItemRowWriter {
        public function write(SheetsSubmissionDelivery $delivery): SheetsDeliveryOutcome
        {
            throw new RuntimeException('connection reset');
        }
    });

    $job = new DeliverSheetsItemRowsJob((int) $delivery->getKey());

    expect(fn () => $job->handle(app(SheetsItemRowWriter::class), app(SheetsDeliveryTelemetry::class), app(SheetsDeliveryAlerter::class)))->toThrow(RuntimeException::class);

    $delivery->refresh();

    // The throw may have come after the request went out. Calling that
    // `failed_safe` would offer a retry, and the retry is the duplicate.
    expect($delivery->state)->toBe(SheetsSubmissionDelivery::STATE_UNCERTAIN)
        ->and($delivery->error_code)->toBe('job_failed')
        ->and($delivery->payload)->toBeNull();
});

it('does not settle a live worker that merely outran the queue', function () {
    $delivery = lifecycleDelivery();
    $token = $delivery->claim();

    // Laravel calls failed() without running handle() when a message is
    // redelivered past maxTries, which with tries = 1 means any redelivery at
    // all — including one for a job that is alive and mid-append.
    (new DeliverSheetsItemRowsJob((int) $delivery->getKey()))
        ->failed(new MaxAttemptsExceededException());

    expect($delivery->fresh()->state)->toBe(SheetsSubmissionDelivery::STATE_PROCESSING)
        ->and($delivery->fresh()->claim_token)->toBe($token);
});

it('settles a worker killed out of band as ambiguous', function () {
    $delivery = lifecycleDelivery();
    $delivery->claim();

    (new DeliverSheetsItemRowsJob((int) $delivery->getKey()))
        ->failed(new RuntimeException('worker killed'));

    expect($delivery->fresh()->state)->toBe(SheetsSubmissionDelivery::STATE_UNCERTAIN)
        ->and($delivery->fresh()->error_code)->toBe('worker_lost');
});

it('does nothing when the delivery was already settled', function () {
    $delivery = lifecycleDelivery(['state' => SheetsSubmissionDelivery::STATE_SUCCEEDED]);
    fakeWriter(SheetsDeliveryOutcome::succeeded(9));

    (new DeliverSheetsItemRowsJob((int) $delivery->getKey()))->handle(app(SheetsItemRowWriter::class), app(SheetsDeliveryTelemetry::class), app(SheetsDeliveryAlerter::class));

    expect($delivery->fresh()->confirmed_rows)->toBeNull();
});

it('waits rather than failing when the destination is not ready yet', function () {
    $delivery = lifecycleDelivery();

    $integration = $delivery->formIntegration;
    $data = (array) $integration->data;
    unset($data['columns']);
    $integration->forceFill(['data' => (object) $data])->save();

    $outcome = (new SheetsItemRowWriter())->write($delivery->fresh());

    // A response arriving while the tab is still being prepared is early, not
    // lost. It waits for that exact destination instead of improvising one.
    expect($outcome->state)->toBe(SheetsSubmissionDelivery::STATE_BLOCKED)
        ->and($outcome->errorCode)->toBe('destination_not_ready');
});

it('gives up on a connection that was deleted', function () {
    $delivery = lifecycleDelivery();
    $delivery->formIntegration->delete();

    $outcome = (new SheetsItemRowWriter())->write($delivery->fresh());

    expect($outcome->state)->toBe(SheetsSubmissionDelivery::STATE_CANCELLED)
        ->and($outcome->errorCode)->toBe('connection_removed');
});

it('waits for a paused connection instead of discarding the response', function () {
    $delivery = lifecycleDelivery();
    $delivery->formIntegration->update(['status' => FormIntegration::STATUS_INACTIVE]);

    $outcome = (new SheetsItemRowWriter())->write($delivery->fresh());

    // Resuming has to deliver what was captured while the connection was
    // active, and the owner has to be told it is outstanding.
    expect($outcome->state)->toBe(SheetsSubmissionDelivery::STATE_BLOCKED)
        ->and($outcome->errorCode)->toBe('connection_paused');
});

it('redispatches a delivery whose job never reached the queue', function () {
    $delivery = lifecycleDelivery();
    $delivery->forceFill(['created_at' => now()->subHour()])->save();

    $this->artisan('sheets:recover-deliveries')->assertSuccessful();

    // Nothing was ever sent, so sending it is the right answer — and the
    // frozen answers mean what lands is what the respondent filled in.
    Queue::assertPushed(
        DeliverSheetsItemRowsJob::class,
        fn ($job) => $job->deliveryId === (int) $delivery->getKey(),
    );
    expect($delivery->fresh()->state)->toBe(SheetsSubmissionDelivery::STATE_PENDING);
});

it('settles an abandoned claim as ambiguous, never as retryable', function () {
    $delivery = lifecycleDelivery();
    $delivery->claim();
    $delivery->forceFill(['claimed_at' => now()->subHours(3)])->save();

    $this->artisan('sheets:recover-deliveries')->assertSuccessful();

    $delivery->refresh();

    expect($delivery->state)->toBe(SheetsSubmissionDelivery::STATE_UNCERTAIN)
        ->and($delivery->error_code)->toBe('worker_abandoned')
        ->and($delivery->claim_token)->toBeNull()
        ->and($delivery->payload)->toBeNull();

    Queue::assertNotPushed(DeliverSheetsItemRowsJob::class);
});

it('leaves a claim that is still within its working window', function () {
    $delivery = lifecycleDelivery();
    $delivery->claim();

    $this->artisan('sheets:recover-deliveries')->assertSuccessful();

    // The job's own timeout is four minutes; settling a claim younger than
    // that would cancel a worker that is mid-append.
    expect($delivery->fresh()->state)->toBe(SheetsSubmissionDelivery::STATE_PROCESSING);
});

it('drops frozen answers from settled deliveries but keeps the evidence', function () {
    $delivery = lifecycleDelivery([
        'state' => SheetsSubmissionDelivery::STATE_SUCCEEDED,
        'confirmed_rows' => 3,
    ]);
    $delivery->forceFill(['updated_at' => now()->subMonth()])->save();

    $this->artisan('sheets:recover-deliveries')->assertSuccessful();

    $delivery->refresh();

    // What remains carries no answers and must outlive them: it is what stops
    // an old queued message from writing the same rows a second time.
    expect($delivery->payload)->toBeNull()
        ->and($delivery->payload_cleared_at)->not->toBeNull()
        ->and($delivery->response_ref)->not->toBeNull()
        ->and($delivery->confirmed_rows)->toBe(3);
});

it('does not touch answers a pending delivery still needs', function () {
    $delivery = lifecycleDelivery();
    $delivery->forceFill(['updated_at' => now()->subMonth()])->save();

    $this->artisan('sheets:recover-deliveries')->assertSuccessful();

    expect($delivery->fresh()->payload)->not->toBeNull();
});

it('reports without writing when asked for a dry run', function () {
    $delivery = lifecycleDelivery();
    $delivery->claim();
    $delivery->forceFill(['claimed_at' => now()->subHours(3)])->save();

    $this->artisan('sheets:recover-deliveries', ['--dry-run' => true])->assertSuccessful();

    expect($delivery->fresh()->state)->toBe(SheetsSubmissionDelivery::STATE_PROCESSING);
});
