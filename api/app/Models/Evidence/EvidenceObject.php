<?php

namespace App\Models\Evidence;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

class EvidenceObject extends EvidenceModel
{
    protected $table = 'evidence_objects';

    protected $guarded = [];

    protected function casts(): array
    {
        return [
            'receipt' => 'array',
            'bytes' => 'integer',
        ];
    }

    public function evidenceRequest(): BelongsTo
    {
        return $this->belongsTo(EvidenceRequest::class);
    }
}
