<?php

namespace App\Models\Studio;

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A new form being drafted from a template in conversation (R2). The first
 * turn writes the spec; each turn after it changes it by ops; the files are
 * the engine's rendering of the latest spec.
 *
 * `revision` counts the turns that completed; a follow-up names the revision
 * it was written against and is refused (409) when the form has moved on.
 * `turns` holds each message's outcome by the client's id (`turn_id`):
 * {status: running|done|conflict, revision, reply_he, error, at}.
 */
class StudioGeneratedForm extends Model
{
    use HasUuids;

    public const STATUS_PENDING = 'pending';
    public const STATUS_GENERATING = 'generating';
    public const STATUS_READY = 'ready';
    public const STATUS_FAILED = 'failed';

    protected $table = 'studio_generated_forms';

    protected $guarded = ['id'];

    protected $casts = [
        'chat' => 'array',
        'spec' => 'array',
        'files' => 'array',
        'llm_trace' => 'array',
        'revision' => 'integer',
        'turns' => 'array',
    ];

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function template(): BelongsTo
    {
        return $this->belongsTo(StudioTemplate::class, 'template_id');
    }

    public function document(): BelongsTo
    {
        return $this->belongsTo(StudioDocument::class, 'document_id');
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function scopeForWorkspace(Builder $query, Workspace|int $workspace): Builder
    {
        return $query->where('workspace_id', $workspace instanceof Workspace ? $workspace->id : $workspace);
    }
}
