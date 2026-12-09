<?php

use App\Models\Template;

it('uses real template timestamps without fabricating sitemap freshness', function (?string $createdAt, ?string $updatedAt, ?string $expected) {
    $template = new Template([
        'name' => 'Public template',
        'slug' => 'public-template',
        'description' => 'Public template description',
        'short_description' => 'Public template summary',
        'image_url' => 'https://example.com/template.jpg',
        'publicly_listed' => true,
        'structure' => ['properties' => []],
    ]);
    $template->timestamps = false;
    $template->created_at = $createdAt;
    $template->updated_at = $updatedAt;
    $template->save();

    $entry = ['loc' => '/templates/public-template'];
    if ($expected !== null) {
        $entry['lastmod'] = $expected;
    }

    $response = $this->getJson(route('sitemap.index'))->assertOk();
    expect(collect($response->json())->firstWhere('loc', '/templates/public-template'))->toBe($entry);
})->with([
    'updated timestamp' => ['2024-01-01 00:00:00', '2024-06-01 00:00:00', '2024-06-01T00:00:00+00:00'],
    'creation timestamp fallback' => ['2024-01-01 00:00:00', null, '2024-01-01T00:00:00+00:00'],
    'unknown timestamps' => [null, null, null],
]);

it('does not advertise unlisted templates in the sitemap', function () {
    Template::create([
        'name' => 'Private template',
        'slug' => 'private-template',
        'description' => 'Private template description',
        'short_description' => 'Private template summary',
        'image_url' => 'https://example.com/template.jpg',
        'publicly_listed' => false,
        'structure' => ['properties' => []],
    ]);

    $this->getJson(route('sitemap.index'))
        ->assertOk()
        ->assertJsonMissing(['loc' => '/templates/private-template']);
});
