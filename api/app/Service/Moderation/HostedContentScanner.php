<?php

namespace App\Service\Moderation;

use App\Rules\NoPaymentCardNumberRule;

/**
 * Keyword detection for the hosted-content sweep.
 *
 * Clause 1.9.א of the Isracard hosting declaration commits Formy to ongoing
 * monitoring of the sites it hosts, not merely to acting on complaints. This
 * class holds the "what counts as suspicious" half so it can be tested without
 * a database, and so the term lists are in one reviewable place rather than
 * buried in a command.
 *
 * Two very different confidence levels live here, and conflating them would
 * make the whole sweep useless:
 *
 *   - {@see cardCollectionTerms()} is near-unambiguous. A field labelled
 *     "מספר כרטיס אשראי" has one purpose, and it is the one clause 1.6 says we
 *     do not do.
 *   - {@see restrictedTradeTerms()} is a hint and nothing more. A smoking
 *     cessation survey, a hunting licence application and a responsible
 *     gambling helpline all trip it while being entirely legitimate.
 *
 * Neither list ever triggers an automatic suspension. Both produce a review
 * queue for a human, because wrongly disabling a paying customer's live form is
 * a worse outcome than a two-day delay in reviewing a legitimate one.
 */
class HostedContentScanner
{
    /**
     * Terms that indicate a form is soliciting card details directly.
     *
     * Lowercased; matching is case-insensitive and substring-based, so Hebrew
     * inflections around the stem still hit.
     */
    public static function cardCollectionTerms(): array
    {
        return [
            'כרטיס אשראי',
            'מספר כרטיס',
            'פרטי אשראי',
            'תוקף הכרטיס',
            'תוקף כרטיס',
            'קוד אבטחה',
            'credit card',
            'debit card',
            'card number',
            'cardholder',
            'cvv',
            'cvc',
        ];
    }

    /**
     * Terms hinting at the trades clause 1.7 enumerates. Advisory only.
     */
    public static function restrictedTradeTerms(): array
    {
        return [
            'הימור',
            'הימורים',
            'קזינו',
            'פורנוגרפ',
            'נשק חם',
            'רובה',
            'אקדח',
            'סמים',
            'קנאביס',
            'מוצרי טבק',
            'סיגריות',
            'מזויף',
            'חיקוי מותג',
            'casino',
            'gambling',
            'betting',
            'pornograph',
            'firearm',
            'handgun',
            'ammunition',
            'counterfeit',
        ];
    }

    /**
     * Every term from $terms present in $haystack.
     *
     * @param  array<int, string>  $terms
     * @return array<int, string>
     */
    public static function matchTerms(string $haystack, array $terms): array
    {
        if (trim($haystack) === '') {
            return [];
        }

        $haystack = mb_strtolower($haystack);
        $hits = [];

        foreach ($terms as $term) {
            if (mb_strpos($haystack, mb_strtolower($term)) !== false) {
                $hits[] = $term;
            }
        }

        return array_values(array_unique($hits));
    }

    /**
     * Flatten the parts of a form definition a respondent actually reads.
     *
     * Only labels and help text — never stored answers. This inspects what the
     * form *asks for*, which is the thing that can be reviewed without anyone
     * reading a respondent's personal data.
     *
     * @param  array<int|string, mixed>|null  $properties
     */
    public static function describeForm(?string $title, ?array $properties): string
    {
        $parts = [$title ?? ''];

        foreach ((array) $properties as $property) {
            if (!is_array($property)) {
                continue;
            }

            foreach (['name', 'title', 'help', 'placeholder', 'prefill'] as $key) {
                $value = $property[$key] ?? null;
                if (is_string($value)) {
                    $parts[] = $value;
                }
            }

            // `nf-text` presentation blocks carry their copy in `content`.
            if (is_string($property['content'] ?? null)) {
                $parts[] = strip_tags($property['content']);
            }
        }

        return trim(implode("\n", array_filter($parts, fn ($part) => trim((string) $part) !== '')));
    }

    /**
     * Whether a stored submission holds anything that validates as a PAN.
     *
     * Reuses the submission-time rule deliberately: if the two ever disagree,
     * the sweep is measuring something other than the control it verifies.
     *
     * `$generatedFieldIds` is the other half of that agreement.
     * `AnswerFormRequest` does not scan a field the platform fills in itself,
     * because the value is this server's own and a UUID is the one shape that
     * reliably produces a false positive — hex in hyphen-separated groups reads
     * as a single digit run, and about one in ten thousand opens with a 4 and
     * reduces to sixteen Luhn-valid digits. Without this the sweep would report
     * cardholder data in a submission that holds a reference number, against a
     * clause whose whole value is that its findings can be trusted.
     *
     * @param  array<int|string, mixed>|null  $data
     * @param  array<int, string>  $generatedFieldIds  answer keys to skip
     */
    public static function submissionHoldsCardNumber(?array $data, array $generatedFieldIds = []): bool
    {
        $skip = array_flip($generatedFieldIds);

        foreach ((array) $data as $key => $value) {
            if (is_string($key) && isset($skip[$key])) {
                continue;
            }

            if (is_string($value) && NoPaymentCardNumberRule::contains($value)) {
                return true;
            }

            // Multi-value answers (multi-select, matrix rows) arrive as arrays.
            // The skip list is keyed on the answer's own id, so it does not
            // apply inside one.
            if (is_array($value) && self::submissionHoldsCardNumber($value)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Ids of the fields a form fills in by itself.
     *
     * Mirrors `AnswerFormRequest::isGeneratedField()`.
     *
     * @param  mixed  $properties
     * @return array<int, string>
     */
    public static function generatedFieldIds(mixed $properties): array
    {
        $ids = [];

        foreach ((array) $properties as $property) {
            if (!is_array($property) || ($property['type'] ?? null) !== 'text') {
                continue;
            }

            if (($property['generates_uuid'] ?? false) || ($property['generates_auto_increment_id'] ?? false)) {
                $id = $property['id'] ?? null;
                if (is_string($id) && $id !== '') {
                    $ids[] = $id;
                }
            }
        }

        return $ids;
    }
}
