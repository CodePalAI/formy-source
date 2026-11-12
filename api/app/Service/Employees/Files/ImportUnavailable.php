<?php

namespace App\Service\Employees\Files;

use RuntimeException;
use Throwable;

/** The organisation's form cannot be read automatically right now (AI off, allowance spent, provider down). */
final class ImportUnavailable extends RuntimeException
{
    public function __construct(string $message = 'import_unavailable', ?Throwable $previous = null)
    {
        parent::__construct($message, 0, $previous);
    }
}
