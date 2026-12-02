<?php

declare(strict_types=1);

namespace App\Services\Evidence\Core;

use RuntimeException;
use Throwable;

final class EvidenceCoreException extends RuntimeException
{
    public function __construct(public readonly string $reason, string $message = '', int $code = 0, ?Throwable $previous = null)
    {
        parent::__construct($message === '' ? $reason : $message, $code, $previous);
    }
}
