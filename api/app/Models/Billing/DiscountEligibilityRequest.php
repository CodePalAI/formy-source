<?php

namespace App\Models\Billing;

use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * A request for the nonprofit / student discount, made in the app before
 * paying. A moderator approves or rejects it; an approved request is what
 * lets {@see \App\Service\Billing\DiscountEligibility} open the user's
 * checkout with the discount already on the transaction.
 *
 * @property int $id
 * @property int $user_id
 * @property string $type
 * @property string $organization_name
 * @property string|null $registration_number
 * @property string|null $note
 * @property string $status
 * @property string|null $reason
 * @property string|null $internal_note
 * @property int|null $decided_by_id
 * @property Carbon|null $decided_at
 * @property string|null $proof_path
 * @property string|null $proof_name
 * @property string|null $proof_mime
 * @property int|null $proof_size
 * @property string|null $proof_sha256
 * @property Carbon|null $proof_purged_at
 * @property string|null $plan_family
 * @property string|null $plan_interval
 * @property string|null $source_surface
 * @property int|null $applied_subscription_id
 * @property Carbon|null $discount_applied_at
 * @property Carbon $created_at
 * @property Carbon $updated_at
 */
class DiscountEligibilityRequest extends Model
{
    public const TYPE_NONPROFIT = 'nonprofit';

    public const TYPE_STUDENT = 'student';

    public const TYPES = [self::TYPE_NONPROFIT, self::TYPE_STUDENT];

    public const STATUS_PENDING = 'pending';

    public const STATUS_APPROVED = 'approved';

    public const STATUS_REJECTED = 'rejected';

    /** The user took the request back before anyone decided it. */
    public const STATUS_WITHDRAWN = 'withdrawn';

    /** Nobody decided it in time; see `formy.discount_requests.pending_expiry_days`. */
    public const STATUS_EXPIRED = 'expired';

    public const STATUSES = [
        self::STATUS_PENDING,
        self::STATUS_APPROVED,
        self::STATUS_REJECTED,
        self::STATUS_WITHDRAWN,
        self::STATUS_EXPIRED,
    ];

    protected $fillable = [
        'user_id',
        'type',
        'organization_name',
        'registration_number',
        'note',
        'status',
        'reason',
        'internal_note',
        'decided_by_id',
        'decided_at',
        'proof_path',
        'proof_name',
        'proof_mime',
        'proof_size',
        'proof_sha256',
        'proof_purged_at',
        'plan_family',
        'plan_interval',
        'source_surface',
        'applied_subscription_id',
        'discount_applied_at',
    ];

    protected $casts = [
        'decided_at' => 'datetime',
        'proof_purged_at' => 'datetime',
        'discount_applied_at' => 'datetime',
        'proof_size' => 'integer',
    ];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function decidedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'decided_by_id');
    }

    public function appliedSubscription(): BelongsTo
    {
        return $this->belongsTo(Subscription::class, 'applied_subscription_id');
    }

    public function scopePending(Builder $query): Builder
    {
        return $query->where('status', self::STATUS_PENDING);
    }

    public function scopeApproved(Builder $query): Builder
    {
        return $query->where('status', self::STATUS_APPROVED);
    }

    public function isPending(): bool
    {
        return $this->status === self::STATUS_PENDING;
    }

    public function isApproved(): bool
    {
        return $this->status === self::STATUS_APPROVED;
    }

    /** Whether the proof file is still stored. */
    public function hasProof(): bool
    {
        return $this->proof_path !== null && $this->proof_path !== '' && $this->proof_purged_at === null;
    }
}
