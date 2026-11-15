<?php

namespace App\Service\Employees\Files;

use App\Services\Pdf\PdfDriver;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\View;

/**
 * Typesets the onboarding PDFs: a Blade view under `pdf.employees.*`, the
 * Rubik font and every image inlined as data URIs (Browsershot refuses
 * `file:` URLs, and nothing is fetched), A4, Hebrew right to left.
 *
 * Only a driver that really renders is used; the test/CI stand-in returns a
 * blank page that must never reach anyone, so `render()` refuses instead.
 */
class PdfHtml
{
    private static ?string $fontFace = null;

    public function __construct(private PdfDriver $driver)
    {
    }

    public function real(): bool
    {
        return $this->driver->producesRealPdfs();
    }

    /** @throws PdfUnavailable */
    public function render(string $view, array $data = []): string
    {
        if (! $this->real()) {
            throw new PdfUnavailable();
        }

        try {
            $pdf = $this->driver->htmlToPdf($this->html($view, $data));
        } catch (\Throwable $exception) {
            // The message can quote the document; only the class is logged.
            Log::warning('Employee PDF render failed', ['view' => $view, 'exception' => $exception::class]);

            throw new PdfUnavailable('pdf_failed', 0, $exception);
        }
        if (! str_starts_with($pdf, '%PDF')) {
            throw new PdfUnavailable('pdf_failed');
        }

        return $pdf;
    }

    public function html(string $view, array $data = []): string
    {
        return View::make('pdf.employees.' . $view, $data + ['fontFace' => self::fontFace()])->render();
    }

    /** The @font-face rule for Rubik (Hebrew and Latin subset, variable weight). */
    public static function fontFace(): string
    {
        if (self::$fontFace !== null) {
            return self::$fontFace;
        }

        $path = resource_path('views/pdf/employees/fonts/Rubik-Hebrew-Latin-subset.woff2');
        $bytes = is_file($path) ? (string) file_get_contents($path) : '';

        return self::$fontFace = $bytes === '' ? '' : "@font-face{font-family:'Rubik';src:url(data:font/woff2;base64,"
            . base64_encode($bytes) . ") format('woff2');font-weight:100 900;font-style:normal;}";
    }

    public static function dataUri(?string $bytes, string $mime = 'image/jpeg'): ?string
    {
        return $bytes === null || $bytes === '' ? null : 'data:' . $mime . ';base64,' . base64_encode($bytes);
    }
}
