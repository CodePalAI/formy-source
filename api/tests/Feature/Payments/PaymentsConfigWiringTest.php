<?php

use App\Service\Plans\NativeEntitlementManifest;

/*
|--------------------------------------------------------------------------
| Payment switches, from the repository Variables to the running app
|--------------------------------------------------------------------------
|
| Payments ship dark: the kill switch, the customer switch, the pilot and staff
| lists and the partner link are repository Variables that reach every Laravel
| task through Terraform. They are plain configuration on purpose. An account
| feature flag is part of the sealed native entitlement state, and flipping one
| stops the deploy until a re-seal, which would make "turn payments on for one
| pilot" an outage.
|
*/

function readPaymentsConfig(array $env): array
{
    foreach ($env as $key => $value) {
        putenv("{$key}={$value}");
        $_ENV[$key] = $value;
        $_SERVER[$key] = $value;
    }

    try {
        return (require base_path('config/payments.php'))['cardcom'];
    } finally {
        foreach (array_keys($env) as $key) {
            putenv($key);
            unset($_ENV[$key], $_SERVER[$key]);
        }
    }
}

it('is off for everyone by default', function () {
    $config = readPaymentsConfig([]);

    expect($config['enabled'])->toBeFalse()
        ->and($config['customers_enabled'])->toBeFalse()
        ->and($config['workspace_allowlist'])->toBe([])
        ->and($config['test_terminal_user_ids'])->toBe([])
        ->and($config['partner_url'])->toBe('')
        ->and($config['partner_benefit_confirmed'])->toBeFalse()
        ->and($config['base_url'])->toBe('https://secure.cardcom.solutions');
});

it('reads the id lists as unique positive integers', function () {
    $config = readPaymentsConfig([
        'CARDCOM_WORKSPACE_ALLOWLIST' => ' 12, 7,,12 , abc, -3',
        'CARDCOM_TEST_TERMINAL_USER_IDS' => '3,3, 4',
    ]);

    expect($config['workspace_allowlist'])->toBe([12, 7])
        ->and($config['test_terminal_user_ids'])->toBe([3, 4]);
});

it('wires every payment switch from a repository Variable to the Laravel tasks', function () {
    $variables = file_get_contents(base_path('../infra/terraform/variables.tf'));
    $common = file_get_contents(base_path('../infra/terraform/service_common.tf'));
    $workflow = file_get_contents(base_path('../.github/workflows/deploy-prod.yml'));
    $example = file_get_contents(base_path('.env.example'));

    $switches = [
        'CARDCOM_PAYMENTS_ENABLED' => ['bool', 'false'],
        'CARDCOM_CUSTOMERS_ENABLED' => ['bool', 'false'],
        'CARDCOM_WORKSPACE_ALLOWLIST' => ['string', '""'],
        'CARDCOM_TEST_TERMINAL_USER_IDS' => ['string', '""'],
        'CARDCOM_PARTNER_URL' => ['string', '""'],
        'CARDCOM_PARTNER_BENEFIT_CONFIRMED' => ['bool', 'false'],
    ];

    foreach ($switches as $name => [$type, $default]) {
        $var = strtolower($name);
        $value = $type === 'bool' ? "var.{$var} ? \"true\" : \"false\"" : "var.{$var}";
        $fallback = $type === 'bool' ? "'false'" : "''";
        $declared = '/variable "'.$var.'" \{[^}]*type\s*=\s*'.$type.'[^}]*default\s*=\s*'.preg_quote($default, '/').'/s';

        expect(preg_match($declared, $variables))->toBe(1, "variables.tf declares {$var}")
            ->and($common)->toContain("{ name = \"{$name}\", value = {$value} }")
            ->and($workflow)->toContain("TF_VAR_{$var}: \${{ vars.{$name} || {$fallback} }}")
            ->and($example)->toContain("{$name}=");
    }

    // In the environment every Laravel role shares, next to Morning's.
    $shared = substr($common, strpos($common, 'MORNING_INTEGRATION_ENABLED'), 4000);
    expect($shared)->toContain('CARDCOM_PAYMENTS_ENABLED');
});

it('never points production at a Cardcom host other than Cardcom', function () {
    expect(file_get_contents(base_path('../infra/terraform/service_common.tf')))
        ->not->toContain('CARDCOM_BASE_URL')
        ->not->toContain('CARDCOM_FAKE');
});

it('changes no payment switch into a re-seal', function () {
    $manifest = app(NativeEntitlementManifest::class);

    config([
        'payments.cardcom.enabled' => false,
        'payments.cardcom.customers_enabled' => false,
        'payments.cardcom.workspace_allowlist' => [],
        'payments.cardcom.partner_url' => '',
    ]);
    $before = $manifest->fingerprint();

    config([
        'payments.cardcom.enabled' => true,
        'payments.cardcom.customers_enabled' => true,
        'payments.cardcom.workspace_allowlist' => [1, 2],
        'payments.cardcom.test_terminal_user_ids' => [3],
        'payments.cardcom.partner_url' => 'https://example.test/partner',
        'payments.cardcom.partner_benefit_confirmed' => true,
    ]);

    expect($manifest->fingerprint())->toBe($before);
});
