<?php

namespace Tests\Feature\Employees\Docs;

use App\Service\Employees\Files\AiPageReader;
use App\Service\Employees\Files\JpegPdfWriter;
use App\Service\Employees\EmployeeStorage;
use App\Services\Pdf\PdfDriver;
use Illuminate\Filesystem\FilesystemAdapter;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

/**
 * Stand-ins for the document pipeline's outside world: a PDF driver that
 * needs no Chromium, a page reader that needs no AI key, and small images.
 */
final class DocsFakes
{
    /**
     * A fake employee disk that cannot presign, like a local disk in
     * production: links go through the signed `/employee-files` route.
     */
    public static function storage(): FilesystemAdapter
    {
        $disk = Storage::fake(app(EmployeeStorage::class)->diskName());
        $disk->buildTemporaryUrlsUsing(function () {
            throw new RuntimeException('This disk cannot presign.');
        });

        return $disk;
    }

    /** Binds a PDF driver; `real` false is a server without Chromium. */
    public static function pdf(bool $real = true): FakePdfDriver
    {
        $driver = new FakePdfDriver($real);
        app()->instance(PdfDriver::class, $driver);

        return $driver;
    }

    /** Binds a page reader that answers as told, without calling a model. */
    public static function ai(array $answers = [], ?array $contract = null, bool $available = true): FakeAiPageReader
    {
        $reader = new FakeAiPageReader($answers, $contract, $available);
        app()->instance(AiPageReader::class, $reader);

        return $reader;
    }

    /** A real JPEG of the given size: a flat colour with one dark bar. */
    public static function jpeg(int $width = 620, int $height = 877, array $rgb = [245, 245, 240]): string
    {
        $image = imagecreatetruecolor($width, $height);
        imagefill($image, 0, 0, imagecolorallocate($image, ...$rgb));
        imagefilledrectangle($image, (int) ($width * 0.1), (int) ($height * 0.1), (int) ($width * 0.9), (int) ($height * 0.15), imagecolorallocate($image, 30, 30, 30));
        ob_start();
        imagejpeg($image, null, 80);

        return (string) ob_get_clean();
    }

    /** A real PNG. */
    public static function png(int $width = 300, int $height = 200): string
    {
        $image = imagecreatetruecolor($width, $height);
        imagefill($image, 0, 0, imagecolorallocate($image, 200, 220, 255));
        ob_start();
        imagepng($image);

        return (string) ob_get_clean();
    }

    /** A valid PDF with this many pages (each a small photo). */
    public static function pdfBytes(int $pages = 1): string
    {
        return JpegPdfWriter::write(array_fill(0, $pages, self::jpeg(300, 420)));
    }

    /** The number of pages a PDF declares, read from its page objects. */
    public static function pageCount(string $pdf): int
    {
        return preg_match_all('#/Type\s*/Page(?![a-zA-Z])#', $pdf);
    }
}
