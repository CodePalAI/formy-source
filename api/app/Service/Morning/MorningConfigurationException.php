<?php

namespace App\Service\Morning;

use Illuminate\Contracts\Debug\ShouldntReport;
use Illuminate\Http\JsonResponse;
use RuntimeException;

/**
 * A Morning configuration that is not allowed to go live.
 *
 * Deliberately distinct from a validation error: the request shape is fine,
 * but the configuration has not earned activation — a missing mapping, an
 * unusable connection, or no fresh provider preview backing it.
 */
class MorningConfigurationException extends RuntimeException implements ShouldntReport
{
    public function __construct(
        /** @var list<array{code: string, field: string|null, severity: string}> */
        public readonly array $problems,
        public readonly string $reason = 'configuration_invalid',
    ) {
        parent::__construct(trans('messages.morning.activation.' . $reason));
    }

    public function render(): JsonResponse
    {
        return response()->json([
            'type' => 'morning_configuration_invalid',
            'reason' => $this->reason,
            'message' => $this->getMessage(),
            'problems' => $this->problems,
        ], 422);
    }
}
