<?php

namespace App\Rules;

use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

/**
 * Rejects free-text answers that contain a payment card number.
 *
 * Formy's card-data environment is empty by design: the payment field renders
 * a Stripe Elements iframe served from Stripe's origin, so the PAN is tokenized
 * in the browser and never reaches a Formy server, database, log or backup.
 * That property is what lets Formy sign a hosting-security declaration (here,
 * Isracard's "עמידה בהנחיות אבטחת מידע בחוות שרתים", clause 1.6) stating it
 * stores no cardholder data.
 *
 * A form owner can undo that with a single text field labelled "credit card".
 * Nothing about the platform stops the respondent from typing a PAN into it,
 * and from that moment the number is in Postgres, in notification email, in the
 * generated PDF and in the backups — and the declaration is false. The terms of
 * service prohibit this; this rule is what makes the prohibition true rather
 * than merely stated.
 *
 * Detection is the standard three-way test rather than "16 digits", because the
 * cost of a false positive here is a respondent who cannot submit a legitimate
 * form:
 *
 *   1. Length 13–19 after separators are removed.
 *   2. A recognised issuer prefix (IIN). This is what rules out years, order
 *      numbers, and other long digit strings that happen to pass the checksum.
 *   3. A valid Luhn check digit.
 *
 * All three must hold. An Israeli ID number (9 digits) and a local phone number
 * (10 digits) fail the first test outright and can never trip this rule.
 */
class NoPaymentCardNumberRule implements ValidationRule
{
    private const MIN_LENGTH = 13;

    /**
     * @param  bool  $formTakesPayments  The form's own payment block can take the
     *   payment right now ({@see \App\Service\Payments\FormPaymentState}). Only
     *   then does the refusal point the respondent at it; otherwise it tells them
     *   to pay the business the secure way it offers, since no payment field
     *   exists to point at.
     */
    public function __construct(private readonly bool $formTakesPayments = false)
    {
    }

    private const MAX_LENGTH = 19;

    /**
     * Issuer prefixes and lengths for the schemes Isracard and its acquirers
     * actually route. Anchored, and applied to the candidate as a whole.
     *
     * 13-digit Visa (`4` + 12 digits) is deliberately absent. Visa moved to 16
     * digits decades ago and 13-digit cards are effectively extinct, while the
     * pattern is only "starts with 4" — so it matches one in ten of *any*
     * 13-digit code beginning with 4. EAN-13 barcodes and internal product
     * codes fall into that set, and blocking those would cost real submissions
     * to catch a card format nobody carries.
     */
    private const ISSUER_PATTERN = '/^(?:'
        . '4\d{15}(?:\d{3})?'                                               // Visa (16, 19)
        . '|5[1-5]\d{14}'                                                   // Mastercard
        . '|2(?:22[1-9]|2[3-9]\d|[3-6]\d\d|7[01]\d|720)\d{12}'              // Mastercard 2-series
        . '|3[47]\d{13}'                                                    // American Express
        . '|6(?:011\d{12}|5\d{14}|4[4-9]\d{13})'                            // Discover
        . '|3(?:0[0-5]\d{11}|[68]\d{12})'                                   // Diners Club
        . '|35(?:2[89]|[3-8]\d)\d{12}'                                      // JCB
        . '|62\d{14,17}'                                                    // UnionPay
        . ')$/';

    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        // A multi-select answer is an array of answers, and each one is prose
        // the moment the field accepts free text. Skipping arrays here would
        // leave the whole of that field unscanned.
        if (is_array($value)) {
            foreach ($value as $item) {
                if (is_scalar($item) && self::contains((string) $item)) {
                    $fail($this->message());

                    return;
                }
            }

            return;
        }

        if (!is_scalar($value)) {
            return;
        }

        if (self::contains((string) $value)) {
            $fail($this->message());
        }
    }

    /**
     * Unit tests run without a booted application, so the translator may not be
     * bound. Same guard as {@see InputMaskRule}.
     */
    private function message(): string
    {
        if (! app()->bound('translator')) {
            return 'This field cannot contain a payment card number.';
        }

        return trans($this->formTakesPayments
            ? 'validation.no_payment_card_number_payment_field'
            : 'validation.no_payment_card_number');
    }

    /**
     * Whether the given text contains something that validates as a PAN.
     */
    public static function contains(string $value): bool
    {
        // Rich-text answers can embed an inline image. Base64 is 10 digits in a
        // 64-character alphabet, so a 13-digit run is astronomically unlikely,
        // but dropping data URIs first costs one pass and removes the question.
        $value = preg_replace('#data:[^;,\s]*;base64,[A-Za-z0-9+/=]+#i', ' ', $value) ?? $value;

        // Match digits joined by at most one space or hyphen — the way a card
        // number is actually written. Deliberately *not* a blanket strip of all
        // whitespace, which would fuse unrelated numbers from adjacent words
        // ("order 4532, total 7551") into a candidate that never existed.
        if (!preg_match_all('/\d(?:[ \-]?\d)+/', $value, $matches)) {
            return false;
        }

        foreach ($matches[0] as $match) {
            $digits = preg_replace('/\D/', '', $match);

            if (strlen($digits) < self::MIN_LENGTH) {
                continue;
            }

            if (self::runContainsPan($digits)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Test the run against windows anchored at its start and at its end, never
     * windows floating in the middle.
     *
     * Free sliding was the first implementation and it was wrong: every extra
     * offset is another independent chance for a long numeric string to contain
     * some substring that happens to satisfy an issuer prefix and Luhn, and the
     * cost of that coincidence is a respondent who cannot submit. Anchoring
     * still catches what actually happens in practice — a card number written
     * next to its expiry ("4242 4242 4242 4242 12 28") reads as one run, and
     * the leading 16 digits are still tested.
     *
     * The gap this leaves is a PAN padded with junk on *both* sides, which is
     * deliberate evasion rather than the honest collection this rule exists to
     * prevent. The terms of service cover intent; this covers accident.
     */
    private static function runContainsPan(string $digits): bool
    {
        $length = strlen($digits);

        for ($size = self::MIN_LENGTH; $size <= self::MAX_LENGTH; $size++) {
            if ($size > $length) {
                break;
            }

            $candidates = [
                substr($digits, 0, $size),
                substr($digits, $length - $size, $size),
            ];

            foreach ($candidates as $candidate) {
                if (preg_match(self::ISSUER_PATTERN, $candidate) && self::passesLuhn($candidate)) {
                    return true;
                }
            }
        }

        return false;
    }

    private static function passesLuhn(string $digits): bool
    {
        $sum = 0;
        $double = false;

        for ($i = strlen($digits) - 1; $i >= 0; $i--) {
            $digit = (int) $digits[$i];

            if ($double) {
                $digit *= 2;
                if ($digit > 9) {
                    $digit -= 9;
                }
            }

            $sum += $digit;
            $double = !$double;
        }

        return $sum % 10 === 0;
    }
}
