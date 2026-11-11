<?php

namespace App\Service\Storage;

use Illuminate\Support\Facades\File;

class S3KeyCleaner
{
    public static function sanitize($objectKey, $separator = '-')
    {
        return (new self())->sanitizeS3Key($objectKey, $separator);
    }

    public function replaceLatinCharacters($value)
    {
        // Load the latin map
        $latinMap = json_decode(File::get(resource_path('data/latin-map.json')), true);

        $result = '';
        $length = mb_strlen($value);
        for ($i = 0; $i < $length; $i++) {
            $char = mb_substr($value, $i, 1);
            $result .= array_key_exists($char, $latinMap) ? $latinMap[$char] : $char;
        }
        return $result;
    }

    /**
     * Formy patch: the allowlist is Unicode-aware.
     *
     * Upstream allowlisted ASCII only, which deleted every Hebrew character
     * from an uploaded filename — `חוזה שכירות.pdf` was stored as `-.pdf`.
     * In a Hebrew-first product that destroys the one piece of the upload the
     * form owner actually recognises.
     *
     * `\p{L}` (letters) and `\p{M}` (combining marks, e.g. niqqud) are added so
     * every script survives; `\p{N}` replaces the ASCII `0-9` range for the
     * same reason. Latin scripts are unaffected because
     * `replaceLatinCharacters()` still transliterates them to ASCII first.
     *
     * Everything genuinely unsafe stays excluded: `?`, `#`, `%`, `&`, `+`, `:`,
     * `"`, `<`, `>`, `\`, `/` and — critically — the whole `\p{C}` category, so
     * bidi overrides such as U+202E cannot be used to disguise a file extension.
     *
     * `/` in particular must never be allowed: this sanitizes a single object
     * *name*, and every caller concatenates it onto a prefix of its own
     * (`assets/forms/<name>`). Permitting a separator let a `../../` name walk
     * out of that prefix and overwrite another tenant's objects.
     *
     * Keep in sync with `FilenameUrlEncoder::isPlausibleFilename()`.
     */
    private const SAFE_CHARACTERS = '/[^\p{L}\p{M}\p{N}! _\\.\\*\'\\(\\)\\-]/u';

    private function removeIllegalCharacters($value)
    {
        return preg_replace(self::SAFE_CHARACTERS, '', $value);
    }

    private function isValidSeparator($separator)
    {
        return $separator && !preg_match(self::SAFE_CHARACTERS, $separator);
    }

    public function sanitizeS3Key($objectKey, $separator = '-')
    {
        if (!$this->isValidSeparator($separator)) {
            throw new \Exception("{$separator} is not a valid separator");
        }

        if (!$objectKey || (!is_string($objectKey) && !is_numeric($objectKey))) {
            throw new \Exception("Invalid object key: Expected non-empty string or number, received " . (is_object($objectKey) ? get_class($objectKey) : gettype($objectKey)));
        }

        if (is_numeric($objectKey)) {
            return strval($objectKey);
        }

        return str_replace(' ', $separator, $this->removeIllegalCharacters($this->replaceLatinCharacters(trim($objectKey))));
    }
}
