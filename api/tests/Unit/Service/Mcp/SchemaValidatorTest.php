<?php

use App\Service\Mcp\Schemas\ContractLimits;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\ErrorEnvelope;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Mcp\Schemas\ValidationIssue;
use App\Service\Mcp\Schemas\ValueSchema as V;
use App\Service\Mcp\Schemas\ViolationCode;

it('strictly validates the declared primitive contract boundaries', function ($schema, $valid, $invalid) {
    $validator = new SchemaValidator();
    foreach ($valid as $value) {
        expect($validator->validate($schema, $value))->toEqual($value);
    }
    foreach ($invalid as $value) {
        expect(fn () => $validator->validate($schema, $value))->toThrow(ContractViolation::class);
    }
})->with([
    'ID' => [Scalars::id(), [1, 9007199254740991], [0, -1, '1', 1.0, true, null, 9007199254740992]],
    'integer' => [V::integer(-2, 2), [-2, 0, 2], [-3, 3, false, '0', 0.0]],
    'number' => [V::number(-2, 2), [-2, 0.0, 1.5, 2], ['1.5', 2.1, true, INF, NAN]],
    'bool' => [V::boolean(), [true, false], [0, 1, '', 'false', null]],
    'nullable bool' => [V::boolean()->nullable(), [true, false, null], [0, 'null', '']],
    'text' => [V::text(3), ['', ' ', 'abc', "\u{05D0}\u{05D1}\u{05D2}"], ['abcd', "\xFF", 1]],
    'nonempty' => [V::text(3, 1), [' ', 'abc'], ['', 'abcd']],
    'enum' => [V::enum(['draft', 'public']), ['draft', 'public'], ['Draft', 1, 'public ', null]],
    'date' => [Scalars::date(), ['2024-02-29', '2026-12-31'], ['2026-02-29', '2026-04-31', '2026-2-01', '0000-01-01', '2026-01-01 ']],
    'timestamp' => [Scalars::timestamp(), ['2026-04-02T12:00:00Z'], ['2026-04-02T12:00:00+00:00', '2026-04-02T24:00:00Z', '2026-04-02T12:00:60Z', '2026-02-30T00:00:00Z']],
    'decimal' => [Scalars::decimal(), ['0', '-1.25', '123456789012345678.123456'], ['', '.1', '01', '1.', '1e8', 'Infinity', '0.1234567', 1.2]],
    'field ID' => [Scalars::field(), ['abc-1', 'group::child_id'], ['a.b', '*', 'group::child::nested', 'a/b', 'a[0]', '']],
    'UUID' => [Scalars::uuid(), ['01900000-0000-7000-8000-000000000001'], ['not-uuid', '01900000-0000-0000-8000-000000000001', '01900000-0000-7000-0000-000000000001']],
]);

it('distinguishes object/list, missing/null, zero/false and empty/whitespace without mutation', function () {
    $schema = V::object([
        'nullable' => V::text(5)->nullable(), 'optional' => V::text(5), 'list' => V::list(V::boolean(), 2),
        'object' => V::object([]), 'text' => V::text(5),
    ], ['nullable', 'list', 'object', 'text']);
    $input = (object) ['nullable' => null, 'list' => [false], 'object' => (object) [], 'text' => '  '];
    $copy = (new SchemaValidator())->validate($schema, $input);
    expect($copy)->not->toBe($input)
        ->and($copy->object)->not->toBe($input->object)
        ->and(property_exists($copy, 'optional'))->toBeFalse()
        ->and($copy->text)->toBe('  ');
    foreach ([
        [], get_object_vars($input), (object) ['nullable' => null, 'list' => [], 'object' => [], 'text' => ''],
        (object) ['list' => [], 'object' => (object) [], 'text' => ''],
        (object) ['nullable' => null, 'list' => (object) [], 'object' => (object) [], 'text' => ''],
    ] as $invalid) {
        expect(fn () => (new SchemaValidator())->validate($schema, $invalid))->toThrow(ContractViolation::class);
    }
});

it('rejects unknown secret-bearing keys without echoing their names or values', function () {
    try {
        (new SchemaValidator())->validate(V::object([]), (object) ['SECRET_CANARY_KEY' => 'SECRET_CANARY_VALUE']);
        $this->fail('Expected an explicit contract error.');
    } catch (ContractViolation $error) {
        $envelope = ErrorEnvelope::fromViolation($error);
        expect($envelope->kind)->toBe('error')
            ->and($envelope->code)->toBe('invalid_input')
            ->and($envelope->retryable)->toBeFalse()
            ->and($envelope->issues[0]->path)->toBe('$')
            ->and($envelope->issues[0]->code)->toBe('unknown_property')
            ->and(json_encode($envelope))->not->toContain('SECRET_CANARY');
    }
});

it('rejects sparse arrays, arbitrary objects, cycles and non-JSON values', function () {
    $cycle = new stdClass();
    $cycle->self = $cycle;
    $arrayCycle = [];
    $arrayCycle[] = &$arrayCycle;
    foreach ([[1 => 'a'], ['key' => 'value'], new DateTimeImmutable(), $cycle, $arrayCycle, fopen('php://memory', 'r+')] as $value) {
        try {
            expect(fn () => JsonValue::assertBudget($value, new ContractLimits(), ErrorCode::InvalidInput))->toThrow(ContractViolation::class);
        } finally {
            if (is_resource($value)) {
                fclose($value);
            }
        }
    }
});

it('enforces exact serialized byte, UTF-8 byte, depth, node and collection ceilings', function () {
    JsonValue::assertBudget((object) ['a' => 1], new ContractLimits(bytes: 7, stringBytes: 7), ErrorCode::InvalidInput);
    expect(fn () => JsonValue::assertBudget((object) ['a' => 1], new ContractLimits(bytes: 6, stringBytes: 6), ErrorCode::InvalidInput))->toThrow(ContractViolation::class);
    foreach ([
        [str_repeat('"', 10), new ContractLimits(bytes: 15, stringBytes: 15)],
        ["\u{05D0}\u{05D0}", new ContractLimits(stringBytes: 3)],
        [[[[1]]], new ContractLimits(depth: 2)],
        [[1, 2, 3], new ContractLimits(nodes: 3)],
        [[1, 2, 3], new ContractLimits(arrayItems: 2)],
        [(object) ['a' => 1, 'b' => 2], new ContractLimits(objectProperties: 1)],
    ] as [$value, $limits]) {
        expect(fn () => JsonValue::assertBudget($value, $limits, ErrorCode::InvalidInput))->toThrow(ContractViolation::class);
    }
});

it('validates finite tagged variants and rejects unreviewed authoring constructs', function () {
    $variant = V::variant('kind', [
        'first' => V::object(['kind' => V::enum(['first']), 'count' => V::integer(0, 3)]),
        'second' => V::object(['kind' => V::enum(['second']), 'name' => V::text(5)]),
    ]);
    expect((new SchemaValidator())->validate($variant, (object) ['kind' => 'first', 'count' => 0])->count)->toBe(0);
    foreach ([(object) ['kind' => 'unknown'], (object) ['kind' => 'first', 'count' => 4], (object) ['kind' => 'first', 'name' => 'a']] as $value) {
        expect(fn () => (new SchemaValidator())->validate($variant, $value))->toThrow(ContractViolation::class);
    }
    expect(fn () => V::variant('kind', ['x' => V::object(['kind' => V::enum(['y'])])]))->toThrow(InvalidArgumentException::class);
    expect(fn () => V::text(5, pattern: '^x$'))->toThrow(InvalidArgumentException::class);
    expect(fn () => V::text(5, format: 'invented'))->toThrow(InvalidArgumentException::class);
    expect(fn () => V::object(['BAD' => V::boolean()]))->toThrow(InvalidArgumentException::class);
    expect(fn () => V::object(['valid' => V::boolean()], ['missing']))->toThrow(InvalidArgumentException::class);
});

it('keeps uniqueItems semantics independent of object key order and integral float spelling', function () {
    $schema = V::list(V::object(['a' => V::integer(), 'b' => V::boolean()]), 3, unique: true);
    expect(fn () => (new SchemaValidator())->validate($schema, [(object) ['a' => 1, 'b' => true], (object) ['b' => true, 'a' => 1]]))->toThrow(ContractViolation::class);
    expect(fn () => (new SchemaValidator())->validate(V::list(V::number(), 3, unique: true), [1, 1.0]))->toThrow(ContractViolation::class);
    expect(fn () => (new SchemaValidator())->validate(V::object(['a' => V::boolean()], [], 1), (object) []))->toThrow(ContractViolation::class);
});

it('emits accurate closed JSON Schema for every supported constructor', function () {
    $schema = V::object([
        'optional' => Scalars::decimal()->nullable(),
        'ids' => V::list(Scalars::id(), 3, 1, true),
        'number' => V::number(-1, 5),
        'flag' => V::boolean(),
    ], ['ids', 'flag']);
    $json = $schema->jsonSchema();
    expect($json['type'])->toBe('object')
        ->and($json['properties'])->toBeInstanceOf(stdClass::class)
        ->and($json['additionalProperties'])->toBeFalse()
        ->and($json['required'])->toBe(['ids', 'flag'])
        ->and($json['properties']->optional['anyOf'][1])->toBe(['type' => 'null'])
        ->and($json['properties']->ids)->toBe([
            'type' => 'array', 'minItems' => 1, 'maxItems' => 3, 'uniqueItems' => true,
            'items' => ['type' => 'integer', 'minimum' => 1, 'maximum' => 9007199254740991],
        ])
        ->and(Scalars::date()->jsonSchema()['format'])->toBe('date')
        ->and(Scalars::timestamp()->jsonSchema()['format'])->toBe('date-time')
        ->and(json_encode(V::object([])->jsonSchema()))->toContain('"properties":{}');
});

it('bounds errors and permits only structural issue paths', function () {
    expect(fn () => new ValidationIssue('$.SECRET_VALUE', ViolationCode::Type))->toThrow(InvalidArgumentException::class);
    expect(fn () => new ContractViolation(ErrorCode::InvalidInput, array_fill(0, 17, new ValidationIssue('$', ViolationCode::Type))))->toThrow(InvalidArgumentException::class);
    $issue = ContractViolation::at(ErrorCode::InvalidOutput, '$'.str_repeat('.field', 50), ViolationCode::Limit);
    expect($issue->issues[0]->path)->toBe('$')
        ->and(ErrorEnvelope::fromViolation($issue)->code)->toBe('invalid_output');
});

it('factors only discriminator-only variants without weakening their closed object contract', function () {
    $data = V::object(['value' => V::text(20)->nullable(), 'items' => V::list(V::integer(1, 10), 3)]);
    $first = V::object(['state' => V::enum(['saved']), 'data' => $data]);
    $second = V::object(['state' => V::enum(['unchanged']), 'data' => $data]);
    $schema = V::variant('state', ['saved' => $first, 'unchanged' => $second]);
    $original = $first->jsonSchema();
    $json = $schema->jsonSchema();

    expect($json)->not->toHaveKey('oneOf')
        ->and($json['type'])->toBe('object')
        ->and($json['additionalProperties'])->toBeFalse()
        ->and($json['required'])->toBe(['state', 'data'])
        ->and($json['properties']->state)->toBe(V::enum(['saved', 'unchanged'])->jsonSchema())
        ->and($json['properties']->data)->toEqual($data->jsonSchema())
        ->and($schema->jsonSchema())->toEqual($json)
        ->and($first->jsonSchema())->toEqual($original)
        ->and($schema->nullable()->jsonSchema())->toEqual(['anyOf' => [$json, ['type' => 'null']]]);

    foreach (['saved', 'unchanged'] as $state) {
        $value = (object) ['state' => $state, 'data' => (object) ['value' => null, 'items' => [1, 10]]];
        expect((new SchemaValidator())->validate($schema, $value))->toEqual($value);
    }
    foreach ([
        (object) ['state' => 'unknown', 'data' => (object) ['value' => null, 'items' => []]],
        (object) ['state' => null, 'data' => (object) ['value' => null, 'items' => []]],
        (object) ['state' => 'saved', 'data' => (object) ['value' => null, 'items' => [11]]],
        (object) ['state' => 'saved', 'data' => (object) ['value' => null, 'items' => []], 'extra' => true],
        (object) ['state' => 'saved', 'data' => []],
        (object) ['state' => 'saved'],
    ] as $invalid) {
        expect(fn () => (new SchemaValidator())->validate($schema, $invalid))->toThrow(ContractViolation::class);
    }
});

it('preserves heterogeneous and nullable-case unions rather than merging different rules', function (string $difference) {
    $first = V::object(['kind' => V::enum(['first']), 'value' => V::integer(1, 10)]);
    $second = match ($difference) {
        'bounds' => V::object(['kind' => V::enum(['second']), 'value' => V::integer(1, 11)]),
        'type' => V::object(['kind' => V::enum(['second']), 'value' => V::text(10)]),
        'required' => V::object(['kind' => V::enum(['second']), 'value' => V::integer(1, 10)], ['kind']),
        'property' => V::object(['kind' => V::enum(['second']), 'other' => V::integer(1, 10)]),
        'nullable-case' => V::object(['kind' => V::enum(['second']), 'value' => V::integer(1, 10)])->nullable(),
        'nullable-tag' => V::object(['kind' => V::enum(['second'])->nullable(), 'value' => V::integer(1, 10)]),
    };
    expect(V::variant('kind', ['first' => $first, 'second' => $second])->jsonSchema())
        ->toEqual(['oneOf' => [$first->jsonSchema(), $second->jsonSchema()]]);
})->with(['bounds', 'type', 'required', 'property', 'nullable-case', 'nullable-tag']);

it('preserves scalar types and JSON shape in canonical hashing and rejects unbounded trees', function () {
    expect(JsonValue::canonical(1))->toBe('1')
        ->and(JsonValue::canonical(1.0))->toBe('1.0')
        ->and(JsonValue::canonical(-0.0))->toBe('-0.0')
        ->and(JsonValue::canonical((object) []))->toBe('{}')
        ->and(JsonValue::canonical([]))->toBe('[]')
        ->and(JsonValue::canonical((object) ['b' => false, 'a' => null]))->toBe('{"a":null,"b":false}')
        ->and(JsonValue::canonical(['b', 'a']))->toBe('["b","a"]');
    $cycle = new stdClass();
    $cycle->value = $cycle;
    expect(fn () => JsonValue::canonical($cycle))->toThrow(ContractViolation::class);
});

it('exports absolute end patterns and rejects newline suffixes before Laravel can skip a rule', function () {
    foreach ([Scalars::reference(), Scalars::field(), Scalars::decimal(), Scalars::date(), Scalars::timestamp()] as $schema) {
        expect($schema->jsonSchema()['pattern'])->toEndWith('(?![\s\S])');
    }
    foreach ([[Scalars::field(), "name\n"], [Scalars::decimal(), "1\n"], [Scalars::reference(), "id\r\n"]] as [$schema, $value]) {
        expect(fn () => (new SchemaValidator())->validate($schema, $value))->toThrow(ContractViolation::class);
    }
    expect(fn () => (new SchemaValidator())->validate(Scalars::field(), str_repeat('a', 101)))->toThrow(ContractViolation::class);
});
