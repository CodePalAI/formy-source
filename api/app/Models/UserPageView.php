<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One stretch of time a signed-in person's browser tab spent on one page.
 *
 * @see \App\Service\Activity\PageActivity
 */
class UserPageView extends Model
{
    public $timestamps = false;

    protected $fillable = ['user_id', 'tab_id', 'path', 'route', 'started_at', 'last_seen_at'];

    protected $casts = [
        'started_at' => 'datetime',
        'last_seen_at' => 'datetime',
    ];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
