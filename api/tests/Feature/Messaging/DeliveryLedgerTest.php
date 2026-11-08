<?php

use App\Models\Forms\FormSubmissionParticipant;
use App\Models\Messaging\MessagingDeliveryEvent;
use App\Services\Messaging\DeliveryLedger;
use App\Services\Messaging\MessageResult;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\PhoneNumber;
use App\Services\Messaging\RecipientConsent;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;

beforeEach(function () {
    config([
        'app.key' => 'base64:' . base64_encode(str_repeat('k', 32)),
        'messaging.meta.waba_id' => '123456789012345',
        'messaging.meta.phone_number_id' => '109876543210987',
    ]);
    $this->travelTo(CarbonImmutable::parse('2026-09-09 07:00:00 UTC'));
    Http::preventStrayRequests();
    Queue::fake();
    $this->owner = $this->createUser();
    $this->workspace = $this->createUserWorkspace($this->owner);
    $this->ledger = app(DeliveryLedger::class);
    // Keep fixture listeners inert, then measure only jobs from ledger operations.
    Queue::fake();
});

function ledgerOutbound(array $context = [], string $channel = 'whatsapp'): OutboundMessage
{
    return new OutboundMessage(
        to: PhoneNumber::parse('0522345678', 'IL'),
        channel: $channel,
        body: 'קוד 819204 https://example.test/sign?token=private-signing-link',
        templateVariables: ['1' => '819204', '2' => 'private-template-parameter'],
        context: $context,
    );
}

function ledgerReceipt(array $overrides = []): array
{
    return array_merge([
        'waba_id' => (string) config('messaging.meta.waba_id'),
        'sender_phone_number_id' => (string) config('messaging.meta.phone_number_id'),
        'provider_message_id' => 'wamid.ledger-message-001',
        'recipient_hash' => RecipientConsent::fingerprint(PhoneNumber::parse('0522345678', 'IL')),
        'correlation_uuid' => null,
        'status' => 'delivered',
        'occurred_at' => now()->getTimestamp(),
        'error_code' => null,
    ], $overrides);
}

function ledgerParticipantFixture($owner, $workspace, array $meta = []): FormSubmissionParticipant
{
    $form = test()->createForm($owner, $workspace);
    $submission = $form->submissions()->create(['data' => [], 'status' => 'completed']);

    return FormSubmissionParticipant::create([
        'form_submission_id' => $submission->id,
        'routing_order' => 1,
        'action' => 'sign',
        'email' => 'ledger-signer@example.test',
        'meta' => $meta,
    ]);
}

it('creates a pending correlation ledger before any provider call using only safe metadata', function () {
    $participant = ledgerParticipantFixture($this->owner, $this->workspace);
    $message = ledgerOutbound([
        'participant_id' => $participant->id,
        'submission_id' => $participant->form_submission_id,
        'phone' => '+972522345678',
        'otp' => '819204',
        'access_token' => 'private-access-token',
        'url' => 'https://example.test/sign?token=private-signing-link',
        'arbitrary' => ['body' => 'private-template-parameter'],
        'workspace_id' => 999999,
        'provider' => 'arbitrary-provider',
    ])->withCorrelationId('https://example.test/untrusted-correlation');

    $row = $this->ledger->begin($message, 'meta_cloud', $this->workspace->id);

    expect(Str::isUuid($row->uuid))->toBeTrue()
        ->and($row->status)->toBe('pending')
        ->and($row->workspace_id)->toBe($this->workspace->id)
        ->and($row->participant_id)->toBe($participant->id)
        ->and($row->submission_id)->toBe($participant->form_submission_id)
        ->and($row->form_id)->toBe($participant->submission->form_id)
        ->and($row->recipient_masked)->toBe('•••78')
        ->and($row->recipient_hash)->toBe(RecipientConsent::fingerprint($message->to))
        ->and($row->purpose)->toBe('signing_invitation')
        ->and($row->provider)->toBe('meta_cloud')
        ->and($row->sender_phone_number_id)->toBe(config('messaging.meta.phone_number_id'))
        ->and($row->provider_message_id)->toBeNull()
        ->and($row->accepted_at)->toBeNull()
        ->and($row->completed_at)->toBeNull();

    $serialized = $row->toJson();
    foreach (['0522345678', '972522345678', '819204', 'private-', 'example.test', 'access_token', 'arbitrary'] as $sensitive) {
        expect($serialized)->not->toContain($sensitive);
    }
    expect(MessagingDeliveryEvent::count())->toBe(0);
});

it('does not associate optional context IDs from another workspace', function () {
    $otherWorkspace = $this->createUserWorkspace($this->owner);
    $participant = ledgerParticipantFixture($this->owner, $otherWorkspace);

    $row = $this->ledger->begin(ledgerOutbound([
        'participant_id' => $participant->id,
        'submission_id' => $participant->form_submission_id,
        'form_id' => $participant->submission->form_id,
    ]), 'meta_cloud', $this->workspace->id);

    expect($row->workspace_id)->toBe($this->workspace->id)
        ->and($row->participant_id)->toBeNull()
        ->and($row->submission_id)->toBeNull()
        ->and($row->form_id)->toBeNull();
});

it('ignores noninteger context IDs and takes the purpose only from the message contract', function () {
    $message = new OutboundMessage(
        to: ledgerOutbound()->to,
        channel: 'whatsapp',
        body: 'private OTP 819204',
        purpose: OutboundMessage::PURPOSE_AUTHENTICATION,
        context: ['participant_id' => '819204', 'form_id' => ['private'], 'purpose' => 'arbitrary'],
    );
    $row = $this->ledger->begin($message, 'meta_cloud', $this->workspace->id);

    expect($row->purpose)->toBe('signer_identity')
        ->and($row->participant_id)->toBeNull()
        ->and($row->form_id)->toBeNull();
});

it('keeps acceptance separate from final delivery and never invents a handset receipt', function () {
    $row = $this->ledger->begin(ledgerOutbound(), 'meta_cloud', $this->workspace->id);
    $this->travel(2)->seconds();

    $returned = $this->ledger->complete($row, MessageResult::accepted('meta_cloud', 'wamid.ledger-message-001'));

    expect($returned->id)->toBe($row->id)
        ->and($row->status)->toBe('accepted')
        ->and($row->result_status)->toBe('accepted')
        ->and($row->provider_message_id)->toBe('wamid.ledger-message-001')
        ->and($row->accepted_at->equalTo(now()))->toBeTrue()
        ->and($row->completed_at->equalTo(now()))->toBeTrue()
        ->and($row->sent_at)->toBeNull()
        ->and($row->delivered_at)->toBeNull()
        ->and($row->read_at)->toBeNull()
        ->and($row->failed_at)->toBeNull();
});

it('stores transport results without turning legacy success or an unknown outcome into final delivery', function (string $status) {
    $row = $this->ledger->begin(ledgerOutbound([], 'sms'), 'micropay', $this->workspace->id);
    $result = match ($status) {
        'accepted' => MessageResult::accepted('micropay', 'sms-message-001'),
        'sent' => MessageResult::sent('micropay', 'sms-message-001'),
        'unknown' => MessageResult::unknown('micropay', 'transport_timeout'),
        'unavailable' => MessageResult::unavailable('micropay', 'private-unused-reason'),
        default => MessageResult::failed('micropay', 'provider_rejected', 'private-provider-body'),
    };

    $this->ledger->complete($row, $result);

    expect($row->status)->toBe($status)
        ->and($row->result_status)->toBe($status)
        ->and($row->accepted_at !== null)->toBe($result->accepted)
        ->and($row->delivered_at)->toBeNull()
        ->and($row->read_at)->toBeNull()
        ->and($row->sender_phone_number_id)->toBeNull()
        ->and($row->toJson())->not->toContain('private-');
    Queue::assertNothingPushed();
})->with(['accepted', 'sent', 'unknown', 'unavailable', 'failed']);

it('deduplicates retries per transition rather than by the provider message ID', function () {
    $row = $this->ledger->begin(ledgerOutbound(), 'meta_cloud', $this->workspace->id);
    $this->ledger->complete($row, MessageResult::accepted('meta_cloud', 'wamid.ledger-message-001'));
    $timestamp = now()->getTimestamp();

    foreach (['sent', 'delivered', 'read'] as $index => $status) {
        $receipt = ledgerReceipt(['status' => $status, 'occurred_at' => $timestamp + $index]);
        $first = $this->ledger->recordMetaStatus($receipt);
        $this->travel(1)->seconds();
        $retry = $this->ledger->recordMetaStatus($receipt);

        expect($retry->id)->toBe($first->id)
            ->and($retry->processed_at->equalTo($first->processed_at))->toBeTrue();
    }

    expect($row->refresh()->status)->toBe('read')
        ->and($row->events()->count())->toBe(3)
        ->and(MessagingDeliveryEvent::count())->toBe(3);
});

it('reconciles callbacks deterministically in any arrival order', function (array $order) {
    $row = $this->ledger->begin(ledgerOutbound(), 'meta_cloud', $this->workspace->id);
    $this->ledger->complete($row, MessageResult::accepted('meta_cloud', 'wamid.ledger-message-001'));
    $timestamp = now()->getTimestamp();
    $times = ['sent' => $timestamp + 1, 'failed' => $timestamp + 2, 'delivered' => $timestamp + 3, 'read' => $timestamp + 4];

    foreach ($order as $status) {
        $this->ledger->recordMetaStatus(ledgerReceipt([
            'status' => $status,
            'occurred_at' => $times[$status],
            'error_code' => $status === 'failed' ? '131047' : null,
        ]));
    }

    expect($row->refresh()->status)->toBe('read')
        ->and($row->read_at->getTimestamp())->toBe($times['read'])
        ->and($row->delivered_at->getTimestamp())->toBe($times['delivered'])
        ->and($row->sent_at->getTimestamp())->toBe($times['sent'])
        ->and($row->failed_at->getTimestamp())->toBe($times['failed'])
        ->and($row->error_code)->toBeNull()
        ->and($row->events()->count())->toBe(4);
})->with([
    'normal order' => [['sent', 'failed', 'delivered', 'read']],
    'read first' => [['read', 'failed', 'sent', 'delivered']],
    'failure first' => [['failed', 'sent', 'read', 'delivered']],
    'delivery first' => [['delivered', 'failed', 'sent', 'read']],
]);

it('allows sent to fail but never lets delayed sent or failed regress delivery proof', function () {
    $row = $this->ledger->begin(ledgerOutbound(), 'meta_cloud', $this->workspace->id);
    $receipt = ledgerReceipt(['correlation_uuid' => $row->uuid]);

    $this->ledger->recordMetaStatus(array_merge($receipt, ['status' => 'sent']));
    expect($row->refresh()->status)->toBe('sent');
    $this->ledger->recordMetaStatus(array_merge($receipt, ['status' => 'failed', 'error_code' => '131047']));
    expect($row->refresh()->status)->toBe('failed')->and($row->error_code)->toBe('131047');
    $this->ledger->recordMetaStatus(array_merge($receipt, ['status' => 'sent', 'occurred_at' => now()->getTimestamp() + 5]));
    expect($row->refresh()->status)->toBe('failed');
    $this->ledger->recordMetaStatus(array_merge($receipt, ['status' => 'delivered']));
    expect($row->refresh()->status)->toBe('delivered')->and($row->error_code)->toBeNull();
    $this->ledger->recordMetaStatus(array_merge($receipt, [
        'status' => 'failed', 'error_code' => '131026', 'occurred_at' => now()->getTimestamp() + 10,
    ]));
    expect($row->refresh()->status)->toBe('delivered')->and($row->error_code)->toBeNull();
});

it('includes the error and timestamp in persistent event deduplication', function () {
    $receipt = ledgerReceipt(['status' => 'failed', 'error_code' => '131047']);
    $this->ledger->recordMetaStatus($receipt);
    $this->ledger->recordMetaStatus($receipt);
    $this->ledger->recordMetaStatus(array_merge($receipt, ['error_code' => '131026']));
    $this->ledger->recordMetaStatus(array_merge($receipt, ['occurred_at' => now()->getTimestamp() - 1]));
    $this->ledger->recordMetaStatus(array_merge($receipt, ['sender_phone_number_id' => '209876543210987']));

    expect(MessagingDeliveryEvent::count())->toBe(4);
});

it('links an early correlation callback before HTTP completion and preserves the stronger status', function (string $resultStatus) {
    $row = $this->ledger->begin(ledgerOutbound(), 'meta_cloud', $this->workspace->id);
    $readAt = now()->getTimestamp();
    $event = $this->ledger->recordMetaStatus(ledgerReceipt([
        'status' => 'read', 'correlation_uuid' => $row->uuid,
    ]));

    expect($event->delivery_id)->toBe($row->id)
        ->and($row->refresh()->status)->toBe('read')
        ->and($row->accepted_at)->toBeNull()
        ->and($row->completed_at)->toBeNull();

    $this->travel(5)->seconds();
    $result = match ($resultStatus) {
        'accepted' => MessageResult::accepted('meta_cloud', 'wamid.ledger-message-001'),
        'failed' => MessageResult::failed('meta_cloud', 'provider_rejected', 'private-error-819204'),
        default => MessageResult::unknown('meta_cloud', 'transport_timeout'),
    };
    $this->ledger->complete($row, $result);

    expect($row->status)->toBe('read')
        ->and($row->result_status)->toBe($resultStatus)
        ->and($row->read_at->getTimestamp())->toBe($readAt)
        ->and($row->status_at->getTimestamp())->toBe($readAt)
        ->and($row->provider_message_id)->toBe('wamid.ledger-message-001')
        ->and($row->error_code)->toBeNull()
        ->and($row->accepted_at !== null)->toBe($result->accepted);
})->with(['accepted', 'failed', 'unknown']);

it('persists unmatched callbacks and reconciles them when complete learns the provider ID', function () {
    $row = $this->ledger->begin(ledgerOutbound(), 'meta_cloud', $this->workspace->id);
    foreach (['read', 'failed', 'sent'] as $status) {
        $event = $this->ledger->recordMetaStatus(ledgerReceipt([
            'status' => $status, 'error_code' => $status === 'failed' ? '131047' : null,
        ]));
        expect($event->delivery_id)->toBeNull()->and($event->processed_at)->toBeNull();
    }
    expect($row->refresh()->status)->toBe('pending');

    // A new service instance must recover from the database, not process memory.
    (new DeliveryLedger())->complete($row, MessageResult::accepted('meta_cloud', 'wamid.ledger-message-001'));

    expect($row->status)->toBe('read')
        ->and($row->events()->count())->toBe(3)
        ->and(MessagingDeliveryEvent::whereNull('processed_at')->count())->toBe(0);
});

it('can reconcile an unknown transport outcome from a later UUID callback without resending', function () {
    $row = $this->ledger->begin(ledgerOutbound(), 'meta_cloud', $this->workspace->id);
    $this->ledger->complete($row, MessageResult::unknown('meta_cloud', 'transport_timeout'));
    $this->ledger->recordMetaStatus(ledgerReceipt(['correlation_uuid' => $row->uuid]));

    expect($row->refresh()->status)->toBe('delivered')
        ->and($row->result_status)->toBe('unknown')
        ->and($row->accepted_at)->toBeNull()
        ->and($row->error_code)->toBeNull()
        ->and($row->provider_message_id)->toBe('wamid.ledger-message-001');
    Queue::assertNothingPushed();
});

it('keeps completion idempotent and cannot overwrite an early mapped provider ID', function () {
    $row = $this->ledger->begin(ledgerOutbound(), 'meta_cloud', $this->workspace->id);
    $this->ledger->recordMetaStatus(ledgerReceipt(['status' => 'read', 'correlation_uuid' => $row->uuid]));
    $this->ledger->complete($row, MessageResult::accepted('meta_cloud', 'wamid.ledger-message-001'));
    $completedAt = $row->completed_at;
    $acceptedAt = $row->accepted_at;

    $this->travel(30)->seconds();
    $this->ledger->complete($row, MessageResult::accepted('meta_cloud', 'wamid.other-message'));
    $this->ledger->complete($row, MessageResult::unknown('meta_cloud', 'transport_timeout'));

    expect($row->status)->toBe('read')
        ->and($row->provider_message_id)->toBe('wamid.ledger-message-001')
        ->and($row->result_status)->toBe('accepted')
        ->and($row->completed_at->equalTo($completedAt))->toBeTrue()
        ->and($row->accepted_at->equalTo($acceptedAt))->toBeTrue();
});

it('does not attach a mismatching recipient or sender through either correlation path', function (string $field, string $wrongValue) {
    $row = $this->ledger->begin(ledgerOutbound(), 'meta_cloud', $this->workspace->id);
    $event = $this->ledger->recordMetaStatus(ledgerReceipt([
        'correlation_uuid' => $row->uuid, $field => $wrongValue,
    ]));
    expect($event->delivery_id)->toBeNull();

    $this->ledger->complete($row, MessageResult::accepted('meta_cloud', 'wamid.ledger-message-001'));
    $withoutCorrelation = $this->ledger->recordMetaStatus(ledgerReceipt([
        $field => $wrongValue, 'occurred_at' => now()->getTimestamp() + 1,
    ]));

    expect($row->refresh()->status)->toBe('accepted')
        ->and($event->refresh()->delivery_id)->toBeNull()
        ->and($withoutCorrelation->delivery_id)->toBeNull()
        ->and($row->events()->count())->toBe(0);
})->with([
    'recipient' => ['recipient_hash', str_repeat('a', 64)],
    'number' => ['sender_phone_number_id', '209876543210987'],
    'WABA' => ['waba_id', '223456789012345'],
]);

it('does not attach Meta receipts to another provider or channel', function (string $provider, string $channel) {
    $row = $this->ledger->begin(ledgerOutbound([], $channel), $provider, $this->workspace->id);
    $event = $this->ledger->recordMetaStatus(ledgerReceipt(['correlation_uuid' => $row->uuid]));
    $this->ledger->complete($row, MessageResult::accepted($provider, 'wamid.ledger-message-001'));

    expect($row->status)->toBe('accepted')
        ->and($event->refresh()->delivery_id)->toBeNull();
})->with([
    'another provider' => ['micropay', 'whatsapp'],
    'another channel' => ['meta_cloud', 'sms'],
]);

it('never steals a provider message from another workspace when the supplied UUID conflicts', function () {
    $first = $this->ledger->begin(ledgerOutbound(), 'meta_cloud', $this->workspace->id);
    $otherWorkspace = $this->createUserWorkspace($this->owner);
    $second = $this->ledger->begin(ledgerOutbound(), 'meta_cloud', $otherWorkspace->id);
    $this->ledger->complete($first, MessageResult::accepted('meta_cloud', 'wamid.ledger-message-001'));

    $event = $this->ledger->recordMetaStatus(ledgerReceipt(['correlation_uuid' => $second->uuid]));

    expect($event->delivery_id)->toBeNull()
        ->and($first->refresh()->status)->toBe('accepted')
        ->and($second->refresh()->status)->toBe('pending')
        ->and($second->provider_message_id)->toBeNull();
    $this->ledger->complete($second, MessageResult::accepted('meta_cloud', 'wamid.other-workspace-message'));
    expect($event->refresh()->delivery_id)->toBeNull()
        ->and($first->events()->count())->toBe(0)
        ->and($second->events()->count())->toBe(0);
});

it('does not fall back to message-ID matching for an incorrect correlation UUID', function () {
    $row = $this->ledger->begin(ledgerOutbound(), 'meta_cloud', $this->workspace->id);
    $this->ledger->complete($row, MessageResult::accepted('meta_cloud', 'wamid.ledger-message-001'));
    $event = $this->ledger->recordMetaStatus(ledgerReceipt(['correlation_uuid' => (string) Str::uuid()]));

    expect($event->delivery_id)->toBeNull()
        ->and($row->refresh()->status)->toBe('accepted');
});

it('will not replace a delivery message ID with another callback sharing its UUID', function () {
    $row = $this->ledger->begin(ledgerOutbound(), 'meta_cloud', $this->workspace->id);
    $this->ledger->complete($row, MessageResult::accepted('meta_cloud', 'wamid.ledger-message-001'));
    $event = $this->ledger->recordMetaStatus(ledgerReceipt([
        'correlation_uuid' => $row->uuid, 'provider_message_id' => 'wamid.wrong-message',
    ]));

    expect($event->delivery_id)->toBeNull()
        ->and($row->refresh()->provider_message_id)->toBe('wamid.ledger-message-001')
        ->and($row->status)->toBe('accepted');
});

it('rejects a completion from the wrong provider without changing the delivery', function () {
    $row = $this->ledger->begin(ledgerOutbound(), 'meta_cloud', $this->workspace->id);

    expect(fn () => $this->ledger->complete($row, MessageResult::accepted('micropay', 'wrong-provider-message')))
        ->toThrow(InvalidArgumentException::class, 'Messaging result provider does not match the delivery.');
    expect($row->refresh()->status)->toBe('pending');
});

it('never persists arbitrary event attributes or provider error messages', function () {
    $row = $this->ledger->begin(ledgerOutbound(), 'meta_cloud', $this->workspace->id);
    $this->ledger->complete($row, MessageResult::failed(
        'meta_cloud',
        'private-error-819204',
        'private-access-token +972522345678 private-body'
    ));
    $event = $this->ledger->recordMetaStatus(ledgerReceipt([
        'correlation_uuid' => $row->uuid,
        'status' => 'failed',
        'error_code' => 'private-error-819204',
        'error_message' => 'private-body',
        'raw_payload' => ['token' => 'private-access-token', 'to' => '+972522345678'],
    ]));

    expect($event->error_code)->toBeNull()->and($row->refresh()->error_code)->toBeNull();
    $serialized = $row->toJson() . $event->toJson();
    foreach (['819204', '972522345678', 'private-', 'raw_payload', 'error_message'] as $sensitive) {
        expect($serialized)->not->toContain($sensitive);
    }
});

it('rejects malformed normalized receipts without retaining them', function (string $field, mixed $value) {
    expect(fn () => $this->ledger->recordMetaStatus(ledgerReceipt([$field => $value])))
        ->toThrow(InvalidArgumentException::class, 'Invalid normalized Meta delivery status.');
    expect(MessagingDeliveryEvent::count())->toBe(0);
})->with([
    'unknown status' => ['status', 'pending'],
    'invalid hash' => ['recipient_hash', '+972522345678'],
    'invalid correlation' => ['correlation_uuid', 'https://example.test/sign?token=private'],
    'invalid message ID' => ['provider_message_id', ['private-contents']],
    'oversized message ID' => ['provider_message_id', 'wamid.' . str_repeat('x', 513)],
    'invalid timestamp' => ['occurred_at', 'yesterday'],
    'invalid sender' => ['sender_phone_number_id', []],
]);

it('leaves a participants newer reminder metadata untouched', function () {
    $currentDelivery = ['delivery_id' => (string) Str::uuid(), 'status' => 'accepted'];
    $participant = ledgerParticipantFixture($this->owner, $this->workspace, ['delivery' => $currentDelivery]);
    $row = $this->ledger->begin(ledgerOutbound(['participant_id' => $participant->id]), 'meta_cloud', $this->workspace->id);
    $this->ledger->recordMetaStatus(ledgerReceipt(['correlation_uuid' => $row->uuid]));

    expect($row->refresh()->status)->toBe('delivered')
        ->and($participant->refresh()->meta['delivery'])->toBe($currentDelivery);
});
