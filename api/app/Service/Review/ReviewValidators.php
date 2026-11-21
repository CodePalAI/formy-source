<?php

namespace App\Service\Review;

use Carbon\CarbonImmutable;

/**
 * The deterministic checks: what a model should never be trusted to compute.
 *
 * Israeli ID numbers (length, check digit), dates, ages at signing, mobile
 * numbers — and the privacy guards every model answer passes through before
 * it is stored: card numbers redacted, ID numbers masked.
 */
final class ReviewValidators
{
    public const CARD_REDACTED = '[מספר כרטיס הוסתר]';

    /**
     * An Israeli ID number as written: `missing`, `length` (not 9 digits),
     * `checksum` (9 digits, wrong check digit) or `ok`.
     *
     * @return array{status: string, digits: string}
     */
    public static function israeliId(?string $raw): array
    {
        $digits = preg_replace('/\D+/', '', (string) $raw) ?? '';
        if ($digits === '') {
            return ['status' => 'missing', 'digits' => ''];
        }
        // Extra leading zeros are padding (some forms have a tenth box); an ID
        // written with fewer than nine digits is incomplete, wherever the
        // missing digit was meant to go.
        if (strlen($digits) > 9 && ltrim(substr($digits, 0, strlen($digits) - 9), '0') === '') {
            $digits = substr($digits, -9);
        }
        if (strlen($digits) !== 9) {
            return ['status' => 'length', 'digits' => $digits];
        }

        return ['status' => self::idChecksumOk($digits) ? 'ok' : 'checksum', 'digits' => $digits];
    }

    public static function idChecksumOk(string $digits): bool
    {
        if (! preg_match('/^\d{9}$/', $digits)) {
            return false;
        }
        $sum = 0;
        for ($i = 0; $i < 9; $i++) {
            $value = (int) $digits[$i] * ($i % 2 === 0 ? 1 : 2);
            $sum += $value > 9 ? $value - 9 : $value;
        }

        return $sum % 10 === 0;
    }

    /** "•••••6789": enough to tell two people apart, never enough to use. */
    public static function maskId(?string $raw): ?string
    {
        $digits = preg_replace('/\D+/', '', (string) $raw) ?? '';
        if ($digits === '') {
            return null;
        }

        return str_repeat('•', max(0, strlen($digits) - 4)) . substr($digits, -4);
    }

    /** A keyed hash of an ID number, so a search by ID needs no stored ID. */
    public static function idHash(?string $raw): ?string
    {
        $digits = preg_replace('/\D+/', '', (string) $raw) ?? '';
        if ($digits === '') {
            return null;
        }

        return substr(hash_hmac('sha256', ltrim($digits, '0'), (string) config('app.key')), 0, 32);
    }

    /**
     * An Israeli mobile number: `missing`, `ok` (05X + 7 digits, or +972 5X…)
     * or `invalid`.
     */
    public static function mobile(?string $raw): string
    {
        $digits = preg_replace('/\D+/', '', (string) $raw) ?? '';
        if ($digits === '') {
            return 'missing';
        }
        if (str_starts_with($digits, '972')) {
            $digits = '0' . substr($digits, 3);
        }

        return preg_match('/^05\d{8}$/', $digits) ? 'ok' : 'invalid';
    }

    /**
     * A date as Israeli forms write it (day first): 5/11/1993, 05.11.93,
     * 1993-11-05. Null when it is not a real date.
     */
    public static function parseDate(?string $raw): ?CarbonImmutable
    {
        $text = trim((string) $raw);
        if ($text === '') {
            return null;
        }
        if (preg_match('/^(\d{4})-(\d{1,2})-(\d{1,2})$/', $text, $m)) {
            [$year, $month, $day] = [(int) $m[1], (int) $m[2], (int) $m[3]];
        } elseif (preg_match('/(\d{1,2})\s*[\/.\-]\s*(\d{1,2})\s*[\/.\-]\s*(\d{2,4})/', $text, $m)) {
            [$day, $month, $year] = [(int) $m[1], (int) $m[2], (int) $m[3]];
            if ($year < 100) {
                $year += $year > (int) now()->format('y') + 1 ? 1900 : 2000;
            }
        } else {
            return null;
        }
        if (! checkdate($month, $day, $year) || $year < 1900 || $year > 2100) {
            return null;
        }

        return CarbonImmutable::create($year, $month, $day, 0, 0, 0);
    }

    /** Whole years between a birth date and a day (signing, usually). */
    public static function ageAt(?CarbonImmutable $birth, ?CarbonImmutable $on): ?int
    {
        if ($birth === null || $on === null || $birth->greaterThan($on)) {
            return null;
        }

        return (int) $birth->diffInYears($on);
    }

    /**
     * Any run of 12–19 digits (spaces or dashes allowed between groups) is
     * taken for a card number and replaced. ID numbers (9), phones (10) and
     * dates are shorter, so they survive.
     */
    public static function redactCards(string $text): string
    {
        // Contiguous 12–19 digits, or the way cards are grouped (4-4-4-x, 4-6-5).
        return (string) preg_replace(
            '/(?<!\d)(?:\d{12,19}|\d{4}(?:[ \-]\d{4}){2}[ \-]\d{1,7}|\d{4}[ \-]\d{6}[ \-]\d{5})(?!\d)/u',
            self::CARD_REDACTED,
            $text,
        );
    }

    /**
     * Every string inside a model answer, redacted. Applied to each answer
     * before anything in it is stored, logged or shown.
     */
    public static function redactDeep(mixed $value): mixed
    {
        if (is_string($value)) {
            return self::redactCards($value);
        }
        if (is_array($value)) {
            foreach ($value as $key => $item) {
                $value[$key] = self::redactDeep($item);
            }
        }

        return $value;
    }
}
