<?php

namespace App\Service\Forms;

/**
 * A drawn signature as a public form posts it: a PNG or JPEG data URL.
 *
 * The value is stored as a file on the form owner's account and embedded in
 * the signed PDF, so only a real picture of a sane size gets through. Anything
 * else (HTML, an SVG, an executable named `.png`, or a hundred megabytes of
 * filler) used to be decoded loosely and stored as the signature, against the
 * owner's storage quota.
 */
final class SignatureDataUrl
{
    /**
     * Room for a stamped signature: the client posts the composite of the
     * stamp layer (up to SignatureStamps::MAX_LAYER_BYTES) and the drawing.
     */
    public const MAX_BYTES = 2 * \App\Services\Signature\SignatureStamps::MAX_LAYER_BYTES;

    public const MAX_SIDE = 8000;

    private const TYPES = [
        'image/png' => IMAGETYPE_PNG,
        'image/jpeg' => IMAGETYPE_JPEG,
    ];

    /**
     * @return array{bytes: string, mime: string, extension: string}|null
     */
    public static function decode(string $value): ?array
    {
        if (! preg_match('#^data:(image/(?:png|jpeg));base64,#', $value, $match)) {
            return null;
        }
        $mime = $match[1];
        $encoded = substr($value, strlen($match[0]));
        // Checked before decoding, so an oversized value costs no memory.
        if ($encoded === '' || strlen($encoded) > intdiv(self::MAX_BYTES * 4, 3) + 4) {
            return null;
        }

        $bytes = base64_decode($encoded, true);
        if ($bytes === false || $bytes === '' || strlen($bytes) > self::MAX_BYTES) {
            return null;
        }

        $magic = $mime === 'image/png' ? "\x89PNG\r\n\x1a\n" : "\xFF\xD8\xFF";
        $info = @getimagesizefromstring($bytes);
        if (! str_starts_with($bytes, $magic) || ! is_array($info) || ($info[2] ?? null) !== self::TYPES[$mime]
            || $info[0] < 1 || $info[1] < 1 || $info[0] > self::MAX_SIDE || $info[1] > self::MAX_SIDE) {
            return null;
        }

        return [
            'bytes' => $bytes,
            'mime' => $mime,
            'extension' => $mime === 'image/jpeg' ? '.jpg' : '.png',
        ];
    }
}
