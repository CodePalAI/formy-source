<?php

declare(strict_types=1);

namespace App\Services\Pdf;

/**
 * What a PDF Chromium printed says about its images.
 *
 * Chromium prints an image that did not load as its broken-image icon: a
 * 14x16 image XObject (with a 14x16 soft mask). Formy's documents draw no
 * raster image that size, so one in a Formy PDF means an image was missing
 * when it was rendered. Chromium writes XObject dictionaries uncompressed,
 * so their sizes can be read without a PDF parser.
 */
final class PdfImageAudit
{
    public const BROKEN_IMAGE_ICON = '14x16';

    /**
     * Width x height of every image XObject, in file order.
     *
     * @return list<string>
     */
    public static function imageSizes(string $pdf): array
    {
        preg_match_all('#/Subtype\s*/Image\b.{0,600}?/Width\s+(\d+).{0,200}?/Height\s+(\d+)#s', $pdf, $matches, PREG_SET_ORDER);

        return array_map(fn (array $match) => $match[1] . 'x' . $match[2], $matches);
    }

    /** How many broken-image icons (and their masks) the PDF carries. */
    public static function brokenImageIcons(string $pdf): int
    {
        return count(array_filter(self::imageSizes($pdf), fn (string $size) => $size === self::BROKEN_IMAGE_ICON));
    }

    /** How many images in the PDF are something other than a broken-image icon. */
    public static function drawnImages(string $pdf): int
    {
        return count(self::imageSizes($pdf)) - self::brokenImageIcons($pdf);
    }
}
