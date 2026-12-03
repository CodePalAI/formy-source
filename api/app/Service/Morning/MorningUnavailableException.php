<?php

namespace App\Service\Morning;

use Illuminate\Contracts\Debug\ShouldntReport;
use Illuminate\Http\JsonResponse;
use RuntimeException;

/**
 * The Morning integration is not offered on this install (kill switch off, or
 * the workspace sits outside the pilot allowlist).
 *
 * Deliberately distinct from PlanLimitException: this is not an upsell. There
 * is no plan the customer can buy that changes the answer, so the frontend
 * must not render an upgrade prompt for it. Implements ShouldntReport because
 * it is expected control flow on installs that never enabled the feature.
 */
class MorningUnavailableException extends RuntimeException implements ShouldntReport
{
    public function __construct(?string $message = null)
    {
        parent::__construct($message ?? trans('messages.morning.unavailable'), 404);
    }

    public function render($request): JsonResponse
    {
        return new JsonResponse([
            'type' => 'integration_unavailable',
            'integration_id' => MorningAvailability::INTEGRATION_ID,
            'message' => $this->getMessage(),
        ], 404);
    }
}
