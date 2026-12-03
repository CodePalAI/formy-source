<?php

use App\Integrations\OAuth\OAuthProviderService as Method;
use App\Models\Auth\OAuthAuthenticationNamespace;
use App\Models\Auth\OAuthLoginProvenanceAttempt;
use App\Models\Mcp\McpConsent;
use App\Models\OAuthProvider;
use App\Models\User;
use App\Service\Auth\AuthorizationRevision;
use App\Service\Auth\NativeOAuthLoginAttempt;
use App\Service\Auth\NativeOAuthLoginException;
use App\Service\Auth\NativeOAuthNamespace;
use App\Service\Auth\OAuthAuthenticationProvenance;
use App\Service\Auth\OAuthIdentityMutex;
use App\Service\Auth\TwoFactorAuthService;
use App\Service\Mcp\Auth\McpConsentService;
use App\Service\Mcp\Auth\McpGrantSet;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpPrincipalValidator;
use App\Service\OAuth\OAuthProviderService;
use Illuminate\Auth\Events\Login;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Schema;
use Illuminate\Console\Scheduling\Schedule;
use Tests\Helpers\McpOAuth;
use Tests\Helpers\NativeOAuthProvenance as Native;
use Tests\TestHelpers\McpCommittedDatabase;
use Tests\Helpers\OAuthBrowser;

uses(McpCommittedDatabase::class)->group('oauth', 'native-oauth-provenance');

beforeEach(function () {
    config(Native::configuration());
    Schema::enableForeignKeyConstraints();
    Http::preventStrayRequests();
    Mail::fake();
    Queue::fake();
    Notification::fake();
    McpOAuth::resetAuth();
});

function nativeProvenanceLogin(User $user, bool $legacy = false, ?string $subject = null)
{
    Native::mockGoogle($user, $subject);
    McpOAuth::resetAuth();
    test()->withHeader('Authorization', '');
    $state = OAuthBrowser::keep(test()->postJson('/oauth/connect/google', ['intent' => 'auth'])->assertOk())->json('state');
    if ($legacy) {
        $context = Cache::get('oauth-context:state:'.$state);
        unset($context[NativeOAuthNamespace::CONTEXT_KEY]);
        Cache::put('oauth-context:state:'.$state, $context, now()->addMinutes(5));
    }

    return test()->postJson('/oauth/google/callback', ['state' => $state, 'code' => 'synthetic-native-code']);
}

function nativeProvenanceMfa(User $user): string
{
    $user->createTwoFactorAuth();
    expect($user->confirmTwoFactorAuth($user->makeTwoFactorCode()))->toBeTrue();

    return $user->getRecoveryCodes()->first()['code'];
}

function nativeProvenanceVerify(string $pending, string $code)
{
    McpOAuth::resetAuth();
    test()->withHeader('Authorization', '');

    return test()->postJson(route('two-factor.verify'), ['pending_auth_token' => $pending, 'code' => $code]);
}

it('keeps missing and legacy namespaces on normal login without enrolling', function () {
    $user = User::factory()->create();
    $before = $user->fresh()->security_revision;
    nativeProvenanceLogin($user)->assertOk()->assertJsonStructure(['token']);
    expect(OAuthProvider::where('user_id', $user->id)->sole()->authentication_binding_id)->toBeNull()
        ->and(OAuthLoginProvenanceAttempt::count())->toBe(0)
        ->and($user->fresh()->security_revision)->toBe($before)
        ->and(OAuthAuthenticationNamespace::count())->toBe(0);

    Native::enable();
    nativeProvenanceLogin($user, legacy: true)->assertOk();
    expect(OAuthProvider::where('user_id', $user->id)->sole()->authentication_binding_id)->toBeNull()
        ->and(OAuthLoginProvenanceAttempt::count())->toBe(0);
    $code = nativeProvenanceMfa($user);
    $pending = nativeProvenanceLogin($user, legacy: true)->assertStatus(422)->json('pending_auth_token');
    nativeProvenanceVerify($pending, $code)->assertOk();
    expect(OAuthLoginProvenanceAttempt::count())->toBe(0);
});

it('binds native callback method before extraction and never trusts caller-posted provenance', function () {
    Native::enable();
    $user = User::factory()->create();
    Native::mockGoogle($user);
    $state = OAuthBrowser::keep($this->postJson('/oauth/connect/google', ['intent' => 'auth'])->assertOk())->json('state');
    $this->postJson('/oauth/facebook/callback', ['state' => $state, 'code' => 'synthetic-native-code'])
        ->assertStatus(409)->assertJsonPath('error', 'oauth_login_changed');
    expect(OAuthLoginProvenanceAttempt::count())->toBe(0)->and(OAuthProvider::count())->toBe(0);
    $legacy = $this->createOAuthContext();
    $this->postJson('/oauth/google/callback', [
        'state' => $legacy, 'code' => 'synthetic-native-code',
        NativeOAuthNamespace::CONTEXT_KEY => app(NativeOAuthNamespace::class)->capture(Method::Google)->context(),
        NativeOAuthLoginAttempt::CACHE_KEY => ['id' => (string) \Illuminate\Support\Str::uuid(), 'user_id' => $user->id, 'method' => 'google'],
    ])->assertOk();
    expect(OAuthProvider::where('user_id', $user->id)->sole()->authentication_binding_id)->toBeNull()
        ->and(OAuthLoginProvenanceAttempt::count())->toBe(0);
});

it('keeps actual browser-authenticated integration and forms-import callbacks out of native authentication enrollment', function () {
    Native::enable();
    [$user, $browser] = McpOAuth::login();
    $revision = $user->fresh()->security_revision;
    Native::mockGoogle($user);
    foreach (['integration', 'forms_import'] as $intent) {
        McpOAuth::resetAuth();
        $state = OAuthBrowser::keep($this->withToken($browser)->postJson('/oauth/connect/google', ['intent' => $intent])
            ->assertOk())->json('state');
        McpOAuth::resetAuth();
        $this->withToken($browser)->postJson('/oauth/google/callback', ['state' => $state, 'code' => 'synthetic-native-code'])
            ->assertOk()->assertJsonMissingPath('token');
    }
    expect(OAuthProvider::where('user_id', $user->id)->sole()->authentication_binding_id)->toBeNull()
        ->and(OAuthLoginProvenanceAttempt::count())->toBe(0)
        ->and($user->fresh()->security_revision)->toBe($revision);
});

it('enrolls only after completed native login and keeps repeat login and integration maintenance idempotent', function () {
    Native::enable();
    $user = User::factory()->create();
    $before = $user->fresh()->security_revision;
    $integration = app(OAuthProviderService::class)->createOrUpdateProvider($user, Method::Google, Native::data($user));
    expect($integration->authentication_binding_id)->toBeNull()
        ->and($user->fresh()->security_revision)->toBe($before);
    $levels = [];
    Event::listen(Login::class, function (Login $event) use ($user, &$levels): void {
        if ($event->user->id === $user->id) {
            $levels[] = DB::transactionLevel();
            expect(OAuthProvider::where('user_id', $user->id)->sole()->authentication_binding_id)->not->toBeNull();
        }
    });
    $response = nativeProvenanceLogin($user)->assertOk();
    $provider = $integration->fresh();
    $binding = $provider->authentication_binding_id;
    $enrolledAt = $provider->getRawOriginal('authentication_enrolled_at');
    expect($binding)->toBeString()
        ->and($user->fresh()->security_revision)->toBe($before + 1)
        ->and(OAuthLoginProvenanceAttempt::sole()->consumed_at)->not->toBeNull()
        ->and($levels)->toBe([0]);
    foreach (['synthetic-native-access-canary', 'synthetic-native-refresh-canary', $binding] as $private) {
        expect($response->getContent())->not->toContain($private);
    }
    nativeProvenanceLogin($user)->assertOk();
    app(OAuthProviderService::class)->createOrUpdateProvider($user, Method::Google, [
        ...Native::data($user), 'access_token' => 'synthetic-updated-access-canary', 'scopes' => ['openid', 'drive.file'],
    ]);
    $provider->refresh()->update(['access_token' => 'synthetic-credential-refresh-canary']);
    expect($user->fresh()->security_revision)->toBe($before + 1)
        ->and($provider->fresh()->authentication_binding_id)->toBe($binding)
        ->and($provider->fresh()->getRawOriginal('authentication_enrolled_at'))->toBe($enrolledAt)
        ->and(array_keys($provider->toArray()))->not->toContain('identity_key', 'authentication_binding_id', 'authentication_namespace_key');
});

it('does not enroll before real MFA and consumes the database candidate exactly once even with retained cache', function () {
    Native::enable();
    $user = User::factory()->create();
    $code = nativeProvenanceMfa($user);
    $before = $user->fresh()->security_revision;
    $pending = nativeProvenanceLogin($user)->assertStatus(422)->json('pending_auth_token');
    $cached = app(TwoFactorAuthService::class)->getPendingAuth($pending);
    $attempt = OAuthLoginProvenanceAttempt::sole();
    expect($attempt->pending_token_hash)->toBe(hash('sha256', $pending))
        ->and($attempt->consumed_at)->toBeNull()
        ->and(OAuthProvider::where('user_id', $user->id)->sole()->authentication_binding_id)->toBeNull()
        ->and($user->fresh()->security_revision)->toBe($before);

    nativeProvenanceVerify($pending, 'invalid1')->assertStatus(422);
    nativeProvenanceVerify($pending, $code)->assertOk()->assertJsonStructure(['token', 'user']);
    expect($user->fresh()->security_revision)->toBe($before + 1)
        ->and($attempt->fresh()->consumed_at)->not->toBeNull()
        ->and($user->fresh()->validateTwoFactorCode($code))->toBeFalse();
    Cache::put('2fa_pending:'.$pending, $cached, now()->addMinutes(10));
    nativeProvenanceVerify($pending, $user->makeTwoFactorCode())->assertStatus(409)->assertJsonMissingPath('token');
    expect($user->fresh()->security_revision)->toBe($before + 1);
});

it('cannot substitute another actor method candidate or pending token into the server-side MFA reference', function () {
    Native::enable();
    $user = User::factory()->create();
    $other = User::factory()->create();
    $code = nativeProvenanceMfa($user);
    $pending = nativeProvenanceLogin($user)->assertStatus(422)->json('pending_auth_token');
    $cached = app(TwoFactorAuthService::class)->getPendingAuth($pending);
    $revision = $user->fresh()->security_revision;
    $mutations = [
        fn ($value) => [...$value, 'user_id' => $other->id],
        fn ($value) => [...$value, 'context' => ['provider' => 'facebook']],
        fn ($value) => [...$value, NativeOAuthLoginAttempt::CACHE_KEY => [
            ...$value[NativeOAuthLoginAttempt::CACHE_KEY], 'user_id' => $other->id,
        ]],
        fn ($value) => [...$value, NativeOAuthLoginAttempt::CACHE_KEY => [
            ...$value[NativeOAuthLoginAttempt::CACHE_KEY], 'extra' => true,
        ]],
    ];
    foreach ($mutations as $mutate) {
        expect(fn () => app(OAuthAuthenticationProvenance::class)->completeMfa(
            $mutate($cached),
            $pending,
            $code,
            fn () => throw new RuntimeException('Must not mint'),
        ))->toThrow(NativeOAuthLoginException::class);
    }
    expect(fn () => app(OAuthAuthenticationProvenance::class)->completeMfa(
        $cached,
        str_repeat('z', 64),
        $code,
        fn () => throw new RuntimeException('Must not mint'),
    ))->toThrow(NativeOAuthLoginException::class);
    expect(OAuthLoginProvenanceAttempt::sole()->consumed_at)->toBeNull()
        ->and($user->fresh()->security_revision)->toBe($revision);
    nativeProvenanceVerify($pending, $code)->assertOk();
});

it('refuses missing expired malformed blocked and history-changed candidates without falling through to legacy MFA', function () {
    Native::enable();
    foreach (['missing', 'expired', 'malformed', 'blocked', 'password', 'mfa_regenerated'] as $change) {
        $user = User::factory()->create();
        $code = nativeProvenanceMfa($user);
        $pending = nativeProvenanceLogin($user)->assertStatus(422)->json('pending_auth_token');
        $attempt = OAuthLoginProvenanceAttempt::where('user_id', $user->id)->sole();
        match ($change) {
            'missing' => DB::table('oauth_login_provenance_attempts')->where('id', $attempt->id)->delete(),
            'expired' => DB::table('oauth_login_provenance_attempts')->where('id', $attempt->id)
                ->update(['created_at' => now()->subMinutes(11), 'expires_at' => now()->subSecond()]),
            'malformed' => Cache::put('2fa_pending:'.$pending, [
                ...app(TwoFactorAuthService::class)->getPendingAuth($pending), NativeOAuthLoginAttempt::CACHE_KEY => null,
            ], now()->addMinutes(10)),
            'blocked' => $user->blockUser('Synthetic native login refusal', null),
            'password' => $user->forceFill(['password' => bcrypt('synthetic-new-password')])->save(),
            'mfa_regenerated' => $user->generateRecoveryCodes(),
        };
        $revision = $user->fresh()->security_revision;
        nativeProvenanceVerify($pending, $code)->assertStatus($change === 'blocked' ? 403 : 409)->assertJsonMissingPath('token');
        expect($user->fresh()->security_revision)->toBe($revision)
            ->and(OAuthProvider::where('user_id', $user->id)->sole()->authentication_binding_id)->toBeNull()
            ->and(DB::transactionLevel())->toBe(0);
    }
});

it('rolls recovery use enrollment and candidate consumption back together when token completion fails', function () {
    Native::enable();
    $user = User::factory()->create();
    $code = nativeProvenanceMfa($user);
    $pending = nativeProvenanceLogin($user)->assertStatus(422)->json('pending_auth_token');
    $cache = app(TwoFactorAuthService::class)->getPendingAuth($pending);
    $revision = $user->fresh()->security_revision;
    expect(fn () => app(OAuthAuthenticationProvenance::class)->completeMfa($cache, $pending, $code, function (): array {
        throw new RuntimeException('Synthetic token completion failure');
    }))->toThrow(RuntimeException::class, 'Synthetic token completion failure');
    expect(OAuthLoginProvenanceAttempt::sole()->consumed_at)->toBeNull()
        ->and(OAuthProvider::where('user_id', $user->id)->sole()->authentication_binding_id)->toBeNull()
        ->and($user->fresh()->security_revision)->toBe($revision)
        ->and(DB::transactionLevel())->toBe(0);
    nativeProvenanceVerify($pending, $code)->assertOk();

    $other = User::factory()->create();
    $reference = Native::begin($other);
    DB::beginTransaction();
    try {
        expect(fn () => app(OAuthAuthenticationProvenance::class)->startLogin($reference, [
            'method' => 'oauth', 'provider' => 'google',
        ], fn () => throw new RuntimeException('Must not mint')))->toThrow(LogicException::class);
    } finally {
        DB::rollBack();
    }
});

it('does not expose a JWT or enrollment when completion crosses the original deadline', function () {
    Native::enable();
    $user = User::factory()->create();
    $reference = Native::begin($user);
    $attempt = OAuthLoginProvenanceAttempt::findOrFail($reference->id);
    $revision = $user->fresh()->security_revision;
    $issued = 0;
    $expired = function (User $actor) use ($attempt, &$issued): array {
        $token = Native::issueJwt($actor);
        $issued++;
        $this->travelTo($attempt->expires_at);

        return $token;
    };
    try {
        expect(fn () => app(OAuthAuthenticationProvenance::class)->startLogin($reference, [
            'method' => 'oauth', 'provider' => 'google',
        ], $expired))->toThrow(NativeOAuthLoginException::class);
    } finally {
        $this->travelBack();
        McpOAuth::resetAuth();
    }
    expect($issued)->toBe(1)
        ->and($attempt->fresh()->consumed_at)->toBeNull()
        ->and($user->fresh()->security_revision)->toBe($revision)
        ->and(OAuthProvider::where('user_id', $user->id)->sole()->authentication_binding_id)->toBeNull()
        ->and(DB::transactionLevel())->toBe(0);
});

it('rejects every ambiguous native MFA row order but preserves absent pending and confirmed native semantics', function () {
    Native::enable();
    foreach ([[false, true], [true, false], [false, false], [true, true]] as [$first, $second]) {
        $user = User::factory()->create();
        $mfa = $user->createTwoFactorAuth();
        $mfa->forceFill(['enabled_at' => $first ? now() : null])->save();
        $duplicate = $mfa->replicate();
        $duplicate->enabled_at = $second ? now() : null;
        $duplicate->save();
        nativeProvenanceLogin($user)->assertStatus(409)->assertJsonPath('error', 'oauth_mfa_ambiguous');
        expect(OAuthLoginProvenanceAttempt::where('user_id', $user->id)->count())->toBe(0)
            ->and(OAuthProvider::where('user_id', $user->id)->count())->toBe(0);
    }
    foreach ([false, true] as $pendingRow) {
        $user = User::factory()->create();
        if ($pendingRow) {
            $user->createTwoFactorAuth();
        }
        nativeProvenanceLogin($user)->assertOk();
        expect(OAuthProvider::where('user_id', $user->id)->sole()->authentication_binding_id)->not->toBeNull();
    }
    $other = User::factory()->create();
    nativeProvenanceMfa($other);
    $isolated = User::factory()->create();
    $foreignMorph = $other->fresh()->twoFactorAuth->replicate();
    $foreignMorph->forceFill(['authenticatable_id' => $isolated->id, 'authenticatable_type' => 'SyntheticForeignMorph'])->save();
    nativeProvenanceLogin($isolated)->assertOk();
});

it('refuses cross-account and duplicate legacy identity rows without selecting or enrolling an arbitrary row', function () {
    Native::enable();
    $owner = User::factory()->create();
    $other = User::factory()->create();
    $legacy = OAuthProvider::factory()->create(['user_id' => $owner->id, 'provider_user_id' => 'shared-native-subject']);
    expect($legacy->identity_key)->toBeNull();
    nativeProvenanceLogin($other, subject: 'shared-native-subject')->assertStatus(409)
        ->assertJsonPath('error', 'oauth_provider_already_linked');
    expect($legacy->fresh()->authentication_binding_id)->toBeNull();
    OAuthProvider::factory()->create(['user_id' => $owner->id, 'provider_user_id' => 'shared-native-subject']);
    nativeProvenanceLogin($owner, subject: 'shared-native-subject')->assertStatus(409)->assertJsonPath('error', 'oauth_identity_ambiguous');
    expect(OAuthLoginProvenanceAttempt::count())->toBe(0);
    $legacy->deleteAuthorized($owner);
    expect(OAuthProvider::where('provider_user_id', 'shared-native-subject')->sole()->authentication_binding_id)->toBeNull();
    nativeProvenanceLogin($owner, subject: 'shared-native-subject')->assertOk();
});

it('serializes unlink and user deletion with native identity history and refuses unlink policy bypass', function () {
    Native::enable();
    $user = User::factory()->create();
    nativeProvenanceLogin($user)->assertOk();
    $provider = OAuthProvider::where('user_id', $user->id)->sole();
    $key = $provider->identity_key;
    $binding = $provider->authentication_binding_id;
    $revision = $user->fresh()->security_revision;
    expect($provider->deleteAuthorized($user))->toBeTrue()
        ->and($user->fresh()->security_revision)->toBe($revision + 1)
        ->and(OAuthLoginProvenanceAttempt::where('user_id', $user->id)->count())->toBe(0)
        ->and(DB::table('oauth_identity_mutexes')->where('identity_key', $key)->exists())->toBeTrue();
    nativeProvenanceLogin($user)->assertOk();
    expect(OAuthProvider::where('user_id', $user->id)->sole()->authentication_binding_id)->not->toBe($binding)
        ->and($user->fresh()->security_revision)->toBe($revision + 2);
    expect($user->delete())->toBeTrue()
        ->and(OAuthProvider::where('user_id', $user->id)->count())->toBe(0)
        ->and(OAuthLoginProvenanceAttempt::where('user_id', $user->id)->count())->toBe(0);

    $passwordless = User::factory()->create(['password' => null, 'meta' => [
        'signup_provider' => 'google', 'signup_provider_user_id' => 'primary-native-subject',
    ]]);
    nativeProvenanceLogin($passwordless, subject: 'primary-native-subject')->assertOk();
    $primary = OAuthProvider::where('user_id', $passwordless->id)->sole();
    $revision = $passwordless->fresh()->security_revision;
    expect(fn () => $primary->deleteAuthorized($passwordless))->toThrow(\Illuminate\Auth\Access\AuthorizationException::class)
        ->and($passwordless->fresh()->security_revision)->toBe($revision)
        ->and($primary->fresh())->not->toBeNull();
});

it('rolls back the security revision when a native provider deletion is cancelled', function () {
    Native::enable();
    $user = User::factory()->create();
    nativeProvenanceLogin($user)->assertOk();
    $provider = OAuthProvider::where('user_id', $user->id)->sole();
    $revision = $user->fresh()->security_revision;
    $binding = $provider->authentication_binding_id;
    OAuthProvider::deleting(fn () => false);
    expect(fn () => $provider->deleteAuthorized($user))->toThrow(RuntimeException::class, 'Native OAuth provider deletion was cancelled.')
        ->and($user->fresh()->security_revision)->toBe($revision)
        ->and($provider->fresh()->authentication_binding_id)->toBe($binding)
        ->and(DB::transactionLevel())->toBe(0);
});

it('does not return pending authority when storing the native MFA handoff fails', function () {
    Native::enable();
    $user = User::factory()->create();
    nativeProvenanceMfa($user);
    $reference = Native::begin($user);
    $revision = $user->fresh()->security_revision;
    $cache = Mockery::mock(Cache::getFacadeRoot());
    $cache->shouldReceive('put')
        ->withArgs(fn ($key) => str_starts_with($key, '2fa_pending:'))->once()->andReturnFalse();
    Cache::swap($cache);
    expect(fn () => Native::complete($user, $reference))->toThrow(RuntimeException::class, 'Native OAuth pending login could not be stored.')
        ->and(OAuthLoginProvenanceAttempt::findOrFail($reference->id)->pending_token_hash)->toBeNull()
        ->and($user->fresh()->security_revision)->toBe($revision)
        ->and(auth('api')->getUser())->toBeNull()
        ->and(DB::transactionLevel())->toBe(0);
});

it('retires all prior same-actor policy3 consents without rebasing stamps or affecting other actors', function () {
    Native::enable();
    McpOAuth::configure();
    $user = User::factory()->create();
    $other = User::factory()->create();
    $principals = [];
    foreach ([$user, $user, $other] as $actor) {
        $client = McpOAuth::client();
        $grant = McpGrantSet::select($actor, ['account_grants' => ['account.read'], 'workspaces' => []], ['mcp:use', 'account.read']);
        $principals[] = app(McpConsentService::class)->issue($actor, $client['client_id'], $grant);
    }
    $stamps = McpConsent::query()->pluck('actor_security_stamp', 'id')->all();
    nativeProvenanceLogin($user)->assertOk();
    foreach (array_slice($principals, 0, 2) as $principal) {
        expect(fn () => app(McpPrincipalValidator::class)->validate($principal->id, $principal->client_id))
            ->toThrow(McpOAuthException::class);
    }
    $unaffected = $principals[2];
    expect(app(McpPrincipalValidator::class)->validate($unaffected->id, $unaffected->client_id)->actor->id)->toBe($other->id)
        ->and(McpConsent::query()->pluck('actor_security_stamp', 'id')->all())->toBe($stamps)
        ->and(McpConsent::query()->pluck('policy_version')->unique()->all())->toBe([3]);
});

it('fences namespace ABA old workers stale login contexts and wrong callback methods with an explicit command', function () {
    $this->artisan('native-oauth:namespace', ['provider' => 'google', '--expect' => '0'])->assertSuccessful();
    config(['services.google.authentication_namespace_revision' => 1]);
    $user = User::factory()->create();
    $code = nativeProvenanceMfa($user);
    $pending = nativeProvenanceLogin($user)->assertStatus(422)->json('pending_auth_token');
    $this->artisan('native-oauth:namespace', ['provider' => 'google', '--expect' => '0'])->assertFailed();
    $this->artisan('native-oauth:namespace', ['provider' => 'google', '--expect' => '1', '--disable' => true])->assertSuccessful();
    $this->artisan('native-oauth:namespace', ['provider' => 'google', '--expect' => '2'])->assertSuccessful();
    expect(fn () => app(NativeOAuthNamespace::class)->capture(Method::Google))->toThrow(NativeOAuthLoginException::class);
    config(['services.google.authentication_namespace_revision' => 3]);
    nativeProvenanceVerify($pending, $code)->assertStatus(409);
    $next = nativeProvenanceLogin($user)->assertStatus(422)->json('pending_auth_token');
    nativeProvenanceVerify($next, $code)->assertOk();
    expect(OAuthProvider::where('user_id', $user->id)->sole()->authentication_namespace_revision)->toBe(3);
    $context = [NativeOAuthNamespace::CONTEXT_KEY => app(NativeOAuthNamespace::class)->capture(Method::Google)->context()];
    expect(fn () => app(NativeOAuthNamespace::class)->fromContext($context, Method::Facebook))->toThrow(NativeOAuthLoginException::class);
    config(['services.google.client_id' => 'changed-native-google-client']);
    expect(fn () => app(NativeOAuthNamespace::class)->fromContext($context, Method::Google))->toThrow(NativeOAuthLoginException::class);
});

it('renews the binding and history once per new namespace rather than inferring freshness from tokens', function () {
    Native::enable();
    $user = User::factory()->create();
    nativeProvenanceLogin($user)->assertOk();
    $provider = OAuthProvider::where('user_id', $user->id)->sole();
    $binding = $provider->authentication_binding_id;
    $revision = $user->fresh()->security_revision;
    app(NativeOAuthNamespace::class)->change('google', 1, true);
    config(['services.google.authentication_namespace_revision' => 2]);
    nativeProvenanceLogin($user)->assertOk();
    expect($provider->fresh()->authentication_binding_id)->not->toBe($binding)
        ->and($provider->fresh()->authentication_namespace_revision)->toBe(2)
        ->and($user->fresh()->security_revision)->toBe($revision + 1);
    nativeProvenanceLogin($user)->assertOk();
    expect($user->fresh()->security_revision)->toBe($revision + 1);
    DB::beginTransaction();
    try {
        expect(fn () => app(NativeOAuthNamespace::class)->change('google', 2, true))->toThrow(LogicException::class);
    } finally {
        DB::rollBack();
    }
});

it('keeps Google One Tap on the same native tuple and refuses integration-only methods as login candidates', function () {
    Native::enable();
    Native::enable('facebook');
    $user = User::factory()->create();
    $revision = $user->fresh()->security_revision;
    foreach ([Method::GoogleOneTap, Method::Google, Method::Facebook] as $method) {
        $reference = Native::begin($user, method: $method);
        Native::complete($user, $reference);
    }
    expect(OAuthProvider::where('user_id', $user->id)->count())->toBe(2)
        ->and($user->fresh()->security_revision)->toBe($revision + 2)
        ->and(app(NativeOAuthNamespace::class)->capture(Method::Stripe))->toBeNull()
        ->and(app(NativeOAuthNamespace::class)->capture(Method::Telegram))->toBeNull();
});

it('gives Apple its own native namespace and enrolls only a completed Apple sign-in', function () {
    $this->artisan('native-oauth:namespace', ['provider' => 'apple', '--expect' => '0'])->assertSuccessful();
    config(['services.apple.authentication_namespace_revision' => 1]);
    expect(OAuthAuthenticationNamespace::findOrFail('apple'))
        ->authority->toBe('https://appleid.apple.com')
        ->client_id->toBe('synthetic-native-apple-client');

    $user = User::factory()->create();
    $revision = $user->fresh()->security_revision;
    $reference = Native::begin($user, method: Method::Apple);
    expect(OAuthProvider::where('user_id', $user->id)->sole()->authentication_binding_id)->toBeNull();

    expect(Native::complete($user, $reference)->getStatusCode())->toBe(200);
    $provider = OAuthProvider::where('user_id', $user->id)->sole();
    expect($provider->getRawOriginal('provider'))->toBe('apple')
        ->and($provider->authentication_binding_id)->not->toBeNull()
        ->and($provider->authentication_namespace_revision)->toBe(1)
        ->and(OAuthLoginProvenanceAttempt::sole()->namespace_provider)->toBe('apple')
        ->and($user->fresh()->security_revision)->toBe($revision + 1);

    // An Apple login context cannot be completed as another provider's.
    $context = [NativeOAuthNamespace::CONTEXT_KEY => app(NativeOAuthNamespace::class)->capture(Method::Apple)->context()];
    expect(fn () => app(NativeOAuthNamespace::class)->fromContext($context, Method::Facebook))
        ->toThrow(NativeOAuthLoginException::class);
});

it('rolls the Apple admission back and forth while no Apple provenance exists', function () {
    $migration = require database_path('migrations/2026_10_11_090000_admit_apple_to_native_oauth_provenance.php');
    $insert = fn () => DB::table('oauth_authentication_namespaces')->insert([
        'provider' => 'apple', 'authority' => 'https://appleid.apple.com', 'client_id' => 'synthetic',
        'config_key' => str_repeat('a', 64), 'revision' => 1, 'enabled' => false,
    ]);

    $migration->down();
    expect($insert)->toThrow(QueryException::class)
        ->and(OAuthAuthenticationNamespace::count())->toBe(0);

    $migration->up();
    $insert();
    expect(OAuthAuthenticationNamespace::findOrFail('apple')->enabled)->toBeFalse();
});

it('uses exact structural identity boundaries without trimming folding or retaining subjects in mutexes', function () {
    $identity = app(OAuthIdentityMutex::class);
    expect($identity->subject(0))->toBe('0')
        ->and($identity->key('google', 'Subject'))->not->toBe($identity->key('google', 'subject'))
        ->and($identity->key('google', 'subject '))->not->toBe($identity->key('google', 'subject'))
        ->and($identity->key('facebook', 'subject'))->not->toBe($identity->key('google', 'subject'));
    foreach (['', "\0", str_repeat('x', 256), "\xff", false, 1.5, []] as $invalid) {
        expect(fn () => $identity->subject($invalid))->toThrow(NativeOAuthLoginException::class);
    }
    $user = User::factory()->create();
    foreach (['Case', 'case', 'case '] as $subject) {
        app(OAuthProviderService::class)->createOrUpdateProvider($user, Method::Google, Native::data($user, $subject));
    }
    expect(OAuthProvider::where('user_id', $user->id)->count())->toBe(3)
        ->and(Schema::getColumnListing('oauth_identity_mutexes'))->toBe(['identity_key']);
});

it('enforces additive database and model boundaries without legacy backfill or direct provenance mutation', function () {
    $user = User::factory()->create();
    $legacy = OAuthProvider::factory()->create(['user_id' => $user->id, 'provider_user_id' => 'google123']);
    expect($legacy->identity_key)->toBeNull()->and($legacy->authentication_binding_id)->toBeNull();
    expect(fn () => DB::table('oauth_providers')->where('id', $legacy->id)->update([
        'authentication_binding_id' => (string) \Illuminate\Support\Str::uuid(),
    ]))->toThrow(QueryException::class);
    expect(fn () => $legacy->forceFill(['user_id' => $user->id + 1])->save())->toThrow(LogicException::class);
    $legacy->refresh();
    expect(fn () => $legacy->forceFill(['authentication_namespace_revision' => 1])->save())->toThrow(LogicException::class);

    Native::enable();
    $fresh = User::factory()->create();
    DB::table('users')->where('id', $fresh->id)->update(['security_revision' => AuthorizationRevision::MAX]);
    $reference = Native::begin($fresh->fresh());
    expect(fn () => app(OAuthAuthenticationProvenance::class)->startLogin($reference, [
        'method' => 'oauth', 'provider' => 'google',
    ], fn () => throw new RuntimeException('Must not issue a token')))->toThrow(OverflowException::class);
    expect(OAuthProvider::where('user_id', $fresh->id)->sole()->authentication_binding_id)->toBeNull()
        ->and(OAuthLoginProvenanceAttempt::whereKey($reference->id)->sole()->consumed_at)->toBeNull();
});

it('prunes bounded expired and consumed candidates but never turns their cached pending tokens into legacy authority', function () {
    Native::enable();
    $pending = [];
    for ($i = 0; $i < 3; $i++) {
        $user = User::factory()->create();
        $code = nativeProvenanceMfa($user);
        $token = nativeProvenanceLogin($user)->assertStatus(422)->json('pending_auth_token');
        $pending[] = [$token, $code, app(TwoFactorAuthService::class)->getPendingAuth($token)];
    }
    $ids = OAuthLoginProvenanceAttempt::orderBy('id')->pluck('id')->all();
    DB::table('oauth_login_provenance_attempts')->whereIn('id', $ids)->update([
        'created_at' => now()->subDays(2), 'expires_at' => now()->subHours(25),
    ]);
    DB::table('oauth_login_provenance_attempts')->where('id', $ids[0])->update(['consumed_at' => now()->subDays(2)->addMinute()]);
    $mutexCount = DB::table('oauth_identity_mutexes')->count();
    $this->artisan('native-oauth:prune-logins', ['--limit' => '2'])->assertSuccessful();
    expect(OAuthLoginProvenanceAttempt::count())->toBe(1)
        ->and(DB::table('oauth_identity_mutexes')->count())->toBe($mutexCount);
    $this->artisan('native-oauth:prune-logins', ['--limit' => '1001'])->assertExitCode(2);
    $this->artisan('native-oauth:prune-logins', ['--limit' => '2'])->assertSuccessful();
    foreach ($pending as [$token, $code, $cached]) {
        Cache::put('2fa_pending:'.$token, $cached, now()->addMinutes(10));
        nativeProvenanceVerify($token, $code)->assertStatus(409)->assertJsonMissingPath('token');
    }
    expect(OAuthLoginProvenanceAttempt::count())->toBe(0)
        ->and(DB::table('oauth_identity_mutexes')->count())->toBe($mutexCount);
});

it('maintains the bounded cleanup schedule and preserves candidates inside the retention window', function () {
    Native::enable();
    $user = User::factory()->create();
    Native::begin($user);
    DB::table('oauth_login_provenance_attempts')->update([
        'created_at' => now()->subHours(24), 'expires_at' => now()->subHours(23),
    ]);
    $this->artisan('native-oauth:prune-logins')->assertSuccessful();
    expect(OAuthLoginProvenanceAttempt::count())->toBe(1);
    $event = collect(app(Schedule::class)->events())->first(fn ($event) => str_contains($event->command ?? '', 'native-oauth:prune-logins'));
    expect($event)->not->toBeNull()->and($event->expression)->toBe('*/15 * * * *')->and($event->withoutOverlapping)->toBeTrue();
});

it('rolls the additive migration down and up without changing legacy native rows', function () {
    $user = User::factory()->create();
    $provider = OAuthProvider::factory()->create(['user_id' => $user->id, 'provider_user_id' => 'google123']);
    $migration = require database_path('migrations/2026_09_23_090000_add_native_oauth_authentication_provenance.php');
    $migration->down();
    expect(Schema::hasTable('oauth_login_provenance_attempts'))->toBeFalse()
        ->and(Schema::hasColumn('oauth_providers', 'identity_key'))->toBeFalse()
        ->and(OAuthProvider::findOrFail($provider->id)->provider_user_id)->toBe('google123');
    $migration->up();
    expect($provider->fresh()->authentication_binding_id)->toBeNull()
        ->and($provider->fresh()->identity_key)->toBeNull()
        ->and(OAuthAuthenticationNamespace::count())->toBe(0);
});
