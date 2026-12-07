<?php

namespace App\Service\Studio;

use Symfony\Component\HttpKernel\Exception\HttpException;
use Throwable;

/**
 * A model call that ran into its token ceiling before it finished, or out
 * of time (`stalled`): its answer was cut off, so there is none to read.
 * The chat falls back to what code can do without it, and says which.
 */
class StudioCutOffException extends HttpException
{
    public function __construct(
        int $statusCode,
        string $message = '',
        ?Throwable $previous = null,
        array $headers = [],
        int $code = 0,
        public readonly bool $stalled = false,
    ) {
        parent::__construct($statusCode, $message, $previous, $headers, $code);
    }
}
