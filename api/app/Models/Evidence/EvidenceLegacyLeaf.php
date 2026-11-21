<?php

namespace App\Models\Evidence;

class EvidenceLegacyLeaf extends EvidenceModel
{
    protected $table = 'evidence_legacy_leaves';

    protected $guarded = [];

    protected function casts(): array
    {
        return [
            'leaf_index' => 'integer',
        ];
    }
}
