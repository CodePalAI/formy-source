<?php

namespace Tests\Feature\Templates;

use App\Console\Commands\Formy\SeedLocalTemplatesCommand;
use Illuminate\Support\Facades\DB;
use Tests\Support\RepoTemplates;

/**
 * Production's pest control log row was seeded before the catalog shortened two
 * placeholders, and `SeedLocalTemplatesCommand` never updates a row it finds.
 * `2026_11_09_020000` rewrites the two values in place; these cases pin that it
 * lands exactly on the catalog and touches nothing else.
 */
const PEST_CONTROL_LOG_SLUG = 'pest-control-log-form-template';

function pestControlLogHintsMigration(): object
{
    return require base_path('database/migrations/2026_11_09_020000_shorten_pest_control_log_field_hints.php');
}

function pestControlLogCatalogTemplate(): array
{
    RepoTemplates::skipOnceOwned(PEST_CONTROL_LOG_SLUG);
    $template = collect(SeedLocalTemplatesCommand::catalog())->firstWhere('slug', PEST_CONTROL_LOG_SLUG);

    expect($template)->not->toBeNull();

    return $template;
}

function pestControlLogCatalogStructure(): array
{
    $structure = pestControlLogCatalogTemplate()['structure'];

    return is_string($structure) ? json_decode($structure, true) : $structure;
}

/** The catalog row as it was seeded before the change: both new values put back. */
function storePestControlLogBeforeShortHints(): int
{
    $template = pestControlLogCatalogTemplate();
    $structure = json_encode(pestControlLogCatalogStructure(), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);

    foreach (pestControlLogHintsMigration()::REPLACEMENTS[PEST_CONTROL_LOG_SLUG]['structure'] as [$old, $new]) {
        // Exactly once, or putting the old value back would be a guess.
        expect(substr_count($structure, $new))->toBe(1, $new);
        $structure = str_replace($new, $old, $structure);
    }

    DB::table('templates')->where('slug', PEST_CONTROL_LOG_SLUG)->delete();

    return DB::table('templates')->insertGetId([
        'name' => $template['name'],
        'slug' => PEST_CONTROL_LOG_SLUG,
        'description' => $template['description'] ?? '',
        'short_description' => $template['short_description'] ?? null,
        'structure' => $structure,
        'questions' => is_string($template['questions'] ?? null)
            ? $template['questions']
            : json_encode($template['questions'] ?? [], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        'publicly_listed' => true,
        'created_at' => '2026-08-21 13:16:21',
        'updated_at' => '2026-08-21 13:16:21',
    ]);
}

function pestControlLogField(array $structure, string $id): array
{
    $field = collect($structure['properties'])->firstWhere('id', $id);

    expect($field)->not->toBeNull($id);

    return $field;
}

it('rewrites a row seeded before the change into exactly what the catalog says', function () {
    $id = storePestControlLogBeforeShortHints();
    $before = json_decode(DB::table('templates')->where('id', $id)->value('structure'), true);

    expect(pestControlLogField($before, 'pest-control-log-contact-phone')['placeholder'])->toBe('מספר הטלפון של הלקוח')
        ->and(pestControlLogField($before, 'pest-control-log-reentry')['placeholder'])->toBe('למשל: כניסה מותרת לאחר 4 שעות ואוורור');

    pestControlLogHintsMigration()->up();

    $after = json_decode(DB::table('templates')->where('id', $id)->value('structure'), true);

    expect($after)->toBe(pestControlLogCatalogStructure())
        ->and(pestControlLogField($after, 'pest-control-log-contact-phone')['placeholder'])->toBe('050-123-4567')
        ->and(pestControlLogField($after, 'pest-control-log-reentry')['placeholder'])->toBe('למשל: 4 שעות ואוורור לפני כניסה');
});

it('keeps the row\'s dates and every other column', function () {
    $id = storePestControlLogBeforeShortHints();
    $before = (array) DB::table('templates')->where('id', $id)->first();

    pestControlLogHintsMigration()->up();

    $after = (array) DB::table('templates')->where('id', $id)->first();

    expect(collect($after)->except('structure')->all())->toBe(collect($before)->except('structure')->all())
        ->and($after['updated_at'])->toBe($before['updated_at']);
});

it('changes nothing on a second run', function () {
    $id = storePestControlLogBeforeShortHints();

    pestControlLogHintsMigration()->up();
    $afterFirst = (array) DB::table('templates')->where('id', $id)->first();

    pestControlLogHintsMigration()->up();

    expect((array) DB::table('templates')->where('id', $id)->first())->toBe($afterFirst);
});

it('leaves a placeholder an editor changed since seeding', function () {
    $id = storePestControlLogBeforeShortHints();
    $structure = json_decode(DB::table('templates')->where('id', $id)->value('structure'), true);
    foreach ($structure['properties'] as &$field) {
        if (($field['id'] ?? null) === 'pest-control-log-reentry') {
            $field['placeholder'] = 'נוסח שעורך שינה אחרי הזריעה';
        }
    }
    unset($field);
    DB::table('templates')->where('id', $id)->update([
        'structure' => json_encode($structure, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
    ]);

    pestControlLogHintsMigration()->up();

    $after = json_decode(DB::table('templates')->where('id', $id)->value('structure'), true);

    expect(pestControlLogField($after, 'pest-control-log-reentry')['placeholder'])->toBe('נוסח שעורך שינה אחרי הזריעה')
        ->and(pestControlLogField($after, 'pest-control-log-contact-phone')['placeholder'])->toBe('050-123-4567');
});

it('only touches the template it names', function () {
    DB::table('templates')->where('slug', 'pest-control-lookalike')->delete();
    $structure = json_encode(['properties' => [
        ['id' => 'lookalike-phone', 'type' => 'text', 'name' => 'טלפון', 'placeholder' => 'מספר הטלפון של הלקוח'],
    ]], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $id = DB::table('templates')->insertGetId([
        'name' => 'Lookalike',
        'slug' => 'pest-control-lookalike',
        'description' => '',
        'structure' => $structure,
        'publicly_listed' => true,
        'created_at' => now(),
        'updated_at' => now(),
    ]);

    pestControlLogHintsMigration()->up();

    expect(DB::table('templates')->where('id', $id)->value('structure'))->toBe($structure);
});
