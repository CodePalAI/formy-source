<?php

use App\Console\Commands\Formy\ApplyTemplateContentCommand;
use App\Service\Templates\TemplateContentFiles;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

/**
 * The bylaws rows refresh (2026_12_01_060000) gives the house-committee
 * election and residents meeting protocol rows (ids 7 and 37) their content
 * files' fallback: the copy rewritten to the standard bylaws on 2026-11-05,
 * which the pages and the create flow already read. Production's rows still
 * hold the copy they were seeded with on 2026-08-21.
 *
 * The entries are bound to production's ids. A fresh database seeds these
 * rows with other ids, so both entries skip there.
 */
const BYLAWS_ROWS_FILE = 'data/forms/templates/content-refresh-2026-12-01-bylaws.json';

const BYLAWS_ROWS_MIGRATION = 'migrations/2026_12_01_060000_apply_template_bylaws_rows_refresh.php';

const BYLAWS_ROWS_SOURCE = 'content-refresh-2026-12-01-bylaws';

const BYLAWS_ROWS_IDS = [
    7 => 'committee-election-protocol-form-template',
    37 => 'residents-meeting-protocol-form-template',
];

const BYLAWS_ROWS_COLUMNS = ['short_description', 'description', 'questions', 'structure'];

/** Every refresh file before this one. None of them writes these two rows. */
const BYLAWS_ROWS_EARLIER_FILES = [
    'content-hotfix-2026-10-14.json',
    'content-refresh-2026-10-16.json',
    'content-refresh-2026-11-12.json',
    'content-refresh-2026-11-15.json',
    'content-refresh-2026-11-16.json',
    'content-refresh-2026-11-21.json',
    'content-refresh-2026-12-01.json',
];

function bylawsRowsEntries(): array
{
    return json_decode(file_get_contents(resource_path(BYLAWS_ROWS_FILE)), true, flags: JSON_THROW_ON_ERROR)['templates'];
}

/** A column as the command stores it: JSON columns read as objects, so `{}` stays `{}`. */
function bylawsRowsStored(string $column, mixed $value): string
{
    return in_array($column, ['questions', 'structure'], true)
        ? json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR)
        : $value;
}

/** @return array<string, array<string, string>> slug => column => the value the entry writes */
function bylawsRowsAfter(): array
{
    $after = [];
    foreach (json_decode(file_get_contents(resource_path(BYLAWS_ROWS_FILE)), false, flags: JSON_THROW_ON_ERROR)->templates as $entry) {
        foreach ($entry->columns as $column => $value) {
            $after[$entry->slug][$column] = bylawsRowsStored($column, $value);
        }
    }

    return $after;
}

/** @return array<string, array<string, string>> slug => column => production's value, JSON columns encoded */
function bylawsRowsBefore(): array
{
    return json_decode(file_get_contents(base_path('tests/fixtures/template-bylaws-rows-before.json')), true, flags: JSON_THROW_ON_ERROR);
}

function bylawsRowsRun(array $options = []): string
{
    expect(Artisan::call(ApplyTemplateContentCommand::class, ['file' => resource_path(BYLAWS_ROWS_FILE)] + $options))->toBe(0);

    return Artisan::output();
}

function bylawsRowsRows(): array
{
    return DB::table('templates')->orderBy('id')->get()->map(fn ($row) => (array) $row)->all();
}

/** Gives each entry's row production's id and the text production's row holds, as a seeded row. */
function bylawsRowsSeedBefore(): void
{
    DB::table('template_content_snapshots')->where('source', BYLAWS_ROWS_SOURCE)->delete();
    $before = bylawsRowsBefore();
    foreach (bylawsRowsEntries() as $entry) {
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
    $before = bylawsRowsBefore();

    expect(array_column(bylawsRowsEntries(), 'slug', 'id'))->toBe(BYLAWS_ROWS_IDS)
        ->and(array_keys($before))->toBe(array_values(BYLAWS_ROWS_IDS));
    foreach (bylawsRowsEntries() as $entry) {
        expect(array_keys($entry))->toBe(['id', 'slug', 'columns', 'expected_before'])
            ->and(array_keys($entry['columns']))->toBe(BYLAWS_ROWS_COLUMNS)
            ->and(array_keys($entry['expected_before']))->toBe(BYLAWS_ROWS_COLUMNS)
            ->and(array_keys($before[$entry['slug']]))->toBe(BYLAWS_ROWS_COLUMNS);
        foreach ($entry['expected_before'] as $column => $hash) {
            expect($command->contentHash($column, $before[$entry['slug']][$column]))->toBe($hash)
                ->and($command->contentHash($column, bylawsRowsAfter()[$entry['slug']][$column]))->not->toBe($hash);
        }
    }
    // Production's rows, read by public GET on 2026-11-29.
    expect(array_column(bylawsRowsEntries(), 'expected_before', 'id'))->toBe([
        7 => [
            'short_description' => '62919a055973454bf291ceddf0388ac393ccbf5d5d569817244dc53727f83d2a',
            'description' => '5afee408248673915c02aebdc9b19040a0cc220afe186ea0db4ce63fcfb22caa',
            'questions' => 'ce44dc708868817dac866e057db6669b76255d1149896dd338bc7720d133c15b',
            'structure' => '1f249da6ed4e778922154703811f30935378e6a196f9f8c20d3bfc067378e40c',
        ],
        37 => [
            'short_description' => '5d2b54eab0caf0e8014764b279864dc3e0d786205cb619f191e3a710ff0937ac',
            'description' => 'c33bc8e673dd4a750a84790ff56680338db3a92f7f334305621b9cab23de18be',
            'questions' => 'bf4c06e3b5adfccebf35d5daa8dae2eb12c71df8e99ea57047016e4ac4e5a3da',
            'structure' => '2011a85032147bc291cca855dbf431cbb75902a24c93956c93cf039df25a34ed',
        ],
    ]);
});

it('writes each row as its content file\'s fallback, the copy the page and the create flow read', function () {
    $command = app(ApplyTemplateContentCommand::class);
    $files = app(TemplateContentFiles::class);
    $after = bylawsRowsAfter();
    $before = bylawsRowsBefore();

    foreach (BYLAWS_ROWS_IDS as $slug) {
        $content = json_decode(file_get_contents($files->root() . "/content/{$slug}.json"), false, flags: JSON_THROW_ON_ERROR);
        foreach (BYLAWS_ROWS_COLUMNS as $column) {
            expect($command->contentHash($column, $after[$slug][$column]))
                ->toBe($command->contentHash($column, bylawsRowsStored($column, $content->fallback->{$column})), "{$slug}.{$column}");
        }
        // The name is unchanged, so it is not written.
        expect($content->fallback->name)->toBe(DB::table('templates')->where('slug', $slug)->value('name'));

        // The seeded copy promised acceptance by banks and authorities; the
        // rewrite follows the standard bylaws and says it is not legal advice.
        expect($after[$slug]['description'])->toContain('standard bylaws in the schedule to the Land Law, 1969')
            ->toContain('is not legal advice');
        foreach (BYLAWS_ROWS_COLUMNS as $column) {
            expect($after[$slug][$column])->not->toContain('bank');
        }
        // The rewrite adds fields, and the chair's and secretary's signatures.
        $old = json_decode($before[$slug]['structure'], true, flags: JSON_THROW_ON_ERROR);
        $new = json_decode($after[$slug]['structure'], true, flags: JSON_THROW_ON_ERROR);
        expect(count($new['properties']))->toBeGreaterThan(count($old['properties']))
            ->and(count(array_filter($new['properties'], fn ($field) => $field['type'] === 'signature')))->toBe(2)
            ->and(count(json_decode($after[$slug]['questions'], true, flags: JSON_THROW_ON_ERROR)))
            ->toBeGreaterThan(count(json_decode($before[$slug]['questions'], true, flags: JSON_THROW_ON_ERROR)));
        // Only pdf_settings joins the form's settings; the rest keep their keys.
        expect(array_values(array_diff(array_keys($new), array_keys($old))))->toBe(['pdf_settings'])
            ->and(array_diff(array_keys($old), array_keys($new)))->toBe([])
            ->and($new['pdf_settings'])->toBe(['enabled' => true, 'show_on_thank_you' => true])
            ->and(array_diff_key($new, array_flip(['properties', 'pdf_settings', 'description', 'submitted_text'])))
            ->toBe(array_diff_key($old, array_flip(['properties', 'pdf_settings', 'description', 'submitted_text'])));
    }
    expect(bylawsRowsBefore()['committee-election-protocol-form-template']['short_description'])
        ->toContain('the bank and authorities accept');
});

it('permits only headings and paragraphs, and links and loads nothing', function () {
    foreach ([bylawsRowsBefore(), bylawsRowsAfter()] as $side) {
        foreach (BYLAWS_ROWS_IDS as $slug) {
            foreach (BYLAWS_ROWS_COLUMNS as $column) {
                expect(preg_match('/<(?:script|style|iframe|object|embed|svg|math|form|base|meta|link|template|noscript|textarea|title|xmp|plaintext|a\b|img)|<!--|<!\[cdata\[|href|src=|javascript:|\son[a-z]+=/i', $side[$slug][$column]))
                    ->toBe(0, "{$slug}.{$column}");
            }
        }
    }
    foreach (bylawsRowsAfter() as $slug => $columns) {
        preg_match_all('~</?([a-z0-9]+)([^>]*)>~i', $columns['description'], $tags, PREG_SET_ORDER);
        expect($tags)->not->toBe([]);
        foreach ($tags as [, $tag, $attributes]) {
            expect(['h1', 'p'])->toContain(strtolower($tag))
                ->and(trim($attributes))->toBe('', $slug);
        }
        expect($columns['short_description'])->not->toContain('<');
    }
});

it('skips both entries on a fresh database, whose rows have other ids', function () {
    $output = bylawsRowsRun(['--dry-run' => true]);

    foreach (bylawsRowsEntries() as $entry) {
        $row = DB::table('templates')->where('slug', $entry['slug'])->first();
        expect($row)->not->toBeNull($entry['slug'])
            ->and((int) $row->id)->not->toBe($entry['id'])
            ->and($output)->toContain("skip {$entry['slug']}: identity mismatch expected id {$entry['id']}, found id {$row->id}");
    }
    expect($output)->toContain('Would update 0 template(s), unchanged 0, skipped 2.')
        ->and(DB::table('template_content_snapshots')->where('source', BYLAWS_ROWS_SOURCE)->exists())->toBeFalse();
});

it('dry runs under the same guards without changing any template bytes or snapshots', function () {
    bylawsRowsSeedBefore();
    $before = bylawsRowsRows();
    $snapshots = DB::table('template_content_snapshots')->orderBy('id')->get()->toJson();

    expect(bylawsRowsRun(['--dry-run' => true]))->toContain('Would update 2 template(s), unchanged 0, skipped 0.')
        ->and(bylawsRowsRows())->toBe($before)
        ->and(DB::table('template_content_snapshots')->orderBy('id')->get()->toJson())->toBe($snapshots);
});

it('writes only the listed columns of production\'s rows, keeps their timestamps and is idempotent', function () {
    bylawsRowsSeedBefore();
    $before = bylawsRowsRows();
    $forms = DB::table('forms')->orderBy('id')->get()->toJson();
    $command = app(ApplyTemplateContentCommand::class);
    $after = bylawsRowsAfter();
    Log::spy();

    (require database_path(BYLAWS_ROWS_MIGRATION))->up();

    Log::shouldHaveReceived('info')->with('Template content refresh: Updated 2 template(s), unchanged 0, skipped 0.')->once();
    foreach (bylawsRowsRows() as $index => $row) {
        $slug = BYLAWS_ROWS_IDS[$row['id']] ?? null;
        if ($slug === null) {
            expect($row)->toBe($before[$index]);

            continue;
        }
        expect($row['slug'])->toBe($slug);
        $written = array_flip(BYLAWS_ROWS_COLUMNS);
        foreach ($written as $column => $_) {
            expect($command->contentHash($column, $row[$column]))->toBe($command->contentHash($column, $after[$slug][$column]), "{$slug}.{$column}");
        }
        expect(array_diff_key($row, $written))->toBe(array_diff_key($before[$index], $written));
    }
    foreach (BYLAWS_ROWS_IDS as $id => $slug) {
        $snapshot = DB::table('template_content_snapshots')->where('source', BYLAWS_ROWS_SOURCE)->where('template_id', $id)->sole();
        $stored = json_decode($snapshot->columns, true);
        $expected = bylawsRowsBefore()[$slug];
        ksort($stored);
        ksort($expected);
        expect($snapshot->slug)->toBe($slug)
            ->and($stored)->toBe($expected);
    }
    expect(DB::table('template_content_snapshots')->where('source', BYLAWS_ROWS_SOURCE)->count())->toBe(2)
        ->and(DB::table('forms')->orderBy('id')->get()->toJson())->toBe($forms);

    expect(bylawsRowsRun())->toContain('Updated 0 template(s), unchanged 2, skipped 0.')
        ->and(DB::table('template_content_snapshots')->where('source', BYLAWS_ROWS_SOURCE)->count())->toBe(2);

    (require database_path(BYLAWS_ROWS_MIGRATION))->down();
    expect(bylawsRowsRows())->toBe($before);
});

it('provides an unwired guarded forward rollback fixture that preserves newer edits', function () {
    $file = base_path('tests/fixtures/template-bylaws-rows-forward-rollback.json');
    $fixture = json_decode(file_get_contents($file), true, flags: JSON_THROW_ON_ERROR)['templates'];
    $command = app(ApplyTemplateContentCommand::class);
    expect(array_column($fixture, 'slug', 'id'))->toBe(BYLAWS_ROWS_IDS);
    foreach (json_decode(file_get_contents($file), false, flags: JSON_THROW_ON_ERROR)->templates as $entry) {
        foreach ($entry->columns as $column => $value) {
            expect(bylawsRowsStored($column, $value))->toBe(bylawsRowsBefore()[$entry->slug][$column])
                ->and($entry->expected_before->{$column})->toBe($command->contentHash($column, bylawsRowsAfter()[$entry->slug][$column]));
        }
    }

    bylawsRowsSeedBefore();
    $before = bylawsRowsRows();
    bylawsRowsRun();

    expect(Artisan::call(ApplyTemplateContentCommand::class, ['file' => $file, '--dry-run' => true]))->toBe(0)
        ->and(Artisan::output())->toContain('Would update 2 template(s), unchanged 0, skipped 0.');

    DB::table('templates')->where('id', 37)->update(['structure' => '{"edited":true}']);
    expect(Artisan::call(ApplyTemplateContentCommand::class, ['file' => $file]))->toBe(0)
        ->and(Artisan::output())->toContain('Updated 1 template(s), unchanged 0, skipped 1.')
        ->toContain('skip residents-meeting-protocol-form-template: structure hash mismatch');
    expect(DB::table('templates')->where('id', 37)->value('structure'))->toBe('{"edited":true}');

    DB::table('templates')->where('id', 37)->update(['structure' => bylawsRowsAfter()['residents-meeting-protocol-form-template']['structure']]);
    expect(Artisan::call(ApplyTemplateContentCommand::class, ['file' => $file]))->toBe(0)
        ->and(Artisan::output())->toContain('Updated 1 template(s), unchanged 1, skipped 0.');
    expect(bylawsRowsRows())->toBe($before)
        ->and(DB::table('template_content_snapshots')->where('source', 'template-bylaws-rows-forward-rollback')->count())->toBe(2);
});

it('skips a row on a before mismatch, another identity, a user\'s template or an edited row', function () {
    $cases = [
        'short_description hash mismatch' => fn () => DB::table('templates')->where('id', 7)->update(['short_description' => 'concurrent edit']),
        'questions hash mismatch' => fn () => DB::table('templates')->where('id', 7)->update(['questions' => '[]']),
        'identity mismatch expected id 7, found id 200007' => fn () => DB::table('templates')->where('id', 7)->update(['id' => 200007]),
        'owned by a user' => fn () => DB::table('templates')->where('id', 7)->update(['creator_id' => 987654]),
        'edited after seeding' => fn () => DB::table('templates')->where('id', 7)->update(['updated_at' => '2026-11-28 12:00:00']),
    ];
    foreach ($cases as $reason => $change) {
        bylawsRowsSeedBefore();
        $change();
        $row = (array) DB::table('templates')->where('slug', 'committee-election-protocol-form-template')->first();
        expect(bylawsRowsRun())->toContain('Updated 1 template(s), unchanged 0, skipped 1.')
            ->toContain("skip committee-election-protocol-form-template: {$reason}");
        expect((array) DB::table('templates')->where('slug', 'committee-election-protocol-form-template')->first())->toBe($row)
            ->and(DB::table('template_content_snapshots')->where('source', BYLAWS_ROWS_SOURCE)->where('slug', 'committee-election-protocol-form-template')->exists())->toBeFalse();
    }
});

it('rechecks the guards inside the locked writer, and never rolls back an edited row', function () {
    bylawsRowsSeedBefore();
    $write = new ReflectionMethod(ApplyTemplateContentCommand::class, 'write');
    $command = app(ApplyTemplateContentCommand::class);
    $entry = bylawsRowsEntries()[1];
    DB::table('templates')->where('id', 37)->update(['description' => 'concurrent edit']);

    expect($write->invoke($command, 37, $entry, 'locked-bylaws-rows-test'))
        ->toBe('description hash mismatch expected ' . substr($entry['expected_before']['description'], 0, 12)
            . ', found ' . substr($command->contentHash('description', 'concurrent edit'), 0, 12))
        ->and(DB::table('template_content_snapshots')->where('source', 'locked-bylaws-rows-test')->count())->toBe(0);

    bylawsRowsSeedBefore();
    bylawsRowsRun();
    DB::table('templates')->where('id', 37)->update(['description' => 'later edit']);
    expect(bylawsRowsRun(['--rollback' => true]))->toContain('skip residents-meeting-protocol-form-template: changed since this file was applied')
        ->toContain('Restored 1 template(s)');
    expect(DB::table('templates')->where('id', 37)->value('description'))->toBe('later edit');
});

it('is the only refresh that writes these rows, so no earlier rollback reaches them', function () {
    $files = array_map('basename', glob(resource_path('data/forms/templates/content-*.json')));
    expect(array_values(array_diff($files, [basename(BYLAWS_ROWS_FILE)])))->toBe(BYLAWS_ROWS_EARLIER_FILES);
    foreach (BYLAWS_ROWS_EARLIER_FILES as $file) {
        $entries = json_decode(file_get_contents(resource_path('data/forms/templates/' . $file)), true, flags: JSON_THROW_ON_ERROR)['templates'];
        expect(array_intersect(array_column($entries, 'slug'), BYLAWS_ROWS_IDS))->toBe([], $file)
            ->and(array_intersect(array_filter(array_column($entries, 'id')), array_keys(BYLAWS_ROWS_IDS)))->toBe([], $file);
    }
});

it('fails the migration when the command fails, and logs its output', function () {
    Artisan::shouldReceive('call')
        ->once()
        ->withArgs(fn (string $command, array $parameters) => $command === ApplyTemplateContentCommand::class
            && $parameters['file'] === resource_path(BYLAWS_ROWS_FILE))
        ->andReturnUsing(function ($command, $parameters, $output) {
            $output->writeln(['first', 'second']);

            return 1;
        });
    Log::spy();

    expect(fn () => (require database_path(BYLAWS_ROWS_MIGRATION))->up())->toThrow(RuntimeException::class, 'formy:apply-template-content failed');
    Log::shouldHaveReceived('info')->with('Template content refresh: first')->once();
    Log::shouldHaveReceived('info')->with('Template content refresh: second')->once();
});

it('serves the written columns from the API', function () {
    Http::fake();
    bylawsRowsSeedBefore();
    bylawsRowsRun();
    $command = app(ApplyTemplateContentCommand::class);
    $after = bylawsRowsAfter();

    foreach (BYLAWS_ROWS_IDS as $id => $slug) {
        $response = json_decode($this->getJson(route('templates.show', $slug))->assertOk()->getContent(), false, flags: JSON_THROW_ON_ERROR);
        expect($response->id)->toBe($id);
        foreach (BYLAWS_ROWS_COLUMNS as $column) {
            expect($command->contentHash($column, bylawsRowsStored($column, $response->{$column})))->toBe($command->contentHash($column, $after[$slug][$column]), "{$slug}.{$column}");
        }
    }
});
