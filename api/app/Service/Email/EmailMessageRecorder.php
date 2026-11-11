<?php

namespace App\Service\Email;

use App\Models\Email\EmailMessage;
use App\Models\Email\EmailMessageEvent;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * The single writer for the message ledger.
 *
 * Everything that learns something about an email — the transport hand-off, the
 * SES consumer, the open pixel, the click redirect — comes through here, so the
 * "record the event, then advance the summary" pair happens in one transaction
 * and in one place.
 *
 * Every method is idempotent. Provider events are at-least-once and our own
 * jobs retry, so a caller invoking this twice with the same facts must be
 * indistinguishable from invoking it once.
 */
class EmailMessageRecorder
{
    /**
     * Record an event and move the message's summary status forward.
     *
     * Returns false when the event was a duplicate, so a caller draining a
     * provider queue can tell "already knew this" from "this was new" without
     * a second query.
     */
    public function record(
        EmailMessage $message,
        string $eventType,
        ?string $dedupeKey = null,
        ?Carbon $occurredAt = null,
        array $metadata = [],
    ): bool {
        $occurredAt ??= Carbon::now();

        return DB::transaction(function () use ($message, $eventType, $dedupeKey, $occurredAt, $metadata) {
            // Workers may hold stale snapshots. Serialize updates against the
            // stored state without replacing the caller's model instance.
            $current = $message->newQuery()->lockForUpdate()->findOrFail($message->getKey());
            $message->setRawAttributes($current->getAttributes(), true);

            $stored = $this->storeEvent($message, $eventType, $dedupeKey, $occurredAt, $metadata);

            if (! $stored) {
                return false;
            }

            $this->applyToMessage($message, $eventType, $occurredAt, $metadata);

            return true;
        });
    }

    /**
     * Insert the event unless we have already seen it.
     *
     * The unique index is the arbiter rather than a preceding SELECT: two
     * workers draining the same SQS batch would both pass an existence check
     * and both insert. createOrFirst handles collisions inside a savepoint so
     * PostgreSQL does not leave the surrounding transaction aborted.
     */
    private function storeEvent(
        EmailMessage $message,
        string $eventType,
        ?string $dedupeKey,
        Carbon $occurredAt,
        array $metadata,
    ): bool {
        return EmailMessageEvent::query()->createOrFirst(
            ['dedupe_key' => $dedupeKey],
            [
                'email_message_id' => $message->id,
                'event_type' => $eventType,
                'occurred_at' => $occurredAt,
                'provider_message_id' => $message->provider_message_id,
                'metadata' => $metadata === [] ? null : $metadata,
            ],
        )->wasRecentlyCreated;
    }

    /**
     * Fold the event into the message row.
     *
     * Timestamps are only ever written once — `first_opened_at` is the first
     * open, not the latest — because "when did this land" and "how often has it
     * been touched" are different questions and the counters answer the second.
     */
    private function applyToMessage(
        EmailMessage $message,
        string $eventType,
        Carbon $occurredAt,
        array $metadata,
    ): void {
        $dirty = false;

        if ($status = EmailMessageEvent::STATUS_FOR_EVENT[$eventType] ?? null) {
            $dirty = $message->advanceStatus($status) || $dirty;
        }

        $timestampColumn = match ($eventType) {
            EmailMessageEvent::SENT => 'sent_at',
            EmailMessageEvent::DELIVERED => 'delivered_at',
            EmailMessageEvent::OPENED => 'first_opened_at',
            EmailMessageEvent::CLICKED => 'first_clicked_at',
            EmailMessageEvent::BOUNCED => 'bounced_at',
            EmailMessageEvent::COMPLAINED => 'complained_at',
            EmailMessageEvent::REJECTED,
            EmailMessageEvent::SEND_FAILED => 'failed_at',
            EmailMessageEvent::SUPPRESSED => 'suppressed_at',
            default => null,
        };

        if ($timestampColumn !== null && $message->{$timestampColumn} === null) {
            $message->{$timestampColumn} = $occurredAt;
            $dirty = true;
        }

        if ($eventType === EmailMessageEvent::OPENED) {
            $message->open_count = $message->open_count + 1;
            $dirty = true;
        }

        if ($eventType === EmailMessageEvent::CLICKED) {
            $message->click_count = $message->click_count + 1;
            $dirty = true;
        }

        // A bounce that says *why* is the difference between "retry later" and
        // "never write to this address again", so the reason is promoted out of
        // the event's metadata onto the message the suppression list reads.
        if (in_array($eventType, [EmailMessageEvent::BOUNCED, EmailMessageEvent::REJECTED], true)) {
            $reason = $metadata['bounce_type'] ?? $metadata['reason'] ?? null;

            if ($reason !== null && $message->error === null) {
                $message->error = (string) $reason;
                $dirty = true;
            }
        }

        if ($dirty) {
            $message->save();
        }
    }

}
