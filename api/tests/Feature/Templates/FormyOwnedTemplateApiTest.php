<?php

use App\Console\Commands\Formy\SeedLocalTemplatesCommand;
use App\Models\Template;
use App\Service\Forms\TemplateSourceAttribution;
use App\Service\Templates\TemplateContentFiles;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Tests\Support\TemplateContentFixture;

/*
 * A template the repo owns (client/data/templates/content/<slug>.json with
 * "origin": "formy") is served from its file: its page, its API record, the
 * gallery, the sitemap and attribution all read the same definition, and no
 * `templates` row or upstream record can override it.
 */

function formyOwnedDefinition(string $slug, array $overrides = []): array
{
    return [
        'slug' => $slug,
        'name' => "טופס {$slug}",
        'short_description' => 'תיאור קצר מהקובץ',
        'description' => '<p>תיאור מהקובץ</p>',
        'types' => ['contact'],
        'industries' => [],
        'related_templates' => [],
        'questions' => [['question' => 'מה ממלאים?', 'answer' => 'רק את מה שצריך.']],
        'structure' => [
            'language' => 'he',
            'layout_rtl' => true,
            'properties' => [['id' => 'full_name', 'type' => 'text', 'name' => 'שם מלא']],
        ],
        ...$overrides,
    ];
}

function formyUpstreamCatalog(mixed $response, int $status = 200): void
{
    config(['app.self_hosted' => true, 'opnform.show_official_templates' => true]);
    Cache::forget('prod_templates');
    Cache::forget('illuminate:cache:flexible:created:prod_templates');
    Http::preventStrayRequests();
    Http::fake(['https://api.opnform.com/templates' => Http::response($response, $status)]);
}

function formySystemTemplate(string $slug, array $attributes = []): Template
{
    return Template::create([
        'slug' => $slug,
        'name' => 'Stale row name',
        'short_description' => 'Stale row copy',
        'description' => 'Stale row copy',
        'structure' => ['properties' => []],
        'questions' => [],
        'publicly_listed' => true,
        ...$attributes,
    ]);
}

beforeEach(function () {
    $this->content = TemplateContentFixture::bind();
    // The migrations seed the repo's local catalog; each test states its own rows.
    Template::query()->delete();
});

afterEach(function () {
    $this->content->delete();
});

it('reads every content file the site renders from', function () {
    $files = new TemplateContentFiles();
    $dir = $files->root() . '/content';
    $names = array_values(array_filter(scandir($dir), fn ($name) => str_ends_with($name, '.json')));

    expect($files->slugs())->toHaveCount(count($names))->not->toBeEmpty();
    foreach ($files->slugs() as $slug) {
        expect($files->content($slug))->toBeArray("content/{$slug}.json does not parse");
        $kinds = array_filter([$files->isOwned($slug), $files->localRecord($slug) !== null, $files->allowsUpstream($slug)]);
        expect($kinds)->toHaveCount(1, "content/{$slug}.json is not exactly one of owned, local or overlay");
    }
    foreach (glob($files->root() . '/covers/*.json') ?: [] as $path) {
        expect($files->coverImageUrl(basename($path, '.json')))->toBeString(basename($path) . ' is not a valid cover');
    }
});

it('serves an owned template from its file without asking upstream', function () {
    $this->content->owned(formyOwnedDefinition('formy-event', ['id' => 'fallback-formy-event']))
        ->cover('formy-event', 'a1b2c3d4');
    formyUpstreamCatalog([['slug' => 'formy-event', 'name' => 'OpnForm Event', 'share_url' => 'https://opnform.com/form-templates/formy-event']]);

    $response = $this->getJson(route('templates.show', 'formy-event'))->assertSuccessful();

    expect($response->json())
        ->toMatchArray([
            'id' => null,
            'slug' => 'formy-event',
            'name' => 'טופס formy-event',
            'creator_id' => null,
            'publicly_listed' => true,
            'image_url' => 'https://assets.formy.co.il/media/templates/formy-event-cover.a1b2c3d4.jpg',
            'share_url' => front_url('/templates/formy-event'),
            'created_at' => null,
            'updated_at' => '2026-10-13T21:00:00.000000Z',
            'is_new' => false,
            'provenance' => ['origin' => 'formy', 'replaced' => 'upstream_proxy', 'revamped_at' => '2026-10-14'],
        ])
        ->and($response->json('questions'))->toBe(formyOwnedDefinition('formy-event')['questions'])
        ->and($response->json('structure'))->toBe(formyOwnedDefinition('formy-event')['structure'])
        ->and($response->json())->not->toHaveKey('from_prod')
        ->and($response->getContent())->not->toContain('opnform');
    Http::assertNothingSent();
});

it('keeps the system row id of an owned template and serves the file over the row', function () {
    $row = formySystemTemplate('formy-db-owned');
    $this->content->owned(formyOwnedDefinition('formy-db-owned'), 'formy_db');

    $this->getJson(route('templates.show', 'formy-db-owned'))
        ->assertSuccessful()
        ->assertJsonPath('id', $row->id)
        ->assertJsonPath('name', 'טופס formy-db-owned')
        ->assertJsonPath('short_description', 'תיאור קצר מהקובץ')
        ->assertJsonPath('image_url', front_url('/img/social-preview.jpg'))
        ->assertJsonPath('provenance.replaced', 'formy_db');
});

it('hides an owned template its file unlists, whatever its row says', function () {
    formySystemTemplate('formy-hidden');
    $this->content->owned(formyOwnedDefinition('formy-hidden', ['publicly_listed' => false]), 'formy_db');
    config(['app.self_hosted' => false]);

    $this->getJson(route('templates.show', 'formy-hidden'))->assertNotFound();
    expect(collect($this->getJson(route('templates.index'))->json())->pluck('slug'))->not->toContain('formy-hidden')
        ->and(collect($this->getJson(route('sitemap.index'))->json())->pluck('loc'))->not->toContain('/templates/formy-hidden')
        ->and(app(TemplateSourceAttribution::class)->isPublic('formy-hidden'))->toBeFalse();
});

it('answers a template the site has no overlay for without asking upstream', function (string $slug) {
    $this->content->local(['slug' => 'formy-local-only', 'name' => 'מקומית']);
    formyUpstreamCatalog([['slug' => $slug, 'name' => 'Upstream only']]);

    $this->getJson(route('templates.show', $slug))->assertNotFound();
    Http::assertNothingSent();
})->with([
    'no content file' => ['english-only-template'],
    'a local template without a row' => ['formy-local-only'],
]);

it('does not trust an owned file that breaks the contract', function () {
    Log::spy();
    $this->content->raw('content/formy-broken.json', json_encode([
        'schema' => 1, 'origin' => 'formy', 'replaced' => 'upstream_proxy', 'template' => formyOwnedDefinition('formy-broken'),
    ]));
    formyUpstreamCatalog([['slug' => 'formy-broken', 'name' => 'Upstream']]);

    $this->getJson(route('templates.show', 'formy-broken'))->assertNotFound();
    Http::assertNothingSent();
    Log::shouldHaveReceived('warning')->withArgs(fn ($message, $context = []) => ($context['slug'] ?? null) === 'formy-broken');
});

it('strips OpnForm from a proxied template', function () {
    $this->content->overlay('formy-proxied')->cover('formy-proxied', 'deadbeef');
    formyUpstreamCatalog([[
        'slug' => 'formy-proxied',
        'name' => 'Proxied',
        'description' => 'Made with OpnForm',
        'share_url' => 'https://opnform.com/form-templates/formy-proxied',
        'from_prod' => true,
        'image_url' => 'https://images.example.com/proxied.jpg',
        'structure' => ['properties' => [
            ['id' => 'a', 'help' => 'https://help.opnform.com/article'],
            ['id' => 'b', 'help' => 'https://www.OpnForm.com'],
            ['id' => 'c', 'help' => 'https://example.com/?ref=opnform.com'],
            ['id' => 'd', 'help' => 'https://opnform.community/x'],
        ]],
    ]]);

    $record = $this->getJson(route('templates.show', 'formy-proxied'))->assertSuccessful()->json();

    expect($record)->not->toHaveKey('share_url')->not->toHaveKey('from_prod')
        ->and($record['image_url'])->toBe('https://assets.formy.co.il/media/templates/formy-proxied-cover.deadbeef.jpg')
        ->and(array_column($record['structure']['properties'], 'help'))
        ->toBe([null, null, 'https://example.com/?ref=opnform.com', 'https://opnform.community/x'])
        // Prose is not a URL: it goes when the template is revamped.
        ->and($record['description'])->toBe('Made with OpnForm');

    $listed = collect($this->getJson(route('templates.index', ['summary' => true]))->json())->firstWhere('slug', 'formy-proxied');
    expect($listed)->not->toHaveKey('from_prod')->not->toHaveKey('share_url')
        ->and($listed['image_url'])->toBe('https://assets.formy.co.il/media/templates/formy-proxied-cover.deadbeef.jpg');
});

it('keeps the gallery order when owned templates replace listed ones', function (bool $summary) {
    $this->content
        ->overlay('formy-a', 'formy-b')
        ->owned(formyOwnedDefinition('formy-owned-upstream'))
        ->owned(formyOwnedDefinition('formy-owned-row'), 'formy_db')
        ->owned(formyOwnedDefinition('formy-owned-second'), 'local_only')
        ->owned(formyOwnedDefinition('formy-owned-first'), 'local_only', order: 1);
    $older = formySystemTemplate('formy-owned-row');
    $newer = formySystemTemplate('formy-row');
    Template::query()->whereKey($older->id)->update(['created_at' => now()->subDay()]);
    formyUpstreamCatalog([
        ['slug' => 'formy-a', 'name' => 'A'],
        ['slug' => 'formy-owned-upstream', 'name' => 'OpnForm copy', 'id' => 991],
        ['slug' => 'formy-b', 'name' => 'B'],
        ['slug' => 'english-only-template', 'name' => 'Not on the site'],
    ]);

    $listed = collect($this->getJson(route('templates.index', ['summary' => $summary]))->assertSuccessful()->json());

    expect($listed->pluck('slug')->all())->toBe([
        'formy-row', 'formy-owned-row', 'formy-a', 'formy-owned-upstream', 'formy-b',
        'formy-owned-first', 'formy-owned-second',
    ])
        ->and($listed->firstWhere('slug', 'formy-owned-row'))->toMatchArray([
            'id' => $older->id, 'name' => 'טופס formy-owned-row',
            'provenance' => ['origin' => 'formy', 'replaced' => 'formy_db', 'revamped_at' => '2026-10-14'],
        ])
        ->and($listed->firstWhere('slug', 'formy-owned-upstream'))->toMatchArray(['id' => null, 'name' => 'טופס formy-owned-upstream'])
        ->and($listed->contains(fn ($template) => array_key_exists('from_prod', $template)))->toBeFalse()
        ->and($newer->id)->toBe($listed->first()['id']);
})->with(['full records' => false, 'summaries' => true]);

it('lists owned templates through an upstream outage', function () {
    $this->content->owned(formyOwnedDefinition('formy-owned-only'));
    formyUpstreamCatalog(null, 503);

    $this->getJson(route('templates.index', ['public_only' => true]))
        ->assertSuccessful()
        ->assertJsonPath('0.slug', 'formy-owned-only');
});

it('refuses to edit or delete a system template the repo owns', function () {
    $admin = $this->createUser(['email' => 'admin@example.com']);
    config(['opnform.admin_emails' => [$admin->email]]);
    $this->actingAsUser($admin);
    $workspace = $this->createUserWorkspace($admin);
    $form = $this->makeForm($admin, $workspace);
    $row = formySystemTemplate('formy-owned-edit');
    $this->content->owned(formyOwnedDefinition('formy-owned-edit'), 'formy_db');
    $payload = [
        'name' => 'Edited in the admin', 'slug' => 'formy-owned-edit', 'short_description' => 'x', 'description' => 'x',
        'image_url' => 'https://example.com/x.jpg', 'publicly_listed' => true, 'form' => $form->getAttributes(),
        'types' => [], 'industries' => [], 'related_templates' => [], 'questions' => [],
    ];

    $refused = $this->putJson(route('templates.update', ['id' => $row->id]), $payload)->assertStatus(409);
    $this->deleteJson(route('templates.destroy', ['id' => $row->id]))->assertStatus(409);

    expect($refused->json('message'))->toContain('client/data/templates/content/formy-owned-edit.json')
        ->and(trans('messages.template.owned_by_repo', ['slug' => 'formy-owned-edit'], 'he'))
        ->toContain('client/data/templates/content/formy-owned-edit.json')
        ->and($row->fresh())->not->toBeNull()
        ->and($row->fresh()->name)->toBe('Stale row name');

    $editable = formySystemTemplate('formy-not-owned');
    $this->putJson(route('templates.update', ['id' => $editable->id]), [...$payload, 'slug' => 'formy-not-owned'])->assertSuccessful();
    expect($editable->fresh()->name)->toBe('Edited in the admin');
});

it('keeps an owned slug from a new or renamed template', function () {
    $user = $this->createUser();
    $this->actingAsUser($user);
    $form = $this->makeForm($user, $this->createUserWorkspace($user));
    $this->content->owned(formyOwnedDefinition('formy-owned-slug'));
    $payload = fn (string $slug): array => [
        'name' => 'My template', 'slug' => $slug, 'short_description' => 'x', 'description' => 'x',
        'image_url' => 'https://example.com/x.jpg', 'form' => $form->getAttributes(),
        'types' => [], 'industries' => [], 'related_templates' => [], 'questions' => [],
    ];
    $message = trans('messages.template.slug_owned_by_repo', ['slug' => 'formy-owned-slug']);

    // No row has the slug, so only its file can refuse it.
    $this->postJson(route('templates.create'), $payload('formy-owned-slug'))
        ->assertStatus(422)
        ->assertJsonPath('errors.slug', [$message]);
    expect(Template::where('slug', 'formy-owned-slug')->exists())->toBeFalse()
        ->and(trans('messages.template.slug_owned_by_repo', ['slug' => 'formy-owned-slug'], 'he'))->toContain('formy-owned-slug');

    $id = $this->postJson(route('templates.create'), $payload('formy-own-copy'))->assertSuccessful()->json('template_id');
    $this->putJson(route('templates.update', ['id' => $id]), $payload('formy-owned-slug'))
        ->assertStatus(422)
        ->assertJsonPath('errors.slug', [$message]);
    expect(Template::find($id)->slug)->toBe('formy-own-copy');

    // A template that had the slug before a file owned it still saves under it.
    $earlier = formySystemTemplate('formy-owned-later', ['creator_id' => $user->id]);
    $this->content->owned(formyOwnedDefinition('formy-owned-later'));
    $this->putJson(route('templates.update', ['id' => $earlier->id]), $payload('formy-owned-later'))->assertSuccessful();
    expect($earlier->fresh()->name)->toBe('My template');
});

it('lists and dates an owned template in the sitemap by its file', function () {
    config(['app.self_hosted' => false]);
    formySystemTemplate('formy-owned-row');
    $this->content->owned(formyOwnedDefinition('formy-owned-row'), 'formy_db', '2026-10-20')
        ->owned(formyOwnedDefinition('formy-owned-new'));
    formySystemTemplate('formy-row');

    $entries = collect($this->getJson(route('sitemap.index'))->assertSuccessful()->json())->keyBy('loc');

    expect($entries->keys()->sort()->values()->all())
        ->toBe(['/templates/formy-owned-new', '/templates/formy-owned-row', '/templates/formy-row'])
        ->and($entries['/templates/formy-owned-row']['lastmod'])->toBe('2026-10-19T21:00:00+00:00')
        ->and($entries['/templates/formy-owned-new']['lastmod'])->toBe('2026-10-13T21:00:00+00:00');
});

it('counts an owned template as public for attribution and reports', function () {
    $this->content->owned(formyOwnedDefinition('formy-owned'))
        ->local(['slug' => 'formy-local', 'name' => 'מקומית']);
    $attribution = app(TemplateSourceAttribution::class);

    expect($attribution->isPublic('formy-owned'))->toBeTrue()
        ->and($attribution->isPublic('formy-owned', allowCatalog: false))->toBeTrue()
        ->and($attribution->isPublic('formy-local'))->toBeTrue()
        ->and($attribution->isPublic('formy-local', allowCatalog: false))->toBeFalse()
        ->and($attribution->isPublic('formy-missing'))->toBeFalse();
});

it('seeds local templates from their files and never an owned one', function () {
    $this->content->local(['slug' => 'formy-local-b', 'name' => 'ב', 'structure' => ['properties' => []]])
        ->local(['slug' => 'formy-local-a', 'name' => 'א', 'publicly_listed' => true])
        ->owned(formyOwnedDefinition('formy-owned'));

    $catalog = SeedLocalTemplatesCommand::catalog();

    expect(array_column($catalog, 'slug'))->toBe(['formy-local-a', 'formy-local-b'])
        ->and(array_keys($catalog[0]))->toBe(TemplateContentFiles::LOCAL_RECORD_COLUMNS)
        ->and($catalog[1]['structure'])->toBe(['properties' => []]);
});

it('names a cover exactly as the client does', function () {
    $files = new TemplateContentFiles($this->content->root);
    $this->content->cover('business-event-registration-form-template', 'a1b2c3d4')
        ->cover('formy-upper', 'A1B2C3D4')
        ->raw('covers/formy-other.json', json_encode(['schema' => 1, 'slug' => 'formy-elsewhere', 'version' => 'a1b2c3d4']))
        ->raw('covers/formy-future.json', json_encode(['schema' => 2, 'slug' => 'formy-future', 'version' => 'a1b2c3d4']));

    expect($files->coverImageUrl('business-event-registration-form-template'))
        ->toBe('https://assets.formy.co.il/media/templates/business-event-registration-form-template-cover.a1b2c3d4.jpg')
        ->and($files->coverImageUrl('formy-upper'))->toBeNull()
        ->and($files->coverImageUrl('formy-other'))->toBeNull()
        ->and($files->coverImageUrl('formy-future'))->toBeNull()
        ->and($files->coverImageUrl('formy-none'))->toBeNull();

    $media = file_get_contents(base_path('../client/lib/templates/template-media.js'));
    $cover = file_get_contents(base_path('../client/lib/templates/template-cover.js'));
    expect($media)->toContain("DEFAULT_TEMPLATE_MEDIA_BASE_URL = '" . TemplateContentFiles::MEDIA_BASE_URL . "'")
        ->and($cover)->toContain("TEMPLATE_COVER_FALLBACK_IMAGE_URL = '" . TemplateContentFiles::COVER_FALLBACK_PATH . "'");
});
