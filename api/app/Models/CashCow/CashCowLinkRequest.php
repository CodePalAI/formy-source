<?php

namespace App\Models\CashCow;

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One attempt to link a store to a workspace, carried by the popup the
 * settings page opens on formy.co.il.
 *
 * @property int $id
 * @property int $cashcow_store_id
 * @property string $state_hash
 * @property string $status
 * @property \Illuminate\Support\Carbon $expires_at
 * @property int|null $workspace_id
 */
class CashCowLinkRequest extends Model
{
    public const STATUS_PENDING = 'pending';

    public const STATUS_APPROVED = 'approved';

    public const STATUS_CANCELLED = 'cancelled';

    public const STATUS_EXPIRED = 'expired';

    protected $table = 'cashcow_link_requests';

    protected $fillable = [
        'cashcow_store_id',
        'state_hash',
        'status',
        'expires_at',
        'approved_by',
        'workspace_id',
        'approved_at',
    ];

    protected $hidden = [
        'state_hash',
    ];

    protected function casts(): array
    {
        return [
            'expires_at' => 'datetime',
            'approved_at' => 'datetime',
        ];
    }

    public function store(): BelongsTo
    {
        return $this->belongsTo(CashCowStore::class, 'cashcow_store_id');
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }

    /** What the request reads as now, with expiry applied without a write. */
    public function effectiveStatus(): string
    {
        if ($this->status === self::STATUS_PENDING && $this->expires_at->isPast()) {
            return self::STATUS_EXPIRED;
        }

        return $this->status;
    }

    public static function hashState(string $state): string
    {
        return hash('sha256', 'cashcow-link:'.$state);
    }
}
