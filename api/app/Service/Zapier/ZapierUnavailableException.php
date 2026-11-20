<?php

namespace App\Service\Zapier;

use Illuminate\Contracts\Debug\ShouldntReport;
use Illuminate\Http\JsonResponse;
use RuntimeException;

/**
 * Formy's Zapier app is not open to this workspace: `ZAPIER_ENABLED` is off
 * and none of the workspace's admin owners is on the pilot list.
 *
 * Rendered in the same shape as MorningUnavailableException, so a client that
 * already tells "this install does not offer it" apart from a plan upsell does
 * the same here, and the Zapier app can show its own English message for the
 * `integration_unavailable` type instead of "form not found".
 */
class ZapierUnavailableException extends RuntimeException implements ShouldntReport
{
    public function __construct(?string $message = null)
    {
        parent::__construct($message ?? trans('messages.integrations.zapier.unavailable'), 404);
    }

    public function render($request): JsonResponse
    {
        return new JsonResponse([
            'type' => 'integration_unavailable',
            'integration_id' => ZapierAvailability::INTEGRATION_ID,
            'message' => $this->getMessage(),
        ], 404);
    }
}
