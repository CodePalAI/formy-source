<?php

use Symfony\Component\Process\Process;

function metaCredentialWiringDefaults(): array
{
    return [
        'MICROPAY_CREDENTIALS_ENABLED' => false,
        'FORMY_SMS_ENABLED' => false,
        'FORMY_SMS_ALL_WORKSPACES' => false,
        'FORMY_WHATSAPP_ENABLED' => false,
        'FORMY_MESSAGING_PILOT_WORKSPACE_IDS' => '',
        'MICROPAY_SMS_FROM' => '0533531067',
        'MICROPAY_SENDER_APPROVED' => false,
        'META_WHATSAPP_CREDENTIALS_ENABLED' => false,
        'META_WHATSAPP_APP_ID' => '2840019223036268',
        'META_WHATSAPP_WABA_ID' => '',
        'META_WHATSAPP_PHONE_NUMBER_ID' => '',
        'META_WHATSAPP_FROM' => '+972533531067',
        'META_WHATSAPP_GRAPH_VERSION' => 'v26.0',
        'META_WHATSAPP_SENDER_READY' => false,
        'META_WHATSAPP_INVITATION_TEMPLATE' => '',
        'META_WHATSAPP_WELCOME_TEMPLATE' => '',
        'META_WHATSAPP_AUTHENTICATION_TEMPLATE' => '',
        'META_WHATSAPP_TEMPLATE_LANGUAGE' => 'he',
        'META_WHATSAPP_AUTHENTICATION_ENABLED' => false,
        'META_WHATSAPP_AUTHENTICATION_TTL_SECONDS' => 60,
        'META_WHATSAPP_AUTHENTICATION_TTL_CONFIRMED' => false,
    ];
}

function metaCredentialWiringGuard(string $step): string
{
    $workflow = file_get_contents(base_path('../.github/workflows/deploy-prod.yml'));
    preg_match('/- name: '.preg_quote($step, '/').'\n.*?        run: \|\n(.*?)(?=\n      - name:)/s', $workflow, $match);
    expect($match)->toHaveKey(1);

    return $match[1];
}

it('keeps the WhatsApp and Micropay credentials in the formy/prod/app bundle, never in Terraform', function () {
    $secrets = file_get_contents(base_path('../infra/terraform/secrets.tf'));
    $terraform = implode("\n", array_map('file_get_contents', glob(base_path('../infra/terraform/*.tf'))));
    $bundle = json_decode(file_get_contents(base_path('../infra/terraform/app-secret-keys.json')), true);

    // Retired per-value containers: their values now live under these bundle keys.
    foreach ([
        'MICROPAY_API_TOKEN' => 'micropay_api_token',
        'META_WHATSAPP_ACCESS_TOKEN' => 'meta_whatsapp_access_token',
        'META_WHATSAPP_APP_SECRET' => 'meta_whatsapp_app_secret',
        'META_WHATSAPP_WEBHOOK_VERIFY_TOKEN' => 'meta_whatsapp_webhook_verify_token',
    ] as $key => $resource) {
        expect($bundle)->toHaveKey($key, 'formy/prod/'.str_replace('_', '-', $resource))
            ->and($terraform)->not->toContain('aws_secretsmanager_secret.'.$resource)
            ->not->toContain('variable "'.$resource.'"');
    }

    // The registration PIN stays a separate, adopted, operator-only container.
    // The account id stays out of this file: it ships in the public source.
    $pin = preg_quote('arn:aws:secretsmanager:us-east-1:', '/').'\d{12}'.preg_quote(':secret:formy/prod/meta-whatsapp-registration-pin-HXVzPW', '/');
    expect(preg_match('/import \{\s*to = aws_secretsmanager_secret\.meta_whatsapp_registration_pin\s*id = "'.$pin.'"\s*\}/', $secrets))
        ->toBe(1)
        ->and($secrets)->toContain('resource "aws_secretsmanager_secret" "meta_whatsapp_registration_pin"')
        ->and($bundle)->not->toContain('formy/prod/meta-whatsapp-registration-pin')
        ->and($terraform)->not->toContain('formy/dev/meta-whatsapp-access-token')
        ->not->toContain('get-secret-value')
        ->and(preg_match('/(?:resource|data) "aws_secretsmanager_secret_version" "[^"]+" \{[^}]*aws_secretsmanager_secret\.(?:meta_whatsapp_|micropay_)/s', $terraform))->toBe(0);
});

it('keeps the registration PIN out of application and deployment credential wiring', function () {
    foreach ([
        '../infra/terraform/service_common.tf',
        '../infra/terraform/service_api.tf',
        '../infra/terraform/service_queue.tf',
        '../infra/terraform/scheduler.tf',
        '../infra/terraform/service_client.tf',
        '../infra/terraform/ecs.tf',
        '../infra/terraform/variables.tf',
        '../.github/workflows/deploy-prod.yml',
        'config/messaging.php',
        '.env.example',
    ] as $file) {
        expect(file_get_contents(base_path($file)))
            ->not->toContain('meta_whatsapp_registration_pin')
            ->not->toContain('META_WHATSAPP_REGISTRATION_PIN')
            ->not->toContain('formy/prod/meta-whatsapp-registration-pin');
    }
});

it('injects provider credentials only through the shared Laravel locals', function () {
    $common = file_get_contents(base_path('../infra/terraform/service_common.tf'));
    $client = file_get_contents(base_path('../infra/terraform/service_client.tf'));
    $terraform = implode("\n", array_map('file_get_contents', glob(base_path('../infra/terraform/*.tf'))));
    $workflow = file_get_contents(base_path('../.github/workflows/deploy-prod.yml'));

    expect($common)
        ->toContain('meta_whatsapp_api_secrets = var.meta_whatsapp_credentials_enabled ? [')
        ->toContain('    local.meta_whatsapp_api_secrets,')
        ->toContain('micropay_api_secrets = var.micropay_credentials_enabled ? [')
        ->toContain('    local.micropay_api_secrets,')
        ->toContain('facebook_oauth_api_secrets = var.facebook_oauth_enabled ? [')
        ->toContain('meta_conversions_api_secrets = var.meta_conversions_enabled ? [')
        ->and($workflow)->toContain('python3 ../../scripts/secrets/app_secret.py check-keys');

    foreach (['MICROPAY_API_TOKEN', 'META_WHATSAPP_ACCESS_TOKEN', 'META_WHATSAPP_APP_SECRET', 'META_WHATSAPP_WEBHOOK_VERIFY_TOKEN'] as $name) {
        expect($common)->toContain('{ name = "'.$name.'", valueFrom = local.app_secret.'.$name.' }')
            ->and(substr_count($terraform, 'name = "'.$name.'"'))->toBe(1)
            ->and($terraform)->not->toContain('name = "'.$name.'", value =');
    }

    foreach (['MICROPAY_', 'META_WHATSAPP_', 'FORMY_SMS_', 'FORMY_WHATSAPP_', 'FORMY_MESSAGING_PILOT_WORKSPACE_IDS', 'local.api_secrets'] as $name) {
        expect($client)->not->toContain($name);
    }

    foreach (['service_api.tf' => 'web', 'service_queue.tf' => 'queue', 'scheduler.tf' => 'scheduler'] as $file => $role) {
        expect(file_get_contents(base_path('../infra/terraform/'.$file)))
            ->toContain('local.api_environment_'.$role)
            ->toContain('local.api_secrets');
    }
});

it('maps independent rollout defaults from repo variables to server runtime configuration', function () {
    $variables = file_get_contents(base_path('../infra/terraform/variables.tf'));
    $common = file_get_contents(base_path('../infra/terraform/service_common.tf'));
    $workflow = file_get_contents(base_path('../.github/workflows/deploy-prod.yml'));

    foreach (metaCredentialWiringDefaults() as $name => $default) {
        $variable = strtolower($name);
        $type = match (true) {
            is_bool($default) => 'bool',
            is_int($default) => 'number',
            default => 'string',
        };
        $value = is_bool($default) ? ($default ? 'true' : 'false') : (string) $default;
        $literal = is_string($default) ? '"'.$default.'"' : $value;
        preg_match('/variable "'.$variable.'" \{(.*?)\n\}/s', $variables, $block);
        expect($block)->toHaveKey(1)
            ->and(preg_match('/type\s*=\s*'.$type.'/', $block[1]))->toBe(1)
            ->and(preg_match('/default\s*=\s*'.preg_quote($literal, '/').'\s*\n/', $block[1]))->toBe(1)
            ->and($workflow)->toContain('TF_VAR_'.$variable.': ${{ vars.'.$name." || '".$value."' }}");

        if (! str_ends_with($name, '_CREDENTIALS_ENABLED')) {
            $expression = is_int($default)
                ? 'tostring(var.'.$variable.')'
                : 'var.'.$variable.(is_bool($default) ? ' ? "true" : "false"' : '');
            expect($common)->toContain('{ name = "'.$name.'", value = '.$expression.' }');
        }
    }

    expect($common)->toContain('{ name = "FORMY_SMS_DRIVER", value = "micropay" }')
        ->toContain('{ name = "FORMY_WHATSAPP_DRIVER", value = "meta_cloud" }')
        ->not->toContain('name = "FORMY_MESSAGING_DRIVER"');
});

it('retains fail-closed activation validation for direct Terraform use', function () {
    $variables = file_get_contents(base_path('../infra/terraform/variables.tf'));
    $requirements = [
        'formy_sms_enabled' => ['!var.formy_sms_enabled || (', 'var.micropay_credentials_enabled &&', 'var.micropay_sender_approved &&', 'var.micropay_sms_from', '(var.formy_sms_all_workspaces || trimspace(var.formy_messaging_pilot_workspace_ids) != "")'],
        'formy_whatsapp_enabled' => ['!var.formy_whatsapp_enabled || (', 'var.meta_whatsapp_credentials_enabled &&', 'var.meta_whatsapp_sender_ready &&', 'var.meta_whatsapp_app_id', 'var.meta_whatsapp_waba_id', 'var.meta_whatsapp_phone_number_id', 'var.meta_whatsapp_from', 'var.meta_whatsapp_graph_version', 'var.meta_whatsapp_invitation_template', 'var.meta_whatsapp_welcome_template', 'var.meta_whatsapp_template_language', 'var.formy_messaging_pilot_workspace_ids'],
        'formy_messaging_pilot_workspace_ids' => ['var.formy_messaging_pilot_workspace_ids == "" || can(regex(', '[1-9][0-9]*'],
        'meta_whatsapp_waba_id' => ['var.meta_whatsapp_waba_id != "1095480026252129"'],
        'meta_whatsapp_phone_number_id' => ['var.meta_whatsapp_phone_number_id != "1275714632293935"'],
        'meta_whatsapp_authentication_enabled' => ['!var.meta_whatsapp_authentication_enabled || (', 'var.meta_whatsapp_authentication_template', 'var.meta_whatsapp_authentication_ttl_confirmed'],
        'meta_whatsapp_authentication_ttl_seconds' => ['var.meta_whatsapp_authentication_ttl_seconds >= 30', 'var.meta_whatsapp_authentication_ttl_seconds <= 900', 'floor(var.meta_whatsapp_authentication_ttl_seconds) == var.meta_whatsapp_authentication_ttl_seconds'],
    ];

    foreach ($requirements as $variable => $expressions) {
        preg_match('/variable "'.$variable.'" \{(.*?)\n\}/s', $variables, $block);
        expect($block)->toHaveKey(1)
            ->and($block[1])->toContain('validation {');

        foreach ($expressions as $expression) {
            expect($block[1])->toContain($expression);
        }

        if ($variable === 'formy_whatsapp_enabled') {
            expect($block[1])->not->toContain('var.formy_sms_all_workspaces');
        }
    }
});

it('rejects unsafe channel activation while allowing credentials-only installation', function (array $overrides, bool $allowed) {
    $environment = [];
    foreach (array_replace(metaCredentialWiringDefaults(), $overrides) as $name => $value) {
        $environment['TF_VAR_'.strtolower($name)] = is_bool($value) ? ($value ? 'true' : 'false') : (string) $value;
    }

    $stub = 'aws() { echo UNEXPECTED_AWS >&2; return 99; }'."\n";
    $process = new Process(['bash', '-c', $stub.metaCredentialWiringGuard('verify messaging rollout gates')], env: $environment);
    $process->run();

    expect($process->getExitCode())->toBe($allowed ? 0 : 1)
        ->and($process->getErrorOutput())->not->toContain('UNEXPECTED_AWS');

    if (! $allowed) {
        expect($process->getOutput())->toContain('::error::');
    }
})->with(function () {
    $sms = [
        'FORMY_SMS_ENABLED' => true,
        'MICROPAY_CREDENTIALS_ENABLED' => true,
        'MICROPAY_SENDER_APPROVED' => true,
        'FORMY_MESSAGING_PILOT_WORKSPACE_IDS' => '42',
    ];
    $allWorkspacesSms = array_replace($sms, [
        'FORMY_SMS_ALL_WORKSPACES' => true,
        'FORMY_MESSAGING_PILOT_WORKSPACE_IDS' => '',
    ]);
    $whatsapp = [
        'FORMY_WHATSAPP_ENABLED' => true,
        'META_WHATSAPP_CREDENTIALS_ENABLED' => true,
        'META_WHATSAPP_SENDER_READY' => true,
        'META_WHATSAPP_WABA_ID' => '111111111111111',
        'META_WHATSAPP_PHONE_NUMBER_ID' => '222222222222222',
        'META_WHATSAPP_INVITATION_TEMPLATE' => 'formy_invitation',
        'FORMY_MESSAGING_PILOT_WORKSPACE_IDS' => '42',
    ];
    $authentication = [
        'META_WHATSAPP_AUTHENTICATION_ENABLED' => true,
        'META_WHATSAPP_AUTHENTICATION_TEMPLATE' => 'formy_authentication',
        'META_WHATSAPP_AUTHENTICATION_TTL_CONFIRMED' => true,
    ];

    yield 'all delivery off' => [[], true];
    yield 'credentials only' => [['MICROPAY_CREDENTIALS_ENABLED' => true, 'META_WHATSAPP_CREDENTIALS_ENABLED' => true], true];
    yield 'SMS independently ready' => [$sms, true];
    yield 'SMS all paying customers without pilot IDs' => [$allWorkspacesSms, true];
    yield 'SMS rollout scope prepared with delivery off' => [['FORMY_SMS_ALL_WORKSPACES' => true], true];
    yield 'WhatsApp invitations without authentication' => [$whatsapp, true];
    yield 'both channels ready' => [array_merge($sms, $whatsapp), true];
    yield 'SMS all workspaces alongside WhatsApp pilot' => [array_merge($allWorkspacesSms, $whatsapp), true];
    yield 'SMS all workspaces cannot waive WhatsApp pilot' => [array_replace($allWorkspacesSms, $whatsapp, ['FORMY_MESSAGING_PILOT_WORKSPACE_IDS' => '']), false];
    yield 'SMS all workspaces cannot waive WhatsApp credentials' => [array_replace($allWorkspacesSms, $whatsapp, ['META_WHATSAPP_CREDENTIALS_ENABLED' => false]), false];
    yield 'multiple positive pilot IDs' => [array_replace($sms, ['FORMY_MESSAGING_PILOT_WORKSPACE_IDS' => '42, 53']), true];
    yield 'authentication policy prepared with delivery off' => [$authentication, true];
    yield 'authentication explicitly ready' => [array_merge($whatsapp, $authentication), true];
    yield 'authentication enabled without its approved template' => [array_replace($whatsapp, $authentication, ['META_WHATSAPP_AUTHENTICATION_TEMPLATE' => '']), false];
    yield 'authentication enabled without confirmed template TTL' => [array_replace($whatsapp, $authentication, ['META_WHATSAPP_AUTHENTICATION_TTL_CONFIRMED' => false]), false];
    yield 'TTL confirmation without authentication activation' => [['META_WHATSAPP_AUTHENTICATION_TTL_CONFIRMED' => true], true];
    yield 'test WABA forbidden even with delivery off' => [['META_WHATSAPP_WABA_ID' => '1095480026252129'], false];
    yield 'test phone ID forbidden even with delivery off' => [['META_WHATSAPP_PHONE_NUMBER_ID' => '1275714632293935'], false];

    foreach ([
        'MICROPAY_CREDENTIALS_ENABLED' => false,
        'MICROPAY_SENDER_APPROVED' => false,
        'MICROPAY_SMS_FROM' => '',
        'FORMY_MESSAGING_PILOT_WORKSPACE_IDS' => '',
    ] as $name => $value) {
        yield 'SMS missing '.$name => [array_replace($sms, [$name => $value]), false];
    }
    yield 'SMS nonnumeric sender' => [array_replace($sms, ['MICROPAY_SMS_FROM' => 'Formy']), false];

    foreach ([
        'MICROPAY_CREDENTIALS_ENABLED' => false,
        'MICROPAY_SENDER_APPROVED' => false,
        'MICROPAY_SMS_FROM' => '',
        'FORMY_SMS_ALL_WORKSPACES' => false,
    ] as $name => $value) {
        yield 'SMS all workspaces missing '.$name => [array_replace($allWorkspacesSms, [$name => $value]), false];
    }

    foreach ([
        'META_WHATSAPP_CREDENTIALS_ENABLED' => false,
        'META_WHATSAPP_SENDER_READY' => false,
        'META_WHATSAPP_APP_ID' => '',
        'META_WHATSAPP_WABA_ID' => '',
        'META_WHATSAPP_PHONE_NUMBER_ID' => '',
        'META_WHATSAPP_FROM' => '',
        'META_WHATSAPP_GRAPH_VERSION' => '',
        'META_WHATSAPP_INVITATION_TEMPLATE' => '',
        'META_WHATSAPP_TEMPLATE_LANGUAGE' => '',
        'FORMY_MESSAGING_PILOT_WORKSPACE_IDS' => '',
    ] as $name => $value) {
        yield 'WhatsApp missing '.$name => [array_replace($whatsapp, [$name => $value]), false];
    }

    // The account welcome is a platform message: its approved template alone
    // activates WhatsApp, without pilot workspaces or the invitation template.
    $welcome = array_replace($whatsapp, [
        'META_WHATSAPP_INVITATION_TEMPLATE' => '',
        'FORMY_MESSAGING_PILOT_WORKSPACE_IDS' => '',
        'META_WHATSAPP_WELCOME_TEMPLATE' => 'formy_account_welcome',
    ]);
    yield 'WhatsApp for the account welcome alone' => [$welcome, true];
    yield 'WhatsApp for the welcome and pilot invitations' => [array_replace($whatsapp, ['META_WHATSAPP_WELCOME_TEMPLATE' => 'formy_account_welcome']), true];
    yield 'WhatsApp welcome still needs its credentials' => [array_replace($welcome, ['META_WHATSAPP_CREDENTIALS_ENABLED' => false]), false];
    yield 'WhatsApp welcome still needs sender readiness' => [array_replace($welcome, ['META_WHATSAPP_SENDER_READY' => false]), false];
    yield 'WhatsApp welcome still needs the template language' => [array_replace($welcome, ['META_WHATSAPP_TEMPLATE_LANGUAGE' => '']), false];
    yield 'WhatsApp welcome template must be a template name' => [array_replace($welcome, ['META_WHATSAPP_WELCOME_TEMPLATE' => 'Formy Welcome']), false];
    yield 'WhatsApp welcome still rejects a malformed pilot list' => [array_replace($welcome, ['FORMY_MESSAGING_PILOT_WORKSPACE_IDS' => '42,']), false];

    foreach (['0', '-1', '*', '42,0', '42,,53', '42,', ' ', '42,5.3'] as $ids) {
        yield 'invalid pilot list '.$ids => [array_replace($whatsapp, ['FORMY_MESSAGING_PILOT_WORKSPACE_IDS' => $ids]), false];
        yield 'SMS all workspaces still rejects malformed pilot list '.$ids => [array_replace($allWorkspacesSms, ['FORMY_MESSAGING_PILOT_WORKSPACE_IDS' => $ids]), false];
    }

    foreach ([30, 60, 900] as $ttl) {
        yield 'confirmed authentication TTL '.$ttl => [array_replace($whatsapp, $authentication, ['META_WHATSAPP_AUTHENTICATION_TTL_SECONDS' => $ttl]), true];
    }

    foreach (['', '0', '29', '901', '-1', '60.5', '6e1', 'true', '999999999999999999999'] as $ttl) {
        yield 'invalid authentication TTL '.$ttl => [array_replace($whatsapp, $authentication, ['META_WHATSAPP_AUTHENTICATION_TTL_SECONDS' => $ttl]), false];
        yield 'invalid authentication TTL with delivery off '.$ttl => [['META_WHATSAPP_AUTHENTICATION_TTL_SECONDS' => $ttl], false];
    }

    foreach (metaCredentialWiringDefaults() as $name => $default) {
        if (is_bool($default)) {
            yield 'invalid boolean '.$name => [[$name => 'yes'], false];
        }
    }
});
