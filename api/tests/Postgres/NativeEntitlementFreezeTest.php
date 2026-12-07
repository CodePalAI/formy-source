<?php

namespace Tests\Postgres;

use App\Models\License;
use App\Models\User;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\EntitlementFailure;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementWritesFrozen;
use App\Service\Plans\NativeEntitlementFreeze;
use App\Service\Plans\NativeEntitlementManifest;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementState;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\Helpers\NativeEntitlementPostgresTestCase;

/**
 * The entitlement write freeze a re-seal holds instead of draining the
 * writers, on real PostgreSQL row locks and separate processes: taking it
 * waits for every gateway transaction already running, every billing writer
 * after it is refused while reads and other writes carry on, and the re-seal
 * under it fences the witnesses issued before it.
 */
final class NativeEntitlementFreezeTest extends NativeEntitlementPostgresTestCase
{
    protected function tearDown(): void
    {
        if (isset($this->app)) {
            while (DB::transactionLevel() > 0) {
                DB::rollBack();
            }
            DB::table('native_entitlement_policy_state')->where('id', 1)->update([
                'writes_frozen_until' => null, 'writes_frozen_by' => null,
                'writer_generation' => EntitlementProfile::WRITER_GENERATION,
            ]);
        }
        parent::tearDown();
    }

    public function test_the_freeze_waits_for_an_in_flight_gateway_and_then_refuses_only_billing_writers(): void
    {
        [$actor, $owner, $workspace, $form] = $this->nativeFixture();
        $other = User::factory()->create();
        $license = License::create([
            'license_key' => 'native-'.Str::uuid(), 'license_provider' => 'appsumo',
            'user_id' => $owner->id, 'status' => 'active', 'meta' => ['tier' => 1],
        ]);
        $scope = $this->startWorkers([['hold_scope', $this->scopePayload($actor, $workspace, $form)]])[0];
        $this->assertHolding($scope);
        $freeze = $this->startWorkers([['freeze', ['holder' => 'deploy-prod/1']]]);
        $this->assertBlocked($freeze);
        $this->assertFalse(app(NativeEntitlementFreeze::class)->active());
        $this->releaseWorker($scope);
        $this->assertSame(1, $this->results([$scope])[0]['callbacks']);
        $this->assertArrayHasKey('result', $this->results($freeze)[0]);
        $this->assertSame('deploy-prod/1', app(NativeEntitlementFreeze::class)->current()->holder);

        $revision = $owner->fresh()->entitlement_revision;
        $event = 'evt_'.Str::uuid();
        $refused = $this->startWorkers([
            ['grant', ['user_id' => $owner->id, 'tier' => 'pro']],
            ['license', ['id' => $license->id, 'changes' => ['meta' => ['tier' => 2]]]],
            ['flag', ['user_id' => $other->id, 'enabled' => true]],
            ['paddle', ['event_id' => $event, 'event_type' => 'api_key.expiring', 'data' => []]],
        ]);
        foreach ($this->results($refused) as $result) {
            $this->assertSame(EntitlementWritesFrozen::CODE, $result['error'] ?? null, json_encode($result));
        }
        $this->assertSame(0, $owner->subscriptions()->count());
        $this->assertSame(1, $license->fresh()->meta['tier']);
        $this->assertSame(0, DB::table('user_feature_flags')->where('user_id', $other->id)->count());
        $this->assertFalse(DB::table('paddle_webhook_events')->where('event_id', $event)->exists());
        $this->assertSame($revision, $owner->fresh()->entitlement_revision);

        $email = Str::uuid().'@example.test';
        $carriedOn = $this->startWorkers([
            ['hold_scope', $this->scopePayload($actor, $workspace, $form)],
            ['email', ['user_id' => $owner->id, 'email' => $email]],
            ['membership', ['user_id' => $actor->id, 'workspace_id' => $workspace->id, 'role' => 'admin']],
        ]);
        $this->assertHolding($carriedOn[0]);
        $this->releaseWorker($carriedOn[0]);
        foreach ($this->results($carriedOn) as $result) {
            $this->assertArrayHasKey('result', $result, json_encode($result));
        }
        $this->assertSame($email, $owner->fresh()->email);

        $this->assertSame('lifted', app(NativeEntitlementFreeze::class)->lift('deploy-prod/1'));
        $granted = $this->startWorkers([['grant', ['user_id' => $owner->id, 'tier' => 'pro']]]);
        $this->assertArrayHasKey('result', $this->results($granted)[0]);
        $this->assertSame(1, $owner->subscriptions()->count());
    }

    public function test_the_freeze_waits_for_a_fenced_billing_write_and_refuses_one_while_it_waits(): void
    {
        // A billing route or job in the fence (NativeEntitlementFreeze::whileWritable()),
        // say mid-way through a Paddle call that no gateway lock covers.
        $route = $this->startWorkers([['hold_fence', []]])[0];
        $this->assertHolding($route);
        $freeze = $this->startWorkers([['freeze', ['holder' => 'deploy-prod/6']]]);
        $this->assertBlocked($freeze);
        $this->assertFalse(app(NativeEntitlementFreeze::class)->active());

        // One that starts while the freeze waits is refused at once: it never waits.
        $late = $this->startWorkers([['fenced', []]]);
        $this->assertSame(EntitlementWritesFrozen::CODE, $this->results($late)[0]['error'] ?? null);
        $this->assertSame(0, $this->results($late)[0]['callbacks']);

        $this->releaseWorker($route);
        $this->assertSame(['result' => 'ran', 'callbacks' => 1], $this->results([$route])[0]);
        $this->assertArrayHasKey('result', $this->results($freeze)[0]);
        $this->assertSame('deploy-prod/6', app(NativeEntitlementFreeze::class)->current()->holder);

        $frozen = $this->startWorkers([['fenced', []]]);
        $this->assertSame(EntitlementWritesFrozen::CODE, $this->results($frozen)[0]['error'] ?? null);

        // Extending only extends: once the holder's freeze is gone, it fails.
        $extended = $this->startWorkers([['freeze', ['holder' => 'deploy-prod/6', 'extend_only' => true]]]);
        $this->assertArrayHasKey('result', $this->results($extended)[0]);
        $this->assertSame('lifted', app(NativeEntitlementFreeze::class)->lift('deploy-prod/6'));
        $this->assertSame(['result' => 'ran', 'callbacks' => 1], $this->results($this->startWorkers([['fenced', []]]))[0]);
        try {
            app(NativeEntitlementFreeze::class)->freeze('deploy-prod/6', 30, extendOnly: true);
            $this->fail('An extend-only freeze took a freeze its holder no longer held.');
        } catch (\RuntimeException $exception) {
            $this->assertStringContainsString('no longer holds the entitlement write freeze', $exception->getMessage());
        }
        $this->assertFalse(app(NativeEntitlementFreeze::class)->active());
    }

    public function test_a_fenced_write_that_fails_inside_a_transaction_leaves_no_fence_behind(): void
    {
        $freeze = app(NativeEntitlementFreeze::class);
        DB::beginTransaction();
        try {
            $freeze->whileWritable(fn () => $freeze->whileWritable(fn () => DB::select('select 1/0')));
            $this->fail('Division by zero went unnoticed.');
        } catch (QueryException) {
            // The outer transaction is now aborted, as a failed write leaves it.
        } finally {
            DB::rollBack();
        }

        $this->assertSame(0, DB::scalar("select count(*) from pg_locks where locktype = 'advisory'"));
        $taken = $this->startWorkers([['freeze', ['holder' => 'deploy-prod/7']]]);
        $this->assertArrayHasKey('result', $this->results($taken)[0]);
        $this->assertSame('lifted', $freeze->lift('deploy-prod/7'));
    }

    public function test_the_re_seal_under_the_freeze_waits_for_in_flight_reads_and_fences_their_witnesses(): void
    {
        [$actor, , $workspace, $form] = $this->nativeFixture();
        $set = $this->readSet($workspace, $form);
        $witness = app(NativeEntitlementRoots::class)->run($set, [$actor->id], fn ($scope) => $scope->witness());
        app(NativeEntitlementFreeze::class)->freeze('deploy-prod/2', 30);
        $before = DB::table('native_entitlement_policy_state')->where('id', 1)->first();

        // Reads keep working under the freeze until the re-seal itself.
        $scope = $this->startWorkers([['hold_scope', $this->scopePayload($actor, $workspace, $form)]])[0];
        $this->assertHolding($scope);
        $advance = $this->startWorkers([['advance_under_freeze', ['holder' => 'deploy-prod/2']]]);
        $this->assertBlocked($advance);
        $this->releaseWorker($scope);
        $this->assertSame(1, $this->results([$scope])[0]['callbacks']);
        $revision = $this->results($advance)[0]['result'];
        $this->assertGreaterThan($before->operator_revision, $revision);

        $after = DB::table('native_entitlement_policy_state')->where('id', 1)->first();
        $this->assertSame($revision, $after->operator_revision);
        $this->assertSame($before->global_flag_revision, $after->global_flag_revision);
        $this->assertSame(EntitlementProfile::WRITER_GENERATION, $after->writer_generation);
        $this->assertSame('deploy-prod/2', $after->writes_frozen_by);
        try {
            app(NativeEntitlementRoots::class)->run($set, [$actor->id], fn ($scope) => $scope->assertWitness($witness));
            $this->fail('A witness from before the re-seal survived it.');
        } catch (EntitlementException $exception) {
            $this->assertSame(EntitlementFailure::HistoryChanged, $exception->failure);
        }
    }

    public function test_a_stale_seal_under_the_freeze_tells_callers_to_come_back_and_re_seals_only_for_its_holder(): void
    {
        [$actor, , $workspace, $form] = $this->nativeFixture();
        $set = $this->readSet($workspace, $form);
        DB::table('native_entitlement_policy_state')->where('id', 1)->update(['config_fingerprint' => str_repeat('a', 64)]);
        $roots = fn () => app(NativeEntitlementRoots::class)->run($set, [$actor->id], fn () => 'ran');
        try {
            $roots();
            $this->fail('A stale seal ran an entitlement scope.');
        } catch (EntitlementException $exception) {
            $this->assertSame(EntitlementFailure::Unavailable, $exception->failure);
        }

        $this->assertSame(1, Artisan::call('native-entitlements:advance', ['--under-freeze' => 'deploy-prod/3']));
        $this->assertStringContainsString('No live entitlement write freeze is held by deploy-prod/3', Artisan::output());
        app(NativeEntitlementFreeze::class)->freeze('reseal/4', 30);
        try {
            $roots();
            $this->fail('A stale seal under a freeze ran an entitlement scope.');
        } catch (EntitlementWritesFrozen $exception) {
            $this->assertGreaterThanOrEqual(30, $exception->retryAfterSeconds());
        }
        $this->assertSame(1, Artisan::call('native-entitlements:advance', ['--under-freeze' => 'deploy-prod/3']));
        $this->assertSame(str_repeat('a', 64), DB::table('native_entitlement_policy_state')->value('config_fingerprint'));
        $this->assertSame(1, Artisan::call('native-entitlements:check', ['--strict' => true]));
        $this->assertSame(0, Artisan::call('native-entitlements:check'));

        DB::beginTransaction();
        try {
            app(NativeEntitlementState::class)->advanceUnderFreeze('reseal/4');
            $this->fail('The re-seal widened an outer transaction.');
        } catch (EntitlementException $exception) {
            $this->assertSame(EntitlementFailure::IncompatiblePrefix, $exception->failure);
        } finally {
            DB::rollBack();
        }

        $this->assertSame(0, Artisan::call('native-entitlements:advance', ['--under-freeze' => 'reseal/4']));
        $this->assertSame(app(NativeEntitlementManifest::class)->fingerprint(), DB::table('native_entitlement_policy_state')->value('config_fingerprint'));
        $this->assertSame(0, Artisan::call('native-entitlements:check', ['--strict' => true]));
        $this->assertSame('ran', $roots());
        $this->assertSame(0, Artisan::call('native-entitlements:unfreeze', ['--holder' => 'reseal/4']));
        $this->assertFalse(app(NativeEntitlementFreeze::class)->active());
    }

    public function test_a_writer_generation_change_is_never_re_sealed_under_the_freeze(): void
    {
        DB::table('native_entitlement_policy_state')->where('id', 1)->update([
            'writer_generation' => EntitlementProfile::WRITER_GENERATION + 1,
        ]);
        $before = (array) DB::table('native_entitlement_policy_state')->where('id', 1)->first();
        app(NativeEntitlementFreeze::class)->freeze('deploy-prod/5', 30);

        $this->assertSame(1, Artisan::call('native-entitlements:advance', ['--under-freeze' => 'deploy-prod/5']));
        $this->assertStringContainsString('No re-seal can adopt that', Artisan::output());
        $after = (array) DB::table('native_entitlement_policy_state')->where('id', 1)->first();
        $this->assertSame($before['operator_revision'], $after['operator_revision']);
        $this->assertSame($before['config_fingerprint'], $after['config_fingerprint']);
    }

    private function scopePayload($actor, $workspace, $form): array
    {
        return ['prefix' => [$actor->id], 'workspaces' => [$workspace->id], 'forms' => [$form->id => $workspace->id]];
    }
}
