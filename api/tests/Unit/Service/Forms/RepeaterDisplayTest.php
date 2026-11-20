<?php

use App\Service\Forms\RepeaterDisplay;
use Tests\TestCase;

uses(TestCase::class);

function displayFields(): array
{
    return [
        ['id' => 'cat', 'name' => 'סעיף תקציבי', 'type' => 'select'],
        ['id' => 'amount', 'name' => 'סכום', 'type' => 'number'],
    ];
}

it('summarises entries with their labels', function () {
    $line = RepeaterDisplay::line([
        ['cat' => 'סעיף א', 'amount' => 100],
        ['cat' => 'סעיף ב', 'amount' => 200],
    ], displayFields());

    expect($line)->toBe('סעיף תקציבי: סעיף א, סכום: 100 | סעיף תקציבי: סעיף ב, סכום: 200');
});

it('reads cells in the group order, not the order the keys arrived in', function () {
    // Two responses to the same group must read the same way even if one
    // client serialised its keys differently.
    $line = RepeaterDisplay::line([['amount' => 100, 'cat' => 'סעיף א']], displayFields());

    expect($line)->toBe('סעיף תקציבי: סעיף א, סכום: 100');
});

it('drops wholly blank entries from a summary', function () {
    $line = RepeaterDisplay::line([
        ['cat' => 'סעיף א', 'amount' => 100],
        ['cat' => null, 'amount' => ''],
    ], displayFields());

    expect($line)->toBe('סעיף תקציבי: סעיף א, סכום: 100');
});

it('keeps zero and false, which are answers rather than blanks', function () {
    $fields = [
        ['id' => 'amount', 'name' => 'סכום', 'type' => 'number'],
        ['id' => 'paid', 'name' => 'שולם', 'type' => 'checkbox'],
    ];

    $line = RepeaterDisplay::line([['amount' => 0, 'paid' => false]], $fields);

    expect($line)->toContain('סכום: 0');
    expect($line)->toContain('שולם: ');
    expect(RepeaterDisplay::count([['amount' => 0, 'paid' => false]]))->toBe(1);
});

it('still shows a cell whose child definition is gone entirely', function () {
    // Dropping it would quietly remove an answer the respondent gave.
    $line = RepeaterDisplay::line([['cat' => 'סעיף א', 'ghost' => 'ערך יתום']], displayFields());

    expect($line)->toContain('ערך יתום');
});

it('renders one entry per line for surfaces with room', function () {
    $block = RepeaterDisplay::block([
        ['cat' => 'סעיף א', 'amount' => 100],
        ['cat' => 'סעיף ב', 'amount' => 200],
    ], displayFields());

    expect(explode("\n", $block))->toHaveCount(2);
});

it('counts only entries the respondent filled in', function () {
    expect(RepeaterDisplay::count([
        ['cat' => 'סעיף א', 'amount' => 100],
        ['cat' => null, 'amount' => null],
        'not an entry',
    ]))->toBe(1);

    expect(RepeaterDisplay::count(null))->toBe(0);
    expect(RepeaterDisplay::count('x'))->toBe(0);
});

it('describes child fields for a machine-readable payload', function () {
    // A webhook receiving `[{"cat":"a"}]` cannot tell what `cat` is.
    expect(RepeaterDisplay::schema(displayFields()))->toBe([
        ['id' => 'cat', 'name' => 'סעיף תקציבי', 'type' => 'select'],
        ['id' => 'amount', 'name' => 'סכום', 'type' => 'number'],
    ]);
});

it('flattens a multi-value cell without losing values', function () {
    $fields = [['id' => 'tags', 'name' => 'תגיות', 'type' => 'multi_select']];

    expect(RepeaterDisplay::line([['tags' => ['א', 'ב']]], $fields))->toBe('תגיות: א, ב');
});
