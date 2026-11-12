<?php

namespace App\Service\Morning;

use App\Models\Morning\MorningConnection;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * The single place Formy talks to Morning.
 *
 * Everything above this class works in terms of {@see MorningOutcome} rather
 * than HTTP statuses, because the safety of a failure depends on what the
 * call would have created, not on its status code. That distinction is
 * encoded in one flag: `$createsDocument`.
 *
 * A read that times out is retryable. A *document create* that times out is
 * not — Morning offers no request idempotency key, so the request may well
 * have succeeded on their side. Retrying it would risk a second tax document
 * that nobody can delete. Those calls fail as UNCERTAIN and are handed to
 * reconciliation-by-reference instead.
 */
class MorningClient
{
    /**
     * Morning error codes (Errors section of the spec) whose fix is in the
     * owner's Morning account rather than in Formy's configuration.
     */
    private const ACTIONABLE_REJECTIONS = [
        1006 => 'subscription_renewal',
        1015 => 'account_debt',
        1012 => 'plan_too_low',
        1003 => 'no_active_business',
        1112 => 'monthly_document_limit',
        2700 => 'key_invalid',
        2701 => 'key_state_invalid',
        2702 => 'key_extra_authentication',
    ];

    public function __construct(
        private readonly MorningTokenProvider $tokens = new MorningTokenProvider(),
    ) {
    }

    /**
     * Read-only call. Safe to retry on transport failure.
     *
     * @param array<string, mixed> $query
     * @return array<mixed>
     */
    public function get(MorningConnection $connection, string $path, array $query = []): array
    {
        return $this->send($connection, 'get', $path, $query, createsDocument: false);
    }

    /**
     * POST that creates nothing durable — searches (Morning models these as
     * POST bodies), previews, verification pings. Safe to retry.
     *
     * @param array<string, mixed> $payload
     * @return array<mixed>
     */
    public function postSafe(MorningConnection $connection, string $path, array $payload = []): array
    {
        return $this->send($connection, 'post', $path, $payload, createsDocument: false);
    }

    /**
     * PUT that updates an existing record. Safe to retry: the same body
     * applied twice leaves the same state.
     *
     * @param array<string, mixed> $payload
     * @return array<mixed>
     */
    public function putSafe(MorningConnection $connection, string $path, array $payload = []): array
    {
        return $this->send($connection, 'put', $path, $payload, createsDocument: false);
    }

    /**
     * POST that may create an irreversible document.
     *
     * There is exactly one attempt. Any ambiguity throws UNCERTAIN and the
     * caller must reconcile rather than call this again.
     *
     * @param array<string, mixed> $payload
     * @return array<mixed>
     */
    public function postCreatingDocument(MorningConnection $connection, string $path, array $payload): array
    {
        return $this->send($connection, 'post', $path, $payload, createsDocument: true);
    }

    /**
     * @param array<string, mixed> $payload
     * @return array<mixed>
     */
    private function send(
        MorningConnection $connection,
        string $method,
        string $path,
        array $payload,
        bool $createsDocument,
    ): array {
        $environment = MorningEnvironment::for($connection);
        $url = $environment->url($path);

        $response = $this->attempt($connection, $method, $url, $payload, $createsDocument, retryOnUnauthorized: true);

        return $this->decode($response, $connection, $path, $createsDocument);
    }

    /**
     * @param array<string, mixed> $payload
     */
    private function attempt(
        MorningConnection $connection,
        string $method,
        string $url,
        array $payload,
        bool $createsDocument,
        bool $retryOnUnauthorized,
    ): Response {
        $token = $this->tokens->token($connection);

        try {
            $response = Http::withToken($token)
                ->asJson()
                ->acceptJson()
                ->connectTimeout((int) config('morning.timeouts.connect', 10))
                ->timeout((int) config('morning.timeouts.request', 30))
                ->{$method}($url, $payload);
        } catch (ConnectionException $e) {
            throw $this->transportFailure($connection, $url, $createsDocument, $e);
        }

        // A cached token can expire between the cache read and the request.
        // Re-minting and retrying is only safe when the provider tells us the
        // request was rejected outright — which a 401 does, since an
        // unauthenticated request cannot have created a document.
        if ($response->status() === 401 && $retryOnUnauthorized) {
            $this->tokens->forget($connection);

            return $this->attempt($connection, $method, $url, $payload, $createsDocument, retryOnUnauthorized: false);
        }

        return $this->classify($response, $connection, $url, $createsDocument);
    }

    private function transportFailure(
        MorningConnection $connection,
        string $url,
        bool $createsDocument,
        ConnectionException $previous,
    ): MorningApiException {
        $context = [
            'connection_id' => $connection->id,
            'environment' => $connection->environment,
            'path' => $this->safePath($url),
        ];

        if (!$createsDocument) {
            return MorningApiException::retryable(
                'transport_failure',
                trans('messages.morning.transport_failure'),
                context: $context,
                previous: $previous,
            );
        }

        // The request may have been fully delivered before the socket died.
        Log::error('morning.document.uncertain', $context + ['reason' => 'transport_failure']);

        return MorningApiException::uncertain(
            'transport_failure_after_send',
            trans('messages.morning.uncertain_outcome'),
            context: $context,
            previous: $previous,
        );
    }

    private function classify(
        Response $response,
        MorningConnection $connection,
        string $url,
        bool $createsDocument,
    ): Response {
        if ($response->successful()) {
            return $response;
        }

        $status = $response->status();
        $context = [
            'connection_id' => $connection->id,
            'environment' => $connection->environment,
            'path' => $this->safePath($url),
            'status' => $status,
        ];

        if ($status === 401 || $status === 403) {
            Log::warning('morning.request.unauthorized', $context);

            throw MorningApiException::failedSafe(
                'unauthorized',
                trans('messages.morning.unauthorized'),
                status: $status,
                context: $context,
            );
        }

        if ($status === 429) {
            // Rate limiting is the one 4xx that means "not processed", so it
            // is safe even for a create.
            throw MorningApiException::retryable(
                'rate_limited',
                trans('messages.morning.rate_limited'),
                status: $status,
                context: $context + ['retry_after' => $response->header('Retry-After') ?: null],
            );
        }

        if ($response->clientError()) {
            // A validation rejection is definitive: Morning parsed the request
            // and refused it, so nothing was created. The refusals an owner
            // has to act on outside Formy get their own code and next step;
            // anything else keeps Morning's own (Hebrew) message.
            $providerCode = $this->providerCode($response);
            $known = self::ACTIONABLE_REJECTIONS[(int) $providerCode] ?? null;

            $exception = MorningApiException::failedSafe(
                $known ?? 'rejected',
                $known !== null
                    ? trans('messages.morning.provider.' . $known)
                    : ($this->providerMessage($response) ?? trans('messages.morning.rejected')),
                status: $status,
                context: $context + ['provider_code' => $providerCode],
            );

            // A key Morning will no longer accept stops every submission, not
            // just this one: mark the connection so the next ones fail fast
            // and the owner is shown "connect again".
            if ($known !== null && in_array($known, MorningConnectionHealth::KEY_REJECTIONS, true)) {
                app(MorningConnectionHealth::class)->rejected($connection, $exception);
            }

            throw $exception;
        }

        if (!$createsDocument) {
            throw MorningApiException::retryable(
                'server_error',
                trans('messages.morning.server_error'),
                status: $status,
                context: $context,
            );
        }

        // 5xx on a create: Morning may have committed the document before
        // failing to answer. Not retryable.
        Log::error('morning.document.uncertain', $context + ['reason' => 'server_error']);

        throw MorningApiException::uncertain(
            'server_error_after_send',
            trans('messages.morning.uncertain_outcome'),
            status: $status,
            context: $context,
        );
    }

    /**
     * @return array<mixed>
     */
    private function decode(
        Response $response,
        MorningConnection $connection,
        string $path,
        bool $createsDocument,
    ): array {
        $decoded = $response->json();

        if (is_array($decoded)) {
            return $decoded;
        }

        $context = [
            'connection_id' => $connection->id,
            'environment' => $connection->environment,
            'path' => $path,
            'status' => $response->status(),
        ];

        if (!$createsDocument) {
            throw MorningApiException::retryable(
                'malformed_response',
                trans('messages.morning.malformed_response'),
                status: $response->status(),
                context: $context,
            );
        }

        // A 2xx we cannot parse most likely means the document exists and we
        // simply cannot read its id. Reconcile; never re-create.
        Log::error('morning.document.uncertain', $context + ['reason' => 'malformed_success']);

        throw MorningApiException::uncertain(
            'malformed_success_response',
            trans('messages.morning.uncertain_outcome'),
            status: $response->status(),
            context: $context,
        );
    }

    /**
     * Morning returns `errorMessage` / `errorCode` on rejections. Surfaced to
     * admins so they can fix a bad configuration, bounded so a hostile or
     * oversized provider string cannot bloat a stored audit row.
     */
    private function providerMessage(Response $response): ?string
    {
        $message = $response->json('errorMessage');

        if (!is_string($message) || trim($message) === '') {
            return null;
        }

        return mb_substr(trim($message), 0, 500);
    }

    private function providerCode(Response $response): ?string
    {
        $code = $response->json('errorCode');

        return is_scalar($code) ? mb_substr((string) $code, 0, 60) : null;
    }

    /**
     * Log the path, never the full URL: query strings on provider endpoints
     * can carry customer identifiers.
     */
    private function safePath(string $url): string
    {
        return (string) (parse_url($url, PHP_URL_PATH) ?: $url);
    }
}
