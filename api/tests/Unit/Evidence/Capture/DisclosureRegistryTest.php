<?php

use App\Services\Evidence\Capture\DisclosureRegistry;

uses(Tests\TestCase::class);

it('keeps protected disclosure registry in sync with client copy', function (string $locale): void {
    $path = base_path("../client/i18n/lang/{$locale}.json");
    if (! is_file($path)) {
        $this->markTestSkipped('Client i18n directory is absent in this checkout.');
    }

    $json = json_decode(file_get_contents($path), true, 512, JSON_THROW_ON_ERROR);
    $client = $json['forms']['signatureInput']['consentDisclosure'] ?? null;

    expect(app(DisclosureRegistry::class)->text('he-v2', $locale))->toBe($client)
        ->and(app(DisclosureRegistry::class)->text('pdf-v2', $locale))->toBeNull();
})->with(['he', 'en']);
