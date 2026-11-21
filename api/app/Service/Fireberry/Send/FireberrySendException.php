<?php

namespace App\Service\Fireberry\Send;

use RuntimeException;

/**
 * A send from a Fireberry card that cannot go ahead, with the code the
 * component explains (lang/he/fireberry.php `send.errors.*`).
 */
final class FireberrySendException extends RuntimeException
{
    public function __construct(
        public readonly string $reason,
        public readonly int $status = 422,
        public readonly array $context = [],
    ) {
        parent::__construct($reason);
    }

    public function message(): string
    {
        return trans('fireberry.send.errors.' . $this->reason, array_filter($this->context, 'is_scalar'));
    }
}
