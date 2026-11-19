<?php

namespace App\Service\Mcp\Authoring;

use App\Rules\PropertyValidators\LogicPropertyValidator;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use stdClass;

/** An inert, closed description of existing logic, not a condition evaluator. */
final class AuthoringLogic
{
    public static function describe(mixed $logic): stdClass
    {
        if ($logic === null) {
            return (object) ['kind' => 'null'];
        }
        if (! is_array($logic) || array_diff(array_keys($logic), ['conditions', 'actions', 'skipTo', 'value', 'setValue']) !== []) {
            self::unsupported();
        }
        $lines = [];
        if (array_key_exists('conditions', $logic)) {
            self::condition($logic['conditions'], $lines, 0);
        } else {
            $lines[] = 'Conditions: absent';
        }
        if (array_key_exists('actions', $logic)) {
            if (! is_array($logic['actions']) || ! array_is_list($logic['actions'])) {
                self::unsupported();
            }
            foreach ($logic['actions'] as $action) {
                if (! is_string($action) || ! in_array($action, LogicPropertyValidator::ACTIONS_VALUES, true)) {
                    self::unsupported();
                }
                $lines[] = 'Action: '.$action;
            }
            if ($logic['actions'] === []) {
                $lines[] = 'Actions: empty';
            }
        } else {
            $lines[] = 'Actions: absent';
        }
        foreach (['skipTo', 'value'] as $key) {
            if (array_key_exists($key, $logic)) {
                self::literal($key, $logic[$key], $lines);
            }
        }
        if (array_key_exists('setValue', $logic)) {
            $definition = $logic['setValue'];
            if (! is_array($definition) || ! in_array($definition['source'] ?? null, ['literal', 'field'], true)) {
                self::unsupported();
            }
            $key = $definition['source'] === 'field' ? 'fieldId' : 'value';
            if (array_diff(array_keys($definition), ['source', $key]) !== [] || ! array_key_exists($key, $definition)
                || ($key === 'fieldId' && ! is_string($definition[$key]))) {
                self::unsupported();
            }
            $lines[] = 'Set value source: '.$definition['source'];
            self::literal('Set value '.$key, $definition[$key], $lines);
        }
        if (count($lines) > 100) {
            throw new OperationException(OperationFailure::LimitExceeded);
        }
        foreach ($lines as $line) {
            if (mb_strlen($line) > 500) {
                throw new OperationException(OperationFailure::LimitExceeded);
            }
        }

        return (object) ['kind' => 'lines', 'format' => 'logic', 'values' => $lines];
    }

    private static function condition(mixed $condition, array &$lines, int $depth): void
    {
        if ($depth > 10 || count($lines) > 100) {
            throw new OperationException(OperationFailure::LimitExceeded);
        }
        if (! is_array($condition)) {
            self::unsupported();
        }
        $indent = str_repeat('  ', $depth);
        if (array_key_exists('children', $condition)) {
            if (array_diff(array_keys($condition), ['operatorIdentifier', 'children', 'identifier']) !== []
                || ! in_array($condition['operatorIdentifier'] ?? null, ['and', 'or'], true)
                || ! is_array($condition['children']) || ! array_is_list($condition['children'])) {
                self::unsupported();
            }
            $lines[] = $indent.'Group: '.$condition['operatorIdentifier'].'; '.self::optionalLiteral('editor identifier', $condition, 'identifier');
            foreach ($condition['children'] as $child) {
                self::condition($child, $lines, $depth + 1);
            }
            if ($condition['children'] === []) {
                $lines[] = $indent.'Children: empty';
            }

            return;
        }
        $value = $condition['value'] ?? null;
        if (array_diff(array_keys($condition), ['identifier', 'value']) !== [] || ! is_array($value)
            || array_diff(array_keys($value), ['property_meta', 'operator', 'value']) !== []
            || ! is_array($value['property_meta'] ?? null)
            || array_diff(array_keys($value['property_meta']), ['id', 'type', 'name']) !== []
            || ! is_string($value['property_meta']['id'] ?? null)
            || ! is_string($value['property_meta']['type'] ?? null)
            || ! is_string($value['operator'] ?? null)) {
            self::unsupported();
        }
        $type = $value['property_meta']['type'];
        if (! array_key_exists($value['operator'], LogicPropertyValidator::getConditionMapping()[$type]['comparators'] ?? [])) {
            self::unsupported();
        }
        $lines[] = $indent.'Field: '.$value['property_meta']['id'].'; '
            .self::optionalLiteral('editor identifier', $condition, 'identifier').'; '
            .self::optionalLiteral('label', $value['property_meta'], 'name');
        $lines[] = $indent.'Type: '.$type;
        $lines[] = $indent.'Comparator: '.$value['operator'];
        if (array_key_exists('value', $value)) {
            self::literal($indent.'Comparison', $value['value'], $lines);
        } else {
            $lines[] = $indent.'Comparison: absent';
        }
    }

    private static function optionalLiteral(string $label, array $value, string $key): string
    {
        if (! array_key_exists($key, $value)) {
            return $label.': absent';
        }
        $lines = [];
        self::literal($label, $value[$key], $lines);
        if (count($lines) !== 1) {
            self::unsupported();
        }

        return $lines[0];
    }

    private static function literal(string $label, mixed $value, array &$lines): void
    {
        if ($value === null) {
            $lines[] = $label.': null';
        } elseif (is_string($value)) {
            $lines[] = $label.' (text): '.json_encode($value, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        } elseif (is_bool($value)) {
            $lines[] = $label.' (boolean): '.($value ? 'true' : 'false');
        } elseif (is_int($value)) {
            $lines[] = $label.' (integer): '.$value;
        } elseif (is_float($value) && is_finite($value)) {
            $lines[] = $label.' (number): '.json_encode($value, JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION);
        } elseif (is_array($value) && array_is_list($value)) {
            $lines[] = $label.' (list): '.count($value).' items';
            foreach ($value as $index => $item) {
                if (is_array($item) || is_object($item)) {
                    self::unsupported();
                }
                self::literal($label.'['.$index.']', $item, $lines);
            }
        } else {
            self::unsupported();
        }
    }

    private static function unsupported(): never
    {
        throw new OperationException(OperationFailure::NotConfigured);
    }
}
