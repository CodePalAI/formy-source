<?php

use App\Integrations\Google\Sheets\HeaderReconciler;
use App\Integrations\Google\Sheets\SpreadsheetManager;

/**
 * These are the rules that make two forms sharing one tab safe. Every case here
 * is a way the old "rewrite row 1 from my fields" behaviour destroyed data.
 */

function reconcilerField(string $id, string $name): array
{
    return ['id' => $id, 'name' => $name];
}

test('an empty tab gets the form fields in order', function () {
    $columns = HeaderReconciler::reconcile(
        [],
        [],
        [reconcilerField('a', 'Name'), reconcilerField('b', 'Email')]
    );

    expect($columns)->toBe([
        ['id' => 'a', 'name' => 'Name'],
        ['id' => 'b', 'name' => 'Email'],
    ]);
});

test('columns Formy does not own are preserved in place', function () {
    $columns = HeaderReconciler::reconcile(
        ['Notes', 'Owner'],
        [],
        [reconcilerField('a', 'Name')]
    );

    expect($columns)->toBe([
        ['id' => null, 'name' => 'Notes'],
        ['id' => null, 'name' => 'Owner'],
        ['id' => 'a', 'name' => 'Name'],
    ]);
});

test('a second form adopts the first form column with the same title', function () {
    // The first form owns both columns; the second form has a field named
    // "Email". It must land on the existing Email column, not add a third one.
    $columns = HeaderReconciler::reconcile(
        ['Name', 'Email'],
        [],
        [reconcilerField('other-email', 'Email')]
    );

    expect($columns)->toBe([
        ['id' => null, 'name' => 'Name'],
        ['id' => 'other-email', 'name' => 'Email'],
    ]);
});

test('adoption ignores case and surrounding whitespace', function () {
    $columns = HeaderReconciler::reconcile(
        ['  email '],
        [],
        [reconcilerField('a', 'Email')]
    );

    expect($columns)->toBe([
        ['id' => 'a', 'name' => 'Email'],
    ]);
});

test('two fields with the same name never collapse into one column', function () {
    $columns = HeaderReconciler::reconcile(
        ['Email'],
        [],
        [reconcilerField('a', 'Email'), reconcilerField('b', 'Email')]
    );

    expect($columns)->toBe([
        ['id' => 'a', 'name' => 'Email'],
        ['id' => 'b', 'name' => 'Email'],
    ]);
});

test('renaming a field renames its column without moving it', function () {
    $columns = HeaderReconciler::reconcile(
        ['First', 'Second'],
        [['id' => 'a', 'name' => 'First'], ['id' => 'b', 'name' => 'Second']],
        [reconcilerField('a', 'First name'), reconcilerField('b', 'Second')]
    );

    expect($columns)->toBe([
        ['id' => 'a', 'name' => 'First name'],
        ['id' => 'b', 'name' => 'Second'],
    ]);
});

test('a removed field keeps its column so earlier rows stay readable', function () {
    $columns = HeaderReconciler::reconcile(
        ['First', 'Second'],
        [['id' => 'a', 'name' => 'First'], ['id' => 'b', 'name' => 'Second']],
        [reconcilerField('a', 'First')]
    );

    expect($columns)->toBe([
        ['id' => 'a', 'name' => 'First'],
        ['id' => null, 'name' => 'Second'],
    ]);
});

test('ownership is released when the sheet no longer shows the expected title', function () {
    // The owner rebuilt the tab: index 0 now holds unrelated data. Writing
    // answers into it would corrupt their spreadsheet, so the claim is dropped
    // and the field appends instead.
    $columns = HeaderReconciler::reconcile(
        ['Budget'],
        [['id' => 'a', 'name' => 'First']],
        [reconcilerField('a', 'First')]
    );

    expect($columns)->toBe([
        ['id' => null, 'name' => 'Budget'],
        ['id' => 'a', 'name' => 'First'],
    ]);
});

test('a column added to the sheet by hand is kept and pushes nothing aside', function () {
    $columns = HeaderReconciler::reconcile(
        ['First', 'Manual note', 'Second'],
        [['id' => 'a', 'name' => 'First'], ['id' => 'b', 'name' => 'Second']],
        [reconcilerField('a', 'First'), reconcilerField('b', 'Second')]
    );

    // 'b' cannot reclaim index 1 — the sheet shows "Manual note" there — so it
    // adopts index 2, which is where its answers already are.
    expect($columns)->toBe([
        ['id' => 'a', 'name' => 'First'],
        ['id' => null, 'name' => 'Manual note'],
        ['id' => 'b', 'name' => 'Second'],
    ]);
});

test('reconciling twice is stable', function () {
    $fields = [reconcilerField('a', 'Name'), reconcilerField('b', 'Email')];

    $first = HeaderReconciler::reconcile(['Notes'], [], $fields);
    $headers = array_map(fn ($column) => $column['name'], $first);
    $second = HeaderReconciler::reconcile($headers, $first, $fields);

    expect($second)->toBe($first);
});

test('two forms sharing a tab share one timestamp column', function () {
    $stamp = SpreadsheetManager::SUBMITTED_AT_COLUMN;

    // The first form lays the tab out.
    $first = HeaderReconciler::reconcile(
        [],
        [],
        [reconcilerField($stamp, 'חותמת זמן'), reconcilerField('a', 'Name')]
    );

    $headers = array_map(fn ($column) => $column['name'], $first);

    // The second form joins with nothing stored yet, so it recognises the
    // timestamp the only way it can: by its title.
    $second = HeaderReconciler::reconcile(
        $headers,
        [],
        [reconcilerField($stamp, 'חותמת זמן'), reconcilerField('b', 'Email')]
    );

    expect($second)->toBe([
        ['id' => $stamp, 'name' => 'חותמת זמן'],
        ['id' => null, 'name' => 'Name'],
        ['id' => 'b', 'name' => 'Email'],
    ]);
});

test('a hand-made timestamp column is adopted rather than duplicated', function () {
    $stamp = SpreadsheetManager::SUBMITTED_AT_COLUMN;

    // Someone added the column themselves before Formy wrote one, which is
    // exactly what people do when they expect a form tool to fill it.
    $columns = HeaderReconciler::reconcile(
        ['Name', 'חותמת זמן'],
        [['id' => 'a', 'name' => 'Name']],
        [reconcilerField($stamp, 'חותמת זמן'), reconcilerField('a', 'Name')]
    );

    expect($columns)->toBe([
        ['id' => 'a', 'name' => 'Name'],
        ['id' => $stamp, 'name' => 'חותמת זמן'],
    ]);
});

test('a sheet that predates the timestamp gets it appended, never inserted', function () {
    $stamp = SpreadsheetManager::SUBMITTED_AT_COLUMN;

    $stored = [
        ['id' => 'a', 'name' => 'Name'],
        ['id' => 'b', 'name' => 'Email'],
    ];

    $columns = HeaderReconciler::reconcile(
        ['Name', 'Email'],
        $stored,
        [reconcilerField($stamp, 'חותמת זמן'), reconcilerField('a', 'Name'), reconcilerField('b', 'Email')]
    );

    // Inserting at the front would slide every row already written one column
    // to the right of its own headers.
    expect($columns)->toBe([
        ['id' => 'a', 'name' => 'Name'],
        ['id' => 'b', 'name' => 'Email'],
        ['id' => $stamp, 'name' => 'חותמת זמן'],
    ]);
});

/**
 * Formy only ever appends, so an author who wants their columns in a different
 * order has to move them in the sheet. Ownership is tracked by index, so the
 * moved headers all stop matching at once — and every field then finds its own
 * header again by name rather than starting a duplicate beside it.
 *
 * Asked because a customer wanted the columns to follow the order of the form.
 */
test('a form follows its columns after the author reorders them', function () {
    $fields = [
        reconcilerField('a', 'Name'),
        reconcilerField('b', 'Email'),
        reconcilerField('c', 'Phone'),
    ];

    $stored = [
        ['id' => 'a', 'name' => 'Name'],
        ['id' => 'b', 'name' => 'Email'],
        ['id' => 'c', 'name' => 'Phone'],
    ];

    // The author dragged Phone to the front in Google Sheets.
    $columns = HeaderReconciler::reconcile(['Phone', 'Name', 'Email'], $stored, $fields);

    expect($columns)->toBe([
        ['id' => 'c', 'name' => 'Phone'],
        ['id' => 'a', 'name' => 'Name'],
        ['id' => 'b', 'name' => 'Email'],
    ]);
});

test('reordering adds no columns, so nothing is written twice', function () {
    $fields = [reconcilerField('a', 'Name'), reconcilerField('b', 'Email')];
    $stored = [['id' => 'a', 'name' => 'Name'], ['id' => 'b', 'name' => 'Email']];

    $columns = HeaderReconciler::reconcile(['Email', 'Name'], $stored, $fields);

    expect($columns)->toHaveCount(2);
});
test('short headers disambiguate child and shared names without merging their field ids', function () {
    $fields = HeaderReconciler::uniqueNames([
        ['id' => 'shared', 'name' => 'Amount'],
        ['id' => 'child-one', 'name' => 'Amount'],
        ['id' => 'child-two', 'name' => ' amount '],
        ['id' => 'child-three', 'name' => 'Amount (2)'],
    ]);

    expect(array_column($fields, 'name'))->toBe(['Amount', 'Amount (3)', 'amount (4)', 'Amount (2)']);
    expect(array_column(HeaderReconciler::reconcile([], [], $fields), 'id'))
        ->toBe(['shared', 'child-one', 'child-two', 'child-three']);
});

test('a moved item column keeps its identity when the list prefix is removed', function () {
    $columns = HeaderReconciler::reconcile(
        ['Review', 'Items: Amount', 'Supplier'],
        [
            ['id' => 'supplier', 'name' => 'Supplier'],
            ['id' => null, 'name' => 'Review'],
            ['id' => 'repeater:items:amount', 'name' => 'Items: Amount'],
        ],
        [
            ['id' => 'supplier', 'name' => 'Supplier'],
            ['id' => 'repeater:items:amount', 'name' => 'Amount'],
        ]
    );

    expect($columns)->toBe([
        ['id' => null, 'name' => 'Review'],
        ['id' => 'repeater:items:amount', 'name' => 'Amount'],
        ['id' => 'supplier', 'name' => 'Supplier'],
    ]);
});

test('an ambiguous remote header is not arbitrarily adopted', function () {
    $columns = HeaderReconciler::reconcile(['Amount', 'Amount'], [], [
        ['id' => 'new-amount', 'name' => 'Amount'],
    ]);

    expect(array_column($columns, 'id'))->toBe([null, null, 'new-amount']);
});

test('an inserted blank column does not steal the ownership of a moved answer', function () {
    $columns = HeaderReconciler::reconcile(
        ['', 'Name', 'Email'],
        [['id' => 'name', 'name' => 'Name'], ['id' => 'email', 'name' => 'Email']],
        [['id' => 'name', 'name' => 'Name'], ['id' => 'email', 'name' => 'Email']]
    );

    expect(array_column($columns, 'id'))->toBe([null, 'name', 'email']);
});

test('a concurrent rename does not claim another moved column with that new name', function () {
    $columns = HeaderReconciler::reconcile(
        ['Amount', 'Items: Amount'],
        [
            ['id' => 'child', 'name' => 'Items: Amount'],
            ['id' => 'shared', 'name' => 'Amount'],
        ],
        [
            ['id' => 'child', 'name' => 'Amount'],
            ['id' => 'shared', 'name' => 'Total'],
        ]
    );

    expect($columns)->toBe([
        ['id' => 'shared', 'name' => 'Total'],
        ['id' => 'child', 'name' => 'Amount'],
    ]);
});
