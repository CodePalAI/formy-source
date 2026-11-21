<?php

namespace App\Models\Studio;

use App\Models\User;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use LogicException;

/**
 * One stored file of a studio document. Insert-only.
 *
 * The file at `storage_path` is never overwritten and the row that names it is
 * never rewritten: a change is a new version, and a rollback moves
 * `StudioDocument::current_version_id`. The only columns that may be written
 * after insert are the ones inspection derives from the file — and only while
 * they are still empty — because the file is stored before the engine has
 * read it.
 */
class StudioDocumentVersion extends Model
{
    use HasUuids;

    public const UPDATED_AT = null;

    /** Derived from the file by inspection; writable once, while still null. */
    public const FILL_ONCE = ['page_count', 'thumbnail_path', 'text_excerpt', 'meta'];

    protected $table = 'studio_document_versions';

    protected $guarded = ['id'];

    /** The number people see ({@see \App\Service\Studio\StudioVersionNumbers}); null for a proposal, or until worked out. */
    public ?int $displayNumber = null;

    /** Approved, and later undone ({@see \App\Service\Studio\StudioVersionNumbers}). */
    public bool $undone = false;

    protected $casts = [
        'number' => 'integer',
        'size' => 'integer',
        'page_count' => 'integer',
        'meta' => 'array',
    ];

    protected static function booted(): void
    {
        static::updating(function (self $version): void {
            foreach (array_keys($version->getDirty()) as $attribute) {
                if (! in_array($attribute, self::FILL_ONCE, true) || $version->getOriginal($attribute) !== null) {
                    throw new LogicException("A studio document version is immutable; [{$attribute}] cannot change.");
                }
            }
        });

        static::deleting(fn () => throw new LogicException('Studio document versions are never deleted; roll back instead.'));
    }

    /** The number people see: worked out, else the stored one (a document's first file is 1 either way). */
    public function shownNumber(): int
    {
        return $this->displayNumber ?? (int) $this->number;
    }

    public function document(): BelongsTo
    {
        return $this->belongsTo(StudioDocument::class, 'document_id')->withTrashed();
    }

    public function parent(): BelongsTo
    {
        return $this->belongsTo(self::class, 'parent_version_id');
    }

    public function run(): BelongsTo
    {
        return $this->belongsTo(StudioRun::class, 'run_id');
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function isInspected(): bool
    {
        return is_array($this->meta);
    }
}
