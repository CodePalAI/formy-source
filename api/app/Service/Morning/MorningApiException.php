<?php

namespace App\Service\Morning;

use RuntimeException;
use Throwable;

/**
 * A failed Morning call, carrying its safety classification.
 *
 * Callers must branch on `outcome`, not on the HTTP status: the same 500 is
 * safe on a search and unresolvable on a document create. The message is
 * already sanitized for storage and display — construct it through the named
 * factories so that stays true.
 */
class MorningApiException extends RuntimeException
{
    public function __construct(
        public readonly MorningOutcome $outcome,
        public readonly string $errorCode,
        string $message,
        public readonly ?int $status = null,
        public readonly array $context = [],
        ?Throwable $previous = null,
    ) {
        parent::__construct($message, 0, $previous);
    }

    public static function failedSafe(
        string $errorCode,
        string $message,
        ?int $status = null,
        array $context = [],
        ?Throwable $previous = null,
    ): self {
        return new self(MorningOutcome::FAILED_SAFE, $errorCode, $message, $status, $context, $previous);
    }

    public static function retryable(
        string $errorCode,
        string $message,
        ?int $status = null,
        array $context = [],
        ?Throwable $previous = null,
    ): self {
        return new self(MorningOutcome::RETRYABLE, $errorCode, $message, $status, $context, $previous);
    }

    public static function uncertain(
        string $errorCode,
        string $message,
        ?int $status = null,
        array $context = [],
        ?Throwable $previous = null,
    ): self {
        return new self(MorningOutcome::UNCERTAIN, $errorCode, $message, $status, $context, $previous);
    }

    public function isRetryable(): bool
    {
        return $this->outcome->isRetryable();
    }

    public function needsReconciliation(): bool
    {
        return $this->outcome->needsReconciliation();
    }
}
