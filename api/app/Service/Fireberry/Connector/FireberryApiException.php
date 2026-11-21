<?php

namespace App\Service\Fireberry\Connector;

use RuntimeException;

/**
 * A Fireberry REST call that failed, classified for the caller:
 * `unauthorized` (token revoked or wrong), `forbidden` (the token's user may
 * not do this), `rate_limited`, `invalid` (Fireberry refused the data),
 * `not_found`, `server` and `network` (worth retrying).
 */
final class FireberryApiException extends RuntimeException
{
    public const UNAUTHORIZED = 'unauthorized';
    public const FORBIDDEN = 'forbidden';
    public const RATE_LIMITED = 'rate_limited';
    public const INVALID = 'invalid';
    public const NOT_FOUND = 'not_found';
    public const SERVER = 'server';
    public const NETWORK = 'network';

    public function __construct(
        public readonly string $kind,
        public readonly ?int $status = null,
        public readonly ?string $detail = null,
    ) {
        parent::__construct($kind . ($status !== null ? " ({$status})" : ''));
    }

    public static function fromStatus(int $status, ?string $detail = null): self
    {
        return new self(match (true) {
            $status === 401 => self::UNAUTHORIZED,
            $status === 403 => self::FORBIDDEN,
            $status === 404 => self::NOT_FOUND,
            $status === 429 => self::RATE_LIMITED,
            $status >= 500 => self::SERVER,
            default => self::INVALID,
        }, $status, $detail !== null ? mb_substr($detail, 0, 200) : null);
    }

    public function retryable(): bool
    {
        return in_array($this->kind, [self::RATE_LIMITED, self::SERVER, self::NETWORK], true);
    }
}
