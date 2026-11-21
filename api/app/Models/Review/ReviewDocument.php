<?php

namespace App\Models\Review;

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * One insurance proposal checked by "עין שנייה".
 *
 * The row is the job and its answer: where the run is (`status`, `stage`,
 * `progress`), what was identified (`form`, `people`, `agent`), the verdict,
 * the checklist and the texts for staff and for the agent. The findings are
 * {@see ReviewFinding} rows. Nothing here outlives `expires_at`.
 */
class ReviewDocument extends Model
{
    use HasUuids;
    use SoftDeletes;

    public const STATUS_QUEUED = 'queued';
    public const STATUS_PROCESSING = 'processing';
    public const STATUS_DONE = 'done';
    public const STATUS_FAILED = 'failed';

    public const STATUSES = [self::STATUS_QUEUED, self::STATUS_PROCESSING, self::STATUS_DONE, self::STATUS_FAILED];

    public const STAGES = ['reading', 'identifying', 'checking', 'reasoning', 'verifying', 'summarizing', 'done'];

    public const VERDICT_BLOCKED = 'blocked';
    public const VERDICT_REVIEW = 'review';
    public const VERDICT_READY = 'ready';

    public const VERDICTS = [self::VERDICT_BLOCKED, self::VERDICT_REVIEW, self::VERDICT_READY];

    protected $fillable = [
        'workspace_id', 'user_id', 'status', 'stage', 'progress', 'filename', 'size', 'sha256', 'storage_path',
        'page_count', 'pages', 'form', 'people', 'agent', 'verdict', 'counts', 'summary_he', 'agent_message_he', 'agent_message_edited_at',
        'checks', 'comparison', 'usage', 'error_code', 'error_message_he', 'version', 'previous_id', 'search_terms',
        'started_at', 'finished_at', 'expires_at',
    ];

    protected $hidden = ['search_terms', 'storage_path'];

    protected function casts(): array
    {
        return [
            'progress' => 'array',
            'pages' => 'array',
            'form' => 'array',
            'people' => 'array',
            'agent' => 'array',
            'counts' => 'array',
            'checks' => 'array',
            'comparison' => 'array',
            'usage' => 'array',
            'size' => 'integer',
            'page_count' => 'integer',
            'version' => 'integer',
            'started_at' => 'datetime',
            'finished_at' => 'datetime',
            'agent_message_edited_at' => 'datetime',
            'expires_at' => 'datetime',
        ];
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function findings(): HasMany
    {
        return $this->hasMany(ReviewFinding::class, 'document_id')->orderBy('number');
    }

    public function previous(): BelongsTo
    {
        return $this->belongsTo(self::class, 'previous_id');
    }

    public function isFinished(): bool
    {
        return in_array($this->status, [self::STATUS_DONE, self::STATUS_FAILED], true);
    }

    /** @param Builder<self> $query */
    public function scopeForWorkspace(Builder $query, Workspace|int $workspace): Builder
    {
        return $query->where('workspace_id', $workspace instanceof Workspace ? $workspace->id : $workspace);
    }

    /** @param Builder<self> $query */
    public function scopeExpired(Builder $query): Builder
    {
        return $query->whereNotNull('expires_at')->where('expires_at', '<=', now());
    }
}
