<?php

use App\Service\FormImport\FormImportException;
use App\Service\FormImport\Importers\TallyImporter;
use App\Service\Security\PublicWebhookUrl;
use Illuminate\Support\Facades\Http;

// The importer reads a public page on an allowlisted form site. A redirect
// from that site must not carry the request anywhere the first address could
// not have gone: another host, or an address inside our own network.

function importerFetch(string $url): string
{
    $fetch = new ReflectionMethod(TallyImporter::class, 'fetchHtml');

    return $fetch->invoke(new TallyImporter(), $url);
}

beforeEach(function () {
    PublicWebhookUrl::resolveHostsUsing(fn (string $host) => match ($host) {
        'tally.so' => ['93.184.216.34'],
        default => ['169.254.169.254'],
    });
});

afterEach(function () {
    PublicWebhookUrl::resolveHostsUsing(null);
});

it('follows a redirect that stays on the form site', function () {
    Http::fake([
        'https://tally.so/r/old' => Http::response('', 301, ['Location' => '/r/new']),
        'https://tally.so/r/new' => Http::response('<html>ok</html>'),
    ]);

    expect(importerFetch('https://tally.so/r/old'))->toBe('<html>ok</html>');
});

it('refuses a redirect to another host', function () {
    Http::fake([
        'https://tally.so/r/abc' => Http::response('', 302, ['Location' => 'http://169.254.169.254/latest/meta-data/']),
        '*' => Http::response('secret'),
    ]);

    expect(fn () => importerFetch('https://tally.so/r/abc'))->toThrow(FormImportException::class);
    Http::assertSentCount(1);
});

it('refuses an allowlisted host that resolves inside the network', function () {
    PublicWebhookUrl::resolveHostsUsing(fn () => ['10.0.0.5']);
    Http::fake(['*' => Http::response('secret')]);

    expect(fn () => importerFetch('https://tally.so/r/abc'))->toThrow(FormImportException::class);
    Http::assertNothingSent();
});

it('stops after three redirects', function () {
    Http::fake(['https://tally.so/*' => Http::response('', 302, ['Location' => '/r/loop'])]);

    expect(fn () => importerFetch('https://tally.so/r/abc'))->toThrow(FormImportException::class);
    Http::assertSentCount(4);
});
