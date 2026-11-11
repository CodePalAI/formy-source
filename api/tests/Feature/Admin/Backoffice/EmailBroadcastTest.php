<?php

use App\Models\Email\EmailBroadcast;
use App\Models\Email\EmailBroadcastRecipient;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailSegment;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use Illuminate\Support\Facades\Config;
use Tests\TestHelpers\EmailBroadcastTestHelpers;

uses(EmailBroadcastTestHelpers::class);

beforeEach(function () {
    config()->set('email.send_window.categories', []);
    $this->useBroadcastTransport();

    $this->admin = User::factory()->create(['email' => 'ops@formy.test']);
    Config::set('opnform.admin_emails', ['ops@formy.test']);
    $this->actingAs($this->admin);

    $this->template = EmailTemplate::factory()->create([
        'key' => 'broadcast.announcement',
        'category' => 'marketing',
        'status' => EmailTemplate::STATUS_ACTIVE,
    ]);
});

function broadcastPayload(array $overrides = []): array
{
    return array_merge([
        'name' => 'March announcement',
        'template_key' => 'broadcast.announcement',
        'audience_filter' => ['all' => [['key' => 'plan', 'value' => ['free']]]],
    ], $overrides);
}

it('refuses everyone who is not an admin', function () {
    $this->actingAs(User::factory()->create());

    $this->getJson(route('admin.backoffice.email-broadcasts.index'))->assertForbidden();
});

it('creates a broadcast as a draft whatever status the client asked for', function () {
    // Saving must never be the thing that starts mailing people.
    $response = $this->postJson(
        route('admin.backoffice.email-broadcasts.store'),
        broadcastPayload(['status' => EmailBroadcast::STATUS_SENDING])
    );

    $response->assertCreated()->assertJsonPath('status', EmailBroadcast::STATUS_DRAFT);
});

it('rejects an audience filter that is not in the catalogue', function () {
    $response = $this->postJson(route('admin.backoffice.email-broadcasts.store'), broadcastPayload([
        'audience_filter' => ['all' => [['key' => 'secret_backdoor', 'value' => true]]],
    ]));

    // A typo must be a 422, not a campaign that quietly resolves to nobody —
    // or worse, to everybody.
    $response->assertStatus(422)->assertJsonValidationErrors('audience_filter');
});

it('preserves agent-authored context when the editor omits it', function () {
    $context = ['announcement' => ['title' => 'Saved campaign content']];
    $broadcast = EmailBroadcast::factory()->create([
        'template_key' => $this->template->key,
        'context' => $context,
    ]);

    $this->putJson(route('admin.backoffice.email-broadcasts.update', $broadcast->uuid), broadcastPayload())
        ->assertOk()->assertJsonPath('context', $context);
    expect($broadcast->fresh()->context)->toBe($context);
});

it('allows an explicit replacement or clearing of campaign context', function ($context) {
    $broadcast = EmailBroadcast::factory()->create([
        'template_key' => $this->template->key,
        'context' => ['announcement' => ['title' => 'Original content']],
    ]);

    $this->putJson(route('admin.backoffice.email-broadcasts.update', $broadcast->uuid), broadcastPayload([
        'context' => $context,
    ]))->assertOk();
    expect($broadcast->fresh()->context)->toBe($context);
})->with([
    'replacement' => [['announcement' => ['title' => 'New content']]],
    'clear' => [null],
]);

it('names every unknown filter in one response', function () {
    $response = $this->postJson(route('admin.backoffice.email-broadcasts.store'), broadcastPayload([
        'audience_filter' => ['all' => [['key' => 'nope'], ['key' => 'also_nope']]],
    ]));

    $response->assertStatus(422);
    expect($response->json('errors.audience_filter.0'))
        ->toContain('nope')
        ->toContain('also_nope');
});

it('drops an ad-hoc filter when a saved segment is chosen', function () {
    $segment = EmailSegment::factory()->create();

    $response = $this->postJson(route('admin.backoffice.email-broadcasts.store'), broadcastPayload([
        'segment_uuid' => $segment->uuid,
    ]));

    // Two answers to "who is this going to" is one too many.
    $response->assertCreated()->assertJsonPath('audience_filter', null);
    expect(EmailBroadcast::first()->email_segment_id)->toBe($segment->id);
});

it('refuses to edit a broadcast that has started sending', function () {
    $broadcast = EmailBroadcast::factory()->sending()->create([
        'template_key' => 'broadcast.announcement',
    ]);

    $response = $this->putJson(
        route('admin.backoffice.email-broadcasts.update', $broadcast->uuid),
        broadcastPayload(['name' => 'Renamed mid-flight'])
    );

    // Editing halfway through would mean two different emails going out under
    // one name, with no record of who got which.
    $response->assertStatus(422)->assertJsonValidationErrors('status');
});

it('will not schedule a broadcast with no audience', function () {
    $broadcast = EmailBroadcast::factory()->create([
        'template_key' => 'broadcast.announcement',
        'audience_filter' => null,
    ]);

    $response = $this->reviewedBroadcastTransition($broadcast, 'schedule', [
        'scheduled_at' => now()->addHour()->toIso8601String(),
    ]);

    $response->assertStatus(422)->assertJsonValidationErrors('audience_filter');
});

it('will not send a broadcast whose template was archived', function () {
    $this->template->update(['status' => EmailTemplate::STATUS_ARCHIVED]);

    $broadcast = EmailBroadcast::factory()->create([
        'template_key' => 'broadcast.announcement',
        'audience_filter' => ['all' => []],
    ]);

    $response = $this->reviewedBroadcastTransition($broadcast, 'send');

    $response->assertStatus(422)->assertJsonValidationErrors('template_key');
});

it('will not schedule into the past', function () {
    $broadcast = EmailBroadcast::factory()->create([
        'template_key' => 'broadcast.announcement',
        'audience_filter' => ['all' => []],
    ]);

    $this->postJson(route('admin.backoffice.email-broadcasts.transition', $broadcast->uuid), [
        'action' => 'schedule',
        'scheduled_at' => now()->subHour()->toIso8601String(),
    ])->assertStatus(422);
});

it('sends when told to and materialises the list', function () {
    User::factory()->count(3)->create();

    $broadcast = EmailBroadcast::factory()->create([
        'template_key' => 'broadcast.announcement',
        'audience_filter' => ['all' => []],
    ]);

    $this->reviewedBroadcastTransition($broadcast, 'send')->assertOk();

    // Four: the three plus the admin created in beforeEach.
    expect($broadcast->recipients()->count())->toBe(4);
});

it('stops a live broadcast and leaves nothing looking in flight', function () {
    User::factory()->count(4)->create();

    $broadcast = EmailBroadcast::factory()->create([
        'template_key' => 'broadcast.announcement',
        'audience_filter' => ['all' => []],
        'throttle_per_minute' => 1,
    ]);

    $this->reviewedBroadcastTransition($broadcast, 'send')->assertOk();
    $this->postJson(route('admin.backoffice.email-broadcasts.transition', $broadcast->uuid), ['action' => 'stop'])
        ->assertOk()
        ->assertJsonPath('status', EmailBroadcast::STATUS_CANCELLED);

    expect($broadcast->recipients()->where('status', 'pending')->count())->toBe(0);
});

it('refuses to delete a broadcast that is still sending', function () {
    $broadcast = EmailBroadcast::factory()->sending()->create([
        'template_key' => 'broadcast.announcement',
    ]);

    $this->deleteJson(route('admin.backoffice.email-broadcasts.destroy', $broadcast->uuid))
        ->assertStatus(422)
        ->assertJsonValidationErrors('status');
});

it('previews an audience without committing to anything', function () {
    User::factory()->count(2)->create();

    $response = $this->postJson(route('admin.backoffice.email-broadcasts.preview'), [
        'filter' => ['all' => []],
    ]);

    // The sample is what catches a filter that is valid and completely wrong;
    // the count alone would not.
    $response->assertOk()->assertJsonPath('count', 3);
    expect($response->json('sample'))->toHaveCount(3);
});

it('rejects an unknown filter in a preview too', function () {
    $this->postJson(route('admin.backoffice.email-broadcasts.preview'), [
        'filter' => ['all' => [['key' => 'nope']]],
    ])->assertStatus(422)->assertJsonValidationErrors('filter');
});

it('sends a test without creating recipients', function () {
    $broadcast = EmailBroadcast::factory()->create([
        'template_key' => 'broadcast.announcement',
        'audience_filter' => ['all' => []],
    ]);

    $this->postJson(route('admin.backoffice.email-broadcasts.test', $broadcast->uuid), [
        'email' => 'me@formy.test',
    ])->assertOk()->assertJsonPath('sent', true);

    expect($broadcast->recipients()->count())->toBe(0);
    $this->assertBroadcastSentCount(1);
});

it('lists recipients with why each one was skipped', function () {
    $broadcast = EmailBroadcast::factory()->create(['template_key' => 'broadcast.announcement']);

    EmailBroadcastRecipient::factory()->create([
        'email_broadcast_id' => $broadcast->id,
        'status' => EmailBroadcastRecipient::STATUS_SKIPPED,
        'skip_reason' => EmailBroadcastRecipient::SKIP_SUPPRESSED,
    ]);
    EmailBroadcastRecipient::factory()->create([
        'email_broadcast_id' => $broadcast->id,
        'status' => EmailBroadcastRecipient::STATUS_SENT,
    ]);

    $response = $this->getJson(
        route('admin.backoffice.email-broadcasts.recipients', [$broadcast->uuid, 'status' => 'skipped'])
    );

    $response->assertOk();
    expect($response->json('data'))->toHaveCount(1)
        ->and($response->json('data.0.skip_reason'))->toBe('suppressed');
});

it('reports engagement from the ledger rather than its own counters', function () {
    $broadcast = EmailBroadcast::factory()->create(['template_key' => 'broadcast.announcement']);

    EmailMessage::factory()->count(3)->create([
        'source_type' => EmailBroadcast::class,
        'source_id' => $broadcast->id,
        'status' => 'sent',
        'sent_at' => now(),
    ]);
    EmailMessage::factory()->create([
        'source_type' => EmailBroadcast::class,
        'source_id' => $broadcast->id,
        'status' => 'delivered',
        'sent_at' => now(),
        'delivered_at' => now(),
        'first_opened_at' => now(),
        'first_clicked_at' => now(),
    ]);

    $response = $this->getJson(route('admin.backoffice.email-broadcasts.show', $broadcast->uuid));

    // One source of truth. A second set of counters on the broadcast would
    // eventually disagree, with no way to know which was right.
    $response->assertOk()
        ->assertJsonPath('engagement.delivered', 1)
        ->assertJsonPath('engagement.accepted', 4)
        ->assertJsonPath('engagement.opened', 1)
        ->assertJsonPath('engagement.open_rate', 25);
});

it('says no data rather than zero percent before anything is sent', function () {
    $broadcast = EmailBroadcast::factory()->create(['template_key' => 'broadcast.announcement']);

    // A 0% reads as failure; "no data" reads as no data.
    $this->getJson(route('admin.backoffice.email-broadcasts.show', $broadcast->uuid))
        ->assertOk()
        ->assertJsonPath('engagement.open_rate', null)
        ->assertJsonPath('progress', null);
});

it('offers only active templates in the composer options', function () {
    EmailTemplate::factory()->create([
        'key' => 'broadcast.archived',
        'status' => EmailTemplate::STATUS_ARCHIVED,
    ]);

    $response = $this->getJson(route('admin.backoffice.email-broadcasts.options'));

    $keys = collect($response->json('templates'))->pluck('key');

    expect($keys)->toContain('broadcast.announcement')
        ->and($keys)->not->toContain('broadcast.archived');
});

it('exposes the filter catalogue so the UI cannot offer a filter that fails closed', function () {
    $response = $this->getJson(route('admin.backoffice.email-broadcasts.options'));

    $keys = collect($response->json('filters'))->pluck('key');

    $response->assertOk();
    expect($keys)->toContain('plan')
        ->and($keys)->toContain('last_seen_days_ago');
});

it('counts what is waiting, which is what goes stale when the scheduler stops', function () {
    EmailBroadcast::factory()->create(['status' => EmailBroadcast::STATUS_SCHEDULED, 'scheduled_at' => now()->subHour()]);

    $sending = EmailBroadcast::factory()->sending()->create();
    EmailBroadcastRecipient::factory()->count(3)->create(['email_broadcast_id' => $sending->id]);

    $this->getJson(route('admin.backoffice.email-broadcasts.summary'))
        ->assertOk()
        ->assertJsonPath('overdue', 1)
        ->assertJsonPath('in_flight', 1)
        ->assertJsonPath('pending_recipients', 3);
});

it('filters the list by status', function () {
    EmailBroadcast::factory()->count(2)->create();
    EmailBroadcast::factory()->sending()->create();

    $response = $this->getJson(route('admin.backoffice.email-broadcasts.index', ['status' => 'sending']));

    expect($response->json('data'))->toHaveCount(1);
});

/**
 * Same envelope trap as the automation detail route: `additional()` wraps the
 * resource in `data` despite `withoutWrapping()`, and the editor shipped
 * reading the envelope itself, which showed a blank form over a real broadcast.
 */
it('returns the broadcast under data alongside engagement and delivery', function () {
    $broadcast = EmailBroadcast::factory()->create(['name' => 'מעטפה']);

    $response = $this->getJson(route('admin.backoffice.email-broadcasts.show', $broadcast->uuid))
        ->assertSuccessful();

    expect(array_keys($response->json()))->toBe(['data', 'engagement', 'delivery']);
    expect($response->json('data.name'))->toBe('מעטפה');
    expect($response->json('name'))->toBeNull();
});
