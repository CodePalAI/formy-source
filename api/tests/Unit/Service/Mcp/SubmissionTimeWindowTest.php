<?php

use App\Service\Mcp\Projections\SubmissionProjector;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\CreatedAtWindow;
use App\Service\Mcp\Schemas\CursorBinding;
use App\Service\Mcp\Schemas\ResultEnvelope;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\SchemaValidator;
use Tests\Helpers\McpSafeFixtures as F;

it('normalizes explicit offset timestamps without changing original arguments or inventing a date window', function () {
    $contracts = new SafeContractValidator(F::registry());
    $input = F::query(['created_at' => (object) [
        'from' => '2024-02-29T23:59:59.500000+02:00', 'before' => '2024-03-01T00:00:00+02:00',
    ]]);
    $canonical = $contracts->input('submissions.query', $input, F::selection());
    expect($canonical->created_at)->toEqual((object) [
        'from' => '2024-02-29T21:59:59.5Z', 'before' => '2024-02-29T22:00:00Z',
    ])->and($input->created_at->from)->toBe('2024-02-29T23:59:59.500000+02:00')
        ->and(CreatedAtWindow::normalize($canonical->created_at))->toEqual($canonical->created_at)
        ->and(property_exists($contracts->inputShape('submissions.query', F::query()), 'created_at'))->toBeFalse()
        ->and(CreatedAtWindow::normalize((object) ['before' => '2026-01-01T00:00:00Z']))
        ->toEqual((object) ['before' => '2026-01-01T00:00:00Z'])
        ->and(CreatedAtWindow::databaseValue($canonical->created_at->from))->toBe('2024-02-29 21:59:59.500000')
        ->and(Scalars::offsetTimestamp()->jsonSchema()['format'])->toBe('date-time');
});

it('rejects invalid or ambiguous system timestamp inputs rather than guessing a timezone or rounding precision', function (string $value) {
    expect(fn () => (new SchemaValidator())->validate(Scalars::offsetTimestamp(), $value))->toThrow(ContractViolation::class);
})->with([
    '2026-02-29T12:00:00Z', '2024-02-30T12:00:00Z', '2026-13-01T12:00:00Z',
    '0000-01-01T00:00:00Z', '2026-01-01T24:00:00Z', '2026-01-01T12:00:60Z',
    '2026-01-01T12:00:00', '2026-01-01 12:00:00Z', '2026-01-01T12:00:00+14:01',
    '2026-01-01T12:00:00-00:00', '2026-01-01T12:00:00.1234567Z',
    "2026-01-01T12:00:00Z\n", '2026-01-01T12:00:00 Europe/London',
]);

it('requires nonempty ordered windows and keeps normalized dates inside the supported calendar', function () {
    foreach ([
        (object) [],
        (object) ['from' => null],
        (object) ['from' => '2026-01-01T00:00:00Z', 'before' => '2026-01-01T00:00:00Z'],
        (object) ['from' => '2026-01-02T00:00:00Z', 'before' => '2026-01-01T00:00:00Z'],
        (object) ['from' => '0001-01-01T00:00:00+14:00'],
        (object) ['before' => '9999-12-31T23:59:59-14:00'],
        (object) ['from' => '2026-01-01T00:00:00Z', 'field_id' => 'secret'],
    ] as $range) {
        expect(fn () => CreatedAtWindow::normalize($range))->toThrow(ContractViolation::class);
    }
    $range = CreatedAtWindow::normalize((object) ['from' => '2026-01-01T00:00:00.1Z', 'before' => '2026-01-01T00:00:00.2Z']);
    expect(CreatedAtWindow::contains($range, '2026-01-01T00:00:00.100000Z'))->toBeTrue()
        ->and(CreatedAtWindow::contains($range, '2026-01-01T00:00:00.199999Z'))->toBeTrue()
        ->and(CreatedAtWindow::contains($range, '2026-01-01T00:00:00.2Z'))->toBeFalse()
        ->and(CreatedAtWindow::contains($range, '2026-01-01T00:00:00Z'))->toBeFalse();
});

it('binds cursors to normalized instants and rejects out-of-window returned submissions', function () {
    $registry = F::registry();
    $contracts = new SafeContractValidator($registry);
    $selection = F::selection(['name']);
    $input = F::query(['fields' => ['name'], 'created_at' => (object) ['from' => '2026-04-02T15:00:00+03:00', 'before' => '2026-04-02T12:00:01Z']]);
    $first = $contracts->input('submissions.query', $input, $selection);
    $same = F::query(['fields' => ['name'], 'created_at' => (object) ['from' => '2026-04-02T12:00:00.000000Z', 'before' => '2026-04-02T12:00:01Z']]);
    $second = $contracts->input('submissions.query', $same, $selection);
    unset($first->cursor, $second->cursor);
    $binding = fn ($query) => new CursorBinding('submissions.query', 1, str_repeat('a', 64), $query, $selection);
    expect($binding($first)->fingerprint)->toBe($binding($second)->fingerprint);
    $second->created_at->before = '2026-04-02T12:00:01.000001Z';
    expect($binding($first)->fingerprint)->not->toBe($binding($second)->fingerprint);
    $projected = (new SubmissionProjector($registry))->submission(F::submission(), F::properties(), [], $selection, ['name']);
    $data = (object) ['items' => [$projected], 'next_cursor' => null];
    $results = new ResultEnvelope($registry, $contracts);
    expect($results->make('submissions.query', 'read', $data, $selection, $input)->data)->toEqual($data);
    $input->created_at = (object) ['before' => F::TIME];
    expect(fn () => $results->make('submissions.query', 'read', $data, $selection, $input))->toThrow(ContractViolation::class);
});

it('keeps content-free record counts exclusive of response fields and validates exact empty-set results', function () {
    $registry = F::registry();
    $contracts = new SafeContractValidator($registry);
    $input = (object) [
        'workspace_id' => 12, 'form_id' => 42, 'status' => 'completed',
        'filters' => [], 'group_by' => [], 'metrics' => [(object) ['kind' => 'records']], 'limit' => 1,
    ];
    $selection = F::selection([]);
    expect($contracts->input('submissions.analytics', $input, $selection))->toEqual($input);
    $data = (object) [
        'workspace_id' => 12, 'form_id' => 42, 'status' => 'completed', 'source' => 'actual_submissions',
        'timezone' => 'UTC', 'groups' => [(object) ['keys' => [], 'metrics' => [
            (object) ['kind' => 'records', 'value' => '0', 'denominator' => 0],
        ]]], 'truncated' => false,
    ];
    $results = new ResultEnvelope($registry, $contracts);
    expect($results->make('submissions.analytics', 'read', $data, $selection, $input)->data)->toEqual($data);
    foreach ([
        ['filters' => [(object) ['field_id' => 'name', 'operator' => 'is_null']]],
        ['group_by' => ['name']],
        ['metrics' => [(object) ['kind' => 'records'], (object) ['kind' => 'count', 'field_id' => 'name']]],
        ['metrics' => [(object) ['kind' => 'records', 'field_id' => 'name']]],
    ] as $change) {
        expect(fn () => $contracts->inputShape('submissions.analytics', (object) ($change + get_object_vars($input))))
            ->toThrow(ContractViolation::class);
    }
    $data->groups[0]->metrics[0]->value = '1';
    expect(fn () => $results->make('submissions.analytics', 'read', $data, $selection, $input))->toThrow(ContractViolation::class);
});
