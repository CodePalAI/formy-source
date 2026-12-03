<?php

use App\Console\Commands\Formy\ApplyTemplateContentCommand;
use App\Rules\PropertyValidators\LogicPropertyValidator;
use App\Service\Templates\TemplateContentFiles;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;

/**
 * Eleven house templates' rows still held copy their pages no longer show. The
 * 2026-11-12 refresh (2026_11_12_200000) writes them with what the pages
 * render, and gives the two letters the form edits their pages describe. These
 * cases pin what it writes, what it may not bring back, and that the three
 * content files roll back in layers.
 */
const OFFICIAL_FORMS_FILE = 'data/forms/templates/content-refresh-2026-11-12.json';

const OFFICIAL_FORMS_MIGRATION = 'migrations/2026_11_12_200000_apply_template_content_refresh_official_forms.php';

/** The files the 2026-10-14 hotfix and the 2026-10-16 refresh applied: they wrote seven of these rows before this one. */
const OFFICIAL_FORMS_HOTFIX_FILE = 'data/forms/templates/content-hotfix-2026-10-14.json';

const OFFICIAL_FORMS_EARLIER_FILE = 'data/forms/templates/content-refresh-2026-10-16.json';

/**
 * The refresh the 2026_11_15_050000 migration applies. It writes six of these
 * rows again, with the copy their pages took since, and
 * TemplateContentRefreshB82Test holds those rows to it.
 */
const OFFICIAL_FORMS_LATER_FILE = 'data/forms/templates/content-refresh-2026-11-15.json';

const OFFICIAL_FORMS_LATER_MIGRATION = 'migrations/2026_11_15_050000_apply_template_content_refresh_b82.php';

/**
 * The rows-vs-files refresh the 2026_12_01_050000 migration applies. It writes
 * three of these rows' descriptions again, in production's rows only (its
 * entries are bound to production's ids), and
 * TemplateContentRefreshRowsVsFilesTest holds those rows to it: form-1345's a
 * third time, and termination-letter's and form-101's with the copy their pages
 * show. The content files' fallbacks carry that copy, so a fresh database seeds
 * those two rows with it, and this file writes them over it.
 */
const OFFICIAL_FORMS_ROWS_VS_FILES_FILE = 'data/forms/templates/content-refresh-2026-12-01.json';

const OFFICIAL_FORMS_ROWS_VS_FILES_MIGRATION = 'migrations/2026_12_01_050000_apply_template_rows_vs_files_refresh.php';

/** The National Insurance pages first, then the tax and customs forms. */
const OFFICIAL_FORMS_SLUGS = [
    'termination-letter-template',
    'employment-confirmation-letter-template',
    'form-250',
    'form-501',
    'form-101',
    'form-116',
    'form-119',
    'form-135',
    'form-1345',
    'form-1346',
    'form-5329',
];

/**
 * Production's rows as the public API served them on 2026-11-12 at 17:03, as
 * docs/deployment/template-content-refresh-2026-11-12/d4-check.py digests each
 * column, and the columns the refresh rewrites in them.
 */
const OFFICIAL_FORMS_PRODUCTION_DIGESTS = [
    'termination-letter-template' => ['name' => '7c93a9e0131c049c', 'short_description' => 'c62c3c76a1d198aa', 'description' => '24d88d0827be3e74', 'questions' => '26766baf857a5ed9', 'structure' => '34c8d459ed6ebc5c'],
    'employment-confirmation-letter-template' => ['name' => '03c1f7a7e678bcc9', 'short_description' => 'c0afa4be1dc23968', 'description' => '52ce26675f1f08cc', 'questions' => 'be91a9281c124271', 'structure' => '5c614b48b27cb8a5'],
    'form-250' => ['name' => '187a783caf5abc71', 'short_description' => '406bb8e26d265b5d', 'description' => 'fffa830074f4f72c', 'questions' => '4f53cda18c2baa0c', 'structure' => '0f4ad6f0d7b6ec3c'],
    'form-501' => ['name' => 'd0ceb6e5a306e80e', 'short_description' => '17acadf5717ac8c7', 'description' => '8d72c8ec26020327', 'questions' => '65f5f810fb636de9', 'structure' => 'ab7543edb9baa052'],
    'form-101' => ['name' => '46042a69f73d7827', 'short_description' => '64dad4503e3a8a17', 'description' => '7c86288712746356', 'questions' => 'dfba1b834240b893', 'structure' => '3339c15488dd70f9'],
    'form-116' => ['name' => 'bf0e2d765962c716', 'short_description' => '7a7e9d83c50cd9bc', 'description' => '370f7050347064b9', 'questions' => 'a50b766e4b9b2c04', 'structure' => '8ca3d82a22f6faa0'],
    'form-119' => ['name' => '9ae31b22d51882bd', 'short_description' => '9ad4a36396f2479f', 'description' => 'a14a1d1c5e0ed014', 'questions' => '4336ff154fa48b78', 'structure' => '9603addbed30b342'],
    'form-135' => ['name' => '20fc28df181b7e98', 'short_description' => 'a5e7ec43213ee0ad', 'description' => 'a661732708147b01', 'questions' => 'b566e53b4e446d1e', 'structure' => '4ef7f753e8f0411e'],
    'form-1345' => ['name' => '2ac8af8fd736b0f2', 'short_description' => '306bc9df5172cb50', 'description' => '6aac9b61ffc1cb31', 'questions' => '4f53cda18c2baa0c', 'structure' => '311c6e84b3adb375'],
    'form-1346' => ['name' => '5222abc93de85d08', 'short_description' => '8bf13d3c85ea29ae', 'description' => '47b5f893e548cc50', 'questions' => '4f53cda18c2baa0c', 'structure' => 'bc119dd8d8c86e87'],
    'form-5329' => ['name' => '6b3f8d98d6840cf2', 'short_description' => 'a25e4e59e8a24f87', 'description' => '8c156c1c10faacd5', 'questions' => '4f53cda18c2baa0c', 'structure' => 'e7efb2ab738f7b1c'],
];

const OFFICIAL_FORMS_PRODUCTION_CHANGES = [
    'termination-letter-template' => ['short_description', 'description', 'questions', 'structure'],
    'employment-confirmation-letter-template' => ['short_description', 'description', 'questions', 'structure'],
    'form-250' => ['short_description', 'description', 'questions', 'structure'],
    'form-501' => ['name', 'short_description', 'description', 'questions', 'structure'],
    'form-101' => ['description', 'questions', 'structure'],
    'form-116' => ['short_description', 'description', 'questions', 'structure'],
    'form-119' => ['short_description', 'description', 'questions', 'structure'],
    'form-135' => ['name', 'description', 'questions'],
    'form-1345' => ['name', 'short_description', 'description', 'questions', 'structure'],
    'form-1346' => ['name', 'short_description', 'description', 'questions', 'structure'],
    'form-5329' => ['name', 'short_description', 'description', 'questions', 'structure'],
];

/** Copy no entry may carry: earlier files' retired phrases. */
const OFFICIAL_FORMS_RETIRED_COPY = ['מחייב משפטית', 'מד אוץ', 'טופס 101 מקוון'];

/**
 * What these pages dropped and their rows still said: the claim that form-250's
 * treatment is paid "on National Insurance's account", the letters' stamp they
 * never set, the confirmation letter "for National Insurance", and the
 * termination letter's old date field and reason help.
 */
const OFFICIAL_FORMS_PAGE_RETIRED_COPY = [
    'form-250' => ['על חשבון הביטוח הלאומי'],
    'termination-letter-template' => ['להוסיף חותמת', 'לביטוח לאומי', 'תאריך המכתב', 'אין חובה חוקית לפרט'],
    'employment-confirmation-letter-template' => ['להוסיף חותמת', 'לביטוח לאומי', 'חתימה וחותמת מורשה החתימה'],
];

function officialFormsEntries(): array
{
    return json_decode(file_get_contents(resource_path(OFFICIAL_FORMS_FILE)), true, flags: JSON_THROW_ON_ERROR)['templates'];
}

/** The entries as the command reads them: `{}` stays an object. */
function officialFormsColumns(): array
{
    $file = json_decode(file_get_contents(resource_path(OFFICIAL_FORMS_FILE)), false, flags: JSON_THROW_ON_ERROR);

    return collect($file->templates)->mapWithKeys(fn (object $entry) => [$entry->slug => $entry->columns])->all();
}

/** The slugs a content file writes. */
function officialFormsSlugsIn(string $file): array
{
    return array_column(json_decode(file_get_contents(resource_path($file)), true, flags: JSON_THROW_ON_ERROR)['templates'], 'slug');
}

function applyOfficialFormsFile(string $file, array $options = []): array
{
    $status = Artisan::call('formy:apply-template-content', ['file' => resource_path($file)] + $options);

    return [$status, Artisan::output()];
}

function officialFormsUnchangedSummary(int $count): string
{
    return "Would update 0 template(s), unchanged {$count}, skipped 0.";
}

/** The slugs whose rows the later refresh writes again. */
function officialFormsSlugsRewrittenLater(): array
{
    return array_values(array_intersect(OFFICIAL_FORMS_SLUGS, officialFormsSlugsIn(OFFICIAL_FORMS_LATER_FILE)));
}

/** The slugs whose rows still hold this file's copy. */
function officialFormsHeldSlugs(): array
{
    return array_values(array_diff(OFFICIAL_FORMS_SLUGS, officialFormsSlugsRewrittenLater()));
}

/** This file's dry run over the rows that still hold its copy. */
function officialFormsDryRunOfHeldRows(): array
{
    return applyOfficialFormsFile(OFFICIAL_FORMS_FILE, ['--dry-run' => true, '--only' => implode(',', officialFormsHeldSlugs())]);
}

/** d4-check.py's digest(): sha256 of the JSON with sorted keys and no spaces, its first 16 hex digits. */
function officialFormsDigest(mixed $value): string
{
    $sort = function (mixed $value) use (&$sort): mixed {
        if ($value instanceof stdClass) {
            $properties = get_object_vars($value);
            ksort($properties, SORT_STRING);

            return (object) array_map($sort, $properties);
        }

        return is_array($value) ? array_map($sort, $value) : $value;
    };

    return substr(hash('sha256', json_encode($sort($value), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_LINE_TERMINATORS | JSON_THROW_ON_ERROR)), 0, 16);
}

/** The ids of the anchors (`id="…"`) in a page's HTML. */
function officialFormsAnchorIds(?string $html): array
{
    preg_match_all('/\bid="([^"]+)"/', (string) $html, $matches);

    return $matches[1];
}

/** A structure's fields by id. */
function officialFormsFields(array $structure): array
{
    return collect($structure['properties'])->keyBy('id')->all();
}

it('has written the pages\' copy into the eleven rows through the deploy migration', function () {
    [$status, $output] = officialFormsDryRunOfHeldRows();

    expect(officialFormsSlugsRewrittenLater())->toBe(['form-250', 'form-116', 'form-119', 'form-1345', 'form-1346', 'form-5329'])
        ->and($status)->toBe(0)
        ->and($output)->toContain(officialFormsUnchangedSummary(count(officialFormsHeldSlugs())));

    $rows = DB::table('templates')->whereIn('slug', OFFICIAL_FORMS_SLUGS)->get();
    expect($rows->pluck('slug')->sort()->values()->all())->toBe(collect(OFFICIAL_FORMS_SLUGS)->sort()->values()->all());
    foreach ($rows as $row) {
        expect($row->updated_at)->toBe($row->created_at, $row->slug)
            ->and($row->creator_id)->toBeNull();
    }

    // It kept what it replaced, and only for the rows it was given.
    $snapshots = DB::table('template_content_snapshots')->where('source', 'content-refresh-2026-11-12')->pluck('template_id')->all();
    expect($snapshots)->not->toBeEmpty()
        ->and(array_diff($snapshots, $rows->pluck('id')->all()))->toBe([]);
});

it('ships a refresh file that the form builder can load', function () {
    $entries = officialFormsEntries();

    expect(array_column($entries, 'slug'))->toBe(OFFICIAL_FORMS_SLUGS);

    foreach ($entries as $entry) {
        $columns = $entry['columns'];
        $json = json_encode($columns, JSON_UNESCAPED_UNICODE);
        expect(array_keys($columns))->toBe(ApplyTemplateContentCommand::COLUMNS)
            ->and(mb_strlen($columns['name']))->toBeLessThanOrEqual(255);
        foreach (OFFICIAL_FORMS_RETIRED_COPY as $phrase) {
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

it('rewrites in production\'s rows only the columns their pages changed', function () {
    foreach (officialFormsColumns() as $slug => $columns) {
        $changed = array_values(array_filter(
            ApplyTemplateContentCommand::COLUMNS,
            fn (string $column) => officialFormsDigest($columns->{$column}) !== OFFICIAL_FORMS_PRODUCTION_DIGESTS[$slug][$column],
        ));

        expect($changed)->toBe(OFFICIAL_FORMS_PRODUCTION_CHANGES[$slug], $slug);
    }
});

it('brings back none of the copy the pages dropped', function () {
    $entries = collect(officialFormsEntries())->keyBy('slug')->map(fn (array $entry) => json_encode($entry['columns'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));

    foreach (OFFICIAL_FORMS_PAGE_RETIRED_COPY as $slug => $phrases) {
        foreach ($phrases as $phrase) {
            expect($entries[$slug])->not->toContain($phrase);
        }
    }

    // Migration 2026_10_14_120000 has run in production: no entry may put back a phrase it replaced.
    $migration = require base_path('database/migrations/2026_10_14_120000_use_national_insurance_public_name_in_house_templates.php');
    $checked = [];
    foreach (officialFormsEntries() as $entry) {
        foreach ($migration::REPLACEMENTS[$entry['slug']] ?? [] as $column => $pairs) {
            $value = $entry['columns'][$column];
            $stored = is_string($value) ? $value : json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            foreach (array_column($pairs, 0) as $old) {
                expect(str_contains($stored, $old))->toBeFalse("{$entry['slug']}.{$column} brings back: {$old}");
            }
            $checked[] = $entry['slug'];
        }
    }
    expect(array_values(array_unique($checked)))->toBe(['termination-letter-template', 'employment-confirmation-letter-template', 'form-501', 'form-135']);
});

it('gives the termination letter the day the notice is given and the hearing\'s date', function () {
    $entry = collect(officialFormsEntries())->firstWhere('slug', 'termination-letter-template')['columns'];
    $fields = officialFormsFields($entry['structure']);
    $ids = array_keys($fields);

    expect($fields['termination-letter-date']['name'])->toBe('תאריך מתן ההודעה')
        ->and($fields['termination-letter-reason']['help'])->toBe('סעיף 2(ג) לחוק הודעה מוקדמת אינו דורש לפרט את סיבת הפיטורים במכתב.');

    // The hearing's date comes right after the hearing, and shows only for a dismissal after a hearing.
    $hearingDate = $fields['termination-letter-hearing-date'];
    expect(array_search('termination-letter-hearing-date', $ids, true))->toBe(array_search('termination-letter-hearing-held', $ids, true) + 1)
        ->and($hearingDate)->toMatchArray(['name' => 'תאריך השימוע', 'type' => 'date', 'required' => false, 'hidden' => true])
        ->and($hearingDate['logic']['actions'])->toBe(['show-block'])
        ->and($hearingDate['logic']['conditions']['operatorIdentifier'])->toBe('and');

    $conditions = collect($hearingDate['logic']['conditions']['children'])
        ->mapWithKeys(fn (array $child) => [$child['identifier'] => $child['value']])
        ->all();
    expect(array_keys($conditions))->toBe(['termination-letter-end-type', 'termination-letter-hearing-held']);
    foreach ($conditions as $id => $condition) {
        // A select's condition holds the option's name, and that option exists.
        expect($condition['operator'])->toBe('equals')
            ->and($condition['property_meta'])->toBe(['id' => $id, 'type' => 'select'])
            ->and(array_column($fields[$id]['select']['options'], 'name'))->toContain($condition['value']);
    }
    expect($conditions['termination-letter-end-type']['value'])->toBe('פיטורים')
        ->and($conditions['termination-letter-hearing-held']['value'])->toBe('כן, התקיים שימוע');

    // The form builder's save path runs this validator on every field (FormPropertiesRule).
    $index = array_search('termination-letter-hearing-date', $ids, true);
    expect((new LogicPropertyValidator())->validate($hearingDate, $index, []))->toBe([])
        // The page says the letter downloads as a PDF: the thank-you page offers it.
        ->and($entry['structure']['pdf_settings'])->toBe(['enabled' => true, 'show_on_thank_you' => true]);
});

it('keeps the confirmation letter to what its form does', function () {
    $structure = collect(officialFormsEntries())->firstWhere('slug', 'employment-confirmation-letter-template')['columns']['structure'];
    $fields = officialFormsFields($structure);
    $signatures = array_values(array_filter($fields, fn (array $field) => $field['type'] === 'signature'));

    // No stamp is promised: the template's signature field takes none.
    expect($fields['employment-confirmation-header']['content'])->not->toContain('חותמת')
        ->and($signatures)->toHaveCount(1)
        ->and($signatures[0]['name'])->toBe('חתימת מורשה החתימה')
        ->and($signatures[0]['signature_stamp'] ?? 'off')->toBe('off')
        // An unemployment claim takes National Insurance's own forms.
        ->and($fields['employment-confirmation-purpose']['help'])->toBe('לתביעת דמי אבטלה אישור המעסיק ניתן בטופס של הביטוח הלאומי: בל/1514, או עמודים 5 ו-6 בטופס התביעה, בל/1500.')
        ->and($fields['employment-confirmation-salary']['help'])->not->toContain('ביטוח לאומי')
        ->and($structure['description'])->toContain('הביטוח הלאומי')
        // The page says the signed letter downloads as a PDF: the thank-you page offers it.
        ->and($structure['pdf_settings'])->toBe(['enabled' => true, 'show_on_thank_you' => true]);
});

it('seeds a fresh database with the letters as their rows now read', function () {
    $files = app(TemplateContentFiles::class);
    $columns = officialFormsColumns();
    // The content files carry the columns the rows-vs-files refresh writes in production: termination-letter's description.
    $file = json_decode(file_get_contents(resource_path(OFFICIAL_FORMS_ROWS_VS_FILES_FILE)), false, flags: JSON_THROW_ON_ERROR);
    $refreshed = collect($file->templates)->mapWithKeys(fn (object $entry) => [$entry->slug => $entry->columns])
        ->only(['termination-letter-template', 'employment-confirmation-letter-template'])->all();
    expect(array_map(fn (object $entry) => array_keys(get_object_vars($entry)), $refreshed))->toBe(['termination-letter-template' => ['description']]);
    foreach ($refreshed as $slug => $entry) {
        $columns[$slug] = (object) array_merge(get_object_vars($columns[$slug]), get_object_vars($entry));
    }

    foreach (['termination-letter-template', 'employment-confirmation-letter-template'] as $slug) {
        // Read as objects, as the entries are: `{}` and `[]` differ.
        $fallback = json_decode(file_get_contents($files->root() . "/content/{$slug}.json"), false, flags: JSON_THROW_ON_ERROR)->fallback;
        foreach (ApplyTemplateContentCommand::COLUMNS as $column) {
            expect(officialFormsDigest($fallback->{$column}))->toBe(officialFormsDigest($columns[$slug]->{$column}), "{$slug}.{$column}");
        }
    }
});

it('gives no field the id of an anchor on its page', function () {
    $files = app(TemplateContentFiles::class);

    foreach (officialFormsEntries() as $entry) {
        $slug = $entry['slug'];
        $content = $files->content($slug) ?? [];
        $ids = array_column($entry['columns']['structure']['properties'], 'id');
        $anchors = array_merge(
            officialFormsAnchorIds($entry['columns']['description']),
            officialFormsAnchorIds($content['he']['description'] ?? null),
            officialFormsAnchorIds($content['fallback']['description'] ?? null),
        );

        expect($files->isOwned($slug))->toBeFalse($slug)
            ->and(array_values(array_intersect($ids, $anchors)))->toBe([], $slug);
    }
});

it('gives the rows the earlier files\' copy back when the migration is rolled back', function () {
    $migration = require database_path(OFFICIAL_FORMS_MIGRATION);
    // Rolled back first, newest first, the later refreshes give their rows this file's copy to restore.
    $later = require database_path(OFFICIAL_FORMS_LATER_MIGRATION);
    $rowsVsFiles = require database_path(OFFICIAL_FORMS_ROWS_VS_FILES_MIGRATION);
    $before = DB::table('templates')->whereIn('slug', OFFICIAL_FORMS_SLUGS)->pluck('updated_at', 'slug')->all();

    expect(array_values(array_intersect(OFFICIAL_FORMS_SLUGS, officialFormsSlugsIn(OFFICIAL_FORMS_ROWS_VS_FILES_FILE))))->toBe(['termination-letter-template', 'form-101', 'form-1345'])
        ->and(officialFormsSlugsRewrittenLater())->toContain('form-1345');

    $rowsVsFiles->down();
    $later->down();
    $migration->down();

    // form-119 holds the 2026-10-16 refresh's copy again, and the rest the hotfix wrote hold its copy.
    $refreshed = array_values(array_intersect(OFFICIAL_FORMS_SLUGS, officialFormsSlugsIn(OFFICIAL_FORMS_EARLIER_FILE)));
    $hotfixed = array_values(array_diff(array_intersect(OFFICIAL_FORMS_SLUGS, officialFormsSlugsIn(OFFICIAL_FORMS_HOTFIX_FILE)), $refreshed));
    expect($refreshed)->toBe(['form-119'])
        ->and($hotfixed)->toBe(['termination-letter-template', 'form-101', 'form-116', 'form-135', 'form-1345', 'form-5329']);

    [, $output] = applyOfficialFormsFile(OFFICIAL_FORMS_EARLIER_FILE, ['--dry-run' => true, '--only' => implode(',', $refreshed)]);
    expect($output)->toContain(officialFormsUnchangedSummary(count($refreshed)));
    [, $output] = applyOfficialFormsFile(OFFICIAL_FORMS_HOTFIX_FILE, ['--dry-run' => true, '--only' => implode(',', $hotfixed)]);
    expect($output)->toContain(officialFormsUnchangedSummary(count($hotfixed)))
        ->and(DB::table('template_content_snapshots')->where('source', 'content-refresh-2026-11-12')->exists())->toBeFalse();

    $migration->up();
    $later->up();
    $rowsVsFiles->up();

    [, $output] = officialFormsDryRunOfHeldRows();
    expect($output)->toContain(officialFormsUnchangedSummary(count(officialFormsHeldSlugs())))
        ->and(DB::table('templates')->whereIn('slug', OFFICIAL_FORMS_SLUGS)->pluck('updated_at', 'slug')->all())->toBe($before);
});

it('keeps the earlier refresh\'s rollback off the row it holds', function () {
    [$status, $output] = applyOfficialFormsFile(OFFICIAL_FORMS_EARLIER_FILE, ['--rollback' => true, '--only' => 'form-119']);

    expect($status)->toBe(0)
        ->and($output)->toContain('skip form-119: changed since this file was applied')
        ->and($output)->toContain('Restored 0 template(s), skipped 1.');

    [, $output] = officialFormsDryRunOfHeldRows();
    expect($output)->toContain(officialFormsUnchangedSummary(count(officialFormsHeldSlugs())));
});

it('fails the migration when the command fails', function () {
    Artisan::shouldReceive('call')
        ->once()
        ->withArgs(fn (string $command, array $parameters) => $command === ApplyTemplateContentCommand::class
            && $parameters['file'] === resource_path(OFFICIAL_FORMS_FILE))
        ->andReturn(1);
    $migration = require database_path(OFFICIAL_FORMS_MIGRATION);

    expect(fn () => $migration->up())->toThrow(RuntimeException::class, 'formy:apply-template-content failed');
});
