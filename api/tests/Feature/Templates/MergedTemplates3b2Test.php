<?php

use App\Models\Template;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

/*
 * On 2026-11-06 twelve more template pages, the alumni, fundraising and
 * newsletter series, merged into six templates that took in what each had of
 * use, and answer 301 (docs/seo/decision-log/
 * 2026-11-06-helpful-content-template-merges-3b2.md). Their content files are
 * gone, and the API serves no upstream record without a file. It would still
 * serve a listed row, so the one production keeps, the child or project
 * sponsorship form, is unlisted by 2026_11_06_100100_unlist_merged_templates_3b2.
 */

beforeEach(function () {
    config(['app.self_hosted' => true, 'opnform.show_official_templates' => true]);
    Cache::forget('prod_templates');
    Cache::forget('illuminate:cache:flexible:created:prod_templates');
    Http::preventStrayRequests();
    Http::fake(['https://api.opnform.com/templates' => Http::response([
        ['id' => 33, 'slug' => 'alumni-contact-update-form-template', 'name' => 'Alumni Contact Update Form Template', 'publicly_listed' => true,
            'questions' => [], 'structure' => ['properties' => []]],
        ['id' => 109, 'slug' => 'charity-newsletter-subscription-form-template', 'name' => 'Charity Newsletter Subscription Form Template', 'publicly_listed' => true,
            'questions' => [], 'structure' => ['properties' => []]],
        ['id' => 91, 'slug' => 'donation-form-template', 'name' => 'Donation Form Template', 'publicly_listed' => true,
            'questions' => [], 'structure' => ['properties' => []]],
    ])]);
});

it('neither serves nor lists a template merged in batch 3b2, though upstream may still list it', function (string $slug) {
    $this->getJson(route('templates.show', $slug))->assertNotFound();

    expect(collect($this->getJson(route('templates.index'))->assertSuccessful()->json())->pluck('slug'))->not->toContain($slug);
})->with([
    'alumni-contact-update-form-template',
    'charity-newsletter-subscription-form-template',
]);

it('still serves and lists the donation template four of them went into', function () {
    $slug = 'donation-form-template';
    $this->getJson(route('templates.show', $slug))->assertSuccessful()
        ->assertJsonPath('slug', $slug);

    expect(collect($this->getJson(route('templates.index'))->assertSuccessful()->json())->pluck('slug'))->toContain($slug);
});

it('unlists the sponsorship row, so the API serves the merged template no more', function () {
    $slug = 'sponsor-a-child-or-project-form-template';
    $row = Template::create([
        'slug' => $slug,
        'name' => 'Sponsor a Child or Project Form Template',
        'short_description' => 'Stale row copy',
        'description' => 'Stale row copy',
        'structure' => ['properties' => []],
        'questions' => [],
        'publicly_listed' => true,
    ]);
    $saved = Template::create([
        'creator_id' => $this->createUser()->id,
        'slug' => 'matching-gift-donation-form-template',
        'name' => 'Matching Gift Donation Form Template',
        'short_description' => 'A user\'s own copy',
        'description' => 'A user\'s own copy',
        'structure' => ['properties' => []],
        'questions' => [],
        'publicly_listed' => true,
    ]);
    $this->getJson(route('templates.show', $slug))->assertSuccessful()
        ->assertJsonPath('slug', $slug);

    $migration = require database_path('migrations/2026_11_06_100100_unlist_merged_templates_3b2.php');
    $migration->up();
    // Idempotent: a second run finds nothing left to unlist and changes nothing.
    $migration->up();

    expect($row->fresh()->publicly_listed)->toBeFalse()
        ->and($saved->fresh()->publicly_listed)->toBeTrue('a template a user saved stays theirs');
    $this->getJson(route('templates.show', $slug))->assertNotFound();
    expect(collect($this->getJson(route('templates.index'))->assertSuccessful()->json())->pluck('slug'))->not->toContain($slug);
});
