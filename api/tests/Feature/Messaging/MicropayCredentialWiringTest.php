<?php

use Illuminate\Support\Facades\Http;
use Symfony\Component\Process\Process;

it('reads the Micropay credential without changing the messaging driver', function () {
    $process = new Process([
        PHP_BINARY,
        '-r',
        <<<'PHP'
        require 'vendor/autoload.php';
        $config = require 'config/messaging.php';
        echo json_encode([
            'credential_loaded' => $config['micropay']['api_token'] === 'micropay-test-token',
            'driver' => $config['driver'],
        ], JSON_THROW_ON_ERROR);
        PHP,
    ], base_path(), [
        'MICROPAY_API_TOKEN' => 'micropay-test-token',
        'FORMY_MESSAGING_DRIVER' => 'log',
    ]);
    $process->mustRun();

    expect(json_decode($process->getOutput(), true, flags: JSON_THROW_ON_ERROR))->toBe([
        'credential_loaded' => true,
        'driver' => 'log',
    ]);
});

it('keeps phone channels unavailable when only a Micropay token is installed', function () {
    config([
        'messaging.driver' => 'log',
        'messaging.micropay.api_token' => 'micropay-test-token',
    ]);
    Http::fake();

    $this->getJson('/content/feature-flags')
        ->assertOk()
        ->assertJsonPath('messaging.sms', false)
        ->assertJsonPath('messaging.whatsapp', false)
        ->assertJsonPath('messaging.provider', 'log');

    Http::assertNothingSent();
});

it('injects the token only through the shared Laravel secret configuration', function () {
    $common = file_get_contents(base_path('../infra/terraform/service_common.tf'));
    $variables = file_get_contents(base_path('../infra/terraform/variables.tf'));
    $secrets = file_get_contents(base_path('../infra/terraform/secrets.tf'));
    $client = file_get_contents(base_path('../infra/terraform/service_client.tf'));
    $workflow = file_get_contents(base_path('../.github/workflows/deploy-prod.yml'));

    expect($common)
        ->toContain('micropay_api_secrets = var.micropay_credentials_enabled ? [')
        ->toContain('{ name = "MICROPAY_API_TOKEN", valueFrom = local.app_secret.MICROPAY_API_TOKEN }')
        ->toContain('    local.micropay_api_secrets,')
        ->not->toContain('name = "FORMY_MESSAGING_DRIVER"')
        ->and($workflow)->toContain("vars.MICROPAY_CREDENTIALS_ENABLED || 'false'")
        ->and($client)->not->toContain('MICROPAY_API_TOKEN')
        ->and($secrets)->not->toContain('micropay')
        ->and(json_decode(file_get_contents(base_path('../infra/terraform/app-secret-keys.json')), true))
        ->toHaveKey('MICROPAY_API_TOKEN', 'formy/prod/micropay-api-token');

    expect(preg_match('/variable "micropay_credentials_enabled" \{[^}]*default\s*=\s*false/s', $variables))
        ->toBe(1);

    foreach (['service_api.tf', 'service_queue.tf', 'scheduler.tf'] as $file) {
        expect(file_get_contents(base_path('../infra/terraform/'.$file)))->toContain('local.api_secrets');
    }
});
