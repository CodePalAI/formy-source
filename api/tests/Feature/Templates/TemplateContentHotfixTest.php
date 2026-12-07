<?php

use App\Console\Commands\Formy\ApplyTemplateContentCommand;
use App\Console\Commands\Formy\SeedLocalTemplatesCommand;
use App\Service\Templates\TemplateContentFiles;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;

/**
 * The template pages render corrected copy through the client's localized
 * content layers, but the rows behind `GET /api/templates/{slug}` were seeded
 * insert-only and kept serving the old text, including claims the pages
 * dropped as inaccurate. These cases pin what `formy:apply-template-content`
 * may write and what it must leave alone.
 */
const HOTFIX_FILE = 'data/forms/templates/content-hotfix-2026-10-14.json';

const HOTFIX_SLUGS = [
    'car-sale-agreement-form-template',
    'vehicle-handover-form-template',
    'vehicle-inspection-checklist-form-template',
    'trade-in-valuation-request-form-template',
    'vehicle-service-booking-form-template',
    'vehicle-damage-report-form-template',
    'form-101',
    'form-116',
    'form-119',
    'rental-agreement-form-template',
    'form-1345',
    'form-135',
    'form-5329',
    'health-declaration-form-template',
    'employment-agreement-form-template',
    'termination-letter-template',
];

/**
 * Field ids that duplicated a guide anchor (`<h2 id="…">`) on their page, so a
 * jump link could land on the field instead of the section: slug → [old → new].
 * The hotfix moves the fields and keeps the anchors. The last six entries
 * change nothing else, so they carry only `structure`.
 */
const ANCHOR_ID_MOVES = [
    'form-101' => ['form-101-attachments' => 'form-101-attachment-files'],
    'form-116' => ['form-116-attachments' => 'form-116-attachment-files'],
    'form-119' => ['form-119-attachments' => 'form-119-attachment-files'],
    'form-1345' => ['form-1345-tax-year' => 'form-1345-report-tax-year'],
    'form-135' => ['form-135-tax-year' => 'form-135-refund-tax-year'],
    'form-5329' => ['form-5329-attachments' => 'form-5329-attachment-files'],
    'health-declaration-form-template' => ['activity-health-acknowledgment' => 'activity-health-read-confirmation'],
    'employment-agreement-form-template' => ['employment-agreement-salary' => 'employment-agreement-gross-salary'],
    'termination-letter-template' => [
        'termination-letter-hearing' => 'termination-letter-hearing-held',
        'termination-letter-severance' => 'termination-letter-severance-entitlement',
    ],
];

const STRUCTURE_ONLY_SLUGS = [
    'form-1345',
    'form-135',
    'form-5329',
    'health-declaration-form-template',
    'employment-agreement-form-template',
    'termination-letter-template',
];

/**
 * Production's `structure` for each structure-only slug before the hotfix, as
 * docs/deployment/template-content-hotfix-2026-10-14/d1-check.py digests it,
 * from its 2026-10-15 pre-check of the public API. Each entry is held to these,
 * not to its content file: a page may revamp its fields after the hotfix was cut
 * (the employment agreement's did), and the hotfix still moves only the ids.
 */
const PRODUCTION_STRUCTURE_DIGESTS = [
    'form-1345' => 'dca06d921b34cc33',
    'form-135' => 'a501c2b8c45e632e',
    'form-5329' => '6d42c70fcbac9422',
    'health-declaration-form-template' => 'a8cb3d957e893d24',
    'employment-agreement-form-template' => '8efb9078fae789e2',
    'termination-letter-template' => '9d1c6283e86df735',
];

/** Copy the pages no longer show: a legal overstatement and the speedometer named as the odometer. */
const RETIRED_COPY = ['מחייב משפטית', 'מד אוץ', 'טופס 101 מקוון'];

/**
 * The refreshes later migrations apply: 2026_10_16_120000, 2026_11_12_200000,
 * 2026_11_15_050000 and 2026_12_01_050000. Each writes some of these rows
 * again, with the copy their pages took after this file was cut, and
 * TemplateContentRefreshTest, TemplateContentRefreshOfficialFormsTest,
 * TemplateContentRefreshB82Test and TemplateContentRefreshRowsVsFilesTest hold
 * those rows to them.
 */
const LATER_REFRESH_FILES = [
    'data/forms/templates/content-refresh-2026-10-16.json',
    'data/forms/templates/content-refresh-2026-11-12.json',
    'data/forms/templates/content-refresh-2026-11-15.json',
    'data/forms/templates/content-refresh-2026-12-01.json',
];

function seededFixtureTemplate(array $overrides = []): int
{
    return DB::table('templates')->insertGetId(array_merge([
        'name' => 'שם ישן',
        'slug' => 'content-fixture-template',
        'description' => '<p>תיאור ישן</p>',
        'short_description' => 'תקציר ישן',
        'structure' => json_encode(['properties' => [
            ['id' => 'fixture-name', 'name' => 'שם', 'type' => 'text', 'help' => ''],
        ]], JSON_UNESCAPED_UNICODE),
        'questions' => json_encode([['question' => 'שאלה', 'answer' => 'תשובה ישנה']], JSON_UNESCAPED_UNICODE),
        'publicly_listed' => true,
        'created_at' => '2026-08-21 13:16:21',
        'updated_at' => '2026-08-21 13:16:21',
    ], $overrides));
}

function reviewedFixtureColumns(): array
{
    return [
        'name' => 'שם חדש',
        'description' => '<p>תיאור חדש</p>',
        'structure' => [
            'language' => 'he',
            'properties' => [
                ['id' => 'fixture-name', 'name' => 'שם מלא', 'type' => 'text'],
                ['id' => 'fixture-email', 'name' => 'אימייל', 'type' => 'email', 'logic' => new stdClass()],
            ],
        ],
    ];
}

function writeContentFile(array $templates): string
{
    $path = sys_get_temp_dir() . '/template-content-' . bin2hex(random_bytes(4)) . '.json';
    file_put_contents($path, json_encode(['templates' => $templates], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));

    return $path;
}

function applyContent(string $path, array $options = []): array
{
    $status = Artisan::call('formy:apply-template-content', ['file' => $path] + $options);

    return [$status, Artisan::output()];
}

function hotfixEntries(): array
{
    return json_decode(file_get_contents(resource_path(HOTFIX_FILE)), true, flags: JSON_THROW_ON_ERROR)['templates'];
}

/**
 * The hotfix slugs whose content file is owned ("origin": "formy"). Production
 * keeps their rows, legacy once the API and the page read the file, and the
 * hotfix writes them like any other. A fresh database never seeds an owned
 * template (SeedLocalTemplatesCommand), and its file has neither the house
 * record nor the guide an entry was cut from, so the cases that read the
 * seeded rows or the files leave these slugs out.
 */
function ownedHotfixSlugs(): array
{
    $files = app(TemplateContentFiles::class);

    return array_values(array_filter(HOTFIX_SLUGS, fn (string $slug) => $files->isOwned($slug)));
}

/** The hotfix slugs a fresh database seeds. */
function seededHotfixSlugs(): array
{
    return array_values(array_diff(HOTFIX_SLUGS, ownedHotfixSlugs()));
}

/** The hotfix slugs whose rows a later refresh writes again. */
function refreshedHotfixSlugs(): array
{
    $slugs = [];
    foreach (LATER_REFRESH_FILES as $file) {
        $refresh = json_decode(file_get_contents(resource_path($file)), true, flags: JSON_THROW_ON_ERROR);
        $slugs = [...$slugs, ...array_column($refresh['templates'], 'slug')];
    }

    return array_values(array_intersect(HOTFIX_SLUGS, [...$slugs, 'car-sale-agreement-form-template']));
}

/** The hotfix's dry run over the rows that still hold its copy: every slug but the refreshed ones. */
function hotfixDryRunOfUnrefreshedRows(): array
{
    return applyContent(resource_path(HOTFIX_FILE), [
        '--dry-run' => true,
        '--only' => implode(',', array_diff(HOTFIX_SLUGS, refreshedHotfixSlugs())),
    ]);
}

/** The command's closing count when every seeded row holds the file's copy and each owned slug has no row, leaving out $except. */
function seededRowsSummary(string $verb, array $except = []): string
{
    return "{$verb} 0 template(s), unchanged " . count(array_diff(seededHotfixSlugs(), $except)) . ', skipped ' . count(array_diff(ownedHotfixSlugs(), $except)) . '.';
}

it('has written the reviewed copy into the seeded rows through the deploy migration', function () {
    [$status, $output] = hotfixDryRunOfUnrefreshedRows();

    expect($status)->toBe(0)
        ->and($output)->toContain(seededRowsSummary('Would update', refreshedHotfixSlugs()));
    // The dry run leaves out the rows a later refresh writes, owned ones included.
    foreach (array_diff(ownedHotfixSlugs(), refreshedHotfixSlugs()) as $slug) {
        expect($output)->toContain("skip {$slug}: no templates row");
    }

    $rows = DB::table('templates')->whereIn('slug', HOTFIX_SLUGS)->get();
    expect($rows->pluck('slug')->sort()->values()->all())->toBe(collect(seededHotfixSlugs())->sort()->values()->all());

    foreach ($rows as $row) {
        $stored = implode("\n", [$row->name, $row->short_description, $row->description, $row->questions, $row->structure]);
        foreach (RETIRED_COPY as $phrase) {
            expect($stored)->not->toContain($phrase);
        }
        expect($row->updated_at)->toBe($row->created_at);
    }

    // The migration kept what it replaced, and only for the rows it was given.
    $snapshots = DB::table('template_content_snapshots')->where('source', 'content-hotfix-2026-10-14')->pluck('template_id')->all();
    expect(array_diff($snapshots, $rows->pluck('id')->all()))->toBe([]);
    if (array_diff(seededHotfixSlugs(), STRUCTURE_ONLY_SLUGS) !== []) {
        expect($snapshots)->not->toBeEmpty();
    }
});

it('writes reviewed copy into an unedited house template and keeps its timestamps', function () {
    $id = seededFixtureTemplate();
    $before = DB::table('templates')->where('id', $id)->first();
    $path = writeContentFile([['slug' => 'content-fixture-template', 'columns' => reviewedFixtureColumns()]]);

    [$status, $output] = applyContent($path);

    $row = DB::table('templates')->where('id', $id)->first();
    expect($status)->toBe(0)
        ->and($output)->toContain('update content-fixture-template (name, description, structure)')
        ->and($output)->toContain('+ structure.properties#fixture-email (email אימייל)')
        ->and($output)->toContain('- structure.properties#fixture-name.help')
        ->and($output)->toContain('Updated 1 template(s), unchanged 0, skipped 0.')
        ->and($row->name)->toBe('שם חדש')
        ->and($row->description)->toBe('<p>תיאור חדש</p>')
        ->and($row->short_description)->toBe('תקציר ישן')
        ->and($row->questions)->toBe($before->questions)
        ->and($row->created_at)->toBe($before->created_at)
        ->and($row->updated_at)->toBe($before->updated_at)
        // An empty object stays an object rather than collapsing into a list.
        ->and(json_decode($row->structure)->properties[1]->logic)->toBeInstanceOf(stdClass::class);

    $snapshot = DB::table('template_content_snapshots')->where('template_id', $id)->sole();
    expect($snapshot->source)->toBe(pathinfo($path, PATHINFO_FILENAME))
        ->and(json_decode($snapshot->columns, true))->toBe([
            'name' => $before->name,
            'description' => $before->description,
            'structure' => $before->structure,
        ]);

    unlink($path);
});

it('leaves rows that were edited after seeding or that a user owns', function () {
    $edited = seededFixtureTemplate(['slug' => 'edited-fixture-template', 'updated_at' => '2026-09-01 10:00:00']);
    $owned = seededFixtureTemplate(['slug' => 'owned-fixture-template', 'creator_id' => 42]);
    $path = writeContentFile([
        ['slug' => 'edited-fixture-template', 'columns' => reviewedFixtureColumns()],
        ['slug' => 'owned-fixture-template', 'columns' => reviewedFixtureColumns()],
        ['slug' => 'missing-fixture-template', 'columns' => reviewedFixtureColumns()],
    ]);

    [$status, $output] = applyContent($path);

    expect($status)->toBe(0)
        ->and($output)->toContain('skip edited-fixture-template: edited after seeding')
        ->and($output)->toContain('skip owned-fixture-template: owned by a user')
        ->and($output)->toContain('skip missing-fixture-template: no templates row')
        ->and($output)->toContain('Updated 0 template(s), unchanged 0, skipped 3.')
        ->and(DB::table('templates')->whereIn('id', [$edited, $owned])->pluck('name')->unique()->all())->toBe(['שם ישן'])
        ->and(DB::table('template_content_snapshots')->whereIn('template_id', [$edited, $owned])->exists())->toBeFalse();

    unlink($path);
});

it('only reports the diff in a dry run', function () {
    $id = seededFixtureTemplate();
    $before = (array) DB::table('templates')->where('id', $id)->first();
    $path = writeContentFile([['slug' => 'content-fixture-template', 'columns' => reviewedFixtureColumns()]]);

    [$status, $output] = applyContent($path, ['--dry-run' => true]);

    expect($status)->toBe(0)
        ->and($output)->toContain('would update content-fixture-template (name, description, structure)')
        ->and($output)->toContain('name: differs at char 3 (length 6 -> 6): "שם ישן" -> "שם חדש"')
        ->and($output)->toContain('Would update 1 template(s), unchanged 0, skipped 0.')
        ->and((array) DB::table('templates')->where('id', $id)->first())->toBe($before)
        ->and(DB::table('template_content_snapshots')->where('template_id', $id)->exists())->toBeFalse();

    unlink($path);
});

it('does not write a row that already holds the reviewed copy', function () {
    $id = seededFixtureTemplate();
    $path = writeContentFile([['slug' => 'content-fixture-template', 'columns' => reviewedFixtureColumns()]]);

    applyContent($path);
    [$status, $output] = applyContent($path);

    expect($status)->toBe(0)
        ->and($output)->toContain('unchanged content-fixture-template')
        ->and($output)->toContain('Updated 0 template(s), unchanged 1, skipped 0.')
        ->and(DB::table('template_content_snapshots')->where('template_id', $id)->count())->toBe(1);

    unlink($path);
});

it('rolls back its own write but never over a later edit', function () {
    $id = seededFixtureTemplate();
    $before = (array) DB::table('templates')->where('id', $id)->first();
    $path = writeContentFile([['slug' => 'content-fixture-template', 'columns' => reviewedFixtureColumns()]]);

    applyContent($path);
    [$status, $output] = applyContent($path, ['--rollback' => true]);

    expect($status)->toBe(0)
        ->and($output)->toContain('restore content-fixture-template')
        ->and((array) DB::table('templates')->where('id', $id)->first())->toBe($before)
        ->and(DB::table('template_content_snapshots')->where('template_id', $id)->exists())->toBeFalse();

    applyContent($path);
    DB::table('templates')->where('id', $id)->update(['name' => 'שם שנערך']);
    [, $output] = applyContent($path, ['--rollback' => true]);

    expect($output)->toContain('skip content-fixture-template: changed since this file was applied')
        ->and(DB::table('templates')->where('id', $id)->value('name'))->toBe('שם שנערך');

    unlink($path);
});

it('rejects a content file that reaches beyond the content columns', function (array $columns) {
    $id = seededFixtureTemplate();
    $before = (array) DB::table('templates')->where('id', $id)->first();
    $path = writeContentFile([['slug' => 'content-fixture-template', 'columns' => $columns]]);

    [$status, $output] = applyContent($path);

    expect($status)->toBe(1)
        ->and($output)->toContain('Invalid content file')
        ->and((array) DB::table('templates')->where('id', $id)->first())->toBe($before);

    unlink($path);
})->with([
    'a column it does not own' => [['slug' => 'another-slug']],
    'a name longer than the column' => [['name' => str_repeat('א', 256)]],
    'a structure without fields' => [['structure' => ['title' => 'x']]],
    'nothing to write' => [[]],
]);

it('restores the seeded rows when the hotfix migration is rolled back', function () {
    $catalog = collect(SeedLocalTemplatesCommand::catalog())->keyBy('slug');
    $migration = require database_path('migrations/2026_10_14_180100_apply_template_content_hotfix.php');
    // Rolled back first, newest first, the refreshes give their rows the hotfix's copy to restore.
    $refresh = require database_path('migrations/2026_10_16_120000_apply_template_content_refresh.php');
    $officialForms = require database_path('migrations/2026_11_12_200000_apply_template_content_refresh_official_forms.php');
    $b82 = require database_path('migrations/2026_11_15_050000_apply_template_content_refresh_b82.php');
    $claims = require database_path('migrations/2026_11_21_050000_apply_template_claims_refresh.php');
    $rowsVsFiles = require database_path('migrations/2026_12_01_050000_apply_template_rows_vs_files_refresh.php');

    $rowsVsFiles->down();
    $claims->down();
    $b82->down();
    $officialForms->down();
    $refresh->down();
    $migration->down();

    foreach (seededHotfixSlugs() as $slug) {
        expect(DB::table('templates')->where('slug', $slug)->value('name'))->toBe($catalog[$slug]['name']);
    }
    expect(DB::table('template_content_snapshots')->where('source', 'content-hotfix-2026-10-14')->exists())->toBeFalse();

    $migration->up();
    $refresh->up();
    $officialForms->up();
    $b82->up();
    $claims->up();
    $rowsVsFiles->up();

    [, $output] = hotfixDryRunOfUnrefreshedRows();
    expect($output)->toContain(seededRowsSummary('Would update', refreshedHotfixSlugs()));
});

it('fails the hotfix migration when the command fails', function () {
    Artisan::shouldReceive('call')
        ->once()
        ->withArgs(fn (string $command, array $parameters) => $command === ApplyTemplateContentCommand::class
            && $parameters['file'] === resource_path(HOTFIX_FILE))
        ->andReturn(1);
    $migration = require database_path('migrations/2026_10_14_180100_apply_template_content_hotfix.php');

    expect(fn () => $migration->up())->toThrow(RuntimeException::class, 'formy:apply-template-content failed');
});

it('ships a hotfix file that the form builder can load', function () {
    $entries = hotfixEntries();

    expect(array_column($entries, 'slug'))->toBe(HOTFIX_SLUGS);

    foreach ($entries as $entry) {
        $columns = $entry['columns'];
        $structureOnly = in_array($entry['slug'], STRUCTURE_ONLY_SLUGS, true);
        expect(array_keys($columns))->toBe($structureOnly ? ['structure'] : ApplyTemplateContentCommand::COLUMNS)
            ->and(mb_strlen($columns['name'] ?? ''))->toBeLessThanOrEqual(255)
            ->and(json_encode($columns, JSON_UNESCAPED_UNICODE))->not->toContain(RETIRED_COPY[0])
            ->and(json_encode($columns, JSON_UNESCAPED_UNICODE))->not->toContain(RETIRED_COPY[1]);

        $ids = array_column($columns['structure']['properties'], 'id');
        expect($ids)->toHaveCount(count($columns['structure']['properties']))
            ->and(array_unique($ids))->toBe($ids)
            ->and($ids)->not->toContain('-');

        foreach ($columns['structure']['properties'] as $property) {
            $options = $property[$property['type']]['options'] ?? [];
            $optionIds = array_column($options, 'id');
            expect(array_unique($optionIds))->toBe($optionIds)
                ->and($optionIds)->not->toContain('-');
        }
    }
});

it('keeps the public name the National Insurance migration wrote', function () {
    // That migration (2026_10_14_120000) has run in production, before this
    // file: writing an entry must not bring back a phrase it replaced.
    $migration = require base_path('database/migrations/2026_10_14_120000_use_national_insurance_public_name_in_house_templates.php');
    $checked = [];

    foreach (hotfixEntries() as $entry) {
        foreach ($migration::REPLACEMENTS[$entry['slug']] ?? [] as $column => $pairs) {
            if (! array_key_exists($column, $entry['columns'])) {
                continue;
            }
            $value = $entry['columns'][$column];
            // The column as formy:apply-template-content stores it.
            $stored = is_string($value) ? $value : json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            $where = "{$entry['slug']}.{$column}";

            // The migration would find nothing left to replace, and the new name is there.
            expect(str_replace(array_column($pairs, 0), array_column($pairs, 1), $stored))->toBe($stored, $where);
            foreach (array_column($pairs, 1) as $new) {
                expect(str_contains($stored, $new))->toBeTrue("{$where} lacks: {$new}");
            }
            $checked[] = $where;
        }
    }

    // Of the slugs both files touch, only form-135 has the name in a column this
    // file writes: its "תשלומים רלוונטיים" option, in `structure`.
    expect($checked)->toBe(['form-135.structure']);
});

/** The ids of the anchors (`id="…"`) in a page's HTML. */
function anchorIds(?string $html): array
{
    preg_match_all('/\bid="([^"]+)"/', (string) $html, $matches);

    return $matches[1];
}

it('gives no field the id of an anchor on its page, and keeps the anchors', function () {
    $files = app(TemplateContentFiles::class);

    foreach (hotfixEntries() as $entry) {
        $slug = $entry['slug'];
        $ids = array_column($entry['columns']['structure']['properties'], 'id');
        $moves = ANCHOR_ID_MOVES[$slug] ?? [];

        foreach ($moves as $old => $new) {
            expect($ids)->toContain($new)
                ->and($ids)->not->toContain($old);
            // An entry that rewrites the description keeps the anchor in it.
            if (isset($entry['columns']['description'])) {
                expect(anchorIds($entry['columns']['description']))->toContain($old);
            }
        }

        if ($files->isOwned($slug)) {
            // Its page renders the owned file, never the row this entry writes.
            continue;
        }

        $content = $files->content($slug) ?? [];
        // The page's guide: the entry's description, or the row's where the
        // entry leaves it, and the Hebrew and local copies of the template.
        $anchors = array_merge(
            anchorIds($entry['columns']['description'] ?? DB::table('templates')->where('slug', $slug)->value('description')),
            anchorIds($content['he']['description'] ?? null),
            anchorIds($content['fallback']['description'] ?? null),
        );

        expect(array_values(array_intersect($ids, $anchors)))->toBe([], $slug);
        foreach (array_keys($moves) as $old) {
            expect($anchors)->toContain($old);
        }
    }
});

/** A structure with field ids changed (old → new), each matched whole: never a field whose id only starts with one. */
function withFieldIds(array $structure, array $moves): array
{
    $structure['properties'] = array_map(
        fn (array $property) => isset($moves[$property['id']]) ? array_merge($property, ['id' => $moves[$property['id']]]) : $property,
        $structure['properties'],
    );

    return $structure;
}

/** d1-check.py's digest(): sha256 of the JSON with sorted keys and no spaces, its first 16 hex digits. */
function d1CheckDigest(mixed $value): string
{
    $sort = function (mixed $value) use (&$sort): mixed {
        if (! is_array($value)) {
            return $value;
        }
        if (! array_is_list($value)) {
            ksort($value, SORT_STRING);
        }

        return array_map($sort, $value);
    };

    return substr(hash('sha256', json_encode($sort($value), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_LINE_TERMINATORS | JSON_THROW_ON_ERROR)), 0, 16);
}

it('changes nothing in a structure-only entry but the field ids it moves', function () {
    $entries = collect(hotfixEntries())->keyBy('slug');

    foreach (STRUCTURE_ONLY_SLUGS as $slug) {
        $moves = ANCHOR_ID_MOVES[$slug];
        $structure = $entries[$slug]['columns']['structure'];

        // Every moved field has its new id, and moving them back gives production's structure.
        expect(withFieldIds($structure, $moves))->toBe($structure, $slug)
            ->and(d1CheckDigest(withFieldIds($structure, array_flip($moves))))->toBe(PRODUCTION_STRUCTURE_DIGESTS[$slug], $slug);
    }
});

it('moves a production row\'s field ids off their anchors and nothing else, and can move them back', function () {
    $only = implode(',', STRUCTURE_ONLY_SLUGS);
    $entries = collect(hotfixEntries())->keyBy('slug');
    $before = [];

    // Production still holds the old ids; the rest of each row already matches.
    // A fresh database has no row for an owned template, so it gets one here.
    foreach (STRUCTURE_ONLY_SLUGS as $slug) {
        $moves = ANCHOR_ID_MOVES[$slug];
        $structure = json_encode(withFieldIds($entries[$slug]['columns']['structure'], array_flip($moves)), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $id = DB::table('templates')->where('slug', $slug)->value('id') ?? seededFixtureTemplate(['slug' => $slug]);
        DB::table('templates')->where('id', $id)->update([
            'structure' => $structure,
            'updated_at' => DB::table('templates')->where('id', $id)->value('created_at'),
        ]);
        $before[$slug] = (array) DB::table('templates')->where('id', $id)->first();
    }

    [$status, $output] = applyContent(resource_path(HOTFIX_FILE), ['--only' => $only]);

    expect($status)->toBe(0)
        ->and($output)->toContain('Updated ' . count(STRUCTURE_ONLY_SLUGS) . ' template(s), unchanged 0, skipped 0.');

    foreach (STRUCTURE_ONLY_SLUGS as $slug) {
        $moves = ANCHOR_ID_MOVES[$slug];
        $row = (array) DB::table('templates')->where('slug', $slug)->first();
        $ids = array_column(json_decode($row['structure'], true)['properties'], 'id');
        $oldIds = array_column(json_decode($before[$slug]['structure'], true)['properties'], 'id');

        expect($output)->toContain("update {$slug} (structure)")
            // Only those ids move: the same fields, in the same order.
            ->and($ids)->toBe(array_map(fn (string $id) => $moves[$id] ?? $id, $oldIds))
            ->and(array_diff_key($row, ['structure' => true]))->toBe(array_diff_key($before[$slug], ['structure' => true]));
    }

    [$status, $output] = applyContent(resource_path(HOTFIX_FILE), ['--only' => $only, '--rollback' => true]);

    expect($status)->toBe(0);
    foreach (STRUCTURE_ONLY_SLUGS as $slug) {
        expect((array) DB::table('templates')->where('slug', $slug)->first())->toBe($before[$slug]);
    }
});
