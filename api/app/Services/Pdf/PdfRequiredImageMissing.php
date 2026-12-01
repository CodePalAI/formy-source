<?php

declare(strict_types=1);

namespace App\Services\Pdf;

use RuntimeException;
use Throwable;

/**
 * A render whose document has a signature image that did not load. The PDF
 * is not produced: a signed or emailed document without the signature its
 * answers hold would be sealed and sent as if it were complete. The render
 * fails, so the job (or the download) retries it.
 *
 * context() is attached to the report, as for PdfBrowserIncident.
 */
final class PdfRequiredImageMissing extends RuntimeException
{
    /**
     * @param  array<string, mixed>  $context
     */
    public function __construct(string $message, private readonly array $context = [], ?Throwable $previous = null)
    {
        parent::__construct($message, 0, $previous);
    }

    /**
     * @return array<string, mixed>
     */
    public function context(): array
    {
        return $this->context;
    }
}
