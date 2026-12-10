<?php

use App\Service\FormImport\Importers\TallyImporter;
use App\Service\Security\PublicWebhookUrl;
use Illuminate\Http\Client\Request;
use Illuminate\Support\Facades\Http;

// Names Formy sends to browsers and to other sites. Formy is a fork; these
// must name Formy, not the upstream project. client/test/unit/
// no-upstream-brand.test.ts scans the source; this file checks what the
// running API sends.

it('names its session cookie after Formy', function () {
    $response = $this->getJson('/content/feature-flags');

    $names = collect($response->headers->getCookies())->map->getName();

    expect($names)->toContain('formy_session');
    expect($names->filter(fn (string $name) => stripos($name, 'opnform') !== false))->toBeEmpty();
});

it('identifies the form importer as Formy to the sites it reads', function () {
    Http::fake(['tally.so/*' => Http::response('<html></html>')]);
    PublicWebhookUrl::resolveHostsUsing(fn () => ['93.184.216.34']);

    try {
        $fetch = new ReflectionMethod(TallyImporter::class, 'fetchHtml');
        $fetch->invoke(new TallyImporter(), 'https://tally.so/r/abc123');
    } finally {
        PublicWebhookUrl::resolveHostsUsing(null);
    }

    Http::assertSent(fn (Request $request) => $request->header('User-Agent') === ['Mozilla/5.0 (compatible; FormyImporter/1.0)']);
});

it('names neither upstream nor its former name in public API responses', function () {
    $user = $this->createUser();
    $form = $this->createForm($user, $this->createUserWorkspace($user));

    $responses = [
        $this->getJson('/content/feature-flags')->assertOk(),
        $this->getJson('/forms/'.$form->slug)->assertOk(),
        $this->postJson('/forms/'.$form->slug.'/answer', []),
        $this->getJson('/forms/a-form-that-does-not-exist')->assertNotFound(),
        $this->get('/'),
    ];

    foreach ($responses as $response) {
        $headers = collect($response->headers->all())
            ->map(fn (array $values, string $name) => $name.': '.implode(', ', $values))
            ->implode("\n");

        expect($headers)->not->toMatch('/opn\s?form|notionforms/i');
        expect((string) $response->getContent())->not->toMatch('/OpnForm|opnform\.com|notionforms/i');
    }
});
