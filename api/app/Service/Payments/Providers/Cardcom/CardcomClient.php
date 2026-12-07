<?php

namespace App\Service\Payments\Providers\Cardcom;

use App\Service\Payments\Providers\PaymentProviderException;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use JsonException;

/**
 * The only code in Formy that talks to Cardcom.
 *
 * - The host is Cardcom's own in production, whatever the configuration
 *   says: a stray variable must never send a business's API name elsewhere.
 * - Request bodies carry the API name, so they are never logged. Log lines
 *   carry the path, the HTTP status, Cardcom's ResponseCode and the ids the
 *   caller passes in, and nothing else.
 * - `LowProfile/Create` is never retried: it is not idempotent, and a second
 *   page for the same payment is worse than an error the payer can retry.
 *   `GetLpResult` is read-only and retried on network errors.
 */
class CardcomClient
{
    public const DEFAULT_BASE_URL = 'https://secure.cardcom.solutions';

    public const CREATE_PATH = '/api/v11/LowProfile/Create';
    public const RESULT_PATH = '/api/v11/LowProfile/GetLpResult';

    private const SECRET_KEYS = ['ApiName', 'ApiPassword', 'api_name', 'api_password'];

    public function baseUrl(): string
    {
        if (app()->environment('production')) {
            return self::DEFAULT_BASE_URL;
        }

        $configured = rtrim((string) config('payments.cardcom.base_url', self::DEFAULT_BASE_URL), '/');

        return $configured !== '' ? $configured : self::DEFAULT_BASE_URL;
    }

    /** The host every payment page URL Cardcom returns must be on. */
    public function pageHost(): string
    {
        return (string) parse_url($this->baseUrl(), PHP_URL_HOST);
    }

    /**
     * @param  array<string, mixed>  $payload  includes TerminalNumber and ApiName
     * @param  array<string, scalar|null>  $context  ids for the log line
     *
     * @throws PaymentProviderException on a network failure
     */
    public function createLowProfile(array $payload, array $context = []): CardcomResponse
    {
        return $this->send(self::CREATE_PATH, $payload, 1, $context);
    }

    /**
     * @param  array<string, scalar|null>  $context
     *
     * @throws PaymentProviderException on a network failure after retries
     */
    public function getLpResult(int $terminalNumber, string $apiName, string $lowProfileId, array $context = []): CardcomResponse
    {
        return $this->send(self::RESULT_PATH, [
            'TerminalNumber' => $terminalNumber,
            'ApiName' => $apiName,
            'LowProfileId' => $lowProfileId,
        ], 3, $context + ['low_profile_id' => $lowProfileId]);
    }

    /**
     * Replace every credential in a payload, for the rare place that has to
     * show one (tests, a support dump). Never needed for logging: nothing
     * here logs a payload.
     *
     * @param  array<string, mixed>  $payload
     * @return array<string, mixed>
     */
    public static function redact(array $payload): array
    {
        foreach ($payload as $key => $value) {
            if (in_array($key, self::SECRET_KEYS, true)) {
                $payload[$key] = '[redacted]';
            } elseif (is_array($value)) {
                $payload[$key] = self::redact($value);
            }
        }

        return $payload;
    }

    private function send(string $path, array $payload, int $tries, array $context): CardcomResponse
    {
        $lastFailure = null;

        for ($try = 1; $try <= $tries; $try++) {
            try {
                $response = Http::baseUrl($this->baseUrl())
                    ->acceptJson()
                    ->asJson()
                    ->connectTimeout((int) config('payments.cardcom.connect_timeout_seconds', 5))
                    ->timeout((int) config('payments.cardcom.timeout_seconds', 10))
                    ->withoutRedirecting()
                    ->post($path, $payload);
            } catch (ConnectionException $e) {
                $lastFailure = $e;

                if ($try < $tries) {
                    usleep(200_000 * $try);
                }

                continue;
            }

            $result = new CardcomResponse($response->status(), $this->decode($response->body()));
            $this->log($path, $result, $context);

            return $result;
        }

        Log::warning('payments.cardcom.network_error', $context + [
            'path' => $path,
            'tries' => $tries,
            'error' => $lastFailure !== null ? class_basename($lastFailure) : null,
        ]);

        throw new PaymentProviderException('network', null, 'Cardcom could not be reached.');
    }

    private function decode(string $body): ?array
    {
        if ($body === '') {
            return null;
        }

        try {
            $decoded = json_decode($body, true, 32, JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            return null;
        }

        return is_array($decoded) ? $decoded : null;
    }

    private function log(string $path, CardcomResponse $response, array $context): void
    {
        $line = $context + [
            'path' => $path,
            'http_status' => $response->status,
            'response_code' => $response->code(),
        ];

        if ($response->status >= 400 || ($response->code() !== null && $response->code() !== CardcomResponseCodes::OK
            && !CardcomResponseCodes::isPending($response->code()))) {
            Log::info('payments.cardcom.response', $line);

            return;
        }

        Log::debug('payments.cardcom.response', $line);
    }
}
