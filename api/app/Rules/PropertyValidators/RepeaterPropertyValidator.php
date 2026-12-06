<?php

namespace App\Rules\PropertyValidators;

use App\Service\Forms\RepeaterSchema;
use App\Service\Forms\RepeaterConditions;

/**
 * Validates the shape of a repeatable field group ("רשימת פריטים").
 *
 * The group's definition is the contract every downstream surface trusts: the
 * respondent input renders from it, the answer validator enforces it, the row
 * projection fans a submission out by it, and the spreadsheet writer owns
 * columns named from it. A malformed group is therefore never a cosmetic
 * problem - it is silently wrong data in someone's accounting sheet weeks
 * later. So the shape is validated once, here, at save time, and refused
 * rather than repaired.
 *
 * Errors are author-facing: they name the field the author sees and say what
 * to do, because they land in the save-error modal of a non-technical owner.
 */
class RepeaterPropertyValidator implements PropertyValidatorInterface
{
    public function validate(array $property, int $index, array $context): array
    {
        if (!RepeaterSchema::isRepeater($property)) {
            // A non-repeater must not carry group configuration. Left
            // unchecked, a `repeater` key on a text field would be preserved
            // by the editor forever and would confuse anything that probes
            // for groups by key rather than by type.
            if (array_key_exists('repeater', $property) && $property['repeater'] !== null) {
                return ['repeater' => trans('validation.property.repeater_only_on_group')];
            }

            return [];
        }

        $errors = [];
        $name = $this->propertyName($property);

        $group = $property['repeater'] ?? null;
        if ($group !== null && !is_array($group)) {
            return ['repeater' => trans('validation.property.repeater_invalid', ['name' => $name])];
        }
        if (isset($group['version']) && !in_array($group['version'], [1, RepeaterSchema::CONTRACT_VERSION], true)) {
            $errors['repeater.version'] = 'גרסת רשימת הפריטים אינה נתמכת. טענו מחדש את העורך לפני השמירה.';
        }

        $fields = $group['fields'] ?? [];
        if (!is_array($fields)) {
            return ['repeater.fields' => trans('validation.property.repeater_fields_array', ['name' => $name])];
        }

        $fields = array_values($fields);

        if (count($fields) < 1) {
            $errors['repeater.fields'] = trans('validation.property.repeater_needs_field', ['name' => $name]);
        }

        if (count($fields) > RepeaterSchema::MAX_CHILD_FIELDS) {
            $errors['repeater.fields'] = trans('validation.property.repeater_too_many_fields', [
                'name' => $name,
                'max' => RepeaterSchema::MAX_CHILD_FIELDS,
            ]);
        }

        $seenIds = [];
        $childIds = [];
        $numericChildIds = [];

        foreach ($fields as $childIndex => $child) {
            $prefix = "repeater.fields.{$childIndex}";

            if (!is_array($child)) {
                $errors[$prefix] = trans('validation.property.repeater_field_invalid', [
                    'position' => $childIndex + 1,
                    'name' => $name,
                ]);
                continue;
            }

            $childId = $child['id'] ?? null;
            if (!is_string($childId) || trim($childId) === '') {
                $errors["{$prefix}.id"] = trans('validation.property.repeater_field_id_required', [
                    'position' => $childIndex + 1,
                    'name' => $name,
                ]);
            } elseif ($childId === RepeaterSchema::ENTRY_INDEX_KEY) {
                $errors["{$prefix}.id"] = trans('validation.not_in', ['attribute' => 'id']);
            } elseif (isset($seenIds[$childId])) {
                // Entry answers are keyed by child id, so a duplicate means
                // one column silently overwrites another inside every entry.
                $errors["{$prefix}.id"] = trans('validation.property.repeater_field_duplicate_id', [
                    'name' => $name,
                ]);
            } else {
                $seenIds[$childId] = true;
                $childIds[] = $childId;
            }

            $childName = $child['name'] ?? null;
            if (!is_string($childName) || trim($childName) === '') {
                $errors["{$prefix}.name"] = trans('validation.property.repeater_field_name_required', [
                    'position' => $childIndex + 1,
                    'name' => $name,
                ]);
            }

            $childType = $child['type'] ?? null;
            if (!is_string($childType) || !in_array($childType, RepeaterSchema::ALLOWED_CHILD_TYPES, true)) {
                $errors["{$prefix}.type"] = trans('validation.property.repeater_field_type_unsupported', [
                    'field' => is_string($childName) && trim($childName) !== ''
                        ? $childName
                        : trans('validation.property.unnamed_field'),
                    'name' => $name,
                ]);
                continue;
            }

            if (in_array($childType, ['number', 'computed'], true) && is_string($childId) && $childId !== '') {
                $numericChildIds[] = $childId;
            }

            foreach ([new CorePropertyValidator(), new RememberOnDevicePropertyValidator(), new TypePropertyValidator(), new SelectOptionsPropertyValidator()] as $validator) {
                foreach ($validator->validate($child, $childIndex, $context) as $key => $error) {
                    $errors["{$prefix}.{$key}"] = $error;
                }
            }

            foreach (RepeaterSchema::REJECTED_CHILD_KEYS as $rejected) {
                if (array_key_exists($rejected, $child) && !empty($child[$rejected])) {
                    $errors["{$prefix}.{$rejected}"] = trans('validation.property.repeater_field_option_unsupported', [
                        'option' => PropertyFieldLabel::for($rejected),
                        'field' => is_string($childName) && trim($childName) !== ''
                            ? $childName
                            : trans('validation.property.unnamed_field'),
                    ]);
                }
            }

            foreach (array_diff(array_keys($child), RepeaterSchema::ALLOWED_CHILD_KEYS, RepeaterSchema::REJECTED_CHILD_KEYS) as $unsupported) {
                $errors["{$prefix}.{$unsupported}"] = trans('validation.property.repeater_field_option_unsupported', [
                    'option' => PropertyFieldLabel::for($unsupported),
                    'field' => $childName ?? trans('validation.property.unnamed_field'),
                ]);
            }
            if (!empty($child['hidden']) && !empty($child['required'])) {
                $errors["{$prefix}.required"] = 'שדה שמוסתר תמיד אינו יכול להיות חובה. בטלו את החובה או את ההסתרה הקבועה.';
            }
            if ($childType !== 'select' && !empty($child['allow_creation'])) {
                $errors["{$prefix}.allow_creation"] = 'אפשרויות חדשות זמינות רק בשדה בחירה יחידה. בחרו סוג זה או בטלו את הוספת האפשרויות.';
            }

            if ($childType === 'select') {
                $options = $child['select']['options'] ?? null;
                if (!is_array($options) || count($options) < 1) {
                    $errors["{$prefix}.select.options"] = trans('validation.property.repeater_field_options_required', [
                        'field' => is_string($childName) && trim($childName) !== ''
                            ? $childName
                            : trans('validation.property.unnamed_field'),
                    ]);
                }
                foreach (is_array($options) ? $options : [] as $optionIndex => $option) {
                    if (!is_array($option)) {
                        continue;
                    }
                    foreach (array_diff(array_keys($option), ['id', 'name', 'image']) as $key) {
                        if ($option[$key] !== null && $option[$key] !== []) {
                            $errors["{$prefix}.select.options.{$optionIndex}.{$key}"] = trans('validation.property.repeater_field_option_unsupported', [
                                'option' => PropertyFieldLabel::for($key),
                                'field' => $childName ?? trans('validation.property.unnamed_field'),
                            ]);
                        }
                    }
                }
            }
        }

        $errors += $this->validateEntryBounds($property, $name);
        $errors += $this->validateTotals($property, $name, $childIds, $numericChildIds, $context);
        $errors += RepeaterConditions::validateDefinition($property, $context['properties'] ?? [$property]);

        return $errors;
    }

    /**
     * `min_entries` / `max_entries` bound one submission's fan-out. The
     * ceiling is not negotiable: it is what keeps a single response from
     * becoming hundreds of spreadsheet rows.
     *
     * @return array<string, string>
     */
    private function validateEntryBounds(array $property, string $name): array
    {
        $errors = [];

        $max = $property['max_entries'] ?? null;
        if ($max !== null) {
            if (filter_var($max, FILTER_VALIDATE_INT) === false || (int) $max < 1) {
                $errors['max_entries'] = trans('validation.property.repeater_max_entries_invalid', ['name' => $name]);
            } elseif ((int) $max > RepeaterSchema::ENTRIES_CEILING) {
                $errors['max_entries'] = trans('validation.property.repeater_max_entries_ceiling', [
                    'name' => $name,
                    'max' => RepeaterSchema::ENTRIES_CEILING,
                ]);
            }
        }

        $min = $property['min_entries'] ?? null;
        if ($min !== null) {
            if (filter_var($min, FILTER_VALIDATE_INT) === false || (int) $min < 0) {
                $errors['min_entries'] = trans('validation.property.repeater_min_entries_invalid', ['name' => $name]);
            } elseif ((int) $min > (is_numeric($max) ? (int) $max : RepeaterSchema::DEFAULT_MAX_ENTRIES)) {
                $errors['min_entries'] = trans('validation.property.repeater_min_above_max', ['name' => $name]);
            }
        }

        return $errors;
    }

    /**
     * The optional "the amounts must add up" guard.
     *
     * `total_field` names a numeric child to sum; `total_must_equal` names a
     * top-level number or computed field the sum has to match. Both are
     * references, and a reference to a field that no longer exists is the
     * classic way a form quietly stops enforcing the one rule its owner cared
     * about - so both are resolved at save time.
     *
     * @param  array<int, string>  $childIds
     * @param  array<int, string>  $numericChildIds
     * @return array<string, string>
     */
    private function validateTotals(array $property, string $name, array $childIds, array $numericChildIds, array $context): array
    {
        $errors = [];

        $totalField = $property['total_field'] ?? null;
        if ($totalField !== null && $totalField !== '') {
            if (!is_string($totalField) || !in_array($totalField, $numericChildIds, true)) {
                $errors['total_field'] = trans('validation.property.repeater_total_field_invalid', ['name' => $name]);
            }
        }

        $mustEqual = $property['total_must_equal'] ?? null;
        if ($mustEqual !== null && $mustEqual !== '') {
            if (!is_string($mustEqual)) {
                $errors['total_must_equal'] = trans('validation.property.repeater_total_target_invalid', ['name' => $name]);
            } elseif ($totalField === null || $totalField === '') {
                // Matching a target without choosing what to sum is a rule
                // that can never pass or fail; refuse it rather than store a
                // guard that does nothing.
                $errors['total_must_equal'] = trans('validation.property.repeater_total_needs_source', ['name' => $name]);
            } else {
                $target = $this->findProperty($context['properties'] ?? [], $mustEqual);
                $targetType = is_array($target) ? ($target['type'] ?? null) : null;
                if ($target === null || !in_array($targetType, ['number', 'computed'], true)) {
                    $errors['total_must_equal'] = trans('validation.property.repeater_total_target_invalid', ['name' => $name]);
                }
            }
        }

        // Guard against a stale id that once pointed at a child field.
        if (is_string($totalField) && $totalField !== '' && $childIds !== [] && !in_array($totalField, $childIds, true)) {
            $errors['total_field'] = trans('validation.property.repeater_total_field_invalid', ['name' => $name]);
        }

        return $errors;
    }

    private function findProperty(mixed $properties, string $id): ?array
    {
        if (!is_iterable($properties)) {
            return null;
        }

        foreach ($properties as $property) {
            if (is_array($property) && ($property['id'] ?? null) === $id) {
                return $property;
            }
        }

        return null;
    }

    private function propertyName(array $property): string
    {
        $name = $property['name'] ?? null;

        return is_string($name) && trim($name) !== ''
            ? $name
            : trans('validation.property.unnamed_field');
    }
}
