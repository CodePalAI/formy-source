<?php

namespace Tests\Helpers;

use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\ValueSchema as V;
use stdClass;

final class McpVariantSchemas
{
    public static function case(string $tag, V $value): V
    {
        return V::object(['kind' => V::enum([$tag]), 'value' => $value]);
    }

    public static function mixed(): V
    {
        return V::variant('kind', [
            'first' => self::case('first', self::payloadSchema()),
            'count' => self::case('count', V::integer(-2, 2)),
            'longer_label' => self::case('longer_label', self::payloadSchema()),
            'toggle' => self::case('toggle', V::boolean()),
            "\u{05d0}" => self::case("\u{05d0}", self::payloadSchema()),
            'amount' => self::case('amount', V::integer(-2, 2)),
            '01' => self::case('01', self::payloadSchema()),
        ]);
    }

    public static function nested(): V
    {
        return V::object(['entries' => V::list(self::mixed(), 3, 1, true), 'optional' => V::text(3)->nullable()], ['entries']);
    }

    public static function payloadSchema(): V
    {
        return V::object([
            'text' => V::text(3), 'reference' => Scalars::reference(), 'date' => Scalars::date(),
            'timestamp' => Scalars::timestamp(), 'decimal' => Scalars::decimal(),
            'integer' => V::integer(-2, 2), 'number' => V::number(-2, 2), 'flag' => V::boolean(),
            'items' => V::list(V::integer(0, 2), 2, 1, true), 'empty_object' => V::object([]),
            'optional' => V::text(3)->nullable(),
        ], ['text', 'reference', 'date', 'timestamp', 'decimal', 'integer', 'number', 'flag', 'items', 'empty_object']);
    }

    public static function payload(): stdClass
    {
        return (object) [
            'text' => '', 'reference' => '0', 'date' => '2024-02-29', 'timestamp' => '2026-04-02T12:00:00Z',
            'decimal' => '0', 'integer' => 0, 'number' => -0.0, 'flag' => false,
            'items' => [0, 2], 'empty_object' => new stdClass(),
        ];
    }

    public static function corpus(): array
    {
        $mixed = [];
        $add = static function (string $name, mixed $value, bool $accepted, ?bool $php = null) use (&$mixed): void {
            $mixed[] = self::vector($name, $value, $accepted, $php);
        };
        foreach (['first', 'longer_label', "\u{05d0}", '01'] as $tag) {
            $add('payload_tag_'.$tag, (object) ['kind' => $tag, 'value' => self::payload()], true);
        }
        foreach (['count', 'amount'] as $tag) {
            foreach ([-2, 0, 2] as $value) {
                $add($tag.'_'.$value, (object) ['kind' => $tag, 'value' => $value], true);
            }
        }
        foreach ([true, false] as $value) {
            $add('toggle_'.(int) $value, (object) ['kind' => 'toggle', 'value' => $value], true);
        }
        foreach ([
            'unicode_exact' => ['text', str_repeat("\u{05d0}", 3)],
            'astral_exact' => ['text', str_repeat("\u{1f642}", 3)],
            'reference_exact' => ['reference', str_repeat('a', 100)],
            'optional_null' => ['optional', null],
            'optional_empty' => ['optional', ''],
            'number_integer' => ['number', 2],
            'number_float' => ['number', 0.125],
            'integer_minimum' => ['integer', -2],
            'list_minimum' => ['items', [0]],
            'decimal_maximum' => ['decimal', '123456789012345678.123456'],
        ] as $name => [$key, $value]) {
            $payload = self::payload();
            $payload->{$key} = $value;
            $add($name, (object) ['kind' => 'first', 'value' => $payload], true);
        }
        foreach ([
            'unicode_over' => ['text', str_repeat("\u{05d0}", 4)],
            'astral_over' => ['text', str_repeat("\u{1f642}", 4)],
            'text_number' => ['text', 0],
            'text_null' => ['text', null],
            'reference_over' => ['reference', str_repeat('a', 101)],
            'reference_newline' => ['reference', "id\n"],
            'reference_crlf' => ['reference', "id\r\n"],
            'date_invalid_calendar' => ['date', '2026-02-29'],
            'date_newline' => ['date', "2024-02-29\n"],
            'timestamp_invalid_calendar' => ['timestamp', '2026-02-30T00:00:00Z'],
            'timestamp_newline' => ['timestamp', "2026-04-02T12:00:00Z\n"],
            'decimal_newline' => ['decimal', "0\n"],
            'decimal_number' => ['decimal', 0],
            'decimal_over' => ['decimal', '0.1234567'],
            'integer_string_zero' => ['integer', '0'],
            'integer_over' => ['integer', 3],
            'number_string' => ['number', '0.125'],
            'number_over' => ['number', 2.01],
            'flag_integer' => ['flag', 0],
            'items_empty' => ['items', []],
            'items_over' => ['items', [0, 1, 2]],
            'items_duplicate' => ['items', [0, 0]],
            'items_object' => ['items', new stdClass()],
            'empty_object_list' => ['empty_object', []],
            'empty_object_unknown' => ['empty_object', (object) ['extra' => false]],
            'optional_over' => ['optional', 'four'],
        ] as $name => [$key, $value]) {
            $payload = self::payload();
            $payload->{$key} = $value;
            $add($name, (object) ['kind' => 'longer_label', 'value' => $payload], false);
        }
        $payload = self::payload();
        unset($payload->date);
        $add('missing_nested_required', (object) ['kind' => 'first', 'value' => $payload], false);
        $payload = self::payload();
        $payload->integer = 0.0;
        $add('integral_float_token', (object) ['kind' => 'first', 'value' => $payload], true, false);
        foreach ([
            'unknown_tag' => (object) ['kind' => 'unknown', 'value' => self::payload()],
            'string_zero_tag' => (object) ['kind' => '0', 'value' => self::payload()],
            'integer_zero_tag' => (object) ['kind' => 0, 'value' => self::payload()],
            'null_tag' => (object) ['kind' => null, 'value' => self::payload()],
            'boolean_tag' => (object) ['kind' => false, 'value' => self::payload()],
            'missing_tag' => (object) ['value' => self::payload()],
            'missing_value' => (object) ['kind' => 'first'],
            'cross_group_type' => (object) ['kind' => 'count', 'value' => self::payload()],
            'extra_key' => (object) ['kind' => 'first', 'value' => self::payload(), 'extra' => true],
            'null_root' => null,
            'list_root' => [],
        ] as $name => $value) {
            $add($name, $value, false);
        }
        $nested = [];
        foreach ($mixed as $vector) {
            $vector['input_json'] = json_encode((object) [
                'entries' => [json_decode($vector['input_json'], false, 32, JSON_THROW_ON_ERROR)],
            ], JsonValue::FLAGS);
            $nested[] = $vector;
        }
        $entry = (object) ['kind' => 'count', 'value' => 0];
        foreach ([
            'empty_entries' => [],
            'over_entries' => [$entry, (object) ['kind' => 'count', 'value' => 1], (object) ['kind' => 'count', 'value' => 2], (object) ['kind' => 'count', 'value' => -1]],
            'duplicate_entries' => [$entry, clone $entry],
        ] as $name => $entries) {
            $nested[] = self::vector($name, (object) ['entries' => $entries], false);
        }
        $simple = [
            'first' => self::case('first', V::text(3)),
            'second' => self::case('second', V::text(3)),
            'number' => self::case('number', V::integer(0, 2)),
        ];
        $nullableCase = $simple;
        $nullableCase['number'] = $nullableCase['number']->nullable();
        $nullableTag = $simple;
        $nullableTag['number'] = V::object(['kind' => V::enum(['number'])->nullable(), 'value' => V::integer(0, 2)]);
        $twoNullableCases = $nullableCase;
        $twoNullableCases['first'] = $twoNullableCases['first']->nullable();
        $cases = [
            'mixed' => ['schema' => self::mixed(), 'vectors' => $mixed],
            'nested' => ['schema' => self::nested(), 'vectors' => $nested],
            'nullable_variant' => ['schema' => self::mixed()->nullable(), 'vectors' => [
                self::vector('null_root', null, true),
                self::vector('nullable_object', (object) ['kind' => 'first', 'value' => self::payload()], true),
            ]],
            'nullable_case' => ['schema' => V::variant('kind', $nullableCase), 'vectors' => [
                self::vector('existing_nullable_case_difference', null, true, false),
                self::vector('ordinary_object', (object) ['kind' => 'first', 'value' => '0'], true),
                self::vector('number_object', (object) ['kind' => 'number', 'value' => 0], true),
            ]],
            'nullable_discriminator' => ['schema' => V::variant('kind', $nullableTag), 'vectors' => [
                self::vector('existing_nullable_tag_difference', (object) ['kind' => null, 'value' => 0], true, false),
                self::vector('ordinary_object', (object) ['kind' => 'first', 'value' => '0'], true),
            ]],
            'two_nullable_cases' => ['schema' => V::variant('kind', $twoNullableCases), 'vectors' => [
                self::vector('overlapping_null_rejected', null, false),
                self::vector('ordinary_object', (object) ['kind' => 'first', 'value' => '0'], true),
            ]],
        ];

        return $cases;
    }

    private static function vector(string $name, mixed $value, bool $schema, ?bool $php = null): array
    {
        return [
            'name' => $name, 'input_json' => json_encode($value, JsonValue::FLAGS),
            'expected_json_schema' => $schema, 'expected_php' => $php ?? $schema,
            'layer' => $php === null || $php === $schema ? 'schema' : 'existing_php_distinction',
        ];
    }
}
