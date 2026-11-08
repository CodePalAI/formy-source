<?php

namespace App\Service\Forms;

/**
 * Formy is Hebrew-first, so most rendered surfaces (notification emails, chat
 * integrations) resolve their text against an RTL base direction.
 *
 * A value made of two numeric runs joined by a bidi-neutral character does not
 * bind together under the Unicode Bidi Algorithm, so its parts are laid out
 * right-to-left and reach the reader reversed: `06/08/2026 00:05` renders as
 * `00:05 06/08/2026`, and `06/08/2026 - 10/08/2026` puts the end date first.
 *
 * Wrapping such a value in an LTR isolate (U+2066 … U+2069) pins its internal
 * order without touching the direction of the surrounding sentence.
 *
 * Only apply this to values headed for a human-reading surface. Exports,
 * spreadsheets and webhook payloads must stay free of control characters — see
 * `FormSubmissionFormatter::isolateRtlUnsafeValues()`.
 */
class BidiIsolate
{
    /** Left-to-Right Isolate: opens a run laid out LTR, isolated from its context. */
    public const LRI = "\u{2066}";

    /** Pop Directional Isolate: closes the innermost isolate. */
    public const PDI = "\u{2069}";

    public static function ltr(?string $text): string
    {
        $value = $text ?? '';

        return $value === '' ? '' : self::LRI . $value . self::PDI;
    }

    /**
     * Removes directional isolates. Useful for assertions and for any consumer
     * that needs the bare value back.
     */
    public static function strip(?string $text): string
    {
        return preg_replace('/[\x{2066}-\x{2069}]/u', '', $text ?? '') ?? '';
    }
}
