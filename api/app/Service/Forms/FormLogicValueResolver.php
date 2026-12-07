<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;

/**
 * Values a rule fills in on the respondent's behalf.
 *
 * The browser writes these into the field as the respondent answers, but what
 * the browser sends is a claim, not a fact. This runs the same rules against
 * the arriving answers and overwrites whatever came in, so a rule that tags a
 * submission means the same thing whether the respondent used the form, a
 * stale tab, or curl.
 *
 * Mirrors `client/lib/forms/logicValues.js`. The two must agree exactly: the
 * browser's copy is what the respondent sees, this one is what gets stored,
 * and a disagreement is a field that visibly said one thing and silently
 * recorded another.
 */
class FormLogicValueResolver
{
    public const ACTION = 'set-value';

    public const SOURCE_LITERAL = 'literal';

    public const SOURCE_FIELD = 'field';

    /**
     * Field types a rule may write into.
     *
     * Left out deliberately: uploads and signatures, which are not values an
     * author can type; matrices and repeaters, which are shapes rather than
     * answers; and payments, where a forced amount would be a way to charge
     * someone the wrong number.
     */
    public const TARGET_TYPES = [
        'text',
        'email',
        'url',
        'phone_number',
        'number',
        'date',
        'select',
        'rating',
        'scale',
        'slider',
    ];

    /**
     * One rule may depend on what another wrote, and rules are stored in field
     * order, so the reader can sit above the writer.
     *
     * A pass advances every chain by exactly one link, so a form with N rules
     * holds a chain at most N long and settles within N passes; the extra one
     * confirms it. Anything still moving after that is circular and is left
     * where the last pass put it.
     *
     * This runs once per submission with no reactive loop behind it, so a
     * budget shorter than the chain would not merely stop early — it would
     * store a value the payload chose rather than one the rules derived, on
     * exactly the tampered submission this exists to defend against.
     *
     * Mirrors `passBudget` in `client/lib/forms/logicValues.js`.
     */
    private static function passBudget(int $ruleCount): int
    {
        return $ruleCount + 1;
    }

    /**
     * Every field a rule is currently writing into, as `[fieldId => value]`.
     *
     * Absent means no rule applies, which is different from present-and-null:
     * the first leaves the respondent's answer alone, the second is a rule
     * that deliberately blanks the field.
     */
    public static function resolve(Form $form, array $formData): array
    {
        $rules = [];

        foreach ($form->properties ?? [] as $property) {
            if (self::definitionFor($property) !== null) {
                $rules[] = $property;
            }
        }

        if ($rules === []) {
            return [];
        }

        $forced = [];

        $maxPasses = self::passBudget(count($rules));

        for ($pass = 0; $pass < $maxPasses; $pass++) {
            $merged = array_replace($formData, $forced);
            $next = [];

            foreach ($rules as $property) {
                if (!FormLogicConditionChecker::conditionsMet($property['logic']['conditions'] ?? null, $merged)) {
                    continue;
                }

                $next[$property['id']] = self::valueFor(self::definitionFor($property), $merged);
            }

            $settled = $forced == $next;
            $forced = $next;

            if ($settled) {
                break;
            }
        }

        return $forced;
    }

    /**
     * The payload, or null when the rule is not finished.
     *
     * The editor writes the action the moment it is picked, before a value is
     * chosen, so half-written rules reach storage routinely. One must do
     * nothing at all rather than force a field to empty.
     */
    /**
     * Whether a fixed value is one this field would actually accept.
     *
     * Mirrors `literalFitsChoices` in `client/lib/forms/logicValues.js`.
     */
    public static function literalFitsChoices(array $property, mixed $value): bool
    {
        $type = $property['type'] ?? null;
        $settings = $type === null ? null : ($property[$type] ?? null);
        $options = is_array($settings) ? ($settings['options'] ?? null) : null;

        if (!is_array($options) || $options === []) {
            return true;
        }

        if (!empty($settings['allow_creation']) || !empty($settings['allow_other'])) {
            return true;
        }

        $names = array_map(
            fn ($option) => (string) (is_array($option) ? ($option['name'] ?? '') : $option),
            $options,
        );

        $fits = fn ($candidate) => in_array((string) $candidate, $names, true);

        if (is_array($value)) {
            foreach ($value as $entry) {
                if (!$fits($entry)) {
                    return false;
                }
            }

            return true;
        }

        return $fits($value);
    }

    public static function definitionFor(?array $property): ?array
    {
        $logic = $property['logic'] ?? null;

        if (!is_array($logic) || !isset($property['id'])) {
            return null;
        }

        $actions = $logic['actions'] ?? [];

        if (!is_array($actions) || !in_array(self::ACTION, $actions, true)) {
            return null;
        }

        $definition = $logic['setValue'] ?? null;

        if (!is_array($definition)) {
            return null;
        }

        $source = $definition['source'] ?? null;

        if ($source === self::SOURCE_FIELD) {
            return !empty($definition['fieldId']) ? $definition : null;
        }

        if ($source === self::SOURCE_LITERAL) {
            $value = $definition['value'] ?? null;

            if ($value === null) {
                return null;
            }

            // `\s` with `/u`, not `trim()`: PHP's default charlist is ASCII
            // only, while the browser's `String.trim()` also strips a
            // non-breaking space, a BOM and the wider Unicode spaces. A rule
            // whose value is one of those would read as unfinished on the
            // client — field editable, respondent types a real answer — and as
            // finished on the server, which would then overwrite that answer
            // with the blank. Unreachable through the editor, reachable
            // through the API, an import, or AI generation.
            if (is_string($value) && preg_match('/^[\s\x{FEFF}]*$/u', $value) === 1) {
                return null;
            }

            return $definition;
        }

        return null;
    }

    private static function valueFor(array $definition, array $data): mixed
    {
        if (($definition['source'] ?? null) === self::SOURCE_FIELD) {
            return $data[$definition['fieldId']] ?? null;
        }

        return $definition['value'] ?? null;
    }
}
