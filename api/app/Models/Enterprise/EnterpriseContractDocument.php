<?php

namespace App\Models\Enterprise;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A signed quote, a purchase order, an invoice or a written approval, kept on file. */
class EnterpriseContractDocument extends Model
{
    public const KINDS = ['quote', 'po', 'invoice', 'receipt', 'approval', 'other'];

    protected $table = 'enterprise_contract_documents';

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return ['size' => 'integer'];
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(EnterpriseCustomer::class, 'enterprise_customer_id');
    }

    public function contract(): BelongsTo
    {
        return $this->belongsTo(EnterpriseContract::class, 'enterprise_contract_id');
    }

    public function uploadedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'uploaded_by_id');
    }
}
