<?php

use App\Service\Forms\SubmissionRowExpander;
use Tests\TestCase;

uses(TestCase::class);

function expanderProperties(): array
{
    return [
        ['id' => 'supplier', 'name' => 'ספק', 'type' => 'text'],
        ['id' => 'invoice-total', 'name' => 'סכום החשבונית', 'type' => 'number'],
        [
            'id' => 'allocations',
            'name' => 'סעיפים תקציביים',
            'type' => 'repeater',
            'repeater' => ['fields' => [
                ['id' => 'cat', 'name' => 'סעיף תקציבי', 'type' => 'select'],
                ['id' => 'amount', 'name' => 'סכום', 'type' => 'number'],
            ]],
        ],
        [
            'id' => 'contacts',
            'name' => 'אנשי קשר',
            'type' => 'repeater',
            'repeater' => ['fields' => [['id' => 'who', 'name' => 'שם', 'type' => 'text']]],
        ],
    ];
}

function allValues(): array
{
    return [
        'supplier' => 'ספק א',
        'invoice-total' => 300,
        'allocations' => [
            ['cat' => 'סעיף א', 'amount' => 100],
            ['cat' => 'סעיף ב', 'amount' => 100],
            ['cat' => 'סעיף ג', 'amount' => 100],
        ],
        'contacts' => [['who' => 'דנה']],
    ];
}

$all = fn () => true;

it('keeps one row per response when no group is selected', function () use ($all) {
    $columns = SubmissionRowExpander::columns(expanderProperties(), null, $all);
    $rows = SubmissionRowExpander::rows(allValues(), $columns, null);

    expect($rows)->toHaveCount(1);
    expect(array_column($columns, 'id'))->toBe(['supplier', 'invoice-total', 'allocations', 'contacts']);
    // The group stays whole so a summary writer can render it.
    expect($rows[0]['allocations'])->toHaveCount(3);
});

it('produces one row per entry of the selected group', function () use ($all) {
    $columns = SubmissionRowExpander::columns(expanderProperties(), 'allocations', $all);
    $rows = SubmissionRowExpander::rows(allValues(), $columns, 'allocations');

    expect($rows)->toHaveCount(3);
    expect(array_column($rows, 'allocations::cat'))->toBe(['סעיף א', 'סעיף ב', 'סעיף ג']);
});

it('repeats the other answers on every row', function () use ($all) {
    $columns = SubmissionRowExpander::columns(expanderProperties(), 'allocations', $all);
    $rows = SubmissionRowExpander::rows(allValues(), $columns, 'allocations');

    // Including the invoice total. Summing that column would triple the
    // invoice; the UI is what explains which column to sum.
    expect(array_column($rows, 'invoice-total'))->toBe([300, 300, 300]);
    expect(array_column($rows, 'supplier'))->toBe(['ספק א', 'ספק א', 'ספק א']);
});

it('leaves every other group as one summary cell', function () use ($all) {
    // Expanding two groups at once would produce their Cartesian product,
    // which is not a report of anything that happened.
    $columns = SubmissionRowExpander::columns(expanderProperties(), 'allocations', $all);
    $rows = SubmissionRowExpander::rows(allValues(), $columns, 'allocations');

    expect(array_column($columns, 'id'))->toContain('contacts');
    expect(array_column($columns, 'id'))->not->toContain('contacts::who');
    expect($rows[0]['contacts'])->toBe([['who' => 'דנה']]);
});

it('numbers items from one', function () use ($all) {
    $columns = SubmissionRowExpander::columns(expanderProperties(), 'allocations', $all);
    $rows = SubmissionRowExpander::rows(allValues(), $columns, 'allocations');

    expect(array_column($rows, SubmissionRowExpander::ITEM_NUMBER_COLUMN))->toBe([1, 2, 3]);
});

it('still emits a row for a response whose optional group is empty', function () use ($all) {
    // The response has a supplier and a total on it. Emitting no rows would
    // delete it from the report.
    $values = ['supplier' => 'ספק ב', 'invoice-total' => 50, 'allocations' => []];
    $columns = SubmissionRowExpander::columns(expanderProperties(), 'allocations', $all);
    $rows = SubmissionRowExpander::rows($values, $columns, 'allocations');

    expect($rows)->toHaveCount(1);
    expect($rows[0]['supplier'])->toBe('ספק ב');
    expect($rows[0]['allocations::cat'])->toBeNull();
    // No item number, so a reader can tell "no allocations" apart from
    // "allocation one of one".
    expect($rows[0])->not->toHaveKey(SubmissionRowExpander::ITEM_NUMBER_COLUMN);
});

it('keeps numbers typed for a destination that has cell types', function () use ($all) {
    $columns = SubmissionRowExpander::columns(expanderProperties(), 'allocations', $all);
    $rows = SubmissionRowExpander::rows(allValues(), $columns, 'allocations');

    expect($rows[0]['allocations::amount'])->toBeInt();
    expect($rows[0]['invoice-total'])->toBeInt();
});

it('prefixes child headers with their group', function () use ($all) {
    $columns = SubmissionRowExpander::columns(expanderProperties(), 'allocations', $all);
    $labels = collect($columns)->keyBy('id');

    // "Amount" alone gives no clue which question it came from, and two
    // groups on one form would collide outright.
    expect($labels['allocations::amount']['label'])->toBe('סעיפים תקציביים - סכום');
    expect($labels['allocations::amount']['type'])->toBe('number');
});

it('carries shared values onto every row', function () use ($all) {
    $columns = SubmissionRowExpander::columns(expanderProperties(), 'allocations', $all);
    $rows = SubmissionRowExpander::rows(allValues(), $columns, 'allocations', [
        SubmissionRowExpander::REFERENCE_COLUMN => 'abc123',
    ]);

    expect(array_column($rows, SubmissionRowExpander::REFERENCE_COLUMN))->toBe(['abc123', 'abc123', 'abc123']);
});

it('honours the caller field selection, but never drops the item group', function () {
    $only = fn (array $property) => $property['id'] === 'supplier';
    $columns = SubmissionRowExpander::columns(expanderProperties(), 'allocations', $only);

    expect(array_column($columns, 'id'))->toBe(['supplier', 'allocations::cat', 'allocations::amount']);
});

it('reports the row count before anything is built', function () {
    expect(SubmissionRowExpander::rowCount(allValues(), 'allocations'))->toBe(3);
    expect(SubmissionRowExpander::rowCount(allValues(), null))->toBe(1);
    expect(SubmissionRowExpander::rowCount(['allocations' => []], 'allocations'))->toBe(1);
    // Blank placeholder entries are not items.
    expect(SubmissionRowExpander::rowCount(['allocations' => [['cat' => null]]], 'allocations'))->toBe(1);
});

it('round-trips a column id', function () {
    $id = SubmissionRowExpander::columnId('allocations', 'amount');

    expect($id)->toBe('allocations::amount');
    expect(SubmissionRowExpander::splitColumnId($id))->toBe(['allocations', 'amount']);
    expect(SubmissionRowExpander::splitColumnId('supplier'))->toBeNull();
});

it('includes archived children so a historical entry still has a column', function () use ($all) {
    $properties = expanderProperties();
    $properties[2]['repeater']['removed_fields'] = [
        ['id' => 'note', 'name' => 'הערה', 'type' => 'text', 'archived' => true],
    ];

    $columns = SubmissionRowExpander::columns($properties, 'allocations', $all);

    expect(array_column($columns, 'id'))->toContain('allocations::note');
});
