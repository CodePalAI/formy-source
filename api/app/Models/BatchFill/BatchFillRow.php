<?php

namespace App\Models\BatchFill;

use App\Models\Contact;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One person or unit on a roster. `key` is its identity across saves, so a
 * run, a response's provenance and an undo can all find it again.
 */
class BatchFillRow extends Model
{
    public const SOURCES = ['manual', 'paste', 'csv', 'contacts', 'ai'];

    protected $table = 'batch_fill_rows';

    protected $fillable = [
        'list_id',
        'key',
        'position',
        'values',
        'source',
        'contact_id',
    ];

    protected function casts(): array
    {
        return [
            'values' => 'array',
            'position' => 'integer',
        ];
    }

    public function list(): BelongsTo
    {
        return $this->belongsTo(BatchFillList::class, 'list_id');
    }

    public function contact(): BelongsTo
    {
        return $this->belongsTo(Contact::class);
    }
}
