<?php

namespace Tests\Postgres;

use App\Models\Mcp\Clients\McpClientIdentity;
use App\Models\Mcp\McpAccessToken;
use App\Models\Mcp\McpAuthorizationRequest;
use App\Models\Mcp\McpConnection;
use App\Models\Mcp\McpConsent;
use App\Models\Mcp\McpOAuthClient;
use App\Models\Mcp\McpOAuthPolicyState;
use App\Models\Mcp\McpRefreshFamily;
use App\Models\Mcp\McpRefreshToken;
use App\Models\User;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\Mcp\Auth\McpAuthorizationService;
use App\Service\Mcp\Auth\McpAuthorizationTarget;
use App\Service\Mcp\Auth\McpGrantAuthorizer;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpOAuthPolicy;
use App\Service\Mcp\Auth\McpOAuthPolicyLifecycle;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Auth\McpTokenService;
use App\Service\Mcp\Clients\McpClientProfile;
use App\Service\Mcp\Clients\McpClientProfiles;
use App\Service\Mcp\Clients\McpClientRegistrationMode;
use App\Service\Mcp\Clients\McpProfileClientRegistration;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Bootstrap\HandleExceptions;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Nyholm\Psr7\ServerRequest;
use PHPUnit\Framework\TestCase;
use Symfony\Component\Process\InputStream;
use Symfony\Component\Process\Process;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpPostgresHarness;
use Tests\Helpers\McpWorkerOutput;

final class McpOAuthConcurrencyTest extends TestCase
{
    private Application $app;

    private array $workers = [];

    protected function setUp(): void
    {
        parent::setUp();
        if (! getenv('MCP_TEST_PG_DATABASE')) {
            $this->markTestSkipped('Run scripts/test-mcp-oauth-postgres.php.');
        }
        $this->app = McpPostgresHarness::boot();
        $this->assertSame('pgsql', DB::connection()->getDriverName());
    }

    protected function tearDown(): void
    {
        try {
            foreach ($this->workers as $worker) {
                if ($worker['process']->isRunning()) {
                    $worker['process']->stop(0.2);
                }
            }
            if (isset($this->app)) {
                while (DB::transactionLevel() > 0) {
                    DB::rollBack();
                }
                Mail::assertNothingOutgoing();
                DB::disconnect();
                $this->app->flush();
                HandleExceptions::flushState($this);
            }
        } finally {
            parent::tearDown();
        }
    }

    public function test_concurrent_code_exchange_has_exactly_one_winner(): void
    {
        [, $client, $code] = $this->fixture();
        DB::beginTransaction();
        $this->lockConnection($code['connection_id']);
        $workers = $this->startWorkers(array_fill(0, 2, ['exchange', $this->codeBody($client, $code)]));
        $this->assertBlocked($workers);
        DB::commit();
        $results = $this->results($workers);
        $success = array_values(array_filter($results, fn ($result) => isset($result['result'])));
        $this->assertCount(1, $success);
        $this->assertSame(['invalid_grant'], array_values(array_column($results, 'error')));
        $context = McpOAuth::context($success[0]['result']['access_token']);
        $this->assertSame($client['client_id'], $context->identifiers()['client_id']);
        $this->assertSame(1, McpAccessToken::where('client_id', $client['client_id'])->count());
    }

    public function test_concurrent_refresh_rotates_once_and_replay_revocation_survives_failed_transaction(): void
    {
        [, $client, $code] = $this->fixture();
        $tokens = $this->exchange($this->codeBody($client, $code));
        $context = McpOAuth::context($tokens['access_token']);
        DB::beginTransaction();
        $this->lockConnection($code['connection_id']);
        $workers = $this->startWorkers(array_fill(0, 2, ['exchange', [
            'grant_type' => 'refresh_token', 'client_id' => $client['client_id'],
            'resource' => config('mcp.formy.resource_url'), 'refresh_token' => $tokens['refresh_token'],
        ]]));
        $this->assertBlocked($workers);
        DB::commit();
        $results = $this->results($workers);
        $this->assertCount(1, array_filter($results, fn ($result) => isset($result['result'])));
        $this->assertSame(['invalid_grant'], array_values(array_column($results, 'error')));
        $this->assertSame('refresh_replay', McpRefreshFamily::findOrFail($context->familyId)->revocation_reason);
        $this->assertSame(0, McpAccessToken::where('family_id', $context->familyId)->where('revoked', false)->count());
        $this->assertSame(0, McpRefreshToken::where('family_id', $context->familyId)->where('revoked', false)->count());
        $this->assertSame(2, McpAccessToken::where('family_id', $context->familyId)->count());
    }

    public function test_concurrent_decisions_consume_one_request_only_once(): void
    {
        $user = User::factory()->create();
        $client = McpOAuth::client();
        $pending = $this->pending($user, $client);
        DB::beginTransaction();
        McpAuthorizationRequest::whereKey($pending['request_id'])->lockForUpdate()->firstOrFail();
        $workers = $this->startWorkers(array_fill(0, 2, ['decide', $pending['decision_payload']]));
        $this->assertBlocked($workers);
        DB::commit();
        $results = $this->results($workers);
        $this->assertCount(1, array_filter($results, fn ($result) => isset($result['result'])));
        $this->assertSame(['consent_conflict'], array_values(array_column($results, 'error')));
        $this->assertSame(1, McpConnection::where('user_id', $user->id)->count());
    }

    public function test_concurrent_reconsents_cannot_overwrite_the_same_expected_version(): void
    {
        [$user, $client, $code] = $this->fixture();
        $requests = [
            $this->pending($user, $client, ['connection_id' => $code['connection_id'], 'consent_version' => 1]),
            $this->pending($user, $client, ['connection_id' => $code['connection_id'], 'consent_version' => 1]),
        ];
        DB::beginTransaction();
        $this->lockConnection($code['connection_id']);
        $workers = $this->startWorkers(array_map(fn ($pending) => ['decide', $pending['decision_payload']], $requests));
        $this->assertBlocked($workers);
        DB::commit();
        $results = $this->results($workers);
        $this->assertCount(1, array_filter($results, fn ($result) => isset($result['result'])));
        $this->assertSame(['consent_conflict'], array_values(array_column($results, 'error')));
        $this->assertSame(2, McpConnection::findOrFail($code['connection_id'])->consent_version);
        $this->assertSame(2, McpConsent::where('connection_id', $code['connection_id'])->count());
    }

    public function test_database_serialization_enforces_the_registration_quota_under_race(): void
    {
        $before = McpOAuthClient::where('registration_profile', 'synthetic-web')->count();
        config(['mcp.formy.oauth.registration_profiles.synthetic-web.max_clients' => $before + 1]);
        DB::beginTransaction();
        DB::table('mcp_oauth_limits')->where('id', 'clients')->lockForUpdate()->first();
        $workers = $this->startWorkers(array_fill(0, 2, ['register', []]));
        $this->assertBlocked($workers);
        DB::commit();
        $results = $this->results($workers);
        $this->assertCount(1, array_filter($results, fn ($result) => isset($result['result'])));
        $this->assertSame(['registration_limit_exceeded'], array_values(array_column($results, 'error')));
        $this->assertSame($before + 1, McpOAuthClient::where('registration_profile', 'synthetic-web')->count());
    }

    public function test_direct_effect_and_revocation_share_the_connection_lock(): void
    {
        [, $client, $code] = $this->fixture();
        $tokens = $this->exchange($this->codeBody($client, $code));
        $context = McpOAuth::context($tokens['access_token']);
        McpOAuth::policy('account.profile.read', fn () => new McpOperationAuthorization([McpAuthorizationTarget::account()]));
        $workers = [];
        $result = app(McpGrantAuthorizer::class)->executeDirect($context, 'account.profile.read', [], function () use ($code, &$workers) {
            $workers = $this->startWorkers([['revoke', ['connection_id' => $code['connection_id']]]]);
            $this->assertBlocked($workers);
            $this->assertNull(McpConnection::findOrFail($code['connection_id'])->revoked_at);

            return 'effect-before-revocation';
        });
        $this->assertSame('effect-before-revocation', $result);
        $this->results($workers);
        $this->assertNotNull(McpConnection::findOrFail($code['connection_id'])->revoked_at);
        $this->assertSame(0, McpAccessToken::where('client_id', $client['client_id'])->where('revoked', false)->count());
    }

    public function test_quiesce_fences_new_admission_before_waiting_for_an_existing_client_share(): void
    {
        [, $client, $code] = $this->fixture();
        $context = McpOAuth::context($this->exchange($this->codeBody($client, $code))['access_token']);
        $workers = [];
        app(McpCredentialValidator::class)->withLocked($context, function () use (&$workers): void {
            $workers = $this->startWorkers([['policy_quiesce', []]]);
            $this->assertBlocked($workers);
            $this->assertSame('quiescing', McpOAuthPolicyState::query()->firstOrFail()->phase);
            try {
                app(McpOAuthPolicy::class)->assertActive();
                $this->fail('A quiescing issuer must not admit new credentials.');
            } catch (McpOAuthException $exception) {
                $this->assertSame('temporarily_unavailable', $exception->error);
            }
        });
        $this->assertTrue($this->results($workers)[0]['result']);
        $this->assertSame('quiesced', McpOAuthPolicyState::query()->firstOrFail()->phase);
        app(McpOAuthPolicyLifecycle::class)->activate();
        $this->assertSame($context->tokenId, app(McpCredentialValidator::class)->revalidate($context)->tokenId);
    }

    public function test_a_refresh_that_passed_preflight_cannot_issue_after_quiesce_wins_its_user_lock(): void
    {
        [$user, $client, $code] = $this->fixture();
        $tokens = $this->exchange($this->codeBody($client, $code));
        DB::beginTransaction();
        app(UserAuthorizationLock::class)->acquire($user->id);
        $exchange = $this->startWorkers([['exchange', [
            'grant_type' => 'refresh_token', 'client_id' => $client['client_id'],
            'resource' => config('mcp.formy.resource_url'), 'refresh_token' => $tokens['refresh_token'],
        ]]]);
        $this->assertBlocked($exchange);
        $quiesce = $this->startWorkers([['policy_quiesce', []]]);
        $this->assertTrue($this->results($quiesce)[0]['result']);
        $this->assertSame('quiesced', McpOAuthPolicyState::query()->firstOrFail()->phase);
        DB::commit();
        $this->assertSame('temporarily_unavailable', $this->results($exchange)[0]['error']);
        $this->assertSame(1, McpAccessToken::query()->where('client_id', $client['client_id'])->count());
        app(McpOAuthPolicyLifecycle::class)->activate();
    }

    public function test_quiesce_does_not_invert_client_and_pending_consent_locks(): void
    {
        $user = User::factory()->create();
        $client = McpOAuth::client();
        $pending = $this->pending($user, $client);
        DB::beginTransaction();
        McpAuthorizationRequest::query()->whereKey($pending['request_id'])->lockForUpdate()->firstOrFail();
        $decision = $this->startWorkers([['decide', $pending['decision_payload']]]);
        $this->assertBlocked($decision);
        $quiesce = $this->startWorkers([['policy_quiesce', []]]);
        $this->assertBlocked($quiesce);
        DB::commit();
        $this->assertSame('temporarily_unavailable', $this->results($decision)[0]['error']);
        $result = $this->results($quiesce)[0];
        $this->assertArrayHasKey('result', $result);
        $this->assertTrue($result['result']);
        $this->assertNotNull(McpAuthorizationRequest::query()->findOrFail($pending['request_id'])->consumed_at);
        $this->assertSame(0, McpConnection::query()->where('user_id', $user->id)->count());
        app(McpOAuthPolicyLifecycle::class)->activate();
    }

    public function test_postgres_enforces_immutable_version_uniqueness_and_identity_foreign_keys(): void
    {
        [, $client, $code] = $this->fixture();
        $consent = McpConsent::where('connection_id', $code['connection_id'])->firstOrFail();
        $duplicate = [...$consent->getAttributes(), 'id' => (string) Str::uuid()];
        $this->assertSqlState('23505', fn () => DB::table('mcp_consents')->insert($duplicate));
        $this->assertSqlState('23503', fn () => DB::table('mcp_connections')->where('id', $code['connection_id'])
            ->update(['client_id' => (string) Str::uuid()]));
        $this->assertSqlState('23502', fn () => DB::table('mcp_oauth_clients')->where('id', $client['client_id'])
            ->update(['provider' => null]));
        $this->assertSame(1, McpConsent::where('connection_id', $code['connection_id'])->count());
    }

    public function test_live_authorization_allows_an_unrelated_user_foreign_key_insert(): void
    {
        [$user, $client, $code] = $this->fixture();
        $tokens = $this->exchange($this->codeBody($client, $code));
        $context = McpOAuth::context($tokens['access_token']);
        McpOAuth::policy('account.profile.read', fn () => new McpOperationAuthorization([McpAuthorizationTarget::account()]));

        app(McpGrantAuthorizer::class)->executeDirect($context, 'account.profile.read', [], function () use ($user, $client): void {
            $workers = $this->startWorkers([['reference_user', ['user_id' => $user->id, 'client_id' => $client['client_id']]]]);
            $results = $this->results($workers);
            $this->assertTrue(Str::isUuid($results[0]['result']));
            $this->assertSame($user->id, McpConnection::findOrFail($results[0]['result'])->user_id);
            $this->assertSame(1, DB::transactionLevel());
        });
    }

    public function test_live_authorization_serializes_actor_updates_and_rechecks_the_committed_change(): void
    {
        [$user, $client, $code] = $this->fixture();
        $context = McpOAuth::context($this->exchange($this->codeBody($client, $code))['access_token']);
        $workers = [];
        app(McpCredentialValidator::class)->withLocked($context, function () use ($user, &$workers): void {
            $workers = $this->startWorkers([['block_user', ['user_id' => $user->id]]]);
            $this->assertBlocked($workers);
            $this->assertNull(User::findOrFail($user->id)->blocked_at);
        });
        $this->assertSame(1, $this->results($workers)[0]['result']);
        $this->assertNotNull(User::findOrFail($user->id)->blocked_at);

        $this->expectException(McpOAuthException::class);
        $this->expectExceptionMessage('invalid_token');
        app(McpCredentialValidator::class)->revalidate($context);
    }

    public function test_a_client_deactivation_committed_after_the_first_validation_is_refused_under_the_locks(): void
    {
        [, $client, $code] = $this->fixture();
        $context = McpOAuth::context($this->exchange($this->codeBody($client, $code))['access_token']);
        $this->assertSame(1, $this->results($this->startWorkers([['deactivate_client', ['client_id' => $client['client_id']]]]))[0]['result']);
        $ran = false;
        try {
            app(McpCredentialValidator::class)->withLocked($context, function () use (&$ran): void {
                $ran = true;
            });
            $this->fail('A client deactivated after the first validation must not pass withLocked.');
        } catch (McpOAuthException $exception) {
            $this->assertSame(['invalid_token', 401], [$exception->error, $exception->status]);
        }
        $this->assertFalse($ran);
        $this->assertSame(0, DB::transactionLevel());
    }

    public function test_a_client_deactivation_waits_for_the_locked_revalidate_and_the_next_validation_refuses(): void
    {
        [, $client, $code] = $this->fixture();
        $context = McpOAuth::context($this->exchange($this->codeBody($client, $code))['access_token']);
        $workers = [];
        $validator = app(McpCredentialValidator::class);
        $validator->withLocked($context, function ($current) use ($client, $validator, &$workers): void {
            $workers = $this->startWorkers([['deactivate_client', ['client_id' => $client['client_id']]]]);
            $this->assertBlocked($workers);
            $this->assertFalse(McpOAuthClient::query()->findOrFail($client['client_id'])->revoked);
            $this->assertSame($current->tokenId, $validator->revalidate($current)->tokenId);
        });
        $this->assertSame(1, $this->results($workers)[0]['result']);
        try {
            $validator->revalidate($context);
            $this->fail('The committed deactivation must refuse the next validation.');
        } catch (McpOAuthException $exception) {
            $this->assertSame(['invalid_token', 401], [$exception->error, $exception->status]);
        }
    }

    public function test_a_kill_switch_or_deactivation_committed_by_another_connection_refuses_the_next_validation(): void
    {
        $validator = app(McpCredentialValidator::class);
        [, $client, $code] = $this->fixture();
        $context = McpOAuth::context($this->exchange($this->codeBody($client, $code))['access_token']);
        try {
            $this->assertTrue($this->results($this->startWorkers([['policy_quiesce', []]]))[0]['result']);
            $this->assertSame(['temporarily_unavailable', 503], $this->refusal(fn () => $validator->revalidate($context)));
        } finally {
            app(McpOAuthPolicyLifecycle::class)->activate();
        }
        $this->assertSame($context->tokenId, $validator->revalidate($context)->tokenId);

        $this->assertSame(1, $this->results($this->startWorkers([['deactivate_client', ['client_id' => $client['client_id']]]]))[0]['result']);
        $this->assertSame(['invalid_token', 401], $this->refusal(fn () => $validator->revalidate($context)));
    }

    public function test_a_metadata_rotation_committed_by_another_connection_refuses_the_next_validation(): void
    {
        app()->instance(McpClientProfiles::class, new McpClientProfiles([
            new McpClientProfile('pg-read-once', 'web', ['https://client.example.com/callback'], dynamic: true),
        ]));
        McpOAuth::publishProfiles();
        $identity = null;
        try {
            $user = User::factory()->create();
            $profile = app(McpClientProfiles::class)->get('pg-read-once');
            $client = app(McpProfileClientRegistration::class)->register((object) [
                'client_name' => 'Synthetic managed client', 'redirect_uris' => $profile->redirectUris,
                'token_endpoint_auth_method' => $profile->tokenEndpointAuthMethod,
                'grant_types' => ['authorization_code', 'refresh_token'], 'response_types' => ['code'],
            ], McpClientRegistrationMode::PreRegistered, 'pg-read-once');
            $pending = $this->pending($user, $client);
            $payload = $pending['decision_payload'];
            $decision = app(McpAuthorizationService::class)->decide($user, $pending['request_id'], $payload['browser_hash'], $payload['decision']);
            parse_str(parse_url($decision['redirect_url'], PHP_URL_QUERY), $query);
            $context = McpOAuth::context($this->exchange($this->codeBody($client, [
                'code' => $query['code'], 'verifier' => $pending['verifier'], 'redirect_uri' => $client['redirect_uris'][0],
            ]))['access_token']);
            $validator = app(McpCredentialValidator::class);
            $identity = McpClientIdentity::query()->where('current_client_id', $client['client_id'])->firstOrFail();
            $this->assertSame($context->tokenId, $validator->revalidate($context)->tokenId);

            $this->assertSame(1, $this->results($this->startWorkers([['rotate_identity', ['client_id' => $client['client_id']]]]))[0]['result']);
            $this->assertSame(['invalid_token', 401], $this->refusal(fn () => $validator->revalidate($context)));
        } finally {
            // Later tests in this database run with the default profiles, and
            // publication needs every managed identity consistent again.
            if ($identity !== null) {
                McpClientIdentity::query()->whereKey($identity->id)->update(['version' => $identity->version]);
            }
            app()->forgetInstance(McpClientProfiles::class);
            McpOAuth::publishProfiles();
        }
    }

    public function test_actor_authorization_mutexes_exclude_each_other(): void
    {
        [$user] = $this->fixture();
        DB::beginTransaction();
        app(UserAuthorizationLock::class)->acquire($user->id);
        $workers = $this->startWorkers([['lock_user', ['user_id' => $user->id]]]);
        $this->assertBlocked($workers);
        DB::commit();
        $this->assertSame($user->id, $this->results($workers)[0]['result']);
    }

    private function refusal(\Closure $validate): array
    {
        try {
            $validate();
        } catch (McpOAuthException $exception) {
            return [$exception->error, $exception->status];
        }

        return ['accepted', 0];
    }

    private function assertSqlState(string $state, \Closure $write): void
    {
        try {
            DB::transaction($write);
            $this->fail('Expected the PostgreSQL constraint to reject this write.');
        } catch (QueryException $exception) {
            $this->assertSame($state, $exception->errorInfo[0]);
        }
        $this->assertSame(0, DB::transactionLevel());
    }

    private function fixture(): array
    {
        $user = User::factory()->create();
        $client = McpOAuth::client();
        $pending = $this->pending($user, $client);
        $payload = $pending['decision_payload'];
        $decision = app(McpAuthorizationService::class)->decide($user, $pending['request_id'], $payload['browser_hash'], $payload['decision']);
        parse_str(parse_url($decision['redirect_url'], PHP_URL_QUERY), $query);

        return [$user, $client, [
            'code' => $query['code'], 'verifier' => $pending['verifier'],
            'connection_id' => $decision['connection_id'], 'redirect_uri' => $client['redirect_uris'][0],
        ]];
    }

    private function pending(User $user, array $client, array $replacement = []): array
    {
        $verifier = Str::random(64);
        $params = [
            'client_id' => $client['client_id'], 'redirect_uri' => $client['redirect_uris'][0],
            'response_type' => 'code', 'scope' => 'mcp:use account.read', 'state' => Str::random(40),
            'resource' => config('mcp.formy.resource_url'), 'code_challenge_method' => 'S256',
            'code_challenge' => rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '='),
        ];
        $service = app(McpAuthorizationService::class);
        $redirect = $service->begin((new ServerRequest('GET', '/mcp/oauth/authorize'))->withQueryParams($params));
        parse_str(parse_url($redirect, PHP_URL_QUERY), $query);
        parse_str(parse_url($redirect, PHP_URL_FRAGMENT), $fragment);
        $browserHash = hash('sha256', Str::random(64));
        $bound = $service->bind($user, $query['request_id'], $fragment['handoff'], $browserHash);

        return [
            'request_id' => $query['request_id'], 'verifier' => $verifier,
            'decision_payload' => [
                'user_id' => $user->id, 'request_id' => $query['request_id'], 'browser_hash' => $browserHash,
                'decision' => [
                    'decision' => 'approve', 'decision_token' => $bound['decision_token'],
                    'authority' => ['account_grants' => ['account.read'], 'workspaces' => []], ...$replacement,
                ],
            ],
        ];
    }

    private function codeBody(array $client, array $code): array
    {
        return [
            'client_id' => $client['client_id'], 'grant_type' => 'authorization_code',
            'resource' => config('mcp.formy.resource_url'), 'code' => $code['code'],
            'code_verifier' => $code['verifier'], 'redirect_uri' => $code['redirect_uri'],
        ];
    }

    private function exchange(array $body): array
    {
        return json_decode((string) app(McpTokenService::class)->exchange(
            (new ServerRequest('POST', '/mcp/oauth/token'))->withParsedBody($body)
        )->getBody(), true, 32, JSON_THROW_ON_ERROR);
    }

    private function lockConnection(string $id): void
    {
        $connection = McpConnection::findOrFail($id);
        app(UserAuthorizationLock::class)->acquire($connection->user_id);
        McpConnection::whereKey($id)->lockForUpdate()->firstOrFail();
    }

    private function startWorkers(array $actions): array
    {
        $workers = [];
        foreach ($actions as [$action, $payload]) {
            $input = new InputStream();
            $process = new Process([PHP_BINARY, '-d', 'memory_limit=-1', 'tests/Postgres/mcp-oauth-worker.php'], base_path(), timeout: 25);
            $process->setInput($input);
            $input->write(json_encode([
                'action' => $action, 'payload' => $payload, 'config' => ['mcp' => config('mcp')],
            ], JSON_THROW_ON_ERROR)."\n");
            $process->start();
            $index = count($this->workers);
            $this->workers[$index] = ['process' => $process, 'input' => $input];
            $this->assertTrue(McpWorkerOutput::waitFor($process, McpWorkerOutput::READY), 'Worker did not reach its DB barrier: '.$process->getErrorOutput());
            preg_match(McpWorkerOutput::READY, $process->getOutput(), $matches);
            $this->workers[$index]['pid'] = (int) $matches[1];
            $workers[] = $index;
        }
        foreach ($workers as $index) {
            $this->workers[$index]['input']->write("GO\n");
            $this->workers[$index]['input']->close();
            $this->workers[$index]['process']->isRunning();
        }

        return $workers;
    }

    private function assertBlocked(array $workers): void
    {
        $pids = array_map(fn ($index) => $this->workers[$index]['pid'], $workers);
        $deadline = microtime(true) + 5;
        do {
            foreach ($workers as $index) {
                $this->workers[$index]['process']->isRunning();
            }
            DB::select('SELECT pg_stat_clear_snapshot()');
            $count = DB::table('pg_stat_activity')->where('datname', getenv('MCP_TEST_PG_DATABASE'))
                ->whereIn('pid', $pids)->where('wait_event_type', 'Lock')
                ->whereRaw('cardinality(pg_blocking_pids(pid)) > 0')->count();
            if ($count === count($workers)) {
                break;
            }
            usleep(20000);
        } while (microtime(true) < $deadline);
        $this->assertSame(count($workers), $count, 'All separate PostgreSQL workers must demonstrably wait on database locks.');
    }

    private function results(array $workers): array
    {
        return array_map(function ($index) {
            $process = $this->workers[$index]['process'];
            $process->wait();
            $this->assertSame(0, $process->getExitCode(), $process->getErrorOutput());
            $lines = explode("\n", trim($process->getOutput()));

            return json_decode($lines[array_key_last($lines)], true, 32, JSON_THROW_ON_ERROR);
        }, $workers);
    }
}
