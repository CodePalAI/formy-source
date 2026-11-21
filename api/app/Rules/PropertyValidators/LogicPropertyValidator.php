<?php

namespace App\Rules\PropertyValidators;

use App\Service\Forms\FormLogicValueResolver;

/**
 * Validates logic configuration for form properties.
 * Checks that conditions and actions are properly configured.
 */
class LogicPropertyValidator implements PropertyValidatorInterface
{
    public const ACTIONS_VALUES = [
        'show-block',
        'hide-block',
        'make-it-optional',
        'require-answer',
        'enable-block',
        'disable-block',
        'skip-to-page',
        'set-value',
    ];

    /**
     * Blocks that render content rather than collect it. They may only be shown
     * or hidden — with one exception, below, because a page break is also the
     * only block that is a branch point.
     */
    private const LAYOUT_BLOCKS = ['nf-text', 'nf-code', 'nf-page-break', 'nf-divider', 'nf-image', 'nf-video', 'nf-audio'];

    private static ?array $conditionMappingData = null;

    private bool $isConditionCorrect = true;
    private bool $isActionCorrect = true;
    private array $conditionErrors = [];
    private int $conditionCount = 0;
    private array $field = [];
    private array $logic = [];
    private string $operator = '';

    public static function getConditionMapping(): array
    {
        if (self::$conditionMappingData === null) {
            self::$conditionMappingData = config('opnform.condition_mapping');
        }

        return self::$conditionMappingData;
    }

    public function validate(array $property, int $index, array $context): array
    {
        $errors = [];

        // Reset state for this validation
        $this->isConditionCorrect = true;
        $this->isActionCorrect = true;
        $this->conditionErrors = [];
        $this->conditionCount = 0;
        $this->field = $property;
        $this->logic = [];

        $logic = $property['logic'] ?? null;

        // Early bail for empty/null logic
        if (empty($logic) || !is_array($logic)) {
            return $errors;
        }

        $this->logic = $logic;

        // If no conditions, logic is valid (empty logic)
        if (!isset($logic['conditions'])) {
            return $errors;
        }

        // Check conditions
        $this->checkConditions($logic['conditions']);

        // Check actions
        $this->checkActions($logic['actions'] ?? null);

        // Build error message if validation failed
        if (!$this->isConditionCorrect || !$this->isActionCorrect) {
            $errors['logic'] = $this->buildErrorMessage($property['name'] ?? trans('validation.property.unnamed_field'));
        }

        return $errors;
    }

    private function checkBaseCondition(array $condition): void
    {
        if (!isset($condition['value'])) {
            $this->isConditionCorrect = false;
            $this->conditionErrors[] = trans('validation.form_property_logic.errors.missing_condition_body');
            return;
        }

        if (!isset($condition['value']['property_meta'])) {
            $this->isConditionCorrect = false;
            $this->conditionErrors[] = trans('validation.form_property_logic.errors.missing_condition_property');
            return;
        }

        if (!isset($condition['value']['property_meta']['type'])) {
            $this->isConditionCorrect = false;
            $this->conditionErrors[] = trans('validation.form_property_logic.errors.missing_condition_property_type');
            return;
        }

        if (!isset($condition['value']['operator'])) {
            $this->isConditionCorrect = false;
            $this->conditionErrors[] = trans('validation.form_property_logic.errors.missing_condition_operator');
            return;
        }

        $typeField = $condition['value']['property_meta']['type'];
        $operator = $condition['value']['operator'];
        $this->operator = $operator;

        // Get mapping once for this check
        $mapping = self::getConditionMapping();

        if (!isset($mapping[$typeField])) {
            $this->isConditionCorrect = false;
            $this->conditionErrors[] = trans('validation.form_property_logic.errors.configuration_missing_condition_type');
            return;
        }

        if (!isset($mapping[$typeField]['comparators'][$operator])) {
            $this->isConditionCorrect = false;
            $this->conditionErrors[] = trans('validation.form_property_logic.errors.configuration_missing_condition_operator');
            return;
        }

        $comparatorDef = $mapping[$typeField]['comparators'][$operator];
        $needsValue = !empty((array)$comparatorDef);

        if ($needsValue && !isset($condition['value']['value'])) {
            $this->isConditionCorrect = false;
            $this->conditionErrors[] = trans('validation.form_property_logic.errors.missing_condition_value');
            return;
        }

        if ($needsValue) {
            $type = $comparatorDef['expected_type'] ?? null;
            $value = $condition['value']['value'];

            if (is_array($type)) {
                $foundCorrectType = false;
                foreach ($type as $subtype) {
                    if ($this->valueHasCorrectType($subtype, $value)) {
                        $foundCorrectType = true;
                    }
                }
                if (!$foundCorrectType) {
                    $this->isConditionCorrect = false;
                    $this->conditionErrors[] = trans('validation.form_property_logic.errors.wrong_condition_value_type');
                }
            } else {
                if (!$this->valueHasCorrectType($type, $value)) {
                    $this->isConditionCorrect = false;
                    $this->conditionErrors[] = trans('validation.form_property_logic.errors.wrong_condition_value_type');
                }
            }
        }
    }

    private function valueHasCorrectType(?string $type, mixed $value): bool
    {
        if (is_string($value) && str_contains($value, 'mention-field-id')) {
            return true;
        }

        if ($type === 'string') {
            $mapping = self::getConditionMapping();
            $fieldType = $this->field['type'] ?? null;
            $format = $mapping[$fieldType]['comparators'][$this->operator]['format'] ?? null;
            if ($format && ($format['type'] ?? null) === 'regex') {
                // Compiled through FormRegex so that a pattern accepted here is
                // exactly the set of patterns that can run at evaluation time.
                if (\App\Service\Forms\FormRegex::isValid(is_string($value) ? $value : null)) {
                    return true;
                }

                $this->conditionErrors[] = trans('validation.form_property_logic.errors.invalid_regex_pattern');

                return false;
            }
        }

        if (
            ($type === 'string' && gettype($value) !== 'string') ||
            ($type === 'boolean' && !is_bool($value)) ||
            ($type === 'number' && !is_numeric($value)) ||
            ($type === 'object' && !is_array($value))
        ) {
            return false;
        }

        return true;
    }

    private function checkConditions(mixed $conditions, int $depth = 0): void
    {
        // Rejected at save rather than silently ignored at evaluation time: a
        // rule that quietly never fires is worse than one that refuses to
        // save, because the form owner only finds out from the answers they
        // never received.
        if ($depth > \App\Service\Forms\FormLogicConditionChecker::MAX_CONDITION_DEPTH) {
            $this->isConditionCorrect = false;
            $this->conditionErrors[] = trans('validation.form_property_logic.errors.conditions_too_deep', [
                'max' => \App\Service\Forms\FormLogicConditionChecker::MAX_CONDITION_DEPTH,
            ]);
            return;
        }

        if (++$this->conditionCount > \App\Service\Forms\FormLogicConditionChecker::MAX_CONDITION_COUNT) {
            $this->isConditionCorrect = false;
            $this->conditionErrors[] = trans('validation.form_property_logic.errors.too_many_conditions', [
                'max' => \App\Service\Forms\FormLogicConditionChecker::MAX_CONDITION_COUNT,
            ]);
            return;
        }

        if (!is_array($conditions)) {
            $this->isConditionCorrect = false;
            $this->conditionErrors[] = trans('validation.form_property_logic.errors.conditions_must_be_array');
            return;
        }

        if (array_key_exists('operatorIdentifier', $conditions)) {
            if (($conditions['operatorIdentifier'] !== 'and') && ($conditions['operatorIdentifier'] !== 'or')) {
                $this->conditionErrors[] = trans('validation.form_property_logic.errors.missing_operator');
                $this->isConditionCorrect = false;
                return;
            }

            if (isset($conditions['operatorIdentifier']['children'])) {
                $this->conditionErrors[] = trans('validation.form_property_logic.errors.extra_condition');
                $this->isConditionCorrect = false;
                return;
            }

            if (!isset($conditions['children']) || !is_array($conditions['children'])) {
                $this->conditionErrors[] = trans('validation.form_property_logic.errors.wrong_sub_condition_type');
                $this->isConditionCorrect = false;
                return;
            }

            foreach ($conditions['children'] as $child) {
                $this->checkConditions($child, $depth + 1);

                // One over-sized tree produces one error, not thousands.
                if (!$this->isConditionCorrect) {
                    return;
                }
            }
        } elseif (isset($conditions['identifier'])) {
            $this->checkBaseCondition($conditions);
        }
    }

    private function checkActions(mixed $actions): void
    {
        if (!is_array($actions) || count($actions) === 0) {
            $this->isActionCorrect = false;
            return;
        }

        $fieldType = $this->field['type'] ?? null;
        $isLayoutBlock = in_array($fieldType, self::LAYOUT_BLOCKS);
        $isHidden = $this->field['hidden'] ?? false;
        $isRequired = $this->field['required'] ?? false;
        $isDisabled = $this->field['disabled'] ?? false;

        foreach ($actions as $action) {
            if (!in_array($action, self::ACTIONS_VALUES)) {
                $this->isActionCorrect = false;
                break;
            }

            if ($action === FormLogicValueResolver::ACTION) {
                // Writing a value is about the field's *content*, so unlike
                // every action below it the field's own hidden/required/
                // disabled state has no bearing on whether it is allowed — a
                // hidden field carrying a tag is the single most common reason
                // to want this at all. What it does need is somewhere to put
                // the value and something to put there.
                $definition = FormLogicValueResolver::definitionFor($this->field);
                if (
                    !in_array($fieldType, FormLogicValueResolver::TARGET_TYPES, true)
                    || $definition === null
                ) {
                    $this->isActionCorrect = false;
                    $this->conditionErrors[] = trans('validation.form_property_logic.errors.set_value_invalid');
                    break;
                }

                // A choice field accepts only its own options, and the submit
                // path enforces it. A rule carrying a value outside that list
                // would fill a field the respondent cannot edit with something
                // the form then refuses, so it is stopped at save instead.
                if (
                    ($definition['source'] ?? null) === 'literal'
                    && !FormLogicValueResolver::literalFitsChoices($this->field, $definition['value'] ?? null)
                ) {
                    $this->isActionCorrect = false;
                    $this->conditionErrors[] = trans('validation.form_property_logic.errors.set_value_invalid');
                    break;
                }

                continue;
            }

            if ($action === 'skip-to-page') {
                // A page break is the only block that *is* a branch point, and
                // a skip with no destination is exactly the half-built rule to
                // refuse: it would save as configured and then do nothing.
                if ($fieldType !== 'nf-page-break' || empty($this->logic['skipTo'] ?? null)) {
                    $this->isActionCorrect = false;
                    $this->conditionErrors[] = trans('validation.form_property_logic.errors.skip_to_page_invalid');
                    break;
                }

                continue;
            }

            if (
                ($isLayoutBlock && !in_array($action, ['hide-block', 'show-block'])) ||
                ($isHidden && !in_array($action, ['show-block', 'require-answer'])) ||
                ($isRequired && !in_array($action, ['make-it-optional', 'hide-block', 'disable-block'])) ||
                ($isDisabled && !in_array($action, ['enable-block', 'require-answer', 'make-it-optional']))
            ) {
                $this->isActionCorrect = false;
                break;
            }
        }
    }

    private function buildErrorMessage(string $fieldName): string
    {
        $message = '';

        if (!$this->isConditionCorrect) {
            $message = trans('validation.form_property_logic.conditions_incomplete', ['field' => $fieldName]);
        } elseif (!$this->isActionCorrect) {
            $message = trans('validation.form_property_logic.actions_invalid', ['field' => $fieldName]);
        }

        if (count($this->conditionErrors) > 0) {
            $message .= trans('validation.form_property_logic.details_prefix') . implode(', ', $this->conditionErrors);
        }

        return $message;
    }
}
