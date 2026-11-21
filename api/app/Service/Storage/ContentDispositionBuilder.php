<?php

namespace App\Service\Storage;

use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\HeaderUtils;

/**
 * Builds RFC 6266 compliant Content-Disposition header values.
 *
 * S3 rejects presigned `response-content-disposition` values that cannot be
 * represented in ISO-8859-1, which breaks downloads whenever the filename
 * contains Hebrew (or any other non-Latin-1) characters. Emitting an ASCII
 * fallback plus a `filename*=UTF-8''` parameter keeps the header ASCII-only
 * while browsers still restore the original name.
 */
class ContentDispositionBuilder
{
    public static function attachment(string $filename): string
    {
        return HeaderUtils::makeDisposition(
            HeaderUtils::DISPOSITION_ATTACHMENT,
            $filename,
            self::fallbackName($filename)
        );
    }

    private static function fallbackName(string $filename): string
    {
        $fallback = str_replace(['%', '/', '\\', '"'], '', Str::ascii($filename));
        $fallback = preg_replace('/[^\x20-\x7e]/', '', $fallback) ?? '';
        $fallback = trim(preg_replace('/\s+/', ' ', $fallback) ?? '');
        $fallback = trim(preg_replace('/-{2,}/', '-', $fallback) ?? '', '- ');

        // A fully non-Latin name transliterates to nothing but its extension,
        // so `טופס בקשה.pdf` reduces to `.pdf` — which is not an empty string
        // and so used to pass straight through. Clients that ignore `filename*`
        // then save a file called `.pdf`: hidden on macOS and Linux, and
        // nameless everywhere. Hebrew is the default language of this product,
        // so that is the common case here, not the edge case.
        if ($fallback === '' || str_starts_with($fallback, '.')) {
            $fallback = 'download' . $fallback;
        }

        return $fallback;
    }
}
