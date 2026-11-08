<?php

namespace App\Service\Storage;

use Illuminate\Support\Str;

/**
 * Shared classification for media the nf-audio block must be able to upload and
 * play back.
 *
 * `finfo` sniffs by content, and several formats in the block's accept list do
 * not report an `audio/*` type: a `.webm` audio file is `video/webm`, `.m4a`
 * is `audio/x-m4a` but an MP4-branded one is `video/mp4`, and Ogg frequently
 * comes back as `application/ogg`. A naive `audio/` prefix test therefore
 * rejects formats we explicitly advertise as supported, so the container types
 * are enumerated here and reused by both the upload gate and the file server.
 */
final class AudioMimeTypes
{
    /**
     * Container formats that carry audio but are not sniffed as `audio/*`.
     */
    public const CONTAINER_MIME_TYPES = [
        'application/ogg',
        'video/mp4',
        'video/ogg',
        'video/webm',
        'video/x-m4v',
    ];

    public static function isAudio(string $mimeType): bool
    {
        $mimeType = strtolower(trim($mimeType));

        return Str::startsWith($mimeType, 'audio/')
            || in_array($mimeType, self::CONTAINER_MIME_TYPES, true);
    }

    /**
     * Whether a stored asset should be streamed inline rather than forced into
     * a download. Images are previewed in the browser and audio is played by
     * the nf-audio block's player; everything else stays an attachment.
     */
    public static function isInlineServable(string $mimeType): bool
    {
        return Str::startsWith(strtolower(trim($mimeType)), 'image/')
            || self::isAudio($mimeType);
    }
}
