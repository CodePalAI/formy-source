<?php

use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Data\SpreadsheetTarget;
use App\Integrations\Google\Google;
use App\Integrations\Google\Sheets\SpreadsheetManager;
use App\Models\Integration\FormIntegration;
use App\Models\OAuthProvider;
use App\Service\Forms\SubmissionExportWorkDirectory;
use App\Service\Forms\SubmissionExportWriter;
use App\Service\Forms\SubmissionRowExpander;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;

/**
 * The spreadsheet and the download have to agree on how many rows a response
 * is worth.
 *
 * They are written by different code — Google needs its own column ids,
 * because those ids are already baked into live spreadsheets and cannot be
 * renamed. Two implementations of "how many rows" is exactly the kind of
 * near-duplicate that drifts, and the drift would be invisible: an owner
 * reconciling a month of deliveries against a fresh export would find a
 * mismatch and have no way to tell which number was the true one.
 *
 * So both go through one function, and this test is what keeps them there.
 */
beforeEach(function () {
    Queue::fake();

    $this->parityRoot = Storage::fake('row-parity-tests')->path('generation');
    File::ensureDirectoryExists($this->parityRoot);
    app()->instance(SubmissionExportWorkDirectory::class, new SubmissionExportWorkDirectory($this->parityRoot));

    $this->parityUser = $this->actingAsProUser();
    $this->parityForm = $this->createForm($this->parityUser, $this->createUserWorkspace($this->parityUser), [
        'properties' => [
            ['id' => 'supplier', 'name' => 'ספק', 'type' => 'text'],
            [
                'id' => 'lines',
                'name' => 'סעיפים תקציביים',
                'type' => 'repeater',
                'repeater' => ['fields' => [
                    ['id' => 'budget', 'name' => 'סעיף תקציבי', 'type' => 'text'],
                    ['id' => 'amount', 'name' => 'סכום', 'type' => 'number'],
                ]],
            ],
        ],
    ]);
});

/** Rows Google would receive for one response. */
function parityDeliveredRows($test, array $answers): int
{
    $provider = OAuthProvider::factory()->for($test->parityUser)->create();

    $settings = SpreadsheetData::from([
        'url' => 'https://google.com',
        'spreadsheet_id' => 'sp_parity',
        'row_mode' => SpreadsheetTarget::ROW_MODE_ITEMS,
        'repeater_field_id' => 'lines',
        'columns' => [],
    ]);

    /** @var FormIntegration $integration */
    $integration = FormIntegration::factory()
        ->for($test->parityForm)
        ->for($provider, 'provider')
        ->create(['data' => $settings]);

    $manager = new SpreadsheetManager(new Google($integration), $integration);
    $integration->update([
        'data' => SpreadsheetData::from(array_merge($settings->toArray(), ['columns' => $manager->buildColumns()])),
    ]);

    $manager = new SpreadsheetManager(new Google($integration->fresh()), $integration->fresh());

    return count($manager->buildRows($answers, 'R-1'));
}

/** Rows the CSV download would hold for the same response, header aside. */
function parityExportedRows($test, array $answers): int
{
    $test->parityForm->submissions()->create(['data' => $answers, 'status' => 'completed']);

    $artifact = app(SubmissionExportWriter::class)->write(
        $test->parityForm,
        ['supplier' => true, 'lines' => true],
        [],
        'csv',
        null,
        'all',
        null,
        null,
        'lines',
    );

    $lines = array_filter(explode("\n", trim(file_get_contents($artifact['path']))));
    File::deleteDirectory($artifact['directory']);

    return count($lines) - 1;
}

dataset('parity answers', [
    'three budget lines' => [[
        'supplier' => 'מרכז החינוך',
        'lines' => [
            ['budget' => 'א', 'amount' => 100],
            ['budget' => 'ב', 'amount' => 100],
            ['budget' => 'ג', 'amount' => 100],
        ],
    ], 3],
    'a single line' => [['supplier' => 'ספק', 'lines' => [['budget' => 'א']]], 1],
    'an empty group' => [['supplier' => 'ספק', 'lines' => []], 1],
    'a group never answered' => [['supplier' => 'ספק'], 1],
    'a line left entirely blank' => [[
        'supplier' => 'ספק',
        'lines' => [['budget' => 'א'], ['budget' => null, 'amount' => null], ['budget' => 'ג']],
    ], 2],
]);

it('delivers and exports the same number of rows', function (array $answers, int $expected) {
    expect(SubmissionRowExpander::rowCount($answers, 'lines'))->toBe($expected);
    expect(parityDeliveredRows($this, $answers))->toBe($expected);
    expect(parityExportedRows($this, $answers))->toBe($expected);
})->with('parity answers');
