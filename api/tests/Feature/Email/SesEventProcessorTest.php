<?php

use App\Models\Email\EmailMessage;
use App\Models\Email\EmailMessageEvent;
use App\Service\Email\SesEventProcessor;

function sesPayload(string $type, string $messageId, array $section = []): array
{
    return array_merge([
        'eventType' => $type,
        'mail' => [
            'messageId' => $messageId,
            'timestamp' => '2026-09-04T10:00:00.000Z',
        ],
    ], $section);
}

function ledgerMessage(string $providerMessageId = 'ses-abc-123'): EmailMessage
{
    return EmailMessage::create([
        'to_email' => 'someone@example.com',
        'status' => EmailMessage::STATUS_SENT,
        'provider_message_id' => $providerMessageId,
    ]);
}

it('attaches a delivery notification to the message that caused it', function () {
    $message = ledgerMessage();

    app(SesEventProcessor::class)->process(sesPayload('Delivery', 'ses-abc-123', [
        'delivery' => ['timestamp' => '2026-09-04T10:00:05.000Z', 'processingTimeMillis' => 812],
    ]));

    $message = $message->fresh();

    expect($message->status)->toBe(EmailMessage::STATUS_DELIVERED)
        ->and($message->delivered_at)->not->toBeNull()
        ->and($message->events()->first()->metadata['processing_time_ms'])->toBe(812);
});

it('records a bounce with the type that decides suppression', function () {
    $message = ledgerMessage();

    app(SesEventProcessor::class)->process(sesPayload('Bounce', 'ses-abc-123', [
        'bounce' => [
            'timestamp' => '2026-09-04T10:00:05.000Z',
            'bounceType' => 'Permanent',
            'bounceSubType' => 'General',
            // Present in real payloads; must not be copied into our metadata.
            'bouncedRecipients' => [['emailAddress' => 'someone@example.com', 'diagnosticCode' => 'smtp; 550 unknown']],
        ],
    ]));

    $event = $message->fresh()->events()->first();

    expect($message->fresh()->status)->toBe(EmailMessage::STATUS_BOUNCED)
        ->and($event->metadata)->toBe(['bounce_type' => 'Permanent', 'bounce_subtype' => 'General'])
        ->and($event->metadata)->not->toHaveKey('bouncedRecipients');
});

it('keeps a complaint even when a delivery notification arrives afterwards', function () {
    $message = ledgerMessage();
    $processor = app(SesEventProcessor::class);

    $processor->process(sesPayload('Complaint', 'ses-abc-123', [
        'complaint' => ['timestamp' => '2026-09-04T10:05:00.000Z', 'complaintFeedbackType' => 'abuse'],
    ]));
    $processor->process(sesPayload('Delivery', 'ses-abc-123', [
        'delivery' => ['timestamp' => '2026-09-04T10:00:05.000Z'],
    ]));

    expect($message->fresh()->status)->toBe(EmailMessage::STATUS_COMPLAINED)
        ->and($message->fresh()->events()->count())->toBe(2);
});

it('treats a redelivered notification as the same fact', function () {
    $message = ledgerMessage();
    $processor = app(SesEventProcessor::class);
    $payload = sesPayload('Delivery', 'ses-abc-123', ['delivery' => ['timestamp' => '2026-09-04T10:00:05.000Z']]);

    $processor->process($payload);
    $processor->process($payload);

    expect($message->fresh()->events()->count())->toBe(1);
});

it('counts two separate opens as two events', function () {
    $message = ledgerMessage();
    $processor = app(SesEventProcessor::class);

    $processor->process(sesPayload('Open', 'ses-abc-123', ['open' => ['timestamp' => '2026-09-04T11:00:00.000Z']]));
    $processor->process(sesPayload('Open', 'ses-abc-123', ['open' => ['timestamp' => '2026-09-04T12:00:00.000Z']]));

    expect($message->fresh()->open_count)->toBe(2);
});

it('records which link was clicked', function () {
    $message = ledgerMessage();

    app(SesEventProcessor::class)->process(sesPayload('Click', 'ses-abc-123', [
        'click' => ['timestamp' => '2026-09-04T11:00:00.000Z', 'link' => 'https://formy.co.il/forms/new'],
    ]));

    expect($message->fresh()->click_count)->toBe(1)
        ->and($message->fresh()->events()->first()->metadata['link'])->toBe('https://formy.co.il/forms/new');
});

it('ignores events for mail the ledger never recorded', function () {
    app(SesEventProcessor::class)->process(sesPayload('Delivery', 'sent-before-the-ledger-existed', [
        'delivery' => ['timestamp' => '2026-09-04T10:00:05.000Z'],
    ]));

    expect(EmailMessageEvent::query()->count())->toBe(0);
});

it('rejects a payload with no message id so the queue can retry it', function () {
    app(SesEventProcessor::class)->process(['eventType' => 'Delivery', 'mail' => []]);
})->throws(InvalidArgumentException::class);
