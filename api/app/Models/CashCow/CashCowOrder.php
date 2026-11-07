<?php

namespace App\Models\CashCow;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * A CashCow order Formy has seen, remembered only as far as the activity needs:
 * its number, status, total, the customer's name, when, and what was bought.
 *
 * @property int $id
 * @property int $cashcow_store_id
 * @property int $cashcow_order_id
 * @property int $status
 * @property string|null $total
 * @property string|null $customer_name
 * @property \Illuminate\Support\Carbon|null $ordered_at
 * @property array|null $products
 */
class CashCowOrder extends Model
{
    public const SOURCE_EVENT = 'event';

    public const SOURCE_POLL = 'poll';

    protected $table = 'cashcow_orders';

    protected $fillable = [
        'cashcow_store_id',
        'cashcow_order_id',
        'status',
        'total',
        'customer_name',
        'ordered_at',
        'products',
        'source',
        'last_seen_at',
    ];

    protected function casts(): array
    {
        return [
            'cashcow_order_id' => 'integer',
            'status' => 'integer',
            'products' => 'array',
            'ordered_at' => 'datetime',
            'last_seen_at' => 'datetime',
        ];
    }

    public function store(): BelongsTo
    {
        return $this->belongsTo(CashCowStore::class, 'cashcow_store_id');
    }

    public function dispatches(): HasMany
    {
        return $this->hasMany(CashCowOrderDispatch::class, 'cashcow_order_id');
    }
}
