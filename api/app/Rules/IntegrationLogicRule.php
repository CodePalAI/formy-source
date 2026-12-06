<?php

namespace App\Rules;

use App\Rules\PropertyValidators\LogicPropertyValidator;
use Closure;
use Illuminate\Contracts\Validation\DataAwareRule;
use Illuminate\Contracts\Validation\ValidationRule;

class IntegrationLogicRule implements DataAwareRule, ValidationRule
{
    private const DETAIL_PREFIX_KEY = 'validation.integration_logic.details_prefix';

    private const INCOMPLETE_KEY = 'validation.integration_logic.incomplete';

    private $isConditionCorrect = true;

    private $conditionErrors = [];

    private $field = [];

    private $data = [];

    private function pushConditionError(string $key): void
    {
        $this->isConditionCorrect = false;
        $this->conditionErrors[] = $key;
    }

    private function checkBaseCondition($condition)
    {

        if (!isset($condition['value'])) {
            $this->pushConditionError('missing_condition_body');

            return;
        }

        if (!isset($condition['value']['property_meta'])) {
            $this->pushConditionError('missing_condition_property');

            return;
        }

        if (!isset($condition['value']['property_meta']['type'])) {
            $this->pushConditionError('missing_condition_property_type');

            return;
        }

        if (!isset($condition['value']['operator'])) {
            $this->pushConditionError('missing_condition_operator');

            return;
        }

        $typeField = $condition['value']['property_meta']['type'];
        $operator = $condition['value']['operator'];

        // If operator has no format and no expected_type, it means it doesn't need input
        if (!isset(LogicPropertyValidator::getConditionMapping()[$typeField]['comparators'][$operator]['expected_type'])) {
            return;
        }

        if (!isset($condition['value']['value'])) {
            $this->pushConditionError('missing_condition_value');

            return;
        }

        $value = $condition['value']['value'];

        if (!isset(LogicPropertyValidator::getConditionMapping()[$typeField])) {
            $this->pushConditionError('configuration_missing_condition_type');

            return;
        }

        if (!isset(LogicPropertyValidator::getConditionMapping()[$typeField]['comparators'][$operator])) {
            $this->pushConditionError('configuration_missing_condition_operator');

            return;
        }

        $type = LogicPropertyValidator::getConditionMapping()[$typeField]['comparators'][$operator]['expected_type'];

        if (is_array($type)) {
            $foundCorrectType = false;
            foreach ($type as $subtype) {
                if ($this->valueHasCorrectType($subtype, $value)) {
                    $foundCorrectType = true;
                }
            }
            if (!$foundCorrectType) {
                $this->pushConditionError('wrong_condition_value_type');
            }
        } else {
            if (!$this->valueHasCorrectType($type, $value)) {
                $this->pushConditionError('wrong_condition_value_type');
            }
        }
    }

    private function valueHasCorrectType($type, $value)
    {
        if (is_string($value) && str_contains($value, 'mention-field-id')) {
            return true;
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

    private function checkConditions($conditions)
    {
        if (array_key_exists('operatorIdentifier', $conditions)) {
            if (($conditions['operatorIdentifier'] !== 'and') && ($conditions['operatorIdentifier'] !== 'or')) {
                $this->pushConditionError('missing_operator');

                return;
            }

            if (isset($conditions['operatorIdentifier']['children'])) {
                $this->pushConditionError('extra_condition');

                return;
            }

            if (!is_array($conditions['children'])) {
                $this->pushConditionError('wrong_sub_condition_type');

                return;
            }

            foreach ($conditions['children'] as &$child) {
                $this->checkConditions($child);
            }
        } elseif (isset($conditions['identifier'])) {
            $this->checkBaseCondition($conditions);
        }
    }

    /**
     * Determine if the validation rule passes.
     *
     * @param  string  $attribute
     * @param  mixed  $value
     * @return bool
     */
    public function passes($attribute, $value)
    {
        if (isset($value)) {
            $this->checkConditions($value);
        }

        return $this->isConditionCorrect;
    }

    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if (!$this->passes($attribute, $value)) {
            $fail($this->message());
        }
    }

    /**
     * Get the validation error message.
     */
    public function message()
    {
        $message = null;
        if (!$this->isConditionCorrect) {
            $message = trans(self::INCOMPLETE_KEY);
        }
        if (count($this->conditionErrors) > 0) {
            $details = array_map(
                fn (string $key) => trans('validation.integration_logic.' . $key),
                array_values(array_unique($this->conditionErrors))
            );

            return $message . ' ' . trans(self::DETAIL_PREFIX_KEY) . ' ' . implode(', ', $details);
        }

        return $message;
    }

    /**
     * Set the data under validation.
     *
     * @param  array  $data
     * @return $this
     */
    public function setData($data)
    {
        $this->data = $data;
        $this->isConditionCorrect = true;
        $this->conditionErrors = [];

        return $this;
    }
}
