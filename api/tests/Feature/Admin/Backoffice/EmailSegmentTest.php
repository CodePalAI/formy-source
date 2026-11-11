<?php

use App\Models\Email\EmailSegment;
use App\Models\User;
use Illuminate\Support\Facades\Config;

beforeEach(function () {
    $this->admin = User::factory()->create(['email' => 'ops@formy.test']);
    Config::set('opnform.admin_emails', ['ops@formy.test']);
    $this->actingAs($this->admin);
});

function segmentPayload(array $overrides = []): array
{
    return array_merge([
        'key' => 'paid.no-forms',
        'name' => 'Paid customers with no forms',
        'filter' => ['all' => [['key' => 'forms_count', 'value' => ['max' => 0]]]],
    ], $overrides);
}

it('refuses everyone who is not an admin', function () {
    $this->actingAs(User::factory()->create());

    $this->getJson(route('admin.backoffice.email-segments.index'))->assertForbidden();
});

it('rejects a filter that is not in the catalogue', function () {
    // A segment is reused across campaigns, so a bad filter here is a bad
    // audience many times over rather than once.
    $this->postJson(route('admin.backoffice.email-segments.store'), segmentPayload([
        'filter' => ['all' => [['key' => 'made_up']]],
    ]))->assertStatus(422)->assertJsonValidationErrors('filter');
});

it('rejects a key that is not a safe identifier', function () {
    $this->postJson(route('admin.backoffice.email-segments.store'), segmentPayload([
        'key' => 'Not A Key',
    ]))->assertStatus(422)->assertJsonValidationErrors('key');
});

it('refuses a duplicate key', function () {
    EmailSegment::factory()->create(['key' => 'paid.no-forms']);

    $this->postJson(route('admin.backoffice.email-segments.store'), segmentPayload())
        ->assertStatus(422)
        ->assertJsonValidationErrors('key');
});

it('allows a segment to keep its own key when updated', function () {
    $segment = EmailSegment::factory()->create(['key' => 'paid.no-forms']);

    $this->putJson(
        route('admin.backoffice.email-segments.update', $segment->uuid),
        segmentPayload(['name' => 'Renamed'])
    )->assertOk();

    expect($segment->fresh()->name)->toBe('Renamed');
});

it('caches the size when a segment is saved', function () {
    User::factory()->count(2)->create();

    $response = $this->postJson(route('admin.backoffice.email-segments.store'), segmentPayload([
        'filter' => ['all' => []],
    ]));

    // The list screen should not resolve a large audience per row, and the
    // timestamp is what stops a week-old number being read as current.
    $response->assertCreated();
    expect($response->json('cached_size'))->toBe(3)
        ->and($response->json('cached_size_at'))->not->toBeNull();
});

it('shows who is in a segment, not just how many', function () {
    User::factory()->count(2)->create();
    $segment = EmailSegment::factory()->create(['filter' => ['all' => []]]);

    $response = $this->getJson(route('admin.backoffice.email-segments.show', $segment->uuid));

    // The sample catches a filter that is valid and completely wrong.
    $response->assertOk()->assertJsonPath('count', 3);
    expect($response->json('sample'))->toHaveCount(3);
});

it('will not let a built-in segment be deleted', function () {
    $segment = EmailSegment::factory()->system()->create();

    $this->deleteJson(route('admin.backoffice.email-segments.destroy', $segment->uuid))
        ->assertStatus(422);

    expect(EmailSegment::find($segment->id))->not->toBeNull();
});

it('will not let a built-in segment be re-keyed', function () {
    $segment = EmailSegment::factory()->system()->create(['key' => 'system.churn-risk']);

    $this->putJson(
        route('admin.backoffice.email-segments.update', $segment->uuid),
        segmentPayload(['key' => 'something.else', 'name' => 'Churn risk'])
    )->assertOk();

    // Renaming the key would make the next import create a second copy rather
    // than update this one.
    expect($segment->fresh()->key)->toBe('system.churn-risk')
        ->and($segment->fresh()->name)->toBe('Churn risk');
});

it('deletes a segment an admin created', function () {
    $segment = EmailSegment::factory()->create();

    $this->deleteJson(route('admin.backoffice.email-segments.destroy', $segment->uuid))
        ->assertOk();

    expect(EmailSegment::find($segment->id))->toBeNull();
});

it('searches by name and key', function () {
    EmailSegment::factory()->create(['name' => 'Churn risk', 'key' => 'churn.risk']);
    EmailSegment::factory()->create(['name' => 'New signups', 'key' => 'new.signups']);

    $response = $this->getJson(route('admin.backoffice.email-segments.index', ['q' => 'churn']));

    expect($response->json('data'))->toHaveCount(1);
});
