<?php

namespace Tests\Feature\Templates;

use Illuminate\Support\Facades\DB;

/**
 * Production's house templates were seeded before the catalog adopted National
 * Insurance's public name, and `SeedLocalTemplatesCommand` never updates a row it
 * finds. `2026_10_14_120000` rewrites the old phrases in place; these cases pin
 * that it lands exactly on the catalog and touches nothing else.
 *
 * The catalog is the one this migration was written for and has run against:
 * tests/fixtures/national-insurance-name-catalog.json keeps the four records
 * as they read before the 2026-11-12 refresh re-synced the two letters with
 * their pages, which dropped most of these phrases.
 */
function nationalInsuranceNameMigration(): object
{
    return require base_path('database/migrations/2026_10_14_120000_use_national_insurance_public_name_in_house_templates.php');
}

function nationalInsuranceCatalogTemplate(string $slug): array
{
    $catalog = json_decode(file_get_contents(base_path('tests/fixtures/national-insurance-name-catalog.json')), true, flags: JSON_THROW_ON_ERROR);
    $template = collect($catalog['templates'])->firstWhere('slug', $slug);

    expect($template)->not->toBeNull();

    return $template;
}

function nationalInsuranceEncodedColumn(array $template, string $column): string
{
    $value = $template[$column];

    return is_string($value) ? $value : json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
}

/** The catalog row as it was seeded before the rename: every new phrase put back. */
function storePreRenameNationalInsuranceTemplate(string $slug): int
{
    $template = nationalInsuranceCatalogTemplate($slug);
    $row = [
        'name' => $template['name'],
        'slug' => $slug,
        'description' => $template['description'] ?? '',
        'short_description' => $template['short_description'] ?? null,
        'structure' => nationalInsuranceEncodedColumn($template, 'structure'),
        'questions' => nationalInsuranceEncodedColumn($template, 'questions'),
        'publicly_listed' => true,
        'created_at' => now(),
        'updated_at' => now(),
    ];

    foreach (nationalInsuranceNameMigration()::REPLACEMENTS[$slug] as $column => $pairs) {
        foreach ($pairs as [$old, $new]) {
            // Exactly once, or putting the old phrase back would be a guess.
            expect(substr_count($row[$column], $new))->toBe(1, "{$slug}.{$column}: {$new}");
            $row[$column] = str_replace($new, $old, $row[$column]);
        }
    }

    DB::table('templates')->where('slug', $slug)->delete();

    return DB::table('templates')->insertGetId($row);
}

const NATIONAL_INSURANCE_RENAMED_SLUGS = [
    'employment-confirmation-letter-template',
    'form-135',
    'form-501',
    'termination-letter-template',
];

it('covers every template the migration rewrites', function () {
    expect(array_keys(nationalInsuranceNameMigration()::REPLACEMENTS))->toBe(NATIONAL_INSURANCE_RENAMED_SLUGS);
});


it('rewrites a pre-rename row into exactly what the catalog says', function (string $slug) {
    $id = storePreRenameNationalInsuranceTemplate($slug);
    $columns = array_keys(nationalInsuranceNameMigration()::REPLACEMENTS[$slug]);

    expect(implode(' ', (array) DB::table('templates')->where('id', $id)->first($columns)))
        ->toContain('המוסד לביטוח לאומי');

    nationalInsuranceNameMigration()->up();

    $stored = DB::table('templates')->where('id', $id)->first($columns);
    $template = nationalInsuranceCatalogTemplate($slug);

    foreach ($columns as $column) {
        $expected = $template[$column];
        $actual = is_string($expected) ? $stored->{$column} : json_decode($stored->{$column}, true);

        expect($actual)->toBe($expected, "{$slug}.{$column}");
    }
})->with(NATIONAL_INSURANCE_RENAMED_SLUGS);

it('changes nothing on a second run', function () {
    $id = storePreRenameNationalInsuranceTemplate('form-501');

    nationalInsuranceNameMigration()->up();
    $afterFirst = (array) DB::table('templates')->where('id', $id)->first();

    nationalInsuranceNameMigration()->up();

    expect((array) DB::table('templates')->where('id', $id)->first())->toBe($afterFirst)
        // The one place the old name stays: the explanation of the rename.
        ->and(substr_count($afterFirst['description'], 'המוסד לביטוח לאומי'))->toBe(1)
        ->and($afterFirst['description'])->toContain('הביטוח הלאומי (בעבר: המוסד לביטוח לאומי)');
});

it('leaves wording an editor changed since seeding', function () {
    $id = storePreRenameNationalInsuranceTemplate('termination-letter-template');
    $edited = '<p>נוסח שנערך אחרי הזריעה ומזכיר את המוסד לביטוח לאומי במילים אחרות.</p>';
    DB::table('templates')->where('id', $id)->update(['description' => $edited]);

    nationalInsuranceNameMigration()->up();

    expect(DB::table('templates')->where('id', $id)->value('description'))->toBe($edited);
});

it('only touches the templates it names', function () {
    DB::table('templates')->where('slug', 'national-insurance-lookalike')->delete();
    $description = '<p>טופס 501 הוא טופס רשמי של המוסד לביטוח לאומי שבאמצעותו מעסיק תובע החזר.</p>';
    $id = DB::table('templates')->insertGetId([
        'name' => 'Lookalike',
        'slug' => 'national-insurance-lookalike',
        'description' => $description,
        'structure' => json_encode(['properties' => []]),
        'publicly_listed' => true,
        'created_at' => now(),
        'updated_at' => now(),
    ]);

    nationalInsuranceNameMigration()->up();

    expect(DB::table('templates')->where('id', $id)->value('description'))->toBe($description);
});
