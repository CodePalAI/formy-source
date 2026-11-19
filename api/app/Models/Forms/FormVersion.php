<?php

namespace App\Models\Forms;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Immutable snapshot of a Form's editable attributes, captured before each
 * update so editors can review and restore previous versions. Formy-owned
 * (not mirrored from upstream's overtrue/versionable approach).
 */
class FormVersion extends Model
{
    protected $fillable = [
        'form_id',
        'creator_id',
        'snapshot',
        'batch_id',
        'definition_revision',
    ];

    protected function casts(): array
    {
        return [
            'snapshot' => 'array',
            'definition_revision' => 'integer',
        ];
    }

    public function form(): BelongsTo
    {
        return $this->belongsTo(Form::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(\App\Models\User::class, 'creator_id');
    }
}
