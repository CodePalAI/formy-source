<?php

namespace App\Service\Morning;

use App\Models\Morning\MorningConnection;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * Exchanges a connection's API key for a short-lived Morning bearer token.
 *
 * Morning's documented authentication is OAuth 2.0 client credentials against
 * their IdP: `POST /idp/v1/oauth/token` with `grant_type`, `client_id` and
 * `client_secret`, answering `{accessToken, tokenType, expiresAt}`. The IdP
 * lives on a different host from the resource API — see `config/morning.php`.
 *
 * Tokens are cached, never persisted: they are always re-derivable from the
 * encrypted credentials, so storing them would only widen the blast radius of
 * a database leak. The cache key includes `credential_version`, which is what
 * makes a rotation take effect immediately instead of after the old token
 * happens to expire.
 *
 * The cache lifetime is taken from the provider's own `expiresAt` rather than
 * from a fixed guess, minus a margin, and capped by config. A token cached
 * for longer than it lives is a 401 in the middle of a document create, which
 * is the one place an avoidable failure is expensive.
 */
class MorningTokenProvider
{
    public function token(MorningConnection $connection, bool $forceRefresh = false): string
    {
        $key = $this->cacheKey($connection);

        // A forced refresh asks Morning whether the key still works, so it
        // never reads the cache: a token another request put back between the
        // forget and a read could have been minted before the key was removed
        // inside Morning, and would answer "still works" for a dead key.
        if ($forceRefresh) {
            Cache::forget($key);
        } else {
            $cached = Cache::get($key);
            if (is_string($cached) && $cached !== '') {
                return $cached;
            }
        }

        [$token, $ttl] = $this->requestToken($connection);

        // A token already inside its expiry margin is still usable for the
        // call about to be made, but must not be handed to a later one.
        if ($ttl > 0) {
            Cache::put($key, $token, $ttl);
        }

        return $token;
    }

    public function forget(MorningConnection $connection): void
    {
        Cache::forget($this->cacheKey($connection));
    }

    /**
     * Scoped by connection *and* credential version so a rotated key can never
     * be served a token minted from the previous secret.
     */
    public function cacheKey(MorningConnection $connection): string
    {
        return sprintf(
            'morning:token:%d:%d',
            $connection->id,
            (int) ($connection->credential_version ?: 1),
        );
    }

    /**
     * @return array{0: string, 1: int} the token and how long it may be cached
     */
    private function requestToken(MorningConnection $connection): array
    {
        $environment = MorningEnvironment::for($connection);

        $keyId = $connection->api_key_id;
        $secret = $connection->api_key_secret;

        if (!is_string($keyId) || $keyId === '' || !is_string($secret) || $secret === '') {
            throw $this->credentialRejected($connection, MorningApiException::failedSafe(
                'missing_credentials',
                trans('messages.morning.missing_credentials'),
                context: ['connection_id' => $connection->id],
            ));
        }

        try {
            $response = Http::asJson()
                ->acceptJson()
                ->connectTimeout((int) config('morning.timeouts.connect', 10))
                ->timeout((int) config('morning.timeouts.request', 30))
                ->post($environment->tokenUrl, [
                    'grant_type' => 'client_credentials',
                    'client_id' => $keyId,
                    'client_secret' => $secret,
                ]);
        } catch (ConnectionException $e) {
            // Token exchange creates nothing, so a transport failure here is
            // unambiguously safe to retry.
            throw MorningApiException::retryable(
                'token_transport_failure',
                trans('messages.morning.token_transport_failure'),
                context: ['connection_id' => $connection->id],
                previous: $e,
            );
        }

        // `invalid_client`: the key Morning issued to Formy is gone or the
        // account is blocked — for a connection made by approval, that is
        // what removing Formy inside Morning looks like from here.
        if (($response->status() === 401 || $response->status() === 403)
            && $this->oauthError($response) === 'invalid_client') {
            $this->logFailure($connection, 'partner_cancelled', $response->status(), $response->json('error'));

            throw $this->credentialRejected($connection, MorningApiException::failedSafe(
                'partner_cancelled',
                trans('messages.morning.partner_cancelled'),
                status: $response->status(),
                context: ['connection_id' => $connection->id, 'provider_error' => $this->oauthError($response)],
            ));
        }

        // A 401/403 that is not an OAuth answer at all — a proxy or firewall
        // in front of Morning — says nothing about the key. Token calls
        // create nothing, so it is safe to try again; it must not mark a
        // working connection as cancelled.
        if (($response->status() === 401 || $response->status() === 403) && $this->oauthError($response) === null) {
            throw MorningApiException::retryable(
                'token_temporary_failure',
                trans('messages.morning.token_temporary_failure'),
                status: $response->status(),
                context: ['connection_id' => $connection->id],
            );
        }

        if ($response->status() === 429 || $response->serverError()) {
            throw MorningApiException::retryable(
                'token_temporary_failure',
                trans('messages.morning.token_temporary_failure'),
                status: $response->status(),
                context: ['connection_id' => $connection->id],
            );
        }

        if (!$response->successful()) {
            // The OAuth 400s — `invalid_grant` (the key's privilege expired,
            // was revoked, or is still pending) and `unauthorized_client` (no
            // active subscription) — are all states a human must fix at
            // Morning. Retrying cannot resolve any of them.
            //
            // They need *different* fixes, though, so they do not share a
            // message: one is "connect again", the other is "renew your
            // Morning subscription". Collapsing them into one line leaves a
            // non-technical owner with nothing to act on.
            [$code, $messageKey] = $this->rejection($this->oauthError($response));

            $this->logFailure($connection, $code, $response->status(), $response->json('error'));

            $exception = MorningApiException::failedSafe(
                $code,
                trans($messageKey),
                status: $response->status(),
                context: ['connection_id' => $connection->id, 'provider_error' => $this->oauthError($response)],
            );

            throw in_array($code, MorningConnectionHealth::CREDENTIAL_REJECTIONS, true)
                ? $this->credentialRejected($connection, $exception)
                : $exception;
        }

        $token = $response->json('accessToken');

        if (!is_string($token) || $token === '') {
            // A 2xx we cannot read is still a failed *token* call, and token
            // calls create nothing — so this is safe, not uncertain.
            throw MorningApiException::failedSafe(
                'token_malformed',
                trans('messages.morning.token_malformed'),
                status: $response->status(),
                context: ['connection_id' => $connection->id],
            );
        }

        return [$token, $this->cacheLifetime($response->json('expiresAt'))];
    }

    /**
     * How long this token may be reused.
     *
     * `expiresAt` is a Unix timestamp, so the remaining life is what matters,
     * not the nominal hour. A missing or unreadable value falls back to the
     * configured ceiling — the provider documents an hour, and the margin
     * below keeps that safe.
     */
    private function cacheLifetime(mixed $expiresAt): int
    {
        $ceiling = (int) config('morning.token_ttl_seconds', 3000);
        $margin = (int) config('morning.token_expiry_margin_seconds', 60);

        if (!is_numeric($expiresAt)) {
            return $ceiling;
        }

        $remaining = (int) $expiresAt - now()->getTimestamp() - $margin;

        return max(0, min($ceiling, $remaining));
    }

    /**
     * Turn the provider's RFC 6749 error code into something the person
     * holding the account can act on.
     *
     * Morning documents exactly two rejections a customer can fix, and the
     * fixes have nothing in common: `unauthorized_client` means there is no
     * active Morning subscription (renew it, then check again), while
     * `invalid_grant` means the key Morning issued to Formy is expired,
     * revoked or still pending (connect again). Telling someone in the first
     * case to reconnect sends them through an approval that cannot help.
     *
     * Anything else is our bug (`invalid_request`, `unsupported_grant_type`
     * mean we sent a malformed body) or something new. Those keep the generic
     * line, because there is no true instruction to give: the provider error
     * is preserved in the log and the exception context either way.
     */
    private function rejection(?string $oauthError): array
    {
        return match ($oauthError) {
            'unauthorized_client' => ['subscription_inactive', 'messages.morning.subscription_inactive'],
            'invalid_grant' => ['partner_inactive', 'messages.morning.partner_inactive'],
            default => ['token_rejected', 'messages.morning.token_rejected'],
        };
    }

    /**
     * Stop treating the connection as usable and drop its cached token, so
     * the next submission fails fast with "reconnect" instead of each one
     * paying for its own refused token exchange.
     */
    private function credentialRejected(MorningConnection $connection, MorningApiException $e): MorningApiException
    {
        $this->forget($connection);
        app(MorningConnectionHealth::class)->rejected($connection, $e);

        return $e;
    }

    /**
     * The RFC 6749 `error` code, bounded. Recorded so an admin is told
     * *which* credential problem they have — a revoked key and an expired
     * subscription need different phone calls.
     */
    private function oauthError(Response $response): ?string
    {
        $error = $response->json('error');

        return is_string($error) && $error !== '' ? mb_substr($error, 0, 60) : null;
    }

    /**
     * Log the fact of a credential failure, never the credential. Connection
     * id plus environment is enough to act on; the key id is a secret.
     */
    private function logFailure(
        MorningConnection $connection,
        string $code,
        int $status,
        mixed $providerError = null,
    ): void {
        Log::warning('morning.token.failed', [
            'code' => $code,
            'status' => $status,
            'provider_error' => is_string($providerError) ? mb_substr($providerError, 0, 60) : null,
            'connection_id' => $connection->id,
            'environment' => $connection->environment,
            'credential_version' => $connection->credential_version,
        ]);
    }
}
