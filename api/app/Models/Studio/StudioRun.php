<?php

namespace App\Models\Studio;

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * A change set: one free-text request, the plan it compiled into, and the
 * per-document results of applying that plan.
 */
class StudioRun extends Model
{
    use HasUuids;

    public const STATUS_DRAFT = 'draft';
    public const STATUS_PLANNING = 'planning';
    public const STATUS_PLANNED = 'planned';
    public const STATUS_PREVIEWING = 'previewing';
    public const STATUS_READY = 'ready';
    public const STATUS_RUNNING = 'running';
    public const STATUS_COMPLETED = 'completed';
    public const STATUS_COMPLETED_WITH_ISSUES = 'completed_with_issues';
    public const STATUS_FAILED = 'failed';
    public const STATUS_CANCELLED = 'cancelled';
    public const STATUS_ROLLED_BACK = 'rolled_back';

    public const PLAN_DRAFT = 'draft';
    public const PLAN_COMPILING = 'compiling';
    public const PLAN_READY = 'ready';
    public const PLAN_FAILED = 'failed';

    /** The plan may be edited, previewed and started only before the run starts. */
    public const EDITABLE_STATUSES = [self::STATUS_PLANNED, self::STATUS_READY];

    public const FINISHED_STATUSES = [
        self::STATUS_COMPLETED,
        self::STATUS_COMPLETED_WITH_ISSUES,
        self::STATUS_FAILED,
        self::STATUS_CANCELLED,
        self::STATUS_ROLLED_BACK,
    ];

    protected $table = 'studio_runs';

    protected $guarded = ['id'];

    protected $casts = [
        'plan' => 'array',
        'scope' => 'array',
        'options' => 'array',
        'counts' => 'array',
        'llm_trace' => 'array',
        'forecast' => 'array',
        'approved_at' => 'datetime',
        'started_at' => 'datetime',
        'finished_at' => 'datetime',
        'rolled_back_at' => 'datetime',
        'hidden_at' => 'datetime',
        'notified_at' => 'datetime',
    ];

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function items(): HasMany
    {
        return $this->hasMany(StudioRunItem::class, 'run_id');
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }

    public function rolledBackBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'rolled_back_by');
    }

    public function scopeForWorkspace(Builder $query, Workspace|int $workspace): Builder
    {
        return $query->where('workspace_id', $workspace instanceof Workspace ? $workspace->id : $workspace);
    }

    public function isEditable(): bool
    {
        return in_array($this->status, self::EDITABLE_STATUSES, true)
            && $this->plan_status === self::PLAN_READY;
    }

    public function isFinished(): bool
    {
        return in_array($this->status, self::FINISHED_STATUSES, true);
    }

    public function option(string $key, mixed $default = null): mixed
    {
        return ($this->options ?? [])[$key] ?? $default;
    }

    /** @return list<string> */
    public function scopedDocumentIds(): array
    {
        return array_values(array_map('strval', (array) (($this->scope ?? [])['document_ids'] ?? [])));
    }
}
