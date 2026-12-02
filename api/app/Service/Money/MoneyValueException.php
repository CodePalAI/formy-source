<?php

namespace App\Service\Money;

use RuntimeException;

/**
 * A value that is not an unambiguous amount. Carries the field and a stable
 * reason code (`empty`, `not_numeric`, `not_positive`, `negative`) so callers
 * can translate it into their own message.
 */
class MoneyValueException extends RuntimeException
{
    public function __construct(
        public readonly string $field,
        public readonly string $reason,
    ) {
        parent::__construct("Invalid amount in {$field}: {$reason}");
    }
}
