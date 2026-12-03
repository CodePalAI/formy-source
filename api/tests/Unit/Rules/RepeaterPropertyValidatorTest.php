<?php

use App\Rules\PropertyValidators\RepeaterPropertyValidator;
use App\Service\Forms\RepeaterSchema;
use Tests\TestCase;

uses(TestCase::class);

function repeaterProperty(array $overrides = []): array
{
    return array_merge([
        'id' => 'group-1',
        'name' => 'סעיפים תקציביים',
        'type' => 'repeater',
        'repeater' => [
            'fields' => [
                ['id' => 'child-cat', 'name' => 'סעיף תקציבי', 'type' => 'text'],
                ['id' => 'child-amount', 'name' => 'סכום', 'type' => 'number'],
            ],
        ],
    ], $overrides);
}

function validateRepeater(array $property, array $properties = []): array
{
    return (new RepeaterPropertyValidator())->validate($property, 0, [
        'properties' => $properties ?: [$property],
    ]);
}

it('accepts a well formed group', function () {
    expect(validateRepeater(repeaterProperty()))->toBe([]);
});

it('accepts incomplete computed drafts but validates their shared display and date configuration', function () {
    $property = repeaterProperty();
    $property['repeater']['fields'][] = ['id' => 'report', 'name' => 'סכום לדוח', 'type' => 'computed', 'formula' => '', 'hidden' => true];
    expect(validateRepeater($property))->toBe([]);
    $property['repeater']['fields'][2]['mode'] = 'date_part';
    $property['repeater']['fields'][2]['date_part'] = 'weekday';
    expect(validateRepeater($property))->toHaveKey('repeater.fields.2.date_part');
});

it('reserves the transient edit identity instead of accepting it as a child field', function () {
    $property = repeaterProperty();
    $property['repeater']['fields'][0]['id'] = RepeaterSchema::ENTRY_INDEX_KEY;
    expect(validateRepeater($property))->toHaveKey('repeater.fields.0.id');
});

it('ignores properties that are not groups', function () {
    expect(validateRepeater(['id' => 'a', 'name' => 'שם', 'type' => 'text']))->toBe([]);
});

it('refuses group settings on a field that is not a group', function () {
    // Otherwise the editor would preserve the stray key forever and anything
    // probing for groups by key rather than by type would see a phantom one.
    $errors = validateRepeater([
        'id' => 'a',
        'name' => 'שם',
        'type' => 'text',
        'repeater' => ['fields' => []],
    ]);

    expect($errors)->toHaveKey('repeater');
});

it('requires at least one field inside the group', function () {
    $errors = validateRepeater(repeaterProperty(['repeater' => ['fields' => []]]));

    expect($errors)->toHaveKey('repeater.fields');
});

it('caps the number of child fields', function () {
    $fields = [];
    for ($i = 0; $i <= RepeaterSchema::MAX_CHILD_FIELDS; $i++) {
        $fields[] = ['id' => "c{$i}", 'name' => "שדה {$i}", 'type' => 'text'];
    }

    $errors = validateRepeater(repeaterProperty(['repeater' => ['fields' => $fields]]));

    expect($errors)->toHaveKey('repeater.fields');
});

it('rejects duplicate child ids because answers would overwrite each other', function () {
    $errors = validateRepeater(repeaterProperty(['repeater' => ['fields' => [
        ['id' => 'same', 'name' => 'א', 'type' => 'text'],
        ['id' => 'same', 'name' => 'ב', 'type' => 'number'],
    ]]]));

    expect($errors)->toHaveKey('repeater.fields.1.id');
});

it('rejects child field types whose semantics are undefined inside a group', function () {
    foreach (['files', 'signature', 'payment', 'matrix', 'repeater'] as $type) {
        $errors = validateRepeater(repeaterProperty(['repeater' => ['fields' => [
            ['id' => 'c1', 'name' => 'שדה', 'type' => $type],
        ]]]));

        expect($errors)->toHaveKey('repeater.fields.0.type');
    }
});

it('accepts every allowed child field type', function () {
    foreach (RepeaterSchema::ALLOWED_CHILD_TYPES as $type) {
        $child = ['id' => 'c1', 'name' => 'שדה', 'type' => $type];
        if ($type === 'select') {
            $child['select'] = ['options' => [['id' => 'o1', 'name' => 'אפשרות']]];
        }

        $errors = validateRepeater(repeaterProperty(['repeater' => ['fields' => [$child]]]));

        expect($errors)->toBe([]);
    }
});

it('rejects child options that would produce colliding or undefined data', function () {
    foreach (RepeaterSchema::REJECTED_CHILD_KEYS as $key) {
        if ($key === 'repeater') {
            continue; // covered by the type check above
        }

        $errors = validateRepeater(repeaterProperty(['repeater' => ['fields' => [
            ['id' => 'c1', 'name' => 'שדה', 'type' => 'text', $key => true],
        ]]]));

        expect($errors)->toHaveKey("repeater.fields.0.{$key}");
    }
});

it('requires options on a select child', function () {
    $errors = validateRepeater(repeaterProperty(['repeater' => ['fields' => [
        ['id' => 'c1', 'name' => 'בחירה', 'type' => 'select'],
    ]]]));

    expect($errors)->toHaveKey('repeater.fields.0.select.options');
});

it('holds the platform ceiling on entries per submission', function () {
    $errors = validateRepeater(repeaterProperty([
        'max_entries' => RepeaterSchema::ENTRIES_CEILING + 1,
    ]));

    expect($errors)->toHaveKey('max_entries');

    expect(validateRepeater(repeaterProperty([
        'max_entries' => RepeaterSchema::ENTRIES_CEILING,
    ])))->toBe([]);
});

it('refuses a minimum above the maximum', function () {
    $errors = validateRepeater(repeaterProperty(['min_entries' => 5, 'max_entries' => 3]));

    expect($errors)->toHaveKey('min_entries');
});

it('resolves the summed field against the group and requires it to be numeric', function () {
    expect(validateRepeater(repeaterProperty(['total_field' => 'child-amount'])))->toBe([]);

    // Text child: summing it would be meaningless.
    expect(validateRepeater(repeaterProperty(['total_field' => 'child-cat'])))
        ->toHaveKey('total_field');

    // Stale id left behind after the child was deleted.
    expect(validateRepeater(repeaterProperty(['total_field' => 'deleted-child'])))
        ->toHaveKey('total_field');
});

it('resolves the total comparison target against the rest of the form', function () {
    $invoiceAmount = ['id' => 'invoice-total', 'name' => 'סכום החשבונית', 'type' => 'number'];
    $group = repeaterProperty(['total_field' => 'child-amount', 'total_must_equal' => 'invoice-total']);

    expect(validateRepeater($group, [$invoiceAmount, $group]))->toBe([]);

    // Target removed from the form: the guard the owner cared about would
    // silently stop being enforced.
    expect(validateRepeater($group, [$group]))->toHaveKey('total_must_equal');
});

it('refuses a total comparison with nothing chosen to sum', function () {
    $invoiceAmount = ['id' => 'invoice-total', 'name' => 'סכום', 'type' => 'number'];
    $group = repeaterProperty(['total_must_equal' => 'invoice-total']);

    expect(validateRepeater($group, [$invoiceAmount, $group]))->toHaveKey('total_must_equal');
});

it('normalises configuration to the platform bounds', function () {
    $config = RepeaterSchema::config(repeaterProperty([
        'max_entries' => 5000,
        'min_entries' => -3,
    ]));

    expect($config['max_entries'])->toBe(RepeaterSchema::ENTRIES_CEILING);
    expect($config['min_entries'])->toBe(0);

    $defaults = RepeaterSchema::config(repeaterProperty());
    expect($defaults['max_entries'])->toBe(RepeaterSchema::DEFAULT_MAX_ENTRIES);
    expect($defaults['min_entries'])->toBe(1);
});

it('counts a group as itself plus each configured child for plan limits', function () {
    // Nesting ten questions inside one block must not be a way around a
    // tier's field cap.
    expect(RepeaterSchema::planFieldCount(repeaterProperty()))->toBe(3);
    expect(RepeaterSchema::planFieldCount(['type' => 'text']))->toBe(1);
});
