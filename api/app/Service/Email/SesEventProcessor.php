<?php

namespace App\Service\Email;

use App\Models\Email\EmailMessage;
use App\Models\Email\EmailMessageEvent;
use App\Models\Email\EmailSuppression;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/**
 * Routes SES notifications onto the ledger.
 *
 * The configuration set has always emitted events for *all* application mail —
 * {@see \App\Service\Auth\SesEmailVerificationEventProcessor} says as much
 * before dropping everything it does not recognise. Until now there was
 * nowhere to put them, because only verification sends recorded a provider
 * message id. The ledger records one for every send, so this picks up the mail
 * that was previously discarded.
 *
 * It deliberately does not replace the verification processor. That pipeline
 * has its own table, its own telemetry and its own tests, and the two run side
 * by side against the same payload; both are idempotent, so a redelivered SQS
 * message is harmless.
 */
class SesEventProcessor
{
    public function __construct(
        private readonly EmailMessageRecorder $recorder,
        private readonly EmailConsentService $consent,
    ) {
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

        $message = EmailMessage::query()
            ->where('provider_message_id', $providerMessageId)
            ->first();

        // Mail sent before the ledger existed, or from another app sharing the
        // configuration set. Nothing to attach to; acknowledging is correct.
        if ($message === null) {
            return;
        }

        $section = $payload[$this->sectionName($rawType)] ?? [];
        $section = is_array($section) ? $section : [];

        $metadata = $this->safeMetadata($eventType, $section);

        DB::transaction(function () use ($message, $eventType, $payload, $section, $metadata) {
            $recorded = $this->recorder->record(
                $message,
                $eventType,
                // The whole payload is hashed rather than the message id and type,
                // because SES sends one notification per recipient per event and
                // several opens of the same email are distinct facts that must not
                // collapse into one.
                dedupeKey: 'ses:' . hash('sha256', json_encode($payload, JSON_THROW_ON_ERROR)),
                occurredAt: Carbon::parse(
                    $section['timestamp'] ?? data_get($payload, 'mail.timestamp') ?? now(),
                ),
                metadata: $metadata,
            );

            // Record the event and all affected addresses atomically so a failed
            // suppression remains retryable. Old feedback must not undo an
            // admin's later decision to lift a block.
            if ($recorded) {
                $this->applySuppression($message, $eventType, $section);
            }
        });
    }

    /**
     * Turn a provider verdict into a do-not-send rule.
     *
     * The distinction that matters is *permanent* versus *transient*. A full
     * mailbox or an overloaded server is a reason to try later, not a reason to
     * stop; suppressing on those would delete a real customer's mail over an
     * afternoon of downtime at their host.
     *
     * Scopes differ by event on purpose. A hard bounce means the address does
     * not exist, so nothing should ever go there again — including a password
     * reset, which would only bounce too and cost reputation. A complaint means
     * a person who *does* receive mail does not want ours, so it stops the
     * optional mail and leaves them able to recover their account.
     */
    private function applySuppression(EmailMessage $message, string $eventType, array $section): void
    {
        if ($eventType === EmailMessageEvent::BOUNCED) {
            if (strtolower((string) ($section['bounceType'] ?? '')) !== 'permanent') {
                return;
            }

            $recipients = $section['bouncedRecipients'] ?? [];
            $scope = EmailSuppression::SCOPE_ALL;
            $reason = EmailSuppression::REASON_HARD_BOUNCE;
        } elseif ($eventType === EmailMessageEvent::COMPLAINED) {
            $recipients = $section['complainedRecipients'] ?? [];
            $scope = EmailSuppression::SCOPE_OPTIONAL;
            $reason = EmailSuppression::REASON_COMPLAINT;
        } else {
            return;
        }

        // The first ledger recipient is not necessarily the failing recipient.
        // Missing provider addresses are not evidence against that primary.
        $emails = collect(is_array($recipients) ? $recipients : [])
            ->pluck('emailAddress')
            ->filter(fn ($email) => is_string($email) && trim($email) !== '')
            ->map(fn ($email) => EmailSuppression::normalize($email))
            ->unique();

        foreach ($emails as $email) {
            $this->consent->suppress(
                email: $email,
                scope: $scope,
                reason: $reason,
                source: 'ses',
                emailMessageId: $message->id,
            );
        }
    }

    private function eventType(string $rawType): ?string
    {
        return match ($this->normalizeType($rawType)) {
            'delivery' => EmailMessageEvent::DELIVERED,
            'bounce' => EmailMessageEvent::BOUNCED,
            'complaint' => EmailMessageEvent::COMPLAINED,
            'deliverydelay' => EmailMessageEvent::DELIVERY_DELAYED,
            'reject', 'renderingfailure' => EmailMessageEvent::SEND_FAILED,
            'open' => EmailMessageEvent::OPENED,
            'click' => EmailMessageEvent::CLICKED,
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

    /**
     * Only the fields we can act on are kept.
     *
     * A bounce payload carries the recipient's address and diagnostic text
     * from their mail server; storing that verbatim would duplicate personal
     * data into a second table with a different retention policy for no
     * operational gain. The bounce *type* is what decides suppression.
     *
     * @return array<string, mixed>
     */
    private function safeMetadata(string $eventType, array $section): array
    {
        return array_filter(match ($eventType) {
            EmailMessageEvent::DELIVERED => [
                'processing_time_ms' => $section['processingTimeMillis'] ?? null,
            ],
            EmailMessageEvent::BOUNCED => [
                'bounce_type' => $section['bounceType'] ?? null,
                'bounce_subtype' => $section['bounceSubType'] ?? null,
            ],
            EmailMessageEvent::COMPLAINED => [
                'feedback_type' => $section['complaintFeedbackType'] ?? null,
            ],
            EmailMessageEvent::DELIVERY_DELAYED => [
                'delay_type' => $section['delayType'] ?? null,
            ],
            EmailMessageEvent::CLICKED => [
                'link' => $section['link'] ?? null,
            ],
            EmailMessageEvent::SEND_FAILED => [
                'reason' => 'provider_' . $eventType,
            ],
            default => [],
        }, static fn ($value) => $value !== null && $value !== '');
    }
}
