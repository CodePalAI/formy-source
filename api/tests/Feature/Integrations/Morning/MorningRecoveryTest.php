<?php

use App\Jobs\Morning\IssueMorningDocumentJob;
use App\Models\Forms\FormSubmission;
use App\Models\Integration\FormIntegration;
use App\Models\Morning\MorningConnection;
use App\Models\Morning\MorningDocumentIssuance;
use App\Notifications\Morning\MorningIssuanceFailingNotification;
use App\Notifications\Morning\MorningUncertainIssuanceNotification;
use App\Service\Morning\MorningApiException;
use App\Service\Morning\MorningOutcome;
use App\Service\Morning\MorningValueException;
use Illuminate\Queue\MaxAttemptsExceededException;
use Illuminate\Support\Facades\Notification;

/**
 * What happens when the worker itself dies, and when a form quietly stops.
 *
 * Every other guard in this integration assumes the job runs to one of its
 * endings. These tests cover the two ways that assumption breaks: the process
 * is killed between the claim and the result, and the issuance fails so
 * consistently that nobody would ever learn about it from a screen they do not
 * open.
 */
beforeEach(function () {
    config(['morning.enabled' => true]);
    cache()->flush();
});

function morningRecoveryFixture(): array
{
    $user = test()->actingAsTierUser('enterprise');
    $workspace = test()->createUserWorkspace($user);
    $form = test()->createForm($user, $workspace);
    $connection = MorningConnection::factory()->verified()->create(['workspace_id' => $workspace->id]);

    $integration = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'morning',
        'status' => FormIntegration::STATUS_ACTIVE,
        'logic' => [],
        'data' => ['connection_id' => $connection->id],
    ]);

    return [$user, $workspace, $form, $integration, $connection];
}

function morningRecoveryIssuance(array $fixture, array $attributes = []): MorningDocumentIssuance
{
    [, $workspace, $form, $integration, $connection] = $fixture;

    $submission = $form->submissions()->create([
        'data' => ['x' => 'y'],
        'status' => FormSubmission::STATUS_COMPLETED,
    ]);

    return MorningDocumentIssuance::create(array_merge([
        'form_integration_id' => $integration->id,
        'form_submission_id' => $submission->id,
        'morning_connection_id' => $connection->id,
        'workspace_id' => $workspace->id,
        'state' => MorningDocumentIssuance::STATE_PENDING,
        'reference' => 'FORMY-' . $integration->id . '-' . $submission->id,
    ], $attributes));
}

// --- a worker that dies mid-flight ---------------------------------------

it('settles a claimed row as uncertain when the worker is killed', function () {
    Notification::fake();

    $issuance = morningRecoveryIssuance(morningRecoveryFixture());
    $issuance->claim();

    // What the queue does when the process is killed out of band: SIGALRM on
    // the worker timeout, an OOM kill, a deploy, a reclaimed spot instance.
    // The job's own catch block never runs.
    (new IssueMorningDocumentJob($issuance->id))->failed(new RuntimeException('worker died'));

    $issuance->refresh();

    // Never failed_safe: the claim was taken, so a document may exist and a
    // retry button would be an invitation to issue it twice.
    expect($issuance->state)->toBe(MorningDocumentIssuance::STATE_UNCERTAIN);
    expect($issuance->error_code)->toBe('worker_lost');
    expect($issuance->isRetryable())->toBeFalse();
    expect($issuance->needsReview())->toBeTrue();

    Notification::assertSentTimes(MorningUncertainIssuanceNotification::class, 1);
});

it('leaves an already settled row alone when the handler fires late', function () {
    Notification::fake();

    $issuance = morningRecoveryIssuance(morningRecoveryFixture());
    $token = $issuance->claim();
    $issuance->finish($token, MorningDocumentIssuance::STATE_SUCCEEDED, [
        'document_id' => 'doc-1',
    ]);

    (new IssueMorningDocumentJob($issuance->id))->failed(new RuntimeException('late'));

    $issuance->refresh();

    // A job that threw after writing its result still reaches failed(). It
    // must not overwrite a succeeded document with an alarm.
    expect($issuance->state)->toBe(MorningDocumentIssuance::STATE_SUCCEEDED);
    expect($issuance->document_id)->toBe('doc-1');
    Notification::assertNothingSent();
});

// --- the sweep for rows the queue forgot ---------------------------------

it('sweeps a long stranded processing row into uncertain', function () {
    Notification::fake();

    $issuance = morningRecoveryIssuance(morningRecoveryFixture());
    $issuance->claim();
    $issuance->forceFill(['claimed_at' => now()->subHours(3), 'updated_at' => now()->subHours(3)])->saveQuietly();

    $this->artisan('morning:recover-stranded')->assertSuccessful();

    $issuance->refresh();

    expect($issuance->state)->toBe(MorningDocumentIssuance::STATE_UNCERTAIN);
    expect($issuance->error_code)->toBe('worker_lost');
    Notification::assertSentTimes(MorningUncertainIssuanceNotification::class, 1);
});

it('sweeps a never dispatched pending row into failed_safe', function () {
    $issuance = morningRecoveryIssuance(morningRecoveryFixture());
    $issuance->forceFill(['created_at' => now()->subHours(6), 'updated_at' => now()->subHours(6)])->saveQuietly();

    $this->artisan('morning:recover-stranded')->assertSuccessful();

    $issuance->refresh();

    // Nothing was ever sent, so a retry is exactly the right offer.
    expect($issuance->state)->toBe(MorningDocumentIssuance::STATE_FAILED_SAFE);
    expect($issuance->error_code)->toBe('never_dispatched');
    expect($issuance->isRetryable())->toBeTrue();
});

it('does not touch a row that is merely busy', function () {
    $issuance = morningRecoveryIssuance(morningRecoveryFixture());
    $issuance->claim();

    $this->artisan('morning:recover-stranded')->assertSuccessful();

    // A live worker making its fifth sequential provider call looks exactly
    // like a stranded row apart from its age. Sweeping it would settle a row
    // out from under a worker that is about to create a document.
    expect($issuance->refresh()->state)->toBe(MorningDocumentIssuance::STATE_PROCESSING);
});

it('reports without writing when asked to dry run', function () {
    Notification::fake();

    $issuance = morningRecoveryIssuance(morningRecoveryFixture());
    $issuance->claim();
    $issuance->forceFill(['claimed_at' => now()->subHours(3), 'updated_at' => now()->subHours(3)])->saveQuietly();

    $this->artisan('morning:recover-stranded', ['--dry-run' => true])->assertSuccessful();

    expect($issuance->refresh()->state)->toBe(MorningDocumentIssuance::STATE_PROCESSING);
    Notification::assertNothingSent();
});

// --- a form that stopped issuing -----------------------------------------

it('tells the admins their form stopped issuing documents', function () {
    Notification::fake();

    $fixture = morningRecoveryFixture();
    $issuance = morningRecoveryIssuance($fixture, ['state' => MorningDocumentIssuance::STATE_FAILED_SAFE]);

    app(\App\Service\Morning\MorningIssuanceAlerter::class)->alertFailing($issuance, 'המחיר ליחידה חסר');

    Notification::assertSentTimes(MorningIssuanceFailingNotification::class, 1);
});

it('does not mail once per submission while a form stays broken', function () {
    Notification::fake();

    $fixture = morningRecoveryFixture();
    $alerter = app(\App\Service\Morning\MorningIssuanceAlerter::class);

    // A broken mapping fails identically on every submission. Alerting per row
    // would turn one misconfiguration into a mailbox full of the same message.
    foreach (range(1, 3) as $ignored) {
        $alerter->alertFailing(
            morningRecoveryIssuance($fixture, ['state' => MorningDocumentIssuance::STATE_FAILED_SAFE]),
            'המחיר ליחידה חסר',
        );
    }

    Notification::assertSentTimes(MorningIssuanceFailingNotification::class, 1);
});

it('leaves a live worker alone when the queue redelivers the same message', function () {
    Notification::fake();

    $issuance = morningRecoveryIssuance(morningRecoveryFixture());
    $issuance->claim();

    // With tries = 1, *any* redelivery reaches failed() without running
    // handle() — and a job that simply outran the queue's retry_after is still
    // very much alive, possibly mid-POST /documents. Settling here would null
    // the claim token out from under it, so the real document id it is about
    // to write would be silently discarded.
    (new IssueMorningDocumentJob($issuance->id))->failed(new MaxAttemptsExceededException('redelivered'));

    expect($issuance->refresh()->state)->toBe(MorningDocumentIssuance::STATE_PROCESSING);
    Notification::assertNothingSent();
});

it('does not cancel a row an admin just asked to retry', function () {
    $issuance = morningRecoveryIssuance(morningRecoveryFixture(), [
        'state' => MorningDocumentIssuance::STATE_FAILED_SAFE,
        'error_code' => 'rejected',
    ]);

    // The row is old — that is the whole point of a retry, which happens hours
    // or days after the failure. Ageing the sweep off created_at made every
    // retry and every plan-restore reprocess eligible the instant it was
    // queued, and the sweep beat the worker to it whenever the queue was busy.
    $issuance->forceFill(['created_at' => now()->subDays(30)])->saveQuietly();

    expect($issuance->requeue())->toBeTrue();

    $this->artisan('morning:recover-stranded')->assertSuccessful();

    expect($issuance->refresh()->state)->toBe(MorningDocumentIssuance::STATE_PENDING);
});

it('does not raise a fiscal alarm when the claim was already lost', function () {
    Notification::fake();

    $issuance = morningRecoveryIssuance(morningRecoveryFixture());
    $token = $issuance->claim();
    $issuance->finish($token, MorningDocumentIssuance::STATE_SUCCEEDED, ['document_id' => 'doc-9']);

    // Anything that throws after the row was settled walks into the job's
    // catch-all, which calls markUncertain with a token that no longer
    // matches. The write correctly does nothing; the telemetry and the email
    // must do nothing too, or a succeeded document gets reported to the owner
    // as "may or may not exist, do not re-issue".
    $job = new IssueMorningDocumentJob($issuance->id);
    $method = new ReflectionMethod($job, 'markUncertain');
    $method->invoke($job, $issuance, $token, 'job_failed', 'mail transport died');

    expect($issuance->refresh()->state)->toBe(MorningDocumentIssuance::STATE_SUCCEEDED);
    Notification::assertNothingSent();
});

it('stays quiet about a Morning outage, and keeps the alert slot for a real fault', function () {
    Notification::fake();

    $fixture = morningRecoveryFixture();
    $alerter = app(\App\Service\Morning\MorningIssuanceAlerter::class);

    // A transport blip and a deleted form field are different problems. If the
    // blip took the day's single alert slot, the fault that actually needs
    // fixing would go unreported for 24 hours.
    $alerter->alertFailing(morningRecoveryIssuance($fixture, [
        'state' => MorningDocumentIssuance::STATE_FAILED_SAFE,
        'error_code' => 'client_sync_failed',
    ]), 'transient');

    $alerter->alertFailing(morningRecoveryIssuance($fixture, [
        'state' => MorningDocumentIssuance::STATE_FAILED_SAFE,
        'error_code' => 'configuration_invalid',
    ]), 'real');

    Notification::assertSentTimes(MorningIssuanceFailingNotification::class, 2);
});

it('classifies a retryable provider failure as not worth an email', function () {
    // Pins the discriminator the job now branches on, so a future change to
    // the enum cannot quietly turn outage noise back into customer email.
    $transient = new MorningApiException(MorningOutcome::RETRYABLE, 'rate_limited', 'slow down');
    $definitive = new MorningApiException(MorningOutcome::FAILED_SAFE, 'rejected', 'bad request');

    expect($transient->outcome)->not->toBe(MorningOutcome::FAILED_SAFE);
    expect($definitive->outcome)->toBe(MorningOutcome::FAILED_SAFE);
});

// --- the message a person actually reads ---------------------------------

it('records a mapping failure in words instead of a field path', function () {
    $exception = new MorningValueException('income.unit_price', 'missing');

    // The audit trail used to store the raw path, so the history screen showed
    // a row whose entire explanation was the string "income.unit_price".
    expect($exception->getMessage())->not->toContain('income.unit_price');
    expect($exception->getMessage())->toContain('the unit price');

    // The machine-readable half is unchanged: the API still reports the path.
    expect($exception->toArray()['field'])->toBe('income.unit_price');
});

it('names the field in Hebrew for a Hebrew workspace', function () {
    app()->setLocale('he');

    $exception = new MorningValueException('income.unit_price', 'missing');

    expect($exception->getMessage())->toContain('המחיר ליחידה');
    expect($exception->getMessage())->not->toContain('income.unit_price');
});

it('falls back to the path when a field has no name yet', function () {
    $exception = new MorningValueException('income.something_new', 'missing');

    expect($exception->getMessage())->toContain('income.something_new');
});

// --- the timing contract with the queue ---

it('gives an issuance longer than the worker default but less than the broker allows', function () {
    $job = new IssueMorningDocumentJob(1);

    // One issuance can spend four round trips at the provider, each bounded at
    // connect + request. The worker's 120s default can expire during the POST
    // that creates the document, which costs the customer a manual
    // reconciliation for what was only a slow provider.
    $worstCaseProviderChain = 4 * (
        config('morning.timeouts.connect') + config('morning.timeouts.request')
    );

    expect($job->timeout)->toBeGreaterThan($worstCaseProviderChain);

    // The other side of the bound matters more: above retry_after the broker
    // hands the same message to a second worker while the first is still
    // posting, and two workers posting one document is a duplicate invoice.
    expect($job->timeout)->toBeLessThan((int) config('queue.connections.redis.retry_after'));
});
