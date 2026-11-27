<?php

use Symfony\Component\Process\Process;

it('runs the real startup initialization only when explicitly enabled and fails closed', function (string $enabled, string $artisanExit, int $expectedExit, bool $called) {
    $entrypoint = file_get_contents(base_path('../docker/php-fpm-entrypoint'));
    $definitions = preg_replace('/\nmain "\$@"\s*$/', '', $entrypoint);
    $probe = <<<'BASH'

php() {
    printf 'ARTISAN:%s\n' "$*"
    return "$ARTISAN_EXIT"
}
initialize_email_system
printf 'SERVER_STARTED\n'
BASH;
    $process = new Process(['bash', '-c', $definitions.$probe], env: [
        'FORMY_EMAIL_BOOTSTRAP_ENABLED' => $enabled,
        'ARTISAN_EXIT' => $artisanExit,
    ]);
    $process->run();

    expect($process->getExitCode())->toBe($expectedExit)
        ->and(str_contains($process->getOutput(), 'ARTISAN:./artisan email:bootstrap --activate --no-interaction'))->toBe($called)
        ->and(str_contains($process->getOutput(), 'SERVER_STARTED'))->toBe($expectedExit === 0);
})->with([
    'enabled' => ['true', '0', 0, true],
    'enabled numeric' => ['1', '0', 0, true],
    'activation failed' => ['true', '1', 1, true],
    'disabled' => ['false', '1', 0, false],
    'invalid switch' => ['maybe', '0', 1, false],
]);

it('initializes email after migrations and before starting the API', function () {
    $entrypoint = file_get_contents(base_path('../docker/php-fpm-entrypoint'));
    $migration = strpos($entrypoint, '        apply_db_migrations');
    $bootstrap = strpos($entrypoint, '        initialize_email_system');
    $optimize = strpos($entrypoint, '        optimize_application');

    expect($migration)->not->toBeFalse()
        ->and($bootstrap)->toBeGreaterThan($migration)
        ->and($optimize)->toBeGreaterThan($bootstrap);
});

it('holds workers and schedulers until the schema and email initialization are ready', function () {
    $entrypoint = file_get_contents(base_path('../docker/php-fpm-entrypoint'));

    foreach (['scheduler', 'worker'] as $role) {
        preg_match('/elif \[ "\$ROLE" = "'.$role.'" \]; then(.*?)exec "\$@"/s', $entrypoint, $branch);
        expect($branch[1])->toContain('require_no_pending_migrations')
            ->toContain('initialize_email_system');
    }
});

it('publishes open and click events only from the engagement configuration set', function () {
    $ses = file_get_contents(base_path('../infra/terraform/ses.tf'));
    preg_match('/resource "aws_sesv2_configuration_set_event_destination" "transactional" \{(.*?)\n\}/s', $ses, $transactional);
    preg_match('/resource "aws_sesv2_configuration_set_event_destination" "engagement" \{(.*?)\n\}/s', $ses, $engagement);

    expect($transactional[1])->not->toContain('"OPEN"')->not->toContain('"CLICK"')
        ->and($engagement[1])->toContain('"OPEN"')->toContain('"CLICK"')
        ->toContain('"BOUNCE"')->toContain('"COMPLAINT"')->toContain('"DELIVERY"')
        ->toContain('aws_sns_topic.ses_events.arn');
});

it('passes activation and public identity through deployment configuration rather than hardcoding them', function () {
    $workflow = file_get_contents(base_path('../.github/workflows/deploy-prod.yml'));
    $common = file_get_contents(base_path('../infra/terraform/service_common.tf'));

    foreach ([
        'FORMY_EMAIL_BOOTSTRAP_ENABLED',
        'FORMY_EMAIL_AUTOMATIONS_ENABLED',
        'FORMY_EMAIL_BROADCASTS_ENABLED',
        'FORMY_EMAIL_SENDER_NAME',
        'FORMY_EMAIL_SENDER_ADDRESS',
        'FORMY_EMAIL_SENDER_CONTACT',
        'FORMY_EMAIL_ADVERTISING_CATEGORIES',
    ] as $name) {
        expect($workflow)->toContain('vars.'.$name)
            ->and($common)->toContain('name = "'.$name.'"');
    }

    expect($common)->toContain('aws_sesv2_configuration_set_event_destination.engagement.configuration_set_name');
});

it('separates official support mail from tenant-authored notifications on the verified domain', function () {
    $common = file_get_contents(base_path('../infra/terraform/service_common.tf'));

    expect($common)->toContain('{ name = "MAIL_FROM_ADDRESS", value = "support@${var.domain_name}" }')
        ->toContain('{ name = "MAIL_FORM_FROM_ADDRESS", value = "notifications@${var.domain_name}" }')
        ->toContain('{ name = "FORMY_SUPPORT_EMAIL", value = var.email_sender_contact }')
        ->not->toContain('MAIL_REPLY_TO');
});
