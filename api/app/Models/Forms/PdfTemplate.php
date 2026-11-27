<?php

namespace App\Models\Forms;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A "build-from-scratch" PDF layout for a form: each zone maps a form field
 * onto an A4 page at fixed coordinates. Rendered through the existing
 * Browsershot HTML pipeline (no extra PHP PDF dependency). Formy-owned.
 */
class PdfTemplate extends Model
{
    protected $fillable = [
        'form_id',
        'name',
        'page_size',
        'zones',
    ];

    protected function casts(): array
    {
        return [
            'zones' => 'array',
        ];
    }

    public function form(): BelongsTo
    {
        return $this->belongsTo(Form::class);
    }
}
