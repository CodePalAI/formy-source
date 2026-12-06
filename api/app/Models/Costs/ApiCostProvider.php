<?php

namespace App\Models\Costs;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Per-vendor state behind /admin/costs: the thresholds an admin saved, the
 * balance they recorded for a vendor with no balance API, and what the owner
 * was last alerted about.
 */
class ApiCostProvider extends Model
{
    protected $table = 'api_cost_providers';

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return [
            'settings' => 'array',
            'manual_balance' => 'float',
            'manual_balance_at' => 'datetime',
            'last_checked_at' => 'datetime',
            'last_success_at' => 'datetime',
            'consecutive_errors' => 'integer',
            'last_exhausted_at' => 'datetime',
            'alert_sent_at' => 'datetime',
        ];
    }

    public static function for(string $provider): self
    {
        return self::query()->firstOrCreate(['provider' => $provider]);
    }

    public function recorder(): BelongsTo
    {
        return $this->belongsTo(User::class, 'manual_balance_by');
    }
}
