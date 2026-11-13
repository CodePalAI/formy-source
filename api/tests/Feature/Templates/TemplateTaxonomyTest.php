<?php

use App\Console\Commands\Formy\RepairTemplateTaxonomyCommand;
use App\Console\Commands\Formy\SeedLocalTemplatesCommand;
use App\Models\Template;
use Illuminate\Support\Facades\DB;

/**
 * The template taxonomy is duplicated between client/data/forms/templates/{types,
 * industries}.json (which drives the hub pages and the sitemap) and this app's copy
 * under resources/data/forms/templates (which constrains the categories
 * GenerateTemplateMetadataPrompt may assign to a generated template).
 *
 * They had drifted to 47 vs 96 types and 32 vs 60 industries. The client suite regenerates
 * and compares both files; these specs are the independent API-side half, so the guarantee
 * does not depend on the frontend suite running. Regenerate with
 * `node client/scripts/export-api-taxonomy.mjs`.
 */
it('files every seeded template under a known type', function () {
    $known = Template::getAllTypes()->pluck('slug')->all();

    $unknown = collect(SeedLocalTemplatesCommand::catalog())
        ->flatMap(fn (array $template) => $template['types'] ?? [])
        ->unique()
        ->reject(fn (string $slug) => in_array($slug, $known, true))
        ->values()
        ->all();

    expect($unknown)->toBe([], 'templates filed under unknown types: ' . implode(', ', $unknown));
});

it('files every seeded template under a known industry', function () {
    $known = Template::getAllIndustries()->pluck('slug')->all();

    $unknown = collect(SeedLocalTemplatesCommand::catalog())
        ->flatMap(fn (array $template) => $template['industries'] ?? [])
        ->unique()
        ->reject(fn (string $slug) => in_array($slug, $known, true))
        ->values()
        ->all();

    expect($unknown)->toBe([], 'templates filed under unknown industries: ' . implode(', ', $unknown));
});

it('resolves the categories of a seeded template back to taxonomy entries', function () {
    $seeded = Template::whereIn('slug', array_column(SeedLocalTemplatesCommand::catalog(), 'slug'))->get();

    if ($seeded->isEmpty()) {
        $this->markTestSkipped('Every local template is Formy-owned: nothing is seeded.');
    }

    expect($seeded->filter(fn (Template $template) => !empty($template->types)))->not->toBeEmpty();

    foreach ($seeded as $template) {
        expect($template->getTypes())->toHaveCount(count($template->types ?? []), "{$template->slug}: types");
        expect($template->getIndustries())->toHaveCount(count($template->industries ?? []), "{$template->slug}: industries");
    }
});

it('keys every taxonomy entry by its own slug and names it in Hebrew', function () {
    $taxonomies = [
        'types' => Template::getAllTypes(),
        'industries' => Template::getAllIndustries(),
    ];

    foreach ($taxonomies as $label => $entries) {
        expect($entries)->not->toBeEmpty();

        foreach ($entries as $entry) {
            expect($entry)->toHaveKeys(['name', 'slug', 'meta_title', 'meta_description', 'description']);
            expect($entry['name'])->not->toBe('', "{$label}: {$entry['slug']} has no name");
            expect(preg_match('/\p{Hebrew}/u', $entry['name']))
                ->toBe(1, "{$label}: {$entry['slug']} is not translated (\"{$entry['name']}\")");
        }
    }
});

/**
 * Hub pages list the templates whose `types`/`industries` contain the hub's slug, and the
 * client drops slugs the taxonomy does not know. So a bad slug never errors — the template
 * just stops appearing on a hub it belongs to. 21 live templates carried 20 such slugs.
 * RepairTemplateTaxonomyCommand rewrites them; these specs keep its mapping honest.
 */
it('only maps taxonomy slugs that no hub page exists for', function () {
    foreach (RepairTemplateTaxonomyCommand::replacements() as $column => $replacements) {
        $known = RepairTemplateTaxonomyCommand::knownSlugs($column);

        $redundant = array_values(array_filter(
            array_keys($replacements),
            fn (string $slug) => in_array($slug, $known, true)
        ));

        expect($redundant)->toBe(
            [],
            "{$column}: these slugs already have a hub and must not be rewritten: " . implode(', ', $redundant)
        );
    }
});

it('maps every unknown taxonomy slug onto one that has a hub page', function () {
    foreach (RepairTemplateTaxonomyCommand::replacements() as $column => $replacements) {
        $known = RepairTemplateTaxonomyCommand::knownSlugs($column);

        $dangling = array_values(array_filter(
            array_unique(array_values($replacements)),
            fn (string $slug) => ! in_array($slug, $known, true)
        ));

        expect($dangling)->toBe(
            [],
            "{$column}: replacements point at slugs with no hub: " . implode(', ', $dangling)
        );
    }
});

it('only drops taxonomy slugs that no hub page exists for, and never one it also maps', function () {
    foreach (RepairTemplateTaxonomyCommand::dropped() as $column => $dropped) {
        $known = RepairTemplateTaxonomyCommand::knownSlugs($column);

        $stillKnown = array_values(array_intersect($dropped, $known));
        expect($stillKnown)->toBe(
            [],
            "{$column}: these slugs still have a hub and must not be dropped: " . implode(', ', $stillKnown)
        );

        $mapped = array_keys(RepairTemplateTaxonomyCommand::replacements()[$column] ?? []);
        $alsoMapped = array_values(array_intersect($dropped, $mapped));
        expect($alsoMapped)->toBe(
            [],
            "{$column}: these slugs are both mapped and dropped: " . implode(', ', $alsoMapped)
        );
    }
});

it('repairs a slug list without dropping the categories that were already valid', function () {
    $known = array_fill_keys(['charity_forms', 'education_forms'], true);
    $unmapped = [];

    $repaired = RepairTemplateTaxonomyCommand::repairSlugs(
        ['charity_forms', 'nonprofit_forms', 'education_forms'],
        $known,
        ['nonprofit_forms' => 'charity_forms'],
        $unmapped
    );

    // nonprofit_forms collapses into the charity_forms already on the row.
    expect($repaired)->toBe(['charity_forms', 'education_forms']);
    expect($unmapped)->toBe([]);
});

it('substitutes a mapped slug that the row does not already carry', function () {
    $known = array_fill_keys(['business_forms', 'retail_forms'], true);
    $unmapped = [];

    $repaired = RepairTemplateTaxonomyCommand::repairSlugs(
        ['business_forms', 'wholesale_forms'],
        $known,
        ['wholesale_forms' => 'retail_forms'],
        $unmapped
    );

    expect($repaired)->toBe(['business_forms', 'retail_forms']);
});

it('reports an unknown slug it has no mapping for instead of discarding it', function () {
    $unmapped = [];

    $repaired = RepairTemplateTaxonomyCommand::repairSlugs(
        ['business_forms', 'invented_forms'],
        ['business_forms' => true],
        [],
        $unmapped
    );

    // Left in place so no editorial intent is lost; surfaced so the deploy log shows it.
    expect($repaired)->toBe(['business_forms', 'invented_forms']);
    expect($unmapped)->toBe(['invented_forms']);
});

it('drops a slug whose hub merged into a page no category names', function () {
    $unmapped = [];

    $repaired = RepairTemplateTaxonomyCommand::repairSlugs(
        ['services_forms', 'business_forms'],
        ['services_forms' => true],
        [],
        $unmapped,
        ['business_forms']
    );

    expect($repaired)->toBe(['services_forms']);
    expect($unmapped)->toBe([]);
});

it('leaves an already-repaired slug list untouched so the migration is idempotent', function () {
    $known = array_fill_keys(['charity_forms', 'education_forms'], true);
    $unmapped = [];
    $replacements = ['nonprofit_forms' => 'charity_forms'];

    $once = RepairTemplateTaxonomyCommand::repairSlugs(
        ['charity_forms', 'nonprofit_forms'],
        $known,
        $replacements,
        $unmapped
    );
    $twice = RepairTemplateTaxonomyCommand::repairSlugs($once, $known, $replacements, $unmapped);

    expect($twice)->toBe($once);
});

it('repairs the taxonomy of templates already in the database', function () {
    // Written through the query builder because the command is: the model would
    // regenerate the slug and purify the description on the way in.
    DB::table('templates')->insert([
        'name' => 'Taxonomy repair fixture',
        'slug' => 'taxonomy-repair-fixture',
        'description' => '',
        'creator_id' => null,
        'publicly_listed' => false,
        'created_at' => now(),
        'updated_at' => now(),
        'structure' => json_encode(new stdClass()),
        'questions' => json_encode([]),
        'related_templates' => json_encode([]),
        'industries' => json_encode(['services_forms', 'business_forms', 'wholesale_forms']),
        'types' => json_encode(['request_forms', 'leave_request_forms']),
    ]);

    $this->artisan('formy:repair-template-taxonomy')->assertSuccessful();

    $template = Template::where('slug', 'taxonomy-repair-fixture')->firstOrFail();

    expect($template->industries)->toBe(['services_forms', 'retail_forms']);
    expect($template->types)->toBe(['request_forms', 'leave_forms']);
    expect($template->getIndustries())->toHaveCount(2);
    expect($template->getTypes())->toHaveCount(2);
});

it('takes the web design tag off the software licence request before the repair maps it', function () {
    $insert = fn (string $slug, array $industries) => DB::table('templates')->insert([
        'name' => $slug,
        'slug' => $slug,
        'description' => '',
        'creator_id' => null,
        'publicly_listed' => false,
        'created_at' => now(),
        'updated_at' => now(),
        'structure' => json_encode(new stdClass()),
        'questions' => json_encode([]),
        'related_templates' => json_encode([]),
        'industries' => json_encode($industries),
        'types' => json_encode(['request_forms']),
    ]);
    DB::table('templates')->whereIn('slug', ['software-license-request-form-template', 'web-design-fixture'])->delete();
    $insert('software-license-request-form-template', ['it_forms', 'web_design_forms']);
    $insert('web-design-fixture', ['web_design_forms']);

    (require database_path('migrations/2026_11_05_100000_untag_software_license_request_from_web_design.php'))->up();
    $this->artisan('formy:repair-template-taxonomy')->assertSuccessful();

    expect(Template::where('slug', 'software-license-request-form-template')->firstOrFail()->industries)->toBe(['it_forms']);
    // Any other template keeps the merged hub's meaning, on the marketing hub.
    expect(Template::where('slug', 'web-design-fixture')->firstOrFail()->industries)->toBe(['marketing_forms']);
});

it('repairs the merged hubs\' slugs on rows already in the database', function () {
    DB::table('templates')->insert([
        'name' => 'Hub merge fixture',
        'slug' => 'hub-merge-fixture',
        'description' => '',
        'creator_id' => null,
        'publicly_listed' => false,
        'created_at' => now(),
        'updated_at' => now(),
        'structure' => json_encode(new stdClass()),
        'questions' => json_encode([]),
        'related_templates' => json_encode([]),
        'industries' => json_encode(['business_forms', 'fitness_forms']),
        'types' => json_encode(['rsvp_forms', 'summer_camp_surveys', 'job_application_forms', 'application_forms']),
    ]);

    (require database_path('migrations/2026_11_05_100100_repair_template_taxonomy_after_hub_merges.php'))->up();

    $template = Template::where('slug', 'hub-merge-fixture')->firstOrFail();

    expect($template->industries)->toBe(['sports_forms']);
    expect($template->types)->toBe(['event_registration_forms', 'application_forms']);
});
