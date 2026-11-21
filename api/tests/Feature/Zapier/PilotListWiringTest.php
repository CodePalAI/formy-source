<?php

use App\Service\Plans\NativeEntitlementManifest;

/*
|--------------------------------------------------------------------------
| The Zapier pilot list, from the repository Variable to the running app
|--------------------------------------------------------------------------
|
| ZAPIER_PILOT_EMAILS is how Formy's Zapier app is opened to its testers before
| ZAPIER_ENABLED - which also changes what the website says - is turned on.
| It was chosen over an account feature flag because flags are part of the
| sealed native entitlement state: adding one, or flipping a switch one points
| at, stops the deploy until a re-seal that takes the API down. These cases pin
| that the list stays outside that seal, so testing and launching Zapier remain
| ordinary deploys.
|
*/

function readZapierPilotEmails(string $value): array
{
    putenv("ZAPIER_PILOT_EMAILS={$value}");
    $_ENV['ZAPIER_PILOT_EMAILS'] = $value;
    $_SERVER['ZAPIER_PILOT_EMAILS'] = $value;

    try {
        return (require base_path('config/services.php'))['zapier']['pilot_emails'];
    } finally {
        putenv('ZAPIER_PILOT_EMAILS');
        unset($_ENV['ZAPIER_PILOT_EMAILS'], $_SERVER['ZAPIER_PILOT_EMAILS']);
    }
}

it('reads the pilot list as trimmed, lowercased, de-duplicated emails', function () {
    expect(readZapierPilotEmails(''))->toBe([])
        ->and(readZapierPilotEmails(' Tomer@Formy.test , integration-testing@zapier.com,,tomer@formy.test'))
        ->toBe(['tomer@formy.test', 'integration-testing@zapier.com']);
});

it('wires the pilot list from the repository Variable to the Laravel tasks', function () {
    $variables = file_get_contents(base_path('../infra/terraform/variables.tf'));
    $common = file_get_contents(base_path('../infra/terraform/service_common.tf'));
    $workflow = file_get_contents(base_path('../.github/workflows/deploy-prod.yml'));

    expect(preg_match('/variable "zapier_pilot_emails" \{[^}]*type\s*=\s*string[^}]*default\s*=\s*""/s', $variables))->toBe(1)
        ->and($common)->toContain('{ name = "ZAPIER_PILOT_EMAILS", value = var.zapier_pilot_emails }')
        ->and($workflow)->toContain("TF_VAR_zapier_pilot_emails: \${{ vars.ZAPIER_PILOT_EMAILS || '' }}");

    // In the environment every Laravel role shares, next to ZAPIER_ENABLED.
    $shared = substr($common, strpos($common, 'ZAPIER_ENABLED'), 2000);
    expect($shared)->toContain('ZAPIER_PILOT_EMAILS');
});

it('changes neither the pilot list nor the Zapier switch into a re-seal', function () {
    $manifest = app(NativeEntitlementManifest::class);

    config(['services.zapier.enabled' => false, 'services.zapier.pilot_emails' => []]);
    $before = $manifest->fingerprint();

    config(['services.zapier.pilot_emails' => ['tomer@formy.test', 'integration-testing@zapier.com']]);
    $listed = $manifest->fingerprint();

    config(['services.zapier.enabled' => true]);
    $launched = $manifest->fingerprint();

    expect($listed)->toBe($before)
        ->and($launched)->toBe($before);

    // Control: a switch an account flag does point at changes the seal, which
    // is what an account flag for Zapier would have done to ZAPIER_ENABLED.
    config(['morning.enabled' => !config('morning.enabled')]);
    expect($manifest->fingerprint())->not->toBe($before);
});
