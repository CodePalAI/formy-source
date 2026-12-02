<?php

namespace App\Models\Email;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One thing that happened to one message.
 *
 * Append-only. The message row carries the current summary; this carries how it
 * got there, which is the only thing that can answer "it says bounced — when,
 * and what did the provider actually say".
 */
class EmailMessageEvent extends Model
{
    use HasFactory;

    /** Written by us, at the point of handing off to a transport. */
    public const QUEUED = 'queued';
    public const SENT = 'sent';
    public const SEND_FAILED = 'send_failed';
    public const SUPPRESSED = 'suppressed';

    /**
     * We decided not to send this one, now.
     *
     * Deliberately not `suppressed`. Suppression is the recipient's answer and
     * it is permanent; a cancellation is ours and it is about timing — over
     * budget, or the wrong hour. An operator reading an account has to be able
     * to tell "quiet until Thursday" from "unsubscribed in March", and one
     * event type for both would erase the difference.
     */
    public const CANCELLED = 'cancelled';

    /** Reported by the provider. */
    public const DELIVERED = 'delivered';
    public const BOUNCED = 'bounced';
    public const COMPLAINED = 'complained';
    public const DELIVERY_DELAYED = 'delivery_delayed';
    public const REJECTED = 'rejected';

    /** Reported by the recipient's client, via our own tracking endpoints. */
    public const OPENED = 'opened';
    public const CLICKED = 'clicked';
    public const UNSUBSCRIBED = 'unsubscribed';

    /**
     * Provider events that imply a new summary status on the message.
     *
     * Opens and clicks are absent by design: they are engagement, not delivery,
     * and a message that was delivered and then opened is still `delivered`.
     */
    public const STATUS_FOR_EVENT = [
        self::SENT => EmailMessage::STATUS_SENT,
        self::DELIVERED => EmailMessage::STATUS_DELIVERED,
        self::BOUNCED => EmailMessage::STATUS_BOUNCED,
        self::COMPLAINED => EmailMessage::STATUS_COMPLAINED,
        self::REJECTED => EmailMessage::STATUS_FAILED,
        self::SEND_FAILED => EmailMessage::STATUS_FAILED,
        self::SUPPRESSED => EmailMessage::STATUS_SUPPRESSED,
        self::CANCELLED => EmailMessage::STATUS_CANCELLED,
    ];

    public $timestamps = false;

    protected $fillable = [
        'email_message_id',
        'event_type',
        'occurred_at',
        'dedupe_key',
        'provider_message_id',
        'metadata',
    ];

    protected function casts(): array
    {
        return [
            'metadata' => 'array',
            'occurred_at' => 'datetime',
        ];
    }

    public function message(): BelongsTo
    {
        return $this->belongsTo(EmailMessage::class, 'email_message_id');
    }
}
