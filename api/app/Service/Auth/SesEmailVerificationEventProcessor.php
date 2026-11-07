<?php

namespace App\Service\Auth;

use App\Models\EmailVerificationEvent;
use Illuminate\Support\Carbon;
use InvalidArgumentException;

class SesEmailVerificationEventProcessor
{
    public function __construct(private readonly EmailVerificationTelemetry $telemetry)
    {
    }

    public function process(array $payload): void
    {
        $providerMessageId = data_get($payload, 'mail.messageId');
        $rawType = (string) ($payload['eventType'] ?? $payload['notificationType'] ?? '');

        if (! is_string($providerMessageId) || $providerMessageId === '' || $rawType === '') {
            throw new InvalidArgumentException('Invalid SES event payload.');
        }

        $eventType = $this->eventType($rawType);
        if ($eventType === null) {
            return;
        }

        $sentEvent = EmailVerificationEvent::query()
            ->where('event_type', EmailVerificationEvent::SENT)
            ->where('provider_message_id', $providerMessageId)
            ->first();

        // The configuration set applies to all application mail. Provider
        // events for non-verification messages are expected and can be safely
        // acknowledged without storing recipient data.
        if (! $sentEvent) {
            return;
        }

        $section = $payload[$this->sectionName($rawType)] ?? [];
        $occurredAt = Carbon::parse(
            $section['timestamp'] ?? data_get($payload, 'mail.timestamp') ?? now(),
        );

        $this->telemetry->recordProviderEvent(
            $sentEvent,
            $eventType,
            'ses:' . hash('sha256', json_encode($payload, JSON_THROW_ON_ERROR)),
            $occurredAt,
            $this->safeMetadata($eventType, is_array($section) ? $section : []),
        );
    }

    private function eventType(string $rawType): ?string
    {
        return match ($this->normalizeType($rawType)) {
            'delivery' => EmailVerificationEvent::DELIVERED,
            'bounce' => EmailVerificationEvent::BOUNCED,
            'complaint' => EmailVerificationEvent::COMPLAINED,
            'deliverydelay' => EmailVerificationEvent::DELIVERY_DELAYED,
            'reject', 'renderingfailure' => EmailVerificationEvent::SEND_FAILED,
            default => null,
        };
    }

    private function sectionName(string $rawType): string
    {
        return match ($this->normalizeType($rawType)) {
            'deliverydelay' => 'deliveryDelay',
            'renderingfailure' => 'failure',
            default => strtolower($rawType),
        };
    }

    private function normalizeType(string $rawType): string
    {
        return str_replace(['_', '-'], '', strtolower($rawType));
    }

    private function safeMetadata(string $eventType, array $section): array
    {
        return array_filter(match ($eventType) {
            EmailVerificationEvent::DELIVERED => [
                'processing_time_ms' => $section['processingTimeMillis'] ?? null,
            ],
            EmailVerificationEvent::BOUNCED => [
                'bounce_type' => $section['bounceType'] ?? null,
                'bounce_subtype' => $section['bounceSubType'] ?? null,
            ],
            EmailVerificationEvent::COMPLAINED => [
                'feedback_type' => $section['complaintFeedbackType'] ?? null,
            ],
            EmailVerificationEvent::DELIVERY_DELAYED => [
                'delay_type' => $section['delayType'] ?? null,
            ],
            EmailVerificationEvent::SEND_FAILED => [
                'reason' => 'provider_' . $eventType,
            ],
            default => [],
        }, static fn ($value) => $value !== null && $value !== '');
    }
}
