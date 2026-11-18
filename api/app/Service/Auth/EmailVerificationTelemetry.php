<?php

namespace App\Service\Auth;

use App\Models\EmailVerificationEvent;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

class EmailVerificationTelemetry
{
    public function nextSendCount(User $user): int
    {
        return (int) EmailVerificationEvent::query()
            ->whereBelongsTo($user)
            ->where('event_type', EmailVerificationEvent::REQUESTED)
            ->max('send_count') + 1;
    }

    public function record(
        User $user,
        string $attemptId,
        string $eventType,
        ?string $source = null,
        ?int $sendCount = null,
        ?string $providerMessageId = null,
        ?string $dedupeKey = null,
        array $metadata = [],
    ): EmailVerificationEvent {
        return EmailVerificationEvent::query()->create([
            'user_id' => $user->getKey(),
            'attempt_id' => $attemptId,
            'event_type' => $eventType,
            'source' => $source,
            'send_count' => $sendCount,
            'provider' => $providerMessageId ? 'ses' : null,
            'provider_message_id' => $providerMessageId,
            'dedupe_key' => $dedupeKey,
            'metadata' => $metadata ?: null,
            'occurred_at' => now(),
        ]);
    }

    public function recordForAttempt(
        User $user,
        ?string $attemptId,
        string $eventType,
        array $metadata = [],
        ?string $dedupeSuffix = null,
    ): ?EmailVerificationEvent {
        if (! is_string($attemptId) || ! Str::isUuid($attemptId)) {
            return null;
        }

        $requested = EmailVerificationEvent::query()
            ->whereBelongsTo($user)
            ->where('attempt_id', $attemptId)
            ->where('event_type', EmailVerificationEvent::REQUESTED)
            ->first();

        if (! $requested) {
            return null;
        }

        $dedupeKey = implode(':', array_filter([
            $eventType,
            $attemptId,
            $dedupeSuffix,
        ]));

        $sent = EmailVerificationEvent::query()
            ->whereBelongsTo($user)
            ->where('attempt_id', $attemptId)
            ->where('event_type', EmailVerificationEvent::SENT)
            ->first();

        return EmailVerificationEvent::query()->firstOrCreate(
            ['dedupe_key' => $dedupeKey],
            [
                'user_id' => $user->getKey(),
                'attempt_id' => $attemptId,
                'event_type' => $eventType,
                'source' => $requested->source,
                'send_count' => $requested->send_count,
                'provider' => $sent?->provider,
                'provider_message_id' => $sent?->provider_message_id,
                'metadata' => $metadata ?: null,
                'occurred_at' => now(),
            ],
        );
    }

    public function recordProviderEvent(
        EmailVerificationEvent $sentEvent,
        string $eventType,
        string $dedupeKey,
        Carbon $occurredAt,
        array $metadata = [],
    ): EmailVerificationEvent {
        return EmailVerificationEvent::query()->firstOrCreate(
            ['dedupe_key' => $dedupeKey],
            [
                'user_id' => $sentEvent->user_id,
                'attempt_id' => $sentEvent->attempt_id,
                'event_type' => $eventType,
                'source' => $sentEvent->source,
                'send_count' => $sentEvent->send_count,
                'provider' => 'ses',
                'provider_message_id' => $sentEvent->provider_message_id,
                'metadata' => $metadata ?: null,
                'occurred_at' => $occurredAt,
            ],
        );
    }
}
