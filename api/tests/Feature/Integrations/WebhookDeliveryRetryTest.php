<?php

declare(strict_types=1);

/*
| A webhook receiver that is down, slow or rate limiting is retried for a day,
| on the schedule /features/webhooks publishes, and the owner hears once how
| the delivery ended. A receiver that refuses the request outright is not
| retried: the owner should hear about a wrong URL now, not tomorrow.
*/

use App\Jobs\Integrations\DeliverWebhookJob;
use App\Mail\Forms\FormIntegrationsEventCreationConfirmationMail;
use App\Models\Forms\Form;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormIntegrationsEvent;
use App\Service\Security\UnresolvedWebhookHostException;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;

/** @return array{0: Form, 1: FormIntegration} */
function webhookRetryFixture(object $test, array $data = [], array $formData = []): array
{
    $user = $test->actingAsProUser();
    $workspace = $test->createUserWorkspace($user);
    $form = $test->createForm($user, $workspace, $formData);
    $integration = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'webhook',
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => array_merge(['webhook_url' => 'https://93.184.216.34/hooks/formy'], $data),
    ]);

    return [$form, $integration];
}

/** A queued attempt, as the worker would run it the given time. */
function webhookRetryAttempt(Form $form, FormIntegration $integration, int $attempt, array $answers = []): DeliverWebhookJob
{
    $job = (new DeliverWebhookJob($form, $answers, [], false, $integration->id, 'delivery-0001'))
        ->withFakeQueueInteractions();
    $job->job->attempts = $attempt;

    return $job;
}

function webhookRetryEvents(FormIntegration $integration)
{
    return FormIntegrationsEvent::query()->where('integration_id', $integration->id)->get();
}

it('signs, names and identifies every delivery', function () {
    Http::fake(['*' => Http::response(['ok' => true], 200)]);
    [$form, $integration] = webhookRetryFixture($this, ['webhook_secret' => 'a-long-enough-secret']);

    $this->postJson(route('forms.answer', $form->slug), $this->generateFormSubmissionData($form))
        ->assertSuccessful();

    Http::assertSentCount(1);
    $request = Http::recorded()[0][0];
    $body = $request->body();

    expect($request->header('X-Formy-Event'))->toBe(['form.submission.created']);
    expect($request->header('User-Agent')[0])->toStartWith('Formy-Webhooks/');
    $deliveryId = $request->header('X-Formy-Delivery')[0];
    expect($deliveryId)->toMatch('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/');

    // What the code samples on /features/webhooks verify.
    expect($request->header('X-Formy-Signature')[0])->toMatch('/^t=(\d+),v1=([0-9a-f]{64})$/');
    preg_match('/^t=(\d+),v1=([0-9a-f]{64})$/', $request->header('X-Formy-Signature')[0], $signature);
    expect(hash_equals(hash_hmac('sha256', $signature[1] . '.' . $body, 'a-long-enough-secret'), $signature[2]))->toBeTrue();
    expect(abs(time() - (int) $signature[1]))->toBeLessThan(300);

    // Receivers built on the original body-only signature keep working.
    expect($request->header('X-Webhook-Signature'))
        ->toBe(['sha256=' . hash_hmac('sha256', $body, 'a-long-enough-secret')]);

    $events = webhookRetryEvents($integration);
    expect($events)->toHaveCount(1);
    expect($events[0]->status)->toBe(FormIntegrationsEvent::STATUS_SUCCESS);
    expect($events[0]->data->delivery_id)->toBe($deliveryId);
    expect($events[0]->data->attempts)->toBe(1);
    expect($events[0]->data->reason ?? null)->toBeNull();
});

it('sends no signature headers when the owner set no secret', function () {
    Http::fake(['*' => Http::response('', 200)]);
    [$form, $integration] = webhookRetryFixture($this);

    webhookRetryAttempt($form, $integration, 1)->handle();

    $request = Http::recorded()[0][0];
    expect($request->hasHeader('X-Formy-Signature'))->toBeFalse();
    expect($request->hasHeader('X-Webhook-Signature'))->toBeFalse();
    expect($request->header('X-Formy-Delivery'))->toBe(['delivery-0001']);
});

it('waits and tries again while the receiver is down, without alarming the owner yet', function () {
    Mail::fake();
    Http::fake(['*' => Http::response('maintenance', 503)]);
    [$form, $integration] = webhookRetryFixture($this);

    $job = webhookRetryAttempt($form, $integration, 1);
    $job->handle();

    $job->assertReleased();
    expect($job->job->releaseDelay)->toBeGreaterThanOrEqual(30)->toBeLessThanOrEqual(33);
    expect(webhookRetryEvents($integration))->toBeEmpty();
    Mail::assertNothingOutgoing();
});

it('records a delivery that got through on a retry, under the same delivery id', function () {
    Http::fake(['*' => Http::sequence()->push('down', 502)->push('', 200)]);
    [$form, $integration] = webhookRetryFixture($this);

    $first = webhookRetryAttempt($form, $integration, 1);
    $first->handle();
    $first->assertReleased();

    $second = webhookRetryAttempt($form, $integration, 2);
    $second->handle();
    $second->assertNotReleased();

    $deliveryIds = collect(Http::recorded())->map(fn ($pair) => $pair[0]->header('X-Formy-Delivery')[0]);
    expect($deliveryIds->all())->toBe(['delivery-0001', 'delivery-0001']);

    $events = webhookRetryEvents($integration);
    expect($events)->toHaveCount(1);
    expect($events[0]->status)->toBe(FormIntegrationsEvent::STATUS_SUCCESS);
    expect($events[0]->data->reason)->toBe('delivered_after_retry');
    expect($events[0]->data->attempts)->toBe(2);
});

it('tells the owner once, after the last scheduled attempt fails', function () {
    Mail::fake();
    Http::fake(['*' => Http::response('still down', 503)]);
    [$form, $integration] = webhookRetryFixture($this);

    $job = webhookRetryAttempt($form, $integration, count(DeliverWebhookJob::ATTEMPT_SCHEDULE));
    $job->handle();

    $job->assertNotReleased();
    $events = webhookRetryEvents($integration);
    expect($events)->toHaveCount(1);
    expect($events[0]->status)->toBe(FormIntegrationsEvent::STATUS_ERROR);
    expect($events[0]->data->attempts)->toBe(8);
    expect($events[0]->data->delivery_id)->toBe('delivery-0001');
    expect($events[0]->data->status)->toBe(503);

    Mail::assertQueued(FormIntegrationsEventCreationConfirmationMail::class, 1);
    $alert = (new FormIntegrationsEventCreationConfirmationMail($events[0]))->render();
    expect($alert)->toContain(trans('messages.mail.integration_issue.retried', ['attempts' => 8], 'he'));
});

it('does not retry a request the receiver refused', function (int $status) {
    Mail::fake();
    Http::fake(['*' => Http::response('no such hook', $status)]);
    [$form, $integration] = webhookRetryFixture($this);

    $job = webhookRetryAttempt($form, $integration, 1);
    $job->handle();

    $job->assertNotReleased();
    $events = webhookRetryEvents($integration);
    expect($events)->toHaveCount(1);
    expect($events[0]->status)->toBe(FormIntegrationsEvent::STATUS_ERROR);
    expect($events[0]->data->attempts)->toBe(1);
    Mail::assertQueued(FormIntegrationsEventCreationConfirmationMail::class, 1);

    $alert = (new FormIntegrationsEventCreationConfirmationMail($events[0]))->render();
    expect($alert)->not->toContain(trans('messages.mail.integration_issue.retried', ['attempts' => 1], 'he'));
})->with([400, 401, 403, 404, 410, 422]);

it('emails about a failing webhook once a day per cause, and says so', function () {
    Mail::fake();
    Http::fake(['*' => Http::sequence()
        ->push('gone', 404)
        ->push('gone', 404)
        ->push('who are you', 401)
        ->push('gone', 404)]);
    [$form, $integration] = webhookRetryFixture($this);

    // A dead URL fails every response the same way: each one is on the
    // record, but the owner is told once rather than once per response.
    webhookRetryAttempt($form, $integration, 1)->handle();
    webhookRetryAttempt($form, $integration, 1)->handle();
    expect(webhookRetryEvents($integration))->toHaveCount(2);
    Mail::assertQueued(FormIntegrationsEventCreationConfirmationMail::class, 1);

    // A different fault is a different problem to hear about.
    webhookRetryAttempt($form, $integration, 1)->handle();
    Mail::assertQueued(FormIntegrationsEventCreationConfirmationMail::class, 2);

    // Nothing notices a repair, so a fault that persists is raised again.
    $this->travel(25)->hours();
    webhookRetryAttempt($form, $integration, 1)->handle();
    Mail::assertQueued(FormIntegrationsEventCreationConfirmationMail::class, 3);

    $alert = (new FormIntegrationsEventCreationConfirmationMail(webhookRetryEvents($integration)->first()))->render();
    expect($alert)->toContain(trans('messages.mail.integration_issue.webhook_once_a_day', [], 'he'));
});

it('counts each webhook\'s failures apart, and leaves other integrations\' alerts alone', function () {
    Mail::fake();
    Http::fake(['*' => Http::response('gone', 404)]);
    [$form, $integration] = webhookRetryFixture($this);
    $second = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'webhook',
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => ['webhook_url' => 'https://93.184.216.34/hooks/other'],
    ]);

    webhookRetryAttempt($form, $integration, 1)->handle();
    webhookRetryAttempt($form, $second, 1)->handle();
    Mail::assertQueued(FormIntegrationsEventCreationConfirmationMail::class, 2);

    $slack = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'slack',
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => ['slack_webhook_url' => 'https://hooks.slack.com/services/T000/B000/XXXX'],
    ]);
    foreach ([1, 2] as $ignored) {
        FormIntegrationsEvent::create([
            'integration_id' => $slack->id,
            'status' => FormIntegrationsEvent::STATUS_ERROR,
            'data' => ['message' => 'failed', 'status' => 404],
        ]);
    }
    Mail::assertQueued(FormIntegrationsEventCreationConfirmationMail::class, 4);

    $slackAlert = (new FormIntegrationsEventCreationConfirmationMail(webhookRetryEvents($slack)->first()))->render();
    expect($slackAlert)->not->toContain(trans('messages.mail.integration_issue.webhook_once_a_day', [], 'he'));
});

it('retries what is only temporary', function (int $status) {
    Http::fake(['*' => Http::response('', $status)]);
    [$form, $integration] = webhookRetryFixture($this);

    $job = webhookRetryAttempt($form, $integration, 3);
    $job->handle();

    $job->assertReleased();
    expect($job->job->releaseDelay)->toBeGreaterThanOrEqual(480)->toBeLessThanOrEqual(528);
    expect(webhookRetryEvents($integration))->toBeEmpty();
})->with([408, 425, 429, 500, 502, 503, 504]);

it('retries a receiver it could not reach', function () {
    Http::fake(['*' => Http::failedConnection('cURL error 28: Operation timed out after 10001 milliseconds')]);
    [$form, $integration] = webhookRetryFixture($this);

    $job = webhookRetryAttempt($form, $integration, 1);
    $job->handle();

    $job->assertReleased();
    expect(webhookRetryEvents($integration))->toBeEmpty();
});

it('treats a host that does not resolve yet as temporary, and a forbidden address as permanent', function () {
    expect(DeliverWebhookJob::isRetryable(new UnresolvedWebhookHostException('unresolved')))->toBeTrue();
    expect(DeliverWebhookJob::isRetryable(new InvalidArgumentException('private address')))->toBeFalse();
    expect(DeliverWebhookJob::isRetryable(new RuntimeException('our bug')))->toBeFalse();
});

it('spreads its attempts over the day it publishes', function () {
    $schedule = DeliverWebhookJob::ATTEMPT_SCHEDULE;

    expect((new ReflectionClass(DeliverWebhookJob::class))->getProperty('tries')->getDefaultValue())
        ->toBe(count($schedule));
    expect($schedule[0])->toBe(0);
    expect(end($schedule))->toBe(86400);

    foreach (range(2, count($schedule)) as $attempt) {
        $gap = $schedule[$attempt - 1] - $schedule[$attempt - 2];
        foreach (range(1, 20) as $sample) {
            expect(DeliverWebhookJob::delayBeforeAttempt($attempt))
                ->toBeGreaterThanOrEqual($gap)
                ->toBeLessThanOrEqual($gap + intdiv($gap, 10));
        }
    }
});

it('keeps to the schedule when an attempt dies before it can settle', function () {
    // The worker's own default retries at once, which burns all eight
    // attempts within a second. These gaps are written into the queued
    // payload, so a worker still on the previous release honours them too.
    [$form, $integration] = webhookRetryFixture($this);
    $job = new DeliverWebhookJob($form, [], [], false, $integration->id, 'delivery-0001');
    $schedule = DeliverWebhookJob::ATTEMPT_SCHEDULE;

    expect($job->backoff())->toHaveCount(count($schedule) - 1);
    foreach ($job->backoff() as $index => $gap) {
        expect($gap)->toBe($schedule[$index + 1] - $schedule[$index]);
    }
    expect(app('queue')->connection()->getJobBackoff($job))->toBe('30,90,480,3000,10800,28800,43200');
});

it('does not deliver a response deleted while its retry was waiting', function () {
    Http::fake(['*' => Http::response('', 200)]);
    [$form, $integration] = webhookRetryFixture($this);
    $submission = $form->submissions()->create(['data' => []]);
    $submissionId = $submission->id;
    $submission->delete();

    webhookRetryAttempt($form, $integration, 2, ['submission_id' => $submissionId])->handle();

    Http::assertNothingSent();
    expect(webhookRetryEvents($integration))->toBeEmpty();
});

it('drops the delivery once its webhook or its form is deleted', function (string $what) {
    Http::fake(['*' => Http::response('', 200)]);
    [$form, $integration] = webhookRetryFixture($this);
    $what === 'integration' ? $integration->delete() : $form->delete();

    webhookRetryAttempt($form, $integration, 2)->handle();

    Http::assertNothingSent();
    expect(webhookRetryEvents($integration))->toBeEmpty();
})->with(['integration', 'form']);

it('notes a delivery dropped because the owner paused the webhook', function () {
    Http::fake(['*' => Http::response('', 200)]);
    [$form, $integration] = webhookRetryFixture($this);
    $integration->update(['status' => FormIntegration::STATUS_INACTIVE]);

    webhookRetryAttempt($form, $integration, 2)->handle();

    Http::assertNothingSent();
    $events = webhookRetryEvents($integration);
    expect($events)->toHaveCount(1);
    expect($events[0]->status)->toBe(FormIntegrationsEvent::STATUS_SKIPPED);
    expect($events[0]->data->reason)->toBe('integration_inactive');
});

it('delivers a retry to the URL the owner fixed in the meantime', function () {
    Http::fake(['*' => Http::response('', 200)]);
    [$form, $integration] = webhookRetryFixture($this);
    $integration->update(['data' => ['webhook_url' => 'https://93.184.216.35/hooks/fixed']]);

    webhookRetryAttempt($form, $integration, 2)->handle();

    Http::assertSent(fn (Request $request) => $request->url() === 'https://93.184.216.35/hooks/fixed');
});

it('names an edit of a completed response as an update', function () {
    Http::fake(['*' => Http::response('', 200)]);
    [$form] = webhookRetryFixture($this, [], ['editable_submissions' => true]);

    $created = $this->postJson(route('forms.answer', $form), $this->generateFormSubmissionData($form))
        ->assertSuccessful();

    $edit = $this->generateFormSubmissionData($form);
    $edit['submission_id'] = $created->json('submission_id');
    $edit['expected_submission_revision'] = $created->json('submission_revision');
    $this->postJson(route('forms.answer', $form), $edit)->assertSuccessful();

    $events = collect(Http::recorded())->map(fn ($pair) => $pair[0]->header('X-Formy-Event')[0]);
    expect($events->all())->toBe(['form.submission.created', 'form.submission.updated']);

    $bodies = collect(Http::recorded())->map(fn ($pair) => json_decode($pair[0]->body(), true));
    expect($bodies[0]['submission_id'])->toBe($bodies[1]['submission_id']);
});

it('gives every webhook its own queued delivery', function () {
    Queue::fake([DeliverWebhookJob::class]);
    Http::fake();
    [$form, $integration] = webhookRetryFixture($this);

    $this->postJson(route('forms.answer', $form->slug), $this->generateFormSubmissionData($form))
        ->assertSuccessful();

    Http::assertNothingSent();
    Queue::assertPushed(DeliverWebhookJob::class, 1);
    Queue::assertPushed(DeliverWebhookJob::class, fn (DeliverWebhookJob $job) => $job->formIntegrationId === $integration->id
        && $job->isEdit === false
        && $job->deliveryId !== '');
});

it('keeps Formy\'s own headers out of the owner\'s custom headers', function (string $header) {
    $user = $this->actingAsProUser();
    $workspace = $this->createUserWorkspace($user);
    $form = $this->createForm($user, $workspace);

    $this->postJson(route('open.forms.integrations.create', $form), [
        'status' => 'active',
        'integration_id' => 'webhook',
        'logic' => null,
        'data' => [
            'webhook_url' => 'https://93.184.216.34/hooks/formy',
            'webhook_headers' => [$header => 'spoofed'],
        ],
    ])->assertUnprocessable();
})->with(['X-Formy-Signature', 'x-formy-event', 'X-Formy-Delivery']);
