<?php

use App\Console\Commands\Formy\ApplyTemplateContentCommand;
use App\Service\Templates\TemplateContentFiles;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Tests\Support\RepoTemplates;

/**
 * content-hotfix-2026-10-14.json wrote each template page as it was when that
 * file was cut, and six of those pages were revised before it shipped. The
 * refresh (2026_10_16_120000) writes their rows again with the copy the pages
 * render now. These cases pin what it writes, what it replaces, and that the
 * two files roll back in layers.
 */
const REFRESH_FILE = 'data/forms/templates/content-refresh-2026-10-16.json';

const REFRESH_HOTFIX_FILE = 'data/forms/templates/content-hotfix-2026-10-14.json';

/**
 * The refreshes later migrations apply: 2026_11_12_200000 writes form-119
 * again, and 2026_11_15_050000 writes form-119 and the four vehicle templates
 * again, with the copy their pages took since. TemplateContentRefreshOfficialFormsTest
 * and TemplateContentRefreshB82Test hold those rows to them. Newest last.
 */
const REFRESH_LATER_FILES = [
    'data/forms/templates/content-refresh-2026-11-12.json',
    'data/forms/templates/content-refresh-2026-11-15.json',
];

const REFRESH_LATER_MIGRATIONS = [
    'migrations/2026_11_12_200000_apply_template_content_refresh_official_forms.php',
    'migrations/2026_11_15_050000_apply_template_content_refresh_b82.php',
];

/** The two with corrections of substance first, then the four vehicle templates. */
const REFRESH_SLUGS = [
    'rental-agreement-form-template',
    'form-119',
    'vehicle-handover-form-template',
    'vehicle-inspection-checklist-form-template',
    'trade-in-valuation-request-form-template',
    'vehicle-damage-report-form-template',
];

/** The columns the refresh rewrites in a row that holds the hotfix's copy, as production's rows do. */
const REFRESH_CHANGES = [
    'rental-agreement-form-template' => ['short_description', 'description', 'questions', 'structure'],
    'form-119' => ['description', 'structure'],
    'vehicle-handover-form-template' => ['description', 'questions', 'structure'],
    'vehicle-inspection-checklist-form-template' => ['description', 'questions', 'structure'],
    'trade-in-valuation-request-form-template' => ['description', 'questions', 'structure'],
    'vehicle-damage-report-form-template' => ['description', 'questions', 'structure'],
];

/**
 * Copy no page shows any more: the hotfix's retired phrases, the National
 * Insurance name a migration replaced, and what the rental page dropped since
 * the hotfix was cut (its "updated for 2026" claims, the answer that a written
 * contract is optional, and the extension addendum this template never made).
 */
const REFRESH_RETIRED_COPY = [
    'מחייב משפטית',
    'מד אוץ',
    'טופס 101 מקוון',
    'המוסד לביטוח לאומי',
    'מעודכנת ל-2026',
    'מעודכן ל-2026',
    'גם כשאין חובה פורמלית',
    'בתבנית אפשר ליצור הסכם הארכה',
];

function refreshFileEntries(string $file): array
{
    return json_decode(file_get_contents(resource_path($file)), true, flags: JSON_THROW_ON_ERROR)['templates'];
}

function applyRefreshFile(string $file, array $options = []): array
{
    $status = Artisan::call('formy:apply-template-content', ['file' => resource_path($file)] + $options);

    return [$status, Artisan::output()];
}

/**
 * The rows a fresh database seeds: owned templates (P11's vehicle handover
 * among them) have no row there, and their files no longer carry this copy.
 */
function refreshLegacySlugs(): array
{
    return RepoTemplates::legacySlugs(REFRESH_SLUGS);
}

/** The closing count of a dry run over these rows (the six by default) when each already holds the file's copy. */
function refreshUnchangedSummary(?array $slugs = null): string
{
    return 'Would update 0 template(s), unchanged ' . count($slugs ?? refreshLegacySlugs()) . ', skipped 0.';
}

/** The refresh slugs whose rows a later refresh writes again. */
function refreshSlugsRewrittenLater(): array
{
    $slugs = [];
    foreach (REFRESH_LATER_FILES as $file) {
        $slugs = [...$slugs, ...array_column(refreshFileEntries($file), 'slug')];
    }

    return array_values(array_intersect(refreshLegacySlugs(), $slugs));
}

/** The refresh slugs whose rows still hold this file's copy. */
function refreshHeldSlugs(): array
{
    return array_values(array_diff(refreshLegacySlugs(), refreshSlugsRewrittenLater()));
}

/** The refresh's dry run over the rows that still hold its copy. */
function refreshDryRunOfHeldRows(): array
{
    return applyRefreshFile(REFRESH_FILE, ['--dry-run' => true, '--only' => implode(',', refreshHeldSlugs())]);
}

it('has written the refreshed copy over the hotfix\'s through the deploy migration', function () {
    [$status, $output] = refreshDryRunOfHeldRows();

    expect(refreshSlugsRewrittenLater())->toBe(RepoTemplates::legacySlugs([
        'form-119',
        'vehicle-handover-form-template',
        'vehicle-inspection-checklist-form-template',
        'trade-in-valuation-request-form-template',
        'vehicle-damage-report-form-template',
    ]))
        ->and($status)->toBe(0)
        ->and($output)->toContain(refreshUnchangedSummary(refreshHeldSlugs()));

    $hotfix = collect(refreshFileEntries(REFRESH_HOTFIX_FILE))->keyBy('slug');
    $rows = DB::table('templates')->whereIn('slug', refreshLegacySlugs())->get()->keyBy('slug');
    expect($rows->keys()->sort()->values()->all())->toBe(collect(refreshLegacySlugs())->sort()->values()->all());

    foreach (refreshLegacySlugs() as $slug) {
        $row = $rows[$slug];
        expect($row->updated_at)->toBe($row->created_at, $slug);

        // What it replaced, column for column, is the hotfix's copy.
        $snapshot = DB::table('template_content_snapshots')
            ->where('source', 'content-refresh-2026-10-16')
            ->where('template_id', $row->id)
            ->sole();
        $replaced = json_decode($snapshot->columns, true);
        expect(array_keys($replaced))->toEqualCanonicalizing(REFRESH_CHANGES[$slug], $slug);
        foreach ($replaced as $column => $value) {
            $hotfixValue = $hotfix[$slug]['columns'][$column];
            expect(is_string($hotfixValue) ? $value : json_decode($value, true))->toEqual($hotfixValue, "{$slug}.{$column}");
        }
    }
});

it('ships a refresh file that the form builder can load', function () {
    $entries = refreshFileEntries(REFRESH_FILE);

    expect(array_column($entries, 'slug'))->toBe(REFRESH_SLUGS);

    foreach ($entries as $entry) {
        $columns = $entry['columns'];
        $json = json_encode($columns, JSON_UNESCAPED_UNICODE);
        expect(array_keys($columns))->toBe(ApplyTemplateContentCommand::COLUMNS)
            ->and(mb_strlen($columns['name']))->toBeLessThanOrEqual(255);
        foreach (REFRESH_RETIRED_COPY as $phrase) {
            expect($json)->not->toContain($phrase);
        }

        $ids = array_column($columns['structure']['properties'], 'id');
        expect($ids)->toHaveCount(count($columns['structure']['properties']))
            ->and(array_unique($ids))->toBe($ids)
            ->and($ids)->not->toContain('-');

        foreach ($columns['structure']['properties'] as $property) {
            $optionIds = array_column($property[$property['type']]['options'] ?? [], 'id');
            expect(array_unique($optionIds))->toBe($optionIds)
                ->and($optionIds)->not->toContain('-');
        }
    }
});

it('carries the corrections the pages made after the hotfix was cut', function () {
    $entries = collect(refreshFileEntries(REFRESH_FILE))->keyBy('slug')->map(fn (array $entry) => $entry['columns']);

    // The rental summary claims neither a 2026 edition nor a free contract, nor an extension addendum.
    $rental = $entries['rental-agreement-form-template'];
    foreach (['2026', 'בחינם', 'נספח הארכה'] as $claim) {
        expect($rental['short_description'])->not->toContain($claim);
    }
    // The electronic signature answer rests on the law that allows it.
    expect(json_encode($rental['questions'], JSON_UNESCAPED_UNICODE))->toContain('חוק חתימה אלקטרונית, התשס״א-2001');

    // form-119 says it submits nothing, and its declaration covers another employer's claim.
    $form119 = collect($entries['form-119']['structure']['properties'])->keyBy('id');
    expect($form119['form-119-header']['content'])->toContain('מילוי הטופס כאן אינו מגיש בקשה לרשות המסים')
        ->and($form119['form-119-declaration']['content'])->toContain('לא נדרשו דרך מעסיק אחר')
        ->and($form119['form-119-signature']['help'])->toBe('הקלידו את שמכם המלא לאישור ההצהרה.');

    // The handover asks for the odometer once, in the handover section.
    $handover = array_column($entries['vehicle-handover-form-template']['structure']['properties'], 'name', 'id');
    expect($handover)->not->toHaveKey('vehicle-handover-form-template-vehicle-odometer')
        ->and($handover)->toHaveKey('vehicle-handover-form-template-odometer-reading');
});

it('stays clear of the public name the National Insurance migration wrote', function () {
    // That migration (2026_10_14_120000) rewrote none of these templates, so no entry can undo it.
    $migration = require base_path('database/migrations/2026_10_14_120000_use_national_insurance_public_name_in_house_templates.php');

    expect(array_intersect(REFRESH_SLUGS, array_keys($migration::REPLACEMENTS)))->toBe([]);
});

/** The ids of the anchors (`id="…"`) in a page's HTML. */
function refreshAnchorIds(?string $html): array
{
    preg_match_all('/\bid="([^"]+)"/', (string) $html, $matches);

    return $matches[1];
}

it('gives no field the id of an anchor on its page, and keeps form-119\'s moved id', function () {
    $files = app(TemplateContentFiles::class);

    foreach (refreshFileEntries(REFRESH_FILE) as $entry) {
        $slug = $entry['slug'];
        if ($files->isOwned($slug)) {
            continue;
        }
        $content = $files->content($slug) ?? [];
        $ids = array_column($entry['columns']['structure']['properties'], 'id');
        $anchors = array_merge(
            refreshAnchorIds($entry['columns']['description']),
            refreshAnchorIds($content['he']['description'] ?? null),
            refreshAnchorIds($content['fallback']['description'] ?? null),
        );

        expect($files->isOwned($slug))->toBeFalse($slug)
            ->and(array_values(array_intersect($ids, $anchors)))->toBe([], $slug);
    }

    // The hotfix moved the upload field off the guide's anchor; the refresh keeps both.
    $form119 = collect(refreshFileEntries(REFRESH_FILE))->firstWhere('slug', 'form-119')['columns'];
    expect(array_column($form119['structure']['properties'], 'id'))->toContain('form-119-attachment-files')
        ->not->toContain('form-119-attachments')
        ->and(refreshAnchorIds($form119['description']))->toContain('form-119-attachments');
});

it('gives the rows the hotfix\'s copy back when the refresh migration is rolled back', function () {
    $migration = require database_path('migrations/2026_10_16_120000_apply_template_content_refresh.php');
    // Rolled back first, newest first, the later refreshes give their rows this file's copy to restore.
    $later = array_map(fn (string $path) => require database_path($path), REFRESH_LATER_MIGRATIONS);
    $before = DB::table('templates')->whereIn('slug', refreshLegacySlugs())->pluck('updated_at', 'slug')->all();

    foreach (array_reverse($later) as $laterMigration) {
        $laterMigration->down();
    }
    $migration->down();

    [, $output] = applyRefreshFile(REFRESH_HOTFIX_FILE, ['--dry-run' => true, '--only' => implode(',', refreshLegacySlugs())]);
    expect($output)->toContain(refreshUnchangedSummary())
        ->and(DB::table('template_content_snapshots')->where('source', 'content-refresh-2026-10-16')->exists())->toBeFalse();

    $migration->up();
    foreach ($later as $laterMigration) {
        $laterMigration->up();
    }

    [, $output] = refreshDryRunOfHeldRows();
    expect($output)->toContain(refreshUnchangedSummary(refreshHeldSlugs()))
        ->and(DB::table('templates')->whereIn('slug', refreshLegacySlugs())->pluck('updated_at', 'slug')->all())->toBe($before);
});

it('keeps the hotfix\'s rollback off the rows the refresh holds', function () {
    [$status, $output] = applyRefreshFile(REFRESH_HOTFIX_FILE, ['--rollback' => true, '--only' => implode(',', refreshLegacySlugs())]);

    expect($status)->toBe(0)
        ->and($output)->toContain('Restored 0 template(s), skipped ' . count(refreshLegacySlugs()) . '.');
    foreach (refreshLegacySlugs() as $slug) {
        expect($output)->toContain("skip {$slug}: changed since this file was applied");
    }

    [, $output] = refreshDryRunOfHeldRows();
    expect($output)->toContain(refreshUnchangedSummary(refreshHeldSlugs()));
});

it('fails the refresh migration when the command fails', function () {
    Artisan::shouldReceive('call')
        ->once()
        ->withArgs(fn (string $command, array $parameters) => $command === ApplyTemplateContentCommand::class
            && $parameters['file'] === resource_path(REFRESH_FILE))
        ->andReturn(1);
    $migration = require database_path('migrations/2026_10_16_120000_apply_template_content_refresh.php');

    expect(fn () => $migration->up())->toThrow(RuntimeException::class, 'formy:apply-template-content failed');
});
