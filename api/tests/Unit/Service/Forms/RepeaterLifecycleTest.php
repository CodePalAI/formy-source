<?php

use App\Service\Forms\RepeaterArchivist;
use App\Service\Forms\RepeaterSnapshot;

function repeaterGroup(array $fields, array $overrides = [], array $archived = []): array
{
    $repeater = ['fields' => $fields];
    if ($archived !== []) {
        $repeater[RepeaterArchivist::ARCHIVE_KEY] = $archived;
    }

    return array_merge([
        'id' => 'allocations',
        'name' => 'סעיפים תקציביים',
        'type' => 'repeater',
        'repeater' => $repeater,
    ], $overrides);
}

function childField(string $id, string $name, string $type = 'text'): array
{
    return ['id' => $id, 'name' => $name, 'type' => $type, 'required' => true, 'hint' => 'ignored'];
}

it('archives a child field the author removed', function () {
    $previous = [repeaterGroup([
        childField('cat', 'סעיף תקציבי', 'select'),
        childField('amount', 'סכום', 'number'),
        childField('note', 'הערה'),
    ])];
    $next = [repeaterGroup([
        childField('cat', 'סעיף תקציבי', 'select'),
        childField('amount', 'סכום', 'number'),
    ])];

    $result = RepeaterArchivist::retainRemovedFields($previous, $next);

    expect(RepeaterArchivist::archivedIds($result[0]))->toBe(['note']);
    // Every historical entry keyed by `note` can still be labelled.
    expect($result[0]['repeater'][RepeaterArchivist::ARCHIVE_KEY][0]['name'])->toBe('הערה');
});

it('strips authoring-only settings from an archived definition', function () {
    $previous = [repeaterGroup([childField('note', 'הערה')])];
    $next = [repeaterGroup([childField('cat', 'סעיף', 'select')])];

    $archived = RepeaterArchivist::retainRemovedFields($previous, $next)[0]['repeater'][RepeaterArchivist::ARCHIVE_KEY][0];

    // An archived child is never rendered as an input again, so its hints and
    // validation settings are dead weight in a column read on every form load.
    expect($archived)->not->toHaveKey('hint');
    expect($archived)->not->toHaveKey('required');
    expect($archived['archived'])->toBeTrue();
});

it('keeps an option catalog so a stored option id can still be named', function () {
    $select = [
        'id' => 'cat',
        'name' => 'סעיף',
        'type' => 'select',
        'select' => ['options' => [['id' => 'a', 'name' => 'סעיף א']]],
    ];
    $previous = [repeaterGroup([$select])];
    $next = [repeaterGroup([childField('amount', 'סכום', 'number')])];

    $archived = RepeaterArchivist::retainRemovedFields($previous, $next)[0]['repeater'][RepeaterArchivist::ARCHIVE_KEY][0];

    expect($archived['select']['options'][0]['name'])->toBe('סעיף א');
});

it('carries an existing archive forward across further edits', function () {
    $previous = [repeaterGroup(
        [childField('cat', 'סעיף', 'select'), childField('amount', 'סכום', 'number')],
        [],
        [['id' => 'note', 'name' => 'הערה', 'type' => 'text', 'archived' => true]]
    )];
    $next = [repeaterGroup([childField('cat', 'סעיף', 'select')])];

    $result = RepeaterArchivist::retainRemovedFields($previous, $next);

    expect(RepeaterArchivist::archivedIds($result[0]))->toBe(['note', 'amount']);
});

it('un-archives a child the author brought back under the same id', function () {
    $previous = [repeaterGroup(
        [childField('cat', 'סעיף', 'select')],
        [],
        [['id' => 'amount', 'name' => 'סכום ישן', 'type' => 'number', 'archived' => true]]
    )];
    $next = [repeaterGroup([childField('cat', 'סעיף', 'select'), childField('amount', 'סכום', 'number')])];

    $result = RepeaterArchivist::retainRemovedFields($previous, $next);

    expect(RepeaterArchivist::archivedIds($result[0]))->toBe([]);
    // The live definition wins, not the stale archived label.
    expect(collect(RepeaterArchivist::allFields($result[0]))->firstWhere('id', 'amount')['name'])->toBe('סכום');
});

it('refuses an archive the caller supplied for a group with no history', function () {
    // Otherwise an API caller could write arbitrary labels into a field that
    // exists precisely because it is server-computed.
    $next = [repeaterGroup(
        [childField('cat', 'סעיף', 'select')],
        [],
        [['id' => 'injected', 'name' => 'לא אמיתי', 'type' => 'text']]
    )];

    $result = RepeaterArchivist::retainRemovedFields([], $next);

    expect($result[0]['repeater'])->not->toHaveKey(RepeaterArchivist::ARCHIVE_KEY);
});

it('caps how much history one group carries', function () {
    $old = [];
    for ($i = 0; $i < RepeaterArchivist::MAX_ARCHIVED_FIELDS + 5; $i++) {
        $old[] = childField("f{$i}", "שדה {$i}");
    }

    $result = RepeaterArchivist::retainRemovedFields(
        [repeaterGroup($old)],
        [repeaterGroup([childField('cat', 'סעיף', 'select')])]
    );

    expect(RepeaterArchivist::archivedIds($result[0]))->toHaveCount(RepeaterArchivist::MAX_ARCHIVED_FIELDS);
    // The newest survive; the oldest are least likely to still have answers.
    expect(RepeaterArchivist::archivedIds($result[0]))->toContain('f64');
});

it('leaves ordinary fields alone', function () {
    $next = [['id' => 'name', 'type' => 'text', 'name' => 'שם']];

    expect(RepeaterArchivist::retainRemovedFields([], $next))->toBe($next);
});

it('captures nothing for a form without groups', function () {
    expect(RepeaterSnapshot::capture([['id' => 'name', 'type' => 'text', 'name' => 'שם']]))->toBeNull();
});

it('captures the definition a response was collected under', function () {
    $group = repeaterGroup(
        [childField('cat', 'סעיף תקציבי', 'select'), childField('amount', 'סכום', 'number')],
        ['entry_label' => 'סעיף', 'total_field' => 'amount', 'total_label' => 'סה"כ'],
        [['id' => 'note', 'name' => 'הערה', 'type' => 'text', 'archived' => true]]
    );

    $snapshot = RepeaterSnapshot::capture([$group]);

    expect($snapshot['version'])->toBe(RepeaterSnapshot::VERSION);
    expect($snapshot['groups']['allocations']['name'])->toBe('סעיפים תקציביים');
    expect($snapshot['groups']['allocations']['entry_label'])->toBe('סעיף');
    expect($snapshot['groups']['allocations']['total_field'])->toBe('amount');
    // Archived children are included: a stored answer may still reference one.
    expect(collect($snapshot['groups']['allocations']['fields'])->pluck('id')->all())
        ->toBe(['cat', 'amount', 'note']);
});

it('reads a historical answer with the labels the respondent saw', function () {
    $meta = ['repeaters' => RepeaterSnapshot::capture([
        repeaterGroup([childField('cat', 'סעיף א', 'select')]),
    ])];

    // The owner has since renamed the column.
    $live = repeaterGroup([childField('cat', 'שם חדש לגמרי', 'select')]);

    expect(RepeaterSnapshot::fieldsFor($meta, 'allocations', $live)[0]['name'])->toBe('סעיף א');
});

it('falls back to the live definition for a response that predates snapshots', function () {
    $live = repeaterGroup([childField('cat', 'סעיף', 'select')]);

    expect(RepeaterSnapshot::fieldsFor(null, 'allocations', $live)[0]['name'])->toBe('סעיף');
    expect(RepeaterSnapshot::fieldsFor(['repeaters' => ['version' => 1, 'groups' => []]], 'allocations', $live))
        ->toHaveCount(1);
    expect(RepeaterSnapshot::fieldsFor(null, 'allocations', null))->toBe([]);
});

it('prefers the snapshot group name over a later rename', function () {
    $meta = ['repeaters' => RepeaterSnapshot::capture([repeaterGroup([childField('cat', 'סעיף', 'select')])])];
    $live = repeaterGroup([childField('cat', 'סעיף', 'select')], ['name' => 'שם חדש']);

    expect(RepeaterSnapshot::nameFor($meta, 'allocations', $live))->toBe('סעיפים תקציביים');
    expect(RepeaterSnapshot::nameFor(null, 'allocations', $live))->toBe('שם חדש');
});
