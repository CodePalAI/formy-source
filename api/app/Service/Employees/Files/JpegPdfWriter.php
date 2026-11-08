<?php

namespace App\Service\Employees\Files;

use InvalidArgumentException;

/**
 * Wraps JPEG images into a PDF, one page per image, without any library.
 *
 * Each image is embedded as it is (DCTDecode: the JPEG bytes are the image
 * stream, nothing is re-encoded) and fitted inside an A4 page with a small
 * margin; a landscape image gets a landscape page, so an ID card photo is not
 * shrunk to a strip. The output is a plain PDF 1.4 any reader opens and qpdf
 * can merge with other PDFs.
 */
final class JpegPdfWriter
{
    private const A4_SHORT = 595.28;

    private const A4_LONG = 841.89;

    private const MARGIN = 18.0;

    /**
     * @param  list<string>  $jpegs  JPEG bytes, one page each
     *
     * @throws InvalidArgumentException when a page is not a JPEG
     */
    public static function write(array $jpegs): string
    {
        if ($jpegs === []) {
            throw new InvalidArgumentException('A PDF needs at least one page.');
        }

        $images = [];
        foreach (array_values($jpegs) as $i => $bytes) {
            $info = is_string($bytes) && $bytes !== '' ? @getimagesizefromstring($bytes) : false;
            if (! is_array($info) || ($info[2] ?? null) !== IMAGETYPE_JPEG || $info[0] < 1 || $info[1] < 1) {
                throw new InvalidArgumentException('Page ' . ($i + 1) . ' is not a JPEG image.');
            }
            $images[] = [
                'bytes' => $bytes,
                'width' => (int) $info[0],
                'height' => (int) $info[1],
                'channels' => (int) ($info['channels'] ?? 3),
                'bits' => (int) ($info['bits'] ?? 8),
            ];
        }

        $count = count($images);
        // Object numbers: 1 catalog, 2 page tree, 3 info, then three per page
        // (page, content stream, image).
        $pageObject = fn (int $i) => 4 + $i * 3;

        $objects = [];
        $objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
        $kids = implode(' ', array_map(fn (int $i) => $pageObject($i) . ' 0 R', range(0, $count - 1)));
        $objects[2] = '<< /Type /Pages /Kids [' . $kids . '] /Count ' . $count . ' >>';
        $objects[3] = '<< /Producer (Formy) /CreationDate (D:' . gmdate('YmdHis') . "Z) >>";

        foreach ($images as $i => $image) {
            $landscape = $image['width'] > $image['height'];
            $pageWidth = $landscape ? self::A4_LONG : self::A4_SHORT;
            $pageHeight = $landscape ? self::A4_SHORT : self::A4_LONG;

            $scale = min(($pageWidth - 2 * self::MARGIN) / $image['width'], ($pageHeight - 2 * self::MARGIN) / $image['height']);
            $drawWidth = $image['width'] * $scale;
            $drawHeight = $image['height'] * $scale;
            $x = ($pageWidth - $drawWidth) / 2;
            $y = ($pageHeight - $drawHeight) / 2;

            $page = $pageObject($i);
            $content = sprintf("q %s 0 0 %s %s %s cm /Im0 Do Q\n", self::num($drawWidth), self::num($drawHeight), self::num($x), self::num($y));

            $objects[$page] = sprintf(
                '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %s %s] /Resources << /XObject << /Im0 %d 0 R >> /ProcSet [/PDF /ImageC /ImageB] >> /Contents %d 0 R >>',
                self::num($pageWidth),
                self::num($pageHeight),
                $page + 2,
                $page + 1,
            );
            $objects[$page + 1] = '<< /Length ' . strlen($content) . " >>\nstream\n" . $content . "\nendstream";

            [$colorSpace, $decode] = match ($image['channels']) {
                1 => ['/DeviceGray', ''],
                // Adobe writes CMYK JPEGs inverted; the decode array turns them back.
                4 => ['/DeviceCMYK', ' /Decode [1 0 1 0 1 0 1 0]'],
                default => ['/DeviceRGB', ''],
            };
            $objects[$page + 2] = sprintf(
                "<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace %s /BitsPerComponent %d%s /Filter /DCTDecode /Length %d >>\nstream\n",
                $image['width'],
                $image['height'],
                $colorSpace,
                $image['bits'] > 0 ? $image['bits'] : 8,
                $decode,
                strlen($image['bytes']),
            ) . $image['bytes'] . "\nendstream";
        }

        ksort($objects);
        $pdf = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
        $offsets = [];
        foreach ($objects as $number => $body) {
            $offsets[$number] = strlen($pdf);
            $pdf .= $number . " 0 obj\n" . $body . "\nendobj\n";
        }

        $size = max(array_keys($objects)) + 1;
        $xref = strlen($pdf);
        $pdf .= "xref\n0 " . $size . "\n0000000000 65535 f \n";
        for ($n = 1; $n < $size; $n++) {
            $pdf .= sprintf("%010d 00000 n \n", $offsets[$n] ?? 0);
        }
        $pdf .= "trailer\n<< /Size " . $size . " /Root 1 0 R /Info 3 0 R >>\nstartxref\n" . $xref . "\n%%EOF\n";

        return $pdf;
    }

    private static function num(float $value): string
    {
        return rtrim(rtrim(number_format($value, 2, '.', ''), '0'), '.');
    }
}
