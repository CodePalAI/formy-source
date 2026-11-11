<?php

namespace Tests\Helpers;

use App\Models\Mcp\McpAccessToken;
use App\Models\Mcp\McpOAuthClient;
use App\Models\Mcp\McpOAuthPolicyState;
use App\Providers\McpServiceProvider;
use App\Service\Mcp\Auth\McpOAuthPolicy;
use App\Service\Mcp\Auth\McpOAuthPolicyLifecycle;
use App\Service\Mcp\Clients\McpClientIdentifiers;
use Illuminate\Contracts\Console\Kernel;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Bootstrap\LoadConfiguration;
use Illuminate\Foundation\Bootstrap\RegisterProviders;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use PHPUnit\Framework\Assert;
use RuntimeException;

final class McpManagedInstallation
{
    public static function boot(array $overrides = [], bool $fakeQueue = false, ?Application $app = null): Application
    {
        $app ??= McpPostgresHarness::application();
        if ($app->isBooted() || $app->getProvider(McpServiceProvider::class) !== null) {
            throw new RuntimeException('Managed installation qualification requires an unbooted first-provider application.');
        }
        $app->afterBootstrapping(LoadConfiguration::class, static function () use ($overrides): void {
            config([...McpOAuth::configuration(), ...McpOAuth::managedConfiguration(), ...$overrides]);
        });
        $app->afterBootstrapping(RegisterProviders::class, static function () use ($fakeQueue): void {
            Http::preventStrayRequests();
            Http::fake(static fn () => throw new RuntimeException('External HTTP is forbidden in managed installation qualification.'));
            Mail::fake();
            if ($fakeQueue) {
                Queue::fake();
            }
        });
        $app->make(Kernel::class)->bootstrap();
        McpPostgresHarness::assertConnection();

        return $app;
    }

    public static function initializePolicy(): void
    {
        if (McpOAuthPolicyState::query()->exists()) {
            app(McpOAuthPolicy::class)->assertActive();
        } else {
            app(McpOAuthPolicyLifecycle::class)->initializeEmpty();
        }
    }

    public static function assertToken(array $client, array $tokens, string $profile): void
    {
        [$header, $claims] = McpTokenClaims::decode($tokens['access_token']);
        ksort($header);
        Assert::assertSame(['alg' => 'RS256', 'typ' => 'at+jwt'], $header);
        $keys = array_keys($claims);
        sort($keys);
        Assert::assertSame(['aud', 'client_id', 'exp', 'iat', 'iss', 'jti', 'nbf', 'scope', 'sub'], $keys);
        Assert::assertSame(config('mcp.formy.resource_url'), $claims['aud']);
        Assert::assertSame(config('mcp.authorization_server'), $claims['iss']);
        Assert::assertSame($client['client_id'], $claims['client_id']);
        Assert::assertSame($tokens['scope'], $claims['scope']);
        Assert::assertMatchesRegularExpression('/\A[a-f0-9]{80}\z/', $claims['jti']);
        foreach (['iat', 'nbf', 'exp'] as $name) {
            Assert::assertIsInt($claims[$name]);
            Assert::assertGreaterThanOrEqual(0, $claims[$name]);
            Assert::assertLessThanOrEqual(9007199254740991, $claims[$name]);
        }
        Assert::assertGreaterThanOrEqual($claims['iat'], $claims['nbf']);
        Assert::assertGreaterThan($claims['nbf'], $claims['exp']);
        $access = McpAccessToken::query()->findOrFail($claims['jti']);
        Assert::assertSame($access->user_id, $claims['sub']);
        Assert::assertSame(implode(' ', $access->scopes), $claims['scope']);
        $registered = McpOAuthClient::query()->findOrFail($access->client_id);
        $binding = app(McpClientIdentifiers::class)->binding($registered);
        Assert::assertSame($profile, $registered->registration_profile);
        Assert::assertSame('dynamic', $binding->registrationMode);
        Assert::assertSame($client['client_id'], $binding->protocolId);
        Assert::assertSame($registered->id, $binding->clientId);
        Assert::assertIsInt($binding->metadataVersion);
        Assert::assertGreaterThan(0, $binding->metadataVersion);
        Assert::assertMatchesRegularExpression('/\A[a-f0-9]{64}\z/', $binding->metadataFingerprint);
        Assert::assertMatchesRegularExpression('/\A[a-f0-9]{64}\z/', $binding->profileFingerprint);
    }
}
