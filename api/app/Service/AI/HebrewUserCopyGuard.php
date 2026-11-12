<?php

namespace App\Service\AI;

final class HebrewUserCopyGuard
{
    private const USER_COPY_KEYS = [
        'closed_text',
        'content',
        'description',
        'editable_submissions_button_text',
        // The two halves of a notification email. Repairable rather than
        // substantive: both have a Hebrew default behind them, in the sidebar
        // and in the AI builder alike, so dropping an English one restores the
        // default instead of sending the owner an English email from a Hebrew
        // form.
        'email_content',
        'empty_text',
        'error_message',
        'focused_next_button_text',
        'help',
        'label',
        'max_submissions_reached_text',
        'name',
        'negative_text',
        'next_btn_text',
        'page_description',
        'page_title',
        'placeholder',
        'previous_btn_text',
        're_fill_button_text',
        'subject',
        'submit_button_text',
        'submitted_text',
        'success_cta_text',
        'text',
        'title',
    ];

    private const ALLOWED_LATIN_ONLY_VALUES = [
        'Activepieces',
        'API',
        'CAPTCHA',
        'CRM',
        'CSAT',
        'CSS',
        'CSV',
        'Discord',
        'Facebook',
        'Formy',
        'GitHub',
        'Google',
        'Google Forms',
        'Google Sheets',
        'HTML',
        'Instagram',
        'JSON',
        'LinkedIn',
        'NPS',
        'OAuth',
        'PDF',
        'Slack',
        'SSO',
        'Stripe',
        'Telegram',
        'URL',
        'UUID',
        'WhatsApp',
        'Zapier',
        'n8n',
    ];

    /**
     * The copy that *is* the answer to what the user asked for. There is no
     * default to fall back to - a block with no name is not a block, and a form
     * with no title is not a form - so copy under one of these keys is kept as
     * the model wrote it rather than dropped.
     *
     * Everything else in {@see self::USER_COPY_KEYS} is repairable: the product
     * already renders a Hebrew default in its place, so dropping an English
     * string restores the default rather than leaving a hole. Stated as the
     * keep-it set rather than the repairable one so the two lists cannot drift
     * apart as keys are added.
     *
     * These keys used to be the *fatal* set: one untranslated string here threw,
     * and the whole generation went with it. That is what cost a real owner two
     * paid generations for a business legitimately called "DNA Essence Session"
     * - a Latin-script proper noun has no Hebrew form, and no heuristic over a
     * bare string can tell one from copy the model simply failed to translate.
     * A blemish the author fixes in the editor is not worth a refund and an
     * error page, so the residue is now reported rather than thrown on. See
     * {@see self::assertSpeaksHebrew()} for the one failure that survives.
     */
    private const SUBSTANTIVE_KEYS = [
        'content',
        'description',
        'label',
        'name',
        'text',
        'title',
    ];

    /**
     * Drop untranslated copy that has a Hebrew default behind it, so a single
     * English button label cannot cost the whole generation. Returns the
     * repaired payload; what remains is for {@see self::assertSpeaksHebrew()}
     * to judge.
     *
     * @param array<int, string>|null $removed Blueprint paths that were dropped,
     *        for the caller to report. Kept as an out-parameter so the guard
     *        stays free of facades and usable from a plain unit test.
     */
    public static function repair(array $payload, ?array &$removed = null): array
    {
        [$payload, $removed] = self::strip($payload, '');

        return $payload;
    }

    /**
     * The generation came back in the wrong language altogether.
     *
     * This is the only language failure left that is worth a refund, and it is
     * deliberately narrow: not "every string is Hebrew", which no heuristic can
     * honestly decide over a proper noun, but "this output does not speak
     * Hebrew at all". A form whose title is the owner's Latin-script brand and
     * whose thirty labels are Hebrew is a Hebrew form, and shipping it beats
     * charging for nothing. A form with no Hebrew anywhere is the model having
     * ignored the instruction, and the owner is better served by the refund
     * than by a form they would have to retype.
     *
     * Silent when the payload carries no untranslated copy to blame: copy that
     * is entirely URLs, addresses or bare acronyms contains no Hebrew and never
     * needed to.
     */
    public static function assertSpeaksHebrew(array $payload): void
    {
        $offender = null;

        foreach (self::userCopy($payload) as [$path, $value]) {
            if (self::containsHebrew($value)) {
                return;
            }

            // The first offender is named rather than the worst one: any of
            // them proves the point, and picking one keeps the report stable
            // across runs of the same broken generation.
            if ($offender === null && self::isUntranslatedEnglish($value)) {
                $offender = [self::keyOf($path), $path, $value];
            }
        }

        if ($offender === null) {
            return;
        }

        // The key comes from a fixed list, so Sentry grouping stays bounded;
        // the path and value are carried on the exception rather than in the
        // message, where they would split one issue into hundreds.
        throw UntranslatedCopyException::forKey(...$offender);
    }

    /**
     * Substantive copy that stayed English, as blueprint paths.
     *
     * Kept rather than dropped - see {@see self::SUBSTANTIVE_KEYS} - so this is
     * the only trace that it happened. Reported by the dispatching job so the
     * drift is measurable: without it, the difference between "brand names are
     * showing up in titles, as designed" and "the model has quietly started
     * answering in English" is invisible until someone complains.
     *
     * @return array<int, string>
     */
    public static function untranslatedSubstantiveCopy(array $payload): array
    {
        $paths = [];

        foreach (self::userCopy($payload) as [$path, $value]) {
            if (! in_array(self::keyOf($path), self::SUBSTANTIVE_KEYS, true)) {
                continue;
            }

            if (self::isUntranslatedEnglish($value)) {
                $paths[] = $path;
            }
        }

        return $paths;
    }

    /**
     * @return array{0: array, 1: array<int, string>} repaired payload, and the
     *         paths that were dropped
     */
    private static function strip(array $payload, string $path): array
    {
        $removed = [];

        foreach ($payload as $key => $value) {
            $childPath = $path === '' ? (string) $key : $path . '.' . $key;

            if (is_array($value)) {
                [$payload[$key], $childRemoved] = self::strip($value, $childPath);
                $removed = array_merge($removed, $childRemoved);
                continue;
            }

            if (! self::isUserCopy($key, $value) || in_array((string) $key, self::SUBSTANTIVE_KEYS, true)) {
                continue;
            }

            if (self::isUntranslatedEnglish($value)) {
                unset($payload[$key]);
                $removed[] = $childPath;
            }
        }

        return [$payload, $removed];
    }

    /**
     * Every string in the payload that a person eventually reads, with the
     * blueprint path that located it.
     *
     * Returned as pairs rather than a path-keyed map because PHP casts numeric
     * string keys to integers, and a payload that is a bare list would collide
     * its own paths on the way out.
     *
     * @return array<int, array{0: string, 1: string}>
     */
    private static function userCopy(array $payload, string $path = ''): array
    {
        $copy = [];

        foreach ($payload as $key => $value) {
            $childPath = $path === '' ? (string) $key : $path . '.' . $key;

            if (is_array($value)) {
                $copy = array_merge($copy, self::userCopy($value, $childPath));
                continue;
            }

            if (self::isUserCopy($key, $value)) {
                $copy[] = [$childPath, $value];
            }
        }

        return $copy;
    }

    private static function keyOf(string $path): string
    {
        $segments = explode('.', $path);

        return end($segments) ?: $path;
    }

    private static function isUserCopy(int|string $key, mixed $value): bool
    {
        return is_string($value) && self::isUserCopyKey((string) $key);
    }

    /**
     * Whether a payload key holds copy a person eventually reads.
     *
     * Public because the guard only inspects keys it knows by name, which makes
     * the list itself a thing worth asserting against: a catalog that adds a
     * copy field the list never learned produces English text in a Hebrew
     * product, silently and only in production.
     */
    public static function isUserCopyKey(string $key): bool
    {
        return in_array($key, self::USER_COPY_KEYS, true);
    }

    /**
     * Whether a string is English that should have been Hebrew.
     *
     * Public because the same judgement is needed outside the blueprint walk —
     * `FormClarifications` has to decide whether a generated question is
     * readable by the author, and reimplementing this would mean a second copy
     * of the brand-name allow-list to keep in step.
     */
    public static function isUntranslatedEnglish(string $value): bool
    {
        $plainText = self::plainText($value);

        if ($plainText === '' || self::containsHebrew($value)) {
            return false;
        }

        if (! preg_match('/[A-Za-z]{2,}/', $plainText)) {
            return false;
        }

        if (in_array($plainText, self::ALLOWED_LATIN_ONLY_VALUES, true)) {
            return false;
        }

        if (filter_var($plainText, FILTER_VALIDATE_URL) || filter_var($plainText, FILTER_VALIDATE_EMAIL)) {
            return false;
        }

        if (preg_match('/^(?:https?:\/\/|mailto:|tel:)/i', $plainText)) {
            return false;
        }

        return ! preg_match('/^[A-Z0-9][A-Z0-9._\/-]{1,15}$/', $plainText);
    }

    /**
     * Whether a string carries any Hebrew at all.
     *
     * Asked of the script rather than the language on purpose. Hebrew script is
     * effectively exclusive to Hebrew, Yiddish and Ladino, so "is this written
     * in Hebrew letters" answers "is this Hebrew" for this product at zero cost
     * - where a statistical language detector, on strings as short as a field
     * label, would be guessing. Matched with PCRE's script property rather than
     * a hand-written U+0590-U+05FF range so it tracks Unicode revisions.
     */
    public static function containsHebrew(string $value): bool
    {
        return (bool) preg_match('/\p{Hebrew}/u', self::plainText($value));
    }

    /**
     * The readable text inside a value that may carry markup, since `content`
     * and `description` hold HTML and a tag name is not copy.
     */
    private static function plainText(string $value): string
    {
        return trim(html_entity_decode(strip_tags($value), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
    }
}
