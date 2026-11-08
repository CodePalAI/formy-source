<?php

namespace App\Exceptions;

use Illuminate\Contracts\Debug\ShouldntReport;
use Illuminate\Http\JsonResponse;
use RuntimeException;
use Throwable;

/**
 * Raised when an unverified user attempts to publish a form.
 *
 * This is expected business-rule control flow, not a fault: it implements
 * {@see ShouldntReport} so the publish gate never reaches Sentry or the error
 * logs.
 */
class EmailVerificationRequiredException extends RuntimeException implements ShouldntReport
{
    public function __construct(
        public readonly string $verificationCode,
        public readonly string $feature,
        ?string $message = null,
        public readonly array $context = [],
        ?Throwable $previous = null,
    ) {
        parent::__construct(
            $message ?? trans('messages.email_verification.' . $verificationCode),
            403,
            $previous,
        );
    }

    public function render($request): JsonResponse
    {
        return new JsonResponse($this->toArray(), 403);
    }

    public function toArray(): array
    {
        return [
            'type' => 'email_verification_required',
            'code' => $this->verificationCode,
            'feature' => $this->feature,
            'message' => $this->getMessage(),
            'context' => $this->context ?: null,
        ];
    }
}
