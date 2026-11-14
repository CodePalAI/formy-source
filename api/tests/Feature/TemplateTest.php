<?php

use App\Models\Template;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Exceptions;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Tests\Support\TemplateContentFixture;

// The API proxies an upstream template only when the site has a Hebrew overlay
// for it (TemplateContentFiles::allowsUpstream), so the upstream slugs these
// tests serve get one; and no template here is owned by the repo.
beforeEach(function () {
    $this->templateContent = TemplateContentFixture::bind()->overlay(
        'official-template', 'cached-template', 'refreshed-template', 'local-public',
        'local-unlisted', 'remote-unlisted', 'remote-template',
    );
});

afterEach(function () {
    $this->templateContent->delete();
});

function templateUpdatePayload($form, array $overrides = []): array
{
    return array_merge([
        'name' => 'Updated Template',
        'slug' => 'updated-template',
        'short_description' => 'Updated short description',
        'description' => 'Updated description',
        'image_url' => 'https://example.com/image.jpg',
        'publicly_listed' => true,
        'form' => $form->getAttributes(),
        'types' => [],
        'industries' => [],
        'related_templates' => [],
        'questions' => [],
    ], $overrides);
}

it('can create template', function () {
    $user = $this->createUser([
        'email' => 'admin@opnform.com',
    ]);
    $this->actingAsUser($user);

    // Create Form
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace);

    // Create Template
    $templateData = [
        'name' => 'Demo Template',
        'slug' => 'demo_template',
        'short_description' => 'Short description here...',
        'description' => 'Some long description here...',
        'image_url' => 'https://d3ietpyl4f2d18.cloudfront.net/6c35a864-ee3a-4039-80a4-040b6c20ac60/img/pages/welcome/product_cover.jpg',
        'publicly_listed' => true,
        'form' => $form->getAttributes(),
        'questions' => [['question' => 'Question 1', 'answer' => 'Answer 1 will be here...']],
    ];
    $this->postJson(route('templates.create', $templateData))
        ->assertSuccessful()
        ->assertJson([
            'type' => 'success',
            'message' => 'Template was created.',
        ]);
});

it('returns single template object when fetching by slug', function () {
    $user = $this->createUser([
        'email' => 'admin@opnform.com',
    ]);
    $this->actingAsUser($user);

    // Create a workspace and form for the template
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace);

    // Create a template directly in the database
    $template = Template::create([
        'creator_id' => $user->id,
        'name' => 'Test Template for Show',
        'slug' => 'test-template-for-show',
        'short_description' => 'A test template',
        'description' => 'A test template description',
        'image_url' => 'https://example.com/image.jpg',
        'publicly_listed' => true,
        'structure' => $form->getAttributes(),
        'questions' => [],
        'industries' => [],
        'types' => [],
    ]);

    // Fetch the template by slug - should return a single object, not an array
    $response = $this->getJson(route('templates.show', ['slug' => $template->slug]));

    $response->assertSuccessful();

    // Verify response is a single template object with expected properties
    $responseData = $response->json();

    // The response should be an object (associative array), not a sequential array
    expect($responseData)->toBeArray();
    expect($responseData)->toHaveKey('slug');
    expect($responseData)->toHaveKey('name');
    expect($responseData)->toHaveKey('structure');
    expect($responseData['slug'])->toBe('test-template-for-show');
    expect($responseData['name'])->toBe('Test Template for Show');

    // Ensure it's not wrapped in an array (the bug we fixed)
    // If it were an array of templates, $responseData[0] would exist
    expect(isset($responseData[0]))->toBeFalse();
});

it('can return lightweight template summaries for public lists', function () {
    config(['app.self_hosted' => false]);

    Template::create([
        'name' => 'Summary Template',
        'slug' => 'summary-template',
        'short_description' => 'Short summary for listing cards',
        'description' => '<p>Long searchable description that should stay out of summary payloads.</p>',
        'image_url' => 'https://example.com/summary.jpg',
        'publicly_listed' => true,
        'structure' => ['properties' => [['name' => 'Email', 'type' => 'email']]],
        'questions' => [['question' => 'Question?', 'answer' => '<p>Answer</p>']],
        'industries' => ['financial_forms'],
        'types' => ['registration_forms'],
        'related_templates' => ['another-template'],
    ]);

    $response = $this->getJson(route('templates.index', ['summary' => true]));

    $response->assertSuccessful()
        ->assertJsonFragment([
            'slug' => 'summary-template',
            'short_description' => 'Short summary for listing cards',
        ]);

    $template = collect($response->json())->firstWhere('slug', 'summary-template');

    expect($template)->toHaveKey('types')
        ->and($template)->toHaveKey('industries')
        ->and($template)->toHaveKey('related_templates')
        ->and($template)->not->toHaveKey('description')
        ->and($template)->not->toHaveKey('structure')
        ->and($template)->not->toHaveKey('questions');
});

it('only returns the caller own templates for onlymy and never the upstream catalog', function () {
    config([
        'app.self_hosted' => true,
        'opnform.show_official_templates' => true,
    ]);
    app()->setLocale('en');
    Cache::forget('prod_templates');
    Cache::forget('illuminate:cache:flexible:created:prod_templates');
    Http::fake([
        'https://api.opnform.com/templates' => Http::response([
            ['slug' => 'official-template', 'name' => 'Official Template'],
        ]),
    ]);

    $owner = $this->createUser(['email' => 'owner@opnform.com']);
    $other = $this->createUser(['email' => 'other@opnform.com']);

    Template::create([
        'creator_id' => $owner->id,
        'name' => 'Mine Template',
        'slug' => 'mine-template',
        'short_description' => 'Mine',
        'description' => 'Mine',
        'image_url' => 'https://example.com/mine.jpg',
        'publicly_listed' => false,
        'structure' => ['properties' => []],
    ]);
    Template::create([
        'creator_id' => $other->id,
        'name' => 'Theirs Template',
        'slug' => 'theirs-template',
        'short_description' => 'Theirs',
        'description' => 'Theirs',
        'image_url' => 'https://example.com/theirs.jpg',
        'publicly_listed' => true,
        'structure' => ['properties' => []],
    ]);

    $this->actingAsUser($owner);

    $response = $this->getJson(route('templates.index', ['onlymy' => true]))
        ->assertSuccessful();

    expect(collect($response->json())->pluck('slug')->all())->toEqual(['mine-template']);
});

it('returns nothing for onlymy when nobody is authenticated', function () {
    config(['app.self_hosted' => false]);

    Template::create([
        'name' => 'Public Template',
        'slug' => 'public-template',
        'short_description' => 'Public',
        'description' => 'Public',
        'image_url' => 'https://example.com/public.jpg',
        'publicly_listed' => true,
        'structure' => ['properties' => []],
    ]);

    $this->getJson(route('templates.index', ['onlymy' => true]))
        ->assertSuccessful()
        ->assertExactJson([]);
});

it('serves a stale catalog at once and refreshes it after the response', function () {
    config([
        'app.self_hosted' => true,
        'opnform.show_official_templates' => true,
    ]);
    app()->setLocale('en');
    Cache::forget('prod_templates');
    Cache::forget('illuminate:cache:flexible:created:prod_templates');
    Http::fake([
        'https://api.opnform.com/templates' => Http::sequence()
            ->push([['slug' => 'cached-template', 'name' => 'Cached Template']])
            ->push([['slug' => 'refreshed-template', 'name' => 'Refreshed Template']]),
    ]);

    $this->getJson(route('templates.index'))
        ->assertSuccessful()
        ->assertJsonFragment(['slug' => 'cached-template']);

    $this->travel(3601)->seconds();

    $this->getJson(route('templates.index'))
        ->assertSuccessful()
        ->assertJsonFragment(['slug' => 'cached-template'])
        ->assertJsonMissing(['slug' => 'refreshed-template']);
    // The request's terminate step ran the refresh it deferred.
    Http::assertSentCount(2);
    expect(Cache::get('prod_templates'))->toBe([['slug' => 'refreshed-template', 'name' => 'Refreshed Template']]);

    $this->getJson(route('templates.index'))
        ->assertSuccessful()
        ->assertJsonFragment(['slug' => 'refreshed-template']);
    Http::assertSentCount(2);
});

it('keeps serving templates when the upstream catalog is down', function () {
    config([
        'app.self_hosted' => true,
        'opnform.show_official_templates' => true,
    ]);
    app()->setLocale('en');
    Cache::forget('prod_templates');
    Cache::forget('illuminate:cache:flexible:created:prod_templates');
    Http::fake([
        'https://api.opnform.com/templates' => Http::response(null, 503),
    ]);
    Template::create([
        'name' => 'Available Local Template',
        'slug' => 'available-local-template',
        'short_description' => 'Local entry',
        'description' => 'Local entry',
        'structure' => ['properties' => []],
        'publicly_listed' => true,
    ]);

    // A failed fetch used to cache null, so array_merge() fatally 500'd the page.
    $this->getJson(route('templates.index'))->assertSuccessful()
        ->assertJsonFragment(['slug' => 'available-local-template']);

    // The failure is remembered for a minute, so the next request does not wait on upstream.
    $this->getJson(route('templates.index'))->assertSuccessful()
        ->assertJsonFragment(['slug' => 'available-local-template']);
    Http::assertSentCount(1);
    $this->travel(61)->seconds();
    $this->getJson(route('templates.index'))->assertSuccessful();
    Http::assertSentCount(2);
});

it('waits 3 seconds for an uncached upstream catalog and 10 for a refresh after the response', function () {
    config([
        'app.self_hosted' => true,
        'opnform.show_official_templates' => true,
    ]);
    app()->setLocale('en');
    Cache::forget('prod_templates');
    Cache::forget('illuminate:cache:flexible:created:prod_templates');
    $timeouts = [];
    Http::fake(function ($request, array $options) use (&$timeouts) {
        $timeouts[] = $options['timeout'] ?? null;

        return Http::response([['slug' => 'cached-template', 'name' => 'Cached Template']]);
    });

    $this->getJson(route('templates.index'))->assertSuccessful();
    $this->travel(3601)->seconds();
    $this->getJson(route('templates.index'))->assertSuccessful();

    expect($timeouts)->toBe([3, 10]);
});

it('does not answer a catalog outage with a successfully empty public listing', function () {
    config(['app.self_hosted' => true, 'opnform.show_official_templates' => true]);
    Cache::forget('prod_templates');
    Cache::forget('illuminate:cache:flexible:created:prod_templates');
    Template::query()->delete();
    Http::fake(['https://api.opnform.com/templates' => Http::response(null, 503)]);

    $this->getJson(route('templates.index', ['public_only' => true]))->assertStatus(503);
    expect(Cache::get('prod_templates'))->toBeNull();
});

it('does not blank a cached catalog when a refresh fails', function () {
    config([
        'app.self_hosted' => true,
        'opnform.show_official_templates' => true,
    ]);
    app()->setLocale('en');
    Cache::forget('prod_templates');
    Cache::forget('illuminate:cache:flexible:created:prod_templates');
    Http::fake([
        'https://api.opnform.com/templates' => Http::sequence()
            ->push([['slug' => 'cached-template', 'name' => 'Cached Template']])
            ->push(null, 503),
    ]);

    $this->getJson(route('templates.index'))
        ->assertSuccessful()
        ->assertJsonFragment(['slug' => 'cached-template']);

    $this->travel(3601)->seconds();
    $this->getJson(route('templates.index'))->assertSuccessful();

    $this->getJson(route('templates.index'))
        ->assertSuccessful()
        ->assertJsonFragment(['slug' => 'cached-template']);
});

it('keeps the response, and the next refresh, when a refresh throws after the response', function () {
    config(['app.self_hosted' => true, 'opnform.show_official_templates' => true]);
    app()->setLocale('en');
    Cache::forget('prod_templates');
    Cache::forget('illuminate:cache:flexible:created:prod_templates');
    Exceptions::fake();
    $fetches = 0;
    Http::fake(function () use (&$fetches) {
        return match (++$fetches) {
            1 => Http::response([['slug' => 'cached-template', 'name' => 'Cached Template']]),
            // Anything fetchUpstreamCatalog() does not catch, such as the cache store failing.
            2 => throw new RuntimeException('The catalog refresh failed after the response.'),
            default => Http::response([['slug' => 'refreshed-template', 'name' => 'Refreshed Template']]),
        };
    });

    $this->getJson(route('templates.index'))->assertSuccessful();
    $this->travel(3601)->seconds();

    $this->getJson(route('templates.index'))
        ->assertSuccessful()
        ->assertJsonFragment(['slug' => 'cached-template']);
    expect($fetches)->toBe(2)
        ->and(Cache::get('prod_templates'))->toBe([['slug' => 'cached-template', 'name' => 'Cached Template']]);
    Exceptions::assertReported(fn (RuntimeException $error) => $error->getMessage() === 'The catalog refresh failed after the response.');

    // The failed refresh let go of its lock, so the next stale read refreshes.
    $this->getJson(route('templates.index'))->assertSuccessful();
    expect($fetches)->toBe(3)
        ->and(Cache::get('prod_templates'))->toBe([['slug' => 'refreshed-template', 'name' => 'Refreshed Template']]);
});

it('gives a refresh lock 30 seconds, so a worker killed mid-refresh cannot stop the refreshes', function () {
    config(['app.self_hosted' => true, 'opnform.show_official_templates' => true]);
    app()->setLocale('en');
    Cache::forget('prod_templates');
    Cache::forget('illuminate:cache:flexible:created:prod_templates');
    $lockExpiries = [];
    Http::fake(function () use (&$lockExpiries) {
        $lockExpiries[] = Cache::getStore()->locks['illuminate:cache:flexible:lock:prod_templates']['expiresAt'] ?? 'no lock';

        return Http::response([['slug' => 'cached-template', 'name' => 'Cached Template']]);
    });

    $this->getJson(route('templates.index'))->assertSuccessful();
    $this->travel(3601)->seconds();
    $this->getJson(route('templates.index'))->assertSuccessful();

    // A fetch with nothing cached takes no lock; the refresh's lock lapses.
    expect($lockExpiries)->toHaveCount(2)
        ->and($lockExpiries[0])->toBe('no lock')
        ->and($lockExpiries[1])->toBeInstanceOf(DateTimeInterface::class)
        ->and($lockExpiries[1]->getTimestamp())->toBe(now()->addSeconds(30)->getTimestamp());
});

it('serves the last good upstream catalog when a boot empties the cache during an outage', function () {
    config(['app.self_hosted' => true, 'opnform.show_official_templates' => true]);
    Cache::forget('prod_templates');
    Cache::forget('illuminate:cache:flexible:created:prod_templates');
    Http::fake([
        'https://api.opnform.com/templates' => Http::sequence()
            ->push([['slug' => 'remote-template', 'name' => 'Remote Template']])
            ->push(null, 503),
    ]);

    $this->getJson(route('templates.show', 'remote-template'))->assertSuccessful();
    // What every API boot's optimize:clear does to the default store; the
    // database store keeps the last good catalog.
    Cache::flush();

    $this->getJson(route('templates.show', 'remote-template'))
        ->assertSuccessful()
        ->assertJsonPath('name', 'Remote Template');
    Http::assertSentCount(2);
    expect(Cache::get('prod_templates'))->toBe([['slug' => 'remote-template', 'name' => 'Remote Template']]);
});

/** Ten upstream templates, remote-template first, and the same catalog with $remaining of the others. */
function shrinkingUpstreamCatalog(int $remaining): array
{
    $catalog = [['slug' => 'remote-template', 'name' => 'Remote Template']];
    foreach (range(1, 9) as $index) {
        $catalog[] = ['slug' => "upstream-template-{$index}", 'name' => "Upstream Template {$index}"];
    }

    config(['app.self_hosted' => true, 'opnform.show_official_templates' => true]);
    Cache::forget('prod_templates');
    Cache::forget('illuminate:cache:flexible:created:prod_templates');
    Http::fake([
        'https://api.opnform.com/templates' => Http::sequence()
            ->push($catalog)
            ->push(array_slice($catalog, 1, $remaining)),
    ]);

    return $catalog;
}

it('refuses an upstream catalog that drops too many templates and keeps the last good one', function (int $remaining) {
    shrinkingUpstreamCatalog($remaining);
    Log::spy();

    $this->getJson(route('templates.show', 'remote-template'))->assertSuccessful();
    // A boot's optimize:clear, so the next request fetches the catalog again.
    Cache::flush();

    $this->getJson(route('templates.show', 'remote-template'))
        ->assertSuccessful()
        ->assertJsonPath('name', 'Remote Template');
    Http::assertSentCount(2);
    Log::shouldHaveReceived('warning')
        ->withArgs(fn (string $message, array $context = []): bool => $message === 'Refused an empty or shrunken upstream template catalog'
            && $context['templates'] === $remaining
            && $context['last_good_templates'] === 10
            && $context['dropped'] === 10 - $remaining
            && ($context['dropped_slugs'][0] ?? null) === 'remote-template')
        ->once();
})->with([
    'an empty catalog' => [0],
    'under 80% of the last good one' => [7],
]);

it('accepts an upstream catalog with 80% of the last good one and retires what it dropped', function () {
    shrinkingUpstreamCatalog(8);

    $this->getJson(route('templates.show', 'remote-template'))->assertSuccessful();
    Cache::flush();

    // The first request after the boot gets the last good catalog at once;
    // the refresh after its response takes upstream's smaller one.
    $this->getJson(route('templates.show', 'remote-template'))->assertSuccessful();
    Http::assertSentCount(2);
    $this->getJson(route('templates.show', 'remote-template'))->assertNotFound();
    Http::assertSentCount(2);
});

it('answers the first request after a boot from the last good catalog and refreshes it after the response', function () {
    config(['app.self_hosted' => true, 'opnform.show_official_templates' => true]);
    app()->setLocale('en');
    Cache::forget('prod_templates');
    Cache::forget('illuminate:cache:flexible:created:prod_templates');
    $timeouts = [];
    Http::fake(function ($request, array $options) use (&$timeouts) {
        $timeouts[] = $options['timeout'] ?? null;

        return Http::response(count($timeouts) === 1
            ? [['slug' => 'cached-template', 'name' => 'Cached Template']]
            : [['slug' => 'refreshed-template', 'name' => 'Refreshed Template']]);
    });

    $this->getJson(route('templates.index'))->assertSuccessful();
    // What every API boot's optimize:clear does to the default store.
    Cache::flush();

    $this->getJson(route('templates.index'))
        ->assertSuccessful()
        ->assertJsonFragment(['slug' => 'cached-template'])
        ->assertJsonMissing(['slug' => 'refreshed-template']);
    // Not fetched inline: the refresh ran after the response, with its own timeout.
    expect($timeouts)->toBe([3, 10])
        ->and(Cache::get('prod_templates'))->toBe([['slug' => 'refreshed-template', 'name' => 'Refreshed Template']]);

    $this->getJson(route('templates.index'))
        ->assertSuccessful()
        ->assertJsonFragment(['slug' => 'refreshed-template']);
    expect($timeouts)->toBe([3, 10]);
});

it('refreshes once for the requests that find nothing cached at the same moment', function () {
    config(['app.self_hosted' => true, 'opnform.show_official_templates' => true]);
    app()->setLocale('en');
    Cache::forget('prod_templates');
    Cache::forget('illuminate:cache:flexible:created:prod_templates');
    Http::fake(['https://api.opnform.com/templates' => Http::response([['slug' => 'cached-template', 'name' => 'Cached Template']])]);
    $readNothingCached = function () {
        Cache::forget('prod_templates');
        Cache::forget('illuminate:cache:flexible:created:prod_templates');
        $this->getJson(route('templates.index'))
            ->assertSuccessful()
            ->assertJsonFragment(['slug' => 'cached-template']);
    };

    $this->getJson(route('templates.index'))->assertSuccessful();
    Cache::flush();
    $readNothingCached();
    Http::assertSentCount(2);

    // Another request that read the empty cache with it gets no fetch of its own.
    $readNothingCached();
    Http::assertSentCount(2);

    $this->travel(61)->seconds();
    $readNothingCached();
    Http::assertSentCount(3);
});

it('refreshes after a boot even when the first request is a 404 for a template only upstream has now', function () {
    config(['app.self_hosted' => true, 'opnform.show_official_templates' => true]);
    app()->setLocale('en');
    Cache::forget('prod_templates');
    Cache::forget('illuminate:cache:flexible:created:prod_templates');
    Http::fake([
        'https://api.opnform.com/templates' => Http::sequence()
            ->push([['slug' => 'cached-template', 'name' => 'Cached Template']])
            ->push([
                ['slug' => 'cached-template', 'name' => 'Cached Template'],
                ['slug' => 'refreshed-template', 'name' => 'Refreshed Template'],
            ]),
    ]);

    $this->getJson(route('templates.index'))->assertSuccessful();
    Cache::flush();

    $this->getJson(route('templates.show', 'refreshed-template'))->assertNotFound();
    $this->getJson(route('templates.show', 'refreshed-template'))
        ->assertSuccessful()
        ->assertJsonPath('name', 'Refreshed Template');
    Http::assertSentCount(2);
});

it('returns a real 404 when template slug does not exist', function () {
    // Clear cache to ensure fresh state
    Cache::forget('prod_templates');

    // Mock the config to disable prod templates for this test
    config(['app.self_hosted' => false]);

    $response = $this->getJson(route('templates.show', ['slug' => 'non-existent-template-slug-xyz-123']));

    $response->assertNotFound();
});

it('sanitizes FAQ answers and strips tags from FAQ questions', function () {
    $user = $this->createUser([
        'email' => 'admin@opnform.com',
    ]);
    $this->actingAsUser($user);

    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace);

    $templateData = [
        'name' => 'Sanitized FAQ Template',
        'slug' => 'sanitized-faq-template',
        'short_description' => 'Template with sanitized FAQ data',
        'description' => '<p>Safe description</p>',
        'image_url' => 'https://example.com/image.jpg',
        'publicly_listed' => true,
        'form' => $form->getAttributes(),
        'questions' => [[
            'question' => '<img src=x onerror=alert(1)>What is this?',
            'answer' => '<p onclick=alert(1)><script>alert(1)</script><strong>Safe</strong></p>',
        ]],
    ];

    $response = $this->postJson(route('templates.create'), $templateData)
        ->assertSuccessful();

    $templateId = $response->json('template_id');
    $template = Template::findOrFail($templateId);
    $faq = $template->questions[0] ?? [];

    expect($faq['question'] ?? '')->toBe('What is this?')
        ->and($faq['answer'] ?? '')->toContain('<strong>Safe</strong>')
        ->and($faq['answer'] ?? '')->not->toContain('<script')
        ->and($faq['answer'] ?? '')->not->toContain('onclick=');
});

it('does not allow changing creator_id on template update', function () {
    $owner = $this->createUser(['email' => 'owner@example.com']);
    $attacker = $this->createUser(['email' => 'attacker@example.com']);
    config(['opnform.admin_emails' => [$attacker->email]]);
    $this->actingAsUser($attacker);

    $workspace = $this->createUserWorkspace($owner);
    $form = $this->makeForm($owner, $workspace);
    $template = Template::create([
        'creator_id' => $owner->id,
        'name' => 'Owned Template',
        'slug' => 'owned-template',
        'short_description' => 'Short description',
        'description' => 'Description',
        'image_url' => 'https://example.com/image.jpg',
        'publicly_listed' => false,
        'structure' => $form->getAttributes(),
        'questions' => [],
        'industries' => [],
        'types' => [],
    ]);

    $this->putJson(route('templates.update', ['id' => $template->id]), templateUpdatePayload($form, [
        'creator_id' => $attacker->id,
        'name' => 'Renamed Template',
    ]))->assertSuccessful();

    $template->refresh();
    expect($template->creator_id)->toBe($owner->id);
    expect($template->name)->toBe('Renamed Template');
});

it('does not allow regular users to list templates publicly on update', function () {
    $user = $this->createUser(['email' => 'creator@example.com']);
    $this->actingAsUser($user);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace);
    $template = Template::create([
        'creator_id' => $user->id,
        'name' => 'Private Template',
        'slug' => 'private-template',
        'short_description' => 'Short description',
        'description' => 'Description',
        'image_url' => 'https://example.com/image.jpg',
        'publicly_listed' => false,
        'structure' => $form->getAttributes(),
        'questions' => [],
        'industries' => [],
        'types' => [],
    ]);

    $this->putJson(route('templates.update', ['id' => $template->id]), templateUpdatePayload($form, [
        'slug' => 'private-template',
        'publicly_listed' => true,
    ]))->assertSuccessful();

    expect((bool) $template->fresh()->publicly_listed)->toBeFalse();
});

it('allows template editors to update publicly_listed', function () {
    config(['opnform.template_editor_emails' => ['editor@example.com']]);
    $user = $this->createUser(['email' => 'editor@example.com']);
    $this->actingAsUser($user);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace);
    $template = Template::create([
        'creator_id' => $user->id,
        'name' => 'Editor Template',
        'slug' => 'editor-template',
        'short_description' => 'Short description',
        'description' => 'Description',
        'image_url' => 'https://example.com/image.jpg',
        'publicly_listed' => false,
        'structure' => $form->getAttributes(),
        'questions' => [],
        'industries' => [],
        'types' => [],
    ]);

    $this->putJson(route('templates.update', ['id' => $template->id]), templateUpdatePayload($form, [
        'slug' => 'editor-template',
        'publicly_listed' => true,
    ]))->assertSuccessful();

    expect((bool) $template->fresh()->publicly_listed)->toBeTrue();
});

it('does not change publicly_listed when omitted on update', function () {
    config(['opnform.template_editor_emails' => ['editor@example.com']]);
    $user = $this->createUser(['email' => 'editor@example.com']);
    $this->actingAsUser($user);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace);
    $template = Template::create([
        'creator_id' => $user->id,
        'name' => 'Listed Template',
        'slug' => 'listed-template',
        'short_description' => 'Short description',
        'description' => 'Description',
        'image_url' => 'https://example.com/image.jpg',
        'publicly_listed' => true,
        'structure' => $form->getAttributes(),
        'questions' => [],
        'industries' => [],
        'types' => [],
    ]);
    $payload = templateUpdatePayload($form, [
        'slug' => 'listed-template',
        'name' => 'Renamed Listed Template',
    ]);
    unset($payload['publicly_listed']);

    $this->putJson(route('templates.update', ['id' => $template->id]), $payload)
        ->assertSuccessful();

    $template->refresh();
    expect($template->name)->toBe('Renamed Listed Template');
    expect((bool) $template->publicly_listed)->toBeTrue();
});

it('preserves template list fields when omitted on update', function () {
    $user = $this->createUser(['email' => 'creator@example.com']);
    $this->actingAsUser($user);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace);
    $template = Template::create([
        'creator_id' => $user->id,
        'name' => 'Array Template',
        'slug' => 'array-template',
        'short_description' => 'Short description',
        'description' => 'Description',
        'image_url' => 'https://example.com/image.jpg',
        'publicly_listed' => false,
        'structure' => $form->getAttributes(),
        'questions' => [['question' => 'Q1', 'answer' => 'A1']],
        'industries' => ['healthcare'],
        'types' => ['survey'],
        'related_templates' => ['other-template'],
    ]);
    $payload = templateUpdatePayload($form, [
        'slug' => 'array-template',
        'name' => 'Renamed Array Template',
    ]);
    unset($payload['types'], $payload['industries'], $payload['related_templates'], $payload['questions']);

    $this->putJson(route('templates.update', ['id' => $template->id]), $payload)
        ->assertSuccessful();

    $template->refresh();
    expect($template->name)->toBe('Renamed Array Template');
    expect($template->types)->toBe(['survey']);
    expect($template->industries)->toBe(['healthcare']);
    expect($template->related_templates)->toBe(['other-template']);
    expect($template->questions)->toBe([['question' => 'Q1', 'answer' => 'A1']]);
});

it('accepts null for nullable template list fields and stores empty arrays', function () {
    $user = $this->createUser(['email' => 'creator@example.com']);
    $this->actingAsUser($user);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace);
    $template = Template::create([
        'creator_id' => $user->id,
        'name' => 'Nullable Lists Template',
        'slug' => 'nullable-lists-template',
        'short_description' => 'Short description',
        'description' => 'Description',
        'image_url' => 'https://example.com/image.jpg',
        'structure' => $form->getAttributes(),
        'questions' => [],
        'industries' => ['healthcare'],
        'types' => ['survey'],
        'related_templates' => ['other-template'],
    ]);

    $this->putJson(route('templates.update', ['id' => $template->id]), templateUpdatePayload($form, [
        'slug' => 'nullable-lists-template',
        'types' => null,
        'industries' => null,
        'related_templates' => null,
    ]))->assertSuccessful();

    $template->refresh();
    expect($template->types)->toBe([]);
    expect($template->industries)->toBe([]);
    expect($template->related_templates)->toBe([]);
});

describe('unlisted template disclosure', function () {
    it('does not serve an unlisted template to an anonymous visitor', function () {
        $owner = $this->createUser();
        $this->actingAsUser($owner);
        $workspace = $this->createUserWorkspace($owner);
        $form = $this->makeForm($owner, $workspace);

        $template = Template::create([
            'name' => 'Private Internal Template',
            'slug' => 'private-internal-template',
            'short_description' => 'short',
            'description' => 'long',
            'questions' => [],
            'publicly_listed' => false,
            'creator_id' => $owner->id,
            'structure' => $form->getAttributes(),
        ]);

        // Slugs are name-derived with no random suffix, so they are guessable.
        $this->postJson('/logout');

        $response = $this->getJson(route('templates.show', $template->slug));
        $response->assertNotFound();

        expect($response->getContent())
            ->not->toContain('private-internal-template')
            ->not->toContain('Private Internal Template');
    });

    it('keeps personal templates out of public catalogs and sitemap URLs', function () {
        config(['app.self_hosted' => false]);
        $owner = $this->actingAsUser();
        foreach ([true, false] as $listed) {
            Template::create([
                'creator_id' => $owner->id,
                'name' => $listed ? 'Public Catalog Template' : 'Personal Catalog Template',
                'slug' => $listed ? 'public-catalog-template' : 'personal-catalog-template',
                'short_description' => 'Catalog entry',
                'description' => 'Catalog entry',
                'structure' => ['properties' => []],
                'publicly_listed' => $listed,
            ]);
        }

        $this->getJson(route('templates.index', ['public_only' => true, 'summary' => true]))
            ->assertSuccessful()
            ->assertJsonFragment(['slug' => 'public-catalog-template'])
            ->assertJsonMissing(['slug' => 'personal-catalog-template']);
        $this->getJson(route('templates.index', ['onlymy' => true]))
            ->assertSuccessful()
            ->assertJsonFragment(['slug' => 'personal-catalog-template']);
        $this->getJson(route('sitemap.index'))
            ->assertSuccessful()
            ->assertJsonFragment(['loc' => '/templates/public-catalog-template'])
            ->assertJsonMissing(['loc' => '/templates/personal-catalog-template']);
    });

    it('gives local publication decisions precedence over duplicate upstream records', function () {
        config(['app.self_hosted' => true, 'opnform.show_official_templates' => true]);
        Cache::forget('prod_templates');
        Cache::forget('illuminate:cache:flexible:created:prod_templates');
        Http::fake([
            'https://api.opnform.com/templates' => Http::response([
                ['slug' => 'local-public', 'name' => 'Upstream public'],
                ['slug' => 'local-unlisted', 'name' => 'Upstream unlisted'],
                ['slug' => 'remote-unlisted', 'name' => 'Remote private', 'publicly_listed' => false],
            ]),
        ]);
        foreach ([true, false] as $listed) {
            Template::create([
                'slug' => $listed ? 'local-public' : 'local-unlisted',
                'name' => $listed ? 'Local Public' : 'Local Unlisted',
                'short_description' => 'Local entry',
                'description' => 'Local entry',
                'structure' => ['properties' => []],
                'publicly_listed' => $listed,
            ]);
        }

        $response = $this->getJson(route('templates.index', ['public_only' => true]))->assertSuccessful();
        $slugs = collect($response->json())->pluck('slug');
        expect($slugs->filter(fn ($slug) => $slug === 'local-public'))->toHaveCount(1)
            ->and($slugs->contains('local-unlisted'))->toBeFalse()
            ->and($slugs->contains('remote-unlisted'))->toBeFalse();
        $this->getJson(route('templates.show', 'local-unlisted'))->assertNotFound();
        Http::assertSentCount(1);
    });

    it('answers an upstream outage with a retryable 503 instead of retiring a template', function () {
        config(['app.self_hosted' => true, 'opnform.show_official_templates' => true]);
        Cache::forget('prod_templates');
        Cache::forget('illuminate:cache:flexible:created:prod_templates');
        Http::fake([
            'https://api.opnform.com/templates' => Http::sequence()
                ->push(null, 503)
                ->push([['slug' => 'remote-template', 'name' => 'Remote Template']]),
        ]);

        $this->getJson(route('templates.show', 'remote-template'))
            ->assertStatus(503)
            ->assertHeader('Retry-After', '30')
            ->assertHeader('Cache-Control', 'no-store, private');
        expect(Cache::get('prod_templates'))->toBeNull();
        // Within the minute the failure is remembered, the answer comes without asking upstream.
        $this->getJson(route('templates.show', 'remote-template'))->assertStatus(503);
        Http::assertSentCount(1);

        $this->travel(61)->seconds();
        $this->getJson(route('templates.show', 'remote-template'))
            ->assertSuccessful()
            ->assertJsonPath('slug', 'remote-template');
        Http::assertSentCount(2);
    });

    it('does not treat malformed upstream catalogs as proof that a template is missing', function (array $payload) {
        config(['app.self_hosted' => true, 'opnform.show_official_templates' => true]);
        Cache::forget('prod_templates');
        Cache::forget('illuminate:cache:flexible:created:prod_templates');
        Http::fake(['https://api.opnform.com/templates' => Http::response($payload)]);

        $this->getJson(route('templates.show', 'remote-template'))->assertStatus(503);
    })->with([
        'error object' => [['error' => 'upstream busy']],
        'invalid entry' => [[['name' => 'Missing slug']]],
    ]);

    it('answers an empty upstream catalog like an outage, not by retiring every template', function () {
        config(['app.self_hosted' => true, 'opnform.show_official_templates' => true]);
        Cache::forget('prod_templates');
        Cache::forget('illuminate:cache:flexible:created:prod_templates');
        Http::fake(['https://api.opnform.com/templates' => Http::response([])]);

        $this->getJson(route('templates.show', 'remote-template'))
            ->assertStatus(503)
            ->assertHeader('Retry-After', '30');
        expect(Cache::get('prod_templates'))->toBeNull();
    });

    it('still serves a publicly listed template to an anonymous visitor', function () {
        $owner = $this->createUser();
        $this->actingAsUser($owner);
        $workspace = $this->createUserWorkspace($owner);
        $form = $this->makeForm($owner, $workspace);

        $template = Template::create([
            'name' => 'Public Template',
            'slug' => 'public-template',
            'short_description' => 'short',
            'description' => 'long',
            'questions' => [],
            'publicly_listed' => true,
            'creator_id' => $owner->id,
            'structure' => $form->getAttributes(),
        ]);

        $this->postJson('/logout');
        expect($this->getJson(route('templates.show', $template->slug))->json('slug'))
            ->toBe('public-template');
    });

    it('still serves an unlisted template to its own creator', function () {
        $owner = $this->createUser();
        $this->actingAsUser($owner);
        $workspace = $this->createUserWorkspace($owner);
        $form = $this->makeForm($owner, $workspace);

        $template = Template::create([
            'name' => 'My Draft Template',
            'slug' => 'my-draft-template',
            'short_description' => 'short',
            'description' => 'long',
            'questions' => [],
            'publicly_listed' => false,
            'creator_id' => $owner->id,
            'structure' => $form->getAttributes(),
        ]);

        expect($this->getJson(route('templates.show', $template->slug))->json('slug'))
            ->toBe('my-draft-template');
    });
});

it('does not copy a form password into the template structure', function () {
    $user = $this->createUser(['email' => 'admin@opnform.com']);
    $this->actingAsUser($user);
    $workspace = $this->createUserWorkspace($user);
    $form = $this->makeForm($user, $workspace);
    $form->password = 'super-secret-form-password';
    $form->save();

    $this->postJson(route('templates.create'), [
        'name' => 'Template From Protected Form',
        'slug' => 'template-from-protected-form',
        'short_description' => 'short',
        'description' => 'long',
        'image_url' => 'https://example.com/image.jpg',
        'publicly_listed' => true,
        'form' => $form->getAttributes(),
        'types' => [],
        'industries' => [],
        'related_templates' => [],
        'questions' => [],
    ])->assertSuccessful();

    $template = Template::whereSlug('template-from-protected-form')->firstOrFail();

    expect(json_encode($template->structure))->not->toContain('super-secret-form-password');
});
