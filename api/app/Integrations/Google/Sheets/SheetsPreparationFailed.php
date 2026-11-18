<?php

namespace App\Integrations\Google\Sheets;

use RuntimeException;
use Throwable;

/** Failure before any submission append: retaining the frozen payload and retrying is safe. */
class SheetsPreparationFailed extends RuntimeException
{
    public function __construct(
        string $message,
        public readonly string $reasonCode = 'sheets_preparation_failed',
        ?Throwable $previous = null,
    ) {
        parent::__construct($message, 0, $previous);
    }
}
