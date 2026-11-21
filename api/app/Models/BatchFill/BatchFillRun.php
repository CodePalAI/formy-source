<?php

namespace App\Models\BatchFill;

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * One confirmation: the rows the owner ticked, turned into responses in list
 * order by ProcessBatchFillRun.
 */
class BatchFillRun extends Model
{
    public const STATUS_QUEUED = 'queued';
    public const STATUS_RUNNING = 'running';
    /**
     * Stopped for a reason the run cannot fix by itself trying again now: the
     * hour's outbound allowance, a form that changed, a plan or a permission.
     * Rows already created stay created; the rest wait.
     */
    public const STATUS_PAUSED = 'paused';
    public const STATUS_COMPLETED = 'completed';
    public const STATUS_CANCELLED = 'cancelled';

    public const ACTIVE_STATUSES = [self::STATUS_QUEUED, self::STATUS_RUNNING, self::STATUS_PAUSED];

    public const PAUSE_INVITE_CAP = 'invite_cap';
    public const PAUSE_FORM_CHANGED = 'form_changed';
    public const PAUSE_FORM_INELIGIBLE = 'form_ineligible';
    public const PAUSE_PLAN = 'plan';
    public const PAUSE_NOT_ALLOWED = 'not_allowed';

    protected $table = 'batch_fill_runs';

    protected $fillable = [
        'uuid',
        'workspace_id',
        'form_id',
        'list_id',
        'active_form_id',
        'idempotency_key',
        'form_revision',
        'status',
        'pause_reason',
        'resume_at',
        'shared_values',
        'options',
        'total',
        'created_count',
        'failed_count',
        'created_by',
        'acting_user_id',
        'heartbeat_at',
        'started_at',
        'finished_at',
    ];

    protected function casts(): array
    {
        return [
            'shared_values' => 'array',
            'options' => 'array',
            'form_revision' => 'integer',
            'total' => 'integer',
            'created_count' => 'integer',
            'failed_count' => 'integer',
            'resume_at' => 'datetime',
            'heartbeat_at' => 'datetime',
            'started_at' => 'datetime',
            'finished_at' => 'datetime',
        ];
    }

    public function getRouteKeyName(): string
    {
        return 'uuid';
    }

    public function form(): BelongsTo
    {
        return $this->belongsTo(Form::class);
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function list(): BelongsTo
    {
        return $this->belongsTo(BatchFillList::class, 'list_id');
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function actingUser(): BelongsTo
    {
        return $this->belongsTo(User::class, 'acting_user_id');
    }

    /**
     * Who the rows are created as: whoever last continued or retried the run,
     * else whoever started it.
     */
    public function actor(): ?User
    {
        return $this->acting_user_id !== null ? $this->actingUser : $this->creator;
    }

    public function items(): HasMany
    {
        return $this->hasMany(BatchFillRunItem::class, 'run_id')->orderBy('position');
    }

    public function isActive(): bool
    {
        return in_array($this->status, self::ACTIVE_STATUSES, true);
    }

    /** Whether a message kind is switched on for this run. */
    public function sends(string $kind): bool
    {
        return (bool) (($this->options ?? [])['messages'][$kind] ?? false);
    }
}
