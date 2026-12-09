<?php

use App\Service\FeatureFlags\FeatureFlags;
use App\Service\Mcp\Runtime\McpLiveEntitlements;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementManifest;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\PlanPolicy;
use Illuminate\Support\Facades\DB;
use Tests\Helpers\NativeEntitlementPostgresTestCase;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(function () {
    NativeEntitlementPostgresTestCase::nativeEvents();
    config([
        'formy.pricing_enabled' => true,
        'feature-flags.enabled' => true,
        'feature-flags.flags.morning_integration.plan_feature' => 'partial_submissions',
        'native-entitlements.authority_generation' => 1,
        'pricing.test.basic.product_id' => 'prod_test_basic',
        'pricing.test.pro.product_id' => 'prod_test_pro',
    ]);
    DB::table('native_entitlement_policy_state')->where('id', 1)->update([
        'config_fingerprint' => app(NativeEntitlementManifest::class)->fingerprint(),
    ]);
});

it('rejects an entitlement refresh or history check without a genuine active scope', function () {
    $workspace = $this->createUserWorkspace($this->createUserOnTier('pro'));

    expect(fn () => app(McpLiveEntitlements::class)->refresh($workspace))->toThrow(EntitlementException::class)
        ->and(fn () => app(McpLiveEntitlements::class)->canReadHistory($workspace))->toThrow(EntitlementException::class);
});

it('uses the scoped native workspace after a warmed subscription is removed', function () {
    $owner = $this->createUserOnTier('basic');
    $workspace = $this->createUserWorkspace($owner)->load('users.subscriptions.items');
    expect(PlanPolicy::workspaceHasFeature($workspace, 'partial_submissions'))->toBeTrue();
    $owner->subscriptions()->firstOrFail()->forceFill(['status' => 'canceled', 'ends_at' => now()->subDay()])->save();

    app(NativeEntitlementRoots::class)->run(
        new EntitlementReadSet(EntitlementProfile::WorkspaceRead, [$workspace->id]),
        [$owner->id],
        function ($scope) use ($workspace) {
            $fresh = app(McpLiveEntitlements::class)->refresh($workspace);
            expect($fresh)->toBe($scope->workspace($workspace->id))->not->toBe($workspace)
                ->and(PlanPolicy::workspaceHasFeature($fresh, 'partial_submissions'))->toBeFalse()
                ->and(app(McpLiveEntitlements::class)->canReadHistory($workspace))->toBeFalse();
        },
    );
});

it('does not reuse a warmed feature override in a fresh native scope', function () {
    $owner = $this->createUser();
    $workspace = $this->createUserWorkspace($owner)->load('users');
    FeatureFlags::set($owner, 'morning_integration', true);
    expect(PlanPolicy::workspaceHasFeature($workspace, 'partial_submissions'))->toBeTrue();
    FeatureFlags::set($owner, 'morning_integration', false);

    app(NativeEntitlementRoots::class)->run(
        new EntitlementReadSet(EntitlementProfile::WorkspaceRead, [$workspace->id]),
        [$owner->id],
        function () use ($workspace) {
            $fresh = app(McpLiveEntitlements::class)->refresh($workspace);
            expect(PlanPolicy::workspaceHasFeature($fresh, 'partial_submissions'))->toBeFalse();
        },
    );
});

it('does not retain a former owner through an eager-loaded membership in a fresh scope', function () {
    $formerOwner = $this->createUserOnTier('basic');
    $currentOwner = $this->createUser();
    $workspace = $this->createUserWorkspace($formerOwner);
    $workspace->users()->attach($currentOwner, ['role' => 'admin']);
    $workspace->load('users');

    expect(PlanPolicy::workspaceHasFeature($workspace, 'partial_submissions'))->toBeTrue();
    $workspace->users()->detach($formerOwner);

    app(NativeEntitlementRoots::class)->run(
        new EntitlementReadSet(EntitlementProfile::WorkspaceRead, [$workspace->id]),
        [$currentOwner->id],
        function () use ($workspace) {
            $fresh = app(McpLiveEntitlements::class)->refresh($workspace);
            expect(PlanPolicy::workspaceHasFeature($fresh, 'partial_submissions'))->toBeFalse();
        },
    );
});

it('rejects another workspace and an incompatible native profile instead of clearing caches', function () {
    $owner = $this->createUserOnTier('pro');
    $workspace = $this->createUserWorkspace($owner);
    $other = $this->createUserWorkspace($owner);
    app(NativeEntitlementRoots::class)->run(
        new EntitlementReadSet(EntitlementProfile::WorkspaceRead, [$workspace->id]),
        [$owner->id],
        fn () => expect(fn () => app(McpLiveEntitlements::class)->refresh($other))->toThrow(EntitlementException::class),
    );
    app(NativeEntitlementRoots::class)->run(
        new EntitlementReadSet(EntitlementProfile::FormDefinition, [$workspace->id]),
        [$owner->id],
        fn () => expect(fn () => app(McpLiveEntitlements::class)->refresh($workspace))->toThrow(EntitlementException::class),
    );
});
