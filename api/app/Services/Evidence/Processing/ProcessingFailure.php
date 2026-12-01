<?php

namespace App\Services\Evidence\Processing;

use RuntimeException;

final class ProcessingFailure extends RuntimeException
{
    public const MANIFEST_VERIFICATION_FAILED = 'manifest_verification_failed';
    public const COMPLETION_VERIFICATION_FAILED = 'completion_verification_failed';
    public const DELIVERY_VERIFICATION_FAILED = 'delivery_verification_failed';
    public const RENDERER_UNAVAILABLE = 'renderer_unavailable';
    public const SCHEMA_FAILED = 'schema_failed';
    public const DIGEST_MISMATCH = 'digest_mismatch';
    public const INVALID_RESPONSE = 'invalid_response';

    public function __construct(
        public readonly string $reason,
        public readonly array $detail = [],
        public readonly bool $retryable = false,
        public readonly bool $paused = false,
        public readonly bool $deleted = false,
        ?\Throwable $previous = null,
    ) {
        parent::__construct($reason, 0, $previous);
    }

    public static function nonRetryable(string $reason, array $detail = [], ?\Throwable $previous = null): self
    {
        return new self($reason, $detail, false, false, false, $previous);
    }

    public static function retryable(string $reason, array $detail = [], ?\Throwable $previous = null): self
    {
        return new self($reason, $detail, true, false, false, $previous);
    }

    public static function paused(?\Throwable $previous = null): self
    {
        return new self('paused', [], false, true, false, $previous);
    }

    public static function deleted(?\Throwable $previous = null): self
    {
        return new self('deleted', [], false, false, true, $previous);
    }
}
