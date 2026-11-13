<?php

namespace Tests\Feature\Admin\Backoffice;

use App\Http\Controllers\Admin\Backoffice\AlertController;
use App\Jobs\Admin\SendAdminAlert;
use App\Models\AdminAlert;
use App\Models\AdminAlertDelivery;
use App\Models\User;
use App\Service\Admin\AdminAlertService;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Config;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;

function alertsAdmin(): User
{
    Config::set('opnform.admin_emails', ['alerts-admin@example.com']);
    Config::set('opnform.moderator_emails', ['alerts-admin@example.com']);

    return User::factory()->create([
        'email' => 'alerts-admin@example.com',
        'name' => 'Alerts Admin',
    ]);
}

/**
 * @param  array<string, mixed>  $attributes
 */
function alertRow(array $attributes = []): AdminAlert
{
    $alert = AdminAlert::create(array_merge([
        'type' => AdminAlert::TYPE_SPAM_FORM,
        'severity' => AdminAlert::SEVERITY_CRITICAL,
        'title' => 'Suspicious form',
        'reason' => 'Asks visitors for their banking password.',
        'user_name' => 'Suspect User',
        'user_email' => 'suspect@example.test',
    ], collect($attributes)->except('created_at')->all()));

    if (isset($attributes['created_at'])) {
        AdminAlert::withoutTimestamps(fn () => $alert->forceFill([
            'created_at' => $attributes['created_at'],
        ])->save());
    }

    return $alert->refresh();
}

it('is admin-only', function () {
    $stranger = User::factory()->create();

    $this->getJson('/admin/alerts')->assertStatus(401);
    $this->actingAs($stranger)->getJson('/admin/alerts')->assertStatus(403);
    $this->actingAs($stranger)->getJson('/admin/alerts/summary')->assertStatus(403);
});

it('defaults to the open queue and reports the counts alongside it', function () {
    $admin = alertsAdmin();

    alertRow(['title' => 'Open one']);
    alertRow(['title' => 'Open two', 'severity' => AdminAlert::SEVERITY_WARNING]);
    alertRow([
        'title' => 'Handled',
        'acknowledged_at' => now(),
        'acknowledged_by' => $admin->id,
    ]);

    $response = $this->actingAs($admin)->getJson('/admin/alerts')->assertSuccessful();

    expect($response->json('data.*.title'))->toEqualCanonicalizing(['Open one', 'Open two'])
        ->and($response->json('meta.stats.unacknowledged'))->toBe(2)
        ->and($response->json('meta.stats.critical'))->toBe(1)
        ->and($response->json('meta.stats.total'))->toBe(3);
});

/**
 * A queue that buries its own backlog is not a queue: an open alert from last
 * week has to outrank a handled one from this morning whatever the secondary
 * ordering is.
 */
it('keeps open alerts ahead of acknowledged ones regardless of sort', function (string $sort) {
    $admin = alertsAdmin();

    alertRow([
        'title' => 'Handled but recent',
        'acknowledged_at' => now(),
        'acknowledged_by' => $admin->id,
        'created_at' => Carbon::parse('2026-03-10 12:00:00'),
    ]);
    alertRow(['title' => 'Open but old', 'created_at' => Carbon::parse('2026-03-01 12:00:00')]);

    $titles = $this->actingAs($admin)
        ->getJson("/admin/alerts?status=all&sort={$sort}")
        ->assertSuccessful()
        ->json('data.*.title');

    expect($titles[0])->toBe('Open but old');
})->with(['newest', 'oldest', 'severity']);

it('acknowledges and reopens a single alert', function () {
    $admin = alertsAdmin();
    $alert = alertRow();

    $this->actingAs($admin)
        ->postJson("/admin/alerts/{$alert->id}/acknowledge")
        ->assertSuccessful()
        ->assertJsonPath('stats.unacknowledged', 0);

    expect($alert->fresh()->acknowledged_at)->not->toBeNull()
        ->and($alert->fresh()->acknowledged_by)->toBe($admin->id);

    $this->actingAs($admin)
        ->postJson("/admin/alerts/{$alert->id}/acknowledge", ['acknowledged' => false])
        ->assertSuccessful()
        ->assertJsonPath('stats.unacknowledged', 1);

    expect($alert->fresh()->acknowledged_at)->toBeNull()
        ->and($alert->fresh()->acknowledged_by)->toBeNull();
});

/**
 * Bulk acknowledge is scoped by the same filters the operator is looking at.
 * Clearing the screen must never clear a backlog that was never on it.
 */
it('acknowledges in bulk only within the active filters', function () {
    $admin = alertsAdmin();

    $critical = alertRow(['severity' => AdminAlert::SEVERITY_CRITICAL]);
    $warning = alertRow(['severity' => AdminAlert::SEVERITY_WARNING]);

    $this->actingAs($admin)
        ->postJson('/admin/alerts/acknowledge-all', ['severity' => AdminAlert::SEVERITY_WARNING])
        ->assertSuccessful()
        ->assertJsonPath('acknowledged', 1);

    expect($warning->fresh()->acknowledged_at)->not->toBeNull()
        ->and($critical->fresh()->acknowledged_at)->toBeNull();
});

it('searches the identity snapshot so alerts about deleted accounts stay findable', function () {
    $admin = alertsAdmin();

    alertRow(['user_email' => 'ghost@example.test', 'title' => 'Ghost form', 'user_id' => null]);
    alertRow(['user_email' => 'someone@example.test', 'title' => 'Other form']);

    $titles = $this->actingAs($admin)
        ->getJson('/admin/alerts?q=ghost@example.test')
        ->assertSuccessful()
        ->json('data.*.title');

    expect($titles)->toBe(['Ghost form']);
});

/**
 * A `%` or `_` pasted out of a support ticket is a literal, not a wildcard.
 * Unescaped, `%` matches everything and the operator's "no results" answer
 * silently becomes "all results".
 */
it('treats like wildcards in the search term as literals', function () {
    $admin = alertsAdmin();

    alertRow(['title' => '100% legitimate']);
    alertRow(['title' => 'Ordinary form']);

    $titles = $this->actingAs($admin)
        ->getJson('/admin/alerts?'.http_build_query(['q' => '100%']))
        ->assertSuccessful()
        ->json('data.*.title');

    expect($titles)->toBe(['100% legitimate']);
});

it('caps per_page so an unbounded page size cannot be requested', function () {
    $admin = alertsAdmin();

    $this->actingAs($admin)
        ->getJson('/admin/alerts?per_page='.(AlertController::PER_PAGE_MAX + 1))
        ->assertStatus(422);

    $this->actingAs($admin)
        ->getJson('/admin/alerts?per_page='.AlertController::PER_PAGE_MAX)
        ->assertSuccessful();
});

it('serves the badge count from its own endpoint', function () {
    $admin = alertsAdmin();
    alertRow();
    alertRow(['acknowledged_at' => now(), 'acknowledged_by' => $admin->id]);

    $this->actingAs($admin)
        ->getJson('/admin/alerts/summary')
        ->assertSuccessful()
        ->assertJsonPath('unacknowledged', 1)
        ->assertJsonPath('total', 2);
});

it('persists an operator notification intent when an alert is raised', function () {
    Mail::fake();
    Queue::fake([SendAdminAlert::class]);
    Config::set('opnform.admin_emails', ['ops@example.test']);
    Config::set('formy.moderation.recipient', null);

    $user = User::factory()->create();

    (new AdminAlertService())->raise(
        type: AdminAlert::TYPE_SPAM_FORM,
        title: 'Phishy form',
        user: $user,
        reason: 'Collects card numbers.',
        severity: AdminAlert::SEVERITY_CRITICAL,
    );

    expect(AdminAlert::query()->count())->toBe(1);

    expect(AdminAlertDelivery::sole()->alert_id)->toBe(AdminAlert::sole()->id)
        ->and(AdminAlertDelivery::sole()->state)->toBe('pending');
    Mail::assertNothingQueued();
    Queue::assertPushed(SendAdminAlert::class, fn ($job) => $job->deliveryId === AdminAlertDelivery::sole()->id);
});

/**
 * A detector that re-runs on every save must not open one alert — and send one
 * email — per keystroke.
 */
it('folds a repeat of an open alert into the existing row', function () {
    Mail::fake();
    Queue::fake([SendAdminAlert::class]);
    Config::set('opnform.admin_emails', ['ops@example.test']);
    Config::set('formy.moderation.recipient', null);

    $user = User::factory()->create();
    $service = new AdminAlertService();

    $service->raise(
        type: AdminAlert::TYPE_SPAM_FORM,
        title: 'Phishy form',
        user: $user,
        reason: 'First verdict.',
    );
    $service->raise(
        type: AdminAlert::TYPE_SPAM_FORM,
        title: 'Phishy form',
        user: $user,
        reason: 'Second verdict.',
        severity: AdminAlert::SEVERITY_CRITICAL,
    );

    $alert = AdminAlert::query()->sole();

    expect($alert->reason)->toBe('Second verdict.')
        // The stronger verdict wins, so a repeat can escalate but never soften.
        ->and($alert->severity)->toBe(AdminAlert::SEVERITY_CRITICAL)
        ->and($alert->meta['repeat_count'])->toBe(2);
});

/** A repeat at the same severity really is a repeat, and stays silent. */
it('does not re-notify when a repeat says nothing new', function () {
    Mail::fake();
    Queue::fake([SendAdminAlert::class]);
    Config::set('opnform.admin_emails', ['ops@example.test']);
    Config::set('formy.moderation.recipient', null);

    $user = User::factory()->create();
    $service = new AdminAlertService();

    foreach (['First verdict.', 'Same again.'] as $reason) {
        $service->raise(
            type: AdminAlert::TYPE_SPAM_FORM,
            title: 'Phishy form',
            user: $user,
            reason: $reason,
            severity: AdminAlert::SEVERITY_WARNING,
        );
    }

    expect(AdminAlertDelivery::count())->toBe(1);
});

/**
 * The one transition worth pushing. A first pass saying "a human should look"
 * followed by "this would have been an automatic block" must not leave the
 * operators' only notification describing the weaker verdict.
 */
it('notifies again when a repeat escalates the verdict', function () {
    Mail::fake();
    Queue::fake([SendAdminAlert::class]);
    Config::set('opnform.admin_emails', ['ops@example.test']);
    Config::set('formy.moderation.recipient', null);

    $user = User::factory()->create();
    $service = new AdminAlertService();

    $service->raise(
        type: AdminAlert::TYPE_SPAM_FORM,
        title: 'Phishy form',
        user: $user,
        reason: 'Worth a look.',
        severity: AdminAlert::SEVERITY_WARNING,
    );
    $service->raise(
        type: AdminAlert::TYPE_SPAM_FORM,
        title: 'Phishy form',
        user: $user,
        reason: 'Definitely harvesting credentials.',
        severity: AdminAlert::SEVERITY_CRITICAL,
    );

    expect(AdminAlert::query()->count())->toBe(1);
    expect(AdminAlertDelivery::count())->toBe(2);
});

/**
 * An acknowledged alert is a closed case, not a silenced one — the same problem
 * happening again has to reach the operator a second time.
 */
it('raises a fresh alert once the previous one was acknowledged', function () {
    Mail::fake();
    Queue::fake([SendAdminAlert::class]);
    Config::set('opnform.admin_emails', ['ops@example.test']);
    Config::set('formy.moderation.recipient', null);

    $user = User::factory()->create();
    $service = new AdminAlertService();

    $first = $service->raise(
        type: AdminAlert::TYPE_SPAM_FORM,
        title: 'Phishy form',
        user: $user,
        reason: 'First verdict.',
    );
    $first->forceFill(['acknowledged_at' => now(), 'acknowledged_by' => $user->id])->save();

    $service->raise(
        type: AdminAlert::TYPE_SPAM_FORM,
        title: 'Phishy form',
        user: $user,
        reason: 'It came back.',
    );

    expect(AdminAlert::query()->count())->toBe(2);
    expect(AdminAlertDelivery::count())->toBe(2);
});

it('never blocks the account it alerts about', function () {
    Mail::fake();
    Queue::fake([SendAdminAlert::class]);
    Config::set('opnform.admin_emails', ['ops@example.test']);

    $user = User::factory()->create();

    (new AdminAlertService())->raise(
        type: AdminAlert::TYPE_SPAM_FORM,
        title: 'Phishy form',
        user: $user,
        reason: 'Collects card numbers.',
        severity: AdminAlert::SEVERITY_CRITICAL,
    );

    expect($user->fresh()->is_blocked)->toBeFalse()
        ->and($user->fresh()->blocked_at)->toBeNull();
});

/**
 * `to=2026-03-04` means "through the end of the 4th". Compared literally it
 * resolves to midnight and silently drops the whole final day — which is the
 * day an operator filtering a moderation queue is most often after.
 */
it('includes the whole of the final day in a date range', function () {
    $admin = alertsAdmin();

    alertRow(['title' => 'Late that day', 'created_at' => Carbon::parse('2026-03-04 22:30:00')]);
    alertRow(['title' => 'Next day', 'created_at' => Carbon::parse('2026-03-05 09:00:00')]);

    $titles = $this->actingAs($admin)
        ->getJson('/admin/alerts?status=all&from=2026-03-04&to=2026-03-04')
        ->assertSuccessful()
        ->json('data.*.title');

    expect($titles)->toBe(['Late that day']);
});

/**
 * Bulk acknowledge must honour every narrowing filter, not just the dropdowns.
 * An operator who searched, saw two rows and pressed the button must not clear
 * the rows the search was hiding.
 */
it('does not acknowledge rows the active search is hiding', function () {
    $admin = alertsAdmin();

    $matching = alertRow(['title' => 'Ghost form', 'user_email' => 'ghost@example.test']);
    $hidden = alertRow(['title' => 'Unrelated form', 'user_email' => 'someone@example.test']);

    $this->actingAs($admin)
        ->postJson('/admin/alerts/acknowledge-all', ['q' => 'ghost@example.test'])
        ->assertSuccessful()
        ->assertJsonPath('acknowledged', 1);

    expect($matching->fresh()->acknowledged_at)->not->toBeNull()
        ->and($hidden->fresh()->acknowledged_at)->toBeNull();
});

/**
 * The confirmation dialog is sized from this number, so it has to describe what
 * the button would actually take — not the global backlog.
 */
it('reports how many open alerts the active filters match', function () {
    $admin = alertsAdmin();

    alertRow(['severity' => AdminAlert::SEVERITY_CRITICAL]);
    alertRow(['severity' => AdminAlert::SEVERITY_WARNING]);
    alertRow(['severity' => AdminAlert::SEVERITY_WARNING]);

    $response = $this->actingAs($admin)
        ->getJson('/admin/alerts?severity='.AdminAlert::SEVERITY_WARNING)
        ->assertSuccessful();

    expect($response->json('meta.stats.unacknowledged'))->toBe(3)
        ->and($response->json('meta.stats.matching_open'))->toBe(2);
});
