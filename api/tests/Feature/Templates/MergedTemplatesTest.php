<?php

use App\Models\Template;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

/*
 * On 2026-11-06 eighteen template pages merged into the templates that took in
 * what each had of use, and answer 301 (docs/seo/decision-log/
 * 2026-11-06-helpful-content-template-merges.md). Their content files are gone,
 * and the API serves no upstream record without a file. It would still serve a
 * listed row, so the one production keeps, the wholesale or bulk purchase
 * inquiry, is unlisted by 2026_11_06_100000_unlist_merged_templates.
 */

beforeEach(function () {
    config(['app.self_hosted' => true, 'opnform.show_official_templates' => true]);
    Cache::forget('prod_templates');
    Cache::forget('illuminate:cache:flexible:created:prod_templates');
    Http::preventStrayRequests();
    Http::fake(['https://api.opnform.com/templates' => Http::response([
        ['id' => 119, 'slug' => 'escalation-and-complaint-resolution-form-template', 'name' => 'Escalation and Complaint Resolution Form Template', 'publicly_listed' => true,
            'questions' => [], 'structure' => ['properties' => []]],
        ['id' => 59, 'slug' => 'account-closure-request-form-template', 'name' => 'Account Closure Request Form Template', 'publicly_listed' => true,
            'questions' => [], 'structure' => ['properties' => []]],
        ['id' => 90, 'slug' => 'customer-complaint-form-template', 'name' => 'Customer Complaint Form Template', 'publicly_listed' => true,
            'questions' => [], 'structure' => ['properties' => []]],
    ])]);
});

it('neither serves nor lists a merged template, though upstream may still list it', function (string $slug) {
    $this->getJson(route('templates.show', $slug))->assertNotFound();

    expect(collect($this->getJson(route('templates.index'))->assertSuccessful()->json())->pluck('slug'))->not->toContain($slug);
})->with([
    'escalation-and-complaint-resolution-form-template',
    'account-closure-request-form-template',
]);

it('still serves and lists the template a merged one went into', function () {
    $slug = 'customer-complaint-form-template';
    $this->getJson(route('templates.show', $slug))->assertSuccessful()
        ->assertJsonPath('slug', $slug);

    expect(collect($this->getJson(route('templates.index'))->assertSuccessful()->json())->pluck('slug'))->toContain($slug);
});

it('unlists the wholesale inquiry row, so the API serves the merged template no more', function () {
    $slug = 'wholesale-bulk-purchase-inquiry-form-template';
    $row = Template::create([
        'slug' => $slug,
        'name' => 'Wholesale / Bulk Purchase Inquiry Form Template',
        'short_description' => 'Stale row copy',
        'description' => 'Stale row copy',
        'structure' => ['properties' => []],
        'questions' => [],
        'publicly_listed' => true,
    ]);
    $saved = Template::create([
        'creator_id' => $this->createUser()->id,
        'slug' => 'in-kind-donation-form-template-streamline-your-donations',
        'name' => 'In-Kind Donation Form Template',
        'short_description' => 'A user\'s own copy',
        'description' => 'A user\'s own copy',
        'structure' => ['properties' => []],
        'questions' => [],
        'publicly_listed' => true,
    ]);
    $this->getJson(route('templates.show', $slug))->assertSuccessful()
        ->assertJsonPath('slug', $slug);

    $migration = require database_path('migrations/2026_11_06_100000_unlist_merged_templates.php');
    $migration->up();
    // Idempotent: a second run finds nothing left to unlist and changes nothing.
    $migration->up();

    expect($row->fresh()->publicly_listed)->toBeFalse()
        ->and($saved->fresh()->publicly_listed)->toBeTrue('a template a user saved stays theirs');
    $this->getJson(route('templates.show', $slug))->assertNotFound();
    expect(collect($this->getJson(route('templates.index'))->assertSuccessful()->json())->pluck('slug'))->not->toContain($slug);
});
