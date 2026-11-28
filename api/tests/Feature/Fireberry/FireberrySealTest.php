<?php

use App\Service\FeatureFlags\FeatureFlags;
use App\Service\Plans\NativeEntitlementManifest;

/*
 * Formy for Fireberry's switches are operational, not entitlement: turning the
 * integration on or off, or changing which organizations may use it, must never
 * stale the sealed native entitlement state, because a re-seal drains the API.
 * The release that adds the plans tiers and the catalog entry re-seals once.
 */

it('keeps the Fireberry switch and allowlist out of the native entitlement fingerprint', function () {
    $manifest = app(NativeEntitlementManifest::class);
    config(['fireberry.enabled' => false, 'fireberry.org_allowlist' => []]);
    $sealed = $manifest->fingerprint();

    config(['fireberry.enabled' => true]);
    expect($manifest->fingerprint())->toBe($sealed);

    config(['fireberry.org_allowlist' => ['6faa241f-590b-47d8-bff9-9f61076c8ee2']]);
    expect($manifest->fingerprint())->toBe($sealed);

    config(['fireberry.enabled' => false]);
    expect($manifest->fingerprint())->toBe($sealed);
});

it('lets no account grant reach past the Fireberry switch', function () {
    $definition = FeatureFlags::definitions()['fireberry_integration'];

    expect($definition['plan_feature'])->toBe('fireberry_integration')
        ->and($definition['deployment_flag'])->toBeNull()
        ->and($definition['dangerous'])->toBeTrue()
        ->and(FeatureFlags::deploymentFlagOverridden('fireberry.enabled'))->toBeFalse();
});
