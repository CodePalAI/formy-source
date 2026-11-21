<?php

namespace Tests\Feature\Templates;

use Illuminate\Support\Facades\DB;
use Tests\Support\RepoTemplates;

/**
 * The corrected catalog only reaches a database that has not been seeded yet.
 * `SeedLocalTemplatesCommand` skips slugs that already exist and only inserts,
 * so production kept serving `"-"` for every select option in the seven vehicle
 * templates after the source was fixed. `2026_09_24_210000` re-keys those rows
 * in place; these cases pin what it is allowed to touch.
 */
function runRekeyMigration(): void
{
    $migration = require base_path('database/migrations/2026_09_24_210000_rekey_vehicle_template_option_ids.php');
    $migration->up();
}

/** A stored structure shaped like production's, with every option id "-". */
function storeBrokenVehicleTemplate(array $overrides = []): int
{
    RepoTemplates::skipOnceOwned('car-sale-agreement-form-template');
    DB::table('templates')->where('slug', 'car-sale-agreement-form-template')->delete();

    $structure = $overrides['structure'] ?? ['properties' => [[
        'id' => 'car-sale-agreement-form-template-gearbox',
        'name' => 'תיבת הילוכים',
        'type' => 'select',
        'select' => ['options' => [
            ['id' => '-', 'name' => 'אוטומטית'],
            ['id' => '-', 'name' => 'ידנית'],
        ]],
    ]]];

    return DB::table('templates')->insertGetId([
        'name' => 'Car sale agreement',
        'slug' => 'car-sale-agreement-form-template',
        'description' => '',
        'structure' => json_encode($structure),
        'publicly_listed' => true,
        'created_at' => now(),
        'updated_at' => now(),
    ]);
}

function storedOptions(int $id, int $property = 0): array
{
    $structure = json_decode((string) DB::table('templates')->where('id', $id)->value('structure'), true);
    $field = $structure['properties'][$property];

    return $field[$field['type']]['options'];
}

it('replaces the placeholder ids with the ones the catalog now carries', function () {
    $id = storeBrokenVehicleTemplate();

    runRekeyMigration();

    expect(array_column(storedOptions($id), 'id'))->toBe(['gearbox-automatic', 'gearbox-manual'])
        // The names are what answers and logic are recorded against, so they
        // must survive exactly.
        ->and(array_column(storedOptions($id), 'name'))->toBe(['אוטומטית', 'ידנית']);
});

it('changes nothing on a second run', function () {
    $id = storeBrokenVehicleTemplate();

    runRekeyMigration();
    $afterFirst = DB::table('templates')->where('id', $id)->value('structure');

    runRekeyMigration();

    expect(DB::table('templates')->where('id', $id)->value('structure'))->toBe($afterFirst);
});

it('leaves an id alone once somebody has edited it', function () {
    // Only "-" is the defect. An id that reads as a decision is a decision,
    // and a seed migration that overwrites editorial work is the bug every
    // other one in this directory takes care to avoid.
    $id = storeBrokenVehicleTemplate(['structure' => ['properties' => [[
        'id' => 'car-sale-agreement-form-template-gearbox',
        'name' => 'תיבת הילוכים',
        'type' => 'select',
        'select' => ['options' => [
            ['id' => 'chosen-by-an-editor', 'name' => 'אוטומטית'],
            ['id' => '-', 'name' => 'ידנית'],
        ]],
    ]]]]);

    runRekeyMigration();

    expect(array_column(storedOptions($id), 'id'))->toBe(['chosen-by-an-editor', 'gearbox-manual']);
});

it('re-keys a select nested inside a repeater', function () {
    $id = storeBrokenVehicleTemplate(['structure' => ['properties' => [[
        'id' => 'vehicles',
        'name' => 'Vehicles',
        'type' => 'repeater',
        'repeater' => ['fields' => [[
            'id' => 'car-sale-agreement-form-template-gearbox',
            'name' => 'תיבת הילוכים',
            'type' => 'select',
            'select' => ['options' => [
                ['id' => '-', 'name' => 'אוטומטית'],
                ['id' => '-', 'name' => 'ידנית'],
            ]],
        ]]],
    ]]]]);

    runRekeyMigration();

    $structure = json_decode((string) DB::table('templates')->where('id', $id)->value('structure'), true);
    $nested = $structure['properties'][0]['repeater']['fields'][0]['select']['options'];

    expect(array_column($nested, 'id'))->toBe(['gearbox-automatic', 'gearbox-manual']);
});

it('leaves a structure alone when re-encoding it would flatten an empty object', function () {
    // An associative decode returns `{}` as `[]`, so a migration that decodes,
    // edits and re-encodes would quietly reshape a key it never targeted. The
    // write is one-way, so a row that cannot survive the round trip is skipped
    // and left to the write-time repair.
    $id = storeBrokenVehicleTemplate(['structure' => ['properties' => [[
        'id' => 'car-sale-agreement-form-template-gearbox',
        'name' => 'תיבת הילוכים',
        'type' => 'select',
        'logic' => new \stdClass(),
        'select' => ['options' => [
            ['id' => '-', 'name' => 'אוטומטית'],
            ['id' => '-', 'name' => 'ידנית'],
        ]],
    ]]]]);

    $before = DB::table('templates')->where('id', $id)->value('structure');
    expect($before)->toContain('"logic":{}');

    runRekeyMigration();

    expect(DB::table('templates')->where('id', $id)->value('structure'))->toBe($before);
});

it('still re-keys structures that carry an empty array', function () {
    // Only an empty *object* is ambiguous. `[]` round-trips as itself, so the
    // skip above must not quietly opt these rows out of the fix.
    $id = storeBrokenVehicleTemplate(['structure' => ['properties' => [[
        'id' => 'car-sale-agreement-form-template-gearbox',
        'name' => 'תיבת הילוכים',
        'type' => 'select',
        'logic' => [],
        'select' => ['options' => [
            ['id' => '-', 'name' => 'אוטומטית'],
            ['id' => '-', 'name' => 'ידנית'],
        ]],
    ]]]]);

    runRekeyMigration();

    expect(array_column(storedOptions($id), 'id'))->toBe(['gearbox-automatic', 'gearbox-manual']);
});
