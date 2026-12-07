<?php

namespace App\Models\Journey;

use Illuminate\Database\Eloquent\Model;

class JourneyClick extends Model
{
    public $incrementing = false;
    public $timestamps = false;
    protected $keyType = 'string';
    protected $guarded = [];
    protected $dateFormat = 'Y-m-d H:i:s.u';
    protected $casts = ['at' => 'datetime'];
}
