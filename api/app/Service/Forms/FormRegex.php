<?php

namespace App\Service\Forms;

/**
 * Compiles a regular expression typed by a form owner into one PCRE can run.
 *
 * The browser is where these patterns get written and tested: the builder
 * evaluates them with `new RegExp(value)`, which takes a bare pattern with no
 * delimiters. PHP needs delimiters, so the pattern has to be wrapped before
 * `preg_match` sees it -- and the wrapping is where the two engines drift
 * apart. Everything here exists to keep that drift as small as PCRE allows.
 */
class FormRegex
{
    /**
     * Long patterns are the ones that make PCRE do exponential work, and no
     * legitimate field-format check comes anywhere near this.
     */
    public const MAX_PATTERN_LENGTH = 1000;

    /**
     * Wrapping in `/.../` -- the obvious choice, and what this used to do --
     * silently breaks the single most common pattern an Israeli form owner
     * writes: `^\d{2}/\d{2}/\d{4}$` for a DD/MM/YYYY date. The bare slashes
     * close the expression early, PCRE rejects the result, and the condition
     * evaluates to "no match" forever. The form owner sees it working in the
     * builder preview -- JavaScript needs no delimiters and doesn't care --
     * publishes, and never finds out.
     *
     * So the delimiter is chosen rather than assumed: the first character the
     * pattern doesn't already contain. Patterns without slashes compile
     * byte-for-byte as they did before.
     */
    private const DELIMITERS = ['/', '~', '#', '%', '!', '@', ';', '`', '='];

    /**
     * Returns a runnable PCRE expression, or null if the pattern cannot be
     * expressed safely.
     */
    public static function compile(?string $pattern): ?string
    {
        if ($pattern === null || $pattern === '') {
            return null;
        }

        if (mb_strlen($pattern) > self::MAX_PATTERN_LENGTH) {
            return null;
        }

        $delimiter = null;
        foreach (self::DELIMITERS as $candidate) {
            if (!str_contains($pattern, $candidate)) {
                $delimiter = $candidate;
                break;
            }
        }

        // A pattern containing every delimiter we know is pathological rather
        // than merely awkward; there is nothing sensible to fall back to.
        if ($delimiter === null) {
            return null;
        }

        // The `u` modifier is not optional for a Hebrew-first product. Without
        // it PCRE counts bytes, so `^.{4}$` rejects "שלום" -- four characters,
        // eight bytes -- while the browser, which counts characters, accepts
        // it. That split makes the client show a field and the server disagree,
        // and since these same conditions drive submission validation it can
        // reject a perfectly valid Hebrew answer.
        //
        // The modifier also switches on PCRE_UCP, which JavaScript has no
        // equivalent for: `\d` starts matching Arabic-Indic digits and `\w`
        // starts matching Hebrew letters, neither of which `new RegExp` does.
        // PCRE offers no way to keep UTF-8 mode and drop UCP, and rewriting the
        // owner's `\d` into `[0-9]` needs a real parser to get character
        // classes right, so the difference stands. It is the safe direction to
        // be wrong in: the browser is stricter, so anything reaching this check
        // has already passed the narrower one.
        return $delimiter . $pattern . $delimiter . 'u';
    }

    /**
     * Runs a form owner's pattern against a value.
     *
     * Returns null -- not false -- when the pattern cannot run at all, so
     * callers can tell "this said no" apart from "this was never a question",
     * and decide for themselves which way a broken pattern should fall.
     */
    public static function matches(?string $pattern, string $value): ?bool
    {
        $compiled = self::compile($pattern);

        if ($compiled === null) {
            return null;
        }

        // preg_match warns rather than throws on a malformed pattern, and a
        // warning in a queued job is a warning nobody reads.
        set_error_handler(static function (int $severity, string $message): never {
            throw new \ErrorException($message, 0, $severity);
        });

        try {
            $result = preg_match($compiled, $value);
        } catch (\Throwable) {
            return null;
        } finally {
            restore_error_handler();
        }

        // False means the pattern gave up part-way -- backtrack limit, bad
        // UTF-8 in the value -- which is not the same as "did not match".
        return $result === false ? null : $result === 1;
    }

    /**
     * Whether a pattern is safe to store on a form.
     */
    public static function isValid(?string $pattern): bool
    {
        return self::matches($pattern, '') !== null;
    }
}
