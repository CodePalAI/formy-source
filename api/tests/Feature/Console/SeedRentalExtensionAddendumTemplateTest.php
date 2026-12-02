<?php

use App\Console\Commands\Formy\SeedLocalTemplatesCommand;
use Illuminate\Support\Facades\DB;
use Tests\Support\RepoTemplates;

it('lists the rental extension addendum publicly without touching other catalog rows', function () {
    $slug = 'rental-extension-addendum-form-template';
    RepoTemplates::skipOnceOwned($slug);
    DB::table('templates')->where('slug', $slug)->delete();
    $existing = DB::table('templates')->orderBy('id')->get()->toArray();
    $migration = require database_path('migrations/2026_10_10_100000_seed_rental_extension_addendum_template.php');

    $migration->up();

    expect(DB::table('templates')->where('slug', '!=', $slug)->orderBy('id')->get()->toArray())->toEqual($existing);
    $expected = collect(SeedLocalTemplatesCommand::catalog())->firstWhere('slug', $slug);
    $properties = $this->getJson("/templates/{$slug}")
        ->assertSuccessful()
        ->assertJsonPath('structure.properties', $expected['structure']['properties'])
        // A second tenancy must not inherit the previous tenant's draft on a shared phone.
        ->assertJsonPath('structure.auto_save', false)
        ->assertJsonPath('structure.enable_partial_submissions', false)
        ->json('structure.properties');
    expect(collect($this->getJson('/templates?summary=true')->json())->pluck('slug'))->toContain($slug);

    // Landlord-first: the filler signs, the tenant signs through a separately configured round.
    $signatures = collect($properties)->where('type', 'signature')->values();
    expect($signatures)->toHaveCount(1)
        ->and($signatures[0]['id'])->toBe('rental-extension-landlord-signature')
        ->and($signatures[0]['required'])->toBeTrue();
    expect(collect($properties)->firstWhere('id', 'rental-extension-tenant-email'))
        ->toMatchArray(['type' => 'email', 'required' => true]);

    DB::table('templates')->where('slug', $slug)->update(['name' => 'Editorial addendum']);
    $migration->up();
    $migration->down();
    expect(DB::table('templates')->where('slug', $slug)->value('name'))->toBe('Editorial addendum');
});
