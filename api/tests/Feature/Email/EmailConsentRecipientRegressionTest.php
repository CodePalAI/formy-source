<?php

use App\Models\Email\EmailMessage;
use App\Models\Email\EmailMessageEvent;
use App\Models\Email\EmailSuppression;
use App\Models\User;
use App\Service\Email\EmailConsentService;
use App\Service\Email\SesEventProcessor;
use Illuminate\Mail\Events\MessageSent;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

beforeEach(function () {
    config([
        'mail.default' => 'array',
        'mail.mailers.array' => ['transport' => 'array'],
        'email.consent.enabled' => true,
        'email.ledger.enabled' => true,
    ]);
    $this->recipientSends = [];
    Event::listen(MessageSent::class, function (MessageSent $event) {
        $this->recipientSends[] = $event;
    });
});

function sendRecipientConsentRegressionMessage(string $slot, string $category): void
{
    Mail::raw('Recipient consent regression', function ($message) use ($slot, $category) {
        $message->to('healthy@example.test')->subject('Recipient consent');
        $message->{$slot}('BLOCKED@example.test');
        $message->getHeaders()->addTextHeader(config('email.headers.category'), $category);
    });
}

function recipientConsentFeedback(string $type, array $emails): array
{
    $section = strtolower($type);
    $field = $type === 'Bounce' ? 'bouncedRecipients' : 'complainedRecipients';

    return [
        'eventType' => $type,
        'mail' => [
            'messageId' => 'recipient-feedback',
            'destination' => ['healthy@example.test', 'blocked@example.test'],
        ],
        $section => [
            'timestamp' => '2026-09-04T10:00:05.000Z',
            ...($type === 'Bounce' ? ['bounceType' => 'Permanent'] : ['complaintFeedbackType' => 'abuse']),
            $field => array_map(fn ($email) => ['emailAddress' => $email], $emails),
        ],
    ];
}

it('preserves independent blocks through signed unsubscribe and signed resubscribe', function (string $reason, string $scope) {
    $consent = app(EmailConsentService::class);
    $admin = User::factory()->create();
    $suppression = $consent->suppress(
        'BLOCKED@example.test',
        $scope,
        $reason,
        source: 'admin',
        createdBy: $admin->id,
        note: 'Independent block',
    );
    $url = $consent->unsubscribeUrl('blocked@example.test', EmailMessage::CATEGORY_MARKETING);
    $resubscribeUrl = $this->postJson($url)->assertOk()->json('resubscribe_url');
    $this->post($url, ['List-Unsubscribe' => 'One-Click'])->assertNoContent();
    $this->getJson($resubscribeUrl)->assertOk()->assertJsonPath('unsubscribed', false);

    expect($suppression->fresh())->not->toBeNull()
        ->and($suppression->fresh()->reason)->toBe($reason)
        ->and($suppression->fresh()->source)->toBe('admin')
        ->and($suppression->fresh()->created_by)->toBe($admin->id)
        ->and($suppression->fresh()->note)->toBe('Independent block')
        ->and($consent->blockReason('blocked@example.test', EmailMessage::CATEGORY_MARKETING))->toBe($reason)
        ->and(EmailSuppression::where('email', 'blocked@example.test')->count())->toBe(1);
})->with([
    'manual optional' => [EmailSuppression::REASON_MANUAL, EmailSuppression::SCOPE_OPTIONAL],
    'complaint optional' => [EmailSuppression::REASON_COMPLAINT, EmailSuppression::SCOPE_OPTIONAL],
    'hard bounce all' => [EmailSuppression::REASON_HARD_BOUNCE, EmailSuppression::SCOPE_ALL],
    'invalid all' => [EmailSuppression::REASON_INVALID, EmailSuppression::SCOPE_ALL],
]);

it('still reverses a voluntary unsubscribe without changing protected mail or topic preferences', function () {
    $consent = app(EmailConsentService::class);
    $user = User::factory()->create(['email' => 'blocked@example.test']);
    $consent->setPreference($user, EmailMessage::CATEGORY_MARKETING, false);
    $url = $consent->unsubscribeUrl($user->email);

    $resubscribeUrl = $this->postJson($url)->assertOk()->json('resubscribe_url');
    expect($consent->allows($user->email, EmailMessage::CATEGORY_TRANSACTIONAL, $user))->toBeTrue()
        ->and($consent->allows($user->email, EmailMessage::CATEGORY_OPERATIONAL, $user))->toBeTrue()
        ->and($consent->allows($user->email, EmailMessage::CATEGORY_LIFECYCLE, $user))->toBeFalse();

    $this->getJson($resubscribeUrl)->assertOk();
    expect(EmailSuppression::where('email', $user->email)->count())->toBe(0)
        ->and($consent->allows($user->email, EmailMessage::CATEGORY_LIFECYCLE, $user))->toBeTrue()
        ->and($consent->blockReason($user->email, EmailMessage::CATEGORY_MARKETING, $user))->toBe('preference');
});

it('does not revive an expired independent block when a person voluntarily unsubscribes', function () {
    EmailSuppression::factory()->create([
        'email' => 'blocked@example.test',
        'reason' => EmailSuppression::REASON_MANUAL,
        'expires_at' => now()->subMinute(),
    ]);
    $consent = app(EmailConsentService::class);
    $resubscribeUrl = $this->postJson($consent->unsubscribeUrl('blocked@example.test'))
        ->assertOk()->json('resubscribe_url');

    expect(EmailSuppression::where('email', 'blocked@example.test')->first()->reason)
        ->toBe(EmailSuppression::REASON_UNSUBSCRIBE);
    $this->getJson($resubscribeUrl)->assertOk();
    expect($consent->allows('blocked@example.test', EmailMessage::CATEGORY_MARKETING))->toBeTrue();
});

it('suppresses only the SES feedback recipient and keeps provider metadata free of addresses', function (string $type, string $scope, string $reason) {
    sendRecipientConsentRegressionMessage('to', EmailMessage::CATEGORY_OPERATIONAL);
    $message = EmailMessage::firstOrFail();
    $message->update(['provider_message_id' => 'recipient-feedback']);
    $payload = recipientConsentFeedback($type, [' BLOCKED@example.test ']);
    $processor = app(SesEventProcessor::class);

    $processor->process($payload);
    $processor->process($payload);
    $suppression = EmailSuppression::sole();
    $eventType = $type === 'Bounce' ? EmailMessageEvent::BOUNCED : EmailMessageEvent::COMPLAINED;
    $event = $message->events()->where('event_type', $eventType)->sole();

    expect($suppression->email)->toBe('blocked@example.test')
        ->and($suppression->scope)->toBe($scope)
        ->and($suppression->reason)->toBe($reason)
        ->and($suppression->email_message_id)->toBe($message->id)
        ->and($event->provider_message_id)->toBe('recipient-feedback')
        ->and(json_encode($event->metadata))->not->toContain('@')
        ->and(app(EmailConsentService::class)->allows('healthy@example.test', EmailMessage::CATEGORY_MARKETING))->toBeTrue();

    $suppression->delete();
    $processor->process($payload);
    expect(EmailSuppression::count())->toBe(0)
        ->and($message->events()->where('event_type', $eventType)->count())->toBe(1);
})->with([
    'secondary hard bounce' => ['Bounce', EmailSuppression::SCOPE_ALL, EmailSuppression::REASON_HARD_BOUNCE],
    'secondary complaint' => ['Complaint', EmailSuppression::SCOPE_OPTIONAL, EmailSuppression::REASON_COMPLAINT],
]);

it('records feedback without guessing a primary recipient when affected addresses are missing', function (string $type) {
    $message = EmailMessage::factory()->create([
        'to_email' => 'healthy@example.test',
        'provider_message_id' => 'recipient-feedback',
    ]);
    $payload = recipientConsentFeedback($type, []);
    unset($payload[strtolower($type)][$type === 'Bounce' ? 'bouncedRecipients' : 'complainedRecipients']);

    app(SesEventProcessor::class)->process($payload);
    expect(EmailSuppression::count())->toBe(0)->and($message->events()->count())->toBe(1);
})->with(['Bounce', 'Complaint']);

it('rolls back provider feedback and all suppressions if one recipient cannot be saved', function () {
    $message = EmailMessage::factory()->create([
        'status' => EmailMessage::STATUS_SENT,
        'provider_message_id' => 'recipient-feedback',
    ]);
    $payload = recipientConsentFeedback('Bounce', ['first@example.test', 'second@example.test', 'FIRST@example.test']);
    $fail = true;
    Event::listen('eloquent.creating: '.EmailSuppression::class, function (EmailSuppression $suppression) use (&$fail) {
        if ($fail && $suppression->email === 'second@example.test') {
            throw new RuntimeException('Suppression storage unavailable');
        }
    });
    $processor = app(SesEventProcessor::class);

    expect(fn () => $processor->process($payload))->toThrow(RuntimeException::class, 'Suppression storage unavailable');
    expect(EmailSuppression::count())->toBe(0)
        ->and($message->events()->count())->toBe(0)
        ->and($message->fresh()->status)->toBe(EmailMessage::STATUS_SENT);

    $fail = false;
    $processor->process($payload);
    $processor->process($payload);
    expect(EmailSuppression::orderBy('email')->pluck('email')->all())->toBe(['first@example.test', 'second@example.test'])
        ->and($message->events()->count())->toBe(1)
        ->and($message->fresh()->status)->toBe(EmailMessage::STATUS_BOUNCED);
});

it('gates every MIME recipient without exposing the blocked address in its suppression event', function (string $slot, string $category) {
    EmailSuppression::factory()->create(['email' => 'blocked@example.test']);
    sendRecipientConsentRegressionMessage($slot, $category);

    $message = EmailMessage::sole();
    expect($this->recipientSends)->toBe([])
        ->and($message->status)->toBe(EmailMessage::STATUS_SUPPRESSED)
        ->and($message->to_email)->toBe('healthy@example.test')
        ->and($message->events()->sole()->metadata)->toBe(['reason' => EmailSuppression::REASON_UNSUBSCRIBE]);
})->with(['to', 'cc', 'bcc'])->with([EmailMessage::CATEGORY_LIFECYCLE, EmailMessage::CATEGORY_MARKETING]);

it('checks each secondary recipients own topic preference', function (string $slot) {
    $user = User::factory()->create(['email' => 'blocked@example.test']);
    app(EmailConsentService::class)->setPreference($user, EmailMessage::CATEGORY_MARKETING, false);
    sendRecipientConsentRegressionMessage($slot, EmailMessage::CATEGORY_MARKETING);

    expect($this->recipientSends)->toBe([])
        ->and(EmailMessage::sole()->suppression_reason)->toBe('preference');
})->with(['to', 'cc', 'bcc']);

it('does not let optional suppression block protected mail to any MIME recipient', function (string $slot, string $category) {
    EmailSuppression::factory()->create(['email' => 'blocked@example.test']);
    sendRecipientConsentRegressionMessage($slot, $category);

    expect($this->recipientSends)->toHaveCount(1)
        ->and(EmailMessage::sole()->status)->toBe(EmailMessage::STATUS_SENT);
})->with(['to', 'cc', 'bcc'])->with([EmailMessage::CATEGORY_TRANSACTIONAL, EmailMessage::CATEGORY_OPERATIONAL]);

it('blocks hard-bounced secondary recipients even on protected mail', function (string $slot, string $category) {
    EmailSuppression::factory()->hardBounce()->create(['email' => 'blocked@example.test']);
    sendRecipientConsentRegressionMessage($slot, $category);

    expect($this->recipientSends)->toBe([])
        ->and(EmailMessage::sole()->suppression_reason)->toBe(EmailSuppression::REASON_HARD_BOUNCE);
})->with(['to', 'cc', 'bcc'])->with([EmailMessage::CATEGORY_TRANSACTIONAL, EmailMessage::CATEGORY_OPERATIONAL]);

it('still applies declared optional consent when the ledger is disabled', function () {
    config(['email.ledger.enabled' => false]);
    EmailSuppression::factory()->create(['email' => 'blocked@example.test']);
    sendRecipientConsentRegressionMessage('bcc', EmailMessage::CATEGORY_MARKETING);

    expect($this->recipientSends)->toBe([])->and(EmailMessage::count())->toBe(0);
});

it('keeps protected mail fail-open on a consent outage without logging recipient details', function () {
    Log::spy();
    $this->mock(EmailConsentService::class, function ($mock) {
        $mock->shouldReceive('isOptional')->andReturn(false);
        $mock->shouldReceive('blockReason')->andThrow(new RuntimeException('Query failed for hidden@example.test'));
    });
    sendRecipientConsentRegressionMessage('bcc', EmailMessage::CATEGORY_TRANSACTIONAL);

    expect($this->recipientSends)->toHaveCount(1);
    Log::shouldHaveReceived('error')
        ->with('Email consent check failed; allowing the send', ['exception' => RuntimeException::class])
        ->once();
});
