<?php

namespace App\Models\Evidence;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

class EvidenceDelivery extends EvidenceModel
{
    protected $table = 'evidence_deliveries';

    protected $guarded = [];

    protected function casts(): array
    {
        return [
            'access_count' => 'integer',
            'expires_at' => 'immutable_datetime',
            'revoked_at' => 'immutable_datetime',
            'last_accessed_at' => 'immutable_datetime',
        ];
    }

    public function evidenceRequest(): BelongsTo
    {
        return $this->belongsTo(EvidenceRequest::class);
    }
}
