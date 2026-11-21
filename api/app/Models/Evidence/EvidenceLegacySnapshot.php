<?php

namespace App\Models\Evidence;

class EvidenceLegacySnapshot extends EvidenceModel
{
    protected $table = 'evidence_legacy_snapshots';

    protected $guarded = [];

    protected function casts(): array
    {
        return [
            'counts' => 'array',
            'watermark' => 'integer',
            'previous_watermark' => 'integer',
            'taken_at' => 'immutable_datetime',
            'tree_size' => 'integer',
        ];
    }
}
