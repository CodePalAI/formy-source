<?php

namespace App\Service\Mcp\Schemas;

use InvalidArgumentException;
use stdClass;

/**
 * Closed, code-authored contract types, not a parser for arbitrary JSON Schema.
 */
final readonly class ValueSchema
{
    private function __construct(
        public string $type,
        public array $constraints = [],
        public array $properties = [],
        public array $required = [],
        public ?self $items = null,
        public array $cases = [],
        public ?string $discriminator = null,
        public bool $allowsNull = false,
    ) {
    }

    /** @param array<string, self> $properties @param list<string>|null $required */
    public static function object(array $properties, ?array $required = null, int $minProperties = 0): self
    {
        foreach ($properties as $key => $schema) {
            if (! is_string($key) || ! preg_match('/^[a-z][a-z0-9_]*$/D', $key) || ! $schema instanceof self) {
                throw new InvalidArgumentException('Contract properties must have fixed snake_case names and ValueSchema types.');
            }
        }
        $required ??= array_keys($properties);
        if (! array_is_list($required) || count(array_unique($required)) !== count($required) || array_diff($required, array_keys($properties)) !== []) {
            throw new InvalidArgumentException('Required keys must be a unique subset of declared properties.');
        }

        if ($minProperties < 0 || $minProperties > count($properties)) {
            throw new InvalidArgumentException('Object size must fit declared properties.');
        }

        return new self('object', ['minProperties' => $minProperties], properties: $properties, required: $required);
    }

    public static function list(self $items, int $max, int $min = 0, bool $unique = false): self
    {
        self::bounds($min, $max);

        return new self('array', ['minItems' => $min, 'maxItems' => $max, 'uniqueItems' => $unique], items: $items);
    }

    public static function text(int $max, int $min = 0, ?string $pattern = null, ?string $format = null): self
    {
        self::bounds($min, $max);
        if ($pattern !== null && ($min < 1 || @preg_match('~'.$pattern.'~uD', '') === false)) {
            throw new InvalidArgumentException('Contract patterns require nonempty strings and a valid reviewed Unicode pattern.');
        }
        if ($format !== null && ! in_array($format, ['date', 'date-time'], true)) {
            throw new InvalidArgumentException('Only reviewed date formats are supported.');
        }
        // ECMAScript's $ also matches before a final newline. Keep exported
        // JSON Schema and the strict PHP boundary on the same absolute end.
        if ($pattern !== null && str_ends_with($pattern, '$')) {
            $pattern .= '(?![\s\S])';
        }

        return new self('string', array_filter([
            'minLength' => $min, 'maxLength' => $max, 'pattern' => $pattern, 'format' => $format,
        ], fn ($value) => $value !== null));
    }

    public static function integer(int $min = 0, int $max = 9007199254740991): self
    {
        if ($min > $max || $min < -9007199254740991 || $max > 9007199254740991) {
            throw new InvalidArgumentException('Integer bounds must fit the exact JSON interoperability range.');
        }

        return new self('integer', ['minimum' => $min, 'maximum' => $max]);
    }

    public static function number(float $min = -1.0e15, float $max = 1.0e15): self
    {
        if (! is_finite($min) || ! is_finite($max) || $min > $max) {
            throw new InvalidArgumentException('Number bounds must be finite and ordered.');
        }

        return new self('number', ['minimum' => $min, 'maximum' => $max]);
    }

    public static function boolean(): self
    {
        return new self('boolean');
    }

    /** @param non-empty-list<string> $values */
    public static function enum(array $values): self
    {
        if ($values === [] || ! array_is_list($values) || count(array_unique($values, SORT_REGULAR)) !== count($values)) {
            throw new InvalidArgumentException('Enums must be nonempty unique string lists.');
        }
        foreach ($values as $value) {
            if (! is_string($value) || $value === '' || strlen($value) > 128) {
                throw new InvalidArgumentException('Enum values must be bounded nonempty strings.');
            }
        }

        return new self('string', ['enum' => $values, 'minLength' => 1, 'maxLength' => max(array_map('mb_strlen', $values))]);
    }

    /** @param array<string, self> $cases Object cases must declare their discriminator as a singleton enum. */
    public static function variant(string $discriminator, array $cases): self
    {
        if ($cases === [] || count($cases) > 64) {
            throw new InvalidArgumentException('Variants require a finite reviewed set of cases.');
        }
        foreach ($cases as $tag => $schema) {
            if (! $schema instanceof self || $schema->type !== 'object'
                || ! in_array($discriminator, $schema->required, true)
                || ($schema->properties[$discriminator]->constraints['enum'] ?? null) !== [$tag]) {
                throw new InvalidArgumentException('Each variant must require its exact discriminator.');
            }
        }

        return new self('variant', cases: $cases, discriminator: $discriminator);
    }

    public function nullable(): self
    {
        return new self($this->type, $this->constraints, $this->properties, $this->required, $this->items, $this->cases, $this->discriminator, true);
    }

    /** JSON Schema 2020-12 representation of only this supported contract algebra. */
    public function jsonSchema(): array
    {
        if ($this->type === 'variant') {
            $schema = $this->variantJsonSchema();
        } else {
            $schema = ['type' => $this->type] + $this->constraints;
            if ($this->type === 'object') {
                $properties = new stdClass();
                foreach ($this->properties as $key => $child) {
                    $properties->{$key} = $child->jsonSchema();
                }
                $schema += ['properties' => $properties, 'required' => $this->required, 'additionalProperties' => false];
            } elseif ($this->type === 'array') {
                $schema['items'] = $this->items->jsonSchema();
            }
        }

        return $this->allowsNull ? ['anyOf' => [$schema, ['type' => 'null']]] : $schema;
    }

    private function variantJsonSchema(): array
    {
        $schemas = array_map(fn (self $case) => $case->jsonSchema(), array_values($this->cases));
        $union = ['oneOf' => $schemas];
        foreach ($this->cases as $case) {
            if ($case->allowsNull || $case->properties[$this->discriminator]->allowsNull) {
                return $union;
            }
        }
        $tags = array_keys($this->cases);
        $groups = [];
        foreach ($schemas as $index => $schema) {
            $normalized = $schema;
            $normalized['properties'] = clone $schema['properties'];
            $normalized['properties']->{$this->discriminator} = $schemas[0]['properties']->{$this->discriminator};
            $signature = json_encode($normalized, JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION);
            $groups[$signature] ??= ['schema' => $schema, 'tags' => []];
            $groups[$signature]['tags'][] = $tags[$index];
        }

        $compacted = [];
        foreach ($groups as $group) {
            $common = $group['schema'];
            // Only byte-identical normalized closed cases share a discriminator enum.
            if (count($group['tags']) > 1) {
                $common['properties'] = clone $common['properties'];
                $common['properties']->{$this->discriminator} = self::enum($group['tags'])->jsonSchema();
            }
            $compacted[] = $common;
        }

        return count($compacted) === 1 ? $compacted[0] : ['oneOf' => $compacted];
    }

    private static function bounds(int $min, int $max): void
    {
        if ($min < 0 || $max < $min || $max > 1048576) {
            throw new InvalidArgumentException('Contract collection/string bounds must be finite and ordered.');
        }
    }
}
