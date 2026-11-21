<?php

namespace App\Service\Payments\Providers;

use RuntimeException;

/** Connect-form input that cannot be credentials for the provider. */
class InvalidConnectionInputException extends RuntimeException
{
    public function __construct(
        public readonly string $field,
        public readonly string $reason,
    ) {
        parent::__construct("Invalid {$field}: {$reason}");
    }
}
