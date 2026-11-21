<?php

use App\Integrations\Data\SpreadsheetData;
use App\Integrations\Google\Sheets\SpreadsheetManager;
use App\Models\Integration\FormIntegration;
use App\Models\OAuthProvider;

use function PHPUnit\Framework\assertFalse;
use function PHPUnit\Framework\assertSame;
use function PHPUnit\Framework\assertTrue;

/**
 * Spreadsheets connected before the submission-time column existed have to
 * acquire it without a deploy quietly rearranging somebody's live sheet, so the
 * backfill reads row 1 and writes only when the outcome is provably additive.
 */

/**
 * The column is titled in the form's language, and Formy's forms are Hebrew.
 */
const TIMESTAMP_HEADER = 'חותמת זמן';

/**
 * Stored integration data, as plain arrays rather than the decoded objects the
 * JSON cast hands back.
 */
function storedData(FormIntegration $integration): array
{
    $integration->refresh();

    return json_decode(json_encode($integration->data), true);
}

/**
 * @param  list<array{id: ?string, name: string}> $columns
 */
function backfillIntegration(object $test, array $columns, array $properties, bool $declined = false): FormIntegration
{
    /** @var \App\Models\User $user */
    $user = $test->createUser();

    /** @var \App\Models\Workspace $workspace */
    $workspace = $test->createUserWorkspace($user);

    /** @var \App\Models\Forms $form */
    $form = $test->createForm($user, $workspace);

    $form->update(['properties' => $properties]);

    /** @var OAuthProvider $provider */
    $provider = OAuthProvider::factory()->for($user)->create();

    return FormIntegration::factory()
        ->for($form)
        ->for($provider, 'provider')
        ->create([
            'data' => new SpreadsheetData(
                url: 'https://docs.google.com/spreadsheets/d/sp_test',
                spreadsheet_id: 'sp_test',
                columns: $columns,
                timestamp_backfill_declined: $declined,
            ),
        ]);
}

/**
 * Builds a manager with only the Google calls stubbed, so the real
 * reconciliation and the real guard run.
 *
 * @param  list<string> $remoteHeaders
 */
function backfillManager(FormIntegration $integration, array $remoteHeaders, ?array &$written): SpreadsheetManager
{
    $manager = Mockery::mock(SpreadsheetManager::class)->makePartial();
    $manager->shouldAllowMockingProtectedMethods();

    $property = new ReflectionProperty(SpreadsheetManager::class, 'integration');
    $property->setValue($manager, $integration);

    $hydrate = new ReflectionMethod(SpreadsheetManager::class, 'hydrate');
    $data = $hydrate->invoke(null, $integration);

    $property = new ReflectionProperty(SpreadsheetManager::class, 'data');
    $property->setValue($manager, $data);

    $manager->shouldReceive('ensureSheetResolved')->andReturnNull();
    $manager->shouldReceive('readHeaderRow')->andReturn($remoteHeaders);
    $manager->shouldReceive('setHeaders')->andReturnUsing(function ($id, $headers) use (&$written, $manager) {
        $written = $headers;

        return $manager;
    });

    return $manager;
}

test('the backfill appends the timestamp to a sheet nobody has touched', function () {
    $integration = backfillIntegration($this, [
        ['id' => '000', 'name' => 'First', 'type' => 'text'],
        ['id' => '001', 'name' => 'Second', 'type' => 'text'],
    ], [
        ['id' => '000', 'name' => 'First', 'type' => 'text'],
        ['id' => '001', 'name' => 'Second', 'type' => 'text'],
    ]);

    $written = null;
    $manager = backfillManager($integration, ['First', 'Second'], $written);

    $manager->syncHeaders(additiveOnly: true);

    // Appended, never inserted: rows already written sit under these headers.
    assertSame(['First', 'Second', TIMESTAMP_HEADER], $written);

    $stored = storedData($integration);
    assertSame(SpreadsheetManager::SUBMITTED_AT_COLUMN, $stored['columns'][2]['id']);
    assertFalse((bool) ($stored['timestamp_backfill_declined'] ?? false));
});

test('the backfill refuses to touch a sheet whose headers were renamed in Google', function () {
    $integration = backfillIntegration($this, [
        ['id' => '000', 'name' => 'First', 'type' => 'text'],
        ['id' => '001', 'name' => 'Second', 'type' => 'text'],
    ], [
        ['id' => '000', 'name' => 'First', 'type' => 'text'],
        ['id' => '001', 'name' => 'Second', 'type' => 'text'],
    ]);

    $written = null;
    // The owner retitled column A by hand. Reconciling would release it, blank
    // it from then on, and duplicate it at the end of the row.
    $manager = backfillManager($integration, ['Full name', 'Second'], $written);

    $manager->syncHeaders(additiveOnly: true);

    assertSame(null, $written);

    $stored = storedData($integration);
    assertSame([
        ['id' => '000', 'name' => 'First', 'type' => 'text'],
        ['id' => '001', 'name' => 'Second', 'type' => 'text'],
    ], $stored['columns']);
    assertTrue($stored['timestamp_backfill_declined']);
});

test('a refused backfill is not attempted again', function () {
    $integration = backfillIntegration($this, [
        ['id' => '000', 'name' => 'First', 'type' => 'text'],
    ], [
        ['id' => '000', 'name' => 'First', 'type' => 'text'],
    ], declined: true);

    $written = null;
    $manager = backfillManager($integration, ['First'], $written);

    $needs = new ReflectionMethod(SpreadsheetManager::class, 'needsTimestampBackfill');

    assertFalse($needs->invoke($manager));
});

test('a real form change still reconciles a drifted sheet', function () {
    $integration = backfillIntegration($this, [
        ['id' => '000', 'name' => 'First', 'type' => 'text'],
    ], [
        ['id' => '000', 'name' => 'First', 'type' => 'text'],
        ['id' => '001', 'name' => 'Second', 'type' => 'text'],
    ]);

    $written = null;
    $manager = backfillManager($integration, ['Full name'], $written);

    // The owner added a field. This reconcile is one they caused, so the
    // additive guard does not apply and drift is resolved the usual way.
    $manager->syncHeaders();

    // Column A was released because its title matches nothing we know, so it
    // is left alone and 'First' is re-appended. That is exactly the damage the
    // additive guard exists to keep an uninvited backfill from causing.
    assertSame([
        'Full name',
        TIMESTAMP_HEADER,
        'First',
        'Second',
    ], $written);

    $stored = storedData($integration);
    assertFalse((bool) ($stored['timestamp_backfill_declined'] ?? false));
});

test('a reconcile that lets go of a column names it', function () {
    $integration = backfillIntegration($this, [
        ['id' => '000', 'name' => 'First', 'type' => 'text'],
    ], [
        ['id' => '000', 'name' => 'First', 'type' => 'text'],
        ['id' => '001', 'name' => 'Second', 'type' => 'text'],
    ]);

    $written = null;
    $manager = backfillManager($integration, ['Full name'], $written);

    $manager->syncHeaders();

    assertSame(['First'], $manager->releasedColumnNames());
});

test('a refused backfill reports nothing, because it changed nothing', function () {
    $integration = backfillIntegration($this, [
        ['id' => '000', 'name' => 'First', 'type' => 'text'],
    ], [
        ['id' => '000', 'name' => 'First', 'type' => 'text'],
    ]);

    $written = null;
    $manager = backfillManager($integration, ['Full name'], $written);

    $manager->syncHeaders(additiveOnly: true);

    assertSame(null, $written);
    assertSame([], $manager->releasedColumnNames());
});

test('an ordinary reconcile reports nothing', function () {
    $integration = backfillIntegration($this, [
        ['id' => '000', 'name' => 'First', 'type' => 'text'],
    ], [
        ['id' => '000', 'name' => 'First', 'type' => 'text'],
        ['id' => '001', 'name' => 'Second', 'type' => 'text'],
    ]);

    $written = null;
    $manager = backfillManager($integration, ['First'], $written);

    $manager->syncHeaders();

    assertSame([], $manager->releasedColumnNames());
    assertSame(['First', TIMESTAMP_HEADER, 'Second'], $written);
});

test('deleting a field is not reported as a spreadsheet column being renamed', function () {
    $integration = backfillIntegration($this, [
        ['id' => '000', 'name' => 'First', 'type' => 'text'],
        ['id' => '001', 'name' => 'Second', 'type' => 'text'],
    ], [
        ['id' => '000', 'name' => 'First', 'type' => 'text'],
    ]);

    $written = null;
    $manager = backfillManager($integration, ['First', 'Second'], $written);

    $manager->syncHeaders();

    // 'Second' does stop being filled, but because its question was removed in
    // Formy. Row 1 still says 'Second' and nothing was appended for it, so the
    // "restore the title" advice would send the owner on a false errand.
    assertSame([], $manager->releasedColumnNames());
});

test('a refused backfill leaves the stored column map exactly as it was', function () {
    $integration = backfillIntegration($this, [
        ['id' => '000', 'name' => 'First', 'type' => 'text'],
    ], [
        ['id' => '000', 'name' => 'First', 'type' => 'text'],
    ]);

    $written = null;
    $manager = backfillManager($integration, ['Full name'], $written);

    $manager->syncHeaders(additiveOnly: true);

    // Never committed and then rolled back: a worker dying mid-refusal must not
    // leave the integration claiming columns row 1 knows nothing about.
    $stored = storedData($integration);
    assertSame([['id' => '000', 'name' => 'First', 'type' => 'text']], $stored['columns']);
    assertTrue($stored['timestamp_backfill_declined']);
});
