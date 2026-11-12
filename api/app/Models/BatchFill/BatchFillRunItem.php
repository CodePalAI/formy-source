<?php

namespace App\Models\BatchFill;

use App\Models\Forms\FormSubmission;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One row of one run: what it will answer, and what became of it.
 */
class BatchFillRunItem extends Model
{
    public const STATUS_PENDING = 'pending';
    public const STATUS_CREATED = 'created';
    public const STATUS_FAILED = 'failed';
    /** Never attempted: the run was cancelled, or the form reached its cap. */
    public const STATUS_SKIPPED = 'skipped';

    protected $table = 'batch_fill_run_items';

    protected $fillable = [
        'run_id',
        'position',
        'row_key',
        'values',
        'overridden',
        'status',
        'submission_id',
        'submission_number',
        'errors',
        'attempts',
        'processed_at',
    ];

    protected function casts(): array
    {
        return [
            'values' => 'array',
            'overridden' => 'array',
            'errors' => 'array',
            'position' => 'integer',
            'attempts' => 'integer',
            'processed_at' => 'datetime',
        ];
    }

    public function run(): BelongsTo
    {
        return $this->belongsTo(BatchFillRun::class, 'run_id');
    }

    public function submission(): BelongsTo
    {
        return $this->belongsTo(FormSubmission::class, 'submission_id');
    }
}
