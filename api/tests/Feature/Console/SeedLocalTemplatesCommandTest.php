<?php

use App\Console\Commands\Formy\SeedLocalTemplatesCommand;
use App\Models\Template;
use App\Service\Templates\TemplateContentFiles;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Tests\Support\RepoTemplates;
use Tests\Support\TemplateContentFixture;

/**
 * The local catalog exists because 33 template pages shipped as client-side page
 * fallbacks only — indexed and in the sitemap, but absent from every catalog surface.
 * These tests lock the two properties that make seeding them safe: it never overwrites
 * an existing row, and a seeded row renders identically to the fallback it came from.
 */
it('exposes the exported local catalog', function () {
    $catalog = SeedLocalTemplatesCommand::catalog();

    // Empty only once the revamps have made every local template owned.
    expect($catalog !== [] || app(TemplateContentFiles::class)->ownedSlugs() !== [])->toBeTrue();
    foreach ($catalog as $record) {
        expect($record)->toHaveKeys(['name', 'slug', 'description', 'structure', 'types', 'industries']);
    }
});

it('adds both GSC recovery templates without replacing editorial records', function () {
    $slugs = RepoTemplates::legacySlugs(['health-declaration-form-template', 'form-135']);
    if ($slugs === []) {
        $this->markTestSkipped('Both GSC recovery templates are Formy-owned: this test pins their legacy records.');
    }
    DB::table('templates')->whereIn('slug', $slugs)->delete();
    $existing = DB::table('templates')->orderBy('id')->get()->toArray();
    $migration = require database_path('migrations/2026_09_07_210534_seed_gsc_recovery_templates.php');

    $migration->up();

    expect(DB::table('templates')->whereNotIn('slug', $slugs)->orderBy('id')->get()->toArray())
        ->toEqual($existing);

    $catalog = collect(SeedLocalTemplatesCommand::catalog())->keyBy('slug');
    foreach ($slugs as $slug) {
        $expected = $catalog->get($slug);
        expect($expected)->not->toBeNull();
        expect($expected['structure']['properties'])->not->toBeEmpty();
        $this->getJson("/templates/{$slug}")
            ->assertSuccessful()
            ->assertJsonPath('slug', $slug)
            ->assertJsonPath('publicly_listed', true)
            ->assertJsonPath('structure.properties', $expected['structure']['properties'])
            ->assertJsonPath('types', $expected['types'])
            ->assertJsonPath('industries', $expected['industries']);
        DB::table('templates')->where('slug', $slug)->update(['name' => "Editorial {$slug}"]);
    }

    $listed = $this->getJson('/templates?summary=true&public_only=true')->assertSuccessful();
    expect(collect($listed->json())->pluck('slug')->all())->toContain(...$slugs);

    $migration->up();
    $migration->down();
    expect(DB::table('templates')->whereIn('slug', $slugs)->count())->toBe(count($slugs));
    foreach ($slugs as $slug) {
        expect(DB::table('templates')->where('slug', $slug)->value('name'))->toBe("Editorial {$slug}");
    }
    expect(DB::table('templates')->whereNotIn('slug', $slugs)->orderBy('id')->get()->toArray())
        ->toEqual($existing);
});

it('fails the recovery migration when its seed command fails', function () {
    Artisan::shouldReceive('call')
        ->once()
        ->with(SeedLocalTemplatesCommand::class, [
            '--only' => 'health-declaration-form-template,form-135',
        ])
        ->andReturn(1);
    $migration = require database_path('migrations/2026_09_07_210534_seed_gsc_recovery_templates.php');

    expect(fn () => $migration->up())
        ->toThrow(RuntimeException::class, 'GSC recovery template seeding failed.');
});

it('has already seeded the catalog via the deploy migration', function () {
    // `migrate` runs 2026_08_17_000000_seed_local_template_catalog, which is the only
    // hook the production entrypoint gives us (docker/php-fpm-entrypoint runs
    // `php artisan migrate --force` on boot). Assert it actually landed: one row for
    // every template that is still local, whichever ones the revamps have made owned.
    $catalog = collect(SeedLocalTemplatesCommand::catalog())->pluck('slug');

    expect(Template::count())->toBe($catalog->count());
    expect(Template::pluck('slug')->sort()->values()->all())->toBe($catalog->sort()->values()->all());
});

it('never seeds an owned template: the API serves it from its file', function () {
    // The repo's files as they are today: no owned slug is in the catalog or got a row.
    $owned = app(TemplateContentFiles::class)->ownedSlugs();

    expect(array_values(array_intersect(array_column(SeedLocalTemplatesCommand::catalog(), 'slug'), $owned)))->toBe([]);
    expect(Template::whereIn('slug', $owned)->pluck('slug')->all())->toBe([]);

    // And the command itself, whether or not the repo has an owned file yet.
    $content = TemplateContentFixture::bind()
        ->local(['slug' => 'formy-seed-local', 'name' => 'מקומית', 'structure' => ['properties' => []]])
        ->owned([
            'slug' => 'formy-seed-owned',
            'name' => 'בבעלות Formy',
            'structure' => ['properties' => [['id' => 'full_name', 'type' => 'text', 'name' => 'שם מלא']]],
        ]);

    try {
        DB::table('templates')->delete();
        $this->artisan('formy:seed-local-templates')->assertSuccessful();

        expect(Template::pluck('slug')->all())->toBe(['formy-seed-local']);
    } finally {
        $content->delete();
    }
});

it('has nothing to seed once every local template is owned, and every seed migration still runs', function () {
    $content = TemplateContentFixture::bind()->owned([
        'slug' => 'formy-seed-owned',
        'name' => 'בבעלות Formy',
        'structure' => ['properties' => [['id' => 'full_name', 'type' => 'text', 'name' => 'שם מלא']]],
    ]);

    try {
        DB::table('templates')->delete();
        $this->artisan('formy:seed-local-templates')
            ->expectsOutput('Nothing to seed (1 owned): every local template is Formy-owned.')
            ->assertSuccessful();

        // A seed migration throws when its seed fails, and `migrate` fails with it:
        // every fresh install and every Pest run.
        $seeding = array_values(array_filter(
            glob(database_path('migrations/*.php')),
            fn (string $path) => str_contains(file_get_contents($path), 'Artisan::call(SeedLocalTemplatesCommand::class'),
        ));
        expect(count($seeding))->toBeGreaterThanOrEqual(13);
        foreach ($seeding as $path) {
            (require $path)->up();
        }
        expect(Template::count())->toBe(0);
    } finally {
        $content->delete();
    }
});

it('fails only when the bundle has no content file at all', function () {
    $empty = TemplateContentFixture::bind();
    $overlays = null;

    try {
        $this->artisan('formy:seed-local-templates')
            ->expectsOutput('Local template catalog is missing: no content file in ' . SeedLocalTemplatesCommand::catalogPath())
            ->assertFailed();

        // Files without a local template are a bundle with nothing to seed, not a broken one.
        $overlays = TemplateContentFixture::bind()->overlay('formy-seed-overlay');
        $this->artisan('formy:seed-local-templates')
            ->expectsOutput('Nothing to seed (0 owned): every local template is Formy-owned.')
            ->assertSuccessful();
    } finally {
        $empty->delete();
        $overlays?->delete();
    }
});

it('seeds the local catalog into the templates table', function () {
    $catalog = SeedLocalTemplatesCommand::catalog();

    DB::table('templates')->delete();
    expect(Template::count())->toBe(0);

    $this->artisan('formy:seed-local-templates')->assertSuccessful();

    expect(Template::count())->toBe(count($catalog));

    foreach ($catalog as $expected) {
        $template = Template::where('slug', $expected['slug'])->first();

        expect($template)->not->toBeNull("missing {$expected['slug']}");
        expect($template->publicly_listed)->toBeTrue();
        expect($template->creator_id)->toBeNull();
    }
});

it('stores descriptions verbatim so seeded rows match the client fallback', function () {
    $catalog = collect(SeedLocalTemplatesCommand::catalog());
    $withHtml = $catalog->first(fn ($row) => str_contains($row['description'], '<table'))
        ?? $catalog->first(fn ($row) => str_contains($row['description'], '<'));

    if ($withHtml === null) {
        $this->markTestSkipped('No local template with an HTML description is left: the revamps made them owned.');
    }

    DB::table('templates')->delete();
    $this->artisan('formy:seed-local-templates')->assertSuccessful();

    // Read raw: the model's description mutator would Purify on write, which is exactly
    // what the command bypasses. Compare the stored bytes.
    $stored = DB::table('templates')->where('slug', $withHtml['slug'])->value('description');

    expect($stored)->toBe($withHtml['description']);
});

it('preserves the structure and question payloads', function () {
    $catalog = SeedLocalTemplatesCommand::catalog();
    $expected = collect($catalog)->first(fn ($row) => ! empty($row['questions']));

    if ($expected === null) {
        $this->markTestSkipped('No local template with questions is left: the revamps made them owned.');
    }

    DB::table('templates')->delete();
    $this->artisan('formy:seed-local-templates')->assertSuccessful();

    $template = Template::where('slug', $expected['slug'])->first();

    expect($template->structure)->toEqual($expected['structure']);
    expect($template->questions)->toEqual($expected['questions']);
    expect($template->types)->toEqual($expected['types']);
    expect($template->industries)->toEqual($expected['industries']);
});

it('is idempotent and never overwrites an existing template', function () {
    $catalog = SeedLocalTemplatesCommand::catalog();
    if ($catalog === []) {
        $this->markTestSkipped('Every local template is Formy-owned: nothing is seeded.');
    }
    $slug = $catalog[0]['slug'];

    DB::table('templates')->delete();
    $this->artisan('formy:seed-local-templates')->assertSuccessful();

    $template = Template::where('slug', $slug)->first();
    $template->forceFill(['name' => 'Edited in the admin'])->save();

    $this->artisan('formy:seed-local-templates')->assertSuccessful();

    expect(Template::count())->toBe(count($catalog));
    expect(Template::where('slug', $slug)->first()->name)->toBe('Edited in the admin');
});

it('only seeds the requested slugs with --only', function () {
    $catalog = SeedLocalTemplatesCommand::catalog();
    if ($catalog === []) {
        $this->markTestSkipped('Every local template is Formy-owned: nothing is seeded.');
    }
    $slug = $catalog[0]['slug'];

    DB::table('templates')->delete();
    $this->artisan('formy:seed-local-templates', ['--only' => $slug])->assertSuccessful();

    expect(Template::count())->toBe(1);
    expect(Template::first()->slug)->toBe($slug);
});

it('writes nothing on --dry-run', function () {
    DB::table('templates')->delete();
    $this->artisan('formy:seed-local-templates', ['--dry-run' => true])->assertSuccessful();

    expect(Template::count())->toBe(0);
});

it('lists seeded templates on the public catalog endpoint', function () {
    $seeded = collect(SeedLocalTemplatesCommand::catalog())->pluck('slug');

    if ($seeded->isEmpty()) {
        $this->markTestSkipped('Every local template is Formy-owned: nothing is seeded.');
    }

    expect(Template::whereIn('slug', $seeded)->count())->toBe($seeded->count());

    $response = $this->getJson('/templates?summary=true');
    $response->assertSuccessful();

    expect($seeded->diff(collect($response->json())->pluck('slug'))->values()->all())->toBe([]);
});

it('adds the equipment service log to an existing catalog without replacing rows', function () {
    $slug = 'equipment-maintenance-service-log-form-template';
    RepoTemplates::skipOnceOwned($slug);
    DB::table('templates')->where('slug', $slug)->delete();
    $existing = DB::table('templates')->orderBy('id')->get()->toArray();
    $migration = require database_path('migrations/2026_09_06_160016_seed_equipment_maintenance_service_log_template.php');

    $migration->up();

    expect(DB::table('templates')->where('slug', '!=', $slug)->orderBy('id')->get()->toArray())->toEqual($existing);
    $expected = collect(SeedLocalTemplatesCommand::catalog())->firstWhere('slug', $slug);
    $this->getJson("/templates/{$slug}")
        ->assertSuccessful()
        ->assertJsonPath('slug', $slug)
        ->assertJsonPath('structure.properties', $expected['structure']['properties']);

    DB::table('templates')->where('slug', $slug)->update(['name' => 'Editorial service log']);
    $migration->up();
    $migration->down();
    expect(DB::table('templates')->where('slug', $slug)->value('name'))->toBe('Editorial service log');
});

it('adds the freelance service agreement without replacing rows or losing fields', function () {
    $slug = 'freelance-service-agreement-form-template';
    RepoTemplates::skipOnceOwned($slug);
    DB::table('templates')->where('slug', $slug)->delete();
    $existing = DB::table('templates')->orderBy('id')->get()->toArray();
    $migration = require database_path('migrations/2026_09_06_200500_seed_freelance_service_agreement_template.php');

    $migration->up();

    expect(DB::table('templates')->where('slug', '!=', $slug)->orderBy('id')->get()->toArray())->toEqual($existing);
    $expected = collect(SeedLocalTemplatesCommand::catalog())->firstWhere('slug', $slug);
    $this->getJson("/templates/{$slug}")
        ->assertSuccessful()
        ->assertJsonPath('slug', $slug)
        ->assertJsonPath('structure.properties', $expected['structure']['properties'])
        ->assertJsonPath('types', ['legal_forms']);

    $properties = collect($expected['structure']['properties']);
    expect($properties)->toHaveCount(30);
    expect($properties->pluck('id')->unique())->toHaveCount(30);
    expect($properties->firstWhere('id', 'freelance-fee-amount')['min_value'])->toBe(0);
    expect($properties->firstWhere('id', 'freelance-client-decision')['select']['options'])->toHaveCount(3);
    expect($properties->firstWhere('id', 'freelance-client-signature')['required'])->toBeFalse();

    DB::table('templates')->where('slug', $slug)->update(['name' => 'Editorial freelance agreement']);
    $migration->up();
    $migration->down();
    expect(DB::table('templates')->where('slug', $slug)->value('name'))->toBe('Editorial freelance agreement');
});

it('adds the incoming quality inspection template while keeping measurement and criterion separate', function () {
    $slug = 'incoming-quality-inspection-form-template';
    RepoTemplates::skipOnceOwned($slug);
    DB::table('templates')->where('slug', $slug)->delete();
    $existing = DB::table('templates')->orderBy('id')->get()->toArray();
    $migration = require database_path('migrations/2026_09_06_223000_seed_incoming_quality_inspection_template.php');

    $migration->up();

    expect(DB::table('templates')->where('slug', '!=', $slug)->orderBy('id')->get()->toArray())->toEqual($existing);
    $expected = collect(SeedLocalTemplatesCommand::catalog())->firstWhere('slug', $slug);
    $this->getJson("/templates/{$slug}")
        ->assertSuccessful()
        ->assertJsonPath('slug', $slug)
        ->assertJsonPath('structure.properties', $expected['structure']['properties'])
        ->assertJsonPath('types', ['inspection_forms', 'report_forms'])
        ->assertJsonPath('industries', ['manufacturing_forms']);

    $properties = collect($expected['structure']['properties']);
    expect($properties)->toHaveCount(34);
    expect($properties->pluck('id')->unique())->toHaveCount(34);

    // The observed value and the documented acceptance criterion must stay two
    // separate required fields, otherwise the record cannot be audited later.
    $measured = $properties->firstWhere('id', 'incoming-measured-result');
    $criterion = $properties->firstWhere('id', 'incoming-acceptance-criterion');
    expect($measured)->not->toBeNull();
    expect($criterion)->not->toBeNull();
    expect($measured['required'])->toBeTrue();
    expect($criterion['required'])->toBeTrue();
    expect($measured['id'])->not->toBe($criterion['id']);

    // A check can be recorded as failed or unassessed, and the disposition is a
    // separate authorized decision rather than an automatic consequence.
    expect(collect($properties->firstWhere('id', 'incoming-check-outcome')['select']['options'])->pluck('id')->all())
        ->toBe(['pass', 'fail', 'not-assessed']);
    expect(collect($properties->firstWhere('id', 'incoming-disposition')['select']['options'])->pluck('id')->all())
        ->toBe(['accept', 'hold-pending-review', 'reject-pending-authorized-review']);
    expect($properties->firstWhere('id', 'incoming-disposition-authorized-by')['required'])->toBeTrue();

    // Retests are linked new records, never an overwrite of the failed one.
    expect(collect($properties->firstWhere('id', 'incoming-record-type')['select']['options'])->pluck('id')->all())
        ->toBe(['initial-inspection', 'retest']);
    expect($properties->firstWhere('id', 'incoming-linked-record-reference')['required'])->toBeFalse();

    // Quantities cannot be negative and the unsigned, upload-free path stays usable.
    expect($properties->firstWhere('id', 'incoming-received-quantity')['min_value'])->toBe(0);
    expect($properties->firstWhere('id', 'incoming-inspected-quantity')['min_value'])->toBe(0);
    expect($properties->firstWhere('id', 'incoming-nonconforming-quantity')['min_value'])->toBe(0);
    expect($properties->firstWhere('id', 'incoming-inspector-signature')['required'])->toBeFalse();
    expect($properties->firstWhere('id', 'incoming-evidence-photo')['required'])->toBeFalse();
    expect($properties->firstWhere('id', 'incoming-supplier-document')['required'])->toBeFalse();

    // The completion text must not present a stored record as an accepted lot.
    expect($expected['structure']['submitted_text'])->not->toContain('שוחרר');
    expect($expected['structure']['submitted_text'])->toContain('אינה שחרור מלאי');

    DB::table('templates')->where('slug', $slug)->update(['name' => 'Editorial incoming inspection']);
    $migration->up();
    $migration->down();
    expect(DB::table('templates')->where('slug', $slug)->value('name'))->toBe('Editorial incoming inspection');
});

it('adds the wedding planning brief while separating booked vendors from open decisions', function () {
    $slug = 'wedding-planning-brief-form-template';
    RepoTemplates::skipOnceOwned($slug);
    DB::table('templates')->where('slug', $slug)->delete();
    $existing = DB::table('templates')->orderBy('id')->get()->toArray();
    $migration = require database_path('migrations/2026_09_07_061500_seed_wedding_planning_brief_template.php');

    $migration->up();

    expect(DB::table('templates')->where('slug', '!=', $slug)->orderBy('id')->get()->toArray())->toEqual($existing);
    $expected = collect(SeedLocalTemplatesCommand::catalog())->firstWhere('slug', $slug);
    $this->getJson("/templates/{$slug}")
        ->assertSuccessful()
        ->assertJsonPath('slug', $slug)
        ->assertJsonPath('structure.properties', $expected['structure']['properties'])
        ->assertJsonPath('types', ['questionnaire_templates', 'proposal_forms'])
        ->assertJsonPath('industries', ['event_planning_forms']);

    $properties = collect($expected['structure']['properties']);
    expect($properties)->toHaveCount(35);
    expect($properties->pluck('id')->unique())->toHaveCount(35);

    // Already-booked suppliers and still-open categories must stay two separate
    // fields; merged into one the planner cannot tell a booking from a wish.
    $booked = $properties->firstWhere('id', 'wedding-booked-vendor-categories');
    $open = $properties->firstWhere('id', 'wedding-open-vendor-categories');
    expect($booked)->not->toBeNull();
    expect($open)->not->toBeNull();
    expect($booked['id'])->not->toBe($open['id']);
    expect($booked['type'])->toBe('multi_select');
    expect($open['type'])->toBe('multi_select');
    expect(collect($booked['multi_select']['options'])->pluck('id')->all())
        ->toBe(collect($open['multi_select']['options'])->pluck('id')->all());

    // Requested services and what is actually agreed are also separate, so an
    // ask is never recorded as accepted scope.
    $requested = $properties->firstWhere('id', 'wedding-requested-planner-services');
    $engagement = $properties->firstWhere('id', 'wedding-engagement-status');
    expect($requested['required'])->toBeTrue();
    expect($engagement['required'])->toBeTrue();
    expect(collect($engagement['select']['options'])->pluck('id')->all())->toBe([
        'engagement-none',
        'engagement-intro-call',
        'engagement-proposal-received',
        'engagement-partial-signed',
        'engagement-signed',
    ]);

    // Undecided is an explicit, recordable answer for date, venue and budget.
    expect(collect($properties->firstWhere('id', 'wedding-date-status')['select']['options'])->pluck('id')->all())
        ->toContain('date-undecided');
    expect(collect($properties->firstWhere('id', 'wedding-venue-status')['select']['options'])->pluck('id')->all())
        ->toContain('venue-searching');
    expect(collect($properties->firstWhere('id', 'wedding-budget-status')['select']['options'])->pluck('id')->all())
        ->toContain('budget-undecided');
    expect($properties->firstWhere('id', 'wedding-target-date')['required'])->toBeFalse();
    expect($properties->firstWhere('id', 'wedding-venue-name')['required'])->toBeFalse();
    expect($properties->firstWhere('id', 'wedding-budget-range')['required'])->toBeFalse();

    // Guest counts are a number only, never an identified guest list, and the
    // unsigned upload-free path stays usable on the free plan.
    expect($properties->firstWhere('id', 'wedding-guest-count-estimate')['min_value'])->toBe(0);
    expect($properties->firstWhere('id', 'wedding-brief-confirmation')['required'])->toBeFalse();
    expect($properties->firstWhere('id', 'wedding-inspiration-files')['required'])->toBeFalse();
    expect($properties->pluck('type'))->not->toContain('password');

    // The success screen must not present a stored brief as a booking.
    expect($expected['structure']['submitted_text'])->toContain('אינה שריון תאריך');
    expect($expected['structure']['submitted_text'])->not->toContain('הוזמן');

    DB::table('templates')->where('slug', $slug)->update(['name' => 'Editorial wedding brief']);
    $migration->up();
    $migration->down();
    expect(DB::table('templates')->where('slug', $slug)->value('name'))->toBe('Editorial wedding brief');
});

it('adds the creative project brief while keeping unknown scope and unverified rights unresolved', function () {
    $slug = 'creative-project-brief-form-template';
    RepoTemplates::skipOnceOwned($slug);
    DB::table('templates')->where('slug', $slug)->delete();
    $existing = DB::table('templates')->orderBy('id')->get()->toArray();
    $migration = require database_path('migrations/2026_09_07_070500_seed_creative_project_brief_template.php');

    $migration->up();

    expect(DB::table('templates')->where('slug', '!=', $slug)->orderBy('id')->get()->toArray())->toEqual($existing);
    $expected = collect(SeedLocalTemplatesCommand::catalog())->firstWhere('slug', $slug);
    $this->getJson("/templates/{$slug}")
        ->assertSuccessful()
        ->assertJsonPath('slug', $slug)
        ->assertJsonPath('structure.properties', $expected['structure']['properties'])
        ->assertJsonPath('types', ['content_forms', 'questionnaire_templates'])
        ->assertJsonPath('industries', ['marketing_forms', 'seo_forms']);

    $properties = collect($expected['structure']['properties']);
    expect($properties)->toHaveCount(43);
    expect($properties->pluck('id')->unique())->toHaveCount(43);
    expect($properties->pluck('id')->filter(fn ($id) => ! str_starts_with($id, 'creative-')))->toBeEmpty();

    // A designer must be able to read audience, message, deliverable and
    // decision-maker off the saved record, so those four stay required.
    foreach (['creative-audience-primary', 'creative-core-message', 'creative-deliverables', 'creative-approver-status'] as $id) {
        expect($properties->firstWhere('id', $id)['required'])->toBeTrue();
    }
    expect($properties->firstWhere('id', 'creative-business-objective')['required'])->toBeTrue();

    // What was already agreed and what is merely requested are separate fields,
    // so a new ask is never read back as committed scope.
    $agreed = $properties->firstWhere('id', 'creative-scope-agreement-status');
    $requested = $properties->firstWhere('id', 'creative-deliverables');
    expect($agreed['id'])->not->toBe($requested['id']);
    expect($agreed['required'])->toBeTrue();
    expect(collect($agreed['select']['options'])->pluck('id')->all())->toBe([
        'scope-request-only',
        'scope-partially-agreed',
        'scope-agreed-pending-brief',
    ]);
    expect($properties->firstWhere('id', 'creative-agreed-scope-notes')['required'])->toBeFalse();

    // Unknown is an explicit recordable answer and every dependent detail field
    // stays optional, so nothing is silently defaulted.
    $unknowns = [
        'creative-approver-status' => 'approver-undecided',
        'creative-audience-maturity' => 'audience-unknown',
        'creative-format-status' => 'format-unknown',
        'creative-copy-status' => 'copy-not-written',
        'creative-assets-status' => 'assets-unknown',
        'creative-deadline-status' => 'deadline-undecided',
        'creative-rights-declaration' => 'rights-not-checked',
    ];
    foreach ($unknowns as $field => $option) {
        $property = $properties->firstWhere('id', $field);
        expect($property['required'])->toBeTrue();
        expect(collect($property['select']['options'])->pluck('id')->all())->toContain($option);
    }
    foreach (['creative-approver-name', 'creative-format-details', 'creative-target-date', 'creative-brand-guidelines-link'] as $id) {
        expect($properties->firstWhere('id', $id)['required'])->toBeFalse();
    }

    // Rights are a declaration by the requester; the template must not imply a
    // check. Quantity cannot go negative and the unsigned free path stays open.
    expect($properties->firstWhere('id', 'creative-deliverable-quantity')['min_value'])->toBe(0);
    expect($properties->firstWhere('id', 'creative-brief-confirmation')['required'])->toBeFalse();
    expect($properties->firstWhere('id', 'creative-assets-upload')['required'])->toBeFalse();
    expect($properties->pluck('type'))->not->toContain('password');

    // The success screen must not present a stored brief as a quote, an agreed
    // scope, an approved direction or a rights check.
    $submitted = $expected['structure']['submitted_text'];
    expect($submitted)->toContain('אינה הצעת מחיר');
    expect($submitted)->toContain('אינה אישור כיוון עיצובי');
    expect($submitted)->toContain('אינה בדיקה של זכויות שימוש');

    DB::table('templates')->where('slug', $slug)->update(['name' => 'Editorial creative brief']);
    $migration->up();
    $migration->down();
    expect(DB::table('templates')->where('slug', $slug)->value('name'))->toBe('Editorial creative brief');
});

it('adds the exhibitor booth application while keeping every request unassigned and unverified', function () {
    $slug = 'event-exhibitor-application-form-template';
    RepoTemplates::skipOnceOwned($slug);
    DB::table('templates')->where('slug', $slug)->delete();
    $existing = DB::table('templates')->orderBy('id')->get()->toArray();
    $migration = require database_path('migrations/2026_09_07_073000_seed_event_exhibitor_application_template.php');

    $migration->up();

    expect(DB::table('templates')->where('slug', '!=', $slug)->orderBy('id')->get()->toArray())->toEqual($existing);
    $expected = collect(SeedLocalTemplatesCommand::catalog())->firstWhere('slug', $slug);
    $this->getJson("/templates/{$slug}")
        ->assertSuccessful()
        ->assertJsonPath('slug', $slug)
        ->assertJsonPath('structure.properties', $expected['structure']['properties'])
        ->assertJsonPath('types', ['application_forms', 'registration_forms'])
        ->assertJsonPath('industries', ['event_forms', 'event_planning_forms']);

    $properties = collect($expected['structure']['properties']);
    expect($properties)->toHaveCount(52);
    expect($properties->pluck('id')->unique())->toHaveCount(52);
    expect($properties->pluck('id')->filter(fn ($id) => ! str_starts_with($id, 'exhibitor-')))->toBeEmpty();

    // An organizer cannot judge fit or capacity without what is exhibited, the
    // requested footprint, the utility draw and who is reachable on site.
    foreach ([
        'exhibitor-offering-description',
        'exhibitor-activity-type',
        'exhibitor-booth-size-preference',
        'exhibitor-booth-type',
        'exhibitor-power-needed',
        'exhibitor-setup-window',
        'exhibitor-teardown-timing',
        'exhibitor-onsite-contact-name',
        'exhibitor-onsite-contact-phone',
    ] as $id) {
        expect($properties->firstWhere('id', $id)['required'])->toBeTrue();
    }

    // Requested capacity is never recorded as allocated. Raised power opens a
    // technical review, and its numeric detail stays optional so an applicant
    // who does not know the load is not forced to invent one.
    $power = $properties->firstWhere('id', 'exhibitor-power-needed');
    expect(collect($power['select']['options'])->pluck('id')->all())->toBe([
        'power-none',
        'power-standard',
        'power-high',
        'power-unknown',
    ]);
    foreach (['exhibitor-power-load-watts', 'exhibitor-power-equipment', 'exhibitor-booth-area-sqm'] as $id) {
        expect($properties->firstWhere('id', $id)['required'])->toBeFalse();
    }

    // "Not known yet" is a recordable answer on every required decision field,
    // and each dependent detail field stays optional.
    $unknowns = [
        'exhibitor-previous-participation' => 'participation-unknown',
        'exhibitor-restricted-items' => 'restricted-unsure',
        'exhibitor-booth-type' => 'booth-type-undecided',
        'exhibitor-power-needed' => 'power-unknown',
        'exhibitor-internet-needed' => 'internet-unknown',
        'exhibitor-water-needed' => 'water-unknown',
        'exhibitor-insurance-declaration' => 'insurance-unknown',
        'exhibitor-permits-declaration' => 'permits-unknown',
        'exhibitor-terms-version' => 'terms-not-received',
    ];
    foreach ($unknowns as $field => $option) {
        $property = $properties->firstWhere('id', $field);
        expect($property['required'])->toBeTrue();
        expect(collect($property['select']['options'])->pluck('id')->all())->toContain($option);
    }
    foreach (['exhibitor-restricted-note', 'exhibitor-food-note', 'exhibitor-location-preference', 'exhibitor-adjacency-request'] as $id) {
        expect($properties->firstWhere('id', $id)['required'])->toBeFalse();
    }

    // Insurance, permits and food handling are applicant declarations. Documents
    // must never be a blanket business-licence upload, so the file and signature
    // fields stay optional and the unsigned free path stays open.
    foreach (['exhibitor-documents', 'exhibitor-signature'] as $id) {
        expect($properties->firstWhere('id', $id)['required'])->toBeFalse();
    }
    expect($properties->firstWhere('id', 'exhibitor-documents')['help'])->toContain('אין להעלות רישיון עסק');
    expect($properties->firstWhere('id', 'exhibitor-food-note')['help'])->toContain('אינה רישיון');
    expect($properties->firstWhere('id', 'exhibitor-staff-count')['min_value'])->toBe(0);
    expect($properties->firstWhere('id', 'exhibitor-booth-area-sqm')['min_value'])->toBe(0);
    expect($properties->pluck('type'))->not->toContain('password');

    // The applicant has to actively confirm the pending state before sending.
    expect($properties->firstWhere('id', 'exhibitor-pending-acknowledgement')['required'])->toBeTrue();
    expect($properties->firstWhere('id', 'exhibitor-pending-acknowledgement')['type'])->toBe('checkbox');

    // The success screen must describe a pending application, never an assigned
    // booth, a reserved location or an approved utility connection.
    $submitted = $expected['structure']['submitted_text'];
    expect($submitted)->toContain('ממתינה לבדיקת המפיק ואינה מאושרת');
    expect($submitted)->toContain('אינה הקצאת דוכן');
    expect($submitted)->toContain('אינה שריון מיקום או שטח');
    expect($submitted)->toContain('אינה אישור חשמל או תשתית');
    expect($submitted)->toContain('אינה אישור רישוי או בטיחות');

    DB::table('templates')->where('slug', $slug)->update(['name' => 'Editorial exhibitor application']);
    $migration->up();
    $migration->down();
    expect(DB::table('templates')->where('slug', $slug)->value('name'))->toBe('Editorial exhibitor application');
});

it('adds the instrument calibration log while keeping a record from ever reading as a certificate', function () {
    $slug = 'instrument-calibration-log-form-template';
    RepoTemplates::skipOnceOwned($slug);
    DB::table('templates')->where('slug', $slug)->delete();
    $existing = DB::table('templates')->orderBy('id')->get()->toArray();
    $migration = require database_path('migrations/2026_09_07_101500_seed_instrument_calibration_log_template.php');

    $migration->up();

    expect(DB::table('templates')->where('slug', '!=', $slug)->orderBy('id')->get()->toArray())->toEqual($existing);
    $expected = collect(SeedLocalTemplatesCommand::catalog())->firstWhere('slug', $slug);
    $this->getJson("/templates/{$slug}")
        ->assertSuccessful()
        ->assertJsonPath('slug', $slug)
        ->assertJsonPath('structure.properties', $expected['structure']['properties'])
        ->assertJsonPath('types', ['tracking_forms', 'inspection_forms'])
        ->assertJsonPath('industries', ['manufacturing_forms']);

    $properties = collect($expected['structure']['properties']);
    expect($properties)->toHaveCount(55);
    expect($properties->pluck('id')->unique())->toHaveCount(55);
    expect($properties->pluck('id')->filter(fn ($id) => ! str_starts_with($id, 'calibration-')))->toBeEmpty();

    // A reading is meaningless without the instrument it came from, the method
    // it followed, the reference it was compared against and the unit it is in.
    foreach ([
        'calibration-asset-id',
        'calibration-location',
        'calibration-date',
        'calibration-technician-name',
        'calibration-procedure-reference',
        'calibration-reference-standard',
        'calibration-measurement-unit',
        'calibration-expected-value',
        'calibration-observed-value',
        'calibration-result',
        'calibration-result-basis',
        'calibration-instrument-disposition',
    ] as $id) {
        expect($properties->firstWhere('id', $id)['required'])->toBeTrue();
    }

    // One unit governs the expected value, the observed value and the tolerance,
    // so a record can never compare millimetres against centimetres.
    $unit = $properties->firstWhere('id', 'calibration-measurement-unit');
    expect($unit['type'])->toBe('select');
    expect(collect($unit['select']['options'])->pluck('id')->all())->toContain('unit-other');
    expect($unit['help'])->toContain('שלושת הערכים המספריים');
    expect($properties->firstWhere('id', 'calibration-unit-other')['required'])->toBeFalse();

    // The form records a human judgment; it never computes one. The tolerance is
    // supplied by the process owner and is optional because it may not exist.
    $result = $properties->firstWhere('id', 'calibration-result');
    expect(collect($result['select']['options'])->pluck('id')->all())->toBe([
        'result-within-tolerance',
        'result-out-of-tolerance',
        'result-undetermined',
        'result-aborted',
    ]);
    expect($result['help'])->toContain('אינו משווה');
    $toleranceDefined = $properties->firstWhere('id', 'calibration-tolerance-defined');
    expect($toleranceDefined['required'])->toBeTrue();
    expect(collect($toleranceDefined['select']['options'])->pluck('id')->all())->toBe([
        'tolerance-defined-yes',
        'tolerance-defined-no',
        'tolerance-defined-unknown',
    ]);
    expect($toleranceDefined['help'])->toContain('אינו מציע ערכי סטייה');
    expect($properties->firstWhere('id', 'calibration-tolerance-value')['required'])->toBeFalse();
    expect($properties->firstWhere('id', 'calibration-deviation-value')['help'])->toContain('אינו מחשב');

    // "Not known" stays recordable wherever it can honestly occur, rather than
    // pushing a technician into inventing a traceability chain or an owner.
    $unknowns = [
        'calibration-instrument-status' => 'status-unknown',
        'calibration-procedure-owner' => 'procedure-owner-unknown',
        'calibration-reference-traceability' => 'traceability-unknown',
        'calibration-tolerance-defined' => 'tolerance-defined-unknown',
        'calibration-followup-required' => 'followup-unknown',
        'calibration-next-review-basis' => 'next-review-undecided',
    ];
    foreach ($unknowns as $field => $option) {
        $property = $properties->firstWhere('id', $field);
        expect($property['required'])->toBeTrue();
        expect(collect($property['select']['options'])->pluck('id')->all())->toContain($option);
    }
    expect(collect($properties->firstWhere('id', 'calibration-reference-traceability')['select']['options'])->pluck('id')->all())
        ->toContain('traceability-none');

    // An out-of-tolerance result must stay a first-class, visible outcome, and a
    // retest is a separate dated record that points back at the failing one.
    expect(collect($properties->firstWhere('id', 'calibration-record-type')['select']['options'])->pluck('id')->all())
        ->toContain('record-retest');
    expect($properties->firstWhere('id', 'calibration-previous-record-id')['help'])->toContain('אינו מאחזר');
    expect(collect($properties->firstWhere('id', 'calibration-instrument-disposition')['select']['options'])->pluck('id')->all())
        ->toContain('disposition-quarantine');

    // No automatic due-date reminder is promised anywhere.
    expect($properties->firstWhere('id', 'calibration-next-review-date')['help'])->toContain('אינו שולח תזכורת');
    expect($properties->firstWhere('id', 'calibration-reference-valid-until')['help'])->toContain('אינו מתריע');

    // The unsigned, upload-free path stays open on a plan without file upload.
    foreach (['calibration-external-certificate', 'calibration-technician-signature'] as $id) {
        expect($properties->firstWhere('id', $id)['required'])->toBeFalse();
    }
    expect($properties->firstWhere('id', 'calibration-external-certificate')['help'])->toContain('Free');
    expect($properties->firstWhere('id', 'calibration-technician-signature')['help'])->toContain('אינה תעודת כיול');
    expect($properties->firstWhere('id', 'calibration-tolerance-value')['min_value'])->toBe(0);
    expect($properties->pluck('type'))->not->toContain('password');

    // The recorder actively confirms what the record is not.
    $acknowledgement = $properties->firstWhere('id', 'calibration-record-acknowledgement');
    expect($acknowledgement['type'])->toBe('checkbox');
    expect($acknowledgement['required'])->toBeTrue();

    // The success screen describes a saved internal record and denies every
    // certification, arithmetic and scheduling claim the ticket rules out.
    $submitted = $expected['structure']['submitted_text'];
    expect($submitted)->toContain('אינה תעודת כיול');
    expect($submitted)->toContain('אינה אישור תקינות');
    expect($submitted)->toContain('אינה הסמכה או אקרדיטציה');
    expect($submitted)->toContain('אינה חישוב תקין או חורג');
    expect($submitted)->toContain('אינה קביעת מועד כיול הבא');

    DB::table('templates')->where('slug', $slug)->update(['name' => 'Editorial calibration log']);
    $migration->up();
    $migration->down();
    expect(DB::table('templates')->where('slug', $slug)->value('name'))->toBe('Editorial calibration log');
});

it('adds the event equipment rental template while keeping unaccepted terms from reading as an agreement', function () {
    $slug = 'event-equipment-rental-form-template';
    RepoTemplates::skipOnceOwned($slug);
    DB::table('templates')->where('slug', $slug)->delete();
    $existing = DB::table('templates')->orderBy('id')->get()->toArray();
    $migration = require database_path('migrations/2026_09_07_120500_seed_event_equipment_rental_template.php');

    $migration->up();

    expect(DB::table('templates')->where('slug', '!=', $slug)->orderBy('id')->get()->toArray())->toEqual($existing);
    $expected = collect(SeedLocalTemplatesCommand::catalog())->firstWhere('slug', $slug);
    $this->getJson("/templates/{$slug}")
        ->assertSuccessful()
        ->assertJsonPath('slug', $slug)
        ->assertJsonPath('structure.properties', $expected['structure']['properties'])
        ->assertJsonPath('types', ['legal_forms', 'order_forms'])
        ->assertJsonPath('industries', ['event_planning_forms', 'services_forms']);

    $properties = collect($expected['structure']['properties']);
    expect($properties)->toHaveCount(70);
    expect($properties->pluck('id')->unique())->toHaveCount(70);
    expect($properties->pluck('id')->filter(fn ($id) => ! str_starts_with($id, 'rental-')))->toBeEmpty();

    // Every option label is unique across the whole form, so a radio can always
    // be addressed unambiguously by its visible label.
    $labels = $properties->flatMap(fn ($p) => collect($p['select']['options'] ?? $p['multi_select']['options'] ?? [])->pluck('name'));
    expect($labels->unique())->toHaveCount($labels->count());

    // A rental is only legible when the item, the quantity, the period, the place
    // and the terms the customer is asked to accept are all present.
    foreach ([
        'rental-record-reference',
        'rental-record-stage',
        'rental-record-date',
        'rental-supplier-name',
        'rental-customer-name',
        'rental-item-category',
        'rental-item-description',
        'rental-item-quantity',
        'rental-item-unit',
        'rental-condition-at-handover-out',
        'rental-start-date',
        'rental-end-date',
        'rental-event-address',
        'rental-logistics-mode',
        'rental-currency',
        'rental-deposit-status',
        'rental-return-terms',
        'rental-damage-process',
        'rental-cancellation-terms',
        'rental-customer-decision',
        'rental-recording-acknowledgement',
    ] as $id) {
        expect($properties->firstWhere('id', $id)['required'])->toBeTrue();
    }

    // The four stages are what separate a request from accepted terms, from an
    // actual handover, from a return. They are one field, in this exact order.
    $stage = $properties->firstWhere('id', 'rental-record-stage');
    expect(collect($stage['select']['options'])->pluck('id')->all())->toBe([
        'stage-request',
        'stage-terms',
        'stage-handover',
        'stage-return',
    ]);
    expect($stage['help'])->toContain('אין בטופס עריכה של רשומה קיימת');

    // Unsigned terms never read as a completed agreement: acceptance is an
    // explicit choice among states that include not-yet-presented and declined.
    $decision = $properties->firstWhere('id', 'rental-customer-decision');
    expect(collect($decision['select']['options'])->pluck('id')->all())->toBe([
        'decision-not-presented',
        'decision-pending',
        'decision-accepted',
        'decision-changes-requested',
        'decision-declined',
    ]);
    expect($properties->firstWhere('id', 'rental-customer-decision-date')['required'])->toBeFalse();

    // No deposit is ever captured, refunded or netted against damage, so the
    // status list offers no automatic deduction and the claim is only a claim.
    $depositStatus = $properties->firstWhere('id', 'rental-deposit-status');
    expect(collect($depositStatus['select']['options'])->pluck('id')->all())->toBe([
        'deposit-none',
        'deposit-agreed-not-collected',
        'deposit-collected',
        'deposit-collected-partial',
        'deposit-returned',
        'deposit-returned-partial',
        'deposit-unknown',
    ]);
    expect($depositStatus['help'])->toContain('אינו מקזז');
    $claim = $properties->firstWhere('id', 'rental-damage-claim-amount');
    expect($claim['required'])->toBeFalse();
    expect($claim['min_value'])->toBe(0);
    expect($claim['help'])->toContain('ולא ניכוי שבוצע');

    // A disagreement is recorded from both sides rather than resolved.
    expect(collect($properties->firstWhere('id', 'rental-damage-dispute')['select']['options'])->pluck('id')->all())->toBe([
        'dispute-none',
        'dispute-extent',
        'dispute-responsibility',
        'dispute-in-progress',
        'dispute-unknown',
    ]);
    expect(collect($properties->firstWhere('id', 'rental-return-condition')['select']['options'])->pluck('id')->all())->toContain('return-damage-disputed');

    // Quantities are counted by a person and never derived: ordered is at least
    // one item, while handed over, returned and missing may legitimately be zero.
    expect($properties->firstWhere('id', 'rental-item-quantity')['min_value'])->toBe(1);
    foreach (['rental-handover-quantity', 'rental-returned-quantity', 'rental-missing-quantity'] as $id) {
        expect($properties->firstWhere('id', $id)['min_value'])->toBe(0);
        expect($properties->firstWhere('id', $id)['required'])->toBeFalse();
    }
    expect($properties->firstWhere('id', 'rental-missing-quantity')['help'])->toContain('אינו מחשב אותו');

    // Money is entered, never calculated, and the currency is always explicit.
    expect(collect($properties->firstWhere('id', 'rental-currency')['select']['options'])->pluck('id')->all())->toBe([
        'currency-ils',
        'currency-usd',
        'currency-eur',
    ]);
    foreach (['rental-price-amount', 'rental-deposit-amount'] as $id) {
        expect($properties->firstWhere('id', $id)['min_value'])->toBe(0);
        expect($properties->firstWhere('id', $id)['required'])->toBeFalse();
    }
    expect($properties->firstWhere('id', 'rental-price-vat')['help'])->toContain('אינו מחשב מע"מ');

    // Nothing in the form pretends to know stock, and no field claims availability.
    expect($properties->firstWhere('id', 'rental-additional-items')['help'])->toContain('אינו מנהל אותם כמלאי');

    // The unsigned, upload-free path stays open on a plan without file upload.
    foreach ([
        'rental-terms-attachment',
        'rental-handover-photos',
        'rental-return-photos',
        'rental-customer-signature',
        'rental-supplier-signature',
    ] as $id) {
        expect($properties->firstWhere('id', $id)['required'])->toBeFalse();
    }
    expect($properties->firstWhere('id', 'rental-terms-attachment')['help'])->toContain('Free');
    expect($properties->firstWhere('id', 'rental-customer-signature')['help'])->toContain('אינה אימות זהות מוסמך');
    expect($properties->pluck('type'))->not->toContain('password');

    // The recorder actively confirms what the record is not.
    $acknowledgement = $properties->firstWhere('id', 'rental-recording-acknowledgement');
    expect($acknowledgement['type'])->toBe('checkbox');
    expect($acknowledgement['required'])->toBeTrue();

    // The success screen describes a saved record and denies every booking,
    // stock, money and legal claim the ticket rules out.
    $submitted = $expected['structure']['submitted_text'];
    expect($submitted)->toContain('אינה הזמנה מאושרת');
    expect($submitted)->toContain('אינה שריון ציוד');
    expect($submitted)->toContain('אינה בדיקת זמינות במלאי');
    expect($submitted)->toContain('אינה הסכם השכרה');
    expect($submitted)->toContain('אינה מקזזת נזק');
    expect($submitted)->toContain('עורך דין בישראל');

    DB::table('templates')->where('slug', $slug)->update(['name' => 'Editorial rental terms']);
    $migration->up();
    $migration->down();
    expect(DB::table('templates')->where('slug', $slug)->value('name'))->toBe('Editorial rental terms');
});

it('adds the photo and video publication consent template while keeping a decline a recorded answer', function () {
    $slug = 'photo-video-publication-consent-form-template';
    RepoTemplates::skipOnceOwned($slug);
    DB::table('templates')->where('slug', $slug)->delete();
    $existing = DB::table('templates')->orderBy('id')->get()->toArray();
    $migration = require database_path('migrations/2026_09_07_141500_seed_photo_video_publication_consent_template.php');

    $migration->up();

    expect(DB::table('templates')->where('slug', '!=', $slug)->orderBy('id')->get()->toArray())->toEqual($existing);
    $expected = collect(SeedLocalTemplatesCommand::catalog())->firstWhere('slug', $slug);
    $this->getJson("/templates/{$slug}")
        ->assertSuccessful()
        ->assertJsonPath('slug', $slug)
        ->assertJsonPath('structure.properties', $expected['structure']['properties'])
        ->assertJsonPath('types', ['consent_forms', 'authorization_forms'])
        ->assertJsonPath('industries', ['photography_forms', 'marketing_forms']);

    $properties = collect($expected['structure']['properties']);
    expect($properties)->toHaveCount(60);
    expect($properties->pluck('id')->unique())->toHaveCount(60);
    expect($properties->pluck('id')->filter(fn ($id) => ! str_starts_with($id, 'consent-')))->toBeEmpty();

    // Being photographed is not permission to publish, so the request has to
    // name the media, the purpose, the duration and where a withdrawal goes.
    foreach ([
        'consent-record-reference',
        'consent-record-stage',
        'consent-record-date',
        'consent-organizer-name',
        'consent-organizer-email',
        'consent-project-name',
        'consent-project-description',
        'consent-participant-name',
        'consent-participant-adult-status',
        'consent-media-session-reference',
        'consent-media-description',
        'consent-media-kinds',
        'consent-purpose-category',
        'consent-purpose-details',
        'consent-name-publication',
        'consent-tagging',
        'consent-editing',
        'consent-duration-basis',
        'consent-participant-decision',
        'consent-withdrawal-contact',
        'consent-withdrawal-instructions',
        'consent-recording-acknowledgement',
    ] as $id) {
        expect($properties->firstWhere('id', $id)['required'])->toBeTrue();
    }

    // Each requested use is its own question. There is deliberately no single
    // field that approves them all, which is what lets a participant allow the
    // website while refusing social media.
    $useIds = [
        'consent-use-website',
        'consent-use-social-organic',
        'consent-use-paid-ads',
        'consent-use-print',
        'consent-use-portfolio',
        'consent-use-press-third-party',
        'consent-use-internal',
    ];
    expect($properties->pluck('id')->filter(fn ($id) => str_starts_with($id, 'consent-use-') && $id !== 'consent-use-restrictions')->values()->all())
        ->toBe($useIds);

    foreach ($useIds as $id) {
        $field = $properties->firstWhere('id', $id);
        expect($field['required'])->toBeTrue();
        expect($field['type'])->toBe('select');
        // "Not requested" comes first and "approved" last, so no option that
        // reads as consent can ever be the resting state of the field.
        expect(collect($field['select']['options'])->pluck('id')->all())->toBe([
            'use-not-requested',
            'use-declined',
            'use-approved-limited',
            'use-approved',
        ]);
        expect($field)->not->toHaveKey('value');
        $names = collect($field['select']['options'])->pluck('name');
        expect($names->unique())->toHaveCount($names->count());
    }

    // The seven use fields intentionally share one answer vocabulary; every
    // other option label in the form stays globally unique.
    $others = $properties->reject(fn ($p) => in_array($p['id'], $useIds, true));
    $otherLabels = $others->flatMap(fn ($p) => collect($p['select']['options'] ?? $p['multi_select']['options'] ?? [])->pluck('name'));
    $repeated = $otherLabels->duplicates()->unique()->values();
    expect($repeated->all())->toBe(['לא נכלל בבקשה']);

    // A refusal is a full answer, not a failure to complete the form.
    $decision = $properties->firstWhere('id', 'consent-participant-decision');
    expect(collect($decision['select']['options'])->pluck('id')->all())->toBe([
        'decision-not-presented',
        'decision-pending',
        'decision-declined-all',
        'decision-changes-requested',
        'decision-approved-partial',
        'decision-approved-all',
    ]);

    // The only mandatory checkbox is about understanding the record, so a
    // participant who declines everything is never blocked by a hidden yes.
    $checkboxes = $properties->where('type', 'checkbox');
    expect($checkboxes->pluck('id')->all())->toBe(['consent-recording-acknowledgement']);
    $acknowledgement = $checkboxes->first();
    expect($acknowledgement['required'])->toBeTrue();
    expect($acknowledgement['name'])->toBe('אני מאשר או מאשרת שהבנתי מה הרשומה הזו אינה');
    expect($acknowledgement['help'])->toContain('אינו הסכמה לפרסום');
    foreach (['מסכים לפרסום', 'מאשר את הפרסום', 'הסכמה גורפת'] as $forbidden) {
        expect($acknowledgement['name'])->not->toContain($forbidden);
    }

    // No blanket, unlimited consent is offered at all; the widest option is an
    // explicitly chosen "until withdrawn".
    $duration = $properties->firstWhere('id', 'consent-duration-basis');
    expect(collect($duration['select']['options'])->pluck('id')->all())->toBe([
        'duration-not-agreed',
        'duration-single-project',
        'duration-fixed-period',
        'duration-until-withdrawn',
    ]);
    expect(collect($duration['select']['options'])->pluck('name')->implode(' '))->not->toContain('ללא הגבלת זמן');
    expect($properties->firstWhere('id', 'consent-duration-end-date')['required'])->toBeFalse();

    // Publishing a name and tagging a profile are separate questions from
    // publishing the image, and each keeps a real refusal.
    expect(collect($properties->firstWhere('id', 'consent-name-publication')['select']['options'])->pluck('id')->all())->toBe([
        'name-not-requested',
        'name-none',
        'name-first-only',
        'name-role-only',
        'name-full',
    ]);
    expect(collect($properties->firstWhere('id', 'consent-tagging')['select']['options'])->pluck('id')->all())->toBe([
        'tag-not-requested',
        'tag-declined',
        'tag-approved',
    ]);
    expect(collect($properties->firstWhere('id', 'consent-editing')['select']['options'])->pluck('id')->all())->toBe([
        'edit-not-requested',
        'edit-declined',
        'edit-cosmetic-only',
        'edit-approved',
    ]);

    // Withdrawal is a recorded request with no promised effect and no automatic
    // takedown of anything already published.
    expect(collect($properties->firstWhere('id', 'consent-withdrawal-request-status')['select']['options'])->pluck('id')->all())->toBe([
        'withdrawal-none',
        'withdrawal-full',
        'withdrawal-partial',
        'withdrawal-handled',
    ]);
    expect($properties->firstWhere('id', 'consent-withdrawal-instructions')['help'])->toContain('אינה אוטומטית');
    expect($properties->firstWhere('id', 'consent-withdrawal-response')['help'])->toContain('אינו מוחק פוסטים');

    // The form is written for adults and never claims to have verified age or
    // guardianship.
    $adult = $properties->firstWhere('id', 'consent-participant-adult-status');
    expect(collect($adult['select']['options'])->pluck('id')->all())->toBe([
        'adult-not-stated',
        'adult-confirmed',
        'adult-under-18',
    ]);
    expect($adult['help'])->toContain('אינו מאמת גיל');
    expect($properties->pluck('id'))->not->toContain('consent-guardian-name');

    // The unsigned, upload-free path stays open on a plan without file upload.
    foreach ([
        'consent-media-attachment',
        'consent-participant-signature',
        'consent-organizer-signature',
    ] as $id) {
        expect($properties->firstWhere('id', $id)['required'])->toBeFalse();
    }
    expect($properties->firstWhere('id', 'consent-media-attachment')['help'])->toContain('Free');
    expect($properties->firstWhere('id', 'consent-participant-signature')['help'])->toContain('אינה אימות זהות מוסמך');
    expect($properties->pluck('type'))->not->toContain('password');

    // The success screen denies every claim the ticket rules out.
    $submitted = $expected['structure']['submitted_text'];
    expect($submitted)->toContain('סירוב לפרסום נשמר כתשובה מלאה ותקפה');
    expect($submitted)->toContain('אינה מעבירה זכויות יוצרים');
    expect($submitted)->toContain('אינה מסירה תוכן שכבר פורסם');
    expect($submitted)->toContain('אינה מבטיחה שבקשת ביטול תועיל');
    expect($submitted)->toContain('אינה מאמתת גיל או אפוטרופסות');
    expect($submitted)->toContain('עורך דין בישראל');

    DB::table('templates')->where('slug', $slug)->update(['name' => 'Editorial consent copy']);
    $migration->up();
    $migration->down();
    expect(DB::table('templates')->where('slug', $slug)->value('name'))->toBe('Editorial consent copy');
});
