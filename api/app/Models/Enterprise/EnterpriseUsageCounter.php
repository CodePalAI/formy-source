<?php

namespace App\Models\Enterprise;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One pooled quota for one contract year. Written only by
 * {@see \App\Service\Enterprise\EnterpriseQuota}, whose guarded UPDATE is what
 * keeps concurrent charges from overshooting the limit.
 */
class EnterpriseUsageCounter extends Model
{
    protected $table = 'enterprise_usage_counters';

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return [
            'period_start' => 'immutable_datetime',
            'period_end' => 'immutable_datetime',
            'quota' => 'integer',
            'granted' => 'integer',
            'used' => 'integer',
        ];
    }

    public function contract(): BelongsTo
    {
        return $this->belongsTo(EnterpriseContract::class, 'enterprise_contract_id');
    }

    public function limit(): int
    {
        return max(0, (int) $this->quota + (int) $this->granted);
    }

    public function remaining(): int
    {
        return max(0, $this->limit() - (int) $this->used);
    }
}
