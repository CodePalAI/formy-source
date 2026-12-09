<?php

namespace App\Models\Enterprise;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A quarterly usage report of a contract year, as a PDF and a workbook. */
class EnterpriseReport extends Model
{
    public const STATUS_PENDING = 'pending';
    public const STATUS_READY = 'ready';
    public const STATUS_FAILED = 'failed';

    protected $table = 'enterprise_reports';

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return [
            'period_start' => 'immutable_datetime',
            'period_end' => 'immutable_datetime',
            'generated_at' => 'immutable_datetime',
            'sent_at' => 'immutable_datetime',
            'summary' => 'array',
            'contract_year' => 'integer',
            'quarter' => 'integer',
            'sent_count' => 'integer',
        ];
    }

    public function contract(): BelongsTo
    {
        return $this->belongsTo(EnterpriseContract::class, 'enterprise_contract_id');
    }

    public function generatedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'generated_by_id');
    }
}
