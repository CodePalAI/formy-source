<?php

namespace App\Models\Journey;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class JourneyContext extends Model
{
    public $incrementing = false;
    protected $keyType = 'string';
    protected $guarded = [];
    protected $dateFormat = 'Y-m-d H:i:s.u';
    protected $hidden = ['token_hash'];
    protected $casts = ['expires_at' => 'datetime', 'closed_at' => 'datetime', 'associated_at' => 'datetime', 'issued_authenticated' => 'boolean'];

    public function visits(): HasMany
    {
        return $this->hasMany(JourneyVisit::class, 'context_id');
    }
}
