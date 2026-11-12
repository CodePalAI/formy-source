<?php

namespace App\Service\AI\Guest;

use App\Service\AI\Documents\ImageTiler;
use App\Service\AI\Documents\PdfPageTool;
use App\Service\Storage\UploadSecurityService;
use Illuminate\Http\UploadedFile;

/**
 * Whether an upload is a document the converter takes without an account:
 * one PDF, JPG or PNG of no more pages than `formy.guest_ai.max_pages`.
 *
 * Pages are counted the way the reader will cut them - a PDF by its page
 * tree, a tall screenshot by the slices it is read in - and a longer document
 * is refused rather than read in part. A PDF whose pages cannot be counted is
 * refused too: it would otherwise be sent whole, at whatever length it is.
 */
final class GuestAiDocument
{
    public const MIMES = ['application/pdf', 'image/jpeg', 'image/png'];

    public function __construct(private UploadSecurityService $uploadSecurity)
    {
    }

    /**
     * @return array{mime: string, units: int}
     *
     * @throws GuestAiRefusal
     */
    public function inspect(UploadedFile $file): array
    {
        // Sniffed, not read off the extension.
        $mime = $this->uploadSecurity->inspectUploadedFile($file)->mimeType;
        $mime = $mime === 'image/jpg' ? 'image/jpeg' : $mime;

        if (! in_array($mime, self::MIMES, true)) {
            throw GuestAiRefusal::type();
        }

        $units = $mime === 'application/pdf'
            ? (new PdfPageTool())->pageCount($file->getPathname())
            : $this->imageUnits($file, $mime);

        if ($units === null || $units < 1) {
            throw GuestAiRefusal::unreadable();
        }

        $max = max(1, (int) config('formy.guest_ai.max_pages', 3));

        if ($units > $max) {
            throw GuestAiRefusal::tooLong($max);
        }

        return ['mime' => $mime, 'units' => $units];
    }

    private function imageUnits(UploadedFile $file, string $mime): ?int
    {
        $bytes = $file->get();

        if (! is_string($bytes) || $bytes === '') {
            return null;
        }

        $slices = (new ImageTiler())->tiles($bytes, $mime);

        return $slices === null ? 1 : count($slices);
    }
}
