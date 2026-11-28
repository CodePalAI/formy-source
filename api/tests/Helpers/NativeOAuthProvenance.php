<?php

namespace Tests\Helpers;

use App\Integrations\OAuth\OAuthProviderService as Method;
use App\Http\Controllers\Auth\Traits\ManagesJWT;
use App\Models\User;
use App\Service\Auth\NativeOAuthLoginAttempt;
use App\Service\Auth\NativeOAuthNamespace;
use App\Service\Auth\OAuthAuthenticationProvenance;
use Illuminate\Contracts\Http\Kernel;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Laravel\Socialite\Contracts\Factory;
use Laravel\Socialite\Facades\Socialite;
use Laravel\Socialite\Two\GoogleProvider;
use Laravel\Socialite\Two\User as SocialiteUser;
use Mockery;
use Symfony\Component\HttpFoundation\RedirectResponse;

final class NativeOAuthProvenance
{
    public static function configuration(): array
    {
        return [
            'services.google.client_id' => 'synthetic-native-google-client',
            'services.google.client_secret' => 'synthetic-native-google-secret',
            'services.google.authentication_namespace_revision' => null,
            'services.facebook.client_id' => 'synthetic-native-facebook-client',
            'services.facebook.client_secret' => 'synthetic-native-facebook-secret',
            'services.facebook.authentication_namespace_revision' => null,
            'services.apple.client_id' => 'synthetic-native-apple-client',
            'services.apple.authentication_namespace_revision' => null,
            'formy.actor_provider' => 'auth',
        ];
    }

    public static function enable(string $provider = 'google'): void
    {
        app(NativeOAuthNamespace::class)->change($provider, 0, true);
        config(["services.{$provider}.authentication_namespace_revision" => 1]);
    }

    public static function data(User $user, ?string $subject = null): array
    {
        return [
            'provider_user_id' => $subject ?? 'native-subject-'.$user->id,
            'name' => $user->name,
            'email' => $user->email,
            'email_verified' => true,
            'access_token' => 'synthetic-native-access-canary',
            'refresh_token' => 'synthetic-native-refresh-canary',
            'scopes' => ['openid', 'profile', 'email'],
        ];
    }

    public static function mockGoogle(User $user, ?string $subject = null): void
    {
        $data = self::data($user, $subject);
        $remote = (new SocialiteUser())->setRaw(['email_verified' => true])->map([
            'id' => $data['provider_user_id'], 'name' => $data['name'], 'email' => $data['email'],
        ]);
        $remote->token = $data['access_token'];
        $remote->refreshToken = $data['refresh_token'];
        $remote->approvedScopes = $data['scopes'];
        $driver = Mockery::mock(GoogleProvider::class);
        $driver->shouldReceive('scopes', 'stateless', 'redirectUrl', 'with')->andReturnSelf();
        $driver->shouldReceive('redirect')->andReturn(new RedirectResponse('https://accounts.google.com/o/oauth2/v2/auth'));
        $driver->shouldReceive('user')->andReturn($remote);
        $factory = Mockery::mock(Factory::class);
        $factory->shouldReceive('driver')->with('google')->andReturn($driver);
        Socialite::swap($factory);
    }

    public static function begin(User $user, ?string $subject = null, Method $method = Method::Google): NativeOAuthLoginAttempt
    {
        return app(OAuthAuthenticationProvenance::class)->beginNativeLogin(
            $user,
            $method,
            self::data($user, $subject),
            app(NativeOAuthNamespace::class)->capture($method),
        );
    }

    public static function complete(User $user, NativeOAuthLoginAttempt $attempt): JsonResponse
    {
        return (new class () {
            use ManagesJWT;

            public function complete(User $user, NativeOAuthLoginAttempt $attempt): JsonResponse
            {
                return $this->sendLoginResponse($user, ['method' => 'oauth', 'provider' => $attempt->method->value], [], $attempt);
            }
        })->complete($user, $attempt);
    }

    public static function issueJwt(User $user): array
    {
        return (new class () {
            use ManagesJWT;

            public function mint(User $user): array
            {
                return $this->issueJwt($user);
            }
        })->mint($user);
    }

    public static function verifyMfa(array $pending, string $token, string $code): array
    {
        Cache::put('2fa_pending:'.$token, $pending, now()->addMinutes(10));
        McpOAuth::resetAuth();
        $request = Request::create('/auth/two-factor/verify', 'POST', [], [], [], [
            'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
        ], json_encode(['pending_auth_token' => $token, 'code' => $code], JSON_THROW_ON_ERROR));
        $kernel = app(Kernel::class);
        $response = $kernel->handle($request);
        $kernel->terminate($request, $response);

        return ['status' => $response->getStatusCode(), 'body' => json_decode($response->getContent(), true, 32, JSON_THROW_ON_ERROR)];
    }
}
