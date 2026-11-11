<?php

namespace App\Services\Messaging;

use libphonenumber\NumberParseException;
use libphonenumber\PhoneNumberFormat;
use libphonenumber\PhoneNumberType;
use libphonenumber\PhoneNumberUtil;

/**
 * Turns whatever a human typed into a number a carrier will accept.
 *
 * Israeli users write mobile numbers half a dozen ways — 052-123-4567,
 * 0521234567, 972521234567, +972-52-1234567 — and paste them out of documents
 * complete with RTL marks and non-breaking spaces. Every one of those means
 * the same phone. Sending is the last step of a signing chain, so a number
 * rejected here means a manager silently never hears about a document; the
 * parsing has to be generous.
 *
 * It must not be generous in the other direction. A typo that happens to parse
 * is worse than a rejection, because the chain then reports "sent" against a
 * number nobody will ever read. So this validates the number is genuinely
 * reachable rather than merely well-formed.
 *
 * Reachable is per channel, not absolute. A fixed line cannot receive an SMS,
 * but it can hold a WhatsApp Business account — WhatsApp verifies those by
 * voice call precisely so a business can run on its published landline. A
 * blanket mobile-only rule rejects the number a company actually answers on
 * and pushes people towards a personal mobile they did not want to share, so
 * line type is recorded here and enforced where the channel is known.
 */
final class PhoneNumber
{
    /** Digits needed before a country-anchored partial ("052-1", "+97252") is searched. */
    public const SEARCH_MIN_ANCHORED_DIGITS = 5;

    /** Digits needed before an unanchored run is searched; shorter runs read as ids. */
    public const SEARCH_MIN_LOOSE_DIGITS = 6;

    /**
     * Parses remembered per process. Parsing is pure and comparatively slow,
     * and a bulk send's row check and the signing planner after it read the
     * same five thousand numbers in one request. Bounded, so a long-running
     * worker never grows it past a few megabytes.
     */
    private const MEMO_LIMIT = 12_000;

    /** @var array<string,?self> */
    private static array $memo = [];

    private function __construct(
        public readonly string $e164,
        public readonly string $national,
        public readonly string $region,
        /** Whether a carrier will deliver an SMS to this number. */
        public readonly bool $smsCapable,
    ) {
    }

    /**
     * @param string|null $raw    what the user typed
     * @param string|null $region ISO-3166 region for numbers with no country code
     */
    public static function parse(?string $raw, ?string $region = null): ?self
    {
        $raw = self::scrub($raw);

        if ($raw === '') {
            return null;
        }

        $region = $region ?: (string) config('messaging.default_region', 'IL');
        // A number with its country code reads the same in every region.
        $key = str_starts_with($raw, '+') ? $raw : $region . '|' . $raw;
        if (array_key_exists($key, self::$memo)) {
            return self::$memo[$key];
        }

        $parsed = self::parseScrubbed($raw, $region);

        if (count(self::$memo) >= self::MEMO_LIMIT) {
            self::$memo = [];
        }
        self::$memo[$key] = $parsed;
        if ($parsed !== null) {
            // What callers store and later parse again.
            self::$memo[$parsed->e164] = $parsed;
        }

        return $parsed;
    }

    private static function parseScrubbed(string $raw, string $region): ?self
    {
        $util = PhoneNumberUtil::getInstance();

        try {
            $parsed = $util->parse($raw, $region);
        } catch (NumberParseException) {
            return null;
        }

        if (! $util->isValidNumber($parsed)) {
            return null;
        }

        // Fixed lines are kept because WhatsApp reaches them. Everything else
        // libphonenumber can name — premium rate, pager, voicemail — is not a
        // person's phone and is refused outright.
        $type = $util->getNumberType($parsed);

        $smsCapable = in_array($type, [
            PhoneNumberType::MOBILE,
            // What libphonenumber returns where a prefix cannot be resolved to
            // one or the other. Treated as mobile: refusing every ambiguous
            // number would reject most of the numbers in some regions.
            PhoneNumberType::FIXED_LINE_OR_MOBILE,
        ], true);

        if (! $smsCapable && $type !== PhoneNumberType::FIXED_LINE) {
            return null;
        }

        return new self(
            e164: $util->format($parsed, PhoneNumberFormat::E164),
            national: $util->format($parsed, PhoneNumberFormat::NATIONAL),
            region: $util->getRegionCodeForNumber($parsed) ?: $region,
            smsCapable: $smsCapable,
        );
    }

    public static function isValid(?string $raw, ?string $region = null): bool
    {
        return self::parse($raw, $region) instanceof self;
    }

    /**
     * Whether libphonenumber knows this as a real number of any line type,
     * including the ones parse() refuses (VoIP, toll-free, premium rate).
     *
     * Lets a caller tell "that is not a number" from "that is a number, just
     * not one we can use here", which deserve different messages.
     */
    public static function recognised(?string $raw, ?string $region = null): bool
    {
        $raw = self::scrub($raw);

        if ($raw === '') {
            return false;
        }

        $util = PhoneNumberUtil::getInstance();

        try {
            return $util->isValidNumber($util->parse($raw, $region ?: (string) config('messaging.default_region', 'IL')));
        } catch (NumberParseException) {
            return false;
        }
    }

    /**
     * A `LIKE` pattern matching stored E.164 numbers against a partial,
     * human-typed number, or null when the term is not number-shaped.
     *
     * Support agents type what the caller reads out — "052-123", "+972 52",
     * "(052) 1234567", "00972…" — so punctuation and spacing are dropped and a
     * national trunk prefix ("0" in Israel) is rewritten to the country code.
     * A term that names its country (a leading +, 00 or trunk 0) is anchored
     * to the start of the number; a bare run of digits matches anywhere in it,
     * but only from a length that will not swamp an id search.
     */
    public static function searchPattern(?string $raw, ?string $region = null): ?string
    {
        $raw = self::scrub($raw);

        if ($raw === '' || preg_match('/^\+?[\d\s\-().\/]+$/', $raw) !== 1) {
            return null;
        }

        $digits = preg_replace('/\D/', '', $raw) ?? '';
        $typed = strlen($digits);

        if (str_starts_with($raw, '+')) {
            return $typed >= self::SEARCH_MIN_ANCHORED_DIGITS ? '+' . $digits . '%' : null;
        }

        if (str_starts_with($digits, '00')) {
            $digits = substr($digits, 2);

            return $typed >= self::SEARCH_MIN_ANCHORED_DIGITS && $digits !== '' ? '+' . $digits . '%' : null;
        }

        $region = $region ?: (string) config('messaging.default_region', 'IL');
        $util = PhoneNumberUtil::getInstance();
        $trunk = $util->getNddPrefixForRegion($region, true);

        if (is_string($trunk) && $trunk !== '' && str_starts_with($digits, $trunk)) {
            if ($typed < self::SEARCH_MIN_ANCHORED_DIGITS) {
                return null;
            }

            return '+' . $util->getCountryCodeForRegion($region) . substr($digits, strlen($trunk)) . '%';
        }

        return $typed >= self::SEARCH_MIN_LOOSE_DIGITS ? '%' . $digits . '%' : null;
    }

    /** The number as written for an international reader, e.g. "+1 415-555-2671". */
    public function international(): string
    {
        $util = PhoneNumberUtil::getInstance();

        return $util->format($util->parse($this->e164, null), PhoneNumberFormat::INTERNATIONAL);
    }

    /**
     * Whether this number can receive a message on the given channel.
     *
     * The only channel that discriminates is SMS. Callers hold the channel at
     * send time, so the check belongs there rather than in parsing — parsing
     * cannot know whether the number is destined for WhatsApp or a text.
     */
    public function supportsChannel(?string $channel): bool
    {
        return $channel === OutboundMessage::CHANNEL_SMS
            ? $this->smsCapable
            : true;
    }

    /**
     * Parse-and-check in one step, for validation that already knows the
     * channel a number is being stored for.
     */
    public static function isValidForChannel(?string $raw, ?string $channel, ?string $region = null): bool
    {
        return self::parse($raw, $region)?->supportsChannel($channel) ?? false;
    }

    /**
     * Redacted form for logs and audit trails.
     *
     * A signing audit trail is exported and shared in disputes, and a full
     * mobile number is personal data under תיקון 13. Keeping the last two
     * digits is enough for a human to confirm "yes, that is my phone" without
     * publishing the number itself.
     */
    public function masked(): string
    {
        $digits = preg_replace('/\D/', '', $this->e164) ?? '';

        if (mb_strlen($digits) <= 4) {
            return str_repeat('•', mb_strlen($digits));
        }

        return '•••' . mb_substr($digits, -2);
    }

    /**
     * Strip the invisible characters that survive a copy-paste out of a
     * Hebrew document.
     *
     * RTL/LTR marks in particular are the reason a number that looks correct
     * on screen fails to parse: they sit between the digits, are invisible in
     * every UI, and libphonenumber will not skip them.
     */
    private static function scrub(?string $raw): string
    {
        if ($raw === null) {
            return '';
        }

        $stripped = preg_replace(
            '/[\x{200E}\x{200F}\x{202A}-\x{202E}\x{2066}-\x{2069}\x{00A0}\x{FEFF}]/u',
            '',
            $raw
        ) ?? $raw;

        // Hebrew keyboards and pasted content routinely carry Arabic-Indic or
        // fullwidth digits; normalise them to ASCII before parsing.
        $stripped = self::normaliseDigits($stripped);

        // A Hebrew keyboard types the maqaf (U+05BE), not a hyphen, between
        // the groups of a number. libphonenumber skips hyphens and dashes but
        // not the maqaf, so 052־234־5678 failed to parse.
        $stripped = str_replace("\u{05BE}", '-', $stripped);

        return trim($stripped);
    }

    private static function normaliseDigits(string $value): string
    {
        static $map = null;

        if ($map === null) {
            $map = [];

            // Arabic-Indic (٠-٩), Extended Arabic-Indic (۰-۹), fullwidth (０-９).
            foreach ([0x0660, 0x06F0, 0xFF10] as $base) {
                for ($i = 0; $i <= 9; $i++) {
                    $map[mb_chr($base + $i, 'UTF-8')] = (string) $i;
                }
            }
        }

        return strtr($value, $map);
    }
}
