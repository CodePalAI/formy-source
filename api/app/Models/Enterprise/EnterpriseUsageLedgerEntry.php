<?php

namespace App\Models\Enterprise;

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One charge against a pooled quota: who, where, what, and how many units.
 * Never pruned; a refund flips the status and keeps the row.
 */
class EnterpriseUsageLedgerEntry extends Model
{
    public const STATUS_CHARGED = 'charged';
    public const STATUS_REFUNDED = 'refunded';

    protected $table = 'enterprise_usage_ledger';

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return [
            'period_start' => 'immutable_datetime',
            'refunded_at' => 'immutable_datetime',
            'units' => 'integer',
            'meta' => 'array',
        ];
    }

    public function contract(): BelongsTo
    {
        return $this->belongsTo(EnterpriseContract::class, 'enterprise_contract_id');
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class, 'workspace_id');
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class, 'user_id');
    }
}
