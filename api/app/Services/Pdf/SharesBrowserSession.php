<?php

declare(strict_types=1);

namespace App\Services\Pdf;

/**
 * A PdfDriver that can keep one browser alive across a batch of renders.
 *
 * Kept apart from PdfDriver so drivers without a browser (and test doubles)
 * need nothing new.
 */
interface SharesBrowserSession
{
    /**
     * Run $work with every htmlToPdf() call inside it able to reuse one
     * browser, which is closed before this returns (or throws). Nested calls
     * join the outer batch.
     *
     * @template T
     *
     * $context describes the batch (form, export, pass) and is attached to
     * every report about its shared browser.
     *
     * @param  callable(): T  $work
     * @param  array<string, mixed>  $context
     * @return T
     */
    public function withSharedBrowser(callable $work, array $context = []): mixed;
}
