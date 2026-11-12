<?php

namespace App\Jobs\Messaging;

use App\Models\Messaging\WhatsappUserId;
use App\Services\Messaging\DeliveryLedger;
use App\Services\Messaging\OutboundMessage;
use App\Services\Messaging\RecipientConsent;
use Carbon\CarbonImmutable;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Support\Facades\Log;
use InvalidArgumentException;

class ProcessMetaWebhook implements ShouldQueue
{
    use Dispatchable;
    use InteractsWithQueue;
    use Queueable;

    public int $tries = 5;

    public array $backoff = [10, 60, 300, 900];

    /**
     * Only normalized IDs, hashes, timestamps and enums cross the queue boundary.
     *
     * A status or opt-out normally carries the recipient's phone fingerprint.
     * One named only by WhatsApp business-scoped user ID carries a null
     * `recipient_hash` and that ID's keyed hash in `user_hash` instead.
     * `identities` are the (user ID, phone) pairs the webhook gave together.
     *
     * @param list<array<string, mixed>> $statuses
     * @param list<array{waba_id: string, sender_phone_number_id: string, recipient_hash: ?string, user_hash?: string, occurred_at: int, opt_out: bool}> $optOuts
     * @param list<array{user_hash: string, recipient_hash: string}> $identities
     */
    public function __construct(
        public readonly array $statuses,
        public readonly array $optOuts,
        public readonly array $identities = [],
    ) {
    }

    public function handle(DeliveryLedger $ledger, RecipientConsent $consent): void
    {
        // Learned first, so an event named only by user ID resolves through a
        // pair that arrived in the same webhook. A job queued before
        // `identities` existed unserializes without it.
        foreach ($this->identities ?? [] as $identity) {
            $this->remember($identity['user_hash'] ?? null, $identity['recipient_hash'] ?? null);
        }

        // An event named by a user ID never seen beside a phone is lost. It is
        // logged without identifiers: the event is the only record of it.
        foreach ($this->statuses as $status) {
            $status = $this->resolved($status);
            if ($status === null) {
                Log::info('messaging.meta.webhook.status_unresolved', ['channel' => OutboundMessage::CHANNEL_WHATSAPP]);

                continue;
            }
            $ledger->recordMetaStatus($status);
        }

        foreach ($this->optOuts as $optOut) {
            if ($optOut['opt_out'] !== true) {
                continue;
            }
            $optOut = $this->resolved($optOut);
            if ($optOut === null) {
                Log::warning('messaging.meta.webhook.opt_out_unresolved', ['channel' => OutboundMessage::CHANNEL_WHATSAPP]);

                continue;
            }
            $consent->recordOptOutHash(
                $optOut['recipient_hash'],
                OutboundMessage::CHANNEL_WHATSAPP,
                CarbonImmutable::createFromTimestampUTC($optOut['occurred_at'])
            );
        }
    }

    private function remember(mixed $userHash, mixed $recipientHash): void
    {
        if (! self::isHash($userHash) || ! self::isHash($recipientHash)) {
            throw new InvalidArgumentException('Invalid normalized WhatsApp user ID pair.');
        }

        WhatsappUserId::upsert(
            [['user_id_hash' => $userHash, 'recipient_hash' => $recipientHash]],
            ['user_id_hash'],
            ['recipient_hash'],
        );
    }

    /**
     * The event with its recipient's phone fingerprint: its own, or the one
     * its user ID was last seen with. Null when the ID was never seen.
     *
     * @param array<string, mixed> $event
     * @return array<string, mixed>|null
     */
    private function resolved(array $event): ?array
    {
        if (($event['recipient_hash'] ?? null) !== null) {
            return $event;
        }

        $userHash = $event['user_hash'] ?? null;
        $recipientHash = self::isHash($userHash)
            ? WhatsappUserId::where('user_id_hash', $userHash)->value('recipient_hash')
            : null;
        if (! is_string($recipientHash)) {
            return null;
        }

        unset($event['user_hash']);

        return ['recipient_hash' => $recipientHash] + $event;
    }

    private static function isHash(mixed $value): bool
    {
        return is_string($value) && preg_match('/\A[a-f0-9]{64}\z/', $value) === 1;
    }
}
