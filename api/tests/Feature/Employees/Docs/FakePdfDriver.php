<?php

namespace Tests\Feature\Employees\Docs;

use App\Services\Pdf\PdfDriver;

/** Turns any HTML into a small valid PDF and keeps the HTML for the test to read. */
final class FakePdfDriver implements PdfDriver
{
    /** @var list<string> */
    public array $html = [];

    public function __construct(private bool $real = true)
    {
    }

    public function htmlToPdf(string $html): string
    {
        $this->html[] = $html;

        return DocsFakes::pdfBytes(1);
    }

    public function producesRealPdfs(): bool
    {
        return $this->real;
    }
}
