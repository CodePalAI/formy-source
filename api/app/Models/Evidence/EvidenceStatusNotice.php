<?php

namespace App\Models\Evidence;

class EvidenceStatusNotice extends EvidenceModel
{
    public const LEVEL_INFO = 'info';
    public const LEVEL_DEGRADED = 'degraded';
    public const LEVEL_PAUSED = 'paused';
    public const LEVELS = [self::LEVEL_INFO, self::LEVEL_DEGRADED, self::LEVEL_PAUSED];

    protected $guarded = [];

    protected function casts(): array
    {
        return [
            'posted_by' => 'integer',
            'posted_at' => 'immutable_datetime',
            'cleared_at' => 'immutable_datetime',
        ];
    }
}
