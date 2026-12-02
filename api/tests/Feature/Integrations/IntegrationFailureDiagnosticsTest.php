<?php

declare(strict_types=1);

/*
| A failed delivery is logged for engineering, and that log reaches Sentry.
| A webhook's URL is its credential and a transport quotes the URL it called:
| FORMY-PHP-3H carried a Google Apps Script deployment URL whole. What is
| logged names the host and the status, never the path, query or credentials
| of the URL. The owner's own integration history keeps the full reason.
*/

use App\Events\Forms\FormSubmitted;
use App\Integrations\Handlers\SlackIntegration;
use App\Integrations\Handlers\TelegramIntegration;
use App\Jobs\Integrations\DeliverWebhookJob;
use App\Models\Integration\FormIntegration;
use App\Models\Integration\FormIntegrationsEvent;
use App\Models\OAuthProvider;
use App\Service\Observability\AutomationDeliveryReporter;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/** Records what reaches the error log, as the calls were made. */
function integrationDiagnosticsRecorder(): ArrayObject
{
    // The owner's alert for a failed delivery is mail, which the log spy would
    // leave without a transport.
    Mail::fake();
    $calls = new ArrayObject();
    Log::spy()->shouldReceive('error')->andReturnUsing(function (string $line, array $context = []) use ($calls): void {
        $calls[] = [$line, json_encode($context, JSON_UNESCAPED_SLASHES)];
    });

    return $calls;
}

/** Everything the error-log calls with this line carried, as one string. */
function integrationDiagnosticsLogged(ArrayObject $calls, string $message): string
{
    return implode("\n", array_column(array_filter((array) $calls, static fn (array $call) => $call[0] === $message), 1));
}

it('reduces every URL in a failure message to its scheme and host', function () {
    expect(AutomationDeliveryReporter::redactUrls('cURL error 28: timed out for https://script.google.com/macros/s/AKfyc-secret-fixture/exec'))
        ->toBe('cURL error 28: timed out for https://script.google.com/[redacted]')
        ->and(AutomationDeliveryReporter::redactUrls('POST https://owner:secret-fixture@hooks.example.test/in failed'))
        ->toBe('POST https://hooks.example.test/[redacted] failed')
        ->and(AutomationDeliveryReporter::redactUrls('for https://hooks.example.test?token=secret-fixture#part'))
        ->toBe('for https://hooks.example.test/[redacted]')
        ->and(AutomationDeliveryReporter::redactUrls('for https://hooks.example.test:8443#secret-fixture'))
        ->toBe('for https://hooks.example.test:8443/[redacted]')
        ->and(AutomationDeliveryReporter::redactUrls('https://hook.eu1.make.com/abc123def'))
        ->toBe('https://hook.eu1.make.com/[redacted]');
});

it('logs a webhook that failed for good by its host, and keeps the whole reason for its owner', function () {
    $calls = integrationDiagnosticsRecorder();
    Http::fake(['*' => Http::failedConnection('cURL error 28: Operation timed out for https://93.184.216.34/hooks/formy?token=secret-fixture')]);
    $user = $this->actingAsProUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    $integration = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'webhook',
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => ['webhook_url' => 'https://93.184.216.34/hooks/formy?token=secret-fixture'],
    ]);

    $job = (new DeliverWebhookJob($form, [], [], false, $integration->id, 'delivery-0001'))->withFakeQueueInteractions();
    $job->job->attempts = count(DeliverWebhookJob::ATTEMPT_SCHEDULE);
    $job->handle();

    $logged = integrationDiagnosticsLogged($calls, 'Integration failed');
    expect($logged)->toContain('https://93.184.216.34/[redacted]')
        ->and($logged)->not->toContain('secret-fixture')
        ->and($logged)->not->toContain('/hooks/formy');

    $event = FormIntegrationsEvent::query()->where('integration_id', $integration->id)->sole();
    expect($event->status)->toBe(FormIntegrationsEvent::STATUS_ERROR)
        ->and($event->data->reason)->toContain('https://93.184.216.34/hooks/formy?token=secret-fixture');
});

it('logs a refused webhook by its status, never by the receiver\'s answer', function () {
    $calls = integrationDiagnosticsRecorder();
    Http::fake(['*' => Http::response("rejected\n1 production.INFO: StudioStartingAnswered x\r\n1 production.WARNING: PdfRenderFailed: x", 422)]);
    $user = $this->actingAsProUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    $integration = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'webhook',
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => ['webhook_url' => 'https://93.184.216.34/hooks/formy'],
    ]);

    $job = (new DeliverWebhookJob($form, [], [], false, $integration->id, 'delivery-0002'))->withFakeQueueInteractions();
    $job->handle();

    $logged = integrationDiagnosticsLogged($calls, 'Integration failed');
    expect($logged)->toContain('"message":"HTTP request returned status code 422"')
        ->and($logged)->toContain('"status":422')
        ->and($logged)->not->toContain('production.')
        ->and($logged)->not->toContain('rejected');
});

it('logs any other failure reason on one line', function () {
    $calls = integrationDiagnosticsRecorder();
    Http::fake(['*' => Http::failedConnection("cURL error 6: could not resolve\n1 production.INFO: StudioStartingAnswered x\u{2028}end")]);
    $user = $this->actingAsProUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    $integration = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'webhook',
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => ['webhook_url' => 'https://93.184.216.34/hooks/formy'],
    ]);

    $job = (new DeliverWebhookJob($form, [], [], false, $integration->id, 'delivery-0003'))->withFakeQueueInteractions();
    $job->job->attempts = count(DeliverWebhookJob::ATTEMPT_SCHEDULE);
    $job->handle();

    $message = json_decode(integrationDiagnosticsLogged($calls, 'Integration failed'), true)['message'];
    expect($message)->toBe('cURL error 6: could not resolve 1 production.INFO: StudioStartingAnswered x end');
});

it('logs a chat notification that failed by its host and status, without the receiver\'s whole answer', function () {
    $calls = integrationDiagnosticsRecorder();
    $user = $this->actingAsProUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    $integration = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'slack',
        'status' => FormIntegration::STATUS_ACTIVE,
        'data' => ['slack_webhook_url' => 'https://93.184.216.34/services/T000/B000/secret-fixture'],
    ]);
    $run = fn () => (new SlackIntegration(new FormSubmitted($form, [], []), $integration, []))->run();

    Http::fake(['*' => Http::sequence()
        ->pushFailedConnection('cURL error 7: Failed to connect for https://93.184.216.34/services/T000/B000/secret-fixture')
        ->push(['error' => 'invalid_token', 'echo' => str_repeat('respondent-answer ', 40)], 403)]);
    $run();
    $unreachable = integrationDiagnosticsLogged($calls, 'Integration failed');
    $calls->exchangeArray([]);

    $run();
    $refused = integrationDiagnosticsLogged($calls, 'Integration failed');

    expect($unreachable)->toContain('https://93.184.216.34/[redacted]')
        ->and($unreachable . $refused)->not->toContain('secret-fixture')
        ->and($refused)->toContain('"status":403')
        ->and(substr_count($refused, 'respondent-answer'))->toBeLessThan(10);
});

it('logs a Telegram call that failed without the bot token its URL carries', function () {
    $calls = integrationDiagnosticsRecorder();
    config(['services.telegram.bot_token' => '123456:secret-fixture']);
    Http::fake(['*' => Http::failedConnection('cURL error 28: timed out for https://api.telegram.org/bot123456:secret-fixture/sendMessage')]);
    $user = $this->actingAsProUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user));
    $provider = OAuthProvider::factory()->create([
        'user_id' => $user->id,
        'provider' => 'telegram',
        'provider_user_id' => '424242',
    ]);
    $integration = FormIntegration::create([
        'form_id' => $form->id,
        'integration_id' => 'telegram',
        'status' => FormIntegration::STATUS_ACTIVE,
        'oauth_id' => $provider->id,
        'data' => ['include_submission_data' => false],
    ]);

    (new TelegramIntegration(new FormSubmitted($form, [], []), $integration, []))->run();

    $logged = integrationDiagnosticsLogged($calls, 'TelegramIntegration failed during API call');
    expect($logged)->toContain('https://api.telegram.org/[redacted]')
        ->and($logged)->toContain('ConnectionException')
        ->and($logged)->not->toContain('secret-fixture');
});
