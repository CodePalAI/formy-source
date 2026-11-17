<?php

namespace App\Models\Email;

use App\Models\User;
use App\Service\Email\Recovery\RecoveryPurpose;
use App\Service\Email\Recovery\RecoveryStage;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * One claim on one person's next recovery email.
 *
 * See the migration for why this exists. In short: an operator and the
 * scheduler can reach for the same message in the same minute, and a unique row
 * is the only thing that reliably stops both of them sending it.
 */
class EmailRecoveryContact extends Model
{
    use HasFactory;

    /** Claimed, not yet resolved. Nobody else may take this slot. */
    public const STATUS_RESERVED = 'reserved';

    /** The transport accepted it. */
    public const STATUS_SENT = 'sent';

    /**
     * We do not know what happened.
     *
     * Kept, and kept occupying the slot, on purpose. Releasing it risks a
     * duplicate; deleting it risks a person who silently never hears from us.
     * Both are worse than a row in a list an operator can look at.
     */
    public const STATUS_UNCERTAIN = 'uncertain';

    public const CHANNEL_AUTOMATIC = 'automatic';
    public const CHANNEL_MANUAL = 'manual';

    protected $fillable = [
        'user_id',
        'purpose',
        'ordinal',
        'status',
        'channel',
        'request_key',
        'automation_run_id',
        'automation_step_id',
        'email_message_id',
        'template_key',
        'stage',
        'actor_id',
        'reserved_at',
        'resolved_at',
        'failure_reason',
        'context',
    ];

    protected $casts = [
        'ordinal' => 'integer',
        'context' => 'array',
        'reserved_at' => 'datetime',
        'resolved_at' => 'datetime',
    ];

    protected static function booted(): void
    {
        static::creating(function (self $contact) {
            $contact->uuid ??= (string) Str::uuid();
            $contact->reserved_at ??= now();
        });
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function actor(): BelongsTo
    {
        return $this->belongsTo(User::class, 'actor_id');
    }

    public function run(): BelongsTo
    {
        return $this->belongsTo(EmailAutomationRun::class, 'automation_run_id');
    }

    public function step(): BelongsTo
    {
        return $this->belongsTo(EmailAutomationStep::class, 'automation_step_id');
    }

    public function message(): BelongsTo
    {
        return $this->belongsTo(EmailMessage::class, 'email_message_id');
    }

    /**
     * Slots that count against an allowance.
     *
     * `uncertain` counts. We may have emailed this person; spending the slot is
     * the conservative reading, and the alternative is a duplicate on a bad day.
     */
    public function scopeConsuming(Builder $query): Builder
    {
        return $query->whereIn('status', [
            self::STATUS_RESERVED,
            self::STATUS_SENT,
            self::STATUS_UNCERTAIN,
        ]);
    }

    public function scopeForUser(Builder $query, int $userId): Builder
    {
        return $query->where('user_id', $userId);
    }

    public function purposeEnum(): ?RecoveryPurpose
    {
        return RecoveryPurpose::tryFromValue($this->purpose);
    }

    public function stageEnum(): ?RecoveryStage
    {
        return RecoveryStage::tryFromValue($this->stage);
    }

    public function isManual(): bool
    {
        return $this->channel === self::CHANNEL_MANUAL;
    }

    public function isResolved(): bool
    {
        return $this->status !== self::STATUS_RESERVED;
    }
}
