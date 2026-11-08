<?php

namespace App\Models\Costs;

use Illuminate\Database\Eloquent\Model;

/**
 * One check of one vendor for /admin/costs: the numbers it returned and the
 * status they were judged to mean. Never a key, a token or a provider's raw
 * error body; `error_code` is one of the short codes the adapters produce.
 *
 * @see \App\Service\Costs\CostMonitor
 */
class ApiCostSnapshot extends Model
{
    public const UPDATED_AT = null;

    protected $table = 'api_cost_snapshots';

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return [
            'balance' => 'float',
            'balance_estimated' => 'boolean',
            'quota_used' => 'float',
            'quota_limit' => 'float',
            'quota_resets_at' => 'datetime',
            'spend_mtd' => 'float',
            'spend_forecast' => 'float',
            'spend_per_day' => 'float',
            'details' => 'array',
            'checked_at' => 'datetime',
            'created_at' => 'datetime',
        ];
    }
}
