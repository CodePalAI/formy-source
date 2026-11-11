<?php

namespace App\Models;

use App\Models\Traits\TracksNativeEntitlements;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Builder;

/**
 * One account-level feature grant.
 *
 * See `config/feature-flags.php` for what a flag means and why this layer is
 * separate from the deployment feature-flags payload.
 */
class UserFeatureFlag extends Model
{
    use HasFactory;
    use TracksNativeEntitlements;

    protected $table = 'user_feature_flags';

    protected $fillable = [
        'user_id',
        'flag',
        'enabled',
        'note',
        'granted_by',
    ];

    protected function casts(): array
    {
        return [
            'enabled' => 'boolean',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function grantedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'granted_by');
    }

    /**
     * Rows that actually grant something. A row with `enabled = false` is
     * history, not entitlement, so every read path must go through here
     * rather than assuming the row's existence means anything.
     */
    public function scopeEnabled(Builder $query): Builder
    {
        return $query->where('enabled', true);
    }
}
