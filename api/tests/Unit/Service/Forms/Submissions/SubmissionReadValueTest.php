<?php

use App\Service\Forms\Submissions\SubmissionReadBudget;
use App\Service\Forms\Submissions\SubmissionDefinitionProjection;
use App\Service\Forms\Submissions\SubmissionSqlProjection;
use App\Service\Forms\Submissions\SubmissionStoredValue;
use App\Service\Mcp\Projections\FieldDefinition;
use App\Service\Mcp\Projections\FieldSelection;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\SchemaValidator;
use Tests\Helpers\McpSafeFixtures as F;

it('preserves exact PostgreSQL scalar lexemes without float or truthiness coercion', function (string $fieldType, string $kind, string $text, mixed $expected) {
    $field = FieldDefinition::fromStored(F::field('value', $fieldType));
    $actual = SubmissionStoredValue::atom((object) ['present' => true, 'kind' => $kind, 'text' => $text], $field);
    expect($actual)->toBe($expected);
})->with([
    ['number', 'number', '999999999999999999.999999', '999999999999999999.999999'],
    ['computed', 'string', '123456789012345678.123456', '123456789012345678.123456'],
    ['rating', 'number', '0.000001', '0.000001'],
    ['number', 'string', '-0.000000', '0'],
    ['number', 'string', '12.340000000', '12.34'],
    ['checkbox', 'boolean', 'false', false],
    ['toggle_switch', 'boolean', 'true', true],
    ['text', 'string', '', ''],
    ['text', 'string', '  ', '  '],
    ['text', 'string', 'null', 'null'],
    ['date', 'string', '2024-02-29', '2024-02-29'],
    ['date', 'string', '2026-09-20T04:30:10+03:00', '2026-09-20T01:30:10Z'],
    ['date', 'string', '2026-09-20T04:30:10.000Z', '2026-09-20T04:30:10Z'],
]);

it('refuses unsupported stored values rather than inventing scalar data', function (string $fieldType, string $kind, string $text) {
    $field = FieldDefinition::fromStored(F::field('value', $fieldType));
    expect(fn () => SubmissionStoredValue::atom((object) ['present' => true, 'kind' => $kind, 'text' => $text], $field))
        ->toThrow(ContractViolation::class);
})->with([
    ['number', 'string', ''], ['number', 'string', ' 12'], ['number', 'string', '1e3'],
    ['number', 'string', '01'], ['number', 'number', '0.0000001'],
    ['number', 'number', '1000000000000000000'], ['number', 'boolean', 'true'],
    ['checkbox', 'string', 'false'], ['checkbox', 'number', '0'], ['text', 'number', '0'],
    ['date', 'string', '2026-02-29'], ['date', 'string', '0000-01-01'],
    ['date', 'string', '2026-09-20T24:00:00Z'], ['date', 'string', '2026-09-20T04:30:10.123Z'],
    ['date', 'string', '0001-01-01T00:00:00+14:00'], ['date', 'string', '2026-09-20T04:30:10+15:00'],
    ['date', 'string', '2026-09-20T04:30:10-00:00'],
    ['matrix', 'object', '{}'], ['multi_select', 'array', '[1]'], ['multi_select', 'array', '[[[[[[[[[]]]]]]]]]'],
]);

it('decodes missing null zero and exact repeated decimals without broadening selected children', function () {
    $selection = F::selection(['name', 'amount', 'accepted', 'lines', 'lines::amount']);
    $atoms = (object) [
        'name' => (object) ['present' => false, 'kind' => null, 'text' => null],
        'amount' => (object) ['present' => true, 'kind' => 'null', 'text' => null],
        'accepted' => (object) ['present' => true, 'kind' => 'boolean', 'text' => 'false'],
        'lines' => (object) ['present' => true, 'kind' => 'array', 'entries' => 1, 'rows' => [
            (object) ['kind' => 'object', 'fields' => (object) [
                'amount' => (object) ['present' => true, 'kind' => 'number', 'text' => '999999999999999999.999999'],
            ]],
        ]],
    ];
    $data = SubmissionSqlProjection::decode($atoms, $selection);
    expect(array_key_exists('name', $data))->toBeFalse()
        ->and($data['amount'])->toBeNull()
        ->and($data['accepted'])->toBeFalse()
        ->and($data['lines'][0]['amount'])->toBe('999999999999999999.999999');
    $atoms->lines->rows[0]->fields->ungranted = (object) ['present' => true, 'kind' => 'string', 'text' => 'not allowed'];
    expect(fn () => SubmissionSqlProjection::decode($atoms, $selection))->toThrow(ContractViolation::class);
});

it('builds bounded parameterized projections above PostgreSQL function argument limits', function () {
    $fields = array_map(fn (int $id) => FieldDefinition::fromStored(F::field('field-'.$id)), range(1, 100));
    $selection = new FieldSelection(12, 42, 1, $fields);
    [$sql, $bindings] = SubmissionSqlProjection::select($selection, $selection->ids());
    expect(substr_count($sql, '?'))->toBe(count($bindings))
        ->and($sql)->not->toContain('field-')
        ->and($bindings)->toHaveCount(400)
        ->and($sql)->toContain(' || ');
    [$sql, $bindings] = SubmissionSqlProjection::select(F::selection(['lines', 'lines::amount']), ['lines::amount']);
    expect(substr_count($sql, '?'))->toBe(count($bindings))
        ->and($sql)->not->toContain('lines', 'amount')
        ->and($sql)->toContain('LIMIT 101');
});

it('bounds read budgets and widens only aggregate decimal integer precision', function () {
    foreach ([
        ['candidateRows' => 0], ['candidateRows' => 10001], ['sourceBytes' => 16777217],
        ['statementMilliseconds' => 5001], ['groups' => 1001],
    ] as $arguments) {
        expect(fn () => new SubmissionReadBudget(...$arguments))->toThrow(InvalidArgumentException::class);
    }
    $validator = new SchemaValidator();
    $sum = '9999999999999999999999.99';
    expect($validator->validate(Scalars::decimal(integerDigits: 22), $sum))->toBe($sum);
    expect(fn () => $validator->validate(Scalars::decimal(), $sum))->toThrow(ContractViolation::class);
    expect(fn () => $validator->validate(Scalars::decimal(22), '10000000000000000000000'))->toThrow(ContractViolation::class);
    expect(fn () => Scalars::decimal(23))->toThrow(InvalidArgumentException::class);
});

it('projects only bound definition references and snapshot children without raw configuration or upload URLs', function () {
    foreach (['properties', 'removed_properties'] as $source) {
        [$sql, $bindings] = SubmissionDefinitionProjection::properties($source, ['name', 'lines', 'lines::old']);
        expect(substr_count($sql, '?'))->toBe(count($bindings))
            ->and($bindings)->toBe(['lines::old', 'lines::old', 'name', 'lines'])
            ->and($sql)->not->toContain("'lines'", "'old'", 'prefill', 'display_template', 'custom_code');
    }
    expect(fn () => SubmissionDefinitionProjection::properties('arbitrary_column', ['name']))->toThrow(InvalidArgumentException::class);
    [$sql, $bindings] = SubmissionDefinitionProjection::snapshot(F::selection(['lines', 'lines::old']), ['lines::old']);
    expect(substr_count($sql, '?'))->toBe(count($bindings))
        ->and($bindings)->toBe(['lines::old', 'lines'])
        ->and($sql)->not->toContain("'lines'", "'old'", 'select', 'prefill', 'display_template');
    expect(SubmissionDefinitionProjection::snapshot(F::selection(['name']), ['name']))->toBe(["'{}'::jsonb", []]);
    $files = new FieldSelection(12, 42, 1, [FieldDefinition::fromStored(F::field('upload', 'files'))]);
    [$sql, $bindings] = SubmissionSqlProjection::select($files, ['upload']);
    expect(substr_count($sql, '?'))->toBe(count($bindings))
        ->and($sql)->not->toContain('jsonb_extract_path_text')
        ->and($bindings)->toBe(['upload', 'upload', 'upload']);
});

it('accepts empty stored repeater maps but never treats a nonempty list as a field map', function () {
    $selection = F::selection(['lines', 'lines::amount']);
    $entry = (object) ['kind' => 'array', 'empty' => true, 'fields' => (object) [
        'amount' => (object) ['present' => false, 'kind' => null, 'text' => null],
    ]];
    $atoms = (object) ['lines' => (object) ['present' => true, 'kind' => 'array', 'entries' => 1, 'rows' => [$entry]]];
    expect(SubmissionSqlProjection::decode($atoms, $selection))->toBe(['lines' => [[]]]);
    $entry->empty = false;
    expect(fn () => SubmissionSqlProjection::decode($atoms, $selection))->toThrow(ContractViolation::class);
});
