<?php

namespace Tests\Helpers;

use App\Service\Mcp\Schemas\JsonValue;
use stdClass;

final class McpDraftOptions
{
    public static function options(int $count = 2): array
    {
        return array_map(
            static fn (int $index): array => ['id' => 'option_'.$index, 'name' => 'Option '.$index],
            range(1, $count),
        );
    }

    public static function field(string $id = 'choice', ?array $options = null): array
    {
        return ['id' => $id, 'type' => 'select', 'name' => 'Choice', 'select' => ['options' => $options ?? self::options()]];
    }

    public static function update(mixed $options, string $fieldId = 'choice'): array
    {
        return ['kind' => 'update', 'field_id' => $fieldId, 'patch' => ['options' => $options]];
    }

    public static function input(array $changes): stdClass
    {
        return json_decode(json_encode(McpSafeFixtures::draft($changes), JsonValue::FLAGS), false, 32, JSON_THROW_ON_ERROR);
    }

    public static function arguments(array $fixture, array $options, string $fieldId = 'choice'): stdClass
    {
        return McpAuthoring::arguments($fixture, ['changes' => [self::update($options, $fieldId)]]);
    }

    public static function vectors(): array
    {
        $cases = [];
        $add = static function (string $name, array $changes, bool $shape, ?bool $binding = null, array $fields = ['choice'], bool $mayAdd = false) use (&$cases): void {
            $cases[$name] = [
                'name' => $name, 'input_json' => JsonValue::canonical(self::input($changes)),
                'expected_json_schema' => $shape, 'expected_php_shape' => $shape,
                'expected_php_binding' => $binding ?? $shape, 'selection_ids' => $fields,
                'may_add_fields' => $mayAdd, 'layer' => $binding === null ? 'schema' : 'field_binding',
            ];
        };
        $add('omitted_options', [['kind' => 'update', 'field_id' => 'choice', 'patch' => ['help' => 'Unchanged options']]], true);
        foreach ([1, 100, 101] as $count) {
            $add('option_count_'.$count, [self::update(self::options($count))], $count <= 100);
        }
        foreach ([
            'zero' => [['id' => '0', 'name' => '0']],
            'unicode_200' => [['id' => 'unicode', 'name' => str_repeat("\u{05d0}", 200)]],
            'astral_200' => [['id' => 'astral', 'name' => str_repeat("\u{1f642}", 200)]],
            'maximum_id' => [['id' => str_repeat('a', 100), 'name' => 'Maximal ID']],
            'ordered' => [['id' => 'two', 'name' => 'Two'], ['id' => 'one', 'name' => 'One']],
            'same_names_distinct_ids' => [['id' => 'one', 'name' => 'Same'], ['id' => 'two', 'name' => 'Same']],
        ] as $name => $options) {
            $add($name, [self::update($options)], true);
        }
        foreach ([
            'null' => null,
            'empty_list' => [],
            'empty_object' => new stdClass(),
            'object_instead_of_list' => (object) ['one' => (object) ['id' => 'one', 'name' => 'One']],
            'text_instead_of_list' => 'one',
            'boolean_instead_of_list' => false,
            'null_item' => [null],
            'list_item' => [['one', 'One']],
            'empty_item' => [new stdClass()],
            'missing_id' => [['name' => 'One']],
            'missing_name' => [['id' => 'one']],
            'null_name' => [['id' => 'one', 'name' => null]],
            'numeric_name' => [['id' => 'one', 'name' => 0]],
            'numeric_id' => [['id' => 0, 'name' => 'Zero']],
            'empty_name' => [['id' => 'one', 'name' => '']],
            'empty_id' => [['id' => '', 'name' => 'One']],
            'invalid_id' => [['id' => 'other::field', 'name' => 'One']],
            'overlong_id' => [['id' => str_repeat('a', 101), 'name' => 'One']],
            'overlong_unicode_name' => [['id' => 'one', 'name' => str_repeat("\u{05d0}", 201)]],
            'image' => [['id' => 'one', 'name' => 'One', 'image' => 'https://example.test/image']],
            'score' => [['id' => 'one', 'name' => 'One', 'score' => 2]],
            'unknown_key' => [['id' => 'one', 'name' => 'One', 'future' => false]],
            'identical_items' => [['id' => 'one', 'name' => 'One'], ['id' => 'one', 'name' => 'One']],
        ] as $name => $options) {
            $add($name, [self::update($options)], false);
        }
        $add('duplicate_id_different_name', [self::update([
            ['id' => 'one', 'name' => 'One'], ['id' => 'one', 'name' => 'Another'],
        ])], true, false);
        foreach (['name', 'amount', 'secret', 'upload', 'tags', 'missing'] as $id) {
            $add('nonselect_or_unavailable_'.$id, [self::update(self::options(), $id)], true, false, [$id]);
        }
        foreach ([
            'native_shape' => ['select' => ['options' => self::options()]],
            'asserted_type' => ['options' => self::options(), 'type' => 'select'],
            'identity_change' => ['options' => self::options(), 'id' => 'other'],
            'empty_patch' => new stdClass(),
        ] as $name => $patch) {
            $add($name, [['kind' => 'update', 'field_id' => 'choice', 'patch' => $patch]], false);
        }
        foreach (['select', 'text'] as $type) {
            $field = ['id' => 'added', 'type' => $type, 'name' => 'Added'];
            if ($type === 'select') {
                $field['options'] = self::options();
            }
            $add('added_'.$type, [
                ['kind' => 'add', 'field' => $field, 'before_field_id' => null],
                self::update([['id' => 'replacement', 'name' => 'Replacement']], 'added'),
            ], true, $type === 'select', [], true);
        }
        $add('forward_added_select', [
            self::update(self::options(), 'added'),
            ['kind' => 'add', 'field' => [
                'id' => 'added', 'type' => 'select', 'name' => 'Added', 'options' => self::options(),
            ], 'before_field_id' => null],
        ], true, false, [], true);

        return $cases;
    }
}
