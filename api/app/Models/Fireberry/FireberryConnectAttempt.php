<?php

namespace App\Models\Fireberry;

use App\Models\User;
use App\Models\Workspace;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A sign-in in progress from inside Fireberry: an emailed code, or an
 * approval in a first-party popup on formy.co.il.
 *
 * @property string $id
 * @property string $method
 * @property string $status
 */
class FireberryConnectAttempt extends Model
{
    use HasUuids;

    public const METHOD_CODE = 'code';
    public const METHOD_POPUP = 'popup';

    public const STATUS_PENDING = 'pending';
    public const STATUS_APPROVED = 'approved';
    public const STATUS_CONSUMED = 'consumed';
    public const STATUS_CANCELLED = 'cancelled';
    public const STATUS_EXPIRED = 'expired';

    public const STATE_LENGTH = 48;

    protected $fillable = [
        'method',
        'state_hash',
        'fireberry_org_id',
        'fireberry_user_id',
        'email',
        'full_name',
        'opener_origin',
        'status',
        'expires_at',
        'approved_by',
        'workspace_id',
        'approved_at',
        'exchange_hash',
    ];

    protected $hidden = ['state_hash', 'exchange_hash'];

    protected $casts = [
        'expires_at' => 'datetime',
        'approved_at' => 'datetime',
    ];

    public static function hashState(string $state): string
    {
        return hash('sha256', 'fireberry-connect:' . $state);
    }

    public function approver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'approved_by');
    }

    public function workspace(): BelongsTo
    {
        return $this->belongsTo(Workspace::class);
    }

    /** The status a reader should see: a pending request past its deadline is expired. */
    public function effectiveStatus(): string
    {
        if (in_array($this->status, [self::STATUS_PENDING, self::STATUS_APPROVED], true)
            && $this->expires_at !== null && $this->expires_at->isPast()) {
            return self::STATUS_EXPIRED;
        }

        return $this->status;
    }
}
