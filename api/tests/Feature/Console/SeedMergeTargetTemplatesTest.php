<?php

use App\Console\Commands\Formy\SeedLocalTemplatesCommand;
use Illuminate\Support\Facades\DB;
use Tests\Support\RepoTemplates;

/*
 * Two local templates that merged pages answer 301 to had no API row in
 * production, so the API answered 404 for them while their pages rendered.
 * 2026_11_06_110000_seed_merge_target_templates seeds both. A target that has
 * since become Formy-owned is never seeded: the API serves it from its file,
 * so the migration seeds the others alone and the owned one stays findable.
 */
it('lists the merge targets that had no API row, without touching another row', function () {
    $targets = ['employee-equipment-handover-form-template', 'personal-data-deletion-request-form-template'];
    $slugs = RepoTemplates::legacySlugs($targets);
    $owned = array_values(array_diff($targets, $slugs));
    if ($slugs === []) {
        $this->markTestSkipped('Both merge targets are Formy-owned: the migration has nothing left to seed.');
    }
    DB::table('templates')->whereIn('slug', $targets)->delete();
    $existing = DB::table('templates')->orderBy('id')->get()->toArray();
    $migration = require database_path('migrations/2026_11_06_110000_seed_merge_target_templates.php');

    $migration->up();

    expect(DB::table('templates')->whereNotIn('slug', $slugs)->orderBy('id')->get()->toArray())->toEqual($existing);
    $summary = collect($this->getJson('/templates?summary=true')->assertSuccessful()->json())->pluck('slug');
    foreach ($slugs as $slug) {
        $row = DB::table('templates')->where('slug', $slug)->first();
        expect($row)->not->toBeNull()
            ->and((bool) $row->publicly_listed)->toBeTrue()
            ->and($row->creator_id)->toBeNull();
        $expected = collect(SeedLocalTemplatesCommand::catalog())->firstWhere('slug', $slug);
        $this->getJson("/templates/{$slug}")
            ->assertSuccessful()
            ->assertJsonPath('slug', $slug)
            ->assertJsonPath('structure.properties', $expected['structure']['properties']);
        expect($summary)->toContain($slug);
    }
    foreach ($owned as $slug) {
        $this->getJson("/templates/{$slug}")
            ->assertSuccessful()
            ->assertJsonPath('slug', $slug)
            ->assertJsonPath('provenance.origin', 'formy')
            ->assertJsonPath('structure.properties', RepoTemplates::record($slug)['structure']['properties']);
        expect($summary)->toContain($slug);
    }

    // A second run finds the seeded rows and changes nothing.
    $seeded = DB::table('templates')->orderBy('id')->get()->toArray();
    $migration->up();
    expect(DB::table('templates')->orderBy('id')->get()->toArray())->toEqual($seeded);

    DB::table('templates')->where('slug', $slugs[0])->update(['name' => 'Editorial handover']);
    $migration->up();
    $migration->down();
    expect(DB::table('templates')->where('slug', $slugs[0])->value('name'))->toBe('Editorial handover')
        ->and(DB::table('templates')->whereIn('slug', $slugs)->count())->toBe(count($slugs));
});
