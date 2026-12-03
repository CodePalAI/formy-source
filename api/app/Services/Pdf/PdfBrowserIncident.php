<?php

declare(strict_types=1);

namespace App\Services\Pdf;

use RuntimeException;
use Throwable;

/**
 * Something went wrong around a PDF render's browser that does not fail the
 * render itself (the shared browser of a batch failed and the batch went on
 * with a browser per PDF, a render left processes or files behind, a
 * signature prints as its file name because its stored file is gone), reported
 * so it is seen rather than absorbed.
 *
 * context() is attached to the report (Laravel's log context, and Sentry's
 * `exception_context` extra), so the event says which export, form, pass and
 * PDF it was about.
 */
final class PdfBrowserIncident extends RuntimeException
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
