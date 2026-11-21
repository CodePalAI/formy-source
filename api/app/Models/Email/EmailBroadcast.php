<?php

namespace App\Models\Email;

use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/**
 * A one-off send.
 *
 * The status column is the whole state machine, and the transitions are
 * deliberately one-way past `sending`: a broadcast that has begun can be
 * paused, resumed or stopped, but never edited. Changing the template of a
 * send that is halfway through its recipient list would mean two different
 * emails going out under one name, with no record of who got which.
 */
class EmailBroadcast extends Model
{
    use HasFactory;

    public const STATUS_DRAFT = 'draft';

    public const STATUS_SCHEDULED = 'scheduled';

    public const STATUS_SENDING = 'sending';

    public const STATUS_PAUSED = 'paused';

    public const STATUS_SENT = 'sent';

    public const STATUS_CANCELLED = 'cancelled';

    public const STATUSES = [
        self::STATUS_DRAFT,
        self::STATUS_SCHEDULED,
        self::STATUS_SENDING,
        self::STATUS_PAUSED,
        self::STATUS_SENT,
        self::STATUS_CANCELLED,
    ];

    /**
     * Statuses in which the audience and content are still changeable.
     */
    public const EDITABLE_STATUSES = [
        self::STATUS_DRAFT,
        self::STATUS_SCHEDULED,
    ];

    protected $fillable = [
        'uuid',
        'name',
        'description',
        'template_key',
        'email_segment_id',
        'audience_filter',
        'status',
        'scheduled_at',
        'throttle_per_minute',
        'audience_locked_at',
        'started_at',
        'completed_at',
        'paused_at',
        'total_recipients',
        'sent_count',
        'failed_count',
        'skipped_count',
        'uncertain_count',
        'dispatch_snapshot',
        'context',
        'stopped_reason',
        'created_by',
    ];

    protected $casts = [
        'audience_filter' => 'array',
        'context' => 'array',
        'dispatch_snapshot' => 'array',
        'scheduled_at' => 'datetime',
        'audience_locked_at' => 'datetime',
        'started_at' => 'datetime',
        'completed_at' => 'datetime',
        'paused_at' => 'datetime',
        'throttle_per_minute' => 'integer',
        'total_recipients' => 'integer',
        'sent_count' => 'integer',
        'failed_count' => 'integer',
        'skipped_count' => 'integer',
        'uncertain_count' => 'integer',
    ];

    protected static function booted(): void
    {
        static::creating(function (self $broadcast) {
            $broadcast->uuid ??= (string) Str::uuid();
        });
    }

    public function segment(): BelongsTo
    {
        return $this->belongsTo(EmailSegment::class, 'email_segment_id');
    }

    public function recipients(): HasMany
    {
        return $this->hasMany(EmailBroadcastRecipient::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function template(): ?EmailTemplate
    {
        return EmailTemplate::query()->where('key', $this->template_key)
            ->when($this->dispatch_snapshot['template']['uuid'] ?? null, fn ($query, $uuid) => $query->where('uuid', $uuid))
            ->first();
    }

    public function renderTemplate(?EmailTemplate $live = null): ?EmailTemplate
    {
        $live ??= $this->template();

        if ($live === null) {
            return null;
        }

        $snapshot = $this->dispatch_snapshot['template'] ?? null;

        return is_array($snapshot) ? (clone $live)->forceFill($snapshot) : $live;
    }

    public function membership(): string
    {
        return $this->audience_locked_at !== null
            ? 'locked'
            : ($this->status === self::STATUS_SCHEDULED ? 'at_start' : 'current_snapshot');
    }

    public function getRouteKeyName(): string
    {
        return 'uuid';
    }

    /**
     * The audience this broadcast will send to: its segment's, or its own.
     */
    public function audience(): array
    {
        if (isset($this->dispatch_snapshot['filter'])) {
            return (array) $this->dispatch_snapshot['filter'];
        }

        if ($this->email_segment_id !== null) {
            // Never substitute the inline filter or a cached relation for a
            // selected segment that has since disappeared.
            return (array) ($this->segment()->first()?->filter ?? []);
        }

        return (array) ($this->audience_filter ?? []);
    }

    public function isEditable(): bool
    {
        return $this->audience_locked_at === null
            && in_array($this->status, self::EDITABLE_STATUSES, true);
    }

    /**
     * Scheduled broadcasts whose time has come.
     */
    public function scopeDueForRelease(Builder $query, ?Carbon $now = null): Builder
    {
        return $query->where('status', self::STATUS_SCHEDULED)
            ->whereNotNull('scheduled_at')
            ->where('scheduled_at', '<=', $now ?? now());
    }

    /**
     * Recompute the counters from the recipient rows.
     *
     * Derived rather than incremented, because an incremented counter that
     * drifts is worse than no counter: it makes a stalled send look finished.
     */
    public function refreshCounters(): void
    {
        $counts = $this->recipients()
            ->selectRaw('status, count(*) as aggregate')
            ->groupBy('status')
            ->pluck('aggregate', 'status');

        $this->forceFill([
            'sent_count' => (int) ($counts[EmailBroadcastRecipient::STATUS_SENT] ?? 0),
            'failed_count' => (int) ($counts[EmailBroadcastRecipient::STATUS_FAILED] ?? 0),
            'skipped_count' => (int) ($counts[EmailBroadcastRecipient::STATUS_SKIPPED] ?? 0),
            'uncertain_count' => (int) ($counts[EmailBroadcastRecipient::STATUS_UNCERTAIN] ?? 0),
        ])->save();
    }

    public function pendingCount(): int
    {
        // Claims are outstanding work. Uncertainty is a separate, non-retryable
        // outcome and must not inflate the number of recipients still to send.
        return $this->recipients()
            ->whereIn('status', [
                EmailBroadcastRecipient::STATUS_PENDING,
                EmailBroadcastRecipient::STATUS_CLAIMED,
            ])
            ->count();
    }
}
