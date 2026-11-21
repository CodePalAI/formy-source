<?php

namespace App\Service\Contact;

use Closure;
use Illuminate\Contracts\Cache\Repository;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Http\Exceptions\HttpResponseException;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use LogicException;

abstract class ContactRetryGuard
{
    public const TTL_SECONDS = 900;

    protected string $channel;

    public function __construct(private Repository $cache)
    {
    }

    abstract protected function fingerprint(FormRequest $request, string $secret): string;

    public function run(FormRequest $request, Closure $submit): JsonResponse
    {
        if (! $request->exists('request_id')) {
            return $submit();
        }

        if (! config("formy.{$this->channel}.retry_enabled", true)) {
            $this->reject('unavailable', 503);
        }

        $secret = (string) config('app.key');
        if ($secret === '') {
            throw new LogicException('Contact replay requires an application key.');
        }
        $key = "{$this->channel}-contact:retry:v1:" . hash_hmac('sha256', strtolower($request->string('request_id')), $secret);
        $fingerprint = $this->fingerprint($request, $secret);
        $claim = [
            'fingerprint' => $fingerprint,
            'owner' => (string) Str::uuid(),
            'expires_at' => now()->timestamp + self::TTL_SECONDS,
        ];
        $expiresAt = Carbon::createFromTimestampUTC($claim['expires_at']);

        if (! $this->cache->add($key, $claim, $expiresAt)) {
            $existing = $this->cache->get($key);
            if (! is_array($existing)
                || ! is_string($existing['fingerprint'] ?? null)
                || ! is_string($existing['owner'] ?? null)
                || ! is_int($existing['expires_at'] ?? null)
                || $existing['expires_at'] <= now()->timestamp) {
                $this->reject('unavailable', 503);
            }
            if (! hash_equals($existing['fingerprint'], $fingerprint)) {
                $this->reject('conflict', 409);
            }

            $receipt = $this->cache->get($key . ':' . $existing['owner']);
            if ($receipt === null) {
                $this->reject('pending', 409, 15);
            }
            if (! is_array($receipt) || ($receipt['state'] ?? null) !== 'accepted'
                || ! is_array($receipt['response'] ?? null)) {
                $this->reject('uncertain', 503);
            }

            return response()->json($receipt['response'], 202);
        }

        // A thrown/ambiguous handoff leaves the claim pending. Never reclaim it.
        $response = $submit();
        if ($response->getStatusCode() !== 202) {
            return $response;
        }

        // Owner-specific receipts cannot overwrite newer work after eviction or expiry.
        $current = $this->cache->get($key);
        if ($claim['expires_at'] <= now()->timestamp || $current !== $claim) {
            $this->reject('uncertain', 503);
        }
        if (! $this->cache->put($key . ':' . $claim['owner'], [
            'state' => 'accepted',
            'response' => $response->getData(true),
        ], $expiresAt)) {
            $this->reject('uncertain', 503);
        }

        return $response;
    }

    private function reject(string $reason, int $status, ?int $retryAfter = null): never
    {
        $code = "{$this->channel}_retry_{$reason}";
        Log::notice('Contact replay rejected.', ['channel' => $this->channel, 'reason' => $code]);
        throw new HttpResponseException(response()->json([
            'message' => trans("messages.{$this->channel}_contact.unavailable"),
            'code' => $code,
        ], $status, $retryAfter === null ? [] : ['Retry-After' => (string) $retryAfter]));
    }
}
