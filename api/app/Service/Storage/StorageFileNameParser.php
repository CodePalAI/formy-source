<?php

namespace App\Service\Storage;

use Illuminate\Support\Str;

/**
 * Used
 * File can have 2 formats:
 * - file_name-{uuid}.{ext}
 * - {uuid}
 */
class StorageFileNameParser
{
    /**
     * The most a form asset's readable name may take up in its URL, where
     * every byte of a non-ASCII letter is three characters (`%D7`).
     */
    public const ASSET_NAME_MAX_URL_LENGTH = 120;

    /** Longer than any real file type; anything past it was not one. */
    public const ASSET_EXTENSION_MAX_LENGTH = 10;

    public ?string $uuid = null;

    public ?string $fileName = null;

    public ?string $extension = null;

    public function __construct(string $fileName)
    {
        $this->parseFileName($fileName);
    }

    /**
     * If we have parsed a file name and an extension, we keep the same and append uuid to avoid collisions
     * Otherwise we just return the uuid
     */
    public function getMovedFileName(): ?string
    {
        if ($this->fileName && $this->extension) {
            // The extension comes after the upload's UUID. With a separator in
            // it, basename() below would cut the UUID away and keep a name the
            // request chose - checked as one upload while the bytes of another
            // were stored under it. No file type has one, and no stored name
            // does either (each was cut to its last segment when it was
            // stored), so refusing it changes no name already saved.
            if (strpbrk($this->extension, '/\\') !== false) {
                return null;
            }

            $fileName = mb_substr($this->fileName, 0, 50) . '_' . $this->uuid . '.' . $this->extension;
            $fileName = preg_replace('#\p{C}+#u', '', $fileName); // avoid CorruptedPathDetected exceptions

            // Both halves are parsed straight out of a request parameter, so
            // either can carry path separators. Callers treat the result as a
            // single object name and concatenate it onto their own prefix, so
            // strip any directory part before it can escape that prefix.
            $fileName = basename(str_replace('\\', '/', $fileName));

            return $fileName ? S3KeyCleaner::sanitize($fileName) : null;
        }

        return $this->uuid;
    }

    /**
     * The name a form asset is stored under - also the last segment of the
     * URL a form saves for it (logo, cover, an option's image).
     *
     * `getMovedFileName()` keeps fifty characters of the original name, and the
     * URL percent-encodes every Hebrew letter as six: a logo named after a long
     * Hebrew file came back as a 309-character URL, longer than the column the
     * form saved it in (B-H03). Here the readable part is cut to what fits
     * {@see ASSET_NAME_MAX_URL_LENGTH} once encoded, at the end of a word where
     * there is one. A name already that short is exactly the moved name.
     *
     * The extension must be letters and digits, at most
     * {@see ASSET_EXTENSION_MAX_LENGTH} of them; anything else gives way to
     * `$fallbackExtension`, the type the content was sniffed as. It is the one
     * part of the name a request controls after the upload's UUID, so it may
     * not carry a path separator that would make the stored name something
     * other than this upload's own.
     *
     * Submission files keep `getMovedFileName()`: their stored names are worked
     * out from it again on every edit, so it must not change.
     */
    public function getAssetFileName(?string $fallbackExtension = null): ?string
    {
        if ($this->uuid === null) {
            return null;
        }

        if (! ($this->fileName && $this->extension)) {
            return $this->uuid;
        }

        $extension = self::assetExtension($this->extension) ?? self::assetExtension((string) $fallbackExtension);

        if ($extension === null) {
            return $this->uuid;
        }

        $suffix = '_' . $this->uuid . '.' . $extension;
        $fileName = preg_replace('#\p{C}+#u', '', mb_substr($this->fileName, 0, 50) . $suffix);
        if (! is_string($fileName)) {
            return null;
        }
        $fileName = S3KeyCleaner::sanitize(basename(str_replace('\\', '/', $fileName)));

        // The UUID and extension are safe characters, so they survive the
        // clean-up whole; the readable part before them is what gets cut.
        $at = strrpos($fileName, '_' . $this->uuid . '.');
        if ($at === false) {
            return $this->uuid;
        }

        $readable = substr($fileName, 0, $at);
        $fitted = self::fitToUrl($readable, self::ASSET_NAME_MAX_URL_LENGTH);

        if ($fitted !== $readable) {
            // Cut inside a word: end on the word before it, when there is one.
            if (! in_array(mb_substr($readable, mb_strlen($fitted), 1), ['-', '_', '.'], true)) {
                $fitted = preg_replace('/[-_.]+[^-_.]*$/u', '', $fitted) ?: $fitted;
            }
            $fitted = rtrim($fitted, '-_.');
        }

        return $fitted === '' ? $this->uuid : $fitted . substr($fileName, $at);
    }

    private static function assetExtension(string $extension): ?string
    {
        return preg_match('/^[\p{L}\p{N}]{1,' . self::ASSET_EXTENSION_MAX_LENGTH . '}$/u', $extension) === 1
            ? $extension
            : null;
    }

    /**
     * The longest start of `$text` whose percent-encoded form fits `$limit`.
     */
    private static function fitToUrl(string $text, int $limit): string
    {
        $fitted = '';
        $length = 0;

        foreach (mb_str_split($text) as $character) {
            $length += strlen(rawurlencode($character));

            if ($length > $limit) {
                break;
            }

            $fitted .= $character;
        }

        return $fitted;
    }

    private function parseFileName(string $fileName)
    {
        if (Str::isUuid($fileName)) {
            $this->uuid = $fileName;

            return;
        }

        if (!str_contains($fileName, '_')) {
            return;
        }

        $candidateString = substr($fileName, strrpos($fileName, '_') + 1);
        if (
            !str_contains($candidateString, '.')
            || !Str::isUuid(substr($candidateString, 0, strpos($candidateString, '.')))
        ) {
            return;
        }

        try {
            $this->uuid = substr($candidateString, 0, strpos($candidateString, '.'));
            $this->fileName = substr($fileName, 0, strrpos($fileName, '_'));
            // get everything after the last dot
            $this->extension = substr($candidateString, strrpos($candidateString, '.') + 1);
        } catch (\Exception $e) {
            return;
        }
    }

    public static function parse(string $fileName): self
    {
        return new self($fileName);
    }
}
