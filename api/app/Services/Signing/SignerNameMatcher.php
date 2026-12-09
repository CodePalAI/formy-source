<?php

namespace App\Services\Signing;

/**
 * Compares the name a signer typed with the name the document was sent to.
 *
 * The comparison is informational, never a gate: people type nicknames, add a
 * middle name or drop the niqqud, and refusing them would only push the real
 * signer away. The certificate records whether the two agree so a reader can
 * see it, and the statement itself remains the signer's own declaration —
 * not proof of who they are.
 */
final class SignerNameMatcher
{
    /**
     * Trimmed, with runs of whitespace collapsed, and control characters
     * removed. This is the form that is stored and printed.
     */
    public static function clean(?string $name): string
    {
        $name = (string) $name;
        $name = (string) preg_replace('/[\p{Cc}\p{Cf}]+/u', '', $name);

        return trim((string) preg_replace('/\s+/u', ' ', $name));
    }

    /**
     * The comparison key: case-folded, without niqqud or other combining
     * marks, and without punctuation, so "ישראל ישראלי" and "יִשְׂרָאֵל  ישראלי."
     * compare equal.
     */
    public static function normalize(?string $name): string
    {
        $name = self::clean($name);

        if (class_exists(\Normalizer::class)) {
            $decomposed = \Normalizer::normalize($name, \Normalizer::FORM_D);
            if (is_string($decomposed)) {
                $name = $decomposed;
            }
        }

        $name = (string) preg_replace('/\p{Mn}+/u', '', $name);
        $name = (string) preg_replace('/[\p{P}\p{S}]+/u', ' ', $name);
        $name = trim((string) preg_replace('/\s+/u', ' ', $name));

        return mb_strtolower($name);
    }

    /**
     * Null when there is nothing to compare against.
     */
    public static function matches(?string $typed, ?string $expected): ?bool
    {
        $expected = self::normalize($expected);

        if ($expected === '') {
            return null;
        }

        return self::normalize($typed) === $expected;
    }
}
