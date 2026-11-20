<?php

namespace App\Services\Messaging;

use App\Models\Messaging\MessagingDelivery;
use App\Models\Messaging\MessagingDeliveryEvent;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use InvalidArgumentException;

final class DeliveryLedger
{
    /**
     * Call before HTTP, outside a rollbackable business transaction, so a
     * provider-accepted attempt cannot disappear with unrelated business state.
     *
     * A platform message to an account holder names the user instead of a
     * workspace; the two are never set together.
     */
    public function begin(OutboundMessage $message, string $provider, ?int $workspaceId = null, ?int $userId = null): MessagingDelivery
    {
        $welcome = $message->purpose === OutboundMessage::PURPOSE_ACCOUNT_WELCOME;
        if (! preg_match('/\A[a-z][a-z0-9_]{0,39}\z/', $provider)
            || ! OutboundMessage::isChannel($message->channel)
            || (! in_array($message->purpose, [OutboundMessage::PURPOSE_INVITATION, OutboundMessage::PURPOSE_AUTHENTICATION], true)
                && ! ($message->purpose === OutboundMessage::PURPOSE_FORM_NOTIFICATION
                    && $message->channel === OutboundMessage::CHANNEL_SMS)
                && ! $welcome)
            || ($workspaceId !== null && $workspaceId < 1)
            || ($welcome !== ($userId !== null)) || ($userId !== null && ($userId < 1 || $workspaceId !== null))) {
            throw new InvalidArgumentException('Invalid messaging delivery metadata.');
        }

        $wabaId = $provider === 'meta_cloud' ? self::metaId(config('messaging.meta.waba_id')) : null;
        $senderId = $provider === 'meta_cloud' ? self::metaId(config('messaging.meta.phone_number_id')) : null;
        if ($provider === 'meta_cloud' && ($wabaId === null || $senderId === null)) {
            throw new InvalidArgumentException('Meta sender identifiers are not configured.');
        }

        return MessagingDelivery::create([
            'uuid' => (string) Str::uuid(),
            'workspace_id' => $workspaceId,
            'user_id' => $userId,
            ...$this->contextIds($message->context, $workspaceId),
            'provider' => $provider,
            'channel' => $message->channel,
            'purpose' => $message->purpose,
            'recipient_masked' => $message->to->masked(),
            'recipient_hash' => RecipientConsent::fingerprint($message->to),
            'waba_id' => $wabaId,
            'sender_phone_number_id' => $senderId,
            'status' => 'pending',
        ]);
    }

    public function complete(MessagingDelivery $delivery, MessageResult $result): MessagingDelivery
    {
        $this->locked(function () use ($delivery, $result): void {
            $row = MessagingDelivery::whereKey($delivery->id)->lockForUpdate()->firstOrFail();
            if ($row->provider !== $result->provider) {
                throw new InvalidArgumentException('Messaging result provider does not match the delivery.');
            }

            $messageId = self::messageId($result->providerMessageId, $row->provider === 'meta_cloud');
            if ($messageId !== null) {
                $this->bindMessageId($row, $messageId);
            }

            $now = CarbonImmutable::now();
            $firstResult = $row->result_status === null;
            $acceptedUpgrade = $result->accepted && ! in_array($row->result_status, ['accepted', 'sent'], true);
            if ($firstResult || $acceptedUpgrade) {
                $row->result_status = $result->status;
                // A callback is stronger evidence than the synchronous HTTP outcome.
                if ($row->sent_at === null && $row->delivered_at === null
                    && $row->read_at === null && $row->failed_at === null) {
                    $row->status = $result->status;
                    $row->status_at = $now;
                    $row->error_code = self::resultErrorCode($result->errorCode);
                }
            }
            if ($result->accepted && $row->accepted_at === null) {
                $row->accepted_at = $now;
            }
            $row->completed_at ??= $now;
            $row->save();
        });

        $this->reconcile($delivery);
        $this->reconcileAfterCommit($delivery->id);

        return $delivery->refresh();
    }

    /**
     * Persist only the controller's normalized receipt, never a provider body.
     *
     * @param array<string, mixed> $status
     */
    public function recordMetaStatus(array $status): MessagingDeliveryEvent
    {
        $attributes = $this->statusAttributes($status);
        $key = hash('sha256', json_encode([
            $attributes['provider'], $attributes['waba_id'], $attributes['sender_phone_number_id'],
            $attributes['provider_message_id'], $attributes['recipient_hash'], $attributes['status'],
            $attributes['occurred_at']->getTimestamp(), $attributes['error_code'],
        ], JSON_THROW_ON_ERROR));

        // Commit the unmatched event before looking up the delivery. Otherwise
        // complete() and a no-correlation callback could both miss uncommitted rows.
        $event = MessagingDeliveryEvent::firstOrCreate(['event_key' => $key], $attributes);
        if ($event->correlation_uuid === null && $attributes['correlation_uuid'] !== null) {
            MessagingDeliveryEvent::whereKey($event->id)
                ->whereNull('correlation_uuid')->whereNull('delivery_id')
                ->update(['correlation_uuid' => $attributes['correlation_uuid']]);
            $event->refresh();
        }

        $this->reconcileEvent($event);
        if (DB::transactionLevel() > 0) {
            DB::afterCommit(fn () => $this->reconcileEvent($event->fresh()));
        }

        return $event->refresh();
    }

    public function reconcile(MessagingDelivery $delivery): MessagingDelivery
    {
        $this->locked(function () use ($delivery): void {
            $row = MessagingDelivery::whereKey($delivery->id)->lockForUpdate()->first();
            if ($row !== null) {
                $this->applyPending($row);
            }
        });

        return $delivery->refresh();
    }

    public static function metaId(mixed $value): ?string
    {
        return (is_string($value) || is_int($value))
            && preg_match('/\A[1-9][0-9]{0,63}\z/', (string) $value)
            ? (string) $value : null;
    }

    public static function messageId(mixed $value, bool $meta = true): ?string
    {
        if (! is_string($value) || ! preg_match('/\A[A-Za-z0-9._:=+\/-]{1,512}\z/', $value)) {
            return null;
        }

        return ! $meta || str_starts_with($value, 'wamid.') ? $value : null;
    }

    public static function timestamp(mixed $value): ?int
    {
        if ((! is_string($value) && ! is_int($value)) || ! preg_match('/\A[0-9]{1,12}\z/', (string) $value)) {
            return null;
        }

        $timestamp = (int) $value;

        return $timestamp > 0 && $timestamp <= 253402300799 ? $timestamp : null;
    }

    public static function metaErrorCode(mixed $value): ?string
    {
        return (is_string($value) || is_int($value))
            && preg_match('/\A[0-9]{1,10}\z/', (string) $value)
            ? (string) (int) $value : null;
    }

    private function reconcileEvent(?MessagingDeliveryEvent $event): void
    {
        if ($event === null || $event->processed_at !== null) {
            return;
        }

        $this->locked(function () use ($event): void {
            $query = MessagingDelivery::where('provider', 'meta_cloud')
                ->where('channel', OutboundMessage::CHANNEL_WHATSAPP)
                ->where('waba_id', $event->waba_id)
                ->where('sender_phone_number_id', $event->sender_phone_number_id)
                ->where('recipient_hash', $event->recipient_hash);

            // A supplied UUID is authoritative. Never fall back to another
            // workspace's message-ID match when that correlation is wrong.
            if ($event->correlation_uuid !== null) {
                $query->where('uuid', $event->correlation_uuid);
            } else {
                $query->where('provider_message_key', $this->messageKey(
                    'meta_cloud',
                    $event->waba_id,
                    $event->sender_phone_number_id,
                    $event->provider_message_id
                ));
            }

            $row = $query->lockForUpdate()->first();
            if ($row === null || ! $this->bindMessageId($row, $event->provider_message_id)) {
                return;
            }

            $row->save();
            $this->applyPending($row);
        });
    }

    private function applyPending(MessagingDelivery $row): void
    {
        if ($row->provider !== 'meta_cloud' || $row->channel !== OutboundMessage::CHANNEL_WHATSAPP) {
            return;
        }

        $query = MessagingDeliveryEvent::where('provider', $row->provider)
            ->where('waba_id', $row->waba_id)
            ->where('sender_phone_number_id', $row->sender_phone_number_id)
            ->where('recipient_hash', $row->recipient_hash)
            ->whereNull('delivery_id')->whereNull('processed_at');

        if ($row->provider_message_id === null) {
            $query->where('correlation_uuid', $row->uuid);
        } else {
            $query->where('provider_message_id', $row->provider_message_id)
                ->where(fn (Builder $query) => $query
                    ->whereNull('correlation_uuid')->orWhere('correlation_uuid', $row->uuid));
        }

        // All paths lock the delivery before its events, including complete().
        $events = $query->orderBy('occurred_at')->orderBy('id')->lockForUpdate()->get();
        foreach ($events as $event) {
            if (! $this->bindMessageId($row, $event->provider_message_id)) {
                continue;
            }

            $column = $event->status . '_at';
            $previous = $row->{$column};
            $newTimestamp = $previous === null || ($event->status === 'failed'
                ? $event->occurred_at->greaterThan($previous)
                : $event->occurred_at->lessThan($previous));
            if ($newTimestamp) {
                $row->{$column} = $event->occurred_at;
            }
            if ($event->status === 'failed' && $newTimestamp) {
                $row->error_code = $event->error_code;
            }

            $row->status = match (true) {
                $row->read_at !== null => 'read',
                $row->delivered_at !== null => 'delivered',
                $row->failed_at !== null => 'failed',
                default => 'sent',
            };
            $row->status_at = $row->{$row->status . '_at'};
            if ($row->status !== 'failed') {
                $row->error_code = null;
            }
            $row->save();
            $event->update(['delivery_id' => $row->id, 'processed_at' => CarbonImmutable::now()]);
        }
    }

    private function bindMessageId(MessagingDelivery $row, string $messageId): bool
    {
        if ($row->provider_message_id !== null) {
            if ($row->provider_message_id === $messageId) {
                return true;
            }

            Log::warning('messaging.ledger.mapping_conflict', ['delivery_uuid' => $row->uuid]);

            return false;
        }

        $key = $this->messageKey($row->provider, $row->waba_id, $row->sender_phone_number_id, $messageId);
        if (MessagingDelivery::where('provider_message_key', $key)->whereKeyNot($row->id)->exists()) {
            Log::warning('messaging.ledger.mapping_conflict', ['delivery_uuid' => $row->uuid]);

            return false;
        }

        $row->provider_message_id = $messageId;
        $row->provider_message_key = $key;

        return true;
    }

    private function messageKey(string $provider, ?string $wabaId, ?string $senderId, string $messageId): string
    {
        return hash('sha256', json_encode([$provider, $wabaId, $senderId, $messageId], JSON_THROW_ON_ERROR));
    }

    private function reconcileAfterCommit(int $deliveryId): void
    {
        if (DB::transactionLevel() > 0) {
            DB::afterCommit(function () use ($deliveryId): void {
                $row = MessagingDelivery::find($deliveryId);
                if ($row !== null) {
                    $this->reconcile($row);
                }
            });
        }
    }

    private function locked(callable $callback): mixed
    {
        // Retry local mapping contention only; this service never replays a send.
        return retry(
            3,
            fn () => DB::transaction($callback, 3),
            0,
            fn ($exception) => $exception instanceof UniqueConstraintViolationException
        );
    }

    private static function resultErrorCode(?string $code): ?string
    {
        return $code !== null && preg_match('/\A(?:[a-z][a-z0-9_]{0,63}|[0-9]{1,10})\z/', $code)
            ? $code : null;
    }

    /** @return array<string, mixed> */
    private function statusAttributes(array $status): array
    {
        $wabaId = self::metaId($status['waba_id'] ?? null);
        $senderId = self::metaId($status['sender_phone_number_id'] ?? null);
        $messageId = self::messageId($status['provider_message_id'] ?? null);
        $timestamp = self::timestamp($status['occurred_at'] ?? null);
        $hash = $status['recipient_hash'] ?? null;
        $transition = $status['status'] ?? null;
        $correlation = $status['correlation_uuid'] ?? null;
        if ($wabaId === null || $senderId === null || $messageId === null || $timestamp === null
            || ! is_string($hash) || ! preg_match('/\A[a-f0-9]{64}\z/', $hash)
            || ! in_array($transition, MessagingDeliveryEvent::META_STATUSES, true)
            || ($correlation !== null && (! is_string($correlation) || ! Str::isUuid($correlation)))) {
            throw new InvalidArgumentException('Invalid normalized Meta delivery status.');
        }

        return [
            'provider' => 'meta_cloud',
            'waba_id' => $wabaId,
            'sender_phone_number_id' => $senderId,
            'provider_message_id' => $messageId,
            'recipient_hash' => $hash,
            'correlation_uuid' => $correlation === null ? null : strtolower($correlation),
            'status' => $transition,
            'occurred_at' => CarbonImmutable::createFromTimestampUTC($timestamp),
            'error_code' => self::metaErrorCode($status['error_code'] ?? null),
        ];
    }

    /** @return array{participant_id: ?int, form_id: ?int, submission_id: ?int} */
    private function contextIds(array $context, ?int $workspaceId): array
    {
        $ids = ['participant_id' => null, 'form_id' => null, 'submission_id' => null];
        if ($workspaceId === null) {
            return $ids;
        }

        $positiveInt = static fn ($value) => is_int($value) && $value > 0 ? $value : null;
        $participantId = $positiveInt($context['participant_id'] ?? null);
        $submissionId = $positiveInt($context['submission_id'] ?? null);
        $formId = $positiveInt($context['form_id'] ?? null);

        if ($participantId !== null) {
            $participant = DB::table('form_submission_participants as participants')
                ->join('form_submissions as submissions', 'submissions.id', '=', 'participants.form_submission_id')
                ->join('forms', 'forms.id', '=', 'submissions.form_id')
                ->where('forms.workspace_id', $workspaceId)->where('participants.id', $participantId)
                ->select(['participants.id', 'submissions.id as submission_id', 'forms.id as form_id'])->first();
            if ($participant !== null
                && ($submissionId === null || $submissionId === (int) $participant->submission_id)
                && ($formId === null || $formId === (int) $participant->form_id)) {
                return [
                    'participant_id' => (int) $participant->id,
                    'submission_id' => (int) $participant->submission_id,
                    'form_id' => (int) $participant->form_id,
                ];
            }
        }

        if ($submissionId !== null) {
            $submission = DB::table('form_submissions as submissions')
                ->join('forms', 'forms.id', '=', 'submissions.form_id')
                ->where('forms.workspace_id', $workspaceId)->where('submissions.id', $submissionId)
                ->select(['submissions.id', 'forms.id as form_id'])->first();
            if ($submission !== null && ($formId === null || $formId === (int) $submission->form_id)) {
                $ids['submission_id'] = (int) $submission->id;
                $ids['form_id'] = (int) $submission->form_id;
            }
        }
        if ($ids['form_id'] === null && $formId !== null
            && DB::table('forms')->where('workspace_id', $workspaceId)->where('id', $formId)->exists()) {
            $ids['form_id'] = $formId;
        }

        return $ids;
    }
}
