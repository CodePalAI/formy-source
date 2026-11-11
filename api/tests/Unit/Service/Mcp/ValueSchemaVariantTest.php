<?php

use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\DraftSchemas;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Mcp\Schemas\ValueSchema as V;
use Tests\Helpers\McpVariantSchemas;

it('compacts interleaved exact variant subgroups in first-seen group and discriminator order', function () {
    $variant = McpVariantSchemas::mixed();
    $before = array_map(fn ($case) => json_encode($case->jsonSchema(), JsonValue::FLAGS), $variant->cases);
    $json = $variant->jsonSchema();

    expect($json['oneOf'])->toHaveCount(3)
        ->and($json['oneOf'][0]['properties']->kind)->toBe(V::enum(['first', 'longer_label', "\u{05d0}", '01'])->jsonSchema())
        ->and($json['oneOf'][1]['properties']->kind)->toBe(V::enum(['count', 'amount'])->jsonSchema())
        ->and($json['oneOf'][2])->toEqual($variant->cases['toggle']->jsonSchema())
        ->and($json['oneOf'][0]['properties']->value)->toEqual(McpVariantSchemas::payloadSchema()->jsonSchema())
        ->and($json['oneOf'][0]['required'])->toBe(['kind', 'value'])
        ->and($json['oneOf'][0]['additionalProperties'])->toBeFalse()
        ->and(json_encode($variant->jsonSchema(), JsonValue::FLAGS))->toBe(json_encode($json, JsonValue::FLAGS))
        ->and(array_map(fn ($case) => json_encode($case->jsonSchema(), JsonValue::FLAGS), $variant->cases))->toBe($before)
        ->and($variant->nullable()->jsonSchema())->toEqual(['anyOf' => [$json, ['type' => 'null']]]);
});

it('reduces only the seven identical basic authoring field cases and keeps the exact select case', function () {
    $field = DraftSchemas::fieldChanges()->properties['changes']->items->cases['add']->properties['field'];
    $json = $field->jsonSchema();
    $base = $field->cases['text']->jsonSchema();
    $base['properties'] = clone $base['properties'];
    $base['properties']->type = V::enum(array_slice(DraftSchemas::FIELD_TYPES, 0, 7))->jsonSchema();

    expect($json)->toEqual(['oneOf' => [$base, $field->cases['select']->jsonSchema()]])
        ->and($field->cases)->toHaveCount(8)
        ->and($json['oneOf'][1]['properties']->options)->toEqual($field->cases['select']->properties['options']->jsonSchema())
        ->and($json['oneOf'][0]['required'])->toBe(['id', 'type', 'name'])
        ->and($json['oneOf'][1]['required'])->toBe(['id', 'type', 'name', 'options']);
});

it('keeps all-identical all-distinct and singleton variants byte-compatible', function () {
    $first = McpVariantSchemas::case('first', V::text(3));
    $second = McpVariantSchemas::case('second', V::text(3));
    $different = McpVariantSchemas::case('different', V::integer(0, 3));
    $same = $first->jsonSchema();
    $same['properties'] = clone $same['properties'];
    $same['properties']->kind = V::enum(['first', 'second'])->jsonSchema();

    foreach ([
        [V::variant('kind', ['first' => $first, 'second' => $second]), $same],
        [V::variant('kind', ['first' => $first, 'different' => $different]), ['oneOf' => [$first->jsonSchema(), $different->jsonSchema()]]],
        [V::variant('kind', ['first' => $first]), $first->jsonSchema()],
    ] as [$variant, $expected]) {
        expect(json_encode($variant->jsonSchema(), JsonValue::FLAGS))->toBe(json_encode($expected, JsonValue::FLAGS));
    }
});

it('groups by exact normalized bytes without approximating any unequal keyword or ordering', function (V $value, V $other) {
    $first = McpVariantSchemas::case('first', $value);
    $different = McpVariantSchemas::case('different', $other);
    $last = McpVariantSchemas::case('last', $value);
    $same = $first->jsonSchema();
    $same['properties'] = clone $same['properties'];
    $same['properties']->kind = V::enum(['first', 'last'])->jsonSchema();
    $variant = V::variant('kind', ['first' => $first, 'different' => $different, 'last' => $last]);

    expect(json_encode($variant->jsonSchema(), JsonValue::FLAGS))
        ->toBe(json_encode(['oneOf' => [$same, $different->jsonSchema()]], JsonValue::FLAGS));
})->with([
    'scalar type' => [V::integer(0, 3), V::number(0, 3)],
    'minimum' => [V::integer(0, 3), V::integer(1, 3)],
    'maximum' => [V::integer(0, 3), V::integer(0, 4)],
    'signed zero' => [V::number(-0.0, 3), V::number(0.0, 3)],
    'minimum length' => [V::text(3), V::text(3, 1)],
    'maximum length' => [V::text(3), V::text(4)],
    'pattern bytes' => [V::text(3, 1, '^a$'), V::text(3, 1, '^[a]$')],
    'format' => [V::text(10, 1), V::text(10, 1, format: 'date')],
    'enum order' => [V::enum(['one', 'two']), V::enum(['two', 'one'])],
    'nullable value' => [V::text(3), V::text(3)->nullable()],
    'minimum items' => [V::list(V::boolean(), 3), V::list(V::boolean(), 3, 1)],
    'maximum items' => [V::list(V::boolean(), 3), V::list(V::boolean(), 4)],
    'unique items' => [V::list(V::boolean(), 3), V::list(V::boolean(), 3, unique: true)],
    'item schema' => [V::list(V::integer(0, 3), 3), V::list(V::integer(0, 4), 3)],
    'minimum properties' => [V::object(['a' => V::boolean()], []), V::object(['a' => V::boolean()], [], 1)],
    'required key' => [V::object(['a' => V::boolean()]), V::object(['a' => V::boolean()], [])],
    'required order' => [V::object(['a' => V::boolean(), 'b' => V::boolean()]), V::object(['a' => V::boolean(), 'b' => V::boolean()], ['b', 'a'])],
    'property order' => [V::object(['a' => V::boolean(), 'b' => V::boolean()]), V::object(['b' => V::boolean(), 'a' => V::boolean()], ['a', 'b'])],
    'property name' => [V::object(['a' => V::boolean()]), V::object(['b' => V::boolean()])],
]);

it('retains the entire original union when any case or discriminator is nullable', function (string $nullable, int $position) {
    $cases = [
        'first' => McpVariantSchemas::case('first', V::text(3)),
        'second' => McpVariantSchemas::case('second', V::text(3)),
    ];
    $third = $nullable === 'case'
        ? McpVariantSchemas::case('third', V::integer(0, 3))->nullable()
        : V::object(['kind' => V::enum(['third'])->nullable(), 'value' => V::integer(0, 3)]);
    $cases = array_slice($cases, 0, $position, true) + ['third' => $third] + array_slice($cases, $position, null, true);
    $variant = V::variant('kind', $cases);
    $expected = ['oneOf' => array_values(array_map(fn ($case) => $case->jsonSchema(), $cases))];

    expect(json_encode($variant->jsonSchema(), JsonValue::FLAGS))->toBe(json_encode($expected, JsonValue::FLAGS));
})->with(['case', 'discriminator'])->with([0, 1, 2]);

it('compacts nested property and list variants without changing structural error paths', function () {
    $schema = McpVariantSchemas::nested();
    expect($schema->jsonSchema()['properties']->entries['items']['oneOf'])->toHaveCount(3);
    foreach ([
        [(object) ['entries' => [(object) ['kind' => 'count', 'value' => '0']]], '$.entries[0].value'],
        [(object) ['entries' => [(object) ['kind' => null, 'value' => 0]]], '$.entries[0].kind'],
        [(object) ['entries' => [(object) ['kind' => 'count', 'value' => 0, 'extra' => true]]], '$.entries[0]'],
        [(object) ['entries' => [(object) ['kind' => 'first', 'value' => (object) []]]], '$.entries[0].value.text'],
        [(object) ['entries' => []], '$.entries'],
    ] as [$value, $path]) {
        try {
            (new SchemaValidator())->validate($schema, $value);
            $this->fail('A compact descriptor cannot relax native validation.');
        } catch (ContractViolation $exception) {
            expect($exception->issues[0]->path)->toBe($path);
        }
    }
});

it('retains exact discriminator constructor rules instead of inventing coercion or overlapping tags', function () {
    foreach ([
        ['first' => V::object(['kind' => V::enum(['first', 'other'])])],
        ['first' => V::object(['kind' => V::enum(['first'])], [])],
        ['first' => V::object(['kind' => V::text(3)])],
        ['0' => V::object(['kind' => V::enum(['0'])])],
        ['first' => V::object(['kind' => V::enum(['different'])])],
    ] as $cases) {
        expect(fn () => V::variant('kind', $cases))->toThrow(InvalidArgumentException::class);
    }
    $json = McpVariantSchemas::mixed()->jsonSchema();
    $tags = [];
    foreach ($json['oneOf'] as $case) {
        expect(array_intersect($tags, $case['properties']->kind['enum']))->toBe([]);
        $tags = [...$tags, ...$case['properties']->kind['enum']];
    }
    expect($tags)->toEqualCanonicalizing(array_keys(McpVariantSchemas::mixed()->cases))
        ->and(Scalars::reference()->jsonSchema()['pattern'])->toEndWith('(?![\s\S])');
});
