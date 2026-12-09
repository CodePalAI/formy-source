<?php

use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Data\SpreadsheetTarget;
use App\Integrations\Google\Google;
use App\Integrations\Google\Sheets\SheetValue;
use App\Integrations\Google\Sheets\SpreadsheetManager;
use App\Models\Integration\FormIntegration;
use App\Models\OAuthProvider;
use App\Service\Forms\NumericAnswer;
use Illuminate\Support\Facades\Queue;

/**
 * What actually lands in the spreadsheet when one response becomes several
 * rows.
 *
 * The case behind it: a ₪300 invoice split three ways has to arrive as three
 * rows that can each be filtered and totalled. "Totalled" is the load-bearing
 * word — a column of amounts that Sheets stores as text sums to zero, and an
 * owner discovering that from a report is exactly the outcome this feature
 * exists to prevent.
 *
 * The opposite failure is just as real: a long reference code typed into a
 * number field must not come back in scientific notation, and an answer
 * beginning with `=` must never be evaluated. So the typing rule here is
 * deliberately narrow, and these tests pin both edges of it.
 */
beforeEach(function () {
    // FormIntegration::factory() queues the job that prepares a destination.
    Queue::fake();
});

function itemRowsWriteForm($test): array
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

/**
 * A connection whose destination has already been prepared, which is the only
 * state a delivery is ever written from.
 */
function itemRowsWriteManager($form, $provider, SpreadsheetData $data): SpreadsheetManager
{
    /** @var FormIntegration $integration */
    $integration = FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create(['data' => $data]);

    $manager = new SpreadsheetManager(new Google($integration), $integration);

    $integration->update([
        'data' => SpreadsheetData::from(array_merge(
            $data->toArray(),
            ['columns' => $manager->buildColumns()],
        )),
    ]);

    return new SpreadsheetManager(new Google($integration->fresh()), $integration->fresh());
}

function itemRowsWriteSettings(): SpreadsheetData
{
    return SpreadsheetData::from([
        'url' => 'https://google.com',
        'spreadsheet_id' => 'sp_items',
        'row_mode' => SpreadsheetTarget::ROW_MODE_ITEMS,
        'repeater_field_id' => 'lines',
        'columns' => [],
    ]);
}

/** Read one row back as a column-id => value map. */
function itemRowsWriteMap(SpreadsheetManager $manager, array $row): array
{
    return collect($manager->buildColumns())
        ->pluck('id')
        ->values()
        ->combine(array_slice($row, 0, count($manager->buildColumns())))
        ->all();
}

test('one response with three budget lines becomes three rows', function () {
    [$form, $provider] = itemRowsWriteForm($this);

    $manager = itemRowsWriteManager($form, $provider, itemRowsWriteSettings());

    $rows = $manager->buildRows([
        'supplier' => 'מרכז החינוך',
        'note' => 'חשבונית 4471',
        'lines' => [
            ['budget' => 'א', 'amount' => 100],
            ['budget' => 'ב', 'amount' => 100],
            ['budget' => 'ג', 'amount' => 100],
        ],
    ], 'R-42');

    expect($rows)->toHaveCount(3);

    $first = itemRowsWriteMap($manager, $rows[0]);
    $third = itemRowsWriteMap($manager, $rows[2]);

    // Every row carries the shared answers, because a row that only holds an
    // amount cannot be read on its own — and reading one line at a time is the
    // entire reason for splitting them.
    expect($first['supplier'])->toBe('מרכז החינוך');
    expect($third['supplier'])->toBe('מרכז החינוך');
    expect($third['note'])->toBe('חשבונית 4471');

    // And the group's own answers differ per row.
    expect($first[SpreadsheetManager::childColumnId('lines', 'budget')])->toBe('א');
    expect($third[SpreadsheetManager::childColumnId('lines', 'budget')])->toBe('ג');
});

test('every row says which response it came from and where it sits in it', function () {
    [$form, $provider] = itemRowsWriteForm($this);

    $manager = itemRowsWriteManager($form, $provider, itemRowsWriteSettings());

    $rows = $manager->buildRows([
        'supplier' => 'ספק',
        'lines' => [
            ['budget' => 'א', 'amount' => 100],
            ['budget' => 'ב', 'amount' => 200],
        ],
    ], 'R-77');

    $numbers = [];
    $refs = [];

    foreach ($rows as $row) {
        $map = itemRowsWriteMap($manager, $row);
        $refs[] = $map[SpreadsheetManager::RESPONSE_REF_COLUMN];
        $numbers[] = $map[SpreadsheetManager::ITEM_NUMBER_COLUMN];
    }

    // Same reference on both, so filtering by it collects the whole response —
    // which is also how an interrupted delivery is checked without writing
    // anything.
    expect($refs)->toBe(['R-77', 'R-77']);

    // Numbered from one, and as real numbers so the column sorts.
    expect($numbers)->toBe([1, 2]);
});

test('a response with no line items still becomes a row', function () {
    [$form, $provider] = itemRowsWriteForm($this);

    $manager = itemRowsWriteManager($form, $provider, itemRowsWriteSettings());

    $rows = $manager->buildRows([
        'supplier' => 'ספק בלי סעיפים',
        'lines' => [],
    ], 'R-3');

    expect($rows)->toHaveCount(1);

    $map = itemRowsWriteMap($manager, $rows[0]);

    // Writing nothing would make the response invisible in the one place its
    // owner looks, and they would find out from a total that came up short.
    expect($map['supplier'])->toBe('ספק בלי סעיפים');
    expect($map[SpreadsheetManager::ITEM_NUMBER_COLUMN])->toBe(1);
    expect($map[SpreadsheetManager::childColumnId('lines', 'budget')])->toBe('');
    expect($map[SpreadsheetManager::childColumnId('lines', 'amount')])->toBe('');
});

test('amounts land as numbers so the column can be summed', function () {
    [$form, $provider] = itemRowsWriteForm($this);

    $manager = itemRowsWriteManager($form, $provider, itemRowsWriteSettings());

    $rows = $manager->buildRows([
        'lines' => [
            ['budget' => 'א', 'amount' => '100'],
            ['budget' => 'ב', 'amount' => '99.5'],
        ],
    ], 'R-9');

    $amountColumn = SpreadsheetManager::childColumnId('lines', 'amount');

    expect(itemRowsWriteMap($manager, $rows[0])[$amountColumn])->toBe(100);
    expect(itemRowsWriteMap($manager, $rows[1])[$amountColumn])->toBe(99.5);
});

test('a number that would not survive being stored as one stays text', function () {
    [$form, $provider] = itemRowsWriteForm($this);

    $manager = itemRowsWriteManager($form, $provider, itemRowsWriteSettings());

    $rows = $manager->buildRows([
        'lines' => [
            // A long reference code entered in a number field. Stored as a
            // number it comes back rounded, and it is someone's identifier.
            ['amount' => '12345678901234567890'],
            // Leading zeros are how it was written and how it has to match.
            ['amount' => '0041'],
        ],
    ], 'R-10');

    $amountColumn = SpreadsheetManager::childColumnId('lines', 'amount');

    expect(itemRowsWriteMap($manager, $rows[0])[$amountColumn])->toBe('12345678901234567890');
    expect(itemRowsWriteMap($manager, $rows[1])[$amountColumn])->toBe('0041');
});

test('only fields the author declared as numbers are typed', function () {
    [$form, $provider] = itemRowsWriteForm($this);

    $manager = itemRowsWriteManager($form, $provider, itemRowsWriteSettings());

    // A text field holding digits is still text: a house number, an invoice
    // reference, a phone extension.
    $rows = $manager->buildRows([
        'lines' => [['budget' => '007', 'amount' => 5]],
    ], 'R-11');

    $map = itemRowsWriteMap($manager, $rows[0]);

    expect($map[SpreadsheetManager::childColumnId('lines', 'budget')])->toBe('007');
    expect($map[SpreadsheetManager::childColumnId('lines', 'amount')])->toBe(5);
});

test('an answer beginning with an equals sign is never evaluated', function () {
    expect(NumericAnswer::value('number', '=SUM(A1:A9)'))->toBeNull();
    expect(NumericAnswer::value('number', '=1+1'))->toBeNull();

    // The append path sends this as text under RAW, and the table path as a
    // stringValue. Both mean "store the characters", which is what keeps a
    // respondent from running a formula in someone else's file.
    expect(SheetValue::asText('=1+1'))->toBe('=1+1');
});

test('a connection writing one row per response is untouched', function () {
    [$form, $provider] = itemRowsWriteForm($this);

    $manager = itemRowsWriteManager($form, $provider, SpreadsheetData::from([
        'url' => 'https://google.com',
        'spreadsheet_id' => 'sp_legacy',
        'columns' => [],
    ]));

    $submission = [
        'supplier' => 'ספק',
        'lines' => [
            ['budget' => 'א', 'amount' => 100],
            ['budget' => 'ב', 'amount' => 200],
        ],
    ];

    $rows = $manager->buildRows($submission, 'R-1');

    // Two entries, still one row, and byte-identical to what this sheet has
    // received since before item rows existed.
    expect($rows)->toHaveCount(1);
    expect($rows[0])->toBe($manager->buildRow($submission));

    // Including its types: retyping a column on a live sheet would rewrite the
    // meaning of rows already in it.
    foreach ($rows[0] as $cell) {
        expect($cell)->toBeString();
    }
});

test('the whole batch goes up in one request', function () {
    [$form, $provider] = itemRowsWriteForm($this);

    /** @var FormIntegration $integration */
    $integration = FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create(['data' => itemRowsWriteSettings()]);

    $manager = new class (new Google($integration), $integration) extends SpreadsheetManager {
        public array $appends = [];

        protected function writeIntoTable(string $id, array $rows): bool
        {
            $this->appends[] = $rows;

            return true;
        }
    };

    $manager->addRows('sp_items', [['a', 1], ['b', 2], ['c', 3]]);

    // One call carrying three rows, not three calls carrying one. A batch that
    // fails halfway leaves a response half-written, with no safe way to finish
    // it: appending the remainder means guessing what landed, and re-appending
    // duplicates what did.
    expect($manager->appends)->toHaveCount(1);
    expect($manager->appends[0])->toHaveCount(3);
});

test('an empty batch is not sent at all', function () {
    [$form, $provider] = itemRowsWriteForm($this);

    /** @var FormIntegration $integration */
    $integration = FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create(['data' => itemRowsWriteSettings()]);

    $manager = new class (new Google($integration), $integration) extends SpreadsheetManager {
        public int $calls = 0;

        protected function writeIntoTable(string $id, array $rows): bool
        {
            $this->calls++;

            return true;
        }
    };

    $manager->addRows('sp_items', []);

    expect($manager->calls)->toBe(0);
});

/**
 * A form whose numeric answers sit on both sides of the group: an invoice total
 * outside it, a rating inside it.
 */
function itemRowsTypedForm($test): array
{
    /** @var \App\Models\User $user */
    $user = $test->createUser();
    $workspace = $test->createUserWorkspace($user);
    $form = $test->createForm($user, $workspace);

    $form->update([
        'properties' => [
            ['id' => 'total', 'name' => 'סכום החשבונית', 'type' => 'number'],
            ['id' => 'invoice', 'name' => 'מספר חשבונית', 'type' => 'text'],
            [
                'id' => 'lines',
                'name' => 'סעיפים תקציביים',
                'type' => 'repeater',
                'repeater' => [
                    'fields' => [
                        ['id' => 'budget', 'name' => 'סעיף תקציבי', 'type' => 'text'],
                        ['id' => 'amount', 'name' => 'סכום', 'type' => 'number'],
                        ['id' => 'urgency', 'name' => 'דחיפות', 'type' => 'rating'],
                    ],
                ],
            ],
        ],
    ]);

    return [$form->fresh(), OAuthProvider::factory()->for($user)->create()];
}

test('an amount repeated on every item row is a number on every item row', function () {
    // The regression this pins: cells copied from outside the group used to be
    // passed through as the strings the browser submitted, so an invoice total
    // was a number in a one-row sheet and text in a three-row one. An owner
    // totalling that column would get zero from the rows the new feature
    // created, which is the failure the feature exists to prevent.
    [$form, $provider] = itemRowsTypedForm($this);

    $manager = itemRowsWriteManager($form, $provider, itemRowsWriteSettings());

    $rows = $manager->buildRows([
        'total' => '300',
        'invoice' => '0044718',
        'lines' => [
            ['budget' => 'א', 'amount' => '100.5', 'urgency' => '4'],
            ['budget' => 'ב', 'amount' => '199.5', 'urgency' => '2'],
        ],
    ], 'R-77');

    expect($rows)->toHaveCount(2);

    foreach ($rows as $row) {
        $map = itemRowsWriteMap($manager, $row);

        expect($map['total'])->toBe(300);

        // Not every digit is a quantity. An invoice number keeps its leading
        // zero, because it is an identifier someone has to match by eye.
        expect($map['invoice'])->toBe('0044718');
    }

    $first = itemRowsWriteMap($manager, $rows[0]);
    $second = itemRowsWriteMap($manager, $rows[1]);

    expect($first[SpreadsheetManager::childColumnId('lines', 'amount')])->toBe(100.5);
    expect($second[SpreadsheetManager::childColumnId('lines', 'amount')])->toBe(199.5);
});

test('every field type that collects a quantity is a number inside an item row', function () {
    // Item rows used to type only `number`, while the single-row sheet and the
    // xlsx export typed all four. One answer has to be one kind of cell
    // wherever it lands, or an owner's two reports disagree.
    [$form, $provider] = itemRowsTypedForm($this);

    $manager = itemRowsWriteManager($form, $provider, itemRowsWriteSettings());

    $rows = $manager->buildRows([
        'total' => '300',
        'lines' => [['budget' => 'א', 'amount' => '100', 'urgency' => '4']],
    ], 'R-78');

    $map = itemRowsWriteMap($manager, $rows[0]);

    expect($map[SpreadsheetManager::childColumnId('lines', 'urgency')])->toBe(4);
    expect(NumericAnswer::TYPES)->toContain('rating', 'scale', 'slider', 'number');
});

test('an item row and a single row type the same answer the same way', function () {
    // The two paths build cells in different methods. This is the test that
    // fails if one of them is ever changed without the other.
    [$form, $provider] = itemRowsTypedForm($this);

    $answers = [
        'total' => '300',
        'invoice' => '0044718',
        'lines' => [['budget' => 'א', 'amount' => '100', 'urgency' => '4']],
    ];

    $items = itemRowsWriteManager($form, $provider, itemRowsWriteSettings());

    $single = itemRowsWriteManager($form, $provider, SpreadsheetData::from([
        'url' => 'https://google.com',
        'spreadsheet_id' => 'sp_single',
        'columns' => [],
    ]));

    $itemRow = itemRowsWriteMap($items, $items->buildRows($answers, 'R-79')[0]);
    $singleRow = collect($single->buildColumns())
        ->pluck('id')
        ->values()
        ->combine(array_slice($single->buildRow($answers), 0, count($single->buildColumns())))
        ->all();

    foreach (['total', 'invoice'] as $id) {
        expect($itemRow[$id])->toBe($singleRow[$id]);
    }
});

test('a response whose list is empty still writes exactly one row', function () {
    [$form, $provider] = itemRowsWriteForm($this);

    $manager = itemRowsWriteManager($form, $provider, itemRowsWriteSettings());

    // Guards a PHP footgun rather than a hypothetical. The row loop is driven
    // by `range(1, rowCount(...))`, and `range(1, 0)` counts *down* to `[1, 0]`
    // — so a count of zero would not skip the response, it would write two
    // rows, the second numbered 0. `SubmissionRowExpander::rowCount` floors at
    // 1 to stop that. If the floor is ever taken out as redundant, this fails
    // instead of a customer finding a phantom line against their invoice.
    foreach ([[], null] as $emptyGroup) {
        $rows = $manager->buildRows(['lines' => $emptyGroup], 'R-80');

        expect($rows)->toHaveCount(1);

        $row = itemRowsWriteMap($manager, $rows[0]);

        expect($row[SpreadsheetManager::ITEM_NUMBER_COLUMN])->toBe(1)
            ->and($row[SpreadsheetManager::childColumnId('lines', 'amount')])->toBe('');
    }
});

/**
 * The seam between the two halves of a delivery.
 *
 * The registrar freezes the answers into a versioned envelope so a retry days
 * later replays what was actually submitted. The writer has to open that
 * envelope again before handing the answers to the row builder, which reads
 * them by field id at the top level. Nothing about the wrapper is visible to
 * the builder: hand it the envelope and every lookup misses, the group comes
 * back empty, and a three-line invoice appends one blank row that is then
 * recorded as a success.
 *
 * That failure is invisible from either side on its own, which is why this
 * test drives the real registrar and the real writer against each other
 * instead of unwrapped answers.
 */
test('the answers the registrar froze are the answers that reach the sheet', function () {
    [$form, $provider] = itemRowsWriteForm($this);

    /** @var FormIntegration $integration */
    $integration = FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create([
            'integration_id' => \App\Service\Integrations\Sheets\SheetsDeliveryRegistrar::INTEGRATION_ID,
            'oauth_id' => $provider->id,
            'data' => itemRowsWriteSettings(),
        ]);

    $columns = (new SpreadsheetManager(new Google($integration), $integration))->buildColumns();

    $integration->update([
        'data' => SpreadsheetData::from(array_merge(
            itemRowsWriteSettings()->toArray(),
            ['columns' => $columns],
        )),
    ]);

    $submission = $form->submissions()->create(['data' => []]);

    $answers = [
        'supplier' => 'ספק א',
        'note' => 'חשבונית 300',
        'lines' => [
            ['budget' => 'א', 'amount' => '100'],
            ['budget' => 'ב', 'amount' => '100'],
            ['budget' => 'ג', 'amount' => '100'],
        ],
    ];

    app(\App\Service\Integrations\Sheets\SheetsDeliveryRegistrar::class)
        ->register($form->fresh(), $answers, $submission->id, false, false);

    $delivery = \App\Models\Integration\SheetsSubmissionDelivery::query()
        ->where('form_submission_id', $submission->id)
        ->firstOrFail();

    $written = [];

    $writer = new class ($written) extends \App\Service\Integrations\Sheets\SheetsItemRowWriter {
        public function __construct(private array &$captured)
        {
        }

        protected function manager(FormIntegration $integration): SpreadsheetManager
        {
            return new class (new Google($integration), $integration, $this->captured) extends SpreadsheetManager {
                public function __construct($client, $integration, private array &$captured)
                {
                    parent::__construct($client, $integration);
                }

                // Skips only the header sync and the HTTP append. The row
                // building under test is the real one.
                public function submitFrozenRows(\App\Models\Integration\SheetsSubmissionDelivery $delivery): int
                {
                    $this->captured = $this->frozenRows($delivery)['rows'];

                    return count($this->captured);
                }
            };
        }
    };

    $outcome = $writer->write($delivery);

    expect($outcome->state)->toBe(\App\Models\Integration\SheetsSubmissionDelivery::STATE_SUCCEEDED, (string) $outcome->errorCode);

    // Three lines in, three rows out — and each carrying both its own line and
    // the answers shared by the whole response.
    expect($written)->toHaveCount(3);

    $manager = itemRowsWriteManager($form, $provider, itemRowsWriteSettings());
    $budget = SpreadsheetManager::childColumnId('lines', 'budget');
    $amount = SpreadsheetManager::childColumnId('lines', 'amount');

    foreach ([0 => 'א', 1 => 'ב', 2 => 'ג'] as $index => $expected) {
        $row = itemRowsWriteMap($manager, $written[$index]);

        expect($row[$budget])->toBe($expected)
            ->and($row[$amount])->toBe(100)
            ->and($row['supplier'])->toBe('ספק א')
            ->and($row[SpreadsheetManager::ITEM_NUMBER_COLUMN])->toBe($index + 1);
    }
});

test('a rich text answer repeated on every item row is plain text', function () {
    [$form, $provider] = itemRowsWriteForm($this);

    $form->update([
        'properties' => array_merge($form->properties, [
            ['id' => 'about', 'name' => 'נגנים/משתתפים נוספים', 'type' => 'rich_text'],
        ]),
    ]);

    $manager = itemRowsWriteManager($form->fresh(), $provider, itemRowsWriteSettings());

    $rows = $manager->buildRows([
        'supplier' => 'מרכז החינוך',
        'about' => '<p><strong>נגנים</strong> &quot;אורחים&quot;</p><ul><li>כינור</li><li>צ׳לו</li></ul>',
        'lines' => [
            ['budget' => 'א', 'amount' => 100],
            ['budget' => 'ב', 'amount' => 200],
        ],
    ], 'R-7');

    expect($rows)->toHaveCount(2);

    foreach ($rows as $row) {
        expect(itemRowsWriteMap($manager, $row)['about'])->toBe("נגנים \"אורחים\"\n\n• כינור\n• צ׳לו");
    }
});
