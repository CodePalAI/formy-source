<?php

use App\Mail\Email\RenderedTemplateMail;
use App\Models\Email\EmailAutomationRun;
use App\Models\Email\EmailMessage;
use App\Models\Email\EmailMessageEvent;
use App\Models\Email\EmailTemplate;
use App\Models\User;
use App\Service\Email\EmailMessageRecorder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Schema;

/**
 * The ledger's contract: every email the app sends leaves a row, that row can
 * be tied back to the provider's own id, and nothing here can stop mail going
 * out.
 */
it('opens a ledger row for mail the engine does not own', function () {
    Mail::raw('Test body', function ($message) {
        $message->to('Recipient@Example.com', 'Test Recipient')->subject('A subject');
    });

    $record = EmailMessage::query()->first();

    expect($record)->not->toBeNull()
        ->and($record->to_email)->toBe('recipient@example.com')
        ->and($record->subject)->toBe('A subject')
        // Unmapped mail is transactional, so a future unsubscribe can never
        // silently swallow something the user needs.
        ->and($record->category)->toBe(EmailMessage::CATEGORY_TRANSACTIONAL)
        ->and($record->uuid)->not->toBeEmpty();
});

it('links a ledger row to the account that owns the address', function () {
    $user = User::factory()->create(['email' => 'owner@example.com']);

    Mail::raw('Test body', function ($message) {
        // Cased differently on purpose: addresses are matched case-insensitively
        // everywhere in this system, and the link must not depend on how the
        // caller happened to spell it.
        $message->to('OWNER@example.com')->subject('Hello');
    });

    expect(EmailMessage::query()->first()->user_id)->toBe($user->id);
});

it('stamps the ledger id onto the outgoing message so the provider can echo it back', function () {
    $header = config('email.headers.message_id');
    $seen = null;

    \Illuminate\Support\Facades\Event::listen(
        \Illuminate\Mail\Events\MessageSent::class,
        function ($event) use ($header, &$seen) {
            $seen = $event->message->getHeaders()->get($header)?->getBodyAsString();
        },
    );

    Mail::raw('Test body', function ($message) {
        $message->to('someone@example.com')->subject('Stamped');
    });

    expect($seen)->not->toBeNull()
        ->and($seen)->toBe(EmailMessage::query()->first()->uuid);
});

it('records the send and advances the message to sent', function () {
    Mail::raw('Test body', function ($message) {
        $message->to('someone@example.com')->subject('Sent');
    });

    $record = EmailMessage::query()->first();

    expect($record->status)->toBe(EmailMessage::STATUS_SENT)
        ->and($record->sent_at)->not->toBeNull()
        ->and($record->events()->where('event_type', EmailMessageEvent::SENT)->count())->toBe(1);
});

it('does not open a second row for a message the dispatcher already stamped', function () {
    $existing = EmailMessage::create([
        'to_email' => 'someone@example.com',
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
        'subject' => 'Pre-stamped',
    ]);

    Mail::raw('Test body', function ($message) use ($existing) {
        $message->to('someone@example.com')->subject('Pre-stamped');
        $message->getHeaders()->addTextHeader(config('email.headers.message_id'), $existing->uuid);
    });

    expect(EmailMessage::query()->count())->toBe(1)
        ->and(EmailMessage::query()->first()->category)->toBe(EmailMessage::CATEGORY_LIFECYCLE);
});

it('keeps mail flowing when the ledger cannot be written', function () {
    // Simulating the failure by pointing the listener at a table that is not
    // there. A reporting outage must never become a mail outage.
    Schema::rename('email_messages', 'email_messages_unavailable');

    Mail::raw('Test body', function ($message) {
        $message->to('someone@example.com')->subject('Still sends');
    });
})->throwsNoExceptions();

it('does nothing at all when the ledger is switched off', function () {
    config(['email.ledger.enabled' => false]);

    Mail::raw('Test body', function ($message) {
        $message->to('someone@example.com')->subject('Off');
    });

    expect(EmailMessage::query()->count())->toBe(0);
});

/**
 * Provider events are at-least-once and unordered. These two are the reason the
 * recorder exists at all.
 */
it('ignores a provider event it has already seen', function () {
    $message = EmailMessage::create([
        'to_email' => 'someone@example.com',
        'status' => EmailMessage::STATUS_SENT,
    ]);

    $recorder = app(EmailMessageRecorder::class);

    DB::transaction(function () use ($recorder, $message) {
        $first = $recorder->record($message, EmailMessageEvent::DELIVERED, dedupeKey: 'ses:abc');
        $second = $recorder->record($message->fresh(), EmailMessageEvent::DELIVERED, dedupeKey: 'ses:abc');

        expect($first)->toBeTrue()->and($second)->toBeFalse();
        $message->update(['subject' => 'Saved after duplicate feedback']);
    });

    expect($message->fresh()->events()->count())->toBe(1)
        ->and($message->fresh()->subject)->toBe('Saved after duplicate feedback');
});

it('does not let a stale delivery worker undo a stored complaint', function () {
    $message = EmailMessage::factory()->create(['status' => EmailMessage::STATUS_SENT]);
    $stale = $message->fresh();
    $recorder = app(EmailMessageRecorder::class);

    $recorder->record($message, EmailMessageEvent::COMPLAINED, dedupeKey: 'stale:complaint');
    $recorder->record($stale, EmailMessageEvent::DELIVERED, dedupeKey: 'stale:delivery');

    expect($stale->status)->toBe(EmailMessage::STATUS_COMPLAINED)
        ->and($message->fresh()->status)->toBe(EmailMessage::STATUS_COMPLAINED)
        ->and($message->fresh()->delivered_at)->not->toBeNull();
});

it('does not lose open counts when workers start with stale message snapshots', function () {
    $message = EmailMessage::factory()->delivered()->create();
    $stale = $message->fresh();
    $recorder = app(EmailMessageRecorder::class);

    $recorder->record($message, EmailMessageEvent::OPENED, dedupeKey: 'stale:open-1');
    $recorder->record($stale, EmailMessageEvent::OPENED, dedupeKey: 'stale:open-2');

    expect($stale->open_count)->toBe(2)
        ->and($message->fresh()->open_count)->toBe(2)
        ->and($message->events()->count())->toBe(2);
});

it('does not let a late delivery event undo a complaint', function () {
    $message = EmailMessage::create([
        'to_email' => 'someone@example.com',
        'status' => EmailMessage::STATUS_SENT,
    ]);

    $recorder = app(EmailMessageRecorder::class);

    $recorder->record($message, EmailMessageEvent::COMPLAINED, dedupeKey: 'ses:complaint');
    $recorder->record($message->fresh(), EmailMessageEvent::DELIVERED, dedupeKey: 'ses:delivery');

    $message = $message->fresh();

    // Both facts are kept in the timeline; only the summary is protected.
    expect($message->status)->toBe(EmailMessage::STATUS_COMPLAINED)
        ->and($message->delivered_at)->not->toBeNull()
        ->and($message->events()->count())->toBe(2);
});

it('counts repeat opens without moving the first-open timestamp', function () {
    $message = EmailMessage::create([
        'to_email' => 'someone@example.com',
        'status' => EmailMessage::STATUS_DELIVERED,
    ]);

    $recorder = app(EmailMessageRecorder::class);
    $first = Carbon::parse('2026-09-01 10:00:00');

    $recorder->record($message, EmailMessageEvent::OPENED, dedupeKey: 'open:1', occurredAt: $first);
    $recorder->record($message->fresh(), EmailMessageEvent::OPENED, dedupeKey: 'open:2', occurredAt: $first->copy()->addHour());

    $message = $message->fresh();

    expect($message->open_count)->toBe(2)
        ->and($message->first_opened_at->equalTo($first))->toBeTrue()
        // Engagement is not delivery: an open must not restate the status.
        ->and($message->status)->toBe(EmailMessage::STATUS_DELIVERED);
});

/**
 * Regression: the ledger row is written by mass assignment, so a column missing
 * from the model's fillable list does not raise anything — it silently drops
 * the value. When that happened to `email_automation_run_id`, every automation
 * email was still recorded and still delivered, so nothing looked wrong; but
 * none of them were attached to the run that sent them, and every funnel and
 * conversion figure in the admin panel quietly read zero.
 */
it('attaches an automation email to the run that sent it', function () {
    $template = EmailTemplate::factory()->create([
        'category' => EmailMessage::CATEGORY_LIFECYCLE,
    ]);
    $run = EmailAutomationRun::factory()->create(['email' => 'traveller@example.com']);

    Mail::to('traveller@example.com')->send(new RenderedTemplateMail(
        template: $template,
        renderedSubject: 'On the way',
        bodyHtml: '<p>Body</p>',
        automationRunId: $run->id,
    ));

    $record = EmailMessage::query()->where('to_email', 'traveller@example.com')->first();

    expect($record)->not->toBeNull()
        ->and($record->email_automation_run_id)->toBe($run->id)
        ->and($run->messages()->count())->toBe(1);
});
