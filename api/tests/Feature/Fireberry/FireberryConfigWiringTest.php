<?php

use App\Service\Plans\NativeEntitlementManifest;

/*
|--------------------------------------------------------------------------
| Fireberry's switches, from the repository Variables to the running app
|--------------------------------------------------------------------------
|
| Formy for Fireberry ships dark. The switch, the organization allowlist and
| the component ids are repository Variables that reach every Laravel task
| through Terraform, so turning it on for the founder's organization is a
| plain deploy. They are configuration on purpose: none of them is an input
| of the native entitlement fingerprint, so none of them needs a re-seal.
|
*/

function readFireberryConfig(array $env): array
{
    foreach ($env as $key => $value) {
        putenv("{$key}={$value}");
        $_ENV[$key] = $value;
        $_SERVER[$key] = $value;
    }

    try {
        return require base_path('config/fireberry.php');
    } finally {
        foreach (array_keys($env) as $key) {
            putenv($key);
            unset($_ENV[$key], $_SERVER[$key]);
        }
    }
}

it('is off for everyone by default', function () {
    $config = readFireberryConfig([]);

    expect($config['enabled'])->toBeFalse()
        ->and($config['org_allowlist'])->toBe([])
        ->and($config['component_origins'])->toBe([]);
});

it('reads the organization allowlist and the component ids as exact lowercase ids', function () {
    $config = readFireberryConfig([
        'FIREBERRY_ORG_ALLOWLIST' => ' 6FAA241F-590B-47D8-BFF9-9F61076C8EE2 ,,',
        'FIREBERRY_COMPONENT_IDS' => '11111111-2222-3333-4444-555555555555, 66666666-7777-8888-9999-AAAAAAAAAAAA',
    ]);

    expect($config['org_allowlist'])->toBe(['6faa241f-590b-47d8-bff9-9f61076c8ee2'])
        ->and($config['component_origins'])->toBe([
            'https://1-11111111-2222-3333-4444-555555555555.apps.fireberry.com',
            'https://1-66666666-7777-8888-9999-aaaaaaaaaaaa.apps.fireberry.com',
        ]);
});

it('wires every Fireberry switch from a repository Variable to the Laravel tasks', function () {
    $variables = file_get_contents(base_path('../infra/terraform/variables.tf'));
    $common = file_get_contents(base_path('../infra/terraform/service_common.tf'));
    $workflow = file_get_contents(base_path('../.github/workflows/deploy-prod.yml'));
    $example = file_get_contents(base_path('.env.example'));

    $switches = [
        'FIREBERRY_INTEGRATION_ENABLED' => ['fireberry_integration_enabled', 'bool', 'false'],
        'FIREBERRY_ORG_ALLOWLIST' => ['fireberry_org_allowlist', 'string', '""'],
        'FIREBERRY_COMPONENT_IDS' => ['fireberry_component_ids', 'string', '""'],
    ];

    foreach ($switches as $name => [$var, $type, $default]) {
        $value = $type === 'bool' ? "var.{$var} ? \"true\" : \"false\"" : "var.{$var}";
        $fallback = $type === 'bool' ? "'false'" : "''";
        $declared = '/variable "'.$var.'" \{[^}]*type\s*=\s*'.$type.'[^}]*default\s*=\s*'.preg_quote($default, '/').'/s';

        expect(preg_match($declared, $variables))->toBe(1, "variables.tf declares {$var}")
            ->and($common)->toContain("{ name = \"{$name}\", value = {$value} }")
            ->and($workflow)->toContain("TF_VAR_{$var}: \${{ vars.{$name} || {$fallback} }}")
            ->and($example)->toContain("{$name}=");
    }

    // Production never trusts a wildcard or a local component server.
    expect($common)->not->toContain('FIREBERRY_COMPONENT_ORIGINS')
        ->not->toContain('FIREBERRY_DEV_ORIGINS');
});

it('changes no Fireberry switch into a re-seal', function () {
    $manifest = app(NativeEntitlementManifest::class);

    config(['fireberry.enabled' => false, 'fireberry.org_allowlist' => [], 'fireberry.component_origins' => []]);
    $before = $manifest->fingerprint();

    config([
        'fireberry.enabled' => true,
        'fireberry.org_allowlist' => ['6faa241f-590b-47d8-bff9-9f61076c8ee2'],
        'fireberry.component_origins' => ['https://1-11111111-2222-3333-4444-555555555555.apps.fireberry.com'],
    ]);

    expect($manifest->fingerprint())->toBe($before);
});
