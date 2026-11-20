<?php

namespace App\Service\Forms;

use App\Models\Forms\Form;

class FormLogicPropertyResolver
{
    private $property = [];

    private $formData = [];

    private $logic = false;

    public function __construct(private array $prop, private array $values, private ?Form $form = null)
    {
        $this->property = $prop;
        $this->formData = $values;
        $this->logic = isset($this->property['logic']) ? $this->property['logic'] : false;
    }

    public static function isRequired(array $property, array $values, ?Form $form = null): bool
    {
        return (new self($property, $values, $form))->shouldBeRequired();
    }

    public static function isHidden(array $property, array $values, ?Form $form = null): bool
    {
        return (new self($property, $values, $form))->shouldBeHidden();
    }

    public static function isDisabled(array $property, array $values, ?Form $form = null): bool
    {
        return (new self($property, $values, $form))->shouldBeDisabled();
    }

    /**
     * The answers as rules read them. Conditions name a select option by its
     * name, while a client may answer with the option's id; every caller that
     * decides visibility has to see the same value, or the server hides what
     * the respondent was shown.
     */
    public static function withSelectOptionNames(array $properties, array $values): array
    {
        foreach ($properties as $field) {
            $type = $field['type'] ?? null;
            if (!in_array($type, ['select', 'multi_select'], true) || !isset($field['id'], $values[$field['id']])) {
                continue;
            }
            $options = collect($field[$type]['options'] ?? []);
            $name = function ($value) use ($options) {
                $option = $options->first(fn ($op) => isset($op['id'], $op['name']) && ($op['id'] === $value || $op['name'] === $value));

                return $option['name'] ?? $value;
            };
            $values[$field['id']] = is_array($values[$field['id']])
                ? array_map($name, $values[$field['id']])
                : $name($values[$field['id']]);
        }

        return $values;
    }

    private function evaluateConditions(): bool
    {
        $conditions = $this->logic['conditions'] ?? null;
        if ($this->form) {
            return FormLogicConditionChecker::conditionsMetWithForm(
                $conditions,
                $this->formData,
                $this->form
            );
        }

        return FormLogicConditionChecker::conditionsMet($conditions, $this->formData);
    }

    public function shouldBeRequired(): bool
    {
        // Default required to false if not set
        $isRequired = $this->property['required'] ?? false;

        if (! $this->logic) {
            return $isRequired;
        }

        $conditionsMet = $this->evaluateConditions();

        // If conditions are met and we have actions
        if ($conditionsMet && !empty($this->logic['actions'])) {
            // If field is required but should be made optional
            if ($isRequired && (in_array('make-it-optional', $this->logic['actions']) || in_array('hide-block', $this->logic['actions']))) {
                return false;
            }
            // If field is not required but should be required
            if (!$isRequired && in_array('require-answer', $this->logic['actions'])) {
                return true;
            }
        }

        return $isRequired;
    }

    public function shouldBeHidden(): bool
    {
        // A field without the flag is a visible field, as the browser reads
        // it. Treating it as one no rule can hide put the email, the validator
        // and the stored response at odds with the screen for every field an
        // import, a template or the API wrote without `hidden`.
        $hidden = (bool) ($this->property['hidden'] ?? false);
        $actions = is_array($this->logic) && is_array($this->logic['actions'] ?? null) ? $this->logic['actions'] : [];
        if ($actions === [] || ! $this->evaluateConditions()) {
            return $hidden;
        }

        if ($hidden && in_array('show-block', $actions)) {
            return false;
        }

        return $hidden || in_array('hide-block', $actions);
    }

    public function shouldBeDisabled(): bool
    {
        $disabled = (bool) ($this->property['disabled'] ?? false);
        if (!$this->logic || !$this->evaluateConditions()) {
            return $disabled;
        }

        $actions = $this->logic['actions'] ?? [];
        if ($disabled && in_array('enable-block', $actions, true)) {
            return false;
        }

        return $disabled || in_array('disable-block', $actions, true);
    }
}
