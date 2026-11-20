<?php

use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Data\SpreadsheetTarget;
use App\Jobs\Integrations\DeliverSheetsItemRowsJob;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\SheetsSubmissionDelivery;
use App\Models\OAuthProvider;
use App\Notifications\Integrations\SheetsDeliveryFailingNotification;
use App\Notifications\Integrations\SheetsRowsUncertainNotification;
use App\Service\Integrations\Sheets\SheetsDeliveryAlerter;
use App\Service\Integrations\Sheets\SheetsDeliveryOutcome;
use App\Service\Integrations\Sheets\SheetsDeliveryResumer;
use App\Service\Integrations\Sheets\SheetsDeliveryTelemetry;
use App\Service\Integrations\Sheets\SheetsItemRowWriter;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Queue;

/**
 * What an owner and an operator learn when a spreadsheet delivery goes wrong.
 *
 * The feature's whole promise is that the rows appear. Its worst failure is
 * therefore not an error, it is silence: an owner watching a sheet that is
 * quietly missing a response finds out from their bookkeeper at the end of the
 * month, and by then they have stopped trusting the connection.
 *
 * The second half is the operator's. Every diagnostic here has to be usable
 * during a support call without anyone seeing an amount, a supplier or a
 * budget code — which is exactly what a delivery payload holds.
 */
beforeEach(function () {
    Queue::fake();
    Notification::fake();
    Cache::flush();
});

function opsDelivery(array $overrides = []): SheetsSubmissionDelivery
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
                'name' => 'סעיפים תקציביים',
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
        'data' => ['supplier' => 'ספק', 'lines' => [['amount' => 100], ['amount' => 100], ['amount' => 100]]],
    ]);

    return SheetsSubmissionDelivery::create(array_merge([
        'form_integration_id' => $integration->id,
        'form_submission_id' => $submission->id,
        'workspace_id' => $workspace->id,
        'response_ref' => SheetsSubmissionDelivery::referenceFor($submission->id),
        'expected_rows' => 3,
        'payload' => ['version' => 1, 'answers' => ['supplier' => 'ספק'], 'meta' => null],
    ], $overrides));
}

function opsFakeWriter(SheetsDeliveryOutcome $outcome): void
{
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

it('tells the owner when it cannot say whether the rows landed', function () {
    $delivery = opsDelivery();
    opsFakeWriter(SheetsDeliveryOutcome::uncertain('connection_reset', 'reset by peer'));

    (new DeliverSheetsItemRowsJob((int) $delivery->getKey()))->handle(
        app(SheetsItemRowWriter::class),
        app(SheetsDeliveryTelemetry::class),
        app(SheetsDeliveryAlerter::class),
    );

    expect($delivery->fresh()->state)->toBe(SheetsSubmissionDelivery::STATE_UNCERTAIN);

    Notification::assertSentTimes(SheetsRowsUncertainNotification::class, 1);
});

it('tells the owner when a connection refuses writes outright', function () {
    $delivery = opsDelivery();
    opsFakeWriter(SheetsDeliveryOutcome::failedSafe('authorization_lost', 'token revoked'));

    (new DeliverSheetsItemRowsJob((int) $delivery->getKey()))->handle(
        app(SheetsItemRowWriter::class),
        app(SheetsDeliveryTelemetry::class),
        app(SheetsDeliveryAlerter::class),
    );

    Notification::assertSentTimes(SheetsDeliveryFailingNotification::class, 1);

    // "Nothing was written" and "we do not know" call for opposite actions.
    Notification::assertSentTimes(SheetsRowsUncertainNotification::class, 0);
});

it('says nothing at all when the rows land', function () {
    $delivery = opsDelivery();
    opsFakeWriter(SheetsDeliveryOutcome::succeeded(3, 'hash'));

    (new DeliverSheetsItemRowsJob((int) $delivery->getKey()))->handle(
        app(SheetsItemRowWriter::class),
        app(SheetsDeliveryTelemetry::class),
        app(SheetsDeliveryAlerter::class),
    );

    expect($delivery->fresh()->state)->toBe(SheetsSubmissionDelivery::STATE_SUCCEEDED);

    Notification::assertNothingSent();
});

it('does not mail an owner once per invoice during one outage', function () {
    $alerter = app(SheetsDeliveryAlerter::class);
    $integrationId = null;

    // Five responses hitting the same revoked token. One email, not five.
    foreach (range(1, 5) as $index) {
        $delivery = $integrationId === null
            ? opsDelivery(['state' => SheetsSubmissionDelivery::STATE_FAILED_SAFE, 'error_code' => 'authorization_lost'])
            : null;

        if ($delivery !== null) {
            $integrationId = $delivery->form_integration_id;
        } else {
            $delivery = SheetsSubmissionDelivery::create([
                'form_integration_id' => $integrationId,
                'form_submission_id' => null,
                'workspace_id' => SheetsSubmissionDelivery::query()->first()->workspace_id,
                'state' => SheetsSubmissionDelivery::STATE_FAILED_SAFE,
                'error_code' => 'authorization_lost',
                'response_ref' => 'R-' . $index,
                'expected_rows' => 3,
            ]);
        }

        $alerter->alertFailing($delivery->fresh());
    }

    Notification::assertSentTimes(SheetsDeliveryFailingNotification::class, 1);
});

it('mails about every uncertain response, because each is a different sheet', function () {
    $alerter = app(SheetsDeliveryAlerter::class);
    $first = opsDelivery([
        'state' => SheetsSubmissionDelivery::STATE_UNCERTAIN,
        'error_code' => 'worker_lost',
    ]);
    $second = SheetsSubmissionDelivery::create([
        'form_integration_id' => $first->form_integration_id,
        'workspace_id' => $first->workspace_id,
        'state' => SheetsSubmissionDelivery::STATE_UNCERTAIN,
        'error_code' => 'worker_lost',
        'response_ref' => 'R-999',
        'expected_rows' => 3,
    ]);

    $alerter->alertUncertain($first);
    $alerter->alertUncertain($second);

    // Collapsing these is how the second set of amounts is forgotten.
    Notification::assertSentTimes(SheetsRowsUncertainNotification::class, 2);
});

it('never mails twice about the same uncertain response', function () {
    $alerter = app(SheetsDeliveryAlerter::class);
    $delivery = opsDelivery([
        'state' => SheetsSubmissionDelivery::STATE_UNCERTAIN,
        'error_code' => 'worker_lost',
    ]);

    $alerter->alertUncertain($delivery);
    $alerter->alertUncertain($delivery->fresh());

    Notification::assertSentTimes(SheetsRowsUncertainNotification::class, 1);
});

it('will not tell an owner rows are missing when another worker confirmed them', function () {
    $alerter = app(SheetsDeliveryAlerter::class);
    $delivery = opsDelivery(['state' => SheetsSubmissionDelivery::STATE_SUCCEEDED]);

    $alerter->alertUncertain($delivery);

    Notification::assertNothingSent();
});

it('holds work rather than losing it while delivery is suspended', function () {
    config(['formy.sheets_item_rows.delivery_suspended' => true]);

    $delivery = opsDelivery();
    opsFakeWriter(SheetsDeliveryOutcome::succeeded(3, 'hash'));

    (new DeliverSheetsItemRowsJob((int) $delivery->getKey()))->handle(
        app(SheetsItemRowWriter::class),
        app(SheetsDeliveryTelemetry::class),
        app(SheetsDeliveryAlerter::class),
    );

    $fresh = $delivery->fresh();

    // Retained, not failed and not pretended-delivered: the sweep picks it up
    // the moment the switch goes back on.
    expect($fresh->state)->toBe(SheetsSubmissionDelivery::STATE_PENDING)
        ->and($fresh->payload)->not->toBeNull()
        ->and($fresh->attempts)->toBe(0);

    Notification::assertNothingSent();
});

it('stops the sweep sending while suspended but still settles dead claims', function () {
    $stranded = opsDelivery([
        'state' => SheetsSubmissionDelivery::STATE_PROCESSING,
        'claim_token' => 'token',
        'claimed_at' => now()->subHour(),
    ]);

    $waiting = SheetsSubmissionDelivery::create([
        'form_integration_id' => $stranded->form_integration_id,
        'workspace_id' => $stranded->workspace_id,
        'state' => SheetsSubmissionDelivery::STATE_PENDING,
        'response_ref' => 'R-888',
        'expected_rows' => 3,
        'payload' => ['version' => 1, 'answers' => [], 'meta' => null],
        'created_at' => now()->subHour(),
    ]);

    config(['formy.sheets_item_rows.delivery_suspended' => true]);

    $this->artisan('sheets:recover-deliveries')->assertSuccessful();

    // A dead claim is an ambiguity an operator needs now; a waiting delivery is
    // work that can safely stay waiting.
    expect($stranded->fresh()->state)->toBe(SheetsSubmissionDelivery::STATE_UNCERTAIN)
        ->and($waiting->fresh()->state)->toBe(SheetsSubmissionDelivery::STATE_PENDING);

    Queue::assertNotPushed(DeliverSheetsItemRowsJob::class);
});

it('tells the owner about a delivery whose worker died, since the worker cannot', function () {
    opsDelivery([
        'state' => SheetsSubmissionDelivery::STATE_PROCESSING,
        'claim_token' => 'token',
        'claimed_at' => now()->subHour(),
    ]);

    $this->artisan('sheets:recover-deliveries')->assertSuccessful();

    Notification::assertSentTimes(SheetsRowsUncertainNotification::class, 1);
});

it('reports delivery health without exposing a single answer', function () {
    $delivery = opsDelivery(['state' => SheetsSubmissionDelivery::STATE_UNCERTAIN, 'error_code' => 'worker_lost']);

    $code = Artisan::call('sheets:delivery-status', ['--stuck' => true]);
    $output = Artisan::output();

    expect($code)->toBe(0)
        ->and($output)->toContain(SheetsSubmissionDelivery::STATE_UNCERTAIN)
        ->and($output)->toContain('worker_lost')
        // The reference is derived from the response id, carries no answer,
        // and is the one string that lets an owner find the rows in their
        // own sheet.
        ->and($output)->toContain($delivery->response_ref)
        // A support call happens on a shared screen. Nothing a respondent
        // typed, and no field an owner named, may be on it.
        ->and($output)->not->toContain('ספק')
        ->and($output)->not->toContain('סעיפים');
});

it('does not fail the scheduler because a customer revoked a token', function () {
    opsDelivery(['state' => SheetsSubmissionDelivery::STATE_FAILED_SAFE, 'error_code' => 'authorization_lost']);

    expect(Artisan::call('sheets:delivery-status'))->toBe(0);
});

it('says plainly when delivery is suspended, so nobody debugs a switch', function () {
    config(['formy.sheets_item_rows.delivery_suspended' => true]);
    opsDelivery();

    Artisan::call('sheets:delivery-status');

    expect(Artisan::output())->toContain('suspended');
});

it('keeps answers out of the operational log context', function () {
    $delivery = opsDelivery();

    $telemetry = app(SheetsDeliveryTelemetry::class);

    $captured = [];
    Illuminate\Support\Facades\Log::listen(function ($message) use (&$captured) {
        $captured[] = $message->context;
    });

    $telemetry->delivery(SheetsDeliveryTelemetry::SUCCEEDED, $delivery, [
        'answers' => ['supplier' => 'ספק', 'amount' => 100],
        'rows' => [['סכום' => 100]],
    ]);

    expect($captured)->toHaveCount(1);

    // Arrays are dropped wholesale rather than filtered, because the one thing
    // an operator will paste into a debug line is "just the row we sent".
    expect($captured[0])->not->toHaveKey('answers')
        ->and($captured[0])->not->toHaveKey('rows')
        ->and($captured[0]['expected_rows'])->toBe(3)
        ->and($captured[0]['event'])->toBe(SheetsDeliveryTelemetry::SUCCEEDED);
});

it('sends the rows a paused connection was holding once it is switched back on', function () {
    $delivery = opsDelivery([
        'state' => SheetsSubmissionDelivery::STATE_BLOCKED,
        'error_code' => 'connection_paused',
    ]);

    $integration = $delivery->formIntegration;
    $integration->update(['status' => FormIntegration::STATUS_INACTIVE]);
    expect(app(SheetsDeliveryResumer::class)->resumeIntegration($integration->fresh()))->toBe(0);
    $integration->update(['status' => FormIntegration::STATUS_ACTIVE]);

    $resumed = app(SheetsDeliveryResumer::class)->resumeIntegration($integration->fresh());

    // A pause parks responses. Resuming to find the paused week simply absent
    // from the sheet is how an owner ends up with an incomplete book.
    expect($resumed)->toBe(1)
        ->and($delivery->fresh()->state)->toBe(SheetsSubmissionDelivery::STATE_PENDING)
        ->and($delivery->fresh()->error_code)->toBeNull();

    Queue::assertPushed(DeliverSheetsItemRowsJob::class, 1);
});

it('refuses to resend a delivery whose outcome was never known', function () {
    $delivery = opsDelivery([
        'state' => SheetsSubmissionDelivery::STATE_UNCERTAIN,
        'error_code' => 'no_response_from_google',
    ]);

    $resumed = app(SheetsDeliveryResumer::class)->resumeIntegration($delivery->formIntegration);

    // The rows may already be in someone's books. A retry here is how one
    // invoice becomes six budget lines.
    expect($resumed)->toBe(0)
        ->and($delivery->fresh()->state)->toBe(SheetsSubmissionDelivery::STATE_UNCERTAIN);

    Queue::assertNotPushed(DeliverSheetsItemRowsJob::class);
});

it('refuses to resend a delivery that gave up its frozen answers', function () {
    $delivery = opsDelivery([
        'state' => SheetsSubmissionDelivery::STATE_FAILED_SAFE,
        'error_code' => 'rejected_by_google',
        'payload' => null,
    ]);

    $resumed = app(SheetsDeliveryResumer::class)->resumeIntegration($delivery->formIntegration);

    // Re-deriving answers from a response that may have changed since is
    // exactly what freezing them prevented.
    expect($resumed)->toBe(0)
        ->and($delivery->fresh()->state)->toBe(SheetsSubmissionDelivery::STATE_FAILED_SAFE);
});

it('retries a destination that was merely still being built', function () {
    $delivery = opsDelivery([
        'state' => SheetsSubmissionDelivery::STATE_BLOCKED,
        'error_code' => 'destination_not_ready',
    ]);

    $this->artisan('sheets:recover-deliveries')->assertSuccessful();

    expect($delivery->fresh()->state)->toBe(SheetsSubmissionDelivery::STATE_PENDING);
});

it('gives up retrying itself rather than spinning on a destination forever', function () {
    $delivery = opsDelivery([
        'state' => SheetsSubmissionDelivery::STATE_BLOCKED,
        'error_code' => 'destination_not_ready',
        'attempts' => 5,
    ]);

    $this->artisan('sheets:recover-deliveries')->assertSuccessful();

    // Still blocked, so it surfaces in --stuck for a person instead of
    // quietly re-queueing until the end of time.
    expect($delivery->fresh()->state)->toBe(SheetsSubmissionDelivery::STATE_BLOCKED);
});

it('does not email about a cause that clears without anyone', function () {
    $delivery = opsDelivery();
    opsFakeWriter(SheetsDeliveryOutcome::blocked('destination_not_ready'));

    (new DeliverSheetsItemRowsJob((int) $delivery->getKey()))->handle(
        app(SheetsItemRowWriter::class),
        app(SheetsDeliveryTelemetry::class),
        app(SheetsDeliveryAlerter::class),
    );

    // Mailing about self-healing faults is how a product teaches people to
    // filter its mail, and then the one alert that mattered goes unread too.
    Notification::assertNothingSent();
});

it('does email about a cause only a person can clear', function () {
    $delivery = opsDelivery();
    opsFakeWriter(SheetsDeliveryOutcome::blocked('google_disconnected'));

    (new DeliverSheetsItemRowsJob((int) $delivery->getKey()))->handle(
        app(SheetsItemRowWriter::class),
        app(SheetsDeliveryTelemetry::class),
        app(SheetsDeliveryAlerter::class),
    );

    Notification::assertSentTimes(SheetsDeliveryFailingNotification::class, 1);
});

it('recovers temporary Google preparation faults but never an uncertain append', function (string $code) {
    $waiting = opsDelivery([
        'state' => SheetsSubmissionDelivery::STATE_FAILED_SAFE,
        'error_code' => $code,
        'attempts' => 1,
    ]);
    $uncertain = SheetsSubmissionDelivery::create([
        'form_integration_id' => $waiting->form_integration_id,
        'workspace_id' => $waiting->workspace_id,
        'response_ref' => 'R-uncertain',
        'payload' => $waiting->payload,
        'state' => SheetsSubmissionDelivery::STATE_UNCERTAIN,
        'error_code' => $code,
        'attempts' => 1,
    ]);

    expect(app(SheetsDeliveryResumer::class)->resumeSelfHealing())->toBe(1)
        ->and($waiting->fresh()->state)->toBe(SheetsSubmissionDelivery::STATE_PENDING)
        ->and($uncertain->fresh()->state)->toBe(SheetsSubmissionDelivery::STATE_UNCERTAIN);
    Queue::assertPushed(DeliverSheetsItemRowsJob::class, 1);
})->with(['google_rate_limited', 'google_preparation_unavailable']);

it('rotates a bounded self-healing scan past permanently unavailable connections without refreshing retention', function (bool $alreadyChecked) {
    Http::fake();
    Http::preventStrayRequests();
    Mail::fake();
    $first = opsDelivery([
        'state' => SheetsSubmissionDelivery::STATE_BLOCKED,
        'error_code' => 'sheets_drive_waiting',
        'payload' => ['version' => 3, 'answers' => ['supplier' => 'Synthetic'], 'attachments' => []],
    ]);
    $connection = $first->formIntegration;
    $form = $connection->form;
    $connection->provider->update(['refresh_token' => '']);
    $rejected = [$first->id];
    for ($index = 0; $index < 200; $index++) {
        $submission = $form->submissions()->create(['status' => FormSubmission::STATUS_COMPLETED, 'data' => ['supplier' => 'Synthetic']]);
        $row = $first->replicate()->fill([
            'form_submission_id' => $submission->id,
            'response_ref' => SheetsSubmissionDelivery::referenceFor($submission->id),
        ]);
        $row->save();
        $rejected[] = $row->id;
    }
    $active = $connection->replicate();
    $active->save();
    $submission = $form->submissions()->create(['status' => FormSubmission::STATUS_COMPLETED, 'data' => ['supplier' => 'Recoverable']]);
    $valid = $first->replicate()->fill([
        'form_integration_id' => $active->id,
        'form_submission_id' => $submission->id,
        'response_ref' => SheetsSubmissionDelivery::referenceFor($submission->id),
        'error_code' => 'destination_not_ready',
        'payload' => ['version' => 1, 'answers' => ['supplier' => 'Recoverable'], 'meta' => null],
    ]);
    $valid->save();
    $connection->delete();
    DB::table('sheets_submission_deliveries')->whereIn('id', $rejected)->update(['updated_at' => now()->subDays(30)]);
    DB::table('sheets_submission_deliveries')->whereIn('id', [...$rejected, $valid->id])->update([
        'recovery_checked_at' => $alreadyChecked ? now()->subHour() : null,
    ]);
    $snapshot = fn () => DB::table('sheets_submission_deliveries')->whereIn('id', $rejected)->orderBy('id')->get()
        ->map(fn ($row) => Arr::except((array) $row, ['recovery_checked_at']))->all();
    $before = $snapshot();
    $allBefore = DB::table('sheets_submission_deliveries')->orderBy('id')->get()->toJson();

    $this->artisan('sheets:recover-deliveries', ['--dry-run' => true])->assertSuccessful();
    expect(DB::table('sheets_submission_deliveries')->orderBy('id')->get()->toJson())->toBe($allBefore);
    Queue::assertNotPushed(DeliverSheetsItemRowsJob::class);
    $resumer = app(SheetsDeliveryResumer::class);
    expect($resumer->resumeSelfHealing())->toBe(0)->and($snapshot())->toBe($before);
    Queue::assertNotPushed(DeliverSheetsItemRowsJob::class);
    expect($resumer->resumeSelfHealing())->toBe(1)
        ->and($snapshot())->toBe($before)
        ->and($valid->fresh()->state)->toBe(SheetsSubmissionDelivery::STATE_PENDING)
        ->and($valid->fresh()->getRawOriginal('recovery_checked_at'))->not->toBeNull()
        ->and(SheetsSubmissionDelivery::whereIn('id', $rejected)->whereNull('recovery_checked_at')->count())->toBe(0);
    Queue::assertPushed(DeliverSheetsItemRowsJob::class, 1);
    Queue::assertPushed(DeliverSheetsItemRowsJob::class, fn ($job) => $job->deliveryId === $valid->id);
    Http::assertNothingSent();
    Mail::assertNothingSent();
    Notification::assertNothingSent();
})->with(['never examined' => [false], 'previously examined' => [true]]);

it('alerts when temporary faults exhaust their bounded automatic recovery', function (string $code) {
    $delivery = opsDelivery(['attempts' => SheetsDeliveryResumer::MAX_AUTO_ATTEMPTS - 1]);
    opsFakeWriter(SheetsDeliveryOutcome::failedSafe($code));

    (new DeliverSheetsItemRowsJob($delivery->id))->handle(
        app(SheetsItemRowWriter::class),
        app(SheetsDeliveryTelemetry::class),
        app(SheetsDeliveryAlerter::class),
    );

    expect($delivery->fresh()->attempts)->toBe(SheetsDeliveryResumer::MAX_AUTO_ATTEMPTS)
        ->and(app(SheetsDeliveryResumer::class)->resumeSelfHealing())->toBe(0);
    Notification::assertSentTimes(SheetsDeliveryFailingNotification::class, 1);
})->with(['google_rate_limited', 'google_preparation_unavailable']);

it('will not let an operator resend everything at once by mistake', function () {
    expect(Artisan::call('sheets:retry-deliveries'))->toBe(1);
});

it('tells an operator how many rows a fixed connection is holding', function () {
    $delivery = opsDelivery([
        'state' => SheetsSubmissionDelivery::STATE_BLOCKED,
        'error_code' => 'google_disconnected',
    ]);

    Artisan::call('sheets:retry-deliveries', [
        '--integration' => $delivery->form_integration_id,
        '--dry-run' => true,
    ]);

    expect(Artisan::output())->toContain('Would resend 1');
    expect($delivery->fresh()->state)->toBe(SheetsSubmissionDelivery::STATE_BLOCKED);
});

it('warns an operator about rows that can never be resent', function () {
    $delivery = opsDelivery([
        'state' => SheetsSubmissionDelivery::STATE_BLOCKED,
        'error_code' => 'google_disconnected',
        'payload' => null,
    ]);

    Artisan::call('sheets:retry-deliveries', ['--integration' => $delivery->form_integration_id]);

    // Silence here reads as a bug: the operator sees a waiting row and a
    // resend that did nothing, with no way to tell why.
    expect(Artisan::output())->toContain('cannot be resent');
});

it('holds a resume request rather than acting on it while suspended', function () {
    $delivery = opsDelivery([
        'state' => SheetsSubmissionDelivery::STATE_BLOCKED,
        'error_code' => 'connection_paused',
    ]);

    config(['formy.sheets_item_rows.delivery_suspended' => true]);

    expect(app(SheetsDeliveryResumer::class)->resumeIntegration($delivery->formIntegration))->toBe(0)
        ->and($delivery->fresh()->state)->toBe(SheetsSubmissionDelivery::STATE_BLOCKED);
});
