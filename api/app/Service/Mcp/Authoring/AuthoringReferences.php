<?php

namespace App\Service\Mcp\Authoring;

use App\Models\Forms\Form;
use App\Service\Forms\Computed\ComputedFieldResolver;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\DraftSchemas;
use App\Service\Mcp\Schemas\ErrorCode;
use stdClass;

final readonly class AuthoringReferences
{
    private const KNOWN_FIELD_KEYS = [
        'id', 'type', 'name', 'help', 'hidden', 'required', 'placeholder', 'width', 'disabled',
        'prefill', 'help_position', 'ai_locked', 'logic', 'formula', 'mode', 'from_field', 'to_field', 'date_field',
        'multi_lines', 'generates_uuid', 'generates_auto_increment_id', 'auto_increment_prefix',
        'auto_increment_min_digits', 'max_char_limit', 'hide_field_name',
        'show_char_limit', 'secret_input', 'with_time', 'time_only', 'date_range', 'prefill_today',
        'disable_past_dates', 'disable_future_dates', 'use_simple_text_input', 'use_toggle_switch',
        'select', 'without_dropdown', 'use_focused_selector', 'allow_creation', 'allow_other', 'shuffle_options',
        'min_value', 'max_value', 'display_style', 'next_btn_text', 'previous_btn_text', 'file_upload',
    ];

    public function __construct(private DraftAuthoringArguments $inputs)
    {
    }

    /** Current and proposed dependencies are ANDed, including downstream consumers. */
    public function resolve(Form $form, string $operation, stdClass $arguments): array
    {
        $fields = $this->fields($form);
        $ids = $this->inputs->references($operation, $arguments);
        $this->collect($arguments, $ids);
        if ($this->inputs->needsWholeForm($operation, $arguments)) {
            $ids = [...$ids, ...array_keys($fields)];
        }
        $edges = [];
        foreach ($fields as $id => $field) {
            $references = $this->fieldReferences($field);
            if ($operation === 'forms.calculations.draft') {
                foreach ($arguments->changes as $change) {
                    if ($change->field_id === $id) {
                        $references = [...$references, ...ComputedFieldResolver::extractDependencies($change->formula)];
                    }
                }
            }
            foreach ($references as $reference) {
                $edges[$id][] = $reference;
                $edges[$reference][] = $id;
            }
        }
        $seen = [];
        while ($ids !== []) {
            $id = array_pop($ids);
            if (isset($seen[$id])) {
                continue;
            }
            $seen[$id] = true;
            if (count($seen) > 500) {
                throw new OperationException(OperationFailure::LimitExceeded);
            }
            $ids = [...$ids, ...($edges[$id] ?? [])];
        }
        $ids = array_map('strval', array_keys($seen));
        sort($ids, SORT_STRING);

        return $ids;
    }

    public function fields(Form $form): array
    {
        $properties = $form->properties;
        if (! is_array($properties) || ! array_is_list($properties) || count($properties) > 500) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        $fields = [];
        foreach ($properties as $field) {
            if (! is_array($field) || ! is_string($field['id'] ?? null) || isset($fields[$field['id']])) {
                throw new OperationException(OperationFailure::NotConfigured);
            }
            $fields[$field['id']] = $field;
        }

        return $fields;
    }

    /** Unknown reference-bearing surfaces are unavailable, not an empty dependency set. */
    public function assertSupported(Form $form): void
    {
        if ($form->custom_code !== null && $form->custom_code !== '') {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        foreach (['ending_rules', 'settings', 'translations', 'signing_flow_settings'] as $key) {
            if ($form->{$key} !== null && $form->{$key} !== []) {
                throw new OperationException(OperationFailure::NotConfigured);
            }
        }
        if ($form->signing_flow_enabled) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        foreach ($this->fields($form) as $field) {
            if (! in_array($field['type'] ?? null, [...DraftSchemas::FIELD_TYPES, 'computed', 'nf-divider', 'nf-page-break'], true)) {
                throw new OperationException(OperationFailure::NotConfigured);
            }
            if (array_diff(array_keys($field), self::KNOWN_FIELD_KEYS) !== []) {
                throw new OperationException(OperationFailure::NotConfigured);
            }
            if (($field['type'] ?? null) === 'computed'
                && (($field['mode'] ?? 'number') !== 'number'
                    || isset($field['from_field']) || isset($field['to_field']) || isset($field['date_field']))) {
                throw new OperationException(OperationFailure::NotConfigured);
            }
            if (isset($field['select']) && $field['select'] !== []) {
                $this->selectOptions($field['select']);
            }
            foreach (['repeater', 'show_when', 'validation', 'custom_validation', 'prefill'] as $key) {
                if (array_key_exists($key, $field) && $field[$key] !== null && $field[$key] !== [] && $field[$key] !== '') {
                    throw new OperationException(OperationFailure::NotConfigured);
                }
            }
            if (array_key_exists('logic', $field)) {
                AuthoringLogic::describe($field['logic']);
            }
            foreach (['secret_input', 'file_upload', 'ai_locked'] as $flag) {
                if (array_key_exists($flag, $field) && ! is_bool($field[$flag])) {
                    throw new OperationException(OperationFailure::NotConfigured);
                }
            }
        }
    }

    public function assertEditable(Form $form, string $operation, stdClass $arguments): void
    {
        $fields = $this->fields($form);
        foreach ($this->inputs->touched($operation, $arguments) as $id) {
            if (isset($fields[$id]) && ($fields[$id]['ai_locked'] ?? false)) {
                throw new ContractViolation(ErrorCode::Forbidden);
            }
        }
        if ($operation === 'forms.calculations.draft') {
            foreach ($arguments->changes as $change) {
                $field = $fields[$change->field_id] ?? null;
                if ($field !== null && (($field['type'] ?? null) !== 'computed'
                    || ! in_array($field['mode'] ?? 'number', ['number'], true)
                    || isset($field['from_field']) || isset($field['to_field']) || isset($field['date_field']))) {
                    throw new OperationException(OperationFailure::NotConfigured);
                }
            }
        }
    }

    private function fieldReferences(array $field): array
    {
        $ids = [];
        foreach (['from_field', 'to_field', 'date_field'] as $key) {
            if (is_string($field[$key] ?? null) && $field[$key] !== '') {
                $ids[] = $field[$key];
            }
        }
        if (is_string($field['formula'] ?? null)) {
            $ids = [...$ids, ...ComputedFieldResolver::extractDependencies($field['formula'])];
        }
        foreach (['name', 'help', 'placeholder', 'prefill'] as $key) {
            $this->collect($field[$key] ?? null, $ids);
        }
        $options = isset($field['select']) && $field['select'] !== [] ? $this->selectOptions($field['select']) : [];
        foreach ($options as $option) {
            $this->collect($option['name'] ?? null, $ids);
        }
        // Only static inspection: never run conditions or resolve respondent answers.
        $this->collect($field['logic'] ?? null, $ids);
        $this->collect($field['show_when'] ?? null, $ids);
        $this->collect($field['validation'] ?? null, $ids);

        return array_values(array_unique($ids));
    }

    private function selectOptions(mixed $select): array
    {
        if (! is_array($select) || array_diff(array_keys($select), ['options']) !== []
            || ! is_array($select['options'] ?? null) || ! array_is_list($select['options'])) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        if (count($select['options']) > 100) {
            throw new OperationException(OperationFailure::LimitExceeded);
        }
        foreach ($select['options'] as $option) {
            if (! is_array($option) || array_diff(array_keys($option), ['id', 'name']) !== []
                || ! is_string($option['id'] ?? null) || ! is_string($option['name'] ?? null)) {
                throw new OperationException(OperationFailure::NotConfigured);
            }
        }

        return $select['options'];
    }

    private function collect(mixed $value, array &$ids, int $depth = 0): void
    {
        if ($depth > 16 || count($ids) > 1000) {
            throw new OperationException(OperationFailure::LimitExceeded);
        }
        if (is_string($value)) {
            $ids = [...$ids, ...ComputedFieldResolver::extractDependencies($value)];
            // Native rich-text mentions are HTML attributes, not only double-quoted formula tokens.
            if (preg_match_all('/\bmention-field-id\s*=\s*(?:"([^"]*)"|\'([^\']*)\'|([^\s>]+))/i', $value, $matches, PREG_SET_ORDER | PREG_UNMATCHED_AS_NULL)) {
                foreach ($matches as $match) {
                    $id = html_entity_decode($match[1] ?? $match[2] ?? $match[3] ?? '', ENT_QUOTES | ENT_HTML5, 'UTF-8');
                    if ($id !== '') {
                        $ids[] = $id;
                    }
                }
            }
        } elseif ($value instanceof stdClass) {
            foreach ($value as $child) {
                $this->collect($child, $ids, $depth + 1);
            }
        } elseif (is_array($value)) {
            if (is_string($value['property_meta']['id'] ?? null)) {
                $ids[] = $value['property_meta']['id'];
            }
            if (is_string($value['skipTo'] ?? null)) {
                $ids[] = $value['skipTo'];
            }
            if (($value['source'] ?? null) === 'field' && is_string($value['fieldId'] ?? null)) {
                $ids[] = $value['fieldId'];
            }
            foreach ($value as $child) {
                $this->collect($child, $ids, $depth + 1);
            }
        }
    }
}
