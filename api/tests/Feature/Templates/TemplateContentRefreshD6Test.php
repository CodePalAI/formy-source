<?php

use App\Console\Commands\Formy\ApplyTemplateContentCommand;
use App\Service\Templates\TemplateContentFiles;
use App\Service\Templates\UpstreamClaimEdits;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;

/**
 * Nine house templates' rows still held copy their pages no longer show, or
 * forms their content files no longer have: Formy's own Zapier integration on
 * two English rows, a form that also takes the payment on the personal trainer
 * agreement, work-log's photos and signature hedged on the plan, a stray dash
 * on the petition, and four rows that drifted with no claim. The 2026-11-16
 * refresh (2026_11_16_050000) writes them with what the pages render. These
 * cases pin what it writes, what it may not bring back, the fallbacks a fresh
 * database seeds from (form-101's and form-501's among them), and that the
 * rows roll back in layers.
 */
const D6_FILE = 'data/forms/templates/content-refresh-2026-11-16.json';

const D6_MIGRATION = 'migrations/2026_11_16_050000_apply_template_content_refresh_d6.php';

/** The file that wrote two of these rows before this one. */
const D6_EARLIER_FILE = 'data/forms/templates/content-refresh-2026-11-15.json';

/** The refresh that wrote form-101's and form-501's rows, which this one leaves as they are. */
const D6_OFFICIAL_FORMS_FILE = 'data/forms/templates/content-refresh-2026-11-12.json';

/**
 * The page renders first (three rows with a claim, then two synced rows),
 * then the two English rows whose Zapier phrase changes, then the two whose
 * forms take their fallback's.
 */
const D6_SLUGS = [
    'personal-trainer-agreement-form-template',
    'political-petition-form-template',
    'work-log-form-template',
    'rental-extension-addendum-form-template',
    'freelance-service-agreement-form-template',
    'appointment-request-form-template',
    'graduation-rsvp-guest-registration-template',
    'gym-health-declaration-form-template',
    'mortgage-pre-approval-application-template',
];

/**
 * Production's rows as the public API served them on 2026-11-15 between 22:02
 * and 22:07 IST, after B8.2, as
 * docs/deployment/template-content-refresh-2026-11-16/d6-check.py digests each
 * column, and the columns the refresh rewrites in them.
 */
const D6_PRODUCTION_DIGESTS = [
    'personal-trainer-agreement-form-template' => ['name' => '53bc4a1b8d8e32e2', 'short_description' => '3d18f7ecafbf7ec1', 'description' => '2fc28d7d81a4dff0', 'questions' => 'b895e66f65b30c0a', 'structure' => '26cff7becf39d371'],
    'political-petition-form-template' => ['name' => '4637bfe06bf990a3', 'short_description' => '60fcfb60d8c74ebd', 'description' => '0e9b558bc1940daf', 'questions' => 'f0de27b76d03e220', 'structure' => 'ea8add6d0b7cf367'],
    'work-log-form-template' => ['name' => '1b717040bcd59790', 'short_description' => '6b5459cb354e70e5', 'description' => 'bfde293d99a4294f', 'questions' => '353cbca69bb2605e', 'structure' => 'f7dbaa245f47f8af'],
    'rental-extension-addendum-form-template' => ['name' => '40ebad36cdc5ea73', 'short_description' => 'ddf984ef49e710dd', 'description' => '8e5e49554661c014', 'questions' => '976e96886e10ff2f', 'structure' => '17a3fed246297c35'],
    'freelance-service-agreement-form-template' => ['name' => 'c8d34339fd751dee', 'short_description' => '42f3d7cefe93bac5', 'description' => 'ecc50ab6eb33b580', 'questions' => '5858400690fe3968', 'structure' => '3934c1924d88e510'],
    'appointment-request-form-template' => ['name' => '65d7e97559ea16df', 'short_description' => 'a3c4f6530b5ec737', 'description' => '6d8437176ad9d6ae', 'questions' => '268d1f59cb832822', 'structure' => '6ae3a9b2ddba3106'],
    'graduation-rsvp-guest-registration-template' => ['name' => 'a67006bccbcc36b8', 'short_description' => 'ec151b3e77f95a87', 'description' => 'be18d4348f0032f1', 'questions' => '87beae98479f0e83', 'structure' => '9854194e32f1d2ac'],
    'gym-health-declaration-form-template' => ['name' => 'dc3e73ccea6a4e80', 'short_description' => '206ec90c7c0dde75', 'description' => '8d89ccd582c3425a', 'questions' => '4f53cda18c2baa0c', 'structure' => '75c2e45371d672dc'],
    'mortgage-pre-approval-application-template' => ['name' => 'd7940afa78ba21fb', 'short_description' => 'bc97b627aa524607', 'description' => 'c04f85f2e99fdf11', 'questions' => '54ba38bc146fd785', 'structure' => '48b8537261c2119e'],
];

const D6_PRODUCTION_CHANGES = [
    'personal-trainer-agreement-form-template' => ['short_description', 'description', 'questions', 'structure'],
    'political-petition-form-template' => ['description'],
    'work-log-form-template' => ['structure'],
    'rental-extension-addendum-form-template' => ['description', 'questions'],
    'freelance-service-agreement-form-template' => ['description', 'questions'],
    'appointment-request-form-template' => ['description'],
    'graduation-rsvp-guest-registration-template' => ['description'],
    'gym-health-declaration-form-template' => ['structure'],
    'mortgage-pre-approval-application-template' => ['structure'],
];

/** A line of each claim row as production serves it: none may come back. */
const D6_ROW_CLAIMS = [
    'personal-trainer-agreement-form-template' => ['Formy גם מאפשרת להוסיף שדה תשלום'],
    'political-petition-form-template' => ['במקום אחד —'],
    'work-log-form-template' => ['תמונות וחתימה הן רשות, בהתאם למסלול'],
    'appointment-request-form-template' => ['webhook or Zapier integration'],
    'graduation-rsvp-guest-registration-template' => ['webhook or Zapier integration'],
];

/** Copy no entry may carry: the earlier files' retired phrases. */
const D6_RETIRED_COPY = [
    'מחייב משפטית',
    'מד אוץ',
    'טופס 101 מקוון',
    'המוסד לביטוח לאומי',
    'מעודכנת ל-2026',
    'מעודכן ל-2026',
    'גם כשאין חובה פורמלית',
    'בתבנית אפשר ליצור הסכם הארכה',
    'על חשבון הביטוח הלאומי',
];

function d6Entries(string $path = D6_FILE): array
{
    return json_decode(file_get_contents(resource_path($path)), true, flags: JSON_THROW_ON_ERROR)['templates'];
}

/** The entries as the command reads them: `{}` stays an object. */
function d6Columns(string $path = D6_FILE): array
{
    $file = json_decode(file_get_contents(resource_path($path)), false, flags: JSON_THROW_ON_ERROR);

    return collect($file->templates)->mapWithKeys(fn (object $entry) => [$entry->slug => $entry->columns])->all();
}

/** A content file's fallback, read as objects, as the entries are: `{}` and `[]` differ. */
function d6Fallback(string $slug): object
{
    $files = app(TemplateContentFiles::class);

    return json_decode(file_get_contents($files->root() . "/content/{$slug}.json"), false, flags: JSON_THROW_ON_ERROR)->fallback;
}

/** The rows the earlier file wrote: in a fresh database, this file writes over its copy. */
function d6SlugsHeldByEarlierFile(): array
{
    $earlier = array_column(d6Entries(D6_EARLIER_FILE), 'slug');

    return array_values(array_intersect(D6_SLUGS, $earlier));
}

/** The rows no earlier file wrote: a fresh database seeds them from the content files, which carry these entries. */
function d6SlugsSeededOnly(): array
{
    return array_values(array_diff(D6_SLUGS, d6SlugsHeldByEarlierFile()));
}

function applyD6File(string $file, array $options = []): array
{
    $status = Artisan::call('formy:apply-template-content', ['file' => resource_path($file)] + $options);

    return [$status, Artisan::output()];
}

function d6UnchangedSummary(int $count): string
{
    return "Would update 0 template(s), unchanged {$count}, skipped 0.";
}

/** d6-check.py's digest(): sha256 of the JSON with sorted keys and no spaces, its first 16 hex digits. */
function d6Digest(mixed $value): string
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

/**
 * The text and its prose, as d6-check.py's searchable() reads a row: tags out
 * (the end of a block as a line break), entities decoded, runs of spaces
 * collapsed, so that a line which spans a tag is found too.
 */
function d6Searchable(string $raw): string
{
    $prose = preg_replace('/<(?:br|\/p|\/li|\/h\d)[^>]*>/u', "\n", $raw);
    $prose = preg_replace('/<[^>]+>/u', ' ', $prose);

    return $raw . "\n" . html_entity_decode(preg_replace('/[ \t]+/u', ' ', $prose), ENT_QUOTES | ENT_HTML5, 'UTF-8');
}

/** The ids of the anchors (`id="…"`) in a page's HTML. */
function d6AnchorIds(?string $html): array
{
    preg_match_all('/\bid="([^"]+)"/', (string) $html, $matches);

    return $matches[1];
}

it('has written the pages\' copy into the nine rows through the deploy migration', function () {
    [$status, $output] = applyD6File(D6_FILE, ['--dry-run' => true]);

    expect($status)->toBe(0)
        ->and($output)->toContain(d6UnchangedSummary(count(D6_SLUGS)));

    $rows = DB::table('templates')->whereIn('slug', D6_SLUGS)->get()->keyBy('slug');
    expect($rows->keys()->sort()->values()->all())->toBe(collect(D6_SLUGS)->sort()->values()->all());
    foreach ($rows as $row) {
        expect($row->updated_at)->toBe($row->created_at, $row->slug)
            ->and($row->creator_id)->toBeNull();
    }

    // A fresh database seeds the rows from the content files, which carry these entries; it wrote only the
    // two rows the 2026-11-15 refresh had written, and kept what it replaced: that file's copy.
    expect(d6SlugsHeldByEarlierFile())->toBe(['political-petition-form-template', 'work-log-form-template']);
    $snapshots = DB::table('template_content_snapshots')->where('source', 'content-refresh-2026-11-16')->get()->keyBy('template_id');
    $slugsById = $rows->pluck('slug', 'id');
    expect($snapshots->keys()->map(fn ($id) => $slugsById[$id])->sort()->values()->all())->toBe(d6SlugsHeldByEarlierFile());

    $earlier = collect(d6Entries(D6_EARLIER_FILE))->keyBy('slug');
    foreach (d6SlugsHeldByEarlierFile() as $slug) {
        $replaced = json_decode($snapshots[$rows[$slug]->id]->columns, true);
        expect(array_keys($replaced))->toBe(D6_PRODUCTION_CHANGES[$slug], $slug);
        foreach ($replaced as $column => $value) {
            $earlierValue = $earlier[$slug]['columns'][$column];
            expect(is_string($earlierValue) ? $value : json_decode($value, true))->toEqual($earlierValue, "{$slug}.{$column}");
        }
    }
});

it('changes nothing on a second run', function () {
    $before = DB::table('templates')->whereIn('slug', D6_SLUGS)->get(['slug', 'updated_at', ...ApplyTemplateContentCommand::COLUMNS])->keyBy('slug')->all();
    $snapshots = DB::table('template_content_snapshots')->count();

    [$status, $output] = applyD6File(D6_FILE);

    expect($status)->toBe(0)
        ->and($output)->toContain('Updated 0 template(s), unchanged ' . count(D6_SLUGS) . ', skipped 0.')
        ->and(DB::table('template_content_snapshots')->count())->toBe($snapshots)
        ->and(DB::table('templates')->whereIn('slug', D6_SLUGS)->get(['slug', 'updated_at', ...ApplyTemplateContentCommand::COLUMNS])->keyBy('slug')->all())->toEqual($before);
});

it('ships a refresh file that the form builder can load', function () {
    $entries = d6Entries();

    expect(array_column($entries, 'slug'))->toBe(D6_SLUGS);

    foreach ($entries as $entry) {
        $columns = $entry['columns'];
        $json = json_encode($columns, JSON_UNESCAPED_UNICODE);
        expect(array_keys($columns))->toBe(ApplyTemplateContentCommand::COLUMNS)
            ->and(mb_strlen($columns['name']))->toBeLessThanOrEqual(255);
        foreach (D6_RETIRED_COPY as $phrase) {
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
    foreach (d6Columns() as $slug => $columns) {
        $changed = array_values(array_filter(
            ApplyTemplateContentCommand::COLUMNS,
            fn (string $column) => d6Digest($columns->{$column}) !== D6_PRODUCTION_DIGESTS[$slug][$column],
        ));

        expect($changed)->toBe(D6_PRODUCTION_CHANGES[$slug], $slug);
    }
});

it('takes the claims out of the rows', function () {
    $entries = collect(d6Entries())->keyBy('slug')->map(fn (array $entry) => d6Searchable(json_encode($entry['columns'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)));

    foreach (D6_ROW_CLAIMS as $slug => $claims) {
        foreach ($claims as $claim) {
            expect($entries[$slug])->not->toContain($claim);
        }
    }

    // The two English rows keep their prose; only the Zapier phrase changes, as on the upstream records.
    foreach (['appointment-request-form-template', 'graduation-rsvp-guest-registration-template'] as $slug) {
        expect($entries[$slug])->toContain('through our webhook integration')
            ->and($entries[$slug])->not->toContain('Zapier');
    }

    // Photos name the plan, and signing, which every plan has, is not hedged.
    expect($entries['work-log-form-template'])->toContain('תמונות (במסלול Lite ומעלה) וחתימה הן רשות');

    // The personal trainer agreement records the payment the client agreed to; the form does not take it.
    expect($entries['personal-trainer-agreement-form-template'])->toContain('גבייה בתוך הטופס אינה זמינה כרגע ב-Formy');

    // The freelance agreement's page shows its row's description, with the link its content file has.
    expect(d6Columns()['freelance-service-agreement-form-template']->description)
        ->toBe(d6Fallback('freelance-service-agreement-form-template')->description)
        ->toContain('href="/templates/subcontractor-agreement-form-template"');

    // No row reads as an offer the API takes out of the upstream records.
    $records = collect(d6Entries())->map(fn (array $entry) => ['slug' => $entry['slug'], ...$entry['columns']])->all();
    expect(app(UpstreamClaimEdits::class)->audit($records))->toBe([]);
});

it('seeds a fresh database with the rows as the entries read', function () {
    $columns = d6Columns();

    foreach (D6_SLUGS as $slug) {
        $fallback = d6Fallback($slug);
        foreach (ApplyTemplateContentCommand::COLUMNS as $column) {
            expect(d6Digest($fallback->{$column}))->toBe(d6Digest($columns[$slug]->{$column}), "{$slug}.{$column}");
        }
    }

    // The rows no earlier file wrote are the seed's, untouched by the migration.
    [, $output] = applyD6File(D6_FILE, ['--dry-run' => true, '--only' => implode(',', d6SlugsSeededOnly())]);
    expect(d6SlugsSeededOnly())->toHaveCount(7)
        ->and($output)->toContain(d6UnchangedSummary(7));
});

it('gives form-101 and form-501 the fallbacks of the rows production has', function () {
    $rows = d6Columns(D6_OFFICIAL_FORMS_FILE);

    foreach (['form-101', 'form-501'] as $slug) {
        $fallback = d6Fallback($slug);
        foreach (['name', 'short_description', 'description', 'questions'] as $column) {
            expect(d6Digest($fallback->{$column}))->toBe(d6Digest($rows[$slug]->{$column}), "{$slug}.{$column}");
        }
    }
    expect(d6Digest(d6Fallback('form-101')->structure))->toBe(d6Digest($rows['form-101']->structure));

    // form-501's form differs only by the language the row names: its page's figures are drawn from the
    // fallback's form, and a field-for-field equal form keeps them.
    $structure = clone $rows['form-501']->structure;
    expect($structure->language)->toBe('he');
    unset($structure->language);
    expect(d6Digest(d6Fallback('form-501')->structure))->toBe(d6Digest($structure));

    // The rows are the 2026-11-12 refresh's, so this file leaves them as they are.
    [, $output] = applyD6File(D6_OFFICIAL_FORMS_FILE, ['--dry-run' => true, '--only' => 'form-101,form-501']);
    expect($output)->toContain(d6UnchangedSummary(2));
});

it('gives no field the id of an anchor on its page', function () {
    $files = app(TemplateContentFiles::class);

    foreach (d6Entries() as $entry) {
        $slug = $entry['slug'];
        $content = $files->content($slug) ?? [];
        $ids = array_column($entry['columns']['structure']['properties'], 'id');
        $anchors = array_merge(
            d6AnchorIds($entry['columns']['description']),
            d6AnchorIds($content['he']['description'] ?? null),
            d6AnchorIds($content['fallback']['description'] ?? null),
        );

        expect($files->isOwned($slug))->toBeFalse($slug)
            ->and(array_values(array_intersect($ids, $anchors)))->toBe([], $slug);
    }
});

it('serves the rows through the API as the entries read', function () {
    Http::preventStrayRequests();
    $columns = d6Columns();

    foreach (['appointment-request-form-template', 'work-log-form-template', 'freelance-service-agreement-form-template'] as $slug) {
        $served = $this->getJson(route('templates.show', $slug))->assertSuccessful()->json();
        expect($served['description'])->toBe($columns[$slug]->description, $slug)
            ->and(d6Digest(json_decode(json_encode($served['structure']))))->toBe(d6Digest($columns[$slug]->structure), $slug);
    }
});

it('gives the rows the earlier file\'s copy back when the migration is rolled back', function () {
    $migration = require database_path(D6_MIGRATION);
    $before = DB::table('templates')->whereIn('slug', D6_SLUGS)->pluck('updated_at', 'slug')->all();

    $migration->down();

    // The two rows the 2026-11-15 refresh wrote hold its copy again; the rest hold the seed's, which is this file's.
    [, $output] = applyD6File(D6_EARLIER_FILE, ['--dry-run' => true, '--only' => implode(',', d6SlugsHeldByEarlierFile())]);
    expect($output)->toContain(d6UnchangedSummary(2));
    [, $output] = applyD6File(D6_FILE, ['--dry-run' => true, '--only' => implode(',', d6SlugsSeededOnly())]);
    expect($output)->toContain(d6UnchangedSummary(7))
        ->and(DB::table('template_content_snapshots')->where('source', 'content-refresh-2026-11-16')->exists())->toBeFalse();

    $migration->up();

    [, $output] = applyD6File(D6_FILE, ['--dry-run' => true]);
    expect($output)->toContain(d6UnchangedSummary(count(D6_SLUGS)))
        ->and(DB::table('templates')->whereIn('slug', D6_SLUGS)->pluck('updated_at', 'slug')->all())->toBe($before);
});

it('keeps the earlier file\'s rollback off the rows it holds', function () {
    [$status, $output] = applyD6File(D6_EARLIER_FILE, ['--rollback' => true, '--only' => implode(',', d6SlugsHeldByEarlierFile())]);

    expect($status)->toBe(0)
        ->and($output)->toContain('Restored 0 template(s), skipped 2.');
    foreach (d6SlugsHeldByEarlierFile() as $slug) {
        expect($output)->toContain("skip {$slug}: changed since this file was applied");
    }

    [, $output] = applyD6File(D6_FILE, ['--dry-run' => true]);
    expect($output)->toContain(d6UnchangedSummary(count(D6_SLUGS)));
});

it('fails the migration when the command fails', function () {
    Artisan::shouldReceive('call')
        ->once()
        ->withArgs(fn (string $command, array $parameters) => $command === ApplyTemplateContentCommand::class
            && $parameters['file'] === resource_path(D6_FILE))
        ->andReturn(1);
    $migration = require database_path(D6_MIGRATION);

    expect(fn () => $migration->up())->toThrow(RuntimeException::class, 'formy:apply-template-content failed');
});
