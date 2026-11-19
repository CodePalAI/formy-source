<?php

namespace App\Models\Journey;

use App\Models\Forms\Form;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class JourneyVisit extends Model
{
    public const REPLAY_GAPS = ['privacy', 'performance', 'incomplete'];

    public $incrementing = false;
    protected $keyType = 'string';
    protected $guarded = [];
    protected $dateFormat = 'Y-m-d H:i:s.u';
    protected $casts = ['started_at' => 'datetime', 'observed_at' => 'datetime', 'active_ms' => 'integer', 'ended' => 'boolean'];

    public function context(): BelongsTo
    {
        return $this->belongsTo(JourneyContext::class, 'context_id');
    }

    public function form(): BelongsTo
    {
        return $this->belongsTo(Form::class);
    }

    public function clicks(): HasMany
    {
        return $this->hasMany(JourneyClick::class, 'visit_id');
    }

    public function segments(): HasMany
    {
        return $this->hasMany(JourneyReplaySegment::class, 'visit_id');
    }
}
