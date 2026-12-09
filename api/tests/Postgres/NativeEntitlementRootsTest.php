<?php

namespace Tests\Postgres;

use App\Models\License;
use App\Models\User;
use App\Models\UserFeatureFlag;
use App\Models\Workspace;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\FeatureFlags\FeatureFlags;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementFailure;
use App\Service\Plans\EntitlementLifecycleLocks;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementCapabilities;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementScope;
use App\Service\Plans\PlanPolicy;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Paddle\Cashier;
use LogicException;
use Tests\Helpers\NativeEntitlementPostgresTestCase;

final class NativeEntitlementRootsTest extends NativeEntitlementPostgresTestCase
{
    public function test_fresh_scope_ignores_all_warm_model_and_flag_caches_and_loaded_relations(): void
    {
        [$actor, $owner, $workspace, $form] = $this->nativeFixture();
        $workspace->load('users.subscriptions.items', 'users.licenses');
        $owner->load('subscriptions.items', 'licenses');
        $this->assertSame('free', $workspace->plan_tier);
        $this->assertSame('free', $owner->plan_tier);
        $this->assertNull($owner->activeLicense());
        $this->assertFalse($workspace->is_trialing);
        $this->assertSame([], FeatureFlags::forWorkspace($workspace));
        $this->subscription($owner, 'manual_pro');
        UserFeatureFlag::create(['user_id' => $owner->id, 'flag' => 'native_analytics', 'enabled' => true]);
        Cache::put('feature_flags:active_holders', [], 600);
        app('feature_flags.request_memo')['set'] = [];
        $set = $this->readSet($workspace, $form);
        $escaped = null;
        app(NativeEntitlementRoots::class)->run($set, [$actor->id], function (NativeEntitlementScope $scope) use ($workspace, $owner, $actor, $set, &$escaped): void {
            $escaped = $scope;
            $this->assertSame($scope, app(NativeEntitlementRoots::class)->active($set));
            $scope->assertUser($actor->id);
            $this->assertSame('pro', PlanPolicy::tierForWorkspace($workspace));
            $this->assertSame('pro', PlanPolicy::tierForUser($owner));
            $this->assertSame(['native_analytics'], FeatureFlags::forWorkspace($workspace));
            $this->assertTrue(FeatureFlags::deploymentFlagOverridden('formy.upstream_v2.native_test'));
            $this->assertSame([$owner->id], array_map(fn ($row) => $row->user_id, $scope->witness()->value()->owners));
        });
        $this->assertNull(app(NativeEntitlementRoots::class)->current());
        $this->expectException(EntitlementException::class);
        $escaped->witness();
    }

    public function test_all_admin_owners_and_native_license_limits_remain_authoritative(): void
    {
        [$actor, $owner, $workspace, $form] = $this->nativeFixture();
        $this->subscription($owner, 'manual_lite');
        $paid = User::factory()->create();
        $workspace->users()->attach($paid, ['role' => 'admin']);
        $license = License::create([
            'license_key' => 'native-'.Str::uuid(), 'license_provider' => 'appsumo',
            'user_id' => $paid->id, 'status' => 'active', 'meta' => ['tier' => 2],
        ]);
        app(NativeEntitlementRoots::class)->run($this->readSet($workspace, $form), [$actor->id], function ($scope) use ($workspace, $license): void {
            $this->assertSame('enterprise', $workspace->plan_tier);
            $this->assertSame($license->max_file_size, $workspace->max_file_size);
            $this->assertSame(10, $workspace->custom_domain_count_limit);
            $this->assertCount(2, $scope->witness()->value()->workspaces[0]->owners);
        });
    }

    public function test_native_unmapped_subscription_grandfather_is_not_replaced_with_a_new_tier_rule(): void
    {
        [$actor, $owner, $workspace, $form] = $this->nativeFixture();
        $this->subscription($owner, 'unmapped-native-product');
        app(NativeEntitlementRoots::class)->run($this->readSet($workspace, $form), [$actor->id], function () use ($workspace): void {
            $this->assertSame('enterprise', $workspace->plan_tier);
        });
    }

    public function test_generic_customer_trial_has_an_actual_fixed_native_time_boundary(): void
    {
        [$actor, $owner, $workspace, $form] = $this->nativeFixture();
        $until = CarbonImmutable::now()->addHour()->startOfSecond();
        $class = Cashier::$customerModel;
        (new $class())->forceFill([
            'billable_type' => $owner->getMorphClass(), 'billable_id' => $owner->id,
            'paddle_id' => 'native-'.Str::uuid(), 'trial_ends_at' => $until,
        ])->save();
        app(NativeEntitlementRoots::class)->run($this->readSet($workspace, $form), [$actor->id], function ($scope) use ($workspace, $until): void {
            $this->assertTrue($workspace->is_trialing);
            $this->assertSame($until->utc()->format('Y-m-d\TH:i:s.u\Z'), $scope->witness()->validUntil);
        });
    }

    public function test_native_status_only_subscription_trial_does_not_gain_a_date_based_restriction(): void
    {
        [$actor, $owner, $workspace, $form] = $this->nativeFixture();
        $subscription = $this->subscription($owner, 'manual_basic');
        $subscription->update(['status' => 'trialing', 'trial_ends_at' => now()->subYear(), 'ends_at' => now()->subDay()]);
        app(NativeEntitlementRoots::class)->run($this->readSet($workspace, $form), [$actor->id], function ($scope) use ($workspace): void {
            $this->assertTrue($workspace->is_trialing);
            $this->assertSame('basic', $workspace->plan_tier);
            $this->assertNull($scope->witness()->validUntil);
        });
    }

    public function test_pricing_disabled_preserves_native_semantics_but_not_unscoped_access(): void
    {
        [$actor, , $workspace, $form] = $this->nativeFixture();
        $foreign = Workspace::create(['name' => 'Undeclared native workspace']);
        config(['formy.pricing_enabled' => false]);
        $this->adoptFixtureConfiguration();
        app(NativeEntitlementRoots::class)->run($this->readSet($workspace, $form), [$actor->id], function () use ($workspace, $foreign): void {
            $this->assertSame('enterprise', $workspace->plan_tier);
            $this->assertTrue($workspace->is_pro);
            $this->assertFalse($workspace->is_trialing);
            try {
                $foreign->plan_tier;
                $this->fail('Undeclared pricing-disabled dependency was accepted.');
            } catch (EntitlementException $exception) {
                $this->assertSame(EntitlementFailure::UndeclaredRead, $exception->failure);
            }
        });
    }

    public function test_account_pro_reads_require_the_complete_explicit_actor_workspace_closure(): void
    {
        [$actor, , $workspace, $form] = $this->nativeFixture();
        $paid = User::factory()->create();
        $other = Workspace::create(['name' => 'Other account entitlement']);
        $other->users()->attach($actor, ['role' => 'readonly']);
        $other->users()->attach($paid, ['role' => 'admin']);
        $this->subscription($paid, 'manual_pro');
        $set = new EntitlementReadSet(EntitlementProfile::AccountWorkspaces, [], []);
        app(NativeEntitlementRoots::class)->run($set, [$actor->id], function ($scope) use ($actor): void {
            $this->assertTrue($actor->is_pro);
            $this->assertCount(2, $scope->witness()->value()->workspaces);
        });
        $this->expectException(EntitlementException::class);
        app(NativeEntitlementRoots::class)->run($this->readSet($workspace, $form), [$actor->id], fn () => $actor->is_pro);
    }

    public function test_existing_unproven_outer_transaction_is_not_silently_upgraded_to_a_root_scope(): void
    {
        [$actor, , $workspace, $form] = $this->nativeFixture();
        $called = false;
        DB::beginTransaction();
        try {
            app(NativeEntitlementRoots::class)->run($this->readSet($workspace, $form), [$actor->id], function () use (&$called): void {
                $called = true;
            });
            $this->fail('Unproven existing transaction was accepted.');
        } catch (EntitlementException $exception) {
            $this->assertSame(EntitlementFailure::IncompatiblePrefix, $exception->failure);
        } finally {
            DB::rollBack();
        }
        $this->assertFalse($called);
    }

    public function test_domain_prefix_exception_never_replays_a_callback_and_rolls_back_its_changes(): void
    {
        [$actor, , $workspace, $form] = $this->nativeFixture();
        $calls = 0;
        $old = $workspace->name;
        try {
            app(NativeEntitlementRoots::class)->run($this->readSet($workspace, $form), [$actor->id], function () use (&$calls, $workspace): void {
                $calls++;
                $workspace->update(['name' => 'Must roll back']);
                throw new EntitlementException(EntitlementFailure::PrefixChanged);
            });
            $this->fail('Callback failure was swallowed.');
        } catch (EntitlementException $exception) {
            $this->assertSame(EntitlementFailure::PrefixChanged, $exception->failure);
        }
        $this->assertSame(1, $calls);
        $this->assertSame($old, $workspace->fresh()->name);
        $this->assertNull(app(NativeEntitlementRoots::class)->current());
    }

    public function test_no_late_user_or_strong_lock_upgrade_or_scope_serialization_is_accepted(): void
    {
        [$actor, , $workspace, $form] = $this->nativeFixture();
        $foreign = User::factory()->create();
        app(NativeEntitlementRoots::class)->run($this->readSet($workspace, $form), [$actor->id], function ($scope) use ($foreign, $actor): void {
            foreach ([[$foreign->id, false], [$actor->id, true]] as [$id, $strong]) {
                try {
                    app(UserAuthorizationLock::class)->acquire($id, $strong);
                    $this->fail('Late User root/upgrade was accepted.');
                } catch (EntitlementException $exception) {
                    $this->assertSame(EntitlementFailure::IncompatiblePrefix, $exception->failure);
                }
            }
            try {
                serialize($scope);
                $this->fail('A transaction scope was serialized.');
            } catch (LogicException) {
                $this->addToAssertionCount(1);
            }
        });
    }

    public function test_limits_fail_before_lifecycle_or_domain_callbacks_without_truncation(): void
    {
        [$actor, , $workspace, $form] = $this->nativeFixture();
        config(['native-entitlements.max_user_roots' => 1]);
        $prefix = new class () implements EntitlementLifecycleLocks {
            public int $calls = 0;
            public function binding(): string
            {
                return str_repeat('a', 64);
            }
            public function acquire(): void
            {
                $this->calls++;
            }
        };
        $body = 0;
        try {
            app(NativeEntitlementRoots::class)->run($this->readSet($workspace, $form), [$actor->id], function () use (&$body): void {
                $body++;
            }, $prefix);
            $this->fail('Root overflow was truncated.');
        } catch (EntitlementException $exception) {
            $this->assertSame(EntitlementFailure::LimitExceeded, $exception->failure);
        }
        $this->assertSame(0, $prefix->calls);
        $this->assertSame(0, $body);
    }

    public function test_verified_boot_capability_cannot_bypass_current_configuration_checks(): void
    {
        [$actor, , $workspace, $form] = $this->nativeFixture();
        config(['native-entitlements.authority_generation' => 1]);
        $capability = NativeEntitlementCapabilities::verifyAtBoot();
        DB::enableQueryLog();
        DB::flushQueryLog();
        $this->assertTrue($capability->supports(EntitlementProfile::FormDefinition));
        $this->assertFalse($capability->supports(EntitlementProfile::SubmissionQuota));
        $this->assertSame([], DB::getQueryLog());
        DB::disableQueryLog();
        config(['opnform.extra_pro_users_emails' => [$actor->email]]);
        $this->expectException(EntitlementException::class);
        app(NativeEntitlementRoots::class)->run($this->readSet($workspace, $form), [$actor->id], fn () => $this->fail('Mismatched config ran a callback.'));
    }

}
