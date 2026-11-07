<?php

namespace App\Http\Controllers\Auth\Traits;

use App\Models\User;
use App\Service\Auth\NativeOAuthLoginAttempt;
use App\Service\Auth\OAuthAuthenticationProvenance;
use App\Service\Auth\TwoFactorAuthService;
use Illuminate\Auth\Events\Login;
use Illuminate\Http\JsonResponse;

trait ManagesJWT
{
    /**
     * Send the response after the user was authenticated.
     * Automatically handles blocked user check and 2FA verification.
     *
     * @param User $user The authenticated user
     * @param array $context Additional context (method, remember, etc.) for 2FA
     * @param array $additionalData Additional data to include in response
     * @return JsonResponse
     */
    protected function sendLoginResponse(
        User $user,
        array $context = [],
        array $additionalData = [],
        ?NativeOAuthLoginAttempt $nativeAttempt = null,
    ): JsonResponse {
        // Check if user is blocked
        if ($user->is_blocked) {
            // Clear any authentication before throwing exception
            // Wrap in try-catch because logout may fail if user isn't authenticated
            try {
                auth('api')->logout();
            } catch (\Exception $e) {
                // Ignore logout errors - user may not be authenticated yet
            }

            throw new \Symfony\Component\HttpKernel\Exception\HttpException(
                403,
                __('messages.middleware.account_blocked')
            );
        }

        if ($nativeAttempt !== null) {
            try {
                $completed = app(OAuthAuthenticationProvenance::class)->startLogin(
                    $nativeAttempt,
                    $context,
                    fn (User $actor): array => $this->issueJwt($actor, (bool) ($context['remember'] ?? false)),
                );
            } catch (\Throwable $exception) {
                auth('api')->forgetUser();
                auth('api')->unsetToken();
                throw $exception;
            }
            $completed['user']->new_user = $user->new_user ?? false;
            $user = $completed['user'];
            if ($completed['pending_token'] !== null) {
                $this->clearLoginForMfa();

                return $this->pendingLoginResponse($user, $completed['pending_token'], $additionalData);
            }
            $tokenData = $completed['token_data'];
        } else {
            $twoFactorService = app(TwoFactorAuthService::class);
            if ($twoFactorService->requiresVerification($user)) {
                $this->clearLoginForMfa();
                $pendingToken = $twoFactorService->storePendingAuth($user, $context);

                return $this->pendingLoginResponse($user, $pendingToken, $additionalData);
            }
            $tokenData = $this->issueJwt($user, (bool) ($context['remember'] ?? false));
        }

        // Laravel's SessionGuard fires this for you; the JWT guard does not, so
        // without this line nothing in the application ever learns that someone
        // signed in — the audit log's auth category would be permanently empty
        // and any future listener (alerting, last-seen, welcome flows) would be
        // just as blind. Fired here rather than in issueJwt() because that is
        // also the token-refresh path, and a refresh is not a sign-in.
        event(new Login('api', $user, (bool) ($context['remember'] ?? false)));
        $isNewUser = (bool) ($user->new_user ?? false);
        $marketingEvent = $isNewUser ? [
            'marketing_event' => [
                'name' => \App\Service\Marketing\MetaConversions::COMPLETE_REGISTRATION,
                'id' => \App\Service\Marketing\MetaConversions::registrationEventId($user->id),
                'data' => [
                    'content_name' => 'Formy account',
                    'status' => 'registered',
                    'registration_method' => (string) ($context['method'] ?? 'oauth'),
                ],
            ],
        ] : [];

        return response()->json(array_merge($tokenData + [
            'new_user' => $isNewUser,
        ], $marketingEvent, $additionalData));
    }

    private function clearLoginForMfa(): void
    {
        $guard = auth('api');
        if ($guard->getToken() !== null) {
            $guard->logout();
        } else {
            $guard->forgetUser();
        }
    }

    private function pendingLoginResponse(User $user, string $pendingToken, array $additionalData): JsonResponse
    {
        return response()->json(array_merge([
            'requires_2fa' => true,
            'pending_auth_token' => $pendingToken,
            'user' => $user->only(['id', 'name', 'email']),
        ], $additionalData), 422);
    }

    /**
     * Mint a JWT for the given user.
     *
     * Single place where token lifetime is decided, so login, 2FA verification,
     * registration and refresh all agree. The remember-me intent is written into
     * the token itself (`rmb` claim, see `User::getJWTCustomClaims()`) so a later
     * refresh can keep honouring the extended TTL without asking the user again.
     *
     * @return array{token: string, token_type: string, expires_in: int}
     */
    protected function issueJwt(User $user, bool $remember = false): array
    {
        /** @var \Tymon\JWTAuth\JWTGuard $guard */
        $guard = auth('api');

        if ($remember) {
            $guard->setTTL(config('jwt.remember_ttl'));
        }

        $user->jwtRemember = $remember;
        $token = $guard->login($user);

        return [
            'token' => $token,
            'token_type' => 'bearer',
            'expires_in' => $guard->getPayload()->get('exp') - time(),
        ];
    }
}
