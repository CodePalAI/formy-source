<?php

namespace App\Service\AI\Prompts\Form;

final class UnsupportedPaymentClaimSanitizer
{
    private const CLAIM_PATTERNS = [
        '/\bstripe\b/iu',
        '/\bcard (?:details?|information|number)\b/iu',
        '/\b(?:credit|debit) card\b/iu',
        '/\b(?:automatically )?(?:charge|charging) (?:you|your card)\b/iu',
        '/\b(?:you|your card) (?:will|shall) be charged\b/iu',
        '/\brecurring (?:billing|charge|donation|payment)\b/iu',
        '/\bpayments? (?:are|is|will be) (?:securely )?(?:handled|processed|stored)\b/iu',
        '/פרטי (?:ה)?כרטיס/u',
        '/כרטיס אשראי/u',
        '/(?:חיוב|תשלום|סליקה) (?:אוטומטי|אוטומטית|חודשי|חודשית|מאובטח|מאובטחת)/u',
        '/(?:נחייב|יחויב|יחויבו|תחויב|תחויבו)/u',
    ];

    private const PAYMENT_BUTTON_PATTERN = '/(?:donat|\bpay\b|payment|subscrib|תרומ|תשלומ|שלמ)/iu';

    public static function sanitizeForm(array $formData): array
    {
        if (self::hasPaymentField($formData['properties'] ?? [])) {
            return $formData;
        }

        $formData['properties'] = self::sanitizeFields($formData['properties'] ?? []);
        $isHebrew = self::isPredominantlyHebrew($formData);

        if (self::matchesPaymentButton($formData['submit_button_text'] ?? null)) {
            $formData['submit_button_text'] = $isHebrew ? 'שליחת פרטים' : 'Submit details';
        }

        if (self::containsUnsupportedClaim($formData['submitted_text'] ?? null)) {
            $formData['submitted_text'] = $isHebrew
                ? '<p>תודה, הפרטים נשלחו בהצלחה.</p>'
                : '<p>Thank you. Your details were submitted successfully.</p>';
        }

        return $formData;
    }

    public static function sanitizeFields(array $fields): array
    {
        if (self::hasPaymentField($fields)) {
            return $fields;
        }

        // Judge a block by the words it will actually show. Blocks are scanned
        // before sanitizing, so they still carry the model's internal ref and,
        // on layout blocks, help and placeholder text that gets stripped before
        // anyone sees it - deleting a section heading over that would be wrong.
        return array_values(array_filter(
            $fields,
            fn ($field) => !is_array($field)
                || !self::containsUnsupportedClaim(FormBlueprintSanitizer::renderedCopy($field)),
        ));
    }

    private static function hasPaymentField(array $fields): bool
    {
        foreach ($fields as $field) {
            if (is_array($field) && ($field['type'] ?? null) === 'payment') {
                return true;
            }
        }

        return false;
    }

    private static function matchesPaymentButton(mixed $value): bool
    {
        return is_string($value) && preg_match(self::PAYMENT_BUTTON_PATTERN, strip_tags($value)) === 1;
    }

    private static function containsUnsupportedClaim(mixed $value): bool
    {
        if (is_string($value)) {
            $copy = html_entity_decode(strip_tags($value), ENT_QUOTES | ENT_HTML5, 'UTF-8');
            foreach (self::CLAIM_PATTERNS as $pattern) {
                if (preg_match($pattern, $copy) === 1) {
                    return true;
                }
            }

            return false;
        }

        if (!is_array($value)) {
            return false;
        }

        foreach ($value as $child) {
            if (self::containsUnsupportedClaim($child)) {
                return true;
            }
        }

        return false;
    }

    private static function isPredominantlyHebrew(array $formData): bool
    {
        $copy = implode(' ', self::collectStringValues($formData));
        preg_match_all('/[\x{0590}-\x{05ff}]/u', $copy, $hebrewMatches);
        preg_match_all('/[a-z]/iu', $copy, $latinMatches);

        return count($hebrewMatches[0]) > count($latinMatches[0]);
    }

    private static function collectStringValues(mixed $value): array
    {
        if (is_string($value)) {
            return [html_entity_decode(strip_tags($value), ENT_QUOTES | ENT_HTML5, 'UTF-8')];
        }

        if (!is_array($value)) {
            return [];
        }

        $strings = [];
        foreach ($value as $child) {
            array_push($strings, ...self::collectStringValues($child));
        }

        return $strings;
    }
}
