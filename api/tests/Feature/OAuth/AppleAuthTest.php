<?php

use App\Http\Middleware\VerifyCsrfToken;
use App\Integrations\OAuth\Apple\AppleClientSecret;
use App\Integrations\OAuth\Drivers\OAuthAppleDriver;
use App\Integrations\OAuth\OAuthProviderService;
use App\Models\OAuthProvider;
use App\Models\User;
use App\Service\OAuth\OAuthContextService;
use Firebase\JWT\JWT;
use Firebase\JWT\Key;
use Illuminate\Foundation\Http\Middleware\ValidateCsrfToken;
use Illuminate\Log\Events\MessageLogged;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Route;
use Tests\Helpers\AppleSignIn;
use Tests\Helpers\OAuthBrowser;

uses()->group('oauth', 'apple');

/**
 * The claims of a client secret, verified against the public half of the test
 * key at the test's clock rather than the wall clock.
 */
function appleClientSecretClaims(string $secret): array
{
    $previous = JWT::$timestamp;
    JWT::$timestamp = now()->getTimestamp();
    try {
        return (array) JWT::decode($secret, new Key(AppleSignIn::signingPublicKey(), 'ES256'));
    } finally {
        JWT::$timestamp = $previous;
    }
}

/**
 * Signing in with Apple.
 *
 * Apple differs from Google and Facebook in three ways that each have a test
 * group here:
 *
 *  1. It comes back with a cross-site form POST to an API route (the bridge),
 *     carrying the person's name on the first authorization and never again.
 *  2. Its client secret is a short-lived ES256 JWT Formy has to sign itself.
 *  3. Its identity token is verified against a nonce bound to our state.
 *
 * Everything else (accounts, linking, verification, attribution) is the
 * shared OAuth path, and is checked here for Apple specifically because a
 * provider-specific route around it is the easiest regression to introduce.
 */

beforeEach(function () {
    Cache::forget('formy:setup_done');
    Notification::fake();
    config(['formy.allow_public_registration' => true]);
    AppleSignIn::configure();
    // An existing owner, so the first Apple account is not mistaken for setup.
    User::factory()->create(['email' => 'owner@example.com']);
});

describe('the redirect leg', function () {
    it('sends the visitor to Apple with form_post, our state and the bridge as redirect URI', function () {
        $response = $this->postJson('/oauth/connect/apple', ['intent' => 'auth'])
            ->assertSuccessful()
            ->assertJsonStructure(['url', 'state']);

        $url = $response->json('url');
        $query = [];
        parse_str(parse_url($url, PHP_URL_QUERY) ?? '', $query);

        expect($url)->toStartWith('https://appleid.apple.com/auth/authorize?')
            ->and($query['client_id'])->toBe(AppleSignIn::CLIENT_ID)
            ->and($query['redirect_uri'])->toBe(AppleSignIn::BRIDGE)
            ->and($query['response_type'])->toBe('code')
            // Apple refuses the name and email scopes with any other mode.
            ->and($query['response_mode'])->toBe('form_post')
            ->and($query['scope'])->toBe('name email')
            ->and($query['state'])->toBe($response->json('state'))
            ->and($query['state'])->toHaveLength(32)
            ->and($query['nonce'])->toBe(OAuthAppleDriver::nonce($response->json('state')));
    });

    it('records that the state was issued for Apple', function () {
        $state = AppleSignIn::connect();

        expect(app(OAuthContextService::class)->getContext($state)['provider'])->toBe('apple');
    });

    it('binds a different nonce to every state', function () {
        expect(OAuthAppleDriver::nonce(AppleSignIn::connect()))
            ->not->toBe(OAuthAppleDriver::nonce(AppleSignIn::connect()));
    });

    /**
     * Laravel serves the API at the root and the ingress mounts it under /api,
     * so the bridge's public URL is APP_URL + /api + the route.
     */
    it('defaults its redirect URI to the bridge route under the API prefix', function () {
        if (filled(env('APPLE_REDIRECT_URL'))) {
            $this->markTestSkipped('APPLE_REDIRECT_URL overrides the default here.');
        }

        $default = (require config_path('services.php'))['apple']['redirect'];

        expect($default)->toBe(rtrim((string) env('APP_URL', 'http://localhost'), '/') . '/api/oauth/apple/bridge')
            ->and(app('router')->getRoutes()->getByName('oauth.apple.bridge')->uri())->toBe('oauth/apple/bridge');
    });
});

describe('the intents it accepts', function () {
    it('refuses to be connected as an integration', function () {
        $this->actingAs(User::factory()->create());

        $this->postJson('/oauth/connect/apple', ['intent' => 'integration'])->assertStatus(400);
    });

    it('refuses the forms-import intent too', function () {
        $this->actingAs(User::factory()->create());

        $this->postJson('/oauth/connect/apple', ['intent' => 'forms_import'])->assertStatus(400);
    });

    it('has no widget flow', function () {
        $this->postJson('/oauth/widget-callback/apple', ['intent' => 'auth'])->assertStatus(400);
    });
});

describe('the form_post bridge', function () {
    it('forwards a state it issued to the front-end callback page with a 303', function () {
        $state = AppleSignIn::connect();

        $response = AppleSignIn::bridge($state);

        $response->assertStatus(303);
        expect($response->headers->get('Location'))
            ->toBe(AppleSignIn::FRONT . '/oauth/apple/callback?' . http_build_query([
                'code' => AppleSignIn::CODE,
                'state' => $state,
            ]));
    });

    /**
     * Apple's page submits the form from appleid.apple.com, so there is no CSRF
     * token to send and no session cookie under SameSite=Lax.
     */
    it('takes Apple\'s cross-site POST without a CSRF token', function () {
        $route = app('router')->getRoutes()->getByName('oauth.apple.bridge');

        expect($route->methods())->toContain('POST')
            ->and(app('router')->gatherRouteMiddleware($route))
            // The API group, resolved: so the absences below are real.
            ->toContain(\Illuminate\Session\Middleware\StartSession::class)
            ->not->toContain(VerifyCsrfToken::class)
            ->not->toContain(ValidateCsrfToken::class);

        AppleSignIn::bridge(AppleSignIn::connect())->assertStatus(303);
    });

    it('keeps the name Apple sends on the first authorization for that state', function () {
        $state = AppleSignIn::connect();

        AppleSignIn::bridge($state, [
            'name' => ['firstName' => 'דנה', 'lastName' => 'לוי'],
            'email' => 'dana@example.com',
        ])->assertStatus(303);

        expect(app(OAuthContextService::class)->getContext($state)[OAuthAppleDriver::CONTEXT_NAME_KEY])
            ->toBe('דנה לוי');
    });

    it('cleans a name before keeping it', function (array $name, string $expected) {
        $state = AppleSignIn::connect();

        AppleSignIn::bridge($state, ['name' => $name])->assertStatus(303);

        expect(app(OAuthContextService::class)->getContext($state)[OAuthAppleDriver::CONTEXT_NAME_KEY])
            ->toBe($expected);
    })->with([
        'surrounding and repeated whitespace' => [['firstName' => "  Dana \t", 'lastName' => "  Levi  Cohen "], 'Dana Levi Cohen'],
        'control characters' => [['firstName' => "Da\x00na\x07", 'lastName' => "Le\nvi"], 'Dana Levi'],
        'bidirectional overrides' => [['firstName' => "\u{202E}Dana", 'lastName' => "Levi\u{2066}"], 'Dana Levi'],
        'only a first name' => [['firstName' => 'Dana'], 'Dana'],
        'a name longer than the column' => [['firstName' => str_repeat('א', 200), 'lastName' => str_repeat('ב', 200)], str_repeat('א', 200) . ' ' . str_repeat('ב', 54)],
    ]);

    it('keeps no name when Apple sends none it can use', function (?string $user) {
        $state = AppleSignIn::connect();

        $response = AppleSignIn::bridge($state, extra: ['user' => $user]);

        expect(AppleSignIn::forwarded($response))->toBe(['code' => AppleSignIn::CODE, 'state' => $state])
            ->and(app(OAuthContextService::class)->getContext($state))
            ->not->toHaveKey(OAuthAppleDriver::CONTEXT_NAME_KEY);
    })->with([
        'a returning user' => [null],
        'not JSON' => ['{"name":'],
        'not an object' => ['"Dana Levi"'],
        'a name that is not an object' => ['{"name":"Dana Levi"}'],
        'name parts that are not strings' => ['{"name":{"firstName":["Dana"],"lastName":7}}'],
        'blank name parts' => ['{"name":{"firstName":"  ","lastName":""}}'],
        'far too large' => [json_encode(['name' => ['firstName' => str_repeat('x', 5000)]])],
    ]);

    it('refuses a state it never issued, and forwards nothing', function (?string $state) {
        $before = User::count();

        $response = $this->post('/oauth/apple/bridge', array_filter([
            'state' => $state,
            'code' => AppleSignIn::CODE,
            'user' => json_encode(['name' => ['firstName' => 'Mallory']]),
        ], fn ($value) => $value !== null));

        expect(AppleSignIn::forwarded($response))->toBe(['error' => 'invalid_state'])
            ->and($response->headers->get('Location'))->not->toContain(AppleSignIn::CODE)
            ->and(User::count())->toBe($before);
        if ($state !== null) {
            expect(app(OAuthContextService::class)->getContext($state))->toBeNull();
        }
    })->with([
        'unknown' => ['0123456789abcdef0123456789abcdef'],
        'missing' => [null],
    ]);

    it('refuses a state issued for another provider', function () {
        config([
            'services.google.client_id' => 'google-client',
            'services.google.client_secret' => 'google-secret',
        ]);
        $state = OAuthBrowser::keep($this->postJson('/oauth/connect/google', ['intent' => 'auth'])->assertOk())->json('state');

        $response = AppleSignIn::bridge($state, ['name' => ['firstName' => 'Mallory']]);

        expect(AppleSignIn::forwarded($response))->toBe(['error' => 'invalid_state'])
            ->and(app(OAuthContextService::class)->getContext($state))
            ->not->toHaveKey(OAuthAppleDriver::CONTEXT_NAME_KEY);
    });

    it('reports a cancelled authorization as a failed sign-in', function () {
        $state = AppleSignIn::connect();

        $response = $this->post('/oauth/apple/bridge', ['state' => $state, 'error' => 'user_cancelled_authorize']);

        expect(AppleSignIn::forwarded($response))->toBe(['error' => 'user_cancelled_authorize']);
    });

    it('never passes on an error it does not recognise', function () {
        $response = $this->post('/oauth/apple/bridge', [
            'state' => AppleSignIn::connect(),
            'error' => '<script>alert(1)</script>',
        ]);

        expect(AppleSignIn::forwarded($response))->toBe(['error' => 'authorization_failed']);
    });

    /**
     * Account creation has to stay on oauth.callback: TemplateSourceAttribution
     * and the post-sign-up phone step both key on that route and on the shared
     * user-creation path.
     */
    it('never signs anyone in, creates an account or exchanges the code', function () {
        AppleSignIn::answerTokenExchange();
        $before = User::count();

        $response = AppleSignIn::bridge(AppleSignIn::connect(), ['name' => ['firstName' => 'Dana']]);

        $response->assertStatus(303);
        expect($response->getContent())->not->toContain('token')
            ->and(User::count())->toBe($before)
            ->and(AppleSignIn::$exchanges)->toBeEmpty();
        $this->assertGuest('api');
    });

    it('never logs the code or the tokens it is handed', function () {
        $logged = [];
        Event::listen(MessageLogged::class, function (MessageLogged $event) use (&$logged) {
            $logged[] = $event->message . json_encode($event->context);
        });

        AppleSignIn::bridge(AppleSignIn::connect());
        AppleSignIn::bridge('0123456789abcdef0123456789abcdef');

        expect(implode("\n", $logged))
            ->toContain('unknown or expired state')
            ->not->toContain(AppleSignIn::CODE)
            ->not->toContain('front-channel-identity-token')
            ->not->toContain('0123456789abcdef0123456789abcdef');
    });
});

describe('signing in', function () {
    it('creates the account on oauth.callback under the name Apple sent the first time', function () {
        $response = AppleSignIn::signIn(
            user: ['name' => ['firstName' => 'Dana', 'lastName' => 'Levi'], 'email' => 'dana@example.com'],
        );

        $response->assertSuccessful()
            ->assertJsonPath('new_user', true)
            ->assertJsonStructure(['token']);

        $user = User::whereEmail('dana@example.com')->sole();
        expect($user->name)->toBe('Dana Levi')
            ->and($user->email_verified_at)->not->toBeNull()
            ->and($user->meta['signup_provider'])->toBe('apple')
            ->and($user->meta['signup_provider_user_id'])->toBe(AppleSignIn::SUBJECT)
            ->and($user->workspaces()->count())->toBe(1)
            ->and(OAuthProvider::where('user_id', $user->id)->sole())
            ->provider->toBe(OAuthProviderService::Apple)
            ->provider_user_id->toBe(AppleSignIn::SUBJECT)
            ->name->toBe('Dana Levi');
    });

    it('exchanges the code at Apple with the bridge as redirect URI and a signed client secret', function () {
        AppleSignIn::signIn()->assertSuccessful();

        $form = AppleSignIn::exchangedForm();
        $request = AppleSignIn::$exchanges[0]['request'];
        $claims = appleClientSecretClaims($form['client_secret']);

        expect((string) $request->getUri())->toBe('https://appleid.apple.com/auth/token')
            ->and($form)->toMatchArray([
                'grant_type' => 'authorization_code',
                'code' => AppleSignIn::CODE,
                'redirect_uri' => AppleSignIn::BRIDGE,
                'client_id' => AppleSignIn::CLIENT_ID,
            ])
            ->and($request->getHeaderLine('Authorization'))
            ->toBe('Basic ' . base64_encode(AppleSignIn::CLIENT_ID . ':' . $form['client_secret']))
            ->and($claims['iss'])->toBe(AppleSignIn::TEAM_ID)
            ->and($claims['sub'])->toBe(AppleSignIn::CLIENT_ID)
            ->and($claims['aud'])->toBe('https://appleid.apple.com');
    });

    it('signs a returning person in, who arrives without a name', function () {
        AppleSignIn::signIn(user: ['name' => ['firstName' => 'Dana', 'lastName' => 'Levi']])->assertSuccessful();

        AppleSignIn::signIn()
            ->assertSuccessful()
            ->assertJsonPath('new_user', false)
            ->assertJsonStructure(['token']);

        expect(User::whereEmail('dana@example.com')->sole()->name)->toBe('Dana Levi')
            // Not overwritten with the address the returning sign-in falls back to.
            ->and(OAuthProvider::where('provider', 'apple')->sole()->name)->toBe('Dana Levi');
    });

    /**
     * The person declined to share a name, or this is not their first
     * authorization of Formy (an account deleted since, or an Apple ID that
     * authorized Formy before the name was captured). Registration must not
     * fail for want of a name Apple will never send again.
     */
    it('registers under the address when Apple sends no name', function () {
        AppleSignIn::signIn()->assertSuccessful()->assertJsonPath('new_user', true);

        expect(User::whereEmail('dana@example.com')->sole()->name)->toBe('dana@example.com');
    });

    it('accepts a private relay address as verified', function () {
        AppleSignIn::signIn([
            'email' => 'x7k2abcd9q@privaterelay.appleid.com',
            'email_verified' => true,
            'is_private_email' => true,
        ])->assertSuccessful()->assertJsonPath('new_user', true);

        expect(User::whereEmail('x7k2abcd9q@privaterelay.appleid.com')->sole()->email_verified_at)->not->toBeNull();
        Notification::assertNothingSent();
    });

    it('signs an existing account in when Apple vouches for its address', function () {
        $existing = User::factory()->create(['email' => 'dana@example.com', 'email_verified_at' => null]);

        AppleSignIn::signIn()->assertSuccessful()->assertJsonPath('new_user', false);

        expect($existing->fresh()->email_verified_at)->not->toBeNull()
            ->and(OAuthProvider::where('user_id', $existing->id)->value('provider'))->toBe(OAuthProviderService::Apple);
    });

    it('refuses to link an existing account when Apple does not vouch for the address', function () {
        User::factory()->create(['email' => 'dana@example.com']);

        AppleSignIn::signIn(['email_verified' => 'false'])
            ->assertStatus(409)
            ->assertJsonPath('error', 'email_already_exists_different_provider');

        expect(OAuthProvider::where('provider', 'apple')->count())->toBe(0);
    });

    it('creates an unverified account, and sends our own verification, when Apple does not vouch', function () {
        AppleSignIn::signIn(['email_verified' => false])->assertSuccessful();

        $user = User::whereEmail('dana@example.com')->sole();
        expect($user->email_verified_at)->toBeNull();
        Notification::assertSentTo($user, \App\Notifications\VerifyEmail::class);
    });

    it('asks for an address, and writes nothing, when Apple returns none', function () {
        $before = User::count();

        AppleSignIn::signIn(['email' => null, 'email_verified' => null], ['name' => ['firstName' => 'Dana']])
            ->assertStatus(422)
            ->assertJsonPath('error', 'oauth_email_missing')
            ->assertJsonFragment(['message' => __('messages.oauth.email_required', ['provider' => 'Apple'])]);

        expect(User::count())->toBe($before);
    });

    it('asks for an address even when there is no name to go on either', function () {
        AppleSignIn::signIn(['email' => null, 'email_verified' => null])
            ->assertStatus(422)
            ->assertJsonPath('error', 'oauth_email_missing');
    });

    it('refuses an identity token that does not hold up', function (Closure $claims) {
        $before = User::count();
        $state = AppleSignIn::connect();
        AppleSignIn::answerTokenExchange($claims($state));
        $query = AppleSignIn::forwarded(AppleSignIn::bridge($state));

        $this->postJson('/oauth/apple/callback', $query)
            ->assertStatus(400)
            ->assertJsonPath('error', __('messages.oauth.authorization_failed'));

        expect(User::count())->toBe($before);
    })->with([
        'a nonce bound to another state' => [fn (string $state) => ['nonce' => OAuthAppleDriver::nonce('another-state')]],
        'no nonce at all' => [fn (string $state) => []],
        'another audience' => [fn (string $state) => ['nonce' => OAuthAppleDriver::nonce($state), 'aud' => 'com.example.other']],
        'another issuer' => [fn (string $state) => ['nonce' => OAuthAppleDriver::nonce($state), 'iss' => 'https://evil.example']],
        'expired' => [fn (string $state) => ['nonce' => OAuthAppleDriver::nonce($state), 'iat' => now()->subHour()->getTimestamp(), 'exp' => now()->subMinutes(30)->getTimestamp()]],
    ]);

    it('keeps the first touch from the redirect state rather than Apple\'s referrer', function () {
        $first = [
            'landing_page' => '/templates',
            'referrer' => 'https://www.google.co.il/',
            'captured_at' => '2026-10-01T00:00:00Z',
        ];

        $this->withHeader('referer', 'https://appleid.apple.com/');
        AppleSignIn::signIn(connect: ['acquisition' => $first])->assertSuccessful();

        $user = User::whereEmail('dana@example.com')->sole();
        expect($user->first_landing_page)->toBe('/templates')
            ->and($user->first_referrer)->toBe('https://www.google.co.il/')
            ->and($user->acquisition_channel)->toBe('organic');
    });

    /**
     * Mirrors SignupSourceTest: an OAuth sign-up must not pre-answer "how did
     * you hear about us", or /welcome never asks it.
     */
    it('leaves the how-did-you-hear question for /welcome to ask', function () {
        AppleSignIn::signIn()->assertSuccessful();

        $user = User::whereEmail('dana@example.com')->sole();
        expect($user->hear_about_us)->toBeNull();
        $this->actingAs($user)->getJson(route('user.current'))->assertJsonPath('signup_source_recorded', false);
    });
});

describe('the client secret', function () {
    it('is an ES256 JWT from the team, about the Services ID, for Apple, inside six months', function () {
        $this->freezeTime();
        $secret = app(AppleClientSecret::class)->token();

        $header = json_decode(JWT::urlsafeB64Decode(explode('.', $secret)[0]), true);
        $claims = appleClientSecretClaims($secret);

        expect($header)->toMatchArray(['alg' => 'ES256', 'kid' => AppleSignIn::KEY_ID])
            ->and($claims['iss'])->toBe(AppleSignIn::TEAM_ID)
            ->and($claims['sub'])->toBe(AppleSignIn::CLIENT_ID)
            ->and($claims['aud'])->toBe('https://appleid.apple.com')
            ->and($claims['iat'])->toBeLessThanOrEqual(now()->getTimestamp())
            ->and($claims['exp'])->toBeGreaterThan(now()->addHours(12)->getTimestamp())
            ->and($claims['exp'] - $claims['iat'])->toBeLessThanOrEqual(AppleClientSecret::MAX_LIFETIME);
    });

    it('serves the cached secret until it runs low, then signs a new one', function () {
        $secrets = app(AppleClientSecret::class);
        $first = $secrets->token();

        $this->travel(11)->hours();
        expect($secrets->token())->toBe($first);

        $this->travel(2)->hours();
        $renewed = $secrets->token();
        $claims = appleClientSecretClaims($renewed);
        expect($renewed)->not->toBe($first)
            ->and($claims['exp'])->toBeGreaterThan(now()->addHours(12)->getTimestamp());
    });

    it('signs a new secret as soon as a credential changes', function () {
        $first = app(AppleClientSecret::class)->token();

        config(['services.apple.key_id' => 'ROTATED123']);
        $rotated = app(AppleClientSecret::class)->token();

        expect($rotated)->not->toBe($first)
            ->and(json_decode(JWT::urlsafeB64Decode(explode('.', $rotated)[0]), true)['kid'])->toBe('ROTATED123');
    });

    it('reads the .p8 key in whatever shape the environment delivers it', function (Closure $shape) {
        config(['services.apple.signing_key' => $shape(AppleSignIn::signingKey())]);

        $secrets = app(AppleClientSecret::class);
        expect($secrets->configured())->toBeTrue()
            ->and(appleClientSecretClaims($secrets->token())['iss'])->toBe(AppleSignIn::TEAM_ID);
    })->with([
        'PEM with real line breaks' => [fn (string $pem) => $pem],
        'PEM with escaped line breaks' => [fn (string $pem) => str_replace("\n", '\n', $pem)],
        'PEM flattened onto one line' => [fn (string $pem) => str_replace("\n", ' ', $pem)],
        'the PEM base64-encoded' => [fn (string $pem) => base64_encode($pem)],
        'just the base64 body' => [fn (string $pem) => preg_replace('/-----[A-Z ]+-----|\s+/', '', $pem)],
        'a path to the file' => [function (string $pem) {
            $path = tempnam(sys_get_temp_dir(), 'AuthKey_');
            file_put_contents($path, $pem);
            register_shutdown_function(static fn () => is_file($path) && unlink($path));

            return $path;
        }],
    ]);

    it('is not configured without every credential and a usable key', function (array $config) {
        config($config);

        expect(app(AppleClientSecret::class)->configured())->toBeFalse()
            ->and(fn () => app(AppleClientSecret::class)->token())
            ->toThrow(\App\Integrations\OAuth\Apple\AppleSignInNotConfigured::class);
    })->with([
        'no Services ID' => [['services.apple.client_id' => null]],
        'no team ID' => [['services.apple.team_id' => '']],
        'no key ID' => [['services.apple.key_id' => '  ']],
        'no key' => [['services.apple.signing_key' => null]],
        'a key that is not a key' => [['services.apple.signing_key' => 'not-a-key']],
        'a key on the wrong curve' => [['services.apple.signing_key' => (function () {
            openssl_pkey_export(openssl_pkey_new(['private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'secp384r1']), $pem);

            return $pem;
        })()]],
    ]);

    it('names the variable to fix without echoing its value', function () {
        config(['services.apple.signing_key' => 'definitely-not-a-p8-key']);

        try {
            app(AppleClientSecret::class)->token();
            $this->fail('An unusable key must not sign anything.');
        } catch (\App\Integrations\OAuth\Apple\AppleSignInNotConfigured $exception) {
            expect($exception->getMessage())->toContain('APPLE_PRIVATE_KEY')
                ->not->toContain('definitely-not-a-p8-key');
        }
    });
});

describe('the feature flag', function () {
    /**
     * The button is drawn from this payload, so a wrong answer here is either
     * a button that goes nowhere or a feature that silently never ships.
     */
    it('advertises Apple sign-in only once every credential exists', function () {
        Cache::flush();
        config(['services.apple.signing_key' => null]);

        $this->getJson(route('content.feature-flags'))
            ->assertSuccessful()
            ->assertJsonPath('services.apple.auth', false);

        config(['services.apple.signing_key' => AppleSignIn::signingKey()]);

        $this->getJson(route('content.feature-flags'))
            ->assertSuccessful()
            ->assertJsonPath('services.apple.auth', true);
    });

    it('stays dark on a deployment with no Apple configuration at all', function () {
        Cache::flush();
        config(['services.apple' => [
            'client_id' => null, 'client_secret' => null, 'team_id' => null, 'key_id' => null,
            'signing_key' => null, 'redirect' => AppleSignIn::BRIDGE,
        ]]);

        $this->getJson(route('content.feature-flags'))->assertJsonPath('services.apple.auth', false);
    });

    it('keeps the button hidden while the key does not load', function () {
        Cache::flush();
        config(['services.apple.signing_key' => 'not-a-key']);

        $this->getJson(route('content.feature-flags'))->assertJsonPath('services.apple.auth', false);
    });

    it('lights up Apple sign-in without waiting for the cache to expire', function () {
        Cache::flush();
        config(['services.apple.team_id' => null]);
        $this->getJson(route('content.feature-flags'))->assertJsonPath('services.apple.auth', false);

        config(['services.apple.team_id' => AppleSignIn::TEAM_ID]);
        $this->getJson(route('content.feature-flags'))->assertJsonPath('services.apple.auth', true);
    });

    it('publishes nothing but whether to draw the button', function () {
        Cache::flush();

        $response = $this->getJson(route('content.feature-flags'))->assertSuccessful();

        expect($response->json('services.apple'))->toBe(['auth' => true])
            ->and($response->getContent())
            ->not->toContain(AppleSignIn::CLIENT_ID)
            ->not->toContain(AppleSignIn::TEAM_ID)
            ->not->toContain(AppleSignIn::KEY_ID)
            ->not->toContain('PRIVATE KEY');
    });
});

describe('what the driver vouches for', function () {
    it('reads Apple\'s email_verified claim, as a boolean or a string', function (mixed $claim, bool $verified) {
        expect((new OAuthAppleDriver())->assertsVerifiedEmail(['email_verified' => $claim]))->toBe($verified);
    })->with([
        [true, true],
        ['true', true],
        [false, false],
        ['false', false],
    ]);

    it('vouches for nothing when Apple says nothing', function () {
        expect((new OAuthAppleDriver())->assertsVerifiedEmail([]))->toBeFalse();
    });
});

describe('the provider enum', function () {
    it('stores itself as "apple"', function () {
        expect(OAuthProviderService::Apple->getDatabaseProvider())->toBe('apple');
    });

    it('has a brand name fit to show a user', function () {
        expect(OAuthProviderService::Apple->displayName())->toBe('Apple');
    });

    it('is sign-in only', function () {
        expect(OAuthProviderService::Apple->supportsIntent('auth'))->toBeTrue()
            ->and(OAuthProviderService::Apple->supportsIntent('integration'))->toBeFalse()
            ->and(OAuthProviderService::Apple->supportsIntent('forms_import'))->toBeFalse();
    });
});
