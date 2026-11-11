<?php

namespace App\Models\Messaging;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One WhatsApp welcome, from queued to sent, skipped or failed.
 *
 * Delivered and read live on the delivery ledger row, not here. A welcome
 * whose number turned out not to be on WhatsApp may carry its one SMS
 * fallback in the `sms_*` columns; they stay null for every other welcome.
 */
class WhatsappWelcomeSend extends Model
{
    public const KIND_WELCOME = 'welcome';

    public const KIND_TEST = 'test';

    public const STATUS_PENDING = 'pending';

    public const STATUS_SENDING = 'sending';

    public const STATUS_SENT = 'sent';

    public const STATUS_FAILED = 'failed';

    public const STATUS_SKIPPED = 'skipped';

    public const STATUSES = [
        self::STATUS_PENDING,
        self::STATUS_SENDING,
        self::STATUS_SENT,
        self::STATUS_FAILED,
        self::STATUS_SKIPPED,
    ];

    /** Why a welcome was not sent. The `pending` row of a deferral carries one too. */
    public const REASONS = [
        'mode_off', 'consent_missing', 'user_deleted', 'user_blocked', 'phone_changed',
        'country_not_allowed', 'opted_out', 'duplicate_phone', 'capped', 'quiet_hours',
        'not_on_whatsapp', 'template_error', 'channel_unavailable', 'video_unavailable',
        'rejected', 'retries_exhausted', 'already_welcomed',
    ];

    /** Why the SMS fallback was not sent, or why it waits. */
    public const SMS_REASONS = [
        'mode_off', 'sms_off', 'not_needed', 'consent_missing', 'user_deleted', 'user_blocked', 'phone_changed',
        'country_not_allowed', 'opted_out', 'duplicate_phone', 'sms_unsupported', 'channel_unavailable',
        'no_rule', 'capped', 'quiet_hours', 'retrying', 'rejected', 'insufficient_credit', 'unknown', 'interrupted',
    ];

    protected $fillable = [
        'uuid', 'kind', 'user_id', 'requested_by', 'recipient_hash', 'recipient_masked', 'source',
        'rule_id', 'intent', 'template_slug', 'status', 'skip_reason', 'messaging_delivery_id',
        'error_code', 'attempts', 'frequency_retried_at', 'due_at', 'sent_at',
        'sms_status', 'sms_reason', 'sms_attempts', 'sms_due_at', 'sms_sent_at', 'sms_delivery_id',
    ];

    protected $attributes = [
        'kind' => self::KIND_WELCOME,
        'status' => self::STATUS_PENDING,
        'attempts' => 0,
        'sms_attempts' => 0,
    ];

    protected function casts(): array
    {
        return [
            'attempts' => 'integer',
            'sms_attempts' => 'integer',
            'sms_due_at' => 'immutable_datetime',
            'sms_sent_at' => 'immutable_datetime',
            'frequency_retried_at' => 'immutable_datetime',
            'due_at' => 'immutable_datetime',
            'sent_at' => 'immutable_datetime',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function requester(): BelongsTo
    {
        return $this->belongsTo(User::class, 'requested_by');
    }

    public function rule(): BelongsTo
    {
        return $this->belongsTo(WhatsappWelcomeRule::class, 'rule_id');
    }

    public function delivery(): BelongsTo
    {
        return $this->belongsTo(MessagingDelivery::class, 'messaging_delivery_id');
    }

    public function smsDelivery(): BelongsTo
    {
        return $this->belongsTo(MessagingDelivery::class, 'sms_delivery_id');
    }

    /**
     * Failed rows and rows held back by a cap can be sent again from the
     * admin screen, unless the SMS fallback reached the person, is on its
     * way, or may have arrived: trying WhatsApp again then could welcome
     * them twice.
     */
    public function retryable(): bool
    {
        if (in_array($this->sms_status, [self::STATUS_PENDING, self::STATUS_SENDING, self::STATUS_SENT], true)
            || ($this->sms_status === self::STATUS_FAILED && in_array($this->sms_reason, ['unknown', 'interrupted'], true))) {
            return false;
        }

        return $this->status === self::STATUS_FAILED
            || ($this->status === self::STATUS_PENDING && $this->skip_reason === 'capped');
    }
}
