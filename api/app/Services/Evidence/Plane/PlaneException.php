<?php

namespace App\Services\Evidence\Plane;

use RuntimeException;

final class PlaneException extends RuntimeException
{
    public const ERROR_INVALID_REQUEST = 'invalid_request';
    public const ERROR_FORBIDDEN = 'forbidden';
    public const ERROR_NOT_FOUND = 'not_found';
    public const ERROR_STALE_EPOCH = 'stale_epoch';
    public const ERROR_CONFLICT = 'conflict';
    public const ERROR_OBJECT_MISMATCH = 'object_mismatch';
    public const ERROR_NOT_READY = 'not_ready';
    public const ERROR_PAUSED = 'paused';
    public const ERROR_DELETED = 'deleted';
    public const ERROR_THROTTLED = 'throttled';
    public const ERROR_INTERNAL = 'internal';
    public const ERROR_UNAVAILABLE = 'unavailable';
    public const ERROR_TIMEOUT = 'timeout';

    public function __construct(
        public readonly string $errorCode,
        string $message,
        public readonly int $httpStatus = 0,
        public readonly bool $retryable = false,
        ?\Throwable $previous = null,
    ) {
        parent::__construct($message, $httpStatus, $previous);
    }

    public static function fromResponse(int $status, array $body): self
    {
        $error = is_array($body['error'] ?? null) ? $body['error'] : $body;

        return new self(
            (string) ($error['code'] ?? self::ERROR_UNAVAILABLE),
            (string) ($error['message'] ?? 'Evidence plane request failed.'),
            $status,
            (bool) ($error['retryable'] ?? in_array($status, [429, 500, 503], true)),
        );
    }

    public static function unavailable(string $message): self
    {
        return new self(self::ERROR_UNAVAILABLE, $message, 503, true);
    }

    public static function timeout(): self
    {
        return new self(self::ERROR_TIMEOUT, 'Evidence plane request timed out.', 503, true);
    }

    public function isStaleEpoch(): bool
    {
        return $this->errorCode === self::ERROR_STALE_EPOCH;
    }

    public function isPaused(): bool
    {
        return $this->errorCode === self::ERROR_PAUSED;
    }

    public function isConflict(): bool
    {
        return in_array($this->errorCode, [self::ERROR_CONFLICT, self::ERROR_OBJECT_MISMATCH], true);
    }
}
