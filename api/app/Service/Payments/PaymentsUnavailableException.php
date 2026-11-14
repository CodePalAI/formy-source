<?php

namespace App\Service\Payments;

use Illuminate\Contracts\Debug\ShouldntReport;
use Illuminate\Http\JsonResponse;
use RuntimeException;

/**
 * Payments are not offered to this workspace (kill switch off, or the
 * customer switch off and the workspace outside the pilot allowlist).
 *
 * Deliberately distinct from PlanLimitException: no plan changes the answer,
 * so the client must not render an upgrade prompt for it.
 */
class PaymentsUnavailableException extends RuntimeException implements ShouldntReport
{
    public function __construct(?string $message = null)
    {
        parent::__construct($message ?? trans('messages.payments.unavailable'), 404);
    }

    public function render($request): JsonResponse
    {
        return new JsonResponse([
            'type' => 'integration_unavailable',
            'integration_id' => PaymentsAvailability::PROVIDER,
            'message' => $this->getMessage(),
        ], 404);
    }
}
