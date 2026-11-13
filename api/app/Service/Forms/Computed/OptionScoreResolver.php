<?php

namespace App\Service\Forms\Computed;

/**
 * Per-option scoring for `select` / `multi_select` answers.
 *
 * A quiz asks "how do you unwind?" and offers four sentences; the author needs
 * each sentence to be worth 1-4 points so a computed field can total them. The
 * stored answer is the option *label*, so without this the only way to score a
 * choice was to name it "1", "2", "3" - `ComputedFieldResolver::toNumeric`'s
 * last-ditch "first number in the string" coercion. That leaked the scoring
 * into the respondent's face and broke outright on a real Hebrew sentence,
 * which has no digits in it.
 *
 * Opt-in per field (`option_scores_enabled`): turning it on changes what a
 * formula reads for that field, so every form authored before this existed
 * keeps resolving exactly as it did.
 *
 * Mirrors `client/lib/forms/computed/optionScores.js`. The two are pinned by
 * `client/test/fixtures/computed-option-scores.json`, asserted from both
 * suites, because the respondent watches the client total while the server
 * stores its own.
 */
class OptionScoreResolver
{
    private const SCORED_FIELD_TYPES = ['select', 'multi_select'];

    /**
     * Replace every scored answer with its point total.
     *
     * Returns a copy: the submission itself keeps the labels the respondent
     * chose, which is what the results table, notifications and exports must
     * show. Only the formula's view of the data is numeric.
     *
     * An unanswered scored field is left untouched rather than set to 0, so it
     * still counts as a missing reference and blanks the total - the same rule
     * every other reference follows, and the reason a half-finished quiz shows
     * no score instead of a misleadingly low one.
     *
     * Takes the properties array rather than the Form so the parity suite can
     * exercise it without booting Eloquent.
     *
     * @param  array<int, mixed>  $properties
     */
    public static function apply(array $properties, array $values): array
    {
        foreach ($properties as $property) {
            if (!is_array($property) || !isset($property['id'])) {
                continue;
            }

            if (!self::isScoredSelectField($property)) {
                continue;
            }

            $fieldId = (string) $property['id'];
            $answer = $values[$fieldId] ?? null;

            if (self::isBlankAnswer($answer)) {
                continue;
            }

            $values[$fieldId] = self::scoreAnswer($answer, self::scoresByLabel($property));
        }

        return $values;
    }

    /** True only for a field whose author actually turned scoring on. */
    public static function isScoredSelectField(array $property): bool
    {
        return in_array($property['type'] ?? null, self::SCORED_FIELD_TYPES, true)
            && ($property['option_scores_enabled'] ?? null) === true;
    }

    /**
     * label => points, for one field.
     *
     * Keyed by label because that is what a submission stores. Rebuilt from the
     * live form definition on every call, so renaming an option carries its
     * score along instead of orphaning it.
     *
     * @return array<string, float>
     */
    public static function scoresByLabel(array $property): array
    {
        $type = $property['type'] ?? null;
        $options = $property[$type]['options'] ?? null;

        if (!is_array($options)) {
            return [];
        }

        $scores = [];
        foreach ($options as $option) {
            if (!is_array($option)) {
                continue;
            }

            $name = $option['name'] ?? null;
            if (!is_string($name) && !is_int($name) && !is_float($name)) {
                continue;
            }

            $scores[(string) $name] = self::optionScore($option);
        }

        return $scores;
    }

    /**
     * An option's points. Anything unusable - blank, non-numeric - reads as 0
     * rather than blanking the whole formula: a half-filled scoring table is a
     * normal intermediate state in the editor, and an author who leaves a row
     * empty means "this answer is worth nothing", not "stop calculating".
     */
    private static function optionScore(array $option): float
    {
        $raw = $option['score'] ?? null;

        if (is_int($raw) || is_float($raw)) {
            return is_finite((float) $raw) ? (float) $raw : 0.0;
        }

        if (!is_string($raw)) {
            return 0.0;
        }

        $normalized = trim($raw);

        return is_numeric($normalized) ? (float) $normalized : 0.0;
    }

    /**
     * Total for one answer. A multi-select sums every chosen option, so "pick
     * all that apply" scores the way an author expects without extra
     * configuration.
     *
     * An answer that matches no option - a respondent's own entry under
     * `allow_creation`, or a label edited after the submission - scores 0. It
     * is a real answer, so blanking the total over it would hide the rest of
     * the quiz.
     *
     * @param  array<string, float>  $scoresByLabel
     */
    private static function scoreAnswer(mixed $answer, array $scoresByLabel): float
    {
        if (is_array($answer)) {
            $total = 0.0;
            foreach ($answer as $entry) {
                $total += self::lookup($entry, $scoresByLabel);
            }

            return $total;
        }

        return self::lookup($answer, $scoresByLabel);
    }

    /** @param  array<string, float>  $scoresByLabel */
    private static function lookup(mixed $entry, array $scoresByLabel): float
    {
        if (is_array($entry) || is_object($entry)) {
            return 0.0;
        }

        if (is_bool($entry)) {
            $entry = $entry ? '1' : '0';
        }

        return $scoresByLabel[(string) $entry] ?? 0.0;
    }

    /** An answer the respondent has not given yet, which must stay missing. */
    private static function isBlankAnswer(mixed $answer): bool
    {
        if ($answer === null) {
            return true;
        }

        if (is_array($answer)) {
            return count($answer) === 0;
        }

        return is_string($answer) && trim($answer) === '';
    }
}
