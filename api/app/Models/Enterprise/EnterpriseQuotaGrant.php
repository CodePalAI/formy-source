<?php

namespace App\Models\Enterprise;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Requests or messages added to a contract year: a paid pack, or a correction. */
class EnterpriseQuotaGrant extends Model
{
    public const KIND_PACK = 'pack';
    public const KIND_ADJUSTMENT = 'adjustment';

    protected $table = 'enterprise_quota_grants';

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return [
            'period_start' => 'immutable_datetime',
            'units' => 'integer',
            'packs' => 'integer',
            'price_agorot' => 'integer',
        ];
    }

    public function contract(): BelongsTo
    {
        return $this->belongsTo(EnterpriseContract::class, 'enterprise_contract_id');
    }

    public function createdBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by_id');
    }
}
