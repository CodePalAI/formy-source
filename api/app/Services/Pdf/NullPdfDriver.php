<?php

declare(strict_types=1);

namespace App\Services\Pdf;

/**
 * Formy PDF feature — no-op driver used in tests, CI, and any deploy
 * target that lacks a headless Chromium. Produces a sentinel "stub PDF"
 * payload that is technically a valid (empty) PDF document so consumers
 * which sniff the leading magic bytes (`%PDF-`) keep working.
 *
 * Production should bind `BrowsershotPdfDriver` instead — see
 * `App\Providers\AppServiceProvider`.
 */
final class NullPdfDriver implements PdfDriver
{
    /**
     * Never. The bytes below are a blank page, not a rendering of anything.
     */
    public function producesRealPdfs(): bool
    {
        return false;
    }

    public function htmlToPdf(string $html): string
    {
        // Minimal valid PDF (1.4) with one blank page. This keeps the
        // happy-path artefact non-empty and parseable by libraries that
        // sniff the `%PDF-` magic header (e.g. Browsershot consumers,
        // smalot/pdfparser in tests).
        return "%PDF-1.4\n"
            ."1 0 obj <<>> endobj\n"
            ."2 0 obj <</Type /Catalog /Pages 3 0 R>> endobj\n"
            ."3 0 obj <</Type /Pages /Count 1 /Kids [4 0 R]>> endobj\n"
            ."4 0 obj <</Type /Page /Parent 3 0 R /MediaBox [0 0 595 842]>> endobj\n"
            ."xref\n0 5\n0000000000 65535 f\n"
            ."trailer <</Root 2 0 R /Size 5>>\nstartxref\n0\n%%EOF\n";
    }
}
