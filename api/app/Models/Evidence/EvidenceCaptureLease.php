<?php

namespace App\Models\Evidence;

class EvidenceCaptureLease extends EvidenceModel
{
    protected $table = 'evidence_capture_leases';

    protected $guarded = [];

    protected function casts(): array
    {
        return [
            'epoch' => 'integer',
            'issued_at' => 'immutable_datetime',
            'expires_at' => 'immutable_datetime',
        ];
    }
}
