<?php

namespace App\Models\Email;

use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\MorphTo;
use Illuminate\Support\Str;

/**
 * One entity's passage through one journey.
 *
 * The row that Make.com never had. It is simultaneously the idempotency key
 * (its `dedupe_key` is unique), the scheduler's work queue (`next_run_at`), the
 * audit trail (`context`, `exit_reason`), and the thing an exit event cancels.
 */
class EmailAutomationRun extends Model
{
    use HasFactory;

    public const STATUS_ACTIVE = 'active';
    public const STATUS_COMPLETED = 'completed';

    /** Ended early — by an exit event, a failed condition, or an admin. */
    public const STATUS_EXITED = 'exited';

    public const STATUS_FAILED = 'failed';

    public const STATUSES = [
        self::STATUS_ACTIVE,
        self::STATUS_COMPLETED,
        self::STATUS_EXITED,
        self::STATUS_FAILED,
    ];

    /**
     * Anything here has stopped sending unless an admin retries a failure,
     * which is what the `after_completion` re-entry policy waits for.
     */
    public const FINISHED_STATUSES = [
        self::STATUS_COMPLETED,
        self::STATUS_EXITED,
        self::STATUS_FAILED,
    ];

    protected $fillable = [
        'email_automation_id',
        'subject_type',
        'subject_id',
        'user_id',
        'email',
        'status',
        'is_shadow',
        'holdout_cohort',
        'current_position',
        'next_run_at',
        'context',
        'exit_reason',
        'completed_at',
        'converted_at',
        'conversion_event',
        'dedupe_key',
    ];

    protected $casts = [
        'context' => 'array',
        'is_shadow' => 'boolean',
        'next_run_at' => 'datetime',
        'completed_at' => 'datetime',
        'converted_at' => 'datetime',
        'current_position' => 'integer',
    ];

    protected static function booted(): void
    {
        static::creating(function (self $run) {
            $run->uuid ??= (string) Str::uuid();
        });
    }

    public function automation(): BelongsTo
    {
        return $this->belongsTo(EmailAutomation::class, 'email_automation_id');
    }

    public function subject(): MorphTo
    {
        return $this->morphTo();
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function messages(): HasMany
    {
        return $this->hasMany(EmailMessage::class, 'email_automation_run_id');
    }

    /**
     * Runs the engine should look at now.
     *
     * A null `next_run_at` means "as soon as possible" rather than "never", so
     * a run created by an enrolment starts without the enroller having to know
     * what time the first step is due.
     */
    public function scopeDue(Builder $query, ?\DateTimeInterface $now = null): Builder
    {
        $now ??= now();

        return $query->where('status', self::STATUS_ACTIVE)
            ->where(fn ($inner) => $inner->whereNull('next_run_at')->orWhere('next_run_at', '<=', $now));
    }

    public function isActive(): bool
    {
        return $this->status === self::STATUS_ACTIVE;
    }

    public function finish(string $status, ?string $reason = null): bool
    {
        $attributes = array_merge($this->getDirty(), [
            'status' => $status,
            'exit_reason' => $reason,
            'completed_at' => now(),
            'next_run_at' => null,
        ]);

        $updated = $this->newModelQuery()
            ->whereKey($this->id)
            ->where('status', self::STATUS_ACTIVE)
            ->where('current_position', $this->getRawOriginal('current_position'))
            ->where('next_run_at', $this->getRawOriginal('next_run_at'))
            ->update($attributes);

        if ($updated) {
            $this->forceFill($attributes)->syncOriginal();
        } else {
            $this->refresh();
        }

        return (bool) $updated;
    }
}
