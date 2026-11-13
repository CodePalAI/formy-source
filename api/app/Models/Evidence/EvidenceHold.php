<?php

namespace App\Models\Evidence;

class EvidenceHold extends EvidenceModel
{
    public const REASON_CODES = ['litigation', 'regulator', 'incident', 'customer_request', 'other'];

    protected $guarded = [];

    protected function casts(): array
    {
        return [
            'placed_by' => 'array',
            'released_by' => 'array',
            'placed_at' => 'immutable_datetime',
            'released_at' => 'immutable_datetime',
        ];
    }
}
