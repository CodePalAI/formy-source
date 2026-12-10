<?php

namespace App\Service\Storage;

/**
 * Removes the metadata a phone camera writes into a photo (GPS position,
 * device, owner name, timestamps, embedded thumbnails) without re-encoding
 * the picture.
 *
 * A photo of an ID card uploaded to a form, or a cover image placed on a
 * public form, would otherwise carry where it was taken to everyone who can
 * download it. The pixels are copied byte for byte, so quality and colour
 * profile are kept. A JPEG keeps its EXIF orientation as a minimal EXIF block
 * of its own, so a portrait photo is not shown sideways.
 *
 * Anything it cannot read with certainty is returned unchanged: the upload has
 * already been inspected, and a stripper that guesses can corrupt the image.
 */
final class ImageMetadataStripper
{
    /** JPEG segments that carry metadata rather than the picture. */
    private const JPEG_DROPPED_MARKERS = [
        0xE1, // APP1: EXIF, XMP
        0xEC, // APP12: Ducky / camera notes
        0xED, // APP13: Photoshop IRB, IPTC
        0xFE, // COM
    ];

    /** PNG chunks that carry metadata rather than the picture. */
    private const PNG_DROPPED_CHUNKS = ['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME'];

    public function strip(string $contents, string $mimeType): string
    {
        return match (strtolower($mimeType)) {
            'image/jpeg', 'image/jpg', 'image/pjpeg' => $this->stripJpeg($contents) ?? $contents,
            'image/png' => $this->stripPng($contents) ?? $contents,
            default => $contents,
        };
    }

    public static function handles(string $mimeType): bool
    {
        return in_array(strtolower($mimeType), ['image/jpeg', 'image/jpg', 'image/pjpeg', 'image/png'], true);
    }

    private function stripJpeg(string $data): ?string
    {
        $length = strlen($data);
        if ($length < 4 || substr($data, 0, 2) !== "\xFF\xD8") {
            return null;
        }

        $head = '';
        $kept = '';
        $orientation = null;
        $position = 2;

        while ($position < $length) {
            if ($data[$position] !== "\xFF") {
                return null;
            }
            while ($position < $length && $data[$position] === "\xFF") {
                $position++;
            }
            if ($position >= $length) {
                return null;
            }
            $marker = ord($data[$position]);
            $start = $position - 1;
            $position++;

            // Start of scan: the rest is image data, copied as it is.
            if ($marker === 0xDA) {
                $segment = "\xFF" . substr($data, $start + 1);

                return "\xFF\xD8" . $head . $this->orientationSegment($orientation) . $kept . $segment;
            }
            if ($marker === 0x01 || ($marker >= 0xD0 && $marker <= 0xD7)) {
                $kept .= "\xFF" . chr($marker);

                continue;
            }
            if ($marker === 0xD9 || $position + 2 > $length) {
                return null;
            }

            $segmentLength = unpack('n', substr($data, $position, 2))[1];
            if ($segmentLength < 2 || $position + $segmentLength > $length) {
                return null;
            }
            $payload = substr($data, $position + 2, $segmentLength - 2);
            $segment = "\xFF" . chr($marker) . substr($data, $position, $segmentLength);
            $position += $segmentLength;

            if ($marker === 0xE1 && str_starts_with($payload, "Exif\0\0")) {
                $orientation ??= $this->exifOrientation(substr($payload, 6));
            }
            if (in_array($marker, self::JPEG_DROPPED_MARKERS, true)) {
                continue;
            }
            // JFIF stays first, where readers expect it.
            if ($marker === 0xE0 && $kept === '' && $head === '') {
                $head = $segment;

                continue;
            }
            $kept .= $segment;
        }

        return null;
    }

    private function exifOrientation(string $tiff): ?int
    {
        if (strlen($tiff) < 8) {
            return null;
        }
        $order = substr($tiff, 0, 2);
        if ($order !== 'II' && $order !== 'MM') {
            return null;
        }
        $short = $order === 'II' ? 'v' : 'n';
        $long = $order === 'II' ? 'V' : 'N';

        $ifd = unpack($long, substr($tiff, 4, 4))[1];
        if ($ifd + 2 > strlen($tiff)) {
            return null;
        }
        $count = unpack($short, substr($tiff, $ifd, 2))[1];
        for ($i = 0; $i < $count; $i++) {
            $entry = $ifd + 2 + $i * 12;
            if ($entry + 12 > strlen($tiff)) {
                return null;
            }
            if (unpack($short, substr($tiff, $entry, 2))[1] === 0x0112) {
                $value = unpack($short, substr($tiff, $entry + 8, 2))[1];

                return $value >= 1 && $value <= 8 ? $value : null;
            }
        }

        return null;
    }

    /** A 34-byte APP1 holding one IFD0 entry: Orientation. */
    private function orientationSegment(?int $orientation): string
    {
        if ($orientation === null || $orientation === 1) {
            return '';
        }

        $tiff = 'MM' . pack('n', 42) . pack('N', 8)
            . pack('n', 1)
            . pack('n', 0x0112) . pack('n', 3) . pack('N', 1) . pack('n', $orientation) . "\0\0"
            . pack('N', 0);
        $payload = "Exif\0\0" . $tiff;

        return "\xFF\xE1" . pack('n', strlen($payload) + 2) . $payload;
    }

    private function stripPng(string $data): ?string
    {
        $signature = "\x89PNG\r\n\x1A\n";
        if (!str_starts_with($data, $signature)) {
            return null;
        }

        $length = strlen($data);
        $output = $signature;
        $position = 8;
        while ($position + 12 <= $length) {
            $chunkLength = unpack('N', substr($data, $position, 4))[1];
            $type = substr($data, $position + 4, 4);
            $end = $position + 12 + $chunkLength;
            if ($end > $length) {
                return null;
            }
            if (!in_array($type, self::PNG_DROPPED_CHUNKS, true)) {
                $output .= substr($data, $position, 12 + $chunkLength);
            }
            $position = $end;
            if ($type === 'IEND') {
                return $output;
            }
        }

        return null;
    }
}
