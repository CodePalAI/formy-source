<?php

use App\Console\Commands\Formy\ApplyTemplateContentCommand;
use App\Service\Templates\TemplateContentFiles;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * The rows-vs-files refresh (2026_12_01_050000) brings 14 production template
 * rows in line with their content files.
 *
 * - Tier T: form-1345's description. Its security line now says that stored
 *   data is encrypted and that the traffic between the browser and Formy is
 *   (FORMY-TLS-CLAIM-SCOPE).
 * - Tier A: ten rows take their file's fallback, the text the page shows.
 * - Tier B: three agreements keep their own text and change only links that
 *   redirect or are gone.
 *
 * The entries are bound to production's ids. A fresh database seeds these
 * rows with other ids, so every entry skips there and the rows keep the text
 * they were seeded with.
 */
const ROWS_VS_FILES_FILE = 'data/forms/templates/content-refresh-2026-12-01.json';

const ROWS_VS_FILES_MIGRATION = 'migrations/2026_12_01_050000_apply_template_rows_vs_files_refresh.php';

const ROWS_VS_FILES_SOURCE = 'content-refresh-2026-12-01';

/** The refresh whose text production's form-1345 and photo-video rows hold. */
const ROWS_VS_FILES_EARLIER_FILE = 'data/forms/templates/content-refresh-2026-11-15.json';

const ROWS_VS_FILES_EARLIER_FILES = [
    'content-refresh-2026-10-16.json',
    'content-refresh-2026-11-12.json',
    'content-refresh-2026-11-15.json',
    'content-refresh-2026-11-16.json',
    'content-refresh-2026-11-21.json',
];

const ROWS_VS_FILES_OLD_PHRASE = 'מוצפנים בהעברה ובאחסון';

const ROWS_VS_FILES_NEW_PHRASE = 'מוצפנים באחסון, והתעבורה בין הדפדפן ל-Formy מוצפנת';

/** Production's id for each row, in the file's order. */
const ROWS_VS_FILES_IDS = [
    18 => 'form-1345',
    15 => 'form-101',
    39 => 'termination-letter-template',
    23 => 'game-merchandise-purchase-form-template',
    58 => 'photo-video-publication-consent-form-template',
    69 => 'event-rsvp-form-template',
    68 => 'cosmetic-treatment-health-declaration-form-template',
    66 => 'annual-activity-registration-form-template',
    57 => 'event-equipment-rental-form-template',
    55 => 'event-exhibitor-application-form-template',
    56 => 'instrument-calibration-log-form-template',
    6 => 'car-sale-agreement-form-template',
    36 => 'rental-agreement-form-template',
    11 => 'employment-agreement-form-template',
];

const ROWS_VS_FILES_COLUMNS = [
    'form-1345' => ['description'],
    'form-101' => ['description'],
    'termination-letter-template' => ['description'],
    'game-merchandise-purchase-form-template' => ['description'],
    'photo-video-publication-consent-form-template' => ['description'],
    'event-rsvp-form-template' => ['description'],
    'cosmetic-treatment-health-declaration-form-template' => ['description'],
    'annual-activity-registration-form-template' => ['description'],
    'event-equipment-rental-form-template' => ['description', 'questions'],
    'event-exhibitor-application-form-template' => ['structure'],
    'instrument-calibration-log-form-template' => ['structure'],
    'car-sale-agreement-form-template' => ['description'],
    'rental-agreement-form-template' => ['description'],
    'employment-agreement-form-template' => ['description'],
];

/** Tier A: each written column equals the content file's fallback. */
const ROWS_VS_FILES_TIER_A = [
    'form-101',
    'termination-letter-template',
    'game-merchandise-purchase-form-template',
    'photo-video-publication-consent-form-template',
    'event-rsvp-form-template',
    'cosmetic-treatment-health-declaration-form-template',
    'annual-activity-registration-form-template',
    'event-equipment-rental-form-template',
    'event-exhibitor-application-form-template',
    'instrument-calibration-log-form-template',
];

/** Their fallback description went back to the page's text in this change. */
const ROWS_VS_FILES_RESTORED_FALLBACKS = [
    'form-101',
    'termination-letter-template',
    'game-merchandise-purchase-form-template',
];

/** Tier B: production's text with only these edits, in this order, each found once. */
const ROWS_VS_FILES_TIER_B_EDITS = [
    'car-sale-agreement-form-template' => [
        ['href="/solutions/digital-signature"', 'href="/features/digital-signature"'],
    ],
    'rental-agreement-form-template' => [
        ['href="/solutions/digital-signature"', 'href="/features/digital-signature"'],
    ],
    'employment-agreement-form-template' => [
        ['ו<a href="/tools/recreation-pay-calculator">דמי הבראה</a>', 'ודמי הבראה'],
        ['href="/solutions/hr-forms-and-recruitment"', 'href="/templates/industries/human_resources_forms"'],
        ['href="/solutions/digital-signature"', 'href="/features/digital-signature"'],
        [' למדריך מקיף על עריכת חוזה עבודה אישי וסעיפיו ראו <a href="/blog/employment-contract-guide">חוזה עבודה — המדריך המלא</a>.', ''],
    ],
];

/** The links each description gains and drops. */
const ROWS_VS_FILES_LINK_CHANGES = [
    'form-1345' => [[], []],
    'form-101' => [['/templates/industries/human_resources_forms'], ['/solutions/hr-forms-and-recruitment']],
    'termination-letter-template' => [['/templates/industries/human_resources_forms'], ['/solutions/hr-forms-and-recruitment']],
    'game-merchandise-purchase-form-template' => [['/solutions/digital-forms'], ['/solutions/online-form-builder']],
    'photo-video-publication-consent-form-template' => [
        ['/templates/childcare-photo-consent-form-template'],
        ['/templates/alumni-testimonial-submission-form-template', '/templates/field-trip-permission-slip-form-template'],
    ],
    'event-rsvp-form-template' => [[], ['/templates/alumni-reunion-rsvp-and-information-form-template']],
    'cosmetic-treatment-health-declaration-form-template' => [[], ['/templates/appointment-request-form-template']],
    'annual-activity-registration-form-template' => [
        ['/solutions/event-registration', '/solutions/forms-for-schools'],
        ['/blog/online-registration-form-guide', '/templates/field-trip-permission-slip-form-template'],
    ],
    'event-equipment-rental-form-template' => [
        ['/features/calculated-fields', '/templates/employee-equipment-handover-form-template'],
        ['/templates/it-equipment-loan-request-form-template'],
    ],
    'car-sale-agreement-form-template' => [['/features/digital-signature'], ['/solutions/digital-signature']],
    'rental-agreement-form-template' => [['/features/digital-signature'], ['/solutions/digital-signature']],
    'employment-agreement-form-template' => [
        ['/features/digital-signature', '/templates/industries/human_resources_forms'],
        ['/blog/employment-contract-guide', '/solutions/digital-signature', '/solutions/hr-forms-and-recruitment', '/tools/recreation-pay-calculator'],
    ],
];

function rowsVsFilesEntries(): array
{
    return json_decode(file_get_contents(resource_path(ROWS_VS_FILES_FILE)), true, flags: JSON_THROW_ON_ERROR)['templates'];
}

/** A column as the command stores it: JSON columns read as objects, so `{}` stays `{}`. */
function rowsVsFilesStored(string $column, mixed $value): string
{
    return in_array($column, ['questions', 'structure'], true)
        ? json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR)
        : $value;
}

/** @return array<string, array<string, string>> slug => column => the value the entry writes */
function rowsVsFilesAfter(): array
{
    $after = [];
    foreach (json_decode(file_get_contents(resource_path(ROWS_VS_FILES_FILE)), false, flags: JSON_THROW_ON_ERROR)->templates as $entry) {
        foreach ($entry->columns as $column => $value) {
            $after[$entry->slug][$column] = rowsVsFilesStored($column, $value);
        }
    }

    return $after;
}

/** @return array<string, array<string, string>> slug => column => production's value, JSON columns encoded */
function rowsVsFilesBefore(): array
{
    return json_decode(file_get_contents(base_path('tests/fixtures/template-rows-vs-files-before.json')), true, flags: JSON_THROW_ON_ERROR);
}

function rowsVsFilesContentFile(string $slug): object
{
    return json_decode(file_get_contents(app(TemplateContentFiles::class)->root() . "/content/{$slug}.json"), false, flags: JSON_THROW_ON_ERROR);
}

function rowsVsFilesRun(array $options = []): string
{
    expect(Artisan::call(ApplyTemplateContentCommand::class, ['file' => resource_path(ROWS_VS_FILES_FILE)] + $options))->toBe(0);

    return Artisan::output();
}

function rowsVsFilesRows(): array
{
    return DB::table('templates')->orderBy('id')->get()->map(fn ($row) => (array) $row)->all();
}

/** The paths the site redirects (301) or answers 410 Gone for. */
function rowsVsFilesGonePaths(): array
{
    $js = file_get_contents(base_path('../client/lib/seo/indexability-contract.js'));
    $paths = [];
    foreach (['LEGACY_MARKETING_REDIRECTS = Object.freeze({', 'RETIRED_MARKETING_PAGES = freezeRetiredPages({'] as $marker) {
        $start = strpos($js, $marker);
        expect($start)->not->toBeFalse();
        preg_match_all("~^  '(/[^']*)':~m", substr($js, $start, strpos($js, "\n})", $start) - $start), $matches);
        $paths = array_merge($paths, $matches[1]);
    }

    return $paths;
}

/** @return list<string> every href and src in an HTML fragment, after checking it uses only the reviewed surface */
function rowsVsFilesLinks(string $html): array
{
    // TemplateClaimsHtmlTest's surface, plus the span and div elements and the
    // inline style and dir attributes production's rows already hold.
    $elements = explode(' ', 'h1 h2 h3 p ul ol li strong em b i br a span div table caption thead tbody tr th td figure figcaption img');
    $attributes = ['a' => ['href', 'target', 'rel'], 'th' => ['scope', 'colspan', 'rowspan'], 'td' => ['scope', 'colspan', 'rowspan'], 'img' => ['src', 'alt', 'width', 'height', 'loading', 'decoding']];
    expect(preg_match('/<(?:script|style|iframe|object|embed|svg|math|form|base|meta|link|template|noscript|textarea|title|xmp|plaintext)|<!--|<!\[cdata\[/i', $html))->toBe(0);
    $parser = new Masterminds\HTML5();
    $fragment = $parser->loadHTMLFragment($html);
    expect($parser->getErrors())->toBe([]);
    $links = [];
    $walk = function ($node) use (&$walk, &$links, $elements, $attributes) {
        expect($node)->not->toBeInstanceOf(DOMComment::class);
        if ($node instanceof DOMElement) {
            expect($elements)->toContain($node->tagName);
            foreach ($node->attributes as $attr) {
                expect(array_merge(['id', 'class', 'style', 'dir'], $attributes[$node->tagName] ?? []))->toContain($attr->name);
                if (in_array($attr->name, ['href', 'src'], true)) {
                    $url = trim(html_entity_decode($attr->value, ENT_QUOTES | ENT_HTML5), " \t\n\r\0\x0B\x7f");
                    expect(str_contains($url, '\\'))->toBeFalse()
                        ->and(preg_match($attr->name === 'src' ? '~^/(?!/)~' : '~^(?:#|/(?!/)|https://)~', $url))->toBe(1, $url);
                    $links[] = $url;
                }
            }
            if ($node->hasAttribute('target')) {
                expect($node->getAttribute('target'))->toBe('_blank')
                    ->and(explode(' ', $node->getAttribute('rel')))->toContain('noopener');
            }
        }
        foreach ($node->childNodes as $child) {
            $walk($child);
        }
    };
    $walk($fragment);

    return $links;
}

/** Gives each entry's row production's id and the text production's row holds, as a seeded row. */
function rowsVsFilesSeedBefore(): void
{
    DB::table('template_content_snapshots')->where('source', ROWS_VS_FILES_SOURCE)->delete();
    $before = rowsVsFilesBefore();
    foreach (rowsVsFilesEntries() as $entry) {
        $occupant = DB::table('templates')->where('id', $entry['id'])->first();
        if ($occupant !== null && $occupant->slug !== $entry['slug']) {
            DB::table('templates')->where('id', $entry['id'])->update(['id' => $entry['id'] + 100000]);
        }
        $row = DB::table('templates')->where('slug', $entry['slug'])->first();
        DB::table('templates')->where('slug', $entry['slug'])->update($before[$entry['slug']] + [
            'id' => $entry['id'], 'creator_id' => null, 'updated_at' => $row->created_at,
        ]);
    }
}

it('binds each entry to production\'s row and pins the before hashes to production\'s text', function () {
    $command = app(ApplyTemplateContentCommand::class);
    $before = rowsVsFilesBefore();
    $earlier = array_column(json_decode(file_get_contents(resource_path(ROWS_VS_FILES_EARLIER_FILE)), true, flags: JSON_THROW_ON_ERROR)['templates'], null, 'slug');

    expect(array_column(rowsVsFilesEntries(), 'slug', 'id'))->toBe(ROWS_VS_FILES_IDS)
        ->and(array_keys($before))->toBe(array_values(ROWS_VS_FILES_IDS));
    foreach (rowsVsFilesEntries() as $entry) {
        expect(array_keys($entry))->toBe(['id', 'slug', 'columns', 'expected_before'])
            ->and(array_keys($entry['columns']))->toBe(ROWS_VS_FILES_COLUMNS[$entry['slug']])
            ->and(array_keys($entry['expected_before']))->toBe(array_keys($entry['columns']))
            ->and(array_keys($before[$entry['slug']]))->toBe(array_keys($entry['columns']));
        foreach ($entry['expected_before'] as $column => $hash) {
            expect($command->contentHash($column, $before[$entry['slug']][$column]))->toBe($hash)
                ->and($command->contentHash($column, rowsVsFilesAfter()[$entry['slug']][$column]))->not->toBe($hash);
        }
    }

    // Production's form-1345 row holds the 2026-11-15 refresh's text, and so
    // does its photo-video row: that entry is the text the refresh wrote.
    foreach (['form-1345', 'photo-video-publication-consent-form-template'] as $slug) {
        expect($before[$slug]['description'])->toBe($earlier[$slug]['columns']['description']);
    }
    expect(rowsVsFilesEntries()[0]['expected_before']['description'])
        ->toBe('31cd93eb6ddb24e4102130ecc2260863ad0e2ca54ced7bb4e9b0cbcb76b87e95');
});

it('writes tier A rows as their content files\' fallback, the text each page shows', function () {
    $command = app(ApplyTemplateContentCommand::class);
    $files = app(TemplateContentFiles::class);
    $after = rowsVsFilesAfter();

    foreach (ROWS_VS_FILES_TIER_A as $slug) {
        $content = rowsVsFilesContentFile($slug);
        expect($files->isOwned($slug))->toBeFalse();
        foreach (ROWS_VS_FILES_COLUMNS[$slug] as $column) {
            $fallback = rowsVsFilesStored($column, $content->fallback->{$column});
            expect($command->contentHash($column, $after[$slug][$column]))->toBe($command->contentHash($column, $fallback), "{$slug}.{$column}");
            if ($column === 'description') {
                expect($after[$slug][$column])->toBe($fallback);
            }
        }
    }
    foreach (ROWS_VS_FILES_RESTORED_FALLBACKS as $slug) {
        expect($after[$slug]['description'])->toBe(rowsVsFilesContentFile($slug)->he->description);
    }
});

it('writes tier B rows as production\'s text with only the ruled link edits', function () {
    $before = rowsVsFilesBefore();
    $after = rowsVsFilesAfter();

    foreach (ROWS_VS_FILES_TIER_B_EDITS as $slug => $edits) {
        $text = $before[$slug]['description'];
        foreach ($edits as [$from, $to]) {
            expect(substr_count($text, $from))->toBe(1, "{$slug}: {$from}");
            $text = str_replace($from, $to, $text);
        }
        expect($after[$slug]['description'])->toBe($text);
    }
    expect($after['employment-agreement-form-template']['description'])
        ->toContain('החזר הוצאות ודמי הבראה (לפי ותק')
        ->not->toContain('employment-contract-guide')
        ->not->toContain('recreation-pay-calculator');
});

it('writes form-1345\'s text as content gave it, and changes only the encryption line', function () {
    $files = app(TemplateContentFiles::class);
    $after = rowsVsFilesAfter()['form-1345']['description'];
    $before = rowsVsFilesBefore()['form-1345']['description'];
    $content = $files->content('form-1345');

    // Content's text, byte for byte: 9157 characters, no trailing newline.
    expect(hash('sha256', $after))->toBe('4b801441323454fef7074233e8ff53690072718b0b4f307008c7140b7e15bf97')
        ->and(mb_strlen($after))->toBe(9157)
        ->and($files->isOwned('form-1345'))->toBeFalse()
        ->and($content['fallback']['description'])->toBe($after)
        ->and($content['he']['description'])->toBe($after);

    expect(substr_count($before, ROWS_VS_FILES_OLD_PHRASE))->toBe(1)
        ->and($after)->not->toContain(ROWS_VS_FILES_OLD_PHRASE)
        ->and(substr_count($after, ROWS_VS_FILES_NEW_PHRASE))->toBe(1)
        ->and(str_replace(ROWS_VS_FILES_NEW_PHRASE, ROWS_VS_FILES_OLD_PHRASE, $after))->toBe($before);
});

it('permits only the reviewed HTML surface, changes only the listed links and links nothing that redirects or is gone', function () {
    $gone = rowsVsFilesGonePaths();
    $files = app(TemplateContentFiles::class);
    $before = rowsVsFilesBefore();
    $after = rowsVsFilesAfter();
    foreach (['/solutions/hr-forms-and-recruitment', '/solutions/online-form-builder', '/solutions/digital-signature', '/blog/employment-contract-guide', '/tools/recreation-pay-calculator', '/templates/alumni-reunion-rsvp-and-information-form-template', '/templates/appointment-request-form-template'] as $path) {
        expect($gone)->toContain($path);
    }

    foreach (ROWS_VS_FILES_COLUMNS as $slug => $columns) {
        foreach ($columns as $column) {
            if ($column !== 'description') {
                // Structure and questions keep the markup they had, and link nothing.
                foreach ([$before[$slug][$column], $after[$slug][$column]] as $json) {
                    expect(preg_match('/<(?:script|style|iframe|object|embed|svg|math|form|base|meta|link|template|noscript|textarea|title|xmp|plaintext)|<!--|<!\[cdata\[|href|src=|javascript:/i', $json))->toBe(0);
                }
                expect(substr_count($after[$slug][$column], '<'))->toBe(substr_count($before[$slug][$column], '<'));

                continue;
            }
            $old = rowsVsFilesLinks($before[$slug][$column]);
            $new = rowsVsFilesLinks($after[$slug][$column]);
            // No inline style is added, and none loads anything.
            preg_match_all('/\\sstyle="([^"]*)"/', $before[$slug][$column], $oldStyles);
            preg_match_all('/\\sstyle="([^"]*)"/', $after[$slug][$column], $newStyles);
            expect(array_diff($newStyles[1], $oldStyles[1]))->toBe([], $slug);
            foreach ($newStyles[1] as $style) {
                expect(preg_match('/^[a-z0-9#:;.,%\\s-]+$/i', $style))->toBe(1, "{$slug}: {$style}");
            }
            [$added, $dropped] = ROWS_VS_FILES_LINK_CHANGES[$slug];
            $sorted = function (array $paths): array {
                $paths = array_values(array_unique($paths));
                sort($paths);

                return $paths;
            };
            expect($sorted(array_diff($new, $old)))->toBe($added, $slug)
                ->and($sorted(array_diff($old, $new)))->toBe($dropped, $slug);
            if ($slug === 'form-1345') {
                expect($new)->toBe($old);
            }
            foreach ($new as $url) {
                $path = parse_url($url, PHP_URL_PATH);
                if (! str_starts_with($url, '/') || $path === null) {
                    continue;
                }
                expect($gone)->not->toContain(rtrim($path, '/'), "{$slug} links {$url}");
                if (preg_match('~^/templates/([^/]+)$~', $path, $match) === 1) {
                    // A template page, or one of the hubs beside [slug].vue.
                    expect($files->content($match[1]) !== null || is_file(base_path("../client/pages/templates/{$match[1]}.vue")))->toBeTrue("{$slug} links {$url}");
                }
            }
        }
    }
});

it('skips every entry on a fresh database, whose rows have other ids', function () {
    $output = rowsVsFilesRun(['--dry-run' => true]);

    foreach (rowsVsFilesEntries() as $entry) {
        $row = DB::table('templates')->where('slug', $entry['slug'])->first();
        expect($row)->not->toBeNull($entry['slug'])
            ->and((int) $row->id)->not->toBe($entry['id'])
            ->and($output)->toContain("skip {$entry['slug']}: identity mismatch expected id {$entry['id']}, found id {$row->id}");
    }
    expect($output)->toContain('Would update 0 template(s), unchanged 0, skipped 14.')
        ->and(DB::table('template_content_snapshots')->where('source', ROWS_VS_FILES_SOURCE)->exists())->toBeFalse();

    // form-1345's fresh row holds the text production's row does.
    expect(app(ApplyTemplateContentCommand::class)->contentHash('description', DB::table('templates')->where('slug', 'form-1345')->value('description')))
        ->toBe(rowsVsFilesEntries()[0]['expected_before']['description']);
});

it('dry runs under the same guards without changing any template bytes or snapshots', function () {
    rowsVsFilesSeedBefore();
    $before = rowsVsFilesRows();
    $snapshots = DB::table('template_content_snapshots')->orderBy('id')->get()->toJson();

    expect(rowsVsFilesRun(['--dry-run' => true]))->toContain('Would update 14 template(s), unchanged 0, skipped 0.')
        ->and(rowsVsFilesRows())->toBe($before)
        ->and(DB::table('template_content_snapshots')->orderBy('id')->get()->toJson())->toBe($snapshots);
});

it('writes only the listed columns of production\'s rows, keeps their timestamps and is idempotent', function () {
    rowsVsFilesSeedBefore();
    $before = rowsVsFilesRows();
    $forms = DB::table('forms')->orderBy('id')->get()->toJson();
    $command = app(ApplyTemplateContentCommand::class);
    $after = rowsVsFilesAfter();
    Log::spy();

    (require database_path(ROWS_VS_FILES_MIGRATION))->up();

    Log::shouldHaveReceived('info')->with('Template content refresh: Updated 14 template(s), unchanged 0, skipped 0.')->once();
    foreach (rowsVsFilesRows() as $index => $row) {
        $slug = ROWS_VS_FILES_IDS[$row['id']] ?? null;
        if ($slug === null) {
            expect($row)->toBe($before[$index]);

            continue;
        }
        expect($row['slug'])->toBe($slug);
        $written = array_flip(ROWS_VS_FILES_COLUMNS[$slug]);
        foreach ($written as $column => $_) {
            expect($command->contentHash($column, $row[$column]))->toBe($command->contentHash($column, $after[$slug][$column]), "{$slug}.{$column}");
        }
        expect(array_diff_key($row, $written))->toBe(array_diff_key($before[$index], $written));
    }
    foreach (ROWS_VS_FILES_IDS as $id => $slug) {
        $snapshot = DB::table('template_content_snapshots')->where('source', ROWS_VS_FILES_SOURCE)->where('template_id', $id)->sole();
        expect($snapshot->slug)->toBe($slug)
            ->and(json_decode($snapshot->columns, true))->toBe(rowsVsFilesBefore()[$slug]);
    }
    expect(DB::table('template_content_snapshots')->where('source', ROWS_VS_FILES_SOURCE)->count())->toBe(14)
        ->and(DB::table('forms')->orderBy('id')->get()->toJson())->toBe($forms);

    expect(rowsVsFilesRun())->toContain('Updated 0 template(s), unchanged 14, skipped 0.')
        ->and(DB::table('template_content_snapshots')->where('source', ROWS_VS_FILES_SOURCE)->count())->toBe(14);

    (require database_path(ROWS_VS_FILES_MIGRATION))->down();
    expect(rowsVsFilesRows())->toBe($before);
});

it('provides an unwired guarded forward rollback fixture that preserves newer edits', function () {
    $file = base_path('tests/fixtures/template-rows-vs-files-forward-rollback.json');
    $fixture = json_decode(file_get_contents($file), true, flags: JSON_THROW_ON_ERROR)['templates'];
    $command = app(ApplyTemplateContentCommand::class);
    expect(array_column($fixture, 'slug', 'id'))->toBe(ROWS_VS_FILES_IDS);
    foreach (json_decode(file_get_contents($file), false, flags: JSON_THROW_ON_ERROR)->templates as $entry) {
        foreach ($entry->columns as $column => $value) {
            expect(rowsVsFilesStored($column, $value))->toBe(rowsVsFilesBefore()[$entry->slug][$column])
                ->and($entry->expected_before->{$column})->toBe($command->contentHash($column, rowsVsFilesAfter()[$entry->slug][$column]));
        }
    }

    rowsVsFilesSeedBefore();
    $before = rowsVsFilesRows();
    rowsVsFilesRun();

    expect(Artisan::call(ApplyTemplateContentCommand::class, ['file' => $file, '--dry-run' => true]))->toBe(0)
        ->and(Artisan::output())->toContain('Would update 14 template(s), unchanged 0, skipped 0.');

    DB::table('templates')->where('id', 18)->update(['description' => 'newer edit']);
    expect(Artisan::call(ApplyTemplateContentCommand::class, ['file' => $file]))->toBe(0)
        ->and(Artisan::output())->toContain('Updated 13 template(s), unchanged 0, skipped 1.')
        ->toContain('skip form-1345: description hash mismatch');
    expect(DB::table('templates')->where('id', 18)->value('description'))->toBe('newer edit');

    DB::table('templates')->where('id', 18)->update(['description' => rowsVsFilesAfter()['form-1345']['description']]);
    expect(Artisan::call(ApplyTemplateContentCommand::class, ['file' => $file]))->toBe(0)
        ->and(Artisan::output())->toContain('Updated 1 template(s), unchanged 13, skipped 0.');
    expect(rowsVsFilesRows())->toBe($before)
        ->and(DB::table('template_content_snapshots')->where('source', 'template-rows-vs-files-forward-rollback')->count())->toBe(14);
});

it('skips a row on a before mismatch, another identity, a user\'s template or an edited row', function () {
    $cases = [
        'description hash mismatch' => fn () => DB::table('templates')->where('id', 18)->update(['description' => 'concurrent edit']),
        'identity mismatch expected id 18, found id 200018' => fn () => DB::table('templates')->where('id', 18)->update(['id' => 200018]),
        'owned by a user' => fn () => DB::table('templates')->where('id', 18)->update(['creator_id' => 987654]),
        'edited after seeding' => fn () => DB::table('templates')->where('id', 18)->update(['updated_at' => '2026-11-28 12:00:00']),
    ];
    foreach ($cases as $reason => $change) {
        rowsVsFilesSeedBefore();
        $change();
        $row = (array) DB::table('templates')->where('slug', 'form-1345')->first();
        expect(rowsVsFilesRun())->toContain('Updated 13 template(s), unchanged 0, skipped 1.')
            ->toContain("skip form-1345: {$reason}");
        expect((array) DB::table('templates')->where('slug', 'form-1345')->first())->toBe($row)
            ->and(DB::table('template_content_snapshots')->where('source', ROWS_VS_FILES_SOURCE)->where('slug', 'form-1345')->exists())->toBeFalse();
    }

    // A JSON column is guarded the same way.
    rowsVsFilesSeedBefore();
    DB::table('templates')->where('id', 55)->update(['structure' => '{"edited":true}']);
    expect(rowsVsFilesRun())->toContain('skip event-exhibitor-application-form-template: structure hash mismatch')
        ->and(DB::table('templates')->where('id', 55)->value('structure'))->toBe('{"edited":true}');
});

it('rechecks the guards inside the locked writer, and never rolls back an edited row', function () {
    rowsVsFilesSeedBefore();
    $write = new ReflectionMethod(ApplyTemplateContentCommand::class, 'write');
    $command = app(ApplyTemplateContentCommand::class);
    $entry = rowsVsFilesEntries()[0];
    DB::table('templates')->where('id', 18)->update(['description' => 'concurrent edit']);

    expect($write->invoke($command, 18, $entry, 'locked-rows-vs-files-test'))
        ->toBe('description hash mismatch expected ' . substr($entry['expected_before']['description'], 0, 12)
            . ', found ' . substr($command->contentHash('description', 'concurrent edit'), 0, 12))
        ->and(DB::table('template_content_snapshots')->where('source', 'locked-rows-vs-files-test')->count())->toBe(0);

    rowsVsFilesSeedBefore();
    rowsVsFilesRun();
    DB::table('templates')->where('id', 18)->update(['description' => 'later edit']);
    expect(rowsVsFilesRun(['--rollback' => true]))->toContain('skip form-1345: changed since this file was applied')
        ->toContain('Restored 13 template(s)');
    expect(DB::table('templates')->where('id', 18)->value('description'))->toBe('later edit');
});

it('keeps the earlier files\' rollbacks off the rows it wrote', function () {
    rowsVsFilesSeedBefore();
    rowsVsFilesRun();
    $before = rowsVsFilesRows();
    $checked = 0;

    foreach (ROWS_VS_FILES_EARLIER_FILES as $file) {
        $path = resource_path('data/forms/templates/' . $file);
        $slugs = array_column(json_decode(file_get_contents($path), true, flags: JSON_THROW_ON_ERROR)['templates'], 'slug');
        foreach (ROWS_VS_FILES_IDS as $id => $slug) {
            if (! in_array($slug, $slugs, true)) {
                continue;
            }
            DB::table('template_content_snapshots')->insert([
                'template_id' => $id,
                'slug' => $slug,
                'source' => pathinfo($file, PATHINFO_FILENAME),
                'columns' => json_encode(['description' => 'older snapshot']),
                'created_at' => now(),
            ]);
            expect(Artisan::call(ApplyTemplateContentCommand::class, ['file' => $path, '--rollback' => true, '--only' => $slug]))->toBe(0)
                ->and(Artisan::output())->toContain("skip {$slug}: ");
            $checked++;
        }
    }
    expect($checked)->toBeGreaterThanOrEqual(8)
        ->and(rowsVsFilesRows())->toBe($before);
});

it('fails the migration when the command fails, and logs its output', function () {
    Artisan::shouldReceive('call')
        ->once()
        ->withArgs(fn (string $command, array $parameters) => $command === ApplyTemplateContentCommand::class
            && $parameters['file'] === resource_path(ROWS_VS_FILES_FILE))
        ->andReturnUsing(function ($command, $parameters, $output) {
            $output->writeln(['first', 'second']);

            return 1;
        });
    Log::spy();

    expect(fn () => (require database_path(ROWS_VS_FILES_MIGRATION))->up())->toThrow(RuntimeException::class, 'formy:apply-template-content failed');
    Log::shouldHaveReceived('info')->with('Template content refresh: first')->once();
    Log::shouldHaveReceived('info')->with('Template content refresh: second')->once();
});

it('serves the written columns from the API', function () {
    Http::fake();
    rowsVsFilesSeedBefore();
    rowsVsFilesRun();
    $command = app(ApplyTemplateContentCommand::class);
    $after = rowsVsFilesAfter();

    foreach (ROWS_VS_FILES_IDS as $id => $slug) {
        $response = json_decode($this->getJson(route('templates.show', $slug))->assertOk()->getContent(), false, flags: JSON_THROW_ON_ERROR);
        expect($response->id)->toBe($id);
        foreach (ROWS_VS_FILES_COLUMNS[$slug] as $column) {
            expect($command->contentHash($column, rowsVsFilesStored($column, $response->{$column})))->toBe($command->contentHash($column, $after[$slug][$column]), "{$slug}.{$column}");
        }
    }
    expect($after['form-1345']['description'])->not->toContain(ROWS_VS_FILES_OLD_PHRASE);
});
