<?php

namespace App\Models\Evidence;

class EvidenceIncidentNotice extends EvidenceModel
{
    protected $guarded = [];

    protected function casts(): array
    {
        return [
            'prepared_by' => 'integer',
            'sent_by' => 'integer',
            'prepared_at' => 'immutable_datetime',
            'sent_at' => 'immutable_datetime',
        ];
    }
}
