<?php

namespace App\Models\Studio;

use App\Models\User;
use App\Service\Studio\StudioReasonCodes;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use InvalidArgumentException;

/**
 * One document inside a run (or inside its preview).
 *
 * `grade` is what the QA gate said and never changes once set; `status` is
 * where the item is in its life: processed, then approved, rejected or rolled
 * back. Counting by grade therefore stays stable through review.
 */
class StudioRunItem extends Model
{
    use HasUuids;

    public const STATUS_PENDING = 'pending';
    public const STATUS_PROCESSING = 'processing';
    public const STATUS_GREEN = 'green';
    public const STATUS_YELLOW = 'yellow';
    public const STATUS_RED = 'red';
    public const STATUS_UNCHANGED = 'unchanged';
    public const STATUS_APPROVED = 'approved';
    public const STATUS_REJECTED = 'rejected';
    public const STATUS_ROLLED_BACK = 'rolled_back';
    /** Never processed because the run was cancelled first. */
    public const STATUS_SKIPPED = 'skipped';

    public const GRADE_GREEN = 'green';
    public const GRADE_YELLOW = 'yellow';
    public const GRADE_RED = 'red';

    /** Statuses that mean the engine is done with the item. */
    public const DONE_STATUSES = [
        self::STATUS_GREEN,
        self::STATUS_YELLOW,
        self::STATUS_RED,
        self::STATUS_UNCHANGED,
        self::STATUS_APPROVED,
        self::STATUS_REJECTED,
        self::STATUS_ROLLED_BACK,
        self::STATUS_SKIPPED,
    ];

    /** Processed, holds a new version, and waits for a decision. */
    public const REVIEWABLE_STATUSES = [self::STATUS_GREEN, self::STATUS_YELLOW];

    protected $table = 'studio_run_items';

    protected $guarded = ['id'];

    protected $casts = [
        'is_preview' => 'boolean',
        'changes' => 'array',
        'decisions' => 'array',
        'qa' => 'array',
        'preview_paths' => 'array',
        'reviewed_at' => 'datetime',
        'started_at' => 'datetime',
        'finished_at' => 'datetime',
    ];

    public function run(): BelongsTo
    {
        return $this->belongsTo(StudioRun::class, 'run_id');
    }

    public function document(): BelongsTo
    {
        return $this->belongsTo(StudioDocument::class, 'document_id')->withTrashed();
    }

    public function baseVersion(): BelongsTo
    {
        return $this->belongsTo(StudioDocumentVersion::class, 'base_version_id');
    }

    public function resultVersion(): BelongsTo
    {
        return $this->belongsTo(StudioDocumentVersion::class, 'result_version_id');
    }

    public function reviewer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'reviewed_by');
    }

    public function scopeExecution(Builder $query): Builder
    {
        return $query->where('is_preview', false);
    }

    public function scopePreview(Builder $query): Builder
    {
        return $query->where('is_preview', true);
    }

    /** 🟡 items in a results-filter bucket ({@see StudioReasonCodes::bucket()}). */
    public function scopeWithReason(Builder $query, string $bucket): Builder
    {
        return $query->whereRaw(self::reasonCondition($query->getConnection()->getDriverName(), $bucket));
    }

    /**
     * SQL true for a 🟡 item in the bucket: technical when any code is not in
     * NOT_TECHNICAL, else legal when one is `legal_review`, else review. Raw
     * because "holds a code outside a list" has no portable JSON builder.
     */
    public static function reasonCondition(string $driver, string $bucket): string
    {
        if (! in_array($bucket, StudioReasonCodes::BUCKETS, true)) {
            throw new InvalidArgumentException("Unknown reason bucket [{$bucket}].");
        }

        $others = "'" . implode("', '", StudioReasonCodes::NOT_TECHNICAL) . "'";
        [$technical, $legal] = $driver === 'pgsql'
            ? [
                "EXISTS (SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(qa->'reason_codes') = 'array' THEN qa->'reason_codes' ELSE '[]'::jsonb END) AS rc(code) WHERE rc.code NOT IN ({$others}))",
                "EXISTS (SELECT 1 FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(qa->'reason_codes') = 'array' THEN qa->'reason_codes' ELSE '[]'::jsonb END) AS rc(code) WHERE rc.code = 'legal_review')",
            ]
            : [
                "EXISTS (SELECT 1 FROM json_each(qa, '$.reason_codes') AS rc WHERE rc.value NOT IN ({$others}))",
                "EXISTS (SELECT 1 FROM json_each(qa, '$.reason_codes') AS rc WHERE rc.value = 'legal_review')",
            ];
        $yellow = "grade = '" . self::GRADE_YELLOW . "'";

        return match ($bucket) {
            StudioReasonCodes::BUCKET_TECHNICAL => "({$yellow} AND {$technical})",
            StudioReasonCodes::BUCKET_LEGAL => "({$yellow} AND NOT {$technical} AND {$legal})",
            default => "({$yellow} AND NOT {$technical} AND NOT {$legal})",
        };
    }

    public function isDone(): bool
    {
        return in_array($this->status, self::DONE_STATUSES, true);
    }
}
