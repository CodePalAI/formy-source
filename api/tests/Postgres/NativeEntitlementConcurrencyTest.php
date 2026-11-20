<?php

namespace Tests\Postgres;

use App\Models\License;
use App\Models\User;
use App\Service\FeatureFlags\FeatureFlags;
use App\Service\Plans\EntitlementFailure;
use App\Service\WorkspaceMemberships;
use Illuminate\Support\Str;
use Tests\Helpers\McpWorkerOutput;
use Tests\Helpers\NativeEntitlementPostgresTestCase;

final class NativeEntitlementConcurrencyTest extends NativeEntitlementPostgresTestCase
{
    public function test_held_complete_native_scope_blocks_real_owner_grant_email_license_and_global_flag_writers(): void
    {
        [$actor, $owner, $workspace, $form] = $this->nativeFixture();
        $other = User::factory()->create();
        $license = License::create([
            'license_key' => 'native-'.Str::uuid(), 'license_provider' => 'appsumo',
            'user_id' => $owner->id, 'status' => 'active', 'meta' => ['tier' => 1],
        ]);
        $scope = $this->startWorkers([['hold_scope', $this->scopePayload($actor, $workspace, $form)]])[0];
        $this->assertHolding($scope);
        $writers = $this->startWorkers([
            ['grant', ['user_id' => $owner->id, 'tier' => 'pro']],
            ['email', ['user_id' => $owner->id, 'email' => Str::uuid().'@example.test']],
            ['license', ['id' => $license->id, 'changes' => ['meta' => ['tier' => 2]]]],
            ['flag', ['user_id' => $other->id, 'enabled' => true]],
        ]);
        $this->assertBlocked($writers);
        $this->releaseWorker($scope);
        $this->assertSame(1, $this->results([$scope])[0]['callbacks']);
        foreach ($this->results($writers) as $result) {
            $this->assertArrayHasKey('result', $result);
        }
        $this->assertSame(2, $license->fresh()->meta['tier']);
    }

    public function test_owner_discovery_change_retries_the_whole_prefix_before_running_the_body_once(): void
    {
        [$actor, , $workspace, $form] = $this->nativeFixture();
        $candidate = User::factory()->create();
        $workspace->users()->attach($candidate, ['role' => 'user']);
        $payload = $this->scopePayload($actor, $workspace, $form) + ['stops' => 1];
        $scope = $this->startWorkers([['prefix_scope', $payload]])[0];
        $this->waitForPrefix($scope, 1);
        $this->role($candidate, $workspace, 'admin');
        $this->releaseWorker($scope);
        $result = $this->results([$scope])[0];
        $this->assertSame(1, $result['callbacks']);
        $this->assertContains($candidate->id, array_column($result['result']['owners'], 'user_id'));
    }

    public function test_three_unstable_discovery_attempts_fail_with_zero_effectful_callbacks(): void
    {
        [$actor, , $workspace, $form] = $this->nativeFixture();
        $candidate = User::factory()->create();
        $workspace->users()->attach($candidate, ['role' => 'user']);
        $payload = $this->scopePayload($actor, $workspace, $form) + ['stops' => 3];
        $scope = $this->startWorkers([['prefix_scope', $payload]])[0];
        foreach (['admin', 'user', 'admin'] as $index => $role) {
            $this->waitForPrefix($scope, $index + 1);
            $this->role($candidate, $workspace, $role);
            $this->workers[$scope]['input']->write("CONTINUE\n");
            $this->workers[$scope]['process']->isRunning();
        }
        $result = $this->results([$scope])[0];
        $this->assertSame(0, $result['callbacks']);
        $this->assertSame(EntitlementFailure::PrefixChanged->value, $result['error']);
    }

    public function test_flag_reassignment_waits_on_its_old_grantor_before_the_global_root(): void
    {
        [$actor, , $workspace, $form] = $this->nativeFixture();
        $holder = User::factory()->create();
        FeatureFlags::set($holder, 'native_analytics', false, $actor);
        $scope = $this->startWorkers([['hold_scope', $this->scopePayload($actor, $workspace, $form)]])[0];
        $this->assertHolding($scope);
        $writers = $this->startWorkers([['flag', ['user_id' => $holder->id, 'enabled' => true]]]);
        $this->assertBlocked($writers);
        $this->releaseWorker($scope);
        $this->results([$scope]);
        $this->assertArrayHasKey('result', $this->results($writers)[0]);
    }

    private function scopePayload($actor, $workspace, $form): array
    {
        return ['prefix' => [$actor->id], 'workspaces' => [$workspace->id], 'forms' => [$form->id => $workspace->id]];
    }

    private function waitForPrefix(int $index, int $attempt): void
    {
        $process = $this->workers[$index]['process'];
        $this->assertTrue(
            McpWorkerOutput::waitFor($process, '/^PREFIX:'.$attempt.'\n/m'),
            'Native discovery did not reach its held User prefix: '.$process->getErrorOutput()
        );
    }

    private function role($user, $workspace, string $role): void
    {
        app(WorkspaceMemberships::class)->locked($user, $workspace, static function ($member, $current) use ($role): void {
            app(WorkspaceMemberships::class)->changeRoleLocked($member, $current, $role);
        });
    }
}
