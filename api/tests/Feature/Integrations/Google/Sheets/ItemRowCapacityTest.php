<?php

use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Data\SpreadsheetTarget;
use App\Integrations\Google\Google;
use App\Integrations\Google\Sheets\SpreadsheetManager;
use App\Models\Integration\FormIntegration;
use App\Models\OAuthProvider;
use App\Service\Forms\RepeaterSchema;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;

/**
 * What the largest permitted response actually costs.
 *
 * The caps in RepeaterSchema are only worth what the projection does with
 * them. A hundred entries is a hundred spreadsheet rows, and the three ways
 * that goes wrong are all invisible until production: one Google request per
 * row instead of one per response, one database query per entry to resolve a
 * label, or a projection that holds every row in memory twice while it builds
 * them.
 *
 * These assert the ceiling itself, at the size an owner is actually allowed to
 * reach, so raising a cap without doing the work fails here rather than on a
 * customer's invoice.
 */
beforeEach(function () {
    Queue::fake();
});

function capacityForm($test): array
{
    /** @var \App\Models\User $user */
    $user = $test->createUser();
    $workspace = $test->createUserWorkspace($user);
    $form = $test->createForm($user, $workspace);

    $children = collect(range(1, RepeaterSchema::MAX_CHILD_FIELDS))
        ->map(fn (int $index) => [
            'id' => "child-{$index}",
            'name' => "שדה {$index}",
            'type' => 'text',
        ])
        ->all();

    $form->update([
        'properties' => [
            ['id' => 'supplier', 'name' => 'ספק', 'type' => 'text'],
            [
                'id' => 'lines',
                'name' => 'סעיפים תקציביים',
                'type' => 'repeater',
                'max_entries' => RepeaterSchema::ENTRIES_CEILING,
                'repeater' => ['fields' => $children],
            ],
        ],
    ]);

    return [$form->fresh(), OAuthProvider::factory()->for($user)->create()];
}

function capacityManager($form, $provider): SpreadsheetManager
{
    $settings = SpreadsheetData::from([
        'url' => 'https://google.com',
        'spreadsheet_id' => 'sp_capacity',
        'row_mode' => SpreadsheetTarget::ROW_MODE_ITEMS,
        'repeater_field_id' => 'lines',
        'columns' => [],
    ]);

    /** @var FormIntegration $integration */
    $integration = FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create(['data' => $settings]);

    $manager = new SpreadsheetManager(new Google($integration), $integration);

    $integration->update([
        'data' => SpreadsheetData::from(array_merge(
            $settings->toArray(),
            ['columns' => $manager->buildColumns()],
        )),
    ]);

    return new SpreadsheetManager(new Google($integration->fresh()), $integration->fresh());
}

/** The largest answer the platform permits for this group. */
function capacityAnswer(int $valueLength = 40): array
{
    $entries = collect(range(1, RepeaterSchema::ENTRIES_CEILING))
        ->map(fn (int $index) => collect(range(1, RepeaterSchema::MAX_CHILD_FIELDS))
            ->mapWithKeys(fn (int $child) => [
                "child-{$child}" => str_repeat('א', $valueLength) . "-{$index}-{$child}",
            ])
            ->all())
        ->all();

    return ['supplier' => 'מרכז החינוך', 'lines' => $entries];
}

test('the biggest permitted response projects to one row per entry and nothing more', function () {
    [$form, $provider] = capacityForm($this);
    $manager = capacityManager($form, $provider);

    $rows = $manager->buildRows(capacityAnswer(), 'R-capacity');

    expect($rows)->toHaveCount(RepeaterSchema::ENTRIES_CEILING);

    // Every row is the same width. A ragged projection is what turns into
    // amounts landing under the wrong headings.
    $widths = collect($rows)->map(fn (array $row) => count($row))->unique();
    expect($widths)->toHaveCount(1);
});

test('projecting a hundred entries does not query once per entry', function () {
    [$form, $provider] = capacityForm($this);
    $manager = capacityManager($form, $provider);
    $answer = capacityAnswer();

    $queries = 0;
    DB::listen(function () use (&$queries) {
        $queries++;
    });

    $manager->buildRows($answer, 'R-capacity');

    // A per-entry lookup — an option name, an owner, a workspace setting —
    // would put this in the hundreds. The projection reads the form once and
    // then works from memory.
    expect($queries)->toBeLessThan(RepeaterSchema::ENTRIES_CEILING);
});

test('a hundred rows stay bounded in memory', function () {
    [$form, $provider] = capacityForm($this);
    $manager = capacityManager($form, $provider);
    $answer = capacityAnswer(200);

    gc_collect_cycles();
    $before = memory_get_usage();

    $rows = $manager->buildRows($answer, 'R-capacity');

    $used = memory_get_usage() - $before;

    expect($rows)->toHaveCount(RepeaterSchema::ENTRIES_CEILING);

    // The answer itself is roughly 100 x 10 x 200 characters. Sixteen megabytes
    // is far above that and far below a default PHP worker's limit: the point
    // is to catch a projection that copies the whole set per row, which grows
    // with the square of the entry count and blows past this immediately.
    expect($used)->toBeLessThan(16 * 1024 * 1024);
});

test('the whole response still goes to Google as a single append', function () {
    [$form, $provider] = capacityForm($this);

    /** @var FormIntegration $integration */
    $integration = FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create(['data' => SpreadsheetData::from([
            'url' => 'https://google.com',
            'spreadsheet_id' => 'sp_capacity',
            'row_mode' => SpreadsheetTarget::ROW_MODE_ITEMS,
            'repeater_field_id' => 'lines',
            'columns' => [],
        ])]);

    $manager = new class (new Google($integration), $integration) extends SpreadsheetManager {
        public array $appends = [];

        protected function writeIntoTable(string $id, array $rows): bool
        {
            $this->appends[] = $rows;

            return true;
        }
    };

    $rows = $manager->buildRows(capacityAnswer(), 'R-capacity');
    $manager->addRows('sp_capacity', $rows);

    // One request carrying a hundred rows, not a hundred requests. Per-row
    // appends would exhaust the account's Google quota on a single busy form,
    // and a batch that fails halfway cannot be finished safely: appending the
    // remainder means guessing what landed, re-appending duplicates what did.
    expect($manager->appends)->toHaveCount(1);
    expect($manager->appends[0])->toHaveCount(RepeaterSchema::ENTRIES_CEILING);
});
