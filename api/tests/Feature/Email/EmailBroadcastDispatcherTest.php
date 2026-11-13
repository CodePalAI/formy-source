<?php

use App\Models\Email\EmailBroadcast;
use App\Models\Email\EmailBroadcastRecipient;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailSuppression;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Service\Email\EmailBroadcastDispatcher;
use Tests\TestHelpers\EmailBroadcastTestHelpers;

uses(EmailBroadcastTestHelpers::class);

beforeEach(function () {
    // Otherwise every assertion here depends on which day the suite runs:
    // Shabbat and the festivals block non-transactional sends.
    config()->set('email.send_window.categories', []);
    $this->useBroadcastTransport();

    $this->dispatcher = app(EmailBroadcastDispatcher::class);

    $this->template = EmailTemplate::factory()->create([
        'key' => 'broadcast.announcement',
        'category' => 'marketing',
        'status' => EmailTemplate::STATUS_ACTIVE,
    ]);
});

function broadcastFor(array $attributes = []): EmailBroadcast
{
    return EmailBroadcast::factory()->create(array_merge([
        'template_key' => 'broadcast.announcement',
        'audience_filter' => ['all' => []],
    ], $attributes));
}

it('writes one recipient row per person when it starts', function () {
    User::factory()->count(3)->create();
    $broadcast = broadcastFor();

    $this->dispatcher->materialize($broadcast);

    expect($broadcast->recipients()->count())->toBe(3)
        ->and($broadcast->fresh()->total_recipients)->toBe(3);
});

it('does not re-resolve the audience once it is locked', function () {
    User::factory()->count(2)->create();
    $broadcast = broadcastFor();

    $this->dispatcher->materialize($broadcast);

    // Somebody signs up mid-campaign. They must not receive an announcement
    // about something that happened before they existed.
    User::factory()->create();
    $this->dispatcher->materialize($broadcast->fresh());

    expect($broadcast->recipients()->count())->toBe(2);
});

it('mails one copy per address even when two accounts share it', function () {
    User::factory()->create(['email' => 'shared@example.test']);
    User::factory()->create(['email' => 'SHARED@example.test']);

    $broadcast = broadcastFor();
    $this->dispatcher->materialize($broadcast);

    // One person, one copy — regardless of how the address was cased.
    expect($broadcast->recipients()->count())->toBe(1);
});

it('sends to the materialised list and records each send in the ledger', function () {
    User::factory()->count(2)->create();

    $broadcast = broadcastFor();
    $this->dispatcher->start($broadcast);

    expect($broadcast->fresh()->sent_count)->toBe(2)
        ->and($broadcast->recipients()->where('status', 'sent')->count())->toBe(2);
});

it('stops at the throttle rather than sending the whole list at once', function () {
    User::factory()->count(5)->create();

    $broadcast = broadcastFor(['throttle_per_minute' => 2]);
    $this->dispatcher->start($broadcast);

    // A large send that goes out in one burst looks like a spam run to the
    // receiving side, and competes with password resets for the same workers.
    expect($broadcast->fresh()->sent_count)->toBe(2)
        ->and($broadcast->fresh()->status)->toBe(EmailBroadcast::STATUS_SENDING);
});

it('finishes only when nothing is left pending', function () {
    User::factory()->count(3)->create();

    $broadcast = broadcastFor(['throttle_per_minute' => 2]);
    $this->dispatcher->start($broadcast);

    expect($broadcast->fresh()->status)->toBe(EmailBroadcast::STATUS_SENDING);

    $this->dispatcher->drain($broadcast->fresh());

    expect($broadcast->fresh()->status)->toBe(EmailBroadcast::STATUS_SENT)
        ->and($broadcast->fresh()->completed_at)->not->toBeNull();
});

it('skips a suppressed address and says why rather than dropping the row', function () {
    User::factory()->create(['email' => 'gone@example.test']);
    User::factory()->create(['email' => 'here@example.test']);

    EmailSuppression::create([
        'email' => 'gone@example.test',
        'scope' => 'all',
        'reason' => 'unsubscribe',
        'source' => 'test',
    ]);

    $broadcast = broadcastFor();
    $this->dispatcher->start($broadcast);

    $skipped = $broadcast->recipients()->where('email', 'gone@example.test')->first();

    // "We sent to 1 of 2" is only answerable if the other row is still there
    // and says why.
    expect($skipped->status)->toBe(EmailBroadcastRecipient::STATUS_SKIPPED)
        ->and($skipped->skip_reason)->toBe('unsubscribe')
        ->and($broadcast->fresh()->sent_count)->toBe(1)
        ->and($broadcast->fresh()->skipped_count)->toBe(1);
});

it('never sends a broadcast that is not in sending', function () {
    User::factory()->count(2)->create();

    $broadcast = broadcastFor(['status' => EmailBroadcast::STATUS_PAUSED]);
    EmailBroadcastRecipient::factory()->count(2)->create([
        'email_broadcast_id' => $broadcast->id,
    ]);

    $result = $this->dispatcher->drain($broadcast);

    expect($result['sent'])->toBe(0);
    $this->assertBroadcastSentCount(0);
});

it('stops rather than substituting something else when the template is archived', function () {
    User::factory()->count(2)->create();

    $broadcast = broadcastFor();
    $this->dispatcher->materialize($broadcast);
    $broadcast->forceFill(['status' => EmailBroadcast::STATUS_SENDING])->save();

    $this->template->update(['status' => EmailTemplate::STATUS_ARCHIVED]);

    $this->dispatcher->drain($broadcast->fresh());

    expect($broadcast->fresh()->status)->toBe(EmailBroadcast::STATUS_CANCELLED)
        ->and($broadcast->fresh()->stopped_reason)->toBe('template_unavailable');
    $this->assertBroadcastSentCount(0);
});

it('waits for the send window instead of dropping the campaign', function () {
    User::factory()->count(2)->create();

    // Quiet hours covering the whole day, for the marketing category.
    config()->set('email.send_window.categories', ['marketing']);
    config()->set('email.send_window.quiet_start', 0);
    config()->set('email.send_window.quiet_end', 24);

    $broadcast = broadcastFor();
    $this->dispatcher->start($broadcast);

    // Still sending, nobody mailed, nothing lost.
    expect($broadcast->fresh()->status)->toBe(EmailBroadcast::STATUS_SENDING)
        ->and($broadcast->fresh()->sent_count)->toBe(0)
        ->and($broadcast->recipients()->where('status', 'pending')->count())->toBe(2);
    $this->assertBroadcastSentCount(0);
});

it('returns an abandoned claim to the queue rather than losing the recipient', function () {
    User::factory()->count(1)->create();

    $broadcast = broadcastFor();
    $this->dispatcher->materialize($broadcast);
    $broadcast->forceFill(['status' => EmailBroadcast::STATUS_SENDING])->save();

    // A worker took the row and was killed before resolving it.
    $broadcast->recipients()->update([
        'status' => EmailBroadcastRecipient::STATUS_CLAIMED,
        'claimed_at' => now()->subHour(),
    ]);

    // Without the reclaim this row is never retried and never counted: the
    // broadcast would report itself finished with that person never mailed.
    $this->dispatcher->drain($broadcast->fresh());

    expect($broadcast->fresh()->sent_count)->toBe(1)
        ->and($broadcast->fresh()->status)->toBe(EmailBroadcast::STATUS_SENT);
});

it('does not steal a claim that is still fresh', function () {
    User::factory()->count(1)->create();

    $broadcast = broadcastFor();
    $this->dispatcher->materialize($broadcast);
    $broadcast->forceFill(['status' => EmailBroadcast::STATUS_SENDING])->save();

    $broadcast->recipients()->update([
        'status' => EmailBroadcastRecipient::STATUS_CLAIMED,
        'claimed_at' => now(),
    ]);

    $this->dispatcher->drain($broadcast->fresh());

    // A slow-but-alive send must not be duplicated.
    $this->assertBroadcastSentCount(0);
    expect($broadcast->fresh()->status)->toBe(EmailBroadcast::STATUS_SENDING);
});

it('marks the remainder skipped when stopped so the numbers still add up', function () {
    User::factory()->count(4)->create();

    $broadcast = broadcastFor(['throttle_per_minute' => 1]);
    $this->dispatcher->start($broadcast);

    $this->dispatcher->stop($broadcast->fresh(), 'stopped_by_admin');

    $fresh = $broadcast->fresh();

    expect($fresh->status)->toBe(EmailBroadcast::STATUS_CANCELLED)
        ->and($fresh->sent_count + $fresh->skipped_count + $fresh->failed_count)
        ->toBe($fresh->total_recipients)
        ->and($fresh->recipients()->where('status', 'pending')->count())->toBe(0);
});

it('resumes from where it stopped rather than starting over', function () {
    User::factory()->count(4)->create();

    $broadcast = broadcastFor(['throttle_per_minute' => 2]);
    $this->dispatcher->start($broadcast);
    $this->dispatcher->pause($broadcast->fresh());

    $broadcast->fresh()->forceFill(['status' => EmailBroadcast::STATUS_SENDING])->save();
    $this->dispatcher->drain($broadcast->fresh());

    // Four recipients, two batches of two — not six sends.
    expect($broadcast->fresh()->sent_count)->toBe(4);
    $this->assertBroadcastSentCount(4);
});

it('releases a scheduled broadcast when its time comes and not before', function () {
    User::factory()->count(1)->create();

    $future = broadcastFor(['status' => EmailBroadcast::STATUS_SCHEDULED, 'scheduled_at' => now()->addHour()]);
    $due = broadcastFor(['status' => EmailBroadcast::STATUS_SCHEDULED, 'scheduled_at' => now()->subMinute()]);

    $result = $this->dispatcher->tick();

    expect($result['released'])->toBe(1)
        ->and($due->fresh()->status)->toBe(EmailBroadcast::STATUS_SENT)
        ->and($future->fresh()->status)->toBe(EmailBroadcast::STATUS_SCHEDULED);
});

it('ties each send back to its ledger row', function () {
    User::factory()->create(['email' => 'reader@example.test']);

    $broadcast = broadcastFor();
    $this->dispatcher->start($broadcast);

    $recipient = $broadcast->recipients()->first();
    $message = EmailMessage::find($recipient->email_message_id);

    // The link is what makes a broadcast's open rate a query against the same
    // table as everything else, rather than a second set of counters.
    expect($message)->not->toBeNull()
        ->and($message->source_type)->toBe(EmailBroadcast::class)
        ->and($message->source_id)->toBe($broadcast->id)
        ->and($message->to_email)->toBe('reader@example.test');
});

it('sends a test without touching the recipient list', function () {
    User::factory()->count(3)->create();

    $broadcast = broadcastFor();
    $sent = $this->dispatcher->sendTest($broadcast, 'me@example.test');

    // Allowed on a draft and repeatable: getting the copy right takes more
    // than one look at it.
    expect($sent)->toBeTrue()
        ->and($broadcast->recipients()->count())->toBe(0)
        ->and($broadcast->fresh()->status)->toBe(EmailBroadcast::STATUS_DRAFT);
    $this->assertBroadcastSentCount(1);
});

it('does not mail an abandoned claim twice when the send already went out', function () {
    $user = User::factory()->create();

    $broadcast = broadcastFor();
    $this->dispatcher->materialize($broadcast);
    $broadcast->forceFill(['status' => EmailBroadcast::STATUS_SENDING])->save();

    $recipient = $broadcast->recipients()->firstOrFail();

    // The crash landed *after* the transport took the message: the ledger row
    // exists, but the recipient was never moved off `claimed`.
    $recipient->forceFill([
        'status' => EmailBroadcastRecipient::STATUS_CLAIMED,
        'claimed_at' => now()->subHour(),
    ])->save();

    $ledger = EmailMessage::create([
        'template_key' => $this->template->key,
        'category' => $this->template->category,
        'status' => EmailMessage::STATUS_SENT,
        'to_email' => $recipient->email,
        'subject' => 'כבר נשלח',
        'user_id' => $user->id,
        'source_type' => EmailBroadcast::class,
        'source_id' => $broadcast->id,
    ]);

    $this->dispatcher->drain($broadcast->fresh());

    // Re-queueing would have mailed this person a second time.
    $this->assertBroadcastSentCount(0);

    $recipient->refresh();
    expect($recipient->status)->toBe(EmailBroadcastRecipient::STATUS_SENT)
        ->and($recipient->email_message_id)->toBe($ledger->id)
        ->and($broadcast->fresh()->status)->toBe(EmailBroadcast::STATUS_SENT);
});
