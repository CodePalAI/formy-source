<?php

namespace Tests\Feature\Admin\Backoffice;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Config;

/**
 * The live activity feed behind the users console alerts. What matters here is
 * not the shape of the payload but the promises the alerts make: nothing is
 * announced twice, opening the page is silent, and an event is reported no
 * matter how the table happens to be filtered.
 */
function pulseAdmin(): User
{
    Config::set('opnform.admin_emails', ['pulse-admin@example.com']);
    Config::set('opnform.moderator_emails', ['pulse-admin@example.com']);

    return User::factory()->create([
        'email' => 'pulse-admin@example.com',
        'created_at' => Carbon::now()->subYears(2),
        'email_verified_at' => Carbon::now()->subYears(2),
    ]);
}

function pulseModerator(): User
{
    Config::set('opnform.admin_emails', ['pulse-admin@example.com']);
    Config::set('opnform.moderator_emails', ['pulse-admin@example.com', 'pulse-mod@example.com']);

    return User::factory()->create(['email' => 'pulse-mod@example.com']);
}

function seedFormFor(User $owner, array $attributes = []): Form
{
    $workspace = Workspace::factory()->create();
    $owner->workspaces()->sync([$workspace->id => ['role' => 'admin']]);

    return Form::factory()->create(array_merge([
        'workspace_id' => $workspace->id,
        'creator_id' => $owner->id,
        'properties' => [],
    ], $attributes));
}

afterEach(function () {
    Carbon::setTestNow();
});

it('rejects unauthenticated and moderator-only callers', function () {
    $this->getJson('/admin/activity-pulse')->assertStatus(401);

    $this->actingAs(pulseModerator())
        ->getJson('/admin/activity-pulse')
        ->assertStatus(403);
});

it('returns a bare cursor on the first call so opening the page is silent', function () {
    $admin = pulseAdmin();
    User::factory()->create(['created_at' => Carbon::now()->subMinute()]);

    $payload = $this->actingAs($admin)
        ->getJson('/admin/activity-pulse')
        ->assertSuccessful()
        ->json();

    expect($payload['events'])->toBe([])
        ->and($payload['since'])->toBeNull()
        ->and($payload['generated_at'])->not->toBeNull()
        ->and($payload['counts']['user_registered'])->toBe(0);
});

it('reports a sign-up that happened after the cursor', function () {
    $admin = pulseAdmin();
    $since = Carbon::now()->subMinutes(2);

    User::factory()->create(['name' => 'Dana Cohen', 'created_at' => Carbon::now()->subMinute()]);

    $payload = $this->actingAs($admin)
        ->getJson('/admin/activity-pulse?since=' . urlencode($since->toIso8601String()))
        ->assertSuccessful()
        ->json();

    $registrations = collect($payload['events'])->where('type', 'user_registered');

    expect($registrations)->toHaveCount(1)
        ->and($registrations->first()['label'])->toBe('Dana Cohen')
        ->and($payload['counts']['user_registered'])->toBe(1);
});

it('does not replay an event once the cursor has moved past it', function () {
    $admin = pulseAdmin();

    User::factory()->create(['created_at' => Carbon::now()->subMinutes(3)]);

    $payload = $this->actingAs($admin)
        ->getJson('/admin/activity-pulse?since=' . urlencode(Carbon::now()->subMinutes(5)->toIso8601String()))
        ->assertSuccessful()
        ->json();

    expect(collect($payload['events'])->where('type', 'user_registered'))->toHaveCount(1);

    $next = $this->actingAs($admin)
        ->getJson('/admin/activity-pulse?since=' . urlencode($payload['generated_at']))
        ->assertSuccessful()
        ->json();

    expect(collect($next['events'])->where('type', 'user_registered'))->toHaveCount(0);
});

it('reports a new form and the person who built it', function () {
    $admin = pulseAdmin();
    $owner = User::factory()->create(['name' => 'Noa Levi', 'created_at' => Carbon::now()->subYear()]);

    seedFormFor($owner, ['title' => 'Lead capture', 'created_at' => Carbon::now()->subMinute()]);

    $payload = $this->actingAs($admin)
        ->getJson('/admin/activity-pulse?since=' . urlencode(Carbon::now()->subMinutes(5)->toIso8601String()))
        ->assertSuccessful()
        ->json();

    $event = collect($payload['events'])->firstWhere('type', 'form_created');

    expect($event)->not->toBeNull()
        ->and($event['label'])->toBe('Lead capture')
        ->and($event['actor'])->toBe('Noa Levi')
        ->and($payload['counts']['form_created'])->toBe(1);
});

it('reports an email verification but not for an account created in the same window', function () {
    $admin = pulseAdmin();
    $since = Carbon::now()->subMinutes(5);

    // Verified an old account: a genuine "confirmed their email" moment.
    User::factory()->create([
        'name' => 'Old Account',
        'created_at' => Carbon::now()->subMonth(),
        'email_verified_at' => Carbon::now()->subMinute(),
    ]);

    // Signed up and verified inside the same window: one person, one event.
    User::factory()->create([
        'name' => 'Brand New',
        'created_at' => Carbon::now()->subMinutes(2),
        'email_verified_at' => Carbon::now()->subMinute(),
    ]);

    $payload = $this->actingAs($admin)
        ->getJson('/admin/activity-pulse?since=' . urlencode($since->toIso8601String()))
        ->assertSuccessful()
        ->json();

    $verifications = collect($payload['events'])->where('type', 'email_verified');

    expect($verifications)->toHaveCount(1)
        ->and($verifications->first()['label'])->toBe('Old Account')
        ->and($payload['counts']['email_verified'])->toBe(1)
        ->and(collect($payload['events'])->where('type', 'user_registered'))->toHaveCount(1);
});

it('reports completed responses and ignores partial ones', function () {
    $admin = pulseAdmin();
    $owner = User::factory()->create(['name' => 'Yael Bar', 'created_at' => Carbon::now()->subYear()]);
    $form = seedFormFor($owner, ['title' => 'Feedback', 'created_at' => Carbon::now()->subMonth()]);

    $form->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_COMPLETED]);
    $form->submissions()->create(['data' => [], 'status' => FormSubmission::STATUS_PARTIAL]);

    $payload = $this->actingAs($admin)
        ->getJson('/admin/activity-pulse?since=' . urlencode(Carbon::now()->subMinutes(5)->toIso8601String()))
        ->assertSuccessful()
        ->json();

    $submissions = collect($payload['events'])->where('type', 'submission_received');

    // The form *and* the account behind it: an alert naming only the form
    // leaves the operator a lookup away from knowing whose console it landed
    // in, which is the first thing they act on.
    expect($submissions)->toHaveCount(1)
        ->and($submissions->first()['label'])->toBe('Feedback')
        ->and($submissions->first()['actor'])->toBe('Yael Bar')
        ->and($payload['counts']['submission_received'])->toBe(1);
});

it('clamps a stale cursor instead of replaying hours of history', function () {
    $admin = pulseAdmin();

    User::factory()->create(['created_at' => Carbon::now()->subHours(6)]);
    User::factory()->create(['created_at' => Carbon::now()->subMinutes(10)]);

    $payload = $this->actingAs($admin)
        ->getJson('/admin/activity-pulse?since=' . urlencode(Carbon::now()->subDays(2)->toIso8601String()))
        ->assertSuccessful()
        ->json();

    expect(collect($payload['events'])->where('type', 'user_registered'))->toHaveCount(1)
        ->and($payload['counts']['user_registered'])->toBe(1);
});
