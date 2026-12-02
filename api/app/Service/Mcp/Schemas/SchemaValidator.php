<?php

namespace App\Service\Mcp\Schemas;

use Illuminate\Translation\ArrayLoader;
use Illuminate\Translation\Translator;
use Illuminate\Validation\Factory;
use stdClass;

final class SchemaValidator
{
    private readonly Factory $factory;

    public function __construct()
    {
        $this->factory = new Factory(new Translator(new ArrayLoader(), 'en'));
    }

    public function validate(ValueSchema $schema, mixed $value, ErrorCode $error = ErrorCode::InvalidInput, ?ContractLimits $limits = null): mixed
    {
        JsonValue::assertBudget($value, $limits ?? new ContractLimits(), $error);

        return $this->node($schema, $value, '$', $error);
    }

    private function node(ValueSchema $schema, mixed $value, string $path, ErrorCode $error): mixed
    {
        if ($value === null && $schema->allowsNull) {
            return null;
        }
        if ($schema->type === 'variant') {
            if (! $value instanceof stdClass) {
                throw ContractViolation::at($error, $path, ViolationCode::Type);
            }
            $tag = $value->{$schema->discriminator} ?? null;
            if (! is_string($tag) || ! isset($schema->cases[$tag])) {
                throw ContractViolation::at($error, $path.'.'.$schema->discriminator, ViolationCode::Constraint);
            }

            return $this->node($schema->cases[$tag], $value, $path, $error);
        }
        $typeMatches = match ($schema->type) {
            'object' => $value instanceof stdClass,
            'array' => is_array($value) && array_is_list($value),
            'string' => is_string($value),
            'integer' => is_int($value),
            'number' => is_int($value) || (is_float($value) && is_finite($value)),
            'boolean' => is_bool($value),
        };
        if (! $typeMatches) {
            throw ContractViolation::at($error, $path, ViolationCode::Type);
        }
        if ($schema->type === 'object') {
            $values = get_object_vars($value);
            if (array_diff(array_keys($values), array_keys($schema->properties)) !== []) {
                throw ContractViolation::at($error, $path, ViolationCode::Unknown);
            }
            if (count($values) < $schema->constraints['minProperties']) {
                throw ContractViolation::at($error, $path, ViolationCode::Missing);
            }
            foreach ($schema->required as $key) {
                if (! array_key_exists($key, $values)) {
                    throw ContractViolation::at($error, $path.'.'.$key, ViolationCode::Missing);
                }
            }
            $copy = new stdClass();
            foreach ($values as $key => $child) {
                $copy->{$key} = $this->node($schema->properties[$key], $child, $path.'.'.$key, $error);
            }

            return $copy;
        }
        if ($schema->type === 'array') {
            if (count($value) < $schema->constraints['minItems'] || count($value) > $schema->constraints['maxItems']) {
                throw ContractViolation::at($error, $path, ViolationCode::Limit);
            }
            $seen = $copy = [];
            foreach ($value as $index => $child) {
                $validated = $this->node($schema->items, $child, $path.'['.$index.']', $error);
                if ($schema->constraints['uniqueItems']) {
                    $key = JsonValue::equivalenceKey($validated);
                    if (isset($seen[$key])) {
                        throw ContractViolation::at($error, $path, ViolationCode::Duplicate);
                    }
                    $seen[$key] = true;
                }
                $copy[] = $validated;
            }

            return $copy;
        }
        // Call Laravel's public primitive rules directly: the ordinary optional-
        // field pipeline skips whitespace/empty strings before applying rules.
        $validator = $this->factory->make(['value' => $value], [
            'value' => [$schema->type === 'number' ? 'numeric' : $schema->type],
        ]);
        $valid = true;
        if ($schema->type === 'string') {
            $valid = $validator->validateMin('value', $value, [$schema->constraints['minLength']])
                && $validator->validateMax('value', $value, [$schema->constraints['maxLength']]);
            if (isset($schema->constraints['pattern'])) {
                $valid = $valid && $validator->validateRegex('value', $value, ['~'.$schema->constraints['pattern'].'~uD']);
            }
            if (isset($schema->constraints['enum']) && ! in_array($value, $schema->constraints['enum'], true)) {
                throw ContractViolation::at($error, $path, ViolationCode::Constraint);
            }
            if (isset($schema->constraints['format'])) {
                $formats = ['Y-m-d'];
                $calendar = $value;
                if ($schema->constraints['format'] === 'date-time') {
                    $formats = ['Y-m-d\TH:i:s\Z', 'Y-m-d\TH:i:sP', 'Y-m-d\TH:i:s.u\Z', 'Y-m-d\TH:i:s.uP'];
                    if (preg_match('/^(.+\.)([0-9]{1,6})(Z|[+-][0-9]{2}:[0-9]{2})$/D', $value, $fraction)) {
                        $calendar = $fraction[1].str_pad($fraction[2], 6, '0').$fraction[3];
                    }
                }
                $valid = $valid && $validator->validateDateFormat('value', $calendar, $formats);
            }
        } elseif (in_array($schema->type, ['integer', 'number'], true)) {
            $valid = $validator->validateMin('value', $value, [$schema->constraints['minimum']])
                && $validator->validateMax('value', $value, [$schema->constraints['maximum']]);
        }
        if (! $valid) {
            throw ContractViolation::at($error, $path, ViolationCode::Constraint);
        }

        return $value;
    }
}
