<?php

namespace App\Service\Employees\Files;

use GdImage;

/**
 * Page images with GD: decode a photo or a browser-rendered page, turn it
 * upright, bound its size, and re-encode it as JPEG; and make thumbnails.
 *
 * Every method answers null rather than throwing for an image GD cannot read
 * (HEIC, a damaged file, something enormous): the page is then kept without
 * an image and shown as a document tile.
 */
class PageImages
{
    /** Decoding more pixels than this would take hundreds of megabytes of a worker. */
    public const MAX_SOURCE_PIXELS = 40_000_000;

    /**
     * An upright JPEG no longer than `$maxPx` on its long edge.
     *
     * @return array{bytes: string, width: int, height: int}|null
     */
    public function normalize(string $bytes, int $maxPx, int $quality = 85): ?array
    {
        $info = @getimagesizefromstring($bytes);
        if (! is_array($info) || $info[0] < 1 || $info[1] < 1 || $info[0] * $info[1] > self::MAX_SOURCE_PIXELS) {
            return null;
        }

        $image = @imagecreatefromstring($bytes);
        if (! $image instanceof GdImage) {
            return null;
        }

        if (($info[2] ?? null) === IMAGETYPE_JPEG) {
            $image = $this->orient($image, self::orientation($bytes));
        }

        $image = $this->flatten($image);
        $image = $this->bound($image, $maxPx);

        return $this->encode($image, $quality);
    }

    /** A JPEG thumbnail no longer than `$maxPx`. */
    public function thumbnail(string $jpeg, int $maxPx, int $quality = 78): ?string
    {
        $info = @getimagesizefromstring($jpeg);
        if (! is_array($info) || $info[0] * $info[1] > self::MAX_SOURCE_PIXELS) {
            return null;
        }
        $image = @imagecreatefromstring($jpeg);
        if (! $image instanceof GdImage) {
            return null;
        }

        $image = $this->bound($this->flatten($image), $maxPx);

        return $this->encode($image, $quality)['bytes'] ?? null;
    }

    /**
     * A JPEG no longer than `$maxPx`; the same bytes when it already fits.
     */
    public function fit(string $jpeg, int $maxPx, int $quality = 82): ?string
    {
        $info = @getimagesizefromstring($jpeg);
        if (! is_array($info)) {
            return null;
        }
        if (($info[2] ?? null) === IMAGETYPE_JPEG && max($info[0], $info[1]) <= $maxPx) {
            return $jpeg;
        }

        return $this->normalize($jpeg, $maxPx, $quality)['bytes'] ?? null;
    }

    /** @return array{width: int, height: int, jpeg: bool}|null */
    public static function dimensions(string $bytes): ?array
    {
        $info = @getimagesizefromstring($bytes);
        if (! is_array($info) || $info[0] < 1 || $info[1] < 1) {
            return null;
        }

        return ['width' => (int) $info[0], 'height' => (int) $info[1], 'jpeg' => ($info[2] ?? null) === IMAGETYPE_JPEG];
    }

    /**
     * The EXIF orientation of a JPEG (1–8; 1 when absent), read from its APP1
     * segment without the exif extension, which production does not have.
     */
    public static function orientation(string $jpeg): int
    {
        if (strncmp($jpeg, "\xFF\xD8", 2) !== 0) {
            return 1;
        }
        $length = strlen($jpeg);
        $offset = 2;
        while ($offset + 4 <= $length) {
            if ($jpeg[$offset] !== "\xFF") {
                return 1;
            }
            $marker = ord($jpeg[$offset + 1]);
            if ($marker === 0xD9 || $marker === 0xDA) {
                return 1;
            }
            $segment = unpack('n', substr($jpeg, $offset + 2, 2))[1];
            if ($marker === 0xE1 && substr($jpeg, $offset + 4, 6) === "Exif\0\0") {
                return self::tiffOrientation(substr($jpeg, $offset + 10, $segment - 8));
            }
            $offset += 2 + $segment;
        }

        return 1;
    }

    private static function tiffOrientation(string $tiff): int
    {
        if (strlen($tiff) < 8) {
            return 1;
        }
        $little = substr($tiff, 0, 2) === 'II';
        $short = fn (int $at) => strlen($tiff) >= $at + 2 ? unpack($little ? 'v' : 'n', substr($tiff, $at, 2))[1] : 0;
        $long = fn (int $at) => strlen($tiff) >= $at + 4 ? unpack($little ? 'V' : 'N', substr($tiff, $at, 4))[1] : 0;

        $ifd = $long(4);
        $entries = $short($ifd);
        for ($i = 0; $i < $entries && $i < 64; $i++) {
            $entry = $ifd + 2 + $i * 12;
            if ($short($entry) === 0x0112) {
                $value = $short($entry + 8);

                return $value >= 1 && $value <= 8 ? $value : 1;
            }
        }

        return 1;
    }

    private function orient(GdImage $image, int $orientation): GdImage
    {
        if ($orientation === 1) {
            return $image;
        }
        if (in_array($orientation, [2, 4, 5, 7], true)) {
            imageflip($image, IMG_FLIP_HORIZONTAL);
        }
        $angle = match ($orientation) {
            3, 4 => 180,
            5, 6 => 270,
            7, 8 => 90,
            default => 0,
        };
        if ($angle !== 0) {
            $rotated = imagerotate($image, $angle, 0);
            if ($rotated instanceof GdImage) {
                return $rotated;
            }
        }

        return $image;
    }

    /** Transparent areas become white, as on paper. */
    private function flatten(GdImage $image): GdImage
    {
        $width = imagesx($image);
        $height = imagesy($image);
        $canvas = imagecreatetruecolor($width, $height);
        imagefill($canvas, 0, 0, imagecolorallocate($canvas, 255, 255, 255));
        imagecopy($canvas, $image, 0, 0, 0, 0, $width, $height);

        return $canvas;
    }

    private function bound(GdImage $image, int $maxPx): GdImage
    {
        $width = imagesx($image);
        $height = imagesy($image);
        $long = max($width, $height);
        if ($maxPx < 1 || $long <= $maxPx) {
            return $image;
        }

        $scale = $maxPx / $long;
        $newWidth = max(1, (int) round($width * $scale));
        $newHeight = max(1, (int) round($height * $scale));
        $resized = imagecreatetruecolor($newWidth, $newHeight);
        imagecopyresampled($resized, $image, 0, 0, 0, 0, $newWidth, $newHeight, $width, $height);

        return $resized;
    }

    /** @return array{bytes: string, width: int, height: int}|null */
    private function encode(GdImage $image, int $quality): ?array
    {
        imageinterlace($image, false);
        ob_start();
        $ok = imagejpeg($image, null, max(30, min(95, $quality)));
        $bytes = (string) ob_get_clean();

        return $ok && $bytes !== '' ? ['bytes' => $bytes, 'width' => imagesx($image), 'height' => imagesy($image)] : null;
    }
}
