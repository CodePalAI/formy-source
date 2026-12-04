<?php

use App\Models\Template;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

/*
 * A form keeps every answer, so no template may ask for a password. Until
 * 2026-10-23 three did: the mobile banking enrollment (a row of ours, seeded
 * from its local record) and the new account application and gaming community
 * registration (proxied from upstream). Each became a Formy-owned file with a
 * note in the password's place, and all three retired on 2026-11-05 (410):
 * their files are gone, and the API serves no upstream record without a file
 * (docs/seo/decision-log/2026-11-05-helpful-content-template-noindex-retire.md).
 * It would still serve a listed row, so the one production keeps for the
 * mobile banking enrollment, seeded from the old local record with its password
 * field, is unlisted by 2026_11_05_100200_unlist_retired_templates.
 */

const RETIRED_PASSWORD_TEMPLATES = [
    'mobile-banking-enrollment-form-template',
    'new-account-application-form-template',
    'gaming-community-forum-registration-form-template',
];

beforeEach(function () {
    $passwordField = fn (string $id) => ['id' => $id, 'type' => 'text', 'name' => 'Password', 'placeholder' => 'Enter your password'];
    config(['app.self_hosted' => true, 'opnform.show_official_templates' => true]);
    Cache::forget('prod_templates');
    Cache::forget('illuminate:cache:flexible:created:prod_templates');
    Http::preventStrayRequests();
    Http::fake(['https://api.opnform.com/templates' => Http::response([
        ['id' => 53, 'slug' => 'new-account-application-form-template', 'name' => 'New Account Application Form Template', 'publicly_listed' => true,
            'questions' => [], 'structure' => ['properties' => [$passwordField('190b0986')]]],
        ['id' => 153, 'slug' => 'gaming-community-forum-registration-form-template', 'name' => 'Gaming Community Forum Registration Form Template', 'publicly_listed' => true,
            'questions' => [], 'structure' => ['properties' => [$passwordField('cccd82ca')]]],
    ])]);
});

it('neither serves nor lists a retired template, though upstream may still list it', function (string $slug) {
    $this->getJson(route('templates.show', $slug))->assertNotFound();

    expect(collect($this->getJson(route('templates.index'))->assertSuccessful()->json())->pluck('slug'))->not->toContain($slug);
})->with(RETIRED_PASSWORD_TEMPLATES);

it('unlists the mobile banking row, so the API serves its password field no more', function () {
    $slug = 'mobile-banking-enrollment-form-template';
    $row = Template::create([
        'slug' => $slug,
        'name' => 'Mobile Banking Enrollment Form Template',
        'short_description' => 'Stale row copy',
        'description' => 'Stale row copy',
        'structure' => ['properties' => [['id' => 'd5c14612-6eb2-4b0d-8ec2-47fdb4b5c008', 'type' => 'password', 'name' => 'Password']]],
        'questions' => [],
        'publicly_listed' => true,
    ]);
    $saved = Template::create([
        'creator_id' => $this->createUser()->id,
        'slug' => 'checkbook-request-form-template',
        'name' => 'Checkbook Request Form Template',
        'short_description' => 'A user\'s own copy',
        'description' => 'A user\'s own copy',
        'structure' => ['properties' => []],
        'questions' => [],
        'publicly_listed' => true,
    ]);
    $this->getJson(route('templates.show', $slug))->assertSuccessful()
        ->assertJsonPath('structure.properties.0.type', 'password');

    $migration = require database_path('migrations/2026_11_05_100200_unlist_retired_templates.php');
    $migration->up();
    // Idempotent: a second run finds nothing left to unlist and changes nothing.
    $migration->up();

    expect($row->fresh()->publicly_listed)->toBeFalse()
        ->and($saved->fresh()->publicly_listed)->toBeTrue('a template a user saved stays theirs');
    $this->getJson(route('templates.show', $slug))->assertNotFound();
    expect(collect($this->getJson(route('templates.index'))->assertSuccessful()->json())->pluck('slug'))->not->toContain($slug);
});
