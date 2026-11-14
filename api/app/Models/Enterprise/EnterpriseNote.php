<?php

namespace App\Models\Enterprise;

use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** An internal note about a customer. Never shown to the customer. */
class EnterpriseNote extends Model
{
    protected $table = 'enterprise_notes';

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return ['pinned' => 'boolean'];
    }

    public function customer(): BelongsTo
    {
        return $this->belongsTo(EnterpriseCustomer::class, 'enterprise_customer_id');
    }

    public function author(): BelongsTo
    {
        return $this->belongsTo(User::class, 'author_id');
    }
}
