<?php

use App\Models\Email\EmailMessage;
use App\Models\Email\EmailMessageEvent;
use App\Models\User;
use Illuminate\Support\Facades\Config;

beforeEach(function () {
    Config::set('opnform.admin_emails', ['email-admin@example.com']);
    Config::set('opnform.moderator_emails', ['email-admin@example.com']);
});

function emailAdmin(): User
{
    return User::factory()->create(['email' => 'email-admin@example.com']);
}

it('refuses the email log to a signed-in non-admin', function () {
    $this->actingAs(User::factory()->create())
        ->getJson('/admin/emails')
        ->assertForbidden();
});

it('refuses the email log to an anonymous caller', function () {
    $this->getJson('/admin/emails')->assertUnauthorized();
});

it('lists messages newest first', function () {
    $admin = emailAdmin();

    EmailMessage::factory()->create(['subject' => 'Older', 'created_at' => now()->subDay()]);
    EmailMessage::factory()->create(['subject' => 'Newer', 'created_at' => now()]);

    $subjects = $this->actingAs($admin)
        ->getJson('/admin/emails')
        ->assertOk()
        ->json('data.*.subject');

    expect($subjects)->toBe(['Newer', 'Older']);
});

it('groups every failure mode under one attention filter', function () {
    $admin = emailAdmin();

    EmailMessage::factory()->bounced()->create();
    EmailMessage::factory()->create(['status' => EmailMessage::STATUS_COMPLAINED]);
    EmailMessage::factory()->create(['status' => EmailMessage::STATUS_FAILED]);
    EmailMessage::factory()->delivered()->create();

    $statuses = $this->actingAs($admin)
        ->getJson('/admin/emails?status=attention')
        ->assertOk()
        ->json('data.*.status');

    expect($statuses)->toHaveCount(3)
        ->and($statuses)->not->toContain(EmailMessage::STATUS_DELIVERED);
});

it('finds a message by recipient, subject or provider id', function (string $query) {
    $admin = emailAdmin();

    EmailMessage::factory()->create([
        'to_email' => 'findme@example.com',
        'subject' => 'Your receipt',
        'provider_message_id' => '0102-ses-id',
    ]);
    EmailMessage::factory()->create(['to_email' => 'other@example.com', 'subject' => 'Something else']);

    $data = $this->actingAs($admin)
        ->getJson('/admin/emails?q=' . urlencode($query))
        ->assertOk()
        ->json('data');

    expect($data)->toHaveCount(1)
        ->and($data[0]['to_email'])->toBe('findme@example.com');
})->with(['findme@example.com', 'receipt', '0102-ses-id']);

it('searches case-insensitively', function () {
    $admin = emailAdmin();
    EmailMessage::factory()->create(['to_email' => 'sharon@example.com', 'subject' => 'Hello']);

    expect($this->actingAs($admin)->getJson('/admin/emails?q=SHARON')->json('data'))->toHaveCount(1);
});

it('windows the log so the table is never scanned in full', function () {
    $admin = emailAdmin();

    EmailMessage::factory()->create(['subject' => 'Recent', 'created_at' => now()->subDays(3)]);
    EmailMessage::factory()->create(['subject' => 'Ancient', 'created_at' => now()->subDays(200)]);

    expect($this->actingAs($admin)->getJson('/admin/emails')->json('data.*.subject'))
        ->toBe(['Recent'])
        ->and($this->actingAs($admin)->getJson('/admin/emails?days=365')->json('data.*.subject'))
        ->toContain('Ancient');
});

it('orders the messages in trouble first when sorting by severity', function () {
    $admin = emailAdmin();

    EmailMessage::factory()->delivered()->create();
    EmailMessage::factory()->bounced()->create();
    EmailMessage::factory()->create(['status' => EmailMessage::STATUS_COMPLAINED]);

    expect($this->actingAs($admin)->getJson('/admin/emails?sort=severity')->json('data.*.status'))
        ->toBe([
            EmailMessage::STATUS_COMPLAINED,
            EmailMessage::STATUS_BOUNCED,
            EmailMessage::STATUS_DELIVERED,
        ]);
});

it('rejects an unknown sort or an oversized page', function () {
    $admin = emailAdmin();

    $this->actingAs($admin)->getJson('/admin/emails?sort=drop-table')->assertStatus(422);
    $this->actingAs($admin)->getJson('/admin/emails?per_page=1000')->assertStatus(422);
    $this->actingAs($admin)->getJson('/admin/emails?days=9999')->assertStatus(422);
});

it('returns the full timeline for one message but not for the list', function () {
    $admin = emailAdmin();
    $message = EmailMessage::factory()->delivered()->create();

    EmailMessageEvent::create([
        'email_message_id' => $message->id,
        'event_type' => EmailMessageEvent::SENT,
        'occurred_at' => now()->subMinute(),
    ]);
    EmailMessageEvent::create([
        'email_message_id' => $message->id,
        'event_type' => EmailMessageEvent::DELIVERED,
        'occurred_at' => now(),
    ]);

    $this->actingAs($admin)
        ->getJson('/admin/emails')
        ->assertOk()
        ->assertJsonMissingPath('data.0.events');

    $events = $this->actingAs($admin)
        ->getJson('/admin/emails/' . $message->uuid)
        ->assertOk()
        ->json('events');

    expect($events)->toHaveCount(2)
        ->and(array_column($events, 'type'))->toBe([EmailMessageEvent::SENT, EmailMessageEvent::DELIVERED]);
});

it('links a message to the account behind the address', function () {
    $admin = emailAdmin();
    $user = User::factory()->create(['name' => 'Sharon']);
    EmailMessage::factory()->create(['user_id' => $user->id, 'to_email' => $user->email]);

    expect($this->actingAs($admin)->getJson('/admin/emails')->json('data.0.user.name'))->toBe('Sharon');
});

/**
 * The summary drives operational decisions, so its denominator matters more
 * than any single count on it.
 */
it('excludes suppressed mail from the delivery rate', function () {
    $admin = emailAdmin();

    EmailMessage::factory()->delivered()->count(8)->create();
    EmailMessage::factory()->bounced()->count(2)->create();
    // A deliberate non-send. Counting it as a failure would make a working
    // unsubscribe list look like a deliverability problem.
    EmailMessage::factory()->suppressed()->count(90)->create();

    $summary = $this->actingAs($admin)->getJson('/admin/emails/summary')->assertOk()->json();

    expect($summary['total'])->toBe(100)
        ->and($summary['attempted'])->toBe(10)
        ->and($summary['rates']['delivered'])->toEqual(80)
        ->and($summary['rates']['bounced'])->toEqual(20);
});

it('reports no rate at all rather than zero when nothing was sent', function () {
    expect($this->actingAs(emailAdmin())->getJson('/admin/emails/summary')->json('rates.delivered'))->toBeNull();
});

it('measures opens against delivered mail, not everything sent', function () {
    $admin = emailAdmin();

    EmailMessage::factory()->delivered()->count(4)->create(['first_opened_at' => now()]);
    EmailMessage::factory()->delivered()->count(4)->create();
    // Never had a chance to be opened; must not dilute the rate.
    EmailMessage::factory()->bounced()->count(92)->create();

    $engagement = $this->actingAs($admin)->getJson('/admin/emails/summary')->json('engagement');

    expect($engagement['delivered'])->toBe(8)
        ->and($engagement['opened'])->toBe(4)
        ->and($engagement['open_rate'])->toEqual(50);
});

it('breaks health down per template so a bad one is identifiable', function () {
    $admin = emailAdmin();

    EmailMessage::factory()->bounced()->count(3)->create(['template_key' => 'lifecycle.activation-1h']);
    EmailMessage::factory()->delivered()->count(7)->create(['template_key' => 'system.welcome']);

    $templates = collect($this->actingAs($admin)->getJson('/admin/emails/summary')->json('top_templates'))
        ->keyBy('template_key');

    expect($templates['lifecycle.activation-1h']['bounced'])->toBe(3)
        ->and($templates['system.welcome']['delivered'])->toBe(7);
});

it('scopes the summary to one category when asked', function () {
    $admin = emailAdmin();

    EmailMessage::factory()->delivered()->count(3)->create(['category' => EmailMessage::CATEGORY_MARKETING]);
    EmailMessage::factory()->delivered()->count(5)->create(['category' => EmailMessage::CATEGORY_TRANSACTIONAL]);

    expect($this->actingAs($admin)->getJson('/admin/emails/summary?category=marketing')->json('total'))->toBe(3);
});

it('does not mistake the summary route for a message id', function () {
    $this->actingAs(emailAdmin())
        ->getJson('/admin/emails/summary')
        ->assertOk()
        ->assertJsonStructure(['counts', 'rates', 'engagement']);
});
