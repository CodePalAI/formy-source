<?php

namespace Tests\Postgres;

use App\Http\Controllers\Webhook\PaddleController;
use App\Models\Billing\SubscriptionItem;
use App\Models\License;
use App\Models\User;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\FeatureFlags\FeatureFlags;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementFailure;
use App\Service\Plans\NativeEntitlementChanges;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementWriteCancelled;
use App\Service\WorkspaceMemberships;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Paddle\Cashier;
use RuntimeException;
use Tests\Helpers\NativeEntitlementPostgresTestCase;

final class NativeEntitlementWritersTest extends NativeEntitlementPostgresTestCase
{
    public function test_item_only_change_back_advances_history_and_fences_the_original_witness(): void
    {
        [$actor, $owner, $workspace, $form] = $this->nativeFixture();
        $subscription = $this->subscription($owner, 'manual_lite');
        $set = $this->readSet($workspace, $form);
        $original = app(NativeEntitlementRoots::class)->run($set, [$actor->id], fn ($scope) => $scope->witness());
        $revision = $owner->fresh()->entitlement_revision;
        $item = $subscription->items()->firstOrFail();
        $item->update(['product_id' => 'manual_pro']);
        $item->update(['product_id' => 'manual_lite']);
        $this->assertSame($revision + 2, $owner->fresh()->entitlement_revision);
        $this->assertSame('lite', $owner->fresh()->plan_tier);
        $this->expectException(EntitlementException::class);
        app(NativeEntitlementRoots::class)->run($set, [$actor->id], fn ($scope) => $scope->assertWitness($original));
    }

    public function test_aggregate_item_veto_rolls_back_subscription_history_and_prior_item_writes(): void
    {
        [, $owner] = $this->nativeFixture();
        $revision = $owner->fresh()->entitlement_revision;
        $dispatcher = SubscriptionItem::getEventDispatcher();
        SubscriptionItem::setEventDispatcher(clone $dispatcher->dispatcher);
        try {
            SubscriptionItem::saving(static fn () => false);
            try {
                app(AdminSubscriptionService::class)->grantTier($owner, 'pro', 30);
                $this->fail('An item veto committed a partial manual grant.');
            } catch (NativeEntitlementWriteCancelled) {
                $this->addToAssertionCount(1);
            }
        } finally {
            SubscriptionItem::setEventDispatcher($dispatcher);
        }
        $this->assertSame(0, $owner->subscriptions()->count());
        $this->assertSame($revision, $owner->fresh()->entitlement_revision);
        $grant = app(AdminSubscriptionService::class)->grantTier($owner, 'pro', 30);
        $this->assertSame('manual_pro', $grant->items()->firstOrFail()->product_id);
        $this->assertGreaterThan($revision, $owner->fresh()->entitlement_revision);
    }

    public function test_model_veto_rolls_back_callback_side_writes_and_preserves_false_return(): void
    {
        [, $owner] = $this->nativeFixture();
        $item = $this->subscription($owner, 'manual_lite')->items()->firstOrFail();
        $revision = $owner->fresh()->entitlement_revision;
        $quantity = $item->quantity;
        $dispatcher = SubscriptionItem::getEventDispatcher();
        SubscriptionItem::setEventDispatcher(clone $dispatcher->dispatcher);
        try {
            SubscriptionItem::saving(static function ($candidate): bool {
                DB::table('subscription_items')->where('id', $candidate->id)->update(['quantity' => 27]);

                return false;
            });
            $item->product_id = 'manual_pro';
            $this->assertFalse($item->save());
        } finally {
            SubscriptionItem::setEventDispatcher($dispatcher);
        }
        $this->assertSame($quantity, $item->fresh()->quantity);
        $this->assertSame('manual_lite', $item->fresh()->product_id);
        $this->assertSame($revision, $owner->fresh()->entitlement_revision);
    }

    public function test_license_reparent_and_replacement_are_native_history_not_tier_only_hashes(): void
    {
        [, $owner] = $this->nativeFixture();
        $recipient = User::factory()->create();
        $license = License::create([
            'license_key' => 'native-'.Str::uuid(), 'license_provider' => 'appsumo',
            'user_id' => $owner->id, 'status' => 'active', 'meta' => ['tier' => 2],
        ]);
        $beforeOwner = $owner->fresh()->entitlement_revision;
        $beforeRecipient = $recipient->fresh()->entitlement_revision;
        $license->update(['user_id' => $recipient->id]);
        $this->assertSame($beforeOwner + 1, $owner->fresh()->entitlement_revision);
        $this->assertSame($beforeRecipient + 1, $recipient->fresh()->entitlement_revision);
        $license->update(['user_id' => $owner->id]);
        $this->assertSame($beforeOwner + 2, $owner->fresh()->entitlement_revision);
        $this->assertSame('enterprise', $owner->fresh()->plan_tier);
    }

    public function test_flag_note_and_dunning_metadata_do_not_advance_entitlement_but_change_back_does(): void
    {
        [, $owner] = $this->nativeFixture();
        $subscription = $this->subscription($owner, 'manual_lite');
        $flag = FeatureFlags::set($owner, 'native_analytics', true, note: 'Initial note');
        $userRevision = $owner->fresh()->entitlement_revision;
        $global = DB::table('native_entitlement_policy_state')->value('global_flag_revision');
        $flag->update(['note' => 'Changed note']);
        $subscription->update(['past_due_day3_notified_at' => now()]);
        $this->assertSame($userRevision, $owner->fresh()->entitlement_revision);
        $this->assertSame($global, DB::table('native_entitlement_policy_state')->value('global_flag_revision'));
        FeatureFlags::set($owner, 'native_analytics', false);
        FeatureFlags::set($owner, 'native_analytics', true);
        $this->assertSame($userRevision + 2, $owner->fresh()->entitlement_revision);
        $this->assertSame($global + 2, DB::table('native_entitlement_policy_state')->value('global_flag_revision'));
    }

    public function test_membership_change_back_advances_user_workspace_and_membership_histories(): void
    {
        [$actor, $owner, $workspace] = $this->nativeFixture();
        $userRevision = $actor->fresh()->entitlement_revision;
        $workspaceRevision = $workspace->fresh()->entitlement_revision;
        $memberRevision = DB::table('user_workspace')->where('user_id', $actor->id)->where('workspace_id', $workspace->id)
            ->value('authorization_revision');
        foreach (['admin', 'user'] as $role) {
            app(WorkspaceMemberships::class)->locked($actor, $workspace, static function ($member, $current) use ($role): void {
                app(WorkspaceMemberships::class)->changeRoleLocked($member, $current, $role);
            });
        }
        $this->assertSame($userRevision + 2, $actor->fresh()->entitlement_revision);
        $this->assertSame($workspaceRevision + 2, $workspace->fresh()->entitlement_revision);
        $this->assertSame($memberRevision + 2, DB::table('user_workspace')->where('user_id', $actor->id)
            ->where('workspace_id', $workspace->id)->value('authorization_revision'));
        $this->assertTrue($workspace->fresh()->isAdminUser($owner));
    }

    public function test_native_user_delete_fences_global_flags_and_workspace_succession(): void
    {
        [$actor, $owner, $workspace] = $this->nativeFixture();
        FeatureFlags::set($owner, 'native_analytics', true, $actor);
        $global = DB::table('native_entitlement_policy_state')->value('global_flag_revision');
        $actorRevision = $actor->fresh()->entitlement_revision;
        $workspaceRevision = $workspace->fresh()->entitlement_revision;
        $this->assertTrue($owner->delete());
        $this->assertNull($owner->fresh());
        $this->assertTrue($workspace->fresh()->isAdminUser($actor));
        $this->assertGreaterThan($actorRevision, $actor->fresh()->entitlement_revision);
        $this->assertGreaterThan($workspaceRevision, $workspace->fresh()->entitlement_revision);
        $this->assertSame($global + 1, DB::table('native_entitlement_policy_state')->value('global_flag_revision'));
    }

    public function test_workspace_cascade_advances_every_surviving_members_account_history(): void
    {
        [$actor, $owner, $workspace] = $this->nativeFixture();
        $actorRevision = $actor->fresh()->entitlement_revision;
        $ownerRevision = $owner->fresh()->entitlement_revision;
        $this->assertTrue($workspace->delete());
        $this->assertNull($workspace->fresh());
        $this->assertSame($actorRevision + 1, $actor->fresh()->entitlement_revision);
        $this->assertSame($ownerRevision + 1, $owner->fresh()->entitlement_revision);
    }

    public function test_native_unique_email_mutation_uses_strong_prefix_and_history(): void
    {
        [, $owner] = $this->nativeFixture();
        $oldEmail = $owner->email;
        $revision = $owner->fresh()->entitlement_revision;
        $security = $owner->fresh()->security_revision;
        $owner->update(['email' => Str::uuid().'@example.test']);
        $owner->update(['email' => $oldEmail]);
        $this->assertSame($revision + 2, $owner->fresh()->entitlement_revision);
        $this->assertSame($security + 2, $owner->fresh()->security_revision);
        $this->expectException(EntitlementException::class);
        app(NativeEntitlementChanges::class)->run([$owner->id], [], fn () => $owner->update(['email' => Str::uuid().'@example.test']));
    }

    public function test_registered_newborn_roots_cannot_escape_a_rolled_back_savepoint(): void
    {
        [$actor] = $this->nativeFixture();
        app(NativeEntitlementChanges::class)->run([$actor->id], [], function () use ($actor): void {
            $newUserId = null;
            try {
                DB::transaction(function () use (&$newUserId): void {
                    $newUserId = User::factory()->create()->id;
                    throw new RuntimeException('Roll back the newborn savepoint.');
                });
            } catch (RuntimeException $exception) {
                $this->assertSame('Roll back the newborn savepoint.', $exception->getMessage());
            }
            try {
                app(NativeEntitlementChanges::class)->run([$newUserId], [], fn () => $this->fail('Rolled-back User retained prefix authority.'));
            } catch (EntitlementException $exception) {
                $this->assertSame(EntitlementFailure::IncompatiblePrefix, $exception->failure);
            }
            app(NativeEntitlementChanges::class)->run([$actor->id], [], fn () => $this->assertTrue(true));
        });
    }

    public function test_strict_writer_generation_rejects_unproven_outer_transactions_before_callbacks(): void
    {
        [, $owner] = $this->nativeFixture();
        $this->expectException(EntitlementException::class);
        DB::transaction(fn () => app(NativeEntitlementChanges::class)->run(
            [$owner->id],
            [],
            fn () => $this->fail('Writer silently appended a User lock.'),
        ));
    }

    public function test_paddle_bulk_item_replacement_and_trial_clear_are_one_history_boundary(): void
    {
        [, $owner] = $this->nativeFixture();
        $class = Cashier::$customerModel;
        $customer = (new $class())->forceFill([
            'billable_type' => $owner->getMorphClass(), 'billable_id' => $owner->id,
            'paddle_id' => 'ctm_'.Str::lower(Str::random(26)), 'trial_ends_at' => now()->addDays(10),
        ]);
        $customer->save();
        $paddleId = 'sub_'.Str::lower(Str::random(26));
        $send = static function (string $event, array $items) use ($customer, $paddleId): void {
            $request = Request::create('/paddle/webhook', 'POST', [], [], [], ['CONTENT_TYPE' => 'application/json'], json_encode([
                'event_id' => 'evt_'.Str::uuid(), 'event_type' => $event, 'occurred_at' => now()->toIso8601String(),
                'data' => [
                    'id' => $paddleId, 'customer_id' => $customer->paddle_id, 'status' => 'active', 'items' => $items,
                ],
            ], JSON_THROW_ON_ERROR));
            app(PaddleController::class)($request);
        };
        $lite = ['price' => ['id' => 'native-price-lite', 'product_id' => 'manual_lite'], 'status' => 'active', 'quantity' => 1];
        $pro = ['price' => ['id' => 'native-price-pro', 'product_id' => 'manual_pro'], 'status' => 'active', 'quantity' => 1];
        $revision = $owner->fresh()->entitlement_revision;
        $send('subscription.created', [$lite]);
        $this->assertNull($customer->fresh()->trial_ends_at);
        $subscription = $owner->subscriptions()->where('paddle_id', $paddleId)->firstOrFail();
        $afterCreate = $owner->fresh()->entitlement_revision;
        $this->assertGreaterThan($revision, $afterCreate);
        $send('subscription.updated', [$pro]);
        $this->assertSame(['native-price-pro'], $subscription->items()->pluck('price_id')->all());
        $this->assertGreaterThan($afterCreate, $owner->fresh()->entitlement_revision);
        $this->assertSame('pro', $owner->fresh()->plan_tier);
    }
}
