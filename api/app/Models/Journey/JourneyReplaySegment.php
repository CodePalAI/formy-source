<?php

namespace App\Models\Journey;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class JourneyReplaySegment extends Model
{
    public $incrementing = false;
    public $timestamps = false;
    protected $keyType = 'string';
    protected $guarded = [];
    protected $hidden = ['storage_key', 'content_hash'];

    public function visit(): BelongsTo
    {
        return $this->belongsTo(JourneyVisit::class, 'visit_id');
    }
}
