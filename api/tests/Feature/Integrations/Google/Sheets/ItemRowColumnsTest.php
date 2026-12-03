<?php

use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Data\SpreadsheetTarget;
use App\Integrations\Google\Google;
use App\Integrations\Google\Sheets\HeaderReconciler;
use App\Integrations\Google\Sheets\SpreadsheetManager;
use App\Models\Integration\FormIntegration;
use App\Models\OAuthProvider;

/**
 * The column layout of a sheet that receives one row per line item.
 *
 * The case behind it: one ₪300 invoice split across three budget lines has to
 * arrive as three rows that can each be filtered and summed, while the invoice
 * itself is filled once and filed once. That only works if the group's own
 * fields become real columns, and if every row says which response it came
 * from.
 *
 * The hard constraint running through these tests is that none of it may reach
 * a connection that did not ask for it. A sheet holding one row per response
 * must lay out, and fingerprint, exactly as it did before item rows existed.
 */
function itemRowsForm($test): array
{
    /** @var \App\Models\User $user */
    $user = $test->createUser();
    $workspace = $test->createUserWorkspace($user);
    $form = $test->createForm($user, $workspace);

    $form->update([
        'properties' => [
            ['id' => 'supplier', 'name' => 'ספק', 'type' => 'text'],
            [
                'id' => 'lines',
                'name' => 'סעיפים תקציביים',
                'type' => 'repeater',
                'repeater' => [
                    'fields' => [
                        ['id' => 'budget', 'name' => 'סעיף תקציבי', 'type' => 'text'],
                        ['id' => 'amount', 'name' => 'סכום', 'type' => 'number'],
                    ],
                ],
            ],
            ['id' => 'note', 'name' => 'הערה', 'type' => 'text'],
        ],
    ]);

    $provider = OAuthProvider::factory()->for($user)->create();

    return [$form->fresh(), $provider];
}

function itemRowsManager($form, $provider, SpreadsheetData $data): SpreadsheetManager
{
    /** @var FormIntegration $integration */
    $integration = FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create(['data' => $data]);

    return new SpreadsheetManager(new Google($integration), $integration);
}

test('a connection made before item rows existed writes one row per response', function () {
    [$form, $provider] = itemRowsForm($this);

    /** @var FormIntegration $integration */
    $integration = FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create([
            // Exactly what a row stored before this feature looks like: no
            // row_mode key at all.
            'data' => [
                'url' => 'https://google.com',
                'spreadsheet_id' => 'sp_legacy',
                'columns' => [],
            ],
        ]);

    $manager = new SpreadsheetManager(new Google($integration), $integration);

    expect($manager->writesItemRows())->toBeFalse();
    expect($manager->itemGroup())->toBeNull();

    // The group stays a single column holding its flattened text, which is
    // what that sheet has always received.
    $ids = collect($manager->buildColumns())->pluck('id')->all();

    expect($ids)->toBe([
        SpreadsheetManager::SUBMITTED_AT_COLUMN,
        'supplier',
        'lines',
        'note',
    ]);
});

test('an unreadable row mode falls back to one row per response', function () {
    // A hand-edited or half-migrated row must not be read as "item mode".
    // Guessing wrong here changes what a sheet's rows mean.
    expect(SpreadsheetTarget::readRowMode('items-please'))->toBe(SpreadsheetTarget::ROW_MODE_SUBMISSION);
    expect(SpreadsheetTarget::readRowMode(null))->toBe(SpreadsheetTarget::ROW_MODE_SUBMISSION);
    expect(SpreadsheetTarget::readRowMode(7))->toBe(SpreadsheetTarget::ROW_MODE_SUBMISSION);
    expect(SpreadsheetTarget::readRowMode('items'))->toBe(SpreadsheetTarget::ROW_MODE_ITEMS);
});

test('item mode expands the chosen group into a column per field, where the author put it', function () {
    [$form, $provider] = itemRowsForm($this);

    $manager = itemRowsManager($form, $provider, new SpreadsheetData(
        url: 'https://google.com',
        spreadsheet_id: 'sp_items',
        columns: [],
        row_mode: SpreadsheetTarget::ROW_MODE_ITEMS,
        repeater_field_id: 'lines',
    ));

    $columns = $manager->buildColumns();

    expect(collect($columns)->pluck('id')->all())->toBe([
        SpreadsheetManager::SUBMITTED_AT_COLUMN,
        SpreadsheetManager::RESPONSE_REF_COLUMN,
        SpreadsheetManager::ITEM_NUMBER_COLUMN,
        'supplier',
        // The group's fields land where the group itself sat, so the sheet
        // reads in the order the form was designed in rather than with the
        // amounts pushed past the notes.
        'repeater:lines:budget',
        'repeater:lines:amount',
        'note',
    ]);

    // Titled with the group in front: "סכום" alone tells an owner scanning row
    // 1 nothing about which question produced it.
    expect(collect($columns)->pluck('name')->all())->toBe([
        'חותמת זמן',
        'מזהה תגובה',
        'מספר פריט',
        'ספק',
        'סעיפים תקציביים: סעיף תקציבי',
        'סעיפים תקציביים: סכום',
        'הערה',
    ]);
});

test('a group that is not the chosen one keeps its single column', function () {
    [$form, $provider] = itemRowsForm($this);

    $properties = $form->properties;
    $properties[] = [
        'id' => 'attendees',
        'name' => 'משתתפים',
        'type' => 'repeater',
        'repeater' => ['fields' => [['id' => 'who', 'name' => 'שם', 'type' => 'text']]],
    ];
    $form->update(['properties' => $properties]);

    $manager = itemRowsManager($form->fresh(), $provider, new SpreadsheetData(
        url: 'https://google.com',
        spreadsheet_id: 'sp_two_groups',
        columns: [],
        row_mode: SpreadsheetTarget::ROW_MODE_ITEMS,
        repeater_field_id: 'lines',
    ));

    $ids = collect($manager->buildColumns())->pluck('id')->all();

    // Only the group the rows are split by becomes columns. A second group
    // would multiply the rows again, so it stays a flattened summary.
    expect($ids)->toContain('repeater:lines:budget');
    expect($ids)->toContain('attendees');
    expect($ids)->not->toContain('repeater:attendees:who');
});

test('a chosen group that has been deleted does not quietly re-lay-out the sheet', function () {
    [$form, $provider] = itemRowsForm($this);

    $manager = itemRowsManager($form, $provider, new SpreadsheetData(
        url: 'https://google.com',
        spreadsheet_id: 'sp_missing',
        columns: [],
        row_mode: SpreadsheetTarget::ROW_MODE_ITEMS,
        repeater_field_id: 'deleted-group',
    ));

    // Falling back to one-row-per-response columns would silently start writing
    // rows that mean something different from every row above them. The
    // connection is reported as unable to expand instead.
    expect($manager->writesItemRows())->toBeFalse();
    expect($manager->itemGroup())->toBeNull();
});

test('pointing item mode at a field that is not a group expands nothing', function () {
    [$form, $provider] = itemRowsForm($this);

    $manager = itemRowsManager($form, $provider, new SpreadsheetData(
        url: 'https://google.com',
        spreadsheet_id: 'sp_not_a_group',
        columns: [],
        row_mode: SpreadsheetTarget::ROW_MODE_ITEMS,
        repeater_field_id: 'supplier',
    ));

    expect($manager->writesItemRows())->toBeFalse();
});

test('a removed child field stops being filled but its column is left alone', function () {
    [$form, $provider] = itemRowsForm($this);

    $properties = $form->properties;
    $properties[1]['repeater']['fields'] = [
        ['id' => 'budget', 'name' => 'סעיף תקציבי', 'type' => 'text'],
    ];
    $properties[1]['repeater']['removed_fields'] = [
        ['id' => 'amount', 'name' => 'סכום', 'type' => 'number'],
    ];
    $form->update(['properties' => $properties]);

    $manager = itemRowsManager($form->fresh(), $provider, new SpreadsheetData(
        url: 'https://google.com',
        spreadsheet_id: 'sp_removed_child',
        columns: [],
        row_mode: SpreadsheetTarget::ROW_MODE_ITEMS,
        repeater_field_id: 'lines',
    ));

    $ids = collect($manager->buildColumns())->pluck('id')->all();

    // Same behaviour a deleted top-level field gets: Formy lets go of the
    // claim, and the column plus everything already written under it stays in
    // the owner's spreadsheet.
    expect($ids)->toContain('repeater:lines:budget');
    expect($ids)->not->toContain('repeater:lines:amount');
});

test('the header row keeps foreign columns and owner retitles when item columns arrive', function () {
    // Reconciliation is the part that touches somebody's live spreadsheet, so
    // the new columns have to arrive under the same rules as every other one:
    // append, never reorder, never take over a column that is not ours.
    $columns = HeaderReconciler::reconcile(
        ['הערות שלי', 'ספק', 'חותמת זמן'],
        [
            ['id' => null, 'name' => 'הערות שלי'],
            ['id' => 'supplier', 'name' => 'שם ספק'],
            ['id' => SpreadsheetManager::SUBMITTED_AT_COLUMN, 'name' => 'חותמת זמן'],
        ],
        [
            ['id' => SpreadsheetManager::SUBMITTED_AT_COLUMN, 'name' => 'חותמת זמן'],
            ['id' => SpreadsheetManager::RESPONSE_REF_COLUMN, 'name' => 'מזהה תגובה'],
            ['id' => 'supplier', 'name' => 'ספק'],
            ['id' => 'repeater:lines:amount', 'name' => 'סעיפים תקציביים: סכום'],
        ]
    );

    expect($columns)->toBe([
        // The owner's own column is untouched.
        ['id' => null, 'name' => 'הערות שלי'],
        // Renamed in Google to "ספק"; the field keeps its claim and the
        // owner's title is preserved rather than reset.
        ['id' => 'supplier', 'name' => 'ספק'],
        ['id' => SpreadsheetManager::SUBMITTED_AT_COLUMN, 'name' => 'חותמת זמן'],
        // New columns append at the end. Nothing above them moves, so no
        // existing row is left under the wrong header.
        ['id' => SpreadsheetManager::RESPONSE_REF_COLUMN, 'name' => 'מזהה תגובה'],
        ['id' => 'repeater:lines:amount', 'name' => 'סעיפים תקציביים: סכום'],
    ]);
});

function itemRowsSignature(SpreadsheetManager $manager): string
{
    $method = new ReflectionMethod($manager, 'signature');
    $method->setAccessible(true);

    return $method->invoke($manager);
}

test('a one-row-per-response connection fingerprints exactly as it did before item rows existed', function () {
    [$form, $provider] = itemRowsForm($this);

    $manager = itemRowsManager($form, $provider, new SpreadsheetData(
        url: 'https://google.com',
        spreadsheet_id: 'sp_stable',
        columns: [],
        sheet_id: 4,
    ));

    // The literal pre-feature formula, pinned by hand. The fingerprint decides
    // whether a connection reconciles its header row, and a reconcile
    // re-decides ownership of every column in somebody's live spreadsheet. If
    // the new keys leaked into this hash, deploying would make every existing
    // integration reconcile on its next response - a deploy quietly rewriting
    // sheets nobody touched.
    $legacy = md5(json_encode([
        'spreadsheet' => 'sp_stable',
        'sheet' => 4,
        'fields' => [
            ['id' => 'supplier', 'name' => 'ספק'],
            ['id' => 'lines', 'name' => 'סעיפים תקציביים'],
            ['id' => 'note', 'name' => 'הערה'],
        ],
    ]));

    expect(itemRowsSignature($manager))->toBe($legacy);
});

test('changing a field inside the chosen group moves the fingerprint', function () {
    [$form, $provider] = itemRowsForm($this);

    $data = new SpreadsheetData(
        url: 'https://google.com',
        spreadsheet_id: 'sp_inner',
        columns: [],
        row_mode: SpreadsheetTarget::ROW_MODE_ITEMS,
        repeater_field_id: 'lines',
    );

    $before = itemRowsSignature(itemRowsManager($form, $provider, $data));

    $properties = $form->properties;
    $properties[1]['repeater']['fields'][1]['name'] = 'סכום בשקלים';
    $form->update(['properties' => $properties]);

    $after = itemRowsSignature(itemRowsManager($form->fresh(), $provider, $data));

    // Renaming a field inside the group renames a column heading, so the
    // header row has to be reconciled - otherwise the sheet keeps a title the
    // owner no longer uses and nothing ever corrects it.
    expect($after)->not->toBe($before);
});

test('renaming the group itself moves the fingerprint', function () {
    [$form, $provider] = itemRowsForm($this);

    $data = new SpreadsheetData(
        url: 'https://google.com',
        spreadsheet_id: 'sp_group_name',
        columns: [],
        row_mode: SpreadsheetTarget::ROW_MODE_ITEMS,
        repeater_field_id: 'lines',
    );

    $before = itemRowsSignature(itemRowsManager($form, $provider, $data));

    $properties = $form->properties;
    $properties[1]['name'] = 'סעיפי תקציב';
    $form->update(['properties' => $properties]);

    // The group's name is the first half of every child column heading, so a
    // rename that only shows up there still has to reach the sheet.
    expect(itemRowsSignature(itemRowsManager($form->fresh(), $provider, $data)))->not->toBe($before);
});
