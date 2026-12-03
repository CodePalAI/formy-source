<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One balance warning, already sent.
 *
 * Exists so the daily job can ask "have I already told them this?" without
 * trusting a cache that a deploy may have emptied. See the migration for why
 * the key is (user, threshold, window_start).
 */
class SignatureQuotaNotification extends Model
{
    protected $fillable = [
        'user_id',
        'workspace_id',
        'threshold',
        'window_start',
        'used',
        'allowance',
    ];

    protected function casts(): array
    {
        return [
            'window_start' => 'datetime',
            'threshold' => 'integer',
            'used' => 'integer',
            'allowance' => 'integer',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }
}
