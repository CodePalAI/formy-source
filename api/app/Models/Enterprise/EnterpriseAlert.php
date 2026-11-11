<?php

namespace App\Models\Enterprise;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One alert that was raised for a contract. The unique key (contract, metric,
 * threshold, period) is what makes raising it idempotent.
 */
class EnterpriseAlert extends Model
{
    public const METRIC_AI = 'ai_units';
    public const METRIC_MESSAGES = 'messages';
    public const METRIC_HOURS = 'hours';
    public const METRIC_RESPONSES = 'responses';
    public const METRIC_RENEWAL = 'renewal';

    public const LEVEL_INFO = 'info';
    public const LEVEL_WARNING = 'warning';
    public const LEVEL_CRITICAL = 'critical';

    protected $table = 'enterprise_alerts';

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return [
            'threshold' => 'integer',
            'payload' => 'array',
            'notified_at' => 'immutable_datetime',
            'recipients_count' => 'integer',
        ];
    }

    public function contract(): BelongsTo
    {
        return $this->belongsTo(EnterpriseContract::class, 'enterprise_contract_id');
    }
}
