<?php

namespace App\Models\Email;

use App\Models\User;
use App\Service\Email\Recovery\RecoveryDecision;
use App\Service\Email\Recovery\RecoveryPurpose;
use App\Service\Email\Recovery\RecoveryStage;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Str;

/**
 * One recorded decision about one person's recovery mail.
 *
 * Where {@see EmailMessage} answers "what did we send", this answers "what did
 * we decide, and why" — including every decision that produced no message at
 * all. That is the half an operator actually needs when a customer is stuck and
 * the sent-mail log is empty.
 */
class EmailJourneyEvent extends Model
{
    use HasFactory;

    public const CHANNEL_AUTOMATIC = 'automatic';
    public const CHANNEL_MANUAL = 'manual';

    protected $fillable = [
        'user_id',
        'automation_id',
        'automation_run_id',
        'email_message_id',
        'purpose',
        'stage',
        'ordinal',
        'decision',
        'reason',
        'channel',
        'actor_id',
        'next_eligible_at',
        'context',
        'policy_version',
        'occurred_at',
        'last_occurred_at',
        'repeat_count',
    ];

    protected $casts = [
        'context' => 'array',
        'ordinal' => 'integer',
        'policy_version' => 'integer',
        'repeat_count' => 'integer',
        'next_eligible_at' => 'datetime',
        'occurred_at' => 'datetime',
        'last_occurred_at' => 'datetime',
    ];

    protected static function booted(): void
    {
        static::creating(function (self $event) {
            $event->uuid ??= (string) Str::uuid();
            $event->occurred_at ??= now();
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

    public function automation(): BelongsTo
    {
        return $this->belongsTo(EmailAutomation::class, 'automation_id');
    }

    public function run(): BelongsTo
    {
        return $this->belongsTo(EmailAutomationRun::class, 'automation_run_id');
    }

    public function message(): BelongsTo
    {
        return $this->belongsTo(EmailMessage::class, 'email_message_id');
    }

    public function scopeForUser(Builder $query, int $userId): Builder
    {
        return $query->where('user_id', $userId);
    }

    /**
     * The decisions that put mail in somebody's inbox, for counting against the
     * contact ceilings.
     */
    public function scopeDelivered(Builder $query): Builder
    {
        return $query->where('decision', RecoveryDecision::SEND);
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

    /**
     * The last time this verdict was reached — which for a repeated defer is
     * long after it was first recorded.
     */
    public function latestAt()
    {
        return $this->last_occurred_at ?? $this->occurred_at;
    }
}
