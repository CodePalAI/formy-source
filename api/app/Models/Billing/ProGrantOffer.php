<?php

namespace App\Models\Billing;

use App\Models\User;
use App\Service\Admin\GrantDuration;
use App\Service\Plans\PlanPolicy;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/**
 * An admin-created offer of a free paid plan that the user must accept via an
 * emailed token link before any subscription is activated.
 *
 * The table is still called `pro_grant_offers` for history's sake, but an offer
 * carries the {@see $tier} it grants (Lite / Basic / Pro / Unlimited) and a
 * duration written the way the moderator entered it — 15 days, 2 weeks, 1
 * month. `number_of_days` is kept in sync as a day-count equivalent for the
 * lifecycle command and the backoffice, but {@see self::duration()} is the
 * source of truth for when access ends.
 *
 * @property int $id
 * @property int $user_id
 * @property int|null $granted_by_id
 * @property string $source
 * @property string $tier
 * @property int $number_of_days
 * @property int|null $duration_amount
 * @property string|null $duration_unit
 * @property string $token
 * @property string $status
 * @property Carbon $offer_expires_at
 * @property Carbon|null $accepted_at
 * @property Carbon|null $access_ends_at
 * @property int|null $subscription_id
 * @property Carbon|null $reminder_sent_at
 * @property Carbon|null $ended_email_sent_at
 * @property Carbon|null $midpoint_sent_at
 * @property Carbon|null $last_day_sent_at
 */
class ProGrantOffer extends Model
{
    public const STATUS_PENDING = 'pending';

    public const STATUS_ACCEPTED = 'accepted';

    public const STATUS_DECLINED = 'declined';

    public const STATUS_EXPIRED = 'expired';

    public const STATUS_ENDED = 'ended';

    /**
     * How long a moderator's invitation stays open before it lapses. Short on
     * purpose: an offer that sits unanswered for a fortnight is a stale promise
     * that can activate long after the conversation that prompted it.
     */
    public const OFFER_VALID_DAYS = 3;

    /** A moderator's gift, accepted through the emailed link. */
    public const SOURCE_ADMIN = 'admin';

    /**
     * The automatic signature-form trial. Created already accepted, with no
     * grantor; see {@see \App\Service\Plans\PlanTrialService}.
     */
    public const SOURCE_TRIAL = 'trial';

    /**
     * The Fireberry (partner) trial: Basic for 14 days, started by the first
     * real send from inside the partner's product. Shares the grant
     * lifecycle, but keeps phone delivery with a small SMS allowance and has
     * its own emails; see {@see \App\Service\Fireberry\Billing\PartnerTrialService}.
     */
    public const SOURCE_PARTNER_TRIAL = 'partner_trial';

    protected $fillable = [
        'user_id',
        'granted_by_id',
        'source',
        'tier',
        'number_of_days',
        'duration_amount',
        'duration_unit',
        'token',
        'status',
        'offer_expires_at',
        'accepted_at',
        'access_ends_at',
        'subscription_id',
        'reminder_sent_at',
        'ended_email_sent_at',
        'reminder_held_until',
        'ended_email_held_until',
        'midpoint_sent_at',
        'midpoint_held_until',
        'last_day_sent_at',
        'last_day_held_until',
    ];

    protected $casts = [
        'number_of_days' => 'integer',
        'duration_amount' => 'integer',
        'offer_expires_at' => 'datetime',
        'accepted_at' => 'datetime',
        'access_ends_at' => 'datetime',
        'reminder_sent_at' => 'datetime',
        'ended_email_sent_at' => 'datetime',
        'reminder_held_until' => 'datetime',
        'ended_email_held_until' => 'datetime',
        'midpoint_sent_at' => 'datetime',
        'midpoint_held_until' => 'datetime',
        'last_day_sent_at' => 'datetime',
        'last_day_held_until' => 'datetime',
    ];

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }

    public function grantedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'granted_by_id');
    }

    public function subscription(): BelongsTo
    {
        return $this->belongsTo(Subscription::class);
    }

    /**
     * Whether the offer can still be accepted (pending and not past its
     * acceptance deadline).
     */
    public function isAcceptable(): bool
    {
        return $this->status === self::STATUS_PENDING
            && $this->offer_expires_at !== null
            && $this->offer_expires_at->isFuture();
    }

    public function isTrial(): bool
    {
        return $this->source === self::SOURCE_TRIAL;
    }

    public function isPartnerTrial(): bool
    {
        return $this->source === self::SOURCE_PARTNER_TRIAL;
    }

    /**
     * The plan this offer grants, defaulting to Pro for rows written before
     * grants became tier-aware.
     */
    public function tier(): string
    {
        return $this->tier ?: PlanPolicy::TIER_PRO;
    }

    /**
     * How long the access lasts, as the moderator wrote it.
     */
    public function duration(): GrantDuration
    {
        return GrantDuration::fromStorage(
            $this->duration_amount,
            $this->duration_unit,
            $this->number_of_days,
        );
    }

    public static function generateToken(): string
    {
        return Str::random(48);
    }
}
