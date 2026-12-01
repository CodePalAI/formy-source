<?php

use App\Console\Commands\Formy\SeedLocalTemplatesCommand;
use App\Models\Template;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;

/*
 * On 2026-11-26 22 US-only and duplicate template pages were retired, eleven
 * with a 410 and eleven with a 301 (docs/seo/decision-log/
 * 2026-11-26-us-only-templates-retired.md). Their content files are gone, and
 * the API serves no upstream record without a file. It would still serve a
 * listed row, so 2026_11_26_100000_unlist_us_only_templates unlists the rows
 * the six former local templates left. The legal petition's 301 leads to the
 * legal matter client enquiry, a local template production had no row for,
 * which 2026_11_26_100100_seed_legal_matter_template seeds.
 */

beforeEach(function () {
    config(['app.self_hosted' => true, 'opnform.show_official_templates' => true]);
    Cache::forget('prod_templates');
    Cache::forget('illuminate:cache:flexible:created:prod_templates');
    Http::preventStrayRequests();
    Http::fake(['https://api.opnform.com/templates' => Http::response([
        ['id' => 134, 'slug' => 'field-trip-permission-slip-form-template', 'name' => 'Field Trip Permission Slip Form Template', 'publicly_listed' => true,
            'questions' => [], 'structure' => ['properties' => []]],
        ['id' => 113, 'slug' => 'warranty-registration-form-template', 'name' => 'Warranty Registration Form Template', 'publicly_listed' => true,
            'questions' => [], 'structure' => ['properties' => []]],
        ['id' => 127, 'slug' => 'product-warranty-registration-form-template', 'name' => 'Product Warranty Registration Form Template', 'publicly_listed' => true,
            'questions' => [], 'structure' => ['properties' => []]],
    ])]);
});

it('neither serves nor lists a retired upstream template, though upstream may still list it', function (string $slug) {
    $this->getJson(route('templates.show', $slug))->assertNotFound();

    expect(collect($this->getJson(route('templates.index'))->assertSuccessful()->json())->pluck('slug'))->not->toContain($slug);
})->with([
    'field-trip-permission-slip-form-template',
    'warranty-registration-form-template',
]);

it('still serves and lists the product warranty registration the duplicate went into', function () {
    $slug = 'product-warranty-registration-form-template';
    $this->getJson(route('templates.show', $slug))->assertSuccessful()
        ->assertJsonPath('slug', $slug);

    expect(collect($this->getJson(route('templates.index'))->assertSuccessful()->json())->pluck('slug'))->toContain($slug);
});

it('unlists the rows the former local templates left, so the API serves them no more', function () {
    $slug = 'political-petition-form-template';
    $row = Template::create([
        'slug' => $slug,
        'name' => 'טופס עצומה פוליטית',
        'short_description' => 'Stale row copy',
        'description' => 'Stale row copy',
        'structure' => ['properties' => []],
        'questions' => [],
        'publicly_listed' => true,
    ]);
    $saved = Template::create([
        'creator_id' => $this->createUser()->id,
        'slug' => 'appointment-request-form-template',
        'name' => 'Appointment Request Form Template',
        'short_description' => 'A user\'s own copy',
        'description' => 'A user\'s own copy',
        'structure' => ['properties' => []],
        'questions' => [],
        'publicly_listed' => true,
    ]);
    $this->getJson(route('templates.show', $slug))->assertSuccessful()
        ->assertJsonPath('slug', $slug);

    $migration = require database_path('migrations/2026_11_26_100000_unlist_us_only_templates.php');
    $migration->up();
    // Idempotent: a second run finds nothing left to unlist and changes nothing.
    $migration->up();

    expect($row->fresh()->publicly_listed)->toBeFalse()
        ->and($saved->fresh()->publicly_listed)->toBeTrue('a template a user saved stays theirs');
    $this->getJson(route('templates.show', $slug))->assertNotFound();
    expect(collect($this->getJson(route('templates.index'))->assertSuccessful()->json())->pluck('slug'))->not->toContain($slug);
});

it('seeds the legal matter client enquiry, without touching another row', function () {
    $slug = 'legal-matter-client-enquiry-form-template';
    DB::table('templates')->where('slug', $slug)->delete();
    $existing = DB::table('templates')->orderBy('id')->get()->toArray();
    $migration = require database_path('migrations/2026_11_26_100100_seed_legal_matter_template.php');
    $this->getJson("/templates/{$slug}")->assertNotFound();

    $migration->up();

    expect(DB::table('templates')->where('slug', '!=', $slug)->orderBy('id')->get()->toArray())->toEqual($existing);
    $row = DB::table('templates')->where('slug', $slug)->first();
    expect($row)->not->toBeNull()
        ->and((bool) $row->publicly_listed)->toBeTrue()
        ->and($row->creator_id)->toBeNull();
    $expected = collect(SeedLocalTemplatesCommand::catalog())->firstWhere('slug', $slug);
    $this->getJson("/templates/{$slug}")
        ->assertSuccessful()
        ->assertJsonPath('slug', $slug)
        ->assertJsonPath('structure.properties', $expected['structure']['properties']);
    expect(collect($this->getJson('/templates?summary=true')->assertSuccessful()->json())->pluck('slug'))->toContain($slug);

    // A second run finds the seeded row and changes nothing; an editorial change survives up and down.
    DB::table('templates')->where('slug', $slug)->update(['name' => 'Editorial enquiry']);
    $seeded = DB::table('templates')->orderBy('id')->get()->toArray();
    $migration->up();
    $migration->down();
    expect(DB::table('templates')->orderBy('id')->get()->toArray())->toEqual($seeded);
});
