<?php

use App\Console\Commands\Formy\SeedLocalTemplatesCommand;
use Illuminate\Support\Facades\DB;
use Tests\Support\RepoTemplates;

// docs/seo/decision-log/2026-11-25-gap-templates.md
it('lists the six gap templates publicly without touching other catalog rows', function () {
    $signaturesBySlug = [
        'cosmetic-treatment-health-declaration-form-template' => ['cosmetic-hd-client-signature', 'cosmetic-hd-guardian-signature'],
        'annual-activity-registration-form-template' => ['annual-activity-rules-signature'],
        'two-party-agreement-form-template' => ['two-party-agreement-signature'],
        'contract-addendum-form-template' => ['contract-addendum-signature'],
        'event-rsvp-form-template' => [],
        'simple-contact-form-template' => [],
    ];
    $slugs = array_keys($signaturesBySlug);
    foreach ($slugs as $slug) {
        RepoTemplates::skipOnceOwned($slug);
    }
    DB::table('templates')->whereIn('slug', $slugs)->delete();
    $existing = DB::table('templates')->orderBy('id')->get()->toArray();
    $migration = require database_path('migrations/2026_11_25_100000_seed_gap_templates.php');

    expect($migration::SLUGS)->toEqualCanonicalizing($slugs);

    $migration->up();

    expect(DB::table('templates')->whereNotIn('slug', $slugs)->orderBy('id')->get()->toArray())->toEqual($existing);
    $listed = collect($this->getJson('/templates?summary=true')->json())->pluck('slug');

    foreach ($signaturesBySlug as $slug => $signatureIds) {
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
        expect($listed)->toContain($slug);

        expect(collect($properties)->where('type', 'signature')->pluck('id')->all())->toBe($signatureIds);
        expect(collect($properties)->where('type', 'files'))->toBeEmpty();
    }

    // A second run finds the seeded rows and changes nothing; an editorial change survives.
    $seeded = DB::table('templates')->orderBy('id')->get()->toArray();
    $migration->up();
    expect(DB::table('templates')->orderBy('id')->get()->toArray())->toEqual($seeded);

    DB::table('templates')->where('slug', 'event-rsvp-form-template')->update(['name' => 'Editorial RSVP']);
    $migration->up();
    $migration->down();
    expect(DB::table('templates')->where('slug', 'event-rsvp-form-template')->value('name'))->toBe('Editorial RSVP');
});
