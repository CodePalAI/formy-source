<?php

declare(strict_types=1);

namespace App\Services\Pdf;

/**
 * Formy PDF feature — driver contract.
 *
 * Implementations turn a standalone HTML document into PDF bytes. The
 * production binding is `BrowsershotPdfDriver` (headless Chromium via
 * spatie/browsershot). `NullPdfDriver` is the test/CI binding — it does
 * not produce a real PDF; it returns the HTML wrapped in a sentinel so
 * tests can assert the pipeline reached this stage without needing a
 * Chromium binary.
 */
interface PdfDriver
{
    /**
     * @param string $html Standalone HTML document (incl. <!doctype>).
     * @return string PDF bytes.
     */
    public function htmlToPdf(string $html): string;

    /**
     * Whether this driver renders the document it is given.
     *
     * `NullPdfDriver` answers `false`: it returns a valid but blank PDF so
     * tests and unprovisioned environments do not crash. That stub must never
     * reach a person — a blank file that claims to be their form is worse than
     * an honest failure, because nothing about it looks like an error. Callers
     * that serve bytes to a user ask this first and degrade deliberately.
     */
    public function producesRealPdfs(): bool;
}
