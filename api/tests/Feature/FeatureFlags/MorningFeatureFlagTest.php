<?php

use App\Models\Integration\FormIntegration;
use App\Service\FeatureFlags\FeatureFlags;
use App\Service\Morning\MorningAvailability;

/*
|--------------------------------------------------------------------------
| Morning (חשבונית ירוקה) under an account feature flag
|--------------------------------------------------------------------------
|
| Morning is normally gated by three independent signals: the deployment
| kill switch, an optional workspace allowlist, and an Unlimited plan. The
| `morning_integration` account flag is the documented exception that beats
| all three for one customer. These tests pin both halves of that: that the
| exception actually reaches every gate, and that it stops at the account it
| was granted to.
|
*/

beforeEach(function () {
    config([
        'feature-flags.enabled' => true,
        'morning.enabled' => false,
        'morning.workspace_allowlist' => [],
    ]);
});

it('opens morning for a flagged workspace while the kill switch is off', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    expect(MorningAvailability::isAvailable($workspace))->toBeFalse();

    FeatureFlags::set($user, 'morning_integration', true);

    expect(MorningAvailability::isAvailable($workspace->fresh()))->toBeTrue();

    // Must not throw.
    MorningAvailability::assertAvailable($workspace->fresh());
});

it('opens morning for a flagged workspace on a plan that does not sell it', function () {
    config(['formy.pricing_enabled' => true, 'morning.enabled' => true]);

    $user = $this->actingAsTierUser('lite');
    $workspace = $this->createUserWorkspace($user);

    expect(MorningAvailability::isAvailable($workspace))->toBeFalse();

    FeatureFlags::set($user, 'morning_integration', true);

    expect(MorningAvailability::isAvailable($workspace->fresh()))->toBeTrue();
});

it('opens morning for a flagged workspace that the pilot allowlist excludes', function () {
    // The allowlist is the narrowest of the three gates. A flag is an explicit
    // per-account decision made by a human in the admin panel, so it has to
    // beat the allowlist too — otherwise granting the flag appears to work and
    // then fails at the first document.
    config([
        'morning.enabled' => true,
        'morning.workspace_allowlist' => [999999],
    ]);

    $user = $this->actingAsEnterpriseUser();
    $workspace = $this->createUserWorkspace($user);

    expect(MorningAvailability::isAvailable($workspace))->toBeFalse();

    FeatureFlags::set($user, 'morning_integration', true);

    expect(MorningAvailability::isAvailable($workspace->fresh()))->toBeTrue();
});

it('survives the registry entry being renamed, as long as it still grants the feature', function () {
    // Morning is asked for by *plan feature*, not by flag key. The two strings
    // happen to be equal today; if a gate looked the flag up by key, renaming
    // the registry entry while keeping its `plan_feature` would silently close
    // the kill-switch bypass — and the symptom would be a granted customer
    // quietly not being invoiced, which is the failure mode with no error.
    config(['feature-flags.flags' => [
        'green_invoice_pilot' => [
            'label' => 'Renamed',
            'plan_feature' => 'morning_integration',
            'deployment_flag' => 'morning.enabled',
        ],
    ]]);

    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    FeatureFlags::set($user, 'green_invoice_pilot', true);

    expect(MorningAvailability::isAvailable($workspace->fresh()))->toBeTrue()
        ->and(FeatureFlags::deploymentFlagOverridden('morning.enabled'))->toBeTrue();

    // And still reaches the registry, so the customer has a card to configure.
    $integrations = FormIntegration::getAllIntegrations();
    expect($integrations)->toHaveKey('morning');
});

it('keeps morning shut for everyone who was not flagged', function () {
    // The whole point of a per-account override: granting it to one customer
    // must not reopen the kill switch for the install.
    $flagged = $this->createUser();
    $flaggedWorkspace = $this->createUserWorkspace($flagged);

    $other = $this->createUser();
    $otherWorkspace = $this->createUserWorkspace($other);

    FeatureFlags::set($flagged, 'morning_integration', true);

    expect(MorningAvailability::isAvailable($flaggedWorkspace->fresh()))->toBeTrue()
        ->and(MorningAvailability::isAvailable($otherWorkspace->fresh()))->toBeFalse()
        ->and(MorningAvailability::deploymentEnabled())->toBeFalse();
});

it('shuts morning again the moment the flag is withdrawn', function () {
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);

    FeatureFlags::set($user, 'morning_integration', true);
    expect(MorningAvailability::isAvailable($workspace->fresh()))->toBeTrue();

    FeatureFlags::set($user, 'morning_integration', false);
    expect(MorningAvailability::isAvailable($workspace->fresh()))->toBeFalse();
});

it('shuts morning again when the master switch kills all overrides', function () {
    // The reason the flag was allowed to beat a kill switch at all: there is
    // still one lever that turns every override off at once.
    $user = $this->createUser();
    $workspace = $this->createUserWorkspace($user);
    FeatureFlags::set($user, 'morning_integration', true);

    expect(MorningAvailability::isAvailable($workspace->fresh()))->toBeTrue();

    config(['feature-flags.enabled' => false]);

    expect(MorningAvailability::isAvailable($workspace->fresh()))->toBeFalse();
});

it('restores morning to the integration registry once someone holds the flag', function () {
    // Without this the flagged customer passes every per-workspace gate and
    // still cannot configure the integration, because the registry that backs
    // the integrations list dropped the entry install-wide.
    expect(FormIntegration::getAllIntegrations())->not->toHaveKey('morning');

    $user = $this->createUser();
    FeatureFlags::set($user, 'morning_integration', true);

    expect(FormIntegration::getAllIntegrations())->toHaveKey('morning')
        ->and(FormIntegration::getIntegration('morning'))->not->toBeNull();

    FeatureFlags::set($user, 'morning_integration', false);

    expect(FormIntegration::getAllIntegrations())->not->toHaveKey('morning');
});

it('reports morning as available to a flagged admin through the workspace resource', function () {
    // What the client actually reads. `morning_available` drives the connect
    // button and `features` drives the upgrade prompt; both have to agree with
    // the server-side gate or the customer sees a button that 403s.
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    FeatureFlags::set($user, 'morning_integration', true);

    $payload = $this->getJson(route('open.workspaces.index'))
        ->assertSuccessful()
        ->json();

    $entry = collect($payload)->firstWhere('id', $workspace->id);

    expect($entry['morning_available'])->toBeTrue()
        ->and($entry['morning_plan_required'])->toBeFalse()
        ->and($entry['features']['morning_integration'])->toBeTrue()
        ->and($entry['overridden_features'])->toContain('morning_integration');
});

it('does not report morning as available to an unflagged admin', function () {
    $user = $this->actingAsUser();
    $workspace = $this->createUserWorkspace($user);

    $payload = $this->getJson(route('open.workspaces.index'))
        ->assertSuccessful()
        ->json();

    $entry = collect($payload)->firstWhere('id', $workspace->id);

    expect($entry['morning_available'])->toBeFalse()
        ->and($entry['morning_plan_required'])->toBeFalse()
        ->and($entry['overridden_features'])->toBe([]);
});
