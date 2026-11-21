<?php

use App\Console\Commands\Formy\SeedLocalTemplatesCommand;
use App\Models\Template;
use App\Service\Forms\TemplateSourceAttribution;
use App\Service\Templates\TemplateContentFiles;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Http;

/*
 * The childcare hub's three templates (SEO + GEO plan item #28) are new
 * Formy-owned files, client/data/templates/content/<slug>.json with
 * "origin": "formy" and "replaced": "local_only". Production has no
 * `templates` row for them and needs none: the API, and so the MCP template
 * tool that reads GET templates, the sitemap and template attribution, serve
 * the bundled file. These tests read the repository's real files, with no row
 * in the database, which is the state production is in after the deploy
 * (docs/deployment/childcare-templates-2026-10-17.md).
 */

const CHILDCARE_TEMPLATE_SLUGS = [
    'childcare-registration-form-template',
    'childcare-health-and-allergy-form-template',
    'childcare-photo-consent-form-template',
];

beforeEach(function () {
    // Upstream's catalog plays no part in an owned template.
    config(['opnform.show_official_templates' => false]);
    Http::preventStrayRequests();
    Template::query()->whereIn('slug', CHILDCARE_TEMPLATE_SLUGS)->delete();
});

it('has a valid owned file for each template, which the seed command never inserts', function () {
    $files = app(TemplateContentFiles::class);
    foreach (CHILDCARE_TEMPLATE_SLUGS as $slug) {
        expect($files->isOwned($slug))->toBeTrue("{$slug} is not a valid owned file")
            ->and($files->localRecord($slug))->toBeNull()
            ->and($files->ownedRecord($slug)['provenance'])->toBe([
                'origin' => 'formy', 'replaced' => 'local_only', 'revamped_at' => '2026-10-17',
            ]);
    }

    $status = Artisan::call(SeedLocalTemplatesCommand::class, ['--dry-run' => true, '--only' => implode(',', CHILDCARE_TEMPLATE_SLUGS)]);
    $output = Artisan::output();

    expect($status)->toBe(0)
        ->and($output)->toContain('Nothing to seed')
        ->and($output)->not->toContain('would insert');

    $status = Artisan::call(SeedLocalTemplatesCommand::class, ['--only' => implode(',', CHILDCARE_TEMPLATE_SLUGS)]);

    expect($status)->toBe(0)
        ->and(Template::query()->whereIn('slug', CHILDCARE_TEMPLATE_SLUGS)->count())->toBe(0);
});

it('serves each template from its file with no templates row', function (string $slug) {
    $file = app(TemplateContentFiles::class)->content($slug)['template'];

    $response = $this->getJson(route('templates.show', $slug))->assertSuccessful();

    expect($response->json())->toMatchArray([
        'id' => null,
        'slug' => $slug,
        'name' => $file['name'],
        'creator_id' => null,
        'publicly_listed' => true,
        'share_url' => front_url('/templates/' . $slug),
        'updated_at' => '2026-10-16T21:00:00.000000Z',
        'provenance' => ['origin' => 'formy', 'replaced' => 'local_only', 'revamped_at' => '2026-10-17'],
    ])
        ->and($response->json('structure'))->toBe($file['structure'])
        ->and($response->json('industries'))->toContain('childcare_forms');

    // What "Use this template" copies: no payment, signature or upload block.
    $types = array_column($response->json('structure.properties'), 'type');
    expect($types)->not->toContain('payment')
        ->and($types)->not->toContain('signature')
        ->and($types)->not->toContain('files');
    Http::assertNothingSent();
})->with(CHILDCARE_TEMPLATE_SLUGS);

it('lists the templates in the public catalog, the sitemap and template attribution', function () {
    $listed = collect($this->getJson(route('templates.index', ['public_only' => true]))->assertSuccessful()->json());
    $sitemap = collect($this->getJson(route('sitemap.index'))->assertSuccessful()->json())->keyBy('loc');
    $attribution = app(TemplateSourceAttribution::class);

    foreach (CHILDCARE_TEMPLATE_SLUGS as $slug) {
        expect($listed->pluck('slug'))->toContain($slug)
            ->and($sitemap->get('/templates/' . $slug))->toBe([
                'loc' => '/templates/' . $slug,
                'lastmod' => '2026-10-16T21:00:00+00:00',
            ])
            ->and($attribution->isPublic($slug))->toBeTrue();
    }
    Http::assertNothingSent();
});

it('offers the childcare industry to template generation', function () {
    expect(Template::getAllIndustries()->pluck('slug'))->toContain('childcare_forms')
        ->and(Template::getAllIndustries()->firstWhere('slug', 'childcare_forms')['name'])->toBe('טפסים לגנים ולמעונות יום');
});
