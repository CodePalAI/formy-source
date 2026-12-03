<?php

namespace App\Service\Storage;

/**
 * Bytes as the plans sell them: decimal units, "50MB", "5GB", "1.5GB".
 *
 * The plan matrix and the app's storage meter count a megabyte as a million
 * bytes, so an email that said "47.7MB" for Free's 50MB would contradict the
 * pricing page in the owner's other tab.
 */
final class StorageSize
{
    public static function label(int $bytes): string
    {
        $bytes = max(0, $bytes);
        $megabytes = (int) round($bytes / 1_000_000);

        if ($megabytes < 1000) {
            return $megabytes.'MB';
        }

        $gigabytes = number_format(round($bytes / 1_000_000_000, 1), 1, '.', '');

        return (str_ends_with($gigabytes, '.0') ? substr($gigabytes, 0, -2) : $gigabytes).'GB';
    }
}
