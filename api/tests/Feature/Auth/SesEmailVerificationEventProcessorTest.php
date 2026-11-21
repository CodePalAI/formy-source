<?php

use App\Models\EmailVerificationEvent;
use App\Models\User;
use App\Service\Auth\EmailVerificationTelemetry;
use App\Service\Auth\SesEmailVerificationEventProcessor;
use Illuminate\Support\Str;

it('records and deduplicates SES verification delivery outcomes', function (string $sesType, string $storedType, string $section) {
    $user = User::factory()->create(['email_verified_at' => null]);
    $attemptId = (string) Str::uuid();
    $messageId = 'ses-message-' . Str::random(12);
    $telemetry = app(EmailVerificationTelemetry::class);
    $telemetry->record($user, $attemptId, EmailVerificationEvent::REQUESTED, 'registration', 1);
    $telemetry->record($user, $attemptId, EmailVerificationEvent::SENT, 'registration', 1, $messageId);

    $payload = [
        'eventType' => $sesType,
        'mail' => [
            'messageId' => $messageId,
            'timestamp' => '2026-07-20T05:00:00Z',
            'destination' => ['private@example.com'],
        ],
        $section => [
            'timestamp' => '2026-07-20T05:01:00Z',
            'bounceType' => 'Permanent',
            'complaintFeedbackType' => 'abuse',
            'delayType' => 'MailboxFull',
        ],
    ];

    $processor = app(SesEmailVerificationEventProcessor::class);
    $processor->process($payload);
    $processor->process($payload);

    $events = EmailVerificationEvent::query()
        ->whereBelongsTo($user)
        ->where('event_type', $storedType)
        ->get();

    expect($events)->toHaveCount(1)
        ->and($events->first()->provider_message_id)->toBe($messageId)
        ->and(json_encode($events->first()->metadata))->not->toContain('private@example.com');
})->with([
    ['Delivery', EmailVerificationEvent::DELIVERED, 'delivery'],
    ['Bounce', EmailVerificationEvent::BOUNCED, 'bounce'],
    ['Complaint', EmailVerificationEvent::COMPLAINED, 'complaint'],
    ['DELIVERY_DELAY', EmailVerificationEvent::DELIVERY_DELAYED, 'deliveryDelay'],
]);
