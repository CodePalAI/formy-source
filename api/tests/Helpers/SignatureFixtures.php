<?php

namespace Tests\Helpers;

/**
 * A drawn signature the way a public form posts it. Submissions refuse any
 * `data:` value that is not a real PNG or JPEG (SignatureDataUrl), so tests
 * use a real 1x1 PNG. Bytes after IEND keep two fixtures apart, or make one
 * as large as a test needs, without making the picture invalid.
 */
final class SignatureFixtures
{
    public const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

    public static function png(string $trailer = ''): string
    {
        return 'data:image/png;base64,' . base64_encode(base64_decode(self::PNG_1X1) . $trailer);
    }
}
