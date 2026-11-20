<?php

namespace Tests\Helpers;

use App\Integrations\OAuth\Drivers\OAuthAppleDriver;
use Firebase\JWT\JWT;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use GuzzleHttp\Psr7\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Testing\TestResponse;
use Laravel\Socialite\Facades\Socialite;
use Psr\Http\Message\RequestInterface;

/**
 * Sign in with Apple against a stand-in for appleid.apple.com.
 *
 * Nothing inside Formy or the provider package is mocked. The token exchange
 * runs through the real AppleProvider over a Guzzle mock handler; the identity
 * token is RS256-signed with a throwaway key whose JWKS is primed into the
 * package's own cache; the client secret is signed from a throwaway P-256 key.
 * So the nonce binding, the audience check, the client secret and the bridge
 * are exercised as production runs them.
 */
final class AppleSignIn
{
    public const CLIENT_ID = 'il.co.formy.test-signin';
    public const TEAM_ID = 'TEAMID1234';
    public const KEY_ID = 'KEYID12345';
    public const FRONT = 'https://formy.test';
    public const BRIDGE = self::FRONT . '/api/oauth/apple/bridge';
    public const CODE = 'c0ffee.0.apple-authorization-code';
    public const SUBJECT = '001234.0123456789abcdef0123456789abcdef.1234';

    private const IDENTITY_KID = 'apple-test-identity-key';

    private static ?array $keys = null;

    /** @var array<int, array{request: RequestInterface}> */
    public static array $exchanges = [];

    public static function configure(array $overrides = []): void
    {
        config([
            'app.front_url' => self::FRONT,
            'services.apple.client_id' => self::CLIENT_ID,
            'services.apple.team_id' => self::TEAM_ID,
            'services.apple.key_id' => self::KEY_ID,
            'services.apple.signing_key' => self::signingKey(),
            'services.apple.redirect' => self::BRIDGE,
            ...$overrides,
        ]);
        Socialite::forgetDrivers();
    }

    public static function signingKey(): string
    {
        return self::keys()['signing']['private'];
    }

    public static function signingPublicKey(): string
    {
        return self::keys()['signing']['public'];
    }

    /**
     * Answer the next token exchange as Apple would, with an identity token
     * carrying these claims over the defaults, and record what was sent.
     */
    public static function answerTokenExchange(array $claims = []): void
    {
        self::$exchanges = [];
        $stack = HandlerStack::create(new MockHandler([
            new Response(200, ['Content-Type' => 'application/json'], json_encode([
                'access_token' => 'apple-access-token',
                'token_type' => 'Bearer',
                'expires_in' => 3600,
                'refresh_token' => 'apple-refresh-token',
                'id_token' => self::identityToken($claims),
            ], JSON_THROW_ON_ERROR)),
        ]));
        $stack->push(Middleware::history(self::$exchanges));
        config(['services.apple.guzzle' => ['handler' => $stack]]);
        Cache::put('socialite:Apple-JWKSet', self::jwks(), 300);
        // The manager keeps built providers, with the request and the options
        // they were built from; the next request must build its own.
        Socialite::forgetDrivers();
    }

    /**
     * Claims set to null are left out of the token.
     */
    public static function identityToken(array $claims = []): string
    {
        $now = now()->getTimestamp();

        return JWT::encode(array_filter([
            'iss' => 'https://appleid.apple.com',
            'aud' => self::CLIENT_ID,
            'exp' => $now + 600,
            'iat' => $now,
            'sub' => self::SUBJECT,
            'email' => 'dana@example.com',
            'email_verified' => 'true',
            'is_private_email' => 'false',
            'auth_time' => $now,
            'nonce_supported' => true,
            ...$claims,
        ], fn ($value) => $value !== null), self::keys()['identity']['private'], 'RS256', self::IDENTITY_KID);
    }

    /**
     * Start an Apple sign-in the way the button does.
     */
    public static function connect(array $payload = []): string
    {
        return OAuthBrowser::keep(test()->postJson('/oauth/connect/apple', ['intent' => 'auth', ...$payload])->assertOk())
            ->json('state');
    }

    /**
     * Apple's form_post to the bridge. `user` is the first-authorization
     * object, posted as the JSON string Apple sends.
     */
    public static function bridge(string $state, ?array $user = null, array $extra = []): TestResponse
    {
        return test()->post('/oauth/apple/bridge', array_filter([
            'state' => $state,
            'code' => self::CODE,
            // Apple posts one; the bridge has no use for it.
            'id_token' => 'front-channel-identity-token',
            'user' => $user === null ? null : json_encode($user, JSON_THROW_ON_ERROR),
            ...$extra,
        ], fn ($value) => $value !== null));
    }

    /**
     * @return array<string, string> The query of the bridge's redirect.
     */
    public static function forwarded(TestResponse $bridge): array
    {
        $bridge->assertStatus(303);
        $query = [];
        parse_str((string) parse_url((string) $bridge->headers->get('Location'), PHP_URL_QUERY), $query);

        return $query;
    }

    /**
     * Connect, come back through the bridge and finish on oauth.callback, as
     * the popup does.
     */
    public static function signIn(array $claims = [], ?array $user = null, array $connect = []): TestResponse
    {
        $state = self::connect($connect);
        self::answerTokenExchange(['nonce' => OAuthAppleDriver::nonce($state), ...$claims]);
        $query = self::forwarded(self::bridge($state, $user));

        return test()->postJson('/oauth/apple/callback', ['code' => $query['code'], 'state' => $query['state']]);
    }

    /**
     * @return array<string, string> The form the last token exchange posted to Apple.
     */
    public static function exchangedForm(): array
    {
        expect(self::$exchanges)->toHaveCount(1);
        $form = [];
        parse_str((string) self::$exchanges[0]['request']->getBody(), $form);

        return $form;
    }

    private static function keys(): array
    {
        return self::$keys ??= [
            'signing' => self::pair(['private_key_type' => OPENSSL_KEYTYPE_EC, 'curve_name' => 'prime256v1']),
            'identity' => self::pair(['private_key_type' => OPENSSL_KEYTYPE_RSA, 'private_key_bits' => 2048]),
        ];
    }

    private static function pair(array $options): array
    {
        $key = openssl_pkey_new($options);
        openssl_pkey_export($key, $private);
        $details = openssl_pkey_get_details($key);

        return ['private' => $private, 'public' => $details['key'], 'details' => $details];
    }

    private static function jwks(): array
    {
        $rsa = self::keys()['identity']['details']['rsa'];

        return ['keys' => [[
            'kty' => 'RSA',
            'kid' => self::IDENTITY_KID,
            'use' => 'sig',
            'alg' => 'RS256',
            'n' => JWT::urlsafeB64Encode($rsa['n']),
            'e' => JWT::urlsafeB64Encode($rsa['e']),
        ]]];
    }
}
