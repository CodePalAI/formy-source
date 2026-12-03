<?php

use App\Console\Commands\Formy\SeedLocalTemplatesCommand;
use Illuminate\Support\Facades\DB;
use Tests\Support\RepoTemplates;

it('deploys the maintenance agreement without replacing an existing catalog or editorial terms', function () {
    $slug = 'maintenance-agreement-form-template';
    RepoTemplates::skipOnceOwned($slug);
    DB::table('templates')->where('slug', $slug)->delete();
    $existing = DB::table('templates')->orderBy('id')->get()->toArray();
    $migration = require database_path('migrations/2026_09_06_180003_seed_maintenance_agreement_template.php');

    $migration->up();

    expect(DB::table('templates')->where('slug', '!=', $slug)->orderBy('id')->get()->toArray())->toEqual($existing);
    $expected = collect(SeedLocalTemplatesCommand::catalog())->firstWhere('slug', $slug);
    $this->getJson("/templates/{$slug}")
        ->assertSuccessful()
        ->assertJsonPath('structure.properties', $expected['structure']['properties'])
        // Copies must not keep a respondent draft in the browser, so one shared
        // machine cannot restore one customer's answers into another agreement.
        ->assertJsonPath('structure.auto_save', false)
        ->assertJsonPath('structure.enable_partial_submissions', false);
    expect(collect($this->getJson('/templates?summary=true')->json())->pluck('slug'))->toContain($slug);

    DB::table('templates')->where('slug', $slug)->update(['name' => 'Editorial maintenance agreement']);
    $migration->up();
    $migration->down();
    expect(DB::table('templates')->where('slug', $slug)->value('name'))->toBe('Editorial maintenance agreement');
});
