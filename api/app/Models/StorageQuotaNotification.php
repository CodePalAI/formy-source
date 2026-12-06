<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One storage warning, already sent for a workspace. See the migration for
 * why the key is (workspace, threshold) and when a row goes away.
 */
class StorageQuotaNotification extends Model
{
    protected $fillable = [
        'workspace_id',
        'user_id',
        'threshold',
        'used_bytes',
        'limit_bytes',
    ];

    protected function casts(): array
    {
        return [
            'threshold' => 'integer',
            'used_bytes' => 'integer',
            'limit_bytes' => 'integer',
        ];
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
