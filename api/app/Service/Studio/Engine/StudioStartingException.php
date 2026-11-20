<?php

namespace App\Service\Studio\Engine;

use Illuminate\Contracts\Debug\ShouldntReport;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Log;

/**
 * Studio is asleep or its engine is still starting, under the power switch:
 * it has been woken, and the same request will work in a minute or two. Not
 * an error worth reporting.
 *
 * Wherever a caller passes the code on (the template preview, the document's
 * pages), the browser sees `studio_starting` and asks again; where nothing
 * catches it, it renders as a 503 with Retry-After.
 *
 * Every 503 that says so logs one `StudioStartingAnswered` line, here or in
 * the caller that answers it (answered()). The load balancer counts the 503
 * as a 5xx like any other, and the API's 5xx alarm (formy-api-5xx,
 * infra/terraform/alarms.tf) subtracts these lines, so a wake is not reported
 * as an outage.
 */
class StudioStartingException extends DocsEngineException implements ShouldntReport
{
    public const CODE = 'studio_starting';

    public const RETRY_AFTER_SECONDS = 15;

    public function __construct(public readonly string $endpoint)
    {
        parent::__construct(self::CODE, "Docs engine {$endpoint}: Studio is starting.", 503);
    }

    /**
     * One 503 `studio_starting` went to a browser.
     */
    public static function answered(string $endpoint): void
    {
        Log::info('StudioStartingAnswered', ['endpoint' => $endpoint]);
    }

    public function render(): JsonResponse
    {
        self::answered($this->endpoint);

        return response()->json([
            'message' => $this->userMessage(),
            'code' => self::CODE,
            'retry_after' => self::RETRY_AFTER_SECONDS,
        ], 503)->header('Retry-After', (string) self::RETRY_AFTER_SECONDS);
    }
}
