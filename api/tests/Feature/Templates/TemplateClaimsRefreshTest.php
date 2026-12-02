<?php

use App\Console\Commands\Formy\ApplyTemplateContentCommand;
use App\Service\Templates\TemplateContentFiles;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

const CLAIMS_FILE = 'data/forms/templates/content-refresh-2026-11-21.json';
const CLAIMS_MIGRATION = 'migrations/2026_11_21_050000_apply_template_claims_refresh.php';

function claimsEntries(): array
{
    return json_decode(file_get_contents(resource_path(CLAIMS_FILE)), true, flags: JSON_THROW_ON_ERROR)['templates'];
}

function claimsBefore(): array
{
    return json_decode(file_get_contents(base_path('tests/fixtures/template-claims-before.json')), true, flags: JSON_THROW_ON_ERROR);
}

function claimsRun(array $options = []): string
{
    expect(Artisan::call(ApplyTemplateContentCommand::class, ['file' => resource_path(CLAIMS_FILE)] + $options))->toBe(0);

    return Artisan::output();
}

function claimsSnapshot(): array
{
    return DB::table('templates')->orderBy('id')->get()->map(fn ($row) => (array) $row)->all();
}

function claimsSeedBefore(): void
{
    DB::table('template_content_snapshots')->where('source', 'content-refresh-2026-11-21')->delete();
    $before = claimsBefore();
    foreach (claimsEntries() as $entry) {
        $occupant = DB::table('templates')->where('id', $entry['id'])->first();
        if ($occupant !== null && $occupant->slug !== $entry['slug']) {
            DB::table('templates')->where('id', $entry['id'])->update(['id' => $entry['id'] + 100000]);
        }
        $values = $before[$entry['slug']];
        foreach ($values as $column => &$value) {
            if (is_array($value)) {
                $value = json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
            }
        }
        unset($value);
        $row = DB::table('templates')->where('slug', $entry['slug'])->first();
        DB::table('templates')->where('slug', $entry['slug'])->update($values + [
            'id' => $entry['id'], 'creator_id' => null, 'updated_at' => $row->created_at,
        ]);
    }
}

it('pins all five authoritative before hashes, canonical JSON and NULL handling', function () {
    $command = app(ApplyTemplateContentCommand::class);
    $before = claimsBefore();
    foreach (claimsEntries() as $entry) {
        expect(array_keys($entry['expected_before']))->toBe(array_keys($entry['columns']));
        foreach ($entry['expected_before'] as $column => $hash) {
            $stored = $before[$entry['slug']][$column];
            expect($command->contentHash($column, is_array($stored) ? json_encode($stored) : $stored))->toBe($hash);
        }
    }
    expect($command->contentHash('questions', '{"b":2,"a":1}'))
        ->toBe($command->contentHash('questions', ' { "a" : 1, "b" : 2 } '));
    expect($command->contentHash('questions', null))->toBeNull();
    expect($command->contentHash('description', null))->toBeNull();
    expect($command->contentHash('description', ' x'))->not->toBe($command->contentHash('description', 'x'));
});

it('pins the three approved v2 descriptions and two changed answer UTF-8 hashes', function () {
    $entries = array_column(claimsEntries(), null, 'slug');
    foreach ([
        ['car-sale-agreement-form-template', null, 'b278a7ff459334a1c0f2fe3435bb6b5b064d1a64aadfe2debfce70088d40aa88'],
        ['employment-agreement-form-template', null, 'a1df802d5c83e8caece1f07ca075e2f30b4d1f05f8391814e83aa5acdd8c8da7'],
        ['employment-agreement-form-template', 4, '45cb7d6760d6e2a5505a70cc490651fce5f4c8c149bd9223d7f6265173113cba'],
        ['rental-agreement-form-template', null, '3305717b78d8836393ba5b83abfa9fe7f6e8e8f484531095115cebb64b6dc0c7'],
        ['rental-agreement-form-template', 1, '79ae6c60891e9cf7396bc1c456648798abed3b15f9b66c4089620c932df2e768'],
    ] as [$slug, $answer, $sha]) {
        $columns = $entries[$slug]['columns'];
        expect(hash('sha256', $answer === null ? $columns['description'] : $columns['questions'][$answer]['answer']))->toBe($sha);
    }
});

it('derives car-sale and rental before fixtures from unchanged historical payloads', function () {
    $before = claimsBefore();
    foreach ([
        ['content-hotfix-2026-10-14.json', 'car-sale-agreement-form-template'],
        ['content-refresh-2026-10-16.json', 'rental-agreement-form-template'],
    ] as [$file, $slug]) {
        $historical = json_decode(file_get_contents(resource_path('data/forms/templates/' . $file)), true, flags: JSON_THROW_ON_ERROR);
        $columns = array_column($historical['templates'], null, 'slug')[$slug]['columns'];
        foreach ($before[$slug] as $column => $value) {
            expect($value)->toBe($columns[$column]);
        }
    }
});

it('dry runs under the same guards without changing any template bytes or snapshots', function () {
    claimsSeedBefore();
    $before = claimsSnapshot();
    $snapshots = DB::table('template_content_snapshots')->orderBy('id')->get()->toJson();
    expect(claimsRun(['--dry-run' => true]))->toContain('Would update 3 template(s), unchanged 0, skipped 0.');
    expect(claimsSnapshot())->toBe($before);
    expect(DB::table('template_content_snapshots')->orderBy('id')->get()->toJson())->toBe($snapshots);
});

it('writes only the five columns with production identities and is idempotent', function () {
    claimsSeedBefore();
    $before = claimsSnapshot();
    $hash = app(ApplyTemplateContentCommand::class);
    Log::spy();
    (require database_path(CLAIMS_MIGRATION))->up();
    Log::shouldHaveReceived('info')->with('Template content refresh: Updated 3 template(s), unchanged 0, skipped 0.')->once();
    foreach (claimsEntries() as $entry) {
        $row = DB::table('templates')->where('id', $entry['id'])->first();
        foreach ($entry['columns'] as $column => $value) {
            $stored = is_array($value) ? json_encode($value) : $value;
            expect($hash->contentHash($column, $row->{$column}))->toBe($hash->contentHash($column, $stored));
        }
    }
    $entries = array_column(claimsEntries(), null, 'id');
    foreach (claimsSnapshot() as $index => $row) {
        $written = array_keys($entries[$row['id']]['columns'] ?? []);
        expect(array_diff_key($row, array_flip($written)))->toBe(array_diff_key($before[$index], array_flip($written)));
    }
    expect(DB::table('template_content_snapshots')->where('source', 'content-refresh-2026-11-21')->count())->toBe(3);
    expect(claimsRun())->toContain('Updated 0 template(s), unchanged 3, skipped 0.');
    expect(DB::table('template_content_snapshots')->where('source', 'content-refresh-2026-11-21')->count())->toBe(3);
    claimsRun(['--rollback' => true]);
    expect(claimsSnapshot())->toBe($before);
});

it('provides an unwired guarded forward rollback fixture and preserves newer edits', function () {
    claimsSeedBefore();
    $before = claimsSnapshot();
    claimsRun();
    DB::table('templates')->where('id', 11)->update(['description' => 'newer edit']);
    $file = base_path('tests/fixtures/template-claims-forward-rollback.json');
    expect(Artisan::call(ApplyTemplateContentCommand::class, ['file' => $file]))->toBe(0);
    expect(Artisan::output())->toContain('Updated 2 template(s), unchanged 0, skipped 1.')
        ->toContain('skip employment-agreement-form-template: description hash mismatch');
    foreach (claimsSnapshot() as $index => $row) {
        if ($row['id'] !== 11) {
            expect($row)->toBe($before[$index]);
        }
    }
    expect(DB::table('templates')->where('id', 11)->value('description'))->toBe('newer edit');
    expect(DB::table('template_content_snapshots')->where('source', 'template-claims-forward-rollback')->count())->toBe(2);
});

it('does not let earlier refresh rollbacks clobber the guarded content', function () {
    claimsSeedBefore();
    claimsRun();
    $before = claimsSnapshot();
    foreach ([
        ['content-hotfix-2026-10-14.json', 'car-sale-agreement-form-template'],
        ['content-refresh-2026-10-16.json', 'rental-agreement-form-template'],
    ] as [$file, $slug]) {
        DB::table('template_content_snapshots')->insert([
            'template_id' => DB::table('templates')->where('slug', $slug)->value('id'),
            'slug' => $slug,
            'source' => pathinfo($file, PATHINFO_FILENAME),
            'columns' => json_encode(['description' => 'older snapshot']),
            'created_at' => now(),
        ]);
        expect(Artisan::call(ApplyTemplateContentCommand::class, [
            'file' => resource_path('data/forms/templates/' . $file), '--rollback' => true, '--only' => $slug,
        ]))->toBe(0);
        expect(Artisan::output())->toContain("skip {$slug}: changed since this file was applied");
    }
    expect(claimsSnapshot())->toBe($before);
});

it('changes only the approved answers in the full question arrays', function () {
    $before = claimsBefore();
    $entries = claimsEntries();
    foreach ([[1, 4, 12], [2, 1, 16]] as [$index, $changed, $count]) {
        $entry = $entries[$index];
        $old = $before[$entry['slug']]['questions'];
        $new = $entry['columns']['questions'];
        expect($new)->toHaveCount($count);
        expect($new[$changed]['answer'])->not->toBe($old[$changed]['answer']);
        $new[$changed]['answer'] = $old[$changed]['answer'];
        expect($new)->toBe($old);
    }
    $check = new ReflectionMethod(ApplyTemplateContentCommand::class, 'beforeFailure');
    $row = (object) ['questions' => null];
    expect($check->invoke(app(ApplyTemplateContentCommand::class), $row, [
        'expected_before' => ['questions' => hash('sha256', 'null')],
    ]))->toContain('found NULL');
});

it('skips an entire partial-after or mismatched row and lets other rows apply', function () {
    claimsSeedBefore();
    $entries = claimsEntries();
    DB::table('templates')->where('id', 11)->update(['description' => $entries[1]['columns']['description']]);
    DB::table('templates')->where('id', 36)->update(['questions' => '[]']);
    $before = claimsSnapshot();
    $out = claimsRun();
    expect($out)->toContain('Updated 1 template(s), unchanged 0, skipped 2.')
        ->toContain('skip employment-agreement-form-template: description hash mismatch')
        ->toContain('skip rental-agreement-form-template: questions hash mismatch');
    foreach (claimsSnapshot() as $index => $row) {
        if ($row['id'] !== 6) {
            expect($row)->toBe($before[$index]);
        }
    }
    expect(DB::table('template_content_snapshots')->where('source', 'content-refresh-2026-11-21')->count())->toBe(1);
});

it('binds slug and id before unchanged, even if the wrong identity holds all after values', function () {
    claimsSeedBefore();
    claimsRun();
    DB::table('templates')->where('id', 11)->update(['id' => 200011]);
    DB::table('templates')->where('id', 36)->update(['slug' => 'different-slug-at-36']);
    $before = claimsSnapshot();
    expect(claimsRun())->toContain('skip employment-agreement-form-template: identity mismatch expected id 11, found id 200011')
        ->toContain('skip rental-agreement-form-template: identity mismatch expected id 36, found id missing');
    expect(claimsSnapshot())->toBe($before);
    expect(DB::table('template_content_snapshots')->where('source', 'content-refresh-2026-11-21')->count())->toBe(3);
    expect(claimsRun(['--rollback' => true]))->toContain('identity mismatch expected id 11');
});

it('retains creator and seed guards and never rolls back an edited after row', function () {
    claimsSeedBefore();
    DB::table('templates')->where('id', 11)->update(['creator_id' => 987654]);
    DB::table('templates')->where('id', 36)->update(['updated_at' => '2026-11-20 12:00:00']);
    expect(claimsRun())->toContain('skip employment-agreement-form-template: owned by a user')
        ->toContain('skip rental-agreement-form-template: edited after seeding');
    DB::table('templates')->where('id', 6)->update(['description' => 'later edit']);
    expect(claimsRun(['--rollback' => true]))->toContain('skip car-sale-agreement-form-template: changed since this file was applied');
    expect(DB::table('templates')->where('id', 6)->value('description'))->toBe('later edit');
});

it('rechecks identity and whole-row before guards inside the locked writer', function () {
    claimsSeedBefore();
    $write = new ReflectionMethod(ApplyTemplateContentCommand::class, 'write');
    $command = app(ApplyTemplateContentCommand::class);
    $entry = claimsEntries()[1];
    $before = claimsSnapshot();
    expect($write->invoke($command, 6, $entry, 'locked-claims-test'))
        ->toBe('identity mismatch expected id 11, found id 6');
    DB::table('templates')->where('id', 11)->update(['description' => 'concurrent edit']);
    $expected = 'description hash mismatch expected ' . substr($entry['expected_before']['description'], 0, 12)
        . ', found ' . substr($command->contentHash('description', 'concurrent edit'), 0, 12);
    expect($write->invoke($command, 11, $entry, 'locked-claims-test'))->toBe($expected);
    expect(DB::table('template_content_snapshots')->where('source', 'locked-claims-test')->count())->toBe(0);
    expect(DB::table('templates')->where('id', 11)->value('questions'))
        ->toBe(collect($before)->firstWhere('id', 11)['questions']);
});

it('guards every after column on rollback but restores only snapshotted fields without timestamps', function () {
    claimsSeedBefore();
    $original = DB::table('templates')->where('id', 11)->first();
    claimsRun();
    $entry = claimsEntries()[1];
    DB::table('template_content_snapshots')->where('source', 'content-refresh-2026-11-21')->where('template_id', 11)->update([
        'columns' => json_encode(['questions' => $original->questions, 'updated_at' => '2000-01-01 00:00:00']),
    ]);
    DB::table('templates')->where('id', 11)->update(['description' => 'later description edit']);
    expect(claimsRun(['--rollback' => true]))->toContain('skip employment-agreement-form-template: changed since this file was applied');
    expect(DB::table('templates')->where('id', 11)->value('questions'))->not->toBe($original->questions);
    DB::table('templates')->where('id', 11)->update(['description' => $entry['columns']['description']]);
    claimsRun(['--rollback' => true]);
    $restored = DB::table('templates')->where('id', 11)->first();
    expect($restored->questions)->toBe($original->questions);
    expect($restored->description)->toBe($entry['columns']['description']);
    expect($restored->updated_at)->toBe($original->updated_at);
});

it('rejects unknown keys bad hashes invalid ids and incomplete guard column sets', function () {
    $reader = new ReflectionMethod(ApplyTemplateContentCommand::class, 'readEntries');
    $path = storage_path('framework/testing/claims-invalid.json');
    if (! is_dir(dirname($path))) {
        mkdir(dirname($path), 0755, true);
    }
    $entry = claimsEntries()[1];
    $bad = [
        $entry + ['typo' => true],
        array_replace($entry, ['id' => '11']),
        array_replace($entry, ['expected_before' => ['description' => str_repeat('A', 64), 'questions' => str_repeat('a', 64)]]),
        array_replace($entry, ['expected_before' => ['description' => str_repeat('a', 64)]]),
    ];
    try {
        foreach ($bad as $value) {
            file_put_contents($path, json_encode(['templates' => [$value]]));
            expect(fn () => $reader->invoke(app(ApplyTemplateContentCommand::class), $path))->toThrow(InvalidArgumentException::class);
        }
        foreach (['id', 'expected_before'] as $missing) {
            $unpaired = $entry;
            unset($unpaired[$missing]);
            file_put_contents($path, json_encode(['templates' => [$unpaired]]));
            expect(fn () => $reader->invoke(app(ApplyTemplateContentCommand::class), $path))
                ->toThrow(InvalidArgumentException::class, 'id and expected_before must be provided together');
        }
        foreach (glob(resource_path('data/forms/templates/content-*.json')) as $historical) {
            expect($reader->invoke(app(ApplyTemplateContentCommand::class), $historical))->toBeArray();
        }
    } finally {
        unlink($path);
    }
});

it('replays all earlier migrations explicitly then derives guarded outcomes from runtime identities', function () {
    try {
        $paths = array_filter(glob(database_path('migrations/*.php')), fn ($path) => $path !== database_path(CLAIMS_MIGRATION));
        DB::rollBack();
        Artisan::call('migrate:fresh', ['--force' => true, '--realpath' => true, '--path' => array_values($paths)]);
        DB::beginTransaction();
        $before = claimsSnapshot();
        $rows = DB::table('templates')->get()->keyBy('slug');
        $expected = $before;
        $command = app(ApplyTemplateContentCommand::class);
        $logs = [];
        $updated = $unchanged = $skipped = 0;
        foreach (claimsEntries() as $entry) {
            $row = $rows[$entry['slug']];
            if (in_array($entry['slug'], ['car-sale-agreement-form-template', 'rental-agreement-form-template'], true)) {
                foreach ($entry['expected_before'] as $column => $hash) {
                    expect($command->contentHash($column, $row->{$column}))->toBe($hash);
                }
            }
            if ((int) $row->id !== $entry['id']) {
                $skipped++;
                $logs[] = "Template content refresh: skip {$entry['slug']}: identity mismatch expected id {$entry['id']}, found id {$row->id}";
                continue;
            }
            $same = true;
            $matches = true;
            foreach ($entry['columns'] as $column => $value) {
                $stored = is_array($value) ? json_encode($value) : $value;
                $same = $same && $command->contentHash($column, $row->{$column}) === $command->contentHash($column, $stored);
                $matches = $matches && $command->contentHash($column, $row->{$column}) === $entry['expected_before'][$column];
            }
            if ($same) {
                $unchanged++;
                $logs[] = "Template content refresh: unchanged {$entry['slug']}";
            } elseif ($matches) {
                $updated++;
                foreach ($expected as &$item) {
                    if ($item['id'] === $row->id) {
                        foreach ($entry['columns'] as $column => $value) {
                            $item[$column] = is_array($value) ? json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) : $value;
                        }
                    }
                }
                unset($item);
            } else {
                throw new RuntimeException("Unexpected replay before mismatch: {$entry['slug']}");
            }
        }
        Log::spy();
        (require database_path(CLAIMS_MIGRATION))->up();
        expect(claimsSnapshot())->toBe($expected);
        foreach ($logs as $line) {
            Log::shouldHaveReceived('info')->with($line)->once();
        }
        Log::shouldHaveReceived('info')->with("Template content refresh: Updated {$updated} template(s), unchanged {$unchanged}, skipped {$skipped}.")->once();
        expect(DB::table('template_content_snapshots')->where('source', 'content-refresh-2026-11-21')->count())->toBe($updated);
    } finally {
        \Illuminate\Foundation\Testing\RefreshDatabaseState::$migrated = false;
    }
});

it('throws migration command failures and logs each command output line', function () {
    Artisan::shouldReceive('call')->once()->andReturnUsing(function ($command, $args, $output) {
        $output->writeln(['first', 'second']);

        return 1;
    });
    Log::spy();
    expect(fn () => (require database_path(CLAIMS_MIGRATION))->up())->toThrow(RuntimeException::class);
    Log::shouldHaveReceived('info')->with('Template content refresh: first')->once();
    Log::shouldHaveReceived('info')->with('Template content refresh: second')->once();
});

it('keeps form-builder files available and serves full refreshed API columns', function () {
    claimsSeedBefore();
    claimsRun();
    Http::fake();
    foreach (claimsEntries() as $entry) {
        $files = app(TemplateContentFiles::class);
        expect($files->isOwned($entry['slug']))->toBeFalse();
        $record = $files->localRecord($entry['slug']);
        expect($record)->toBeArray();
        $ids = array_column($record['structure']['properties'], 'id');
        expect($ids)->not->toBeEmpty();
        expect(array_unique($ids))->toBe($ids);
        $response = $this->getJson(route('templates.show', $entry['slug']))->assertOk();
        foreach ($entry['columns'] as $column => $value) {
            expect($response->json($column))->toBe($value);
        }
        expect($response->json('description'))->not->toContain('תיפסל כראיה');
    }
});
