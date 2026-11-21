<?php

namespace App\Service\AI\Documents;

/**
 * Cuts a very tall image into page-shaped pieces the model can read.
 *
 * A full-length screenshot of a web form is a single image several screens
 * tall. The vision pass fits every image inside a fixed box before reading it,
 * so the taller the picture, the narrower it gets: a 1170x9000 screenshot
 * arrives about 266 pixels wide, and its labels are a few pixels high. Cut
 * into screen-sized pieces, each piece is read at the resolution a single
 * screenshot would be.
 *
 * Each cut is made along the calmest row of pixels near where a piece should
 * end - the blank space between two questions - so no line of text is split
 * and the pieces need not overlap. Overlapping pieces would put the same
 * question in front of the model twice, and when the pieces are read in
 * separate parts nobody would be in a position to notice.
 */
class ImageTiler
{
    /** Taller than this, relative to its width, and an image is cut. */
    public const TALL_RATIO = 2.5;

    /** Height of each piece, relative to the image's width - about one phone screen. */
    private const TILE_RATIO = 2.0;

    /** How far above the ideal cut the search for blank space may go, as a share of a piece. */
    private const SEARCH_SPAN = 0.25;

    /**
     * Beyond this the decoded bitmap alone would take hundreds of megabytes of
     * a worker's memory; such an image is sent whole instead.
     */
    private const MAX_PIXELS = 40_000_000;

    private const MAX_TILES = 12;

    /** Pixels sampled across each candidate row. */
    private const ROW_SAMPLES = 240;

    /** A row whose samples differ by no more than this is background. */
    private const CALM_SPREAD = 3;

    /** How far a blank band is followed to find its middle. */
    private const BAND_REACH = 80;

    /**
     * @return list<array{bytes: string, mime: string}>|null the pieces, or null to send the image as it is
     */
    public function tiles(string $bytes, string $mimeType): ?array
    {
        $size = @getimagesizefromstring($bytes);

        if (! is_array($size) || ($size[0] ?? 0) < 1 || ($size[1] ?? 0) < 1) {
            return null;
        }

        [$width, $height] = $size;

        if ($height / $width <= self::TALL_RATIO || $width * $height > self::MAX_PIXELS || ! $this->canDecode($mimeType)) {
            return null;
        }

        $source = @imagecreatefromstring($bytes);

        if ($source === false) {
            return null;
        }

        try {
            if (! imageistruecolor($source)) {
                imagepalettetotruecolor($source);
            }

            $pieceHeight = (int) max(round($width * self::TILE_RATIO), ceil($height / self::MAX_TILES));
            $cuts = $this->cuts($source, $width, $height, $pieceHeight);
            $tiles = [];

            for ($index = 0; $index < count($cuts) - 1; $index++) {
                $tile = imagecrop($source, [
                    'x' => 0,
                    'y' => $cuts[$index],
                    'width' => $width,
                    'height' => $cuts[$index + 1] - $cuts[$index],
                ]);

                if ($tile === false) {
                    return null;
                }

                try {
                    $encoded = $this->encode($tile, $mimeType);
                } finally {
                    imagedestroy($tile);
                }

                if ($encoded === null) {
                    return null;
                }

                $tiles[] = $encoded;
            }

            return count($tiles) > 1 ? $tiles : null;
        } finally {
            imagedestroy($source);
        }
    }

    /**
     * The rows to cut at, from 0 to the image's height.
     *
     * @return list<int>
     */
    private function cuts(\GdImage $image, int $width, int $height, int $pieceHeight): array
    {
        $cuts = [0];
        $top = 0;

        // The last piece may run a little long rather than leave a sliver.
        while ($height - $top > (int) round($pieceHeight * 1.2) && count($cuts) < self::MAX_TILES) {
            $ideal = $top + $pieceHeight;
            $earliest = $top + (int) round($pieceHeight * (1 - self::SEARCH_SPAN));
            $top = $this->calmestRow($image, $width, $height, $earliest, $ideal);
            $cuts[] = $top;
        }

        $cuts[] = $height;

        return $cuts;
    }

    /**
     * The row between `$from` and `$to` whose pixels vary least, preferring
     * the one nearest `$to`: a band of background is where a form puts the
     * space between one question and the next. The cut goes through the
     * middle of that band, so neither slice ends on the edge of a line of text.
     */
    private function calmestRow(\GdImage $image, int $width, int $height, int $from, int $to): int
    {
        $best = $to;
        $bestSpread = PHP_INT_MAX;

        for ($y = $to; $y >= $from; $y--) {
            $spread = $this->rowSpread($image, $width, $y, $bestSpread);

            if ($spread < $bestSpread) {
                $best = $y;
                $bestSpread = $spread;

                if ($bestSpread <= self::CALM_SPREAD) {
                    break;
                }
            }
        }

        if ($bestSpread > self::CALM_SPREAD) {
            return $best;
        }

        $top = $best;
        while ($top > $from && $best - $top < self::BAND_REACH && $this->rowSpread($image, $width, $top - 1, self::CALM_SPREAD + 1) <= self::CALM_SPREAD) {
            $top--;
        }

        $bottom = $best;
        while ($bottom < $height - 2 && $bottom - $best < self::BAND_REACH && $this->rowSpread($image, $width, $bottom + 1, self::CALM_SPREAD + 1) <= self::CALM_SPREAD) {
            $bottom++;
        }

        return intdiv($top + $bottom + 1, 2);
    }

    /**
     * How far apart the lightest and darkest sampled pixels of a row are,
     * giving up once it reaches `$enough`.
     */
    private function rowSpread(\GdImage $image, int $width, int $y, int $enough): int
    {
        $stride = max(1, intdiv($width, self::ROW_SAMPLES));
        $low = 255;
        $high = 0;

        for ($x = 0; $x < $width; $x += $stride) {
            $rgb = imagecolorat($image, $x, $y);
            $luma = (($rgb >> 16) & 0xFF) * 0.299 + (($rgb >> 8) & 0xFF) * 0.587 + ($rgb & 0xFF) * 0.114;
            // Seen on white, the way a viewer shows it: a transparent
            // background is blank, and the text drawn on it is not.
            $luma = (int) ($luma + (255 - $luma) * ((($rgb >> 24) & 0x7F) / 127));
            $low = min($low, $luma);
            $high = max($high, $luma);

            if ($high - $low >= $enough) {
                break;
            }
        }

        return $high - $low;
    }

    private function canDecode(string $mimeType): bool
    {
        if (! function_exists('imagecreatefromstring') || ! function_exists('imagecrop')) {
            return false;
        }

        $info = function_exists('gd_info') ? gd_info() : [];

        return match ($mimeType) {
            'image/jpeg', 'image/jpg' => (bool) ($info['JPEG Support'] ?? false),
            'image/png' => (bool) ($info['PNG Support'] ?? false),
            'image/webp' => (bool) ($info['WebP Support'] ?? false),
            'image/gif' => (bool) ($info['GIF Read Support'] ?? false),
            default => false,
        };
    }

    /**
     * A photograph stays a JPEG. Anything else becomes a PNG, which keeps a
     * transparent background transparent - as a JPEG it would turn black, and
     * so would the black text drawn on it.
     *
     * @return array{bytes: string, mime: string}|null
     */
    private function encode(\GdImage $tile, string $mimeType): ?array
    {
        $jpeg = in_array($mimeType, ['image/jpeg', 'image/jpg'], true) && function_exists('imagejpeg');

        ob_start();

        try {
            if (! $jpeg) {
                imagesavealpha($tile, true);
            }
            $ok = $jpeg ? imagejpeg($tile, null, 88) : imagepng($tile, null, 6);
            $bytes = ob_get_contents();
        } finally {
            ob_end_clean();
        }

        if (! $ok || ! is_string($bytes) || $bytes === '') {
            return null;
        }

        return ['bytes' => $bytes, 'mime' => $jpeg ? 'image/jpeg' : 'image/png'];
    }
}
