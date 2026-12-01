<?php

namespace Tests\Helpers;

use App\Http\Middleware\Mcp\AuthenticateMcp;
use App\Models\Mcp\McpAccessToken;
use App\Models\Mcp\McpOAuthPrincipal;
use App\Models\Mcp\McpOAuthPolicyState;
use App\Models\User;
use App\Service\Mcp\Auth\McpClientRegistration;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpCredentialValidator;
use App\Service\Mcp\Auth\McpOAuthServer;
use App\Service\Mcp\Auth\McpOAuthPolicyLifecycle;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Auth\McpOperationPolicy;
use App\Service\Mcp\Clients\McpClientBootstrap;
use App\Service\Mcp\Clients\McpClientScopes;
use App\Service\Mcp\Contracts\OperationContract;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Nyholm\Psr7\ServerRequest;
use Tymon\JWTAuth\Facades\JWTAuth;

final class McpOAuth
{
    private static ?array $keys = null;

    public static function resetAuth(): void
    {
        auth('api')->forgetUser();
        auth('api')->unsetToken();
        auth()->forgetGuards();
        JWTAuth::unsetToken();
    }

    public static function configuration(): array
    {
        if (self::$keys === null) {
            $key = openssl_pkey_new(['private_key_bits' => 2048, 'private_key_type' => OPENSSL_KEYTYPE_RSA]);
            openssl_pkey_export($key, $private);
            self::$keys = [$private, openssl_pkey_get_details($key)['key']];
        }
        return [
            'mcp.formy.oauth.enabled' => true,
            'mcp.formy.oauth.issuance_enabled' => true,
            'mcp.authorization_server' => 'https://formy-mcp.example.test',
            'mcp.formy.resource_url' => 'https://formy-mcp.example.test/mcp',
            'mcp.formy.oauth.consent_url' => 'https://formy.example.test/settings/mcp/consent',
            'mcp.formy.oauth.encryption_key' => str_repeat('synthetic-key-', 4),
            'mcp.formy.oauth.private_key' => self::$keys[0],
            'mcp.formy.oauth.public_key' => self::$keys[1],
            'mcp.formy.oauth.registration_profiles' => [
                'synthetic-web' => [
                    'redirect_uris' => ['https://client.example.test/callback'],
                    'application_type' => 'web',
                    'token_endpoint_auth_method' => 'none',
                    'dynamic' => true,
                    'max_clients' => 20,
                ],
                'synthetic-native' => [
                    'redirect_uris' => ['http://127.0.0.1/callback', 'http://[::1]/callback'],
                    'application_type' => 'native',
                    'token_endpoint_auth_method' => 'none',
                    'dynamic' => true,
                    'max_clients' => 20,
                ],
                'synthetic-basic' => [
                    'redirect_uris' => ['https://basic.example.test/callback'],
                    'application_type' => 'web',
                    'token_endpoint_auth_method' => 'client_secret_basic',
                    'dynamic' => true,
                    'max_clients' => 20,
                ],
                'synthetic-post' => [
                    'redirect_uris' => ['https://post.example.test/callback'],
                    'application_type' => 'web',
                    'token_endpoint_auth_method' => 'client_secret_post',
                    'dynamic' => true,
                    'max_clients' => 20,
                ],
            ],
        ];
    }

    public static function managedConfiguration(): array
    {
        return [
            'mcp.formy.oauth.registration_profiles' => [],
            'mcp.formy.clients.cache_store' => 'database',
            'mcp.formy.clients.profiles' => [[
                'id' => 'synthetic-managed-web', 'application_type' => 'web',
                'redirect_uris' => ['https://client.example.com/callback'],
                'token_endpoint_auth_method' => 'none', 'dynamic' => true, 'max_clients' => 100,
                'scope_ceiling' => McpClientScopes::known(),
            ]],
        ];
    }

    public static function configure(): void
    {
        config(self::configuration());
        self::initializeAndMount();
    }

    public static function configureManaged(): void
    {
        config([...self::configuration(), ...self::managedConfiguration()]);
        app(McpClientBootstrap::class)->register();
        self::initializeAndMount();
    }

    private static function initializeAndMount(): void
    {
        if (Schema::hasTable('mcp_oauth_policy_state') && ! McpOAuthPolicyState::query()->exists()) {
            app(McpOAuthPolicyLifecycle::class)->initializeEmpty();
        }
        Route::group([], base_path('routes/mcp.php'));
        Route::post('/__tests/mcp-oauth-resource', function (Request $request) {
            $context = McpCredentialContext::fromRequest($request);

            return response()->json([
                'identity' => $context->identifiers(),
                'provider' => $request->user()->getProviderName(),
                'principal_is_guard_user' => $request->user() instanceof McpOAuthPrincipal,
                'authority' => $context->grants()->selection(),
                'token_scopes' => $context->tokenScopes,
            ]);
        })->middleware(AuthenticateMcp::class);
    }

    public static function publishProfiles(): void
    {
        $lifecycle = app(McpOAuthPolicyLifecycle::class);
        $lifecycle->quiesce();
        $lifecycle->publishProfiles();
        $lifecycle->activate();
    }

    public static function client(array $overrides = [], bool $dynamic = false): array
    {
        return app(McpClientRegistration::class)->register([
            'client_name' => 'Synthetic client',
            'redirect_uris' => ['https://client.example.test/callback'],
            'token_endpoint_auth_method' => 'none',
            'application_type' => 'web',
            'grant_types' => ['authorization_code', 'refresh_token'],
            'response_types' => ['code'],
            ...$overrides,
        ], dynamic: $dynamic);
    }

    public static function managedClient(): array
    {
        return self::client(['redirect_uris' => ['https://client.example.com/callback']], dynamic: true);
    }

    public static function login(?User $user = null): array
    {
        $user ??= test()->createUser();
        self::resetAuth();
        test()->withHeader('Authorization', '');
        $response = test()->postJson('/login', ['email' => $user->email, 'password' => 'Abcd@1234']);
        $response->assertOk();

        return [$user, $response->json('token')];
    }

    public static function browser(string $token, string $method, string $path, array $body = [], array $headers = [])
    {
        self::resetAuth();

        return test()->json($method, $path, $body, [
            'Authorization' => 'Bearer '.$token,
            'Origin' => 'https://formy.example.test',
            ...$headers,
        ]);
    }

    public static function begin(array $client, array $changes = []): array
    {
        $verifier = Str::random(64);
        $params = [
            'client_id' => $client['client_id'],
            'redirect_uri' => $client['redirect_uris'][0],
            'response_type' => 'code',
            'scope' => 'mcp:use account.read',
            'state' => Str::random(40),
            'resource' => config('mcp.formy.resource_url'),
            'code_challenge' => rtrim(strtr(base64_encode(hash('sha256', $verifier, true)), '+/', '-_'), '='),
            'code_challenge_method' => 'S256',
            ...$changes,
        ];
        self::resetAuth();
        $response = test()->get('/mcp/oauth/authorize?'.http_build_query($params), ['Authorization' => '']);
        $response->assertRedirect();
        parse_str(parse_url($response->headers->get('Location'), PHP_URL_QUERY), $query);
        parse_str(parse_url($response->headers->get('Location'), PHP_URL_FRAGMENT), $fragment);

        return [
            'request_id' => $query['request_id'],
            'handoff' => $fragment['handoff'],
            'verifier' => $verifier,
            'params' => $params,
        ];
    }

    public static function code(array $client, string $browserToken, array $selection = [], array $params = [], array $replacement = []): array
    {
        $request = self::begin($client, $params);
        $bound = self::browser($browserToken, 'POST', '/mcp/consent-requests/'.$request['request_id'].'/bind', [
            'handoff' => $request['handoff'],
        ])->assertOk()->json();
        $decision = self::browser($browserToken, 'POST', '/mcp/consent-requests/'.$request['request_id'].'/decision', [
            'decision' => 'approve',
            'decision_token' => $bound['decision_token'],
            'authority' => $selection ?: ['account_grants' => ['account.read'], 'workspaces' => []],
            ...$replacement,
        ])->assertOk()->json();
        parse_str(parse_url($decision['redirect_url'], PHP_URL_QUERY), $query);
        expect($query['state'])->toBe($request['params']['state'])
            ->and($query['iss'])->toBe(config('mcp.authorization_server'));

        return [...$request, 'code' => $query['code'], 'connection_id' => $decision['connection_id'], 'decision' => $decision];
    }

    public static function formPost(string $path, array $body, array $headers = [])
    {
        self::resetAuth();
        $server = [
            'CONTENT_TYPE' => 'application/x-www-form-urlencoded',
            'HTTP_ACCEPT' => 'application/json',
            'HTTP_AUTHORIZATION' => '',
        ];
        foreach ($headers as $name => $value) {
            $server['HTTP_'.strtoupper(str_replace('-', '_', $name))] = $value;
        }
        test()->withHeader('Authorization', '');

        return test()->call('POST', $path, $body, [], [], $server, http_build_query($body));
    }

    public static function exchange(array $client, array $code, array $changes = [], array $headers = [])
    {
        return self::formPost('/mcp/oauth/token', [
            'grant_type' => 'authorization_code',
            'client_id' => $client['client_id'],
            'redirect_uri' => $code['params']['redirect_uri'],
            'resource' => config('mcp.formy.resource_url'),
            'code' => $code['code'],
            'code_verifier' => $code['verifier'],
            ...$changes,
        ], $headers);
    }

    public static function tokens(array $client, string $browserToken, array $selection = [], array $params = []): array
    {
        $code = self::code($client, $browserToken, $selection, $params);
        $tokens = self::exchange($client, $code)->assertOk()->json();

        return [...$tokens, 'connection_id' => $code['connection_id']];
    }

    public static function resource(string $token)
    {
        self::resetAuth();

        return test()->postJson('/__tests/mcp-oauth-resource', [], ['Authorization' => 'Bearer '.$token]);
    }

    public static function refresh(array $client, string $refresh, array $changes = [])
    {
        return self::formPost('/mcp/oauth/token', [
            'grant_type' => 'refresh_token',
            'client_id' => $client['client_id'],
            'resource' => config('mcp.formy.resource_url'),
            'refresh_token' => $refresh,
            ...$changes,
        ]);
    }

    public static function context(string $token): McpCredentialContext
    {
        $validated = app(McpOAuthServer::class)->resource()->validateAuthenticatedRequest(
            new ServerRequest('POST', config('mcp.formy.resource_url'), ['Authorization' => 'Bearer '.$token])
        );

        return app(McpCredentialValidator::class)->validatedRequest($validated);
    }

    public static function access(string $token): McpAccessToken
    {
        return McpAccessToken::query()->findOrFail(self::context($token)->tokenId);
    }

    public static function policy(string $operationId, Closure $authorize): void
    {
        app(McpOperationPolicies::class)->register($operationId, new class ($authorize) implements McpOperationPolicy {
            public function __construct(private Closure $authorize)
            {
            }

            public function authorize(\App\Service\Mcp\Auth\McpPolicyContext $credential, OperationContract $operation, array $arguments): McpOperationAuthorization
            {
                if (! $credential instanceof McpCredentialContext) {
                    throw new \App\Service\Mcp\Auth\McpOAuthException('access_denied', 403);
                }
                return ($this->authorize)($credential, $operation, $arguments);
            }
        });
    }
}
