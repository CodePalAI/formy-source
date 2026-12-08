<?php

namespace App\Service\Plans;

use Carbon\CarbonImmutable;
use Illuminate\Contracts\Debug\ShouldntReport;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Log;
use RuntimeException;

/**
 * A billing or entitlement write refused because a re-seal holds the
 * entitlement write freeze (NativeEntitlementFreeze). Nothing was written, and
 * the same request will work once the freeze lifts, in a few minutes.
 *
 * Not an EntitlementException on purpose: callers catch those to answer
 * conflicts, and this one has to reach the edge, where a browser gets a 503
 * `billing_updating` with Retry-After (render()), Paddle and AppSumo get a 503
 * they retry, and a queued job is put back (DeferWhileEntitlementWritesFrozen).
 *
 * Every 503 that says so logs one `EntitlementWritesFrozenAnswered` line. The
 * API's 5xx alarm (formy-api-5xx, infra/terraform/alarms.tf) subtracts them,
 * so a re-seal is not reported as an outage, and Sentry never sees one.
 */
final class EntitlementWritesFrozen extends RuntimeException implements ShouldntReport
{
    public const CODE = 'billing_updating';

    public const MIN_RETRY_SECONDS = 30;

    public const MAX_RETRY_SECONDS = 300;

    public function __construct(public readonly CarbonImmutable $until)
    {
        parent::__construct('Billing and entitlement writes are frozen while the native entitlement state is re-sealed.');
    }

    /** Seconds until the freeze lapses, kept between a polite and a useful wait. */
    public function retryAfterSeconds(): int
    {
        $remaining = (int) ceil(CarbonImmutable::now()->diffInSeconds($this->until, false));

        return max(self::MIN_RETRY_SECONDS, min(self::MAX_RETRY_SECONDS, $remaining));
    }

    /** One 503 `billing_updating` went out. */
    public static function answered(string $where, int $retryAfter): void
    {
        Log::info('EntitlementWritesFrozenAnswered', ['where' => $where, 'retry_after' => $retryAfter]);
    }

    public function render($request): JsonResponse
    {
        $retryAfter = $this->retryAfterSeconds();
        self::answered($request?->route()?->getName() ?? $request?->path() ?? 'unknown', $retryAfter);

        return response()->json([
            'type' => 'error',
            'code' => self::CODE,
            'message' => trans('messages.billing.updating'),
            'retry_after' => $retryAfter,
        ], 503)->withHeaders([
            'Retry-After' => (string) $retryAfter,
            'Cache-Control' => 'no-store',
        ]);
    }
}
