<?php

use App\Console\Commands\Formy\SeedLocalTemplatesCommand;
use Illuminate\Support\Facades\DB;
use Tests\Support\RepoTemplates;

it('lists the subcontractor agreement publicly without touching other catalog rows', function () {
    $slug = 'subcontractor-agreement-form-template';
    RepoTemplates::skipOnceOwned($slug);
    DB::table('templates')->where('slug', $slug)->delete();
    $existing = DB::table('templates')->orderBy('id')->get()->toArray();
    $migration = require database_path('migrations/2026_11_10_100000_seed_subcontractor_agreement_template.php');

    $migration->up();

    expect(DB::table('templates')->where('slug', '!=', $slug)->orderBy('id')->get()->toArray())->toEqual($existing);
    $row = DB::table('templates')->where('slug', $slug)->first();
    expect($row)->not->toBeNull()
        ->and((bool) $row->publicly_listed)->toBeTrue()
        ->and($row->creator_id)->toBeNull();
    $expected = collect(SeedLocalTemplatesCommand::catalog())->firstWhere('slug', $slug);
    $properties = $this->getJson("/templates/{$slug}")
        ->assertSuccessful()
        ->assertJsonPath('slug', $slug)
        ->assertJsonPath('structure.properties', $expected['structure']['properties'])
        ->json('structure.properties');
    expect(collect($this->getJson('/templates?summary=true')->json())->pluck('slug'))->toContain($slug);

    // The subcontractor fills it in and signs; the business adds its own signature in a signing round.
    $signatures = collect($properties)->where('type', 'signature')->values();
    expect($signatures)->toHaveCount(1)
        ->and($signatures[0]['id'])->toBe('subcontractor-agreement-signature')
        ->and($signatures[0]['required'])->toBeTrue();
    expect(collect($properties)->where('type', 'files')->pluck('required')->unique()->values()->all())->toBe([false]);

    // A second run finds the seeded row and changes nothing; an editorial change survives.
    $seeded = DB::table('templates')->orderBy('id')->get()->toArray();
    $migration->up();
    expect(DB::table('templates')->orderBy('id')->get()->toArray())->toEqual($seeded);

    DB::table('templates')->where('slug', $slug)->update(['name' => 'Editorial agreement']);
    $migration->up();
    $migration->down();
    expect(DB::table('templates')->where('slug', $slug)->value('name'))->toBe('Editorial agreement');
});
