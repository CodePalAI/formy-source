<?php

namespace App\Models\Studio;

use App\Models\Workspace;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * A saved question about the library — "contains פקס but not וואטסאפ", "old
 * logo" — counted over the documents' stored text and fields. `query` is what
 * it counts with ({@see \App\Service\Studio\StudioQuery}); `kind` and
 * `params` are what the client shows.
 */
class StudioCheck extends Model
{
    use HasUuids;
    use SoftDeletes;

    public const KINDS = ['phrase_present', 'phrase_absent', 'contains_but_not', 'old_logo', 'untagged_pdf', 'version_before', 'query'];

    protected $table = 'studio_checks';

    protected $guarded = ['id'];

    protected $casts = [
        'params' => 'array',
        'query' => 'array',
        'is_default' => 'boolean',
        'position' => 'integer',
    ];

    public function scopeForWorkspace(Builder $query, Workspace|int $workspace): Builder
    {
        return $query->where('workspace_id', $workspace instanceof Workspace ? $workspace->id : $workspace);
    }

    /** The id the client uses: a default check's slug, else its uuid. */
    /** Checks a person saved: the studio's own (`is_default`) are no longer shown. */
    public function scopeSaved(Builder $query): Builder
    {
        return $query->where('is_default', false);
    }

    public function publicId(): string
    {
        return $this->slug ?? $this->id;
    }
}
