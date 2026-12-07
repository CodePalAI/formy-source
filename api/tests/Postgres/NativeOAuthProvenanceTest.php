<?php

namespace Tests\Postgres;

use App\Integrations\OAuth\OAuthProviderService as Method;
use App\Models\Auth\OAuthAuthenticationNamespace;
use App\Models\Auth\OAuthLoginProvenanceAttempt;
use App\Models\OAuthProvider;
use App\Models\User;
use App\Service\Auth\NativeOAuthNamespace;
use App\Service\Auth\OAuthIdentityMutex;
use App\Service\Auth\TwoFactorAuthService;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\OAuth\OAuthProviderService;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\Helpers\McpOperationsPostgresTestCase;
use Tests\Helpers\McpPostgresHarness;
use Tests\Helpers\NativeOAuthProvenance as Native;

final class NativeOAuthProvenanceTest extends McpOperationsPostgresTestCase
{
    protected function setUp(): void
    {
        // Reuse only the owned process barriers, without installing synthetic operations or faking native events.
        if (! getenv('MCP_TEST_PG_DATABASE')) {
            $this->markTestSkipped('Run the owned PostgreSQL launcher with the native OAuth provenance selector.');
        }
        $this->app = McpPostgresHarness::boot(false);
        config(Native::configuration());
        $current = OAuthAuthenticationNamespace::query()->find('google');
        $namespace = app(NativeOAuthNamespace::class)->change('google', $current?->revision ?? 0, true);
        config(['services.google.authentication_namespace_revision' => $namespace->revision]);
        $this->assertSame('pgsql', DB::connection()->getDriverName());
        $this->assertSame(0, DB::transactionLevel());
    }

    protected function workerScript(): string
    {
        return 'tests/Postgres/native-oauth-provenance-worker.php';
    }

    protected function additionalWorkerConfiguration(): array
    {
        return [
            ...Native::configuration(),
            'services.google.authentication_namespace_revision' => config('services.google.authentication_namespace_revision'),
        ];
    }

    public function test_cross_actor_first_links_serialize_on_the_actual_absent_identity_mutex(): void
    {
        $owner = User::factory()->create();
        $other = User::factory()->create();
        $subject = 'race-'.Str::uuid();
        DB::beginTransaction();
        $provider = app(OAuthProviderService::class)->createOrUpdateProvider($owner, Method::Google, Native::data($owner, $subject));
        $workers = $this->startWorkers([['begin', ['user_id' => $other->id, 'subject' => $subject]]]);
        $this->assertBlocked($workers);
        DB::commit();
        $result = $this->results($workers)[0];
        $this->assertSame(409, $result['status']);
        $this->assertSame('oauth_provider_already_linked', $result['error']);
        $this->assertFalse($result['token_exposed']);
        $this->assertSame(0, $result['db_level']);
        $this->assertSame($owner->id, (int) OAuthProvider::findOrFail($provider->id)->user_id);
        $this->assertSame(0, OAuthLoginProvenanceAttempt::where('user_id', $other->id)->count());
        $this->assertSame(1, app(OAuthIdentityMutex::class)->tuple('google', $subject)->count());
    }

    public function test_authentication_and_integration_converge_without_integration_enrollment_or_history_rewrite(): void
    {
        $user = User::factory()->create();
        $reference = Native::begin($user);
        $revision = $user->fresh()->security_revision;
        DB::beginTransaction();
        app(UserAuthorizationLock::class)->acquire($user->id);
        $workers = $this->startWorkers([
            ['complete', $reference->cacheReference()],
            ['integration', ['user_id' => $user->id]],
        ]);
        $this->assertBlocked($workers);
        DB::commit();
        [$login, $integration] = $this->results($workers);
        $this->assertSame(200, $login['status']);
        $this->assertSame(200, $integration['status']);
        $this->assertTrue($login['token_exposed']);
        $this->assertFalse($integration['token_exposed']);
        $this->assertSame([0], $login['login_event_levels']);
        $this->assertSame([], $integration['login_event_levels']);
        $provider = OAuthProvider::where('user_id', $user->id)->sole();
        $this->assertNotNull($provider->authentication_binding_id);
        $this->assertSame($revision + 1, $user->fresh()->security_revision);
        $this->assertSame(0, $login['db_level']);
        $this->assertSame(0, $integration['db_level']);
    }

    public function test_concurrent_completion_consumes_one_candidate_and_exposes_only_one_committed_login(): void
    {
        $user = User::factory()->create();
        $reference = Native::begin($user);
        $revision = $user->fresh()->security_revision;
        DB::beginTransaction();
        app(UserAuthorizationLock::class)->acquire($user->id);
        $workers = $this->startWorkers(array_fill(0, 2, ['complete', $reference->cacheReference()]));
        $this->assertBlocked($workers);
        DB::commit();
        $results = $this->results($workers);
        $statuses = array_column($results, 'status');
        sort($statuses);
        $this->assertSame([200, 409], $statuses);
        $this->assertSame(1, count(array_filter($results, fn ($result) => $result['token_exposed'])));
        $this->assertSame(1, array_sum(array_map(fn ($result) => count($result['login_event_levels']), $results)));
        $this->assertSame([0, 0], array_column($results, 'db_level'));
        $this->assertSame($revision + 1, $user->fresh()->security_revision);
        $this->assertNotNull(OAuthLoginProvenanceAttempt::findOrFail($reference->id)->consumed_at);
    }

    public function test_native_pending_mfa_observes_committed_password_block_recovery_unlink_and_user_deletion(): void
    {
        foreach (['password', 'blocked', 'recovery', 'unlink', 'user_delete'] as $change) {
            $user = User::factory()->create();
            $user->createTwoFactorAuth();
            $this->assertTrue($user->confirmTwoFactorAuth($user->makeTwoFactorCode()));
            $code = $user->getRecoveryCodes()->first()['code'];
            $reference = Native::begin($user);
            $pending = Native::complete($user, $reference)->getData(true)['pending_auth_token'];
            $cache = app(TwoFactorAuthService::class)->getPendingAuth($pending);
            $provider = OAuthProvider::where('user_id', $user->id)->sole();
            DB::beginTransaction();
            match ($change) {
                'password' => $user->forceFill(['password' => bcrypt('synthetic-changed-native-password')])->save(),
                'blocked' => $user->blockUser('Synthetic native login race', null),
                'recovery' => $user->generateRecoveryCodes(),
                'unlink' => $provider->deleteAuthorized($user),
                'user_delete' => $user->delete(),
            };
            $workers = $this->startWorkers([['mfa', ['pending' => $cache, 'token' => $pending, 'code' => $code]]]);
            $this->assertBlocked($workers);
            DB::commit();
            $result = $this->results($workers)[0];
            $this->assertSame(match ($change) {
                'blocked' => 403, 'user_delete' => 404, default => 409,
            }, $result['status'], $change);
            $this->assertFalse($result['token_exposed'], $change);
            $this->assertSame([], $result['login_event_levels'], $change);
            $this->assertSame(0, $result['db_level'], $change);
            $this->assertNull($provider->fresh()?->authentication_binding_id, $change);
        }
    }

    public function test_namespace_writer_waits_for_the_entire_real_login_completion_transaction(): void
    {
        $user = User::factory()->create();
        $reference = Native::begin($user);
        $revision = config('services.google.authentication_namespace_revision');
        $holder = $this->startWorkers([['complete_hold', $reference->cacheReference()]])[0];
        $this->assertHolding($holder);
        $writers = $this->startWorkers([['namespace', ['revision' => $revision]]]);
        $this->assertBlocked($writers);
        $this->releaseWorker($holder);
        $login = $this->results([$holder])[0];
        $changed = $this->results($writers)[0];
        $this->assertSame(200, $login['status']);
        $this->assertTrue($login['token_exposed']);
        $this->assertSame([0], $login['login_event_levels']);
        $this->assertSame(200, $changed['status']);
        $this->assertSame(0, $changed['db_level']);
        $this->assertSame($revision + 1, OAuthAuthenticationNamespace::findOrFail('google')->revision);
        $this->assertSame($revision, OAuthProvider::where('user_id', $user->id)->sole()->authentication_namespace_revision);
    }

    public function test_namespace_consumers_share_the_row_without_serializing_unrelated_actors(): void
    {
        $first = User::factory()->create();
        $second = User::factory()->create();
        $one = Native::begin($first);
        $two = Native::begin($second);
        $holder = $this->startWorkers([['complete_hold', $one->cacheReference()]])[0];
        $this->assertHolding($holder);
        $other = $this->results($this->startWorkers([['complete', $two->cacheReference()]]))[0];
        $this->assertSame(200, $other['status']);
        $this->assertTrue($other['token_exposed']);
        $this->releaseWorker($holder);
        $result = $this->results([$holder])[0];
        $this->assertSame(200, $result['status']);
        $this->assertSame([0], $result['login_event_levels']);
    }

    public function test_namespace_change_winning_the_lock_denies_an_already_captured_candidate(): void
    {
        $user = User::factory()->create();
        $reference = Native::begin($user);
        $revision = config('services.google.authentication_namespace_revision');
        $holder = $this->startWorkers([['namespace_hold', ['revision' => $revision]]])[0];
        $this->assertHolding($holder);
        $consumers = $this->startWorkers([['complete', $reference->cacheReference()]]);
        $this->assertBlocked($consumers);
        $this->releaseWorker($holder);
        $this->assertSame(200, $this->results([$holder])[0]['status']);
        $denied = $this->results($consumers)[0];
        $this->assertSame(409, $denied['status']);
        $this->assertFalse($denied['token_exposed']);
        $this->assertSame([], $denied['login_event_levels']);
        $this->assertSame(0, $denied['db_level']);
        $this->assertNull(OAuthProvider::where('user_id', $user->id)->sole()->authentication_binding_id);
        $this->assertNull(OAuthLoginProvenanceAttempt::findOrFail($reference->id)->consumed_at);
    }

    public function test_unlink_after_enrollment_waits_for_commit_then_retires_the_new_binding(): void
    {
        $user = User::factory()->create();
        $reference = Native::begin($user);
        $provider = OAuthProvider::where('user_id', $user->id)->sole();
        $revision = $user->fresh()->security_revision;
        $holder = $this->startWorkers([['complete_hold', $reference->cacheReference()]])[0];
        $this->assertHolding($holder);
        $writers = $this->startWorkers([['unlink', ['user_id' => $user->id, 'provider_id' => $provider->id]]]);
        $this->assertBlocked($writers);
        $this->releaseWorker($holder);
        $login = $this->results([$holder])[0];
        $deleted = $this->results($writers)[0];
        $this->assertSame(200, $login['status']);
        $this->assertTrue($login['token_exposed']);
        $this->assertSame([0], $login['login_event_levels']);
        $this->assertSame(200, $deleted['status']);
        $this->assertSame(0, $deleted['db_level']);
        $this->assertNull($provider->fresh());
        $this->assertNull(OAuthLoginProvenanceAttempt::find($reference->id));
        $this->assertSame($revision + 2, $user->fresh()->security_revision);
        $this->assertTrue(DB::table('oauth_identity_mutexes')->where('identity_key', $provider->identity_key)->exists());
    }

    public function test_native_mfa_ambiguity_and_foreign_morph_isolation_match_sqlite_without_new_uniqueness(): void
    {
        foreach ([[false, true], [true, false], [false, false], [true, true]] as [$first, $second]) {
            $user = User::factory()->create();
            $mfa = $user->createTwoFactorAuth();
            $mfa->forceFill(['enabled_at' => $first ? now() : null])->save();
            $duplicate = $mfa->replicate();
            $duplicate->enabled_at = $second ? now() : null;
            $duplicate->save();
            $results = $this->results($this->startWorkers([['begin', ['user_id' => $user->id]]]));
            $this->assertSame(409, $results[0]['status']);
            $this->assertSame('oauth_mfa_ambiguous', $results[0]['error']);
            $this->assertSame(0, OAuthLoginProvenanceAttempt::where('user_id', $user->id)->count());
            $this->assertSame(0, OAuthProvider::where('user_id', $user->id)->count());
        }
        $other = User::factory()->create();
        $factor = $other->createTwoFactorAuth();
        $factor->enabled_at = now();
        $factor->save();
        $user = User::factory()->create();
        $foreign = $factor->replicate();
        $foreign->forceFill(['authenticatable_id' => $user->id, 'authenticatable_type' => 'SyntheticForeignMorph'])->save();
        $reference = Native::begin($user);
        $result = $this->results($this->startWorkers([['complete', $reference->cacheReference()]]))[0];
        $this->assertSame(200, $result['status']);
        $this->assertTrue($result['token_exposed']);
    }
}
