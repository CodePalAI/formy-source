<?php

use App\Models\Mcp\McpOAuthClient;
use App\Models\Mcp\McpOAuthPrincipal;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Auth\McpRevocationService;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Runtime\McpReadRegistry;
use App\Service\Mcp\Runtime\McpRuntimeLimits;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Plans\NativeEntitlementRoots;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Tests\Helpers\McpAccountReadFixtures as Account;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\McpReadRuntime;
use Tests\Mcp\Fixtures\ReadAdapterProbe;
use Tests\TestHelpers\McpCommittedDatabase;

uses(McpCommittedDatabase::class);

beforeEach(fn () => McpReadRuntime::configure());

it('lists and calls only the explicit current account read through the real OAuth and SDK stack', function (string $version) {
    $user = $this->createUser();
    $token = McpReadRuntime::token($user, ['account_grants' => ['account.read'], 'workspaces' => []]);
    $catalog = McpReadRuntime::request($token['access_token'], version: $version)->assertOk();
    expect(array_column($catalog->json('result.tools'), 'name'))->toBe(['formy_get_account']);
    $binding = app(McpReadRegistry::class)->all()['account.profile.read'];
    expect(app(McpOperationPolicies::class)->forOperation('account.profile.read'))->toBe($binding->policy);

    $response = McpReadRuntime::call($token['access_token'], 'account.profile.read', version: $version)
        ->assertOk()->assertJsonPath('result.isError', false)
        ->assertJsonPath('result.structuredContent.operation', 'account.profile.read')
        ->assertJsonPath('result.structuredContent.version', 1)
        ->assertJsonPath('result.structuredContent.state', 'read');
    expect($response->json('result.structuredContent.data'))->toBe([
        'user_id' => $user->id, 'name' => $user->name, 'email' => $user->email,
        'email_verified' => $user->hasVerifiedEmail(),
        'two_factor_enabled' => $user->hasTwoFactorEnabled(), 'can_change_email' => $user->canChangeEmail(),
    ])->and(strlen($response->getContent()))->toBeLessThanOrEqual(65536);
    expect($response->getContent())->not->toContain($token['access_token'], $token['refresh_token'], $user->password);
})->with(['2026-07-28', '2025-11-25', '2025-06-18']);

it('rejects unknown and foreign account selectors without returning their values', function () {
    $user = $this->createUser();
    $other = $this->createUser();
    $token = McpReadRuntime::token($user, ['account_grants' => ['account.read'], 'workspaces' => []]);
    foreach ([
        'user_id' => $other->id, 'workspace_id' => $other->id, 'role' => 'admin',
        'filter' => 'ACCOUNT_ARGUMENT_CANARY', 'fields' => ['password'], 'variant' => 'profile',
        'approved' => true, 'locale' => 'ACCOUNT_ARGUMENT_CANARY',
    ] as $key => $value) {
        McpReadRuntime::call($token['access_token'], 'account.profile.read', (object) [$key => $value])
            ->assertOk()->assertJsonPath('result.isError', true)
            ->assertJsonPath('result.structuredContent.code', 'invalid_input')
            ->assertJsonMissingPath('result.structuredContent.data')
            ->assertDontSee('ACCOUNT_ARGUMENT_CANARY', false)
            ->assertDontSee($other->email, false);
    }
    McpReadRuntime::request($token['access_token'], 'tools/call', ['name' => 'formy_get_account', 'arguments' => []])
        ->assertBadRequest()->assertJsonPath('error.code', -32602);
});

it('requires account grants rather than context workspace form or scope-only substitutes', function (array $account, array $workspace) {
    $user = $this->createUser();
    $selection = ['account_grants' => $account, 'workspaces' => []];
    if ($workspace !== []) {
        $selection['workspaces'][] = [
            'workspace_id' => $this->createUserWorkspace($user)->id, 'grants' => $workspace, 'forms' => null,
        ];
    }
    $token = McpReadRuntime::token($user, $selection);
    expect(array_column(McpReadRuntime::request($token['access_token'])->assertOk()->json('result.tools'), 'name'))
        ->not->toContain('formy_get_account');
    McpReadRuntime::call($token['access_token'], 'account.profile.read')
        ->assertForbidden()->assertJsonPath('error', 'insufficient_scope')
        ->assertJsonMissingPath('result');
})->with([
    'context only' => [['context.read'], []],
    'navigation only' => [[], ['workspaces.read']],
    'form metadata only' => [[], ['forms.metadata.read']],
    'account scope in a workspace is not an account grant' => [[], ['account.read']],
]);

it('intersects the retained consent with the current scope ceiling and retires the old access token', function () {
    $token = McpReadRuntime::token($this->createUser(), [
        'account_grants' => ['account.read', 'context.read'], 'workspaces' => [],
    ]);
    McpReadRuntime::call($token['access_token'], 'account.profile.read')->assertOk()->assertJsonPath('result.isError', false);
    $attenuated = McpOAuth::refresh($token['client'], $token['refresh_token'], ['scope' => 'mcp:use context.read'])
        ->assertOk()->json();
    McpReadRuntime::call($token['access_token'], 'account.profile.read')->assertUnauthorized();
    $current = McpOAuth::context($attenuated['access_token']);
    expect($current->grants()->selection()['account_grants'])->toContain('account.read')
        ->and($current->scopeCeiling())->not->toContain('account.read');
    expect(array_column(McpReadRuntime::request($attenuated['access_token'])->assertOk()->json('result.tools'), 'name'))
        ->toBe(['formy_get_context']);
    McpReadRuntime::call($attenuated['access_token'], 'account.profile.read')
        ->assertForbidden()->assertJsonPath('error', 'insufficient_scope');
    McpReadRuntime::call($attenuated['access_token'], 'context.current')->assertOk()->assertJsonPath('result.isError', false);
});

it('does not reuse a consent after a real browser-authorized grant reduction', function () {
    $token = McpReadRuntime::token($this->createUser(), [
        'account_grants' => ['account.read', 'context.read'], 'workspaces' => [],
    ]);
    McpOAuth::browser($token['browser'], 'PUT', '/mcp/connections/'.$token['connection_id'].'/grants', [
        'consent_version' => 1, 'authority' => ['account_grants' => ['context.read'], 'workspaces' => []],
    ])->assertOk()->assertJsonPath('reauthorization_required', true);
    McpReadRuntime::call($token['access_token'], 'account.profile.read')->assertUnauthorized()->assertJsonMissingPath('result');
    McpReadRuntime::request($token['access_token'])->assertUnauthorized();
});

it('keeps every current identity and credential lifecycle fence authoritative before account disclosure', function (string $change) {
    $user = $this->createUser();
    $token = McpReadRuntime::token($user, ['account_grants' => ['account.read'], 'workspaces' => []]);
    $context = McpOAuth::context($token['access_token']);
    match ($change) {
        'connection' => app(McpRevocationService::class)->connection($token['connection_id']),
        'access' => app(McpRevocationService::class)->accessToken($context->tokenId),
        'family' => app(McpRevocationService::class)->family($context->familyId, 'account-test'),
        'client' => McpOAuthClient::whereKey($context->identifiers()['client_id'])->update(['revoked' => true]),
        'principal' => McpOAuthPrincipal::whereKey($context->identifiers()['principal_id'])->update(['revoked_at' => now()]),
        'blocked' => $user->forceFill(['blocked_at' => now()])->save(),
        'password' => $user->forceFill(['password' => Hash::make('Changed-account-fixture')])->save(),
        'email' => $user->forceFill(['email' => 'changed-account@example.test'])->save(),
        'verification' => $user->forceFill(['email_verified_at' => null])->save(),
        'MFA enrollment' => $user->createTwoFactorAuth(),
    };
    $sourceReads = 0;
    DB::listen(function (QueryExecuted $query) use (&$sourceReads): void {
        $sourceReads += str_contains($query->sql, 'AS can_change_email') ? 1 : 0;
    });
    McpReadRuntime::call($token['access_token'], 'account.profile.read')
        ->assertUnauthorized()->assertJsonMissingPath('result')->assertDontSee($user->email, false);
    McpReadRuntime::request($token['access_token'])->assertUnauthorized();
    expect($sourceReads)->toBe(0)->and(DB::transactionLevel())->toBe(0);
})->with(['connection', 'access', 'family', 'client', 'principal', 'blocked', 'password', 'email', 'verification', 'MFA enrollment']);

it('reads only the canonical current account and never borrows the native browser or local actor', function () {
    $user = $this->createUser(['name' => 'First account']);
    $other = $this->createUser(['name' => 'Second account']);
    $selection = ['account_grants' => ['account.read'], 'workspaces' => []];
    $first = McpReadRuntime::token($user, $selection);
    $second = McpReadRuntime::token($other, $selection);
    $user->forceFill(['name' => 'Current canonical name'])->save();
    config(['formy.actor_provider' => 'local']);
    foreach ([[$first, $user, $other], [$second, $other, $user]] as [$token, $owner, $foreign]) {
        McpReadRuntime::request($token['access_token'], 'tools/call', [
            'name' => 'formy_get_account', 'arguments' => new stdClass(),
        ], headers: ['HTTP_X_USER_ID' => (string) $foreign->id])
            ->assertOk()->assertJsonPath('result.isError', false)
            ->assertJsonPath('result.structuredContent.data.user_id', $owner->id)
            ->assertJsonPath('result.structuredContent.data.name', $owner->name)
            ->assertDontSee($foreign->email, false);
    }
    foreach (['', $second['browser'], $other->createToken('account-negative', ['*'])->plainTextToken] as $credential) {
        McpReadRuntime::call($credential, 'account.profile.read')->assertUnauthorized()->assertJsonMissingPath('result');
    }
});

it('does not admit policy-only or worker authority into the live account policy', function () {
    $policyOnly = Mockery::mock(McpPolicyContext::class);
    foreach (['actor', 'identifiers', 'grants', 'scopeCeiling', 'authorityFingerprint'] as $method) {
        $policyOnly->shouldNotReceive($method);
    }
    $binding = app(McpReadRegistry::class)->all()['account.profile.read'];
    try {
        $binding->policy->authorize($policyOnly, $binding->operation, []);
        $this->fail('Account policy accepted a non-credential context.');
    } catch (McpOAuthException $exception) {
        expect($exception->error)->toBe('access_denied')->and($exception->status)->toBe(403);
    }
});

it('adds no projection secret selection plan or workspace reads writes callbacks or external effects', function () {
    $user = Account::user(mfa: 'pending');
    $user->forceFill([
        'remember_token' => 'ACCOUNT_REMEMBER_CANARY',
        'hear_about_us' => 'ACCOUNT_ATTRIBUTION_CANARY',
        'meta' => ['secret' => 'ACCOUNT_META_CANARY'],
        'utm_data' => ['secret' => 'ACCOUNT_UTM_CANARY'],
        'first_utm_source' => 'ACCOUNT_UTM_SOURCE_CANARY',
        'first_utm_medium' => 'ACCOUNT_UTM_MEDIUM_CANARY',
        'first_utm_campaign' => 'ACCOUNT_UTM_CAMPAIGN_CANARY',
        'first_landing_page' => 'https://private.example.test/ACCOUNT_URL_CANARY',
        'first_referrer' => 'ACCOUNT_REFERRER_CANARY',
        'first_referrer_domain' => 'ACCOUNT_REFERRER_DOMAIN_CANARY',
        'acquisition_channel' => 'ACCOUNT_ACQUISITION_CHANNEL_CANARY',
        'acquisition_data' => ['secret' => 'ACCOUNT_ACQUISITION_CANARY'],
        'email_recovery_paused_reason' => 'ACCOUNT_RECOVERY_REASON_CANARY',
    ])->save();
    DB::table('oauth_providers')->insert([
        'user_id' => $user->id, 'provider' => 'google', 'provider_user_id' => 'ACCOUNT_PROVIDER_ID_CANARY',
        'access_token' => 'ACCOUNT_PROVIDER_ACCESS_CANARY', 'refresh_token' => 'ACCOUNT_PROVIDER_REFRESH_CANARY',
        'email' => 'ACCOUNT_PROVIDER_EMAIL_CANARY', 'name' => 'ACCOUNT_PROVIDER_NAME_CANARY',
        'scopes' => json_encode(['ACCOUNT_PROVIDER_SCOPE_CANARY'], JSON_THROW_ON_ERROR),
        'created_at' => now(), 'updated_at' => now(),
    ]);
    config(['formy.pricing_enabled' => true, 'opnform.extra_pro_users_emails' => []]);
    $token = McpReadRuntime::token($user, ['account_grants' => ['account.read'], 'workspaces' => []]);
    $fingerprint = static function (): string {
        $rows = [];
        foreach (['users', 'two_factor_authentications', 'oauth_providers', 'workspaces', 'forms', 'mcp_operations', 'jobs'] as $table) {
            $rows[$table] = DB::table($table)->orderBy('id')->get()->all();
        }

        return hash('sha256', json_encode($rows, JSON_THROW_ON_ERROR));
    };
    $before = $fingerprint();
    $queries = $mutations = [];
    DB::listen(function (QueryExecuted $query) use (&$queries): void {
        $queries[] = ['sql' => $query->sql, 'transaction' => DB::transactionLevel()];
    });
    Event::listen('eloquent.saving: *', function (string $event) use (&$mutations): void {
        $mutations[] = $event;
    });
    Bus::fake();
    Queue::fake();
    Mail::fake();
    Notification::fake();
    Log::spy();
    Storage::shouldReceive('disk')->never();
    $response = McpReadRuntime::call($token['access_token'], 'account.profile.read')
        ->assertOk()->assertJsonPath('result.isError', false);
    $readQueries = $queries;
    $encoded = $response->getContent();
    foreach (['REMEMBER', 'ATTRIBUTION', 'META', 'UTM', 'UTM_SOURCE', 'UTM_MEDIUM', 'UTM_CAMPAIGN', 'URL', 'REFERRER', 'REFERRER_DOMAIN', 'ACQUISITION', 'ACQUISITION_CHANNEL', 'RECOVERY_REASON', 'MFA_SECRET', 'RECOVERY', 'DEVICE', 'PROVIDER_ID', 'PROVIDER_ACCESS', 'PROVIDER_REFRESH', 'PROVIDER_EMAIL', 'PROVIDER_NAME', 'PROVIDER_SCOPE'] as $canary) {
        expect($encoded)->not->toContain('ACCOUNT_'.$canary.'_CANARY');
    }
    expect($encoded)->not->toContain($user->password, $token['access_token'], $token['refresh_token'])
        ->and($fingerprint())->toBe($before)->and($mutations)->toBe([])
        ->and(DB::transactionLevel())->toBe(0)
        ->and(app(NativeEntitlementRoots::class)->current())->toBeNull();
    $projectionQueries = array_values(array_filter($readQueries, static fn (array $query): bool => str_contains($query['sql'], 'AS can_change_email')));
    expect($projectionQueries)->toHaveCount(2);
    foreach ($projectionQueries as $query) {
        expect($query['transaction'])->toBeGreaterThanOrEqual(1)
            ->and($query['sql'])->not->toContain('shared_secret', 'recovery_codes', 'remember_token', 'oauth_providers', 'select *');
    }
    $activityWrites = [];
    foreach ($readQueries as $query) {
        if (str_starts_with($query['sql'], 'update "mcp_connections" set "last_used_at"')) {
            $activityWrites[] = $query;
            expect($query['transaction'])->toBe(0)
                ->and($query['sql'])->toMatch('/^update "mcp_connections" set "last_used_at" = \?, (?:"mcp_connections"\.)?"updated_at" = \? where /');

            continue;
        }
        expect($query['sql'])->not->toMatch('/\b(?:insert|update|delete)\b/i')
            ->and($query['sql'])->not->toMatch('/(?:from|join) ["`]*(?:workspaces|forms|user_workspace|licenses|subscriptions|plan_grants|oauth_providers)\b/i');
    }
    expect($activityWrites)->toHaveCount(1);
    Bus::assertNothingDispatched();
    Queue::assertNothingPushed();
    Mail::assertNothingOutgoing();
    Notification::assertNothingSent();
    Http::assertNothingSent();
    foreach (['debug', 'info', 'warning', 'error', 'log'] as $method) {
        Log::shouldNotHaveReceived($method);
    }
});

it('revalidates the account credential after a negative post-projection fault injection', function (string $change) {
    $user = $this->createUser(['name' => 'ACCOUNT_DISCLOSURE_CANARY']);
    $other = $this->createUser();
    $token = McpReadRuntime::token($user, ['account_grants' => ['account.read'], 'workspaces' => []]);
    $ids = McpOAuth::context($token['access_token'])->identifiers();
    $binding = app(McpReadRegistry::class)->all()['account.profile.read'];
    $probe = new ReadAdapterProbe($binding->adapter, function ($read) use ($change, $user, $other, $ids) {
        match ($change) {
            'connection' => app(McpRevocationService::class)->connection($ids['connection_id']),
            'blocked' => $user->forceFill(['blocked_at' => now()])->save(),
            'foreign actor' => McpOAuthPrincipal::whereKey($ids['principal_id'])->update(['user_id' => $other->id]),
        };

        return $read;
    });
    $registry = new McpReadRegistry(app(OperationRegistry::class), app(OperationSchemaRegistry::class), app(SafeContractValidator::class), [$probe]);
    $policies = new McpOperationPolicies();
    $policies->register('account.profile.read', $registry->all()['account.profile.read']->policy);
    app()->instance(McpReadRegistry::class, $registry);
    app()->instance(McpOperationPolicies::class, $policies);
    McpReadRuntime::call($token['access_token'], 'account.profile.read')
        ->assertUnauthorized()->assertJsonMissingPath('result')->assertDontSee('ACCOUNT_DISCLOSURE_CANARY', false);
    expect(DB::transactionLevel())->toBe(0);
})->with(['connection', 'blocked', 'foreign actor']);

it('fails closed when native persisted account metadata cannot fit the approved output', function () {
    $user = $this->createUser();
    $token = McpReadRuntime::token($user, ['account_grants' => ['account.read'], 'workspaces' => []]);
    DB::table('users')->where('id', $user->id)->update(['name' => str_repeat('PRIVATE_OVERSIZED_NAME', 20)]);
    McpReadRuntime::call($token['access_token'], 'account.profile.read')
        ->assertStatus(500)->assertJsonPath('error.code', -32603)
        ->assertJsonMissingPath('result')->assertDontSee('PRIVATE_OVERSIZED_NAME', false);
    expect(app(McpRuntimeLimits::class)->maxResponseBytes)->toBe(262144);
});

it('does not disclose an inferred account security flag for ambiguous native MFA rows', function () {
    $user = Account::user(mfa: 'pending');
    $token = McpReadRuntime::token($user, ['account_grants' => ['account.read'], 'workspaces' => []]);
    Account::duplicateMfa($user);
    McpReadRuntime::call($token['access_token'], 'account.profile.read')
        ->assertStatus(500)->assertJsonPath('error.code', -32603)
        ->assertJsonMissingPath('result')->assertDontSee('ACCOUNT_MFA_SECRET_CANARY', false)
        ->assertDontSee($user->email, false);
    expect($user->twoFactorAuth()->count())->toBe(2)
        ->and(DB::transactionLevel())->toBe(0);
});
