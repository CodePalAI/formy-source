<?php

namespace App\Service\Mcp\Schemas;

use JsonException;
use SplObjectStorage;
use stdClass;

final class JsonValue
{
    public const FLAGS = JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION;

    public static function assertBudget(mixed $value, ContractLimits $limits, ErrorCode $error): void
    {
        $nodes = $bytes = 0;
        self::walk($value, $limits, $error, 0, $nodes, $bytes, new SplObjectStorage());
        try {
            if (strlen(json_encode($value, self::FLAGS)) > $limits->bytes) {
                throw ContractViolation::at($error, '$', ViolationCode::Limit);
            }
        } catch (JsonException) {
            throw ContractViolation::at($error, '$', ViolationCode::Type);
        }
    }

    /** Preserves scalar types and JSON lists; only object key order is canonicalized. */
    public static function canonical(mixed $value, ?ContractLimits $limits = null): string
    {
        self::assertBudget($value, $limits ?? ContractLimits::output(), ErrorCode::InvalidInput);

        return json_encode(self::sorted($value), self::FLAGS);
    }

    /** JSON Schema uniqueItems treats equal integral floats/integers as equal numbers. */
    public static function equivalenceKey(mixed $value): string
    {
        self::assertBudget($value, ContractLimits::output(), ErrorCode::InvalidInput);

        return json_encode(self::sorted($value, true), self::FLAGS);
    }

    private static function walk(mixed $value, ContractLimits $limits, ErrorCode $error, int $depth, int &$nodes, int &$bytes, SplObjectStorage $ancestors): void
    {
        if (++$nodes > $limits->nodes || $depth > $limits->depth) {
            throw ContractViolation::at($error, '$', ViolationCode::Limit);
        }
        if (is_string($value)) {
            $length = strlen($value);
            if (! mb_check_encoding($value, 'UTF-8')) {
                throw ContractViolation::at($error, '$', ViolationCode::Type);
            }
            $bytes += $length + 2;
            if ($length > $limits->stringBytes) {
                throw ContractViolation::at($error, '$', ViolationCode::Limit);
            }
        } elseif (is_array($value) || (is_object($value) && $value::class === stdClass::class)) {
            $object = is_object($value);
            $children = $object ? get_object_vars($value) : $value;
            if ((! $object && ! array_is_list($children)) || ($object && $ancestors->contains($value))) {
                throw ContractViolation::at($error, '$', ViolationCode::Type);
            }
            if (count($children) > ($object ? $limits->objectProperties : $limits->arrayItems)) {
                throw ContractViolation::at($error, '$', ViolationCode::Limit);
            }
            if ($object) {
                $ancestors->attach($value);
            }
            $bytes += 2 + max(0, count($children) - 1);
            foreach ($children as $key => $child) {
                if ($object) {
                    self::walk((string) $key, $limits, $error, $depth + 1, $nodes, $bytes, $ancestors);
                    $bytes++;
                }
                self::walk($child, $limits, $error, $depth + 1, $nodes, $bytes, $ancestors);
            }
            if ($object) {
                $ancestors->detach($value);
            }
        } elseif ($value === null || is_bool($value) || is_int($value) || (is_float($value) && is_finite($value))) {
            if (is_int($value) && ($value < -9007199254740991 || $value > 9007199254740991)) {
                throw ContractViolation::at($error, '$', ViolationCode::Constraint);
            }
            $bytes += strlen(json_encode($value, self::FLAGS));
        } else {
            throw ContractViolation::at($error, '$', ViolationCode::Type);
        }
        if ($bytes > $limits->bytes) {
            throw ContractViolation::at($error, '$', ViolationCode::Limit);
        }
    }

    private static function sorted(mixed $value, bool $numericEquality = false): mixed
    {
        if ($numericEquality && is_float($value) && floor($value) === $value && abs($value) <= 9007199254740991) {
            return (int) $value;
        }
        if ($value instanceof stdClass) {
            $properties = get_object_vars($value);
            ksort($properties, SORT_STRING);
            $copy = new stdClass();
            foreach ($properties as $key => $child) {
                $copy->{$key} = self::sorted($child, $numericEquality);
            }

            return $copy;
        }

        return is_array($value) ? array_map(fn ($child) => self::sorted($child, $numericEquality), $value) : $value;
    }
}
