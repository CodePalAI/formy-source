<?php

namespace App\Service\Employees\Files;

use RuntimeException;

/**
 * The deployment cannot typeset this PDF (no Chromium, or the qpdf a join
 * needs is missing). Controllers answer 503 `{message: 'pdf_unavailable'}`
 * rather than hand anyone a blank stand-in.
 */
final class PdfUnavailable extends RuntimeException
{
    public function __construct(string $why = 'pdf_unavailable', int $code = 0, ?\Throwable $previous = null)
    {
        parent::__construct($why, $code, $previous);
    }
}
