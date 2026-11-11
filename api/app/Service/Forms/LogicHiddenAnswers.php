<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;
use App\Service\Forms\Computed\ComputedFieldResolver;
use Throwable;

/**
 * Answers the respondent's own path through the form left behind.
 *
 * The browser keeps whatever was typed into a question when a rule hides it,
 * or when a `skip-to-page` branch sends the respondent past its page. So a
 * respondent who answers, then changes an earlier choice, still sends the
 * answer. They believe they removed it; the email agrees with them, because it
 * evaluates the rules. Storing it, counting it in a total, forwarding it or
 * printing it would not.
 *
 * Two kinds of answer are dropped. One is an answer to a question hidden by
 * its own show/hide rule, evaluated as the browser evaluated it: on the
 * answers with select options named, plus the computed values. The other is
 * an answer on a page the respondent's route skipped, as the browser walks
 * it (FormPageReachability). A question hidden with no rule (a UTM parameter)
 * is plumbing the author set up, and keeps its value. So does one a rule
 * writes into, whose value is the author's rather than the respondent's, and
 * a generated id, which is the form's own record of the response.
 *
 * Computed totals count only the answers that are kept, so the total the
 * respondent sees, the total stored and the answers stored agree.
 *
 * Keep in sync with `client/lib/forms/logic-hidden-answers.js`.
 */
final class LogicHiddenAnswers
{
    /**
     * How many times the totals are worked out again before the answers they
     * drop settle. Real forms settle in two or three rounds; a total that
     * hides the very answers it is made of could flip forever.
     */
    private const MAX_ROUNDS = 10;

    /** Could a rule hide this question from the respondent? */
    public static function canBeHidden(array $property): bool
    {
        if (! self::isAnswer($property)) {
            return false;
        }
        $logic = $property['logic'] ?? null;
        if (! is_array($logic) || empty($logic['conditions']) || ! is_array($logic['actions'] ?? null)) {
            return false;
        }

        return in_array(empty($property['hidden']) ? 'hide-block' : 'show-block', $logic['actions'], true);
    }

    /**
     * Could the respondent have been asked this question on a page their
     * route skipped? A field hidden in its own settings is on no page they
     * see unless a rule can reveal it.
     */
    public static function canBeSkipped(array $property): bool
    {
        return self::isAnswer($property) && (empty($property['hidden']) || self::canBeHidden($property));
    }

    /** Is this field's value the respondent's answer, rather than the form's or the author's? */
    private static function isAnswer(array $property): bool
    {
        $type = (string) ($property['type'] ?? '');
        // Payment references are the record of a charge, not an answer.
        if ($type === '' || str_starts_with($type, 'nf-') || in_array($type, ['computed', 'payment'], true)) {
            return false;
        }
        if (($property['pdf_display_mode'] ?? null) === 'pdf_only') {
            return false;
        }
        // A generated id is the form's own record of the response, not an
        // answer: a reference number a rule keeps off the screen is still
        // the response's reference number.
        if (! empty($property['generates_uuid']) || ! empty($property['generates_auto_increment_id'])) {
            return false;
        }
        // A rule that writes the value owns it; the answer is the author's.
        $logic = $property['logic'] ?? null;
        $actions = is_array($logic) ? ($logic['actions'] ?? null) : null;

        return ! (is_array($actions) && in_array(FormLogicValueResolver::ACTION, $actions, true));
    }

    /**
     * Ids of the questions hidden by their own rule for these answers.
     *
     * A hidden answer counts for nothing, so a question whose rule read it is
     * evaluated again without it, until nothing more hides. The browser keeps
     * showing such a question, because it still holds the hidden answer, but
     * the stored response has to read the same whoever evaluates it later:
     * the email and the PDF see only what was kept.
     *
     * @param  array  $computed  Computed values the browser had, by field id.
     * @return array<string, true>
     */
    public static function fieldIds(array $properties, array $answers, array $computed = []): array
    {
        $candidates = [];
        foreach ($properties as $property) {
            if (is_array($property) && isset($property['id']) && self::canBeHidden($property)) {
                $candidates[(string) $property['id']] = $property;
            }
        }

        $hidden = [];
        do {
            $values = array_replace(
                FormLogicPropertyResolver::withSelectOptionNames($properties, array_diff_key($answers, $hidden)),
                $computed,
            );
            $found = false;
            foreach (array_diff_key($candidates, $hidden) as $id => $property) {
                try {
                    if (FormLogicPropertyResolver::isHidden($property, $values)) {
                        $hidden[$id] = true;
                        $found = true;
                    }
                } catch (Throwable) {
                    // A rule that cannot be read hides nothing; keeping the
                    // answer is the failure the owner can see and fix.
                }
            }
        } while ($found);

        return $hidden;
    }

    /**
     * The response as it counts: the ids of the answers the respondent's
     * final path hid or skipped, and the computed totals of the rest.
     *
     * The route is the one the browser walked, on the answers as sent and
     * the totals it showed. A total can hide or skip answers it is made of,
     * and dropping them changes the total, so the two are worked out again
     * until they agree.
     *
     * @return array{excluded: array<string, true>, computed: array<string, mixed>}
     */
    public static function resolve(Form $form, array $answers): array
    {
        $properties = self::properties($form);
        $computedIds = [];
        $skippable = [];
        foreach ($properties as $property) {
            if (! is_array($property) || ! isset($property['id'])) {
                continue;
            }
            if (($property['type'] ?? null) === 'computed') {
                $computedIds[(string) $property['id']] = true;
            } elseif (self::canBeSkipped($property)) {
                $skippable[(string) $property['id']] = true;
            }
        }
        // A total is worked out from the answers, never read from them.
        $answers = array_diff_key($answers, $computedIds);

        $excluded = [];
        $computed = self::totals($form, $answers, $computedIds);
        for ($round = 0; $round < self::MAX_ROUNDS; $round++) {
            $skipped = array_intersect_key(
                array_fill_keys(FormPageReachability::unreachedPropertyIds($form, array_replace($answers, $computed)), true),
                $skippable,
            );
            $next = $skipped + self::fieldIds($properties, array_diff_key($answers, $skipped), $computed);
            if ($next == $excluded) {
                break;
            }
            $excluded = $next;
            $computed = self::totals($form, array_diff_key($answers, $excluded), $computedIds);
        }

        return ['excluded' => $excluded, 'computed' => $computed];
    }

    /** @return array<string, true> */
    public static function forForm(Form $form, array $answers): array
    {
        return self::resolve($form, $answers)['excluded'];
    }

    /** The computed values the respondent's screen showed: the totals of the answers kept. */
    public static function computedValues(Form $form, array $answers): array
    {
        return self::resolve($form, $answers)['computed'];
    }

    private static function totals(Form $form, array $answers, array $computedIds): array
    {
        if ($computedIds === []) {
            return [];
        }

        try {
            return array_intersect_key(app(ComputedFieldResolver::class)->resolveForForm($form, $answers), $computedIds);
        } catch (Throwable) {
            return [];
        }
    }

    private static function properties(Form $form): array
    {
        return is_array($form->properties) ? $form->properties : [];
    }
}
