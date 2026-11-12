<?php

namespace App\Models\Evidence;

use App\Models\Forms\Form;
use App\Models\Forms\FormSubmission;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

class EvidenceRequest extends EvidenceModel
{
    public const STATUS_DRAFT = 'draft';
    public const STATUS_BLOCKED = 'blocked';
    public const STATUS_PREPARED = 'prepared';
    public const STATUS_AWAITING_APPROVAL = 'awaiting_approval';
    public const STATUS_APPROVAL_RECORDED = 'approval_recorded';
    public const STATUS_PROCESSING = 'processing';
    public const STATUS_OUTCOME_UNKNOWN = 'outcome_unknown';
    public const STATUS_VALIDATING = 'validating';
    public const STATUS_PRESERVING = 'preserving';
    public const STATUS_FINALIZING = 'finalizing';
    public const STATUS_COMPLETED = 'completed';
    public const STATUS_ATTENTION_REQUIRED = 'attention_required';
    public const STATUS_DECLINED = 'declined';
    public const STATUS_EXPIRED = 'expired';
    public const STATUS_CANCELLED = 'cancelled';
    public const STATUS_SUPERSEDED = 'superseded';
    public const STATUS_FAILED = 'failed';

    public const ACTIVE_STATUSES = [
        self::STATUS_DRAFT,
        self::STATUS_BLOCKED,
        self::STATUS_PREPARED,
        self::STATUS_AWAITING_APPROVAL,
        self::STATUS_APPROVAL_RECORDED,
        self::STATUS_PROCESSING,
        self::STATUS_OUTCOME_UNKNOWN,
        self::STATUS_VALIDATING,
        self::STATUS_PRESERVING,
        self::STATUS_FINALIZING,
        self::STATUS_COMPLETED,
        self::STATUS_ATTENTION_REQUIRED,
    ];
    public const ENDED_STATUSES = [self::STATUS_DECLINED, self::STATUS_EXPIRED, self::STATUS_CANCELLED, self::STATUS_SUPERSEDED, self::STATUS_FAILED];
    public const PRE_BARRIER_STATUSES = [self::STATUS_APPROVAL_RECORDED, self::STATUS_PROCESSING, self::STATUS_VALIDATING, self::STATUS_PRESERVING, self::STATUS_ATTENTION_REQUIRED];
    public const PROCESSING_STATUSES = [self::STATUS_APPROVAL_RECORDED, self::STATUS_PROCESSING, self::STATUS_OUTCOME_UNKNOWN, self::STATUS_VALIDATING, self::STATUS_PRESERVING, self::STATUS_FINALIZING];

    public const PROFILE_PROTECTED = 'formy.s1.ordinary/v1';
    public const PROFILE_STANDARD = 'formy.s0.legacy';
    public const PROFILE_KEY_PROTECTED = 'protected';
    public const PROFILE_KEY_STANDARD = 'standard';

    protected $guarded = [];

    protected function casts(): array
    {
        return [
            'payer' => 'array',
            'manifest_attestation' => 'array',
            'inventory_proof' => 'array',
            'delivery_attestation' => 'array',
            'attention_detail' => 'array',
            'epoch' => 'integer',
            'decided_epoch' => 'integer',
            'attempts' => 'integer',
            'inventory_date' => 'date',
            'next_attempt_at' => 'immutable_datetime',
            'locked_until' => 'immutable_datetime',
            'completed_at' => 'immutable_datetime',
            'cancelled_at' => 'immutable_datetime',
            'access_revoked_at' => 'immutable_datetime',
            'deletion_requested_at' => 'immutable_datetime',
            'deletion_requested_by' => 'array',
        ];
    }

    public function objects(): HasMany
    {
        return $this->hasMany(EvidenceObject::class);
    }

    public function deliveries(): HasMany
    {
        return $this->hasMany(EvidenceDelivery::class);
    }

    public function outboxMessages(): HasMany
    {
        return $this->hasMany(EvidenceOutboxMessage::class);
    }

    public function form(): BelongsTo
    {
        return $this->belongsTo(Form::class);
    }

    public function submission(): BelongsTo
    {
        return $this->belongsTo(FormSubmission::class, 'form_submission_id');
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function scopeDue(Builder $query): Builder
    {
        return $query->where(fn (Builder $q) => $q->whereNull('next_attempt_at')->orWhere('next_attempt_at', '<=', now()));
    }

    public function scopeClaimable(Builder $query): Builder
    {
        return $query->whereIn('status', self::PROCESSING_STATUSES)
            ->due()
            ->where(fn (Builder $q) => $q->whereNull('locked_until')->orWhere('locked_until', '<=', now()));
    }

    public function transitionTo(string $from, string $to, array $attributes = []): bool
    {
        $query = static::query()->whereKey($this->getKey())->where('status', $from);
        $this->lock_token === null ? $query->whereNull('lock_token') : $query->where('lock_token', $this->lock_token);

        $updated = $query->update(array_merge($attributes, ['status' => $to]));

        if ($updated === 1) {
            $this->refresh();
            return true;
        }

        return false;
    }

    public function claim(): ?string
    {
        $token = (string) Str::uuid();
        $updated = static::query()
            ->whereKey($this->getKey())
            ->whereIn('status', self::PROCESSING_STATUSES)
            ->where(fn (Builder $q) => $q->whereNull('locked_until')->orWhere('locked_until', '<=', now()))
            ->update([
                'locked_until' => now()->addSeconds((int) config('evidence.processing.claim_seconds', 120)),
                'lock_token' => $token,
            ]);

        if ($updated !== 1) {
            return null;
        }

        $this->refresh();

        return $token;
    }
}
