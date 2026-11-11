<?php

namespace App\Models\Enterprise;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A person at the customer who may have no Formy account: procurement, finance. */
class EnterpriseContact extends Model
{
    protected $table = 'enterprise_contacts';

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return [
            'is_primary' => 'boolean',
            'receives_alerts' => 'boolean',
            'receives_reports' => 'boolean',
            'receives_invoices' => 'boolean',
        ];
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(EnterpriseCustomer::class, 'enterprise_customer_id');
    }
}
