<?php

namespace App\Models;

use App\Models\Billing\Subscription;
use App\Models\Email\EmailMessage;
use App\Models\Forms\Form;
use App\Models\Traits\CachableAttributes;
use App\Models\Traits\CachesAttributes;
use App\Models\Traits\SerializesTwoFactorAuthentication;
use App\Notifications\ResetPassword;
use App\Service\Auth\UserAgentFingerprint;
use App\Service\Auth\AuthorizationRevision;
use App\Service\Auth\UserAuthorizationLock;
use App\Service\Auth\UserDeletion;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasManyThrough;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Laragear\TwoFactor\Contracts\TwoFactorAuthenticatable as TwoFactorAuthenticatableContract;
use Laravel\Paddle\Billable;
use Laravel\Sanctum\HasApiTokens;
use Tymon\JWTAuth\Contracts\JWTSubject;

class User extends Authenticatable implements JWTSubject, CachableAttributes, TwoFactorAuthenticatableContract
{
    use Billable;
    use HasFactory;
    use Notifiable;
    use HasApiTokens;
    use CachesAttributes;
    use SerializesTwoFactorAuthentication;

    public const ROLE_ADMIN = 'admin';
    public const ROLE_USER = 'user';
    public const ROLE_READONLY = 'readonly';

    public const ROLES = [
        self::ROLE_ADMIN,
        self::ROLE_USER,
        self::ROLE_READONLY,
    ];

    /**
     * The attributes that are mass assignable.
     *
     * @var array
     */
    protected $fillable = [
        'name',
        'email',
        'email_verified_at',
        'password',
        'hear_about_us',
        'utm_data',
        'meta',
        'blocked_at',
        'last_seen_at',
        'first_utm_source',
        'first_utm_medium',
        'first_utm_campaign',
        'first_landing_page',
        'first_referrer',
        'first_referrer_domain',
        'acquisition_channel',
        'acquisition_data',
        'signup_ref',
    ];

    protected $dispatchesEvents = [
        'created' => \App\Events\Models\UserCreated::class,
    ];

    /**
     * The attributes that should be hidden for arrays.
     *
     * @var array
     */
    protected $hidden = [
        'password',
        'remember_token',
        'security_revision',
        'entitlement_revision',
        'tokens_valid_after',
        'hear_about_us',
        'meta',
        // First-touch acquisition is admin-only analytics; never leak it
        // through the standard UserResource served to the account owner.
        'utm_data',
        'first_utm_source',
        'first_utm_medium',
        'first_utm_campaign',
        'first_landing_page',
        'first_referrer',
        'first_referrer_domain',
        'acquisition_channel',
        'acquisition_data',
        'signup_ref',
        // Guided-tour state that only the account owner ever sees. Exposed
        // through UserResource's personal-data block, not the public payload.
        // Keep in sync with UserController::TOUR_COLUMNS.
        'dashboard_tour_completed_at',
        'form_builder_tour_completed_at',
        'submissions_tour_completed_at',
        'bulk_send_tour_completed_at',
        'contacts_tour_completed_at',
        // When this account was first greeted in the create-form wizard. Owner
        // -only, same as the tours above, and never mass assignable: it is the
        // record of an event, not a preference the client may rewrite.
        'creation_welcome_seen_at',
        // The review an OAuth claim left pending. Owner-only: UserResource
        // turns it into `claim_review_pending` for the account holder.
        'claim_review_pending_at',
        // Operator-facing recovery state. Surfaced by the backoffice
        // resources, never on the payload the account owner receives.
        'email_recovery_paused_at',
        'email_recovery_paused_by',
        // Marketing bookkeeping: when the activation conversion was reported.
        'activation_event_recorded_at',
        'email_recovery_paused_reason',
        // The account mobile is personal data: UserResource returns it to its
        // owner and the backoffice resources to staff, nobody else. What the
        // account came for is admin-only, like the acquisition columns above.
        'phone',
        'phone_added_at',
        'signup_intent',
        'signup_template_slug',
    ];

    /**
     * The attributes that should be cast to native types.
     *
     * @var array
     */
    protected function casts()
    {
        return [
            'dashboard_tour_completed_at' => 'datetime',
            'creation_welcome_seen_at' => 'datetime',
            'claim_review_pending_at' => 'datetime',
            'form_builder_tour_completed_at' => 'datetime',
            'submissions_tour_completed_at' => 'datetime',
            'bulk_send_tour_completed_at' => 'datetime',
            'contacts_tour_completed_at' => 'datetime',
            'email_verified_at' => 'datetime',
            'security_revision' => 'integer',
            'entitlement_revision' => 'integer',
            'tokens_valid_after' => 'datetime',
            'utm_data' => 'array',
            'meta' => 'array',
            'blocked_at' => 'datetime',
            'last_seen_at' => 'datetime',
            'last_present_at' => 'datetime',
            'acquisition_data' => 'array',
            'activation_1h_checked_at' => 'datetime',
            'activation_1d_checked_at' => 'datetime',
            'activation_event_recorded_at' => 'datetime',
            'email_recovery_paused_at' => 'datetime',
            'phone_added_at' => 'datetime',
        ];
    }

    /**
     * The accessors to append to the model's array form.
     *
     * @var array
     */
    protected $appends = [
        'photo_url',
        'is_blocked',
        'paddle_id',
    ];

    protected $cachableAttributes = [
        'has_forms',
        'is_subscribed',
        'is_pro',
        'plan_tier',
        'has_enterprise_subscription',
        'active_license',
        // The free plan a moderator gifted the user, so the dashboard can
        // celebrate it and count down to its end without a query per render.
        'active_plan_grant',
        // The signature-form trial on offer, and the one that just ended. Read
        // on every `/user`, so cached with the grant they describe.
        'plan_trial_offer',
        'plan_trial_ended',
        // Account feature flags granted from the admin panel. Cached with the
        // other entitlement facts so the several checks a request performs
        // cost one lookup, and cleared by the same `flushCache()` path.
        'feature_flags',
    ];

    /**
     * Remember-me intent for the token about to be minted. Transient (never
     * persisted, never serialized): set by the auth controllers right before
     * `login()`/`fromUser()` so it lands in the JWT's `rmb` claim and a later
     * token refresh can keep honouring the extended lifetime.
     */
    public bool $jwtRemember = false;

    public function ownsForm(Form $form)
    {
        // Use loaded relationship if available to avoid queries
        if ($this->relationLoaded('workspaces')) {
            return $this->workspaces->contains('id', $form->workspace_id);
        }

        return $this->workspaces()->where('workspaces.id', $form->workspace_id)->exists();
    }

    public function ownsWorkspace(Workspace $workspace)
    {
        // Use loaded relationship if available to avoid queries
        if ($this->relationLoaded('workspaces')) {
            return $this->workspaces->contains('id', $workspace->id);
        }

        return $this->workspaces()->where('workspaces.id', $workspace->id)->exists();
    }

    /**
     * Get the profile photo URL attribute.
     *
     * @return string
     */
    public function getPhotoUrlAttribute()
    {
        return vsprintf('https://www.gravatar.com/avatar/%s.jpg?s=200&d=%s', [
            md5(strtolower($this->email)),
            $this->name ? urlencode("https://ui-avatars.com/api/$this->name.jpg") : 'mp',
        ]);
    }

    /**
     * Whether the user can reach any form at all, in any of their workspaces.
     *
     * Memoized per request rather than cached for ten minutes across them. This
     * now decides where signing in lands — the create-form wizard for an empty
     * account, the dashboard for everyone else — and a ten-minute-stale `false`
     * sent a user who had *just* saved their first form back to "create your
     * first form", while a stale `true` hid the wizard from an account whose
     * only form had been deleted. A `0` TTL keeps the in-request memo (the
     * reason the cache was added: one resolution per request, not one per read)
     * without letting the answer outlive the request that computed it.
     */
    public function getHasFormsAttribute()
    {
        return $this->remember('has_forms', 0, function (): bool {
            // Use loaded relationship if available to avoid queries
            if ($this->relationLoaded('workspaces')) {
                return $this->workspaces->some(function ($workspace) {
                    // If workspace has forms relationship loaded, use it
                    if ($workspace->relationLoaded('forms')) {
                        return $workspace->forms->isNotEmpty();
                    }
                    // Otherwise fall back to database query for this workspace
                    return $workspace->forms()->exists();
                });
            }

            return $this->workspaces()->whereHas('forms')->exists();
        });
    }

    public function getIsSubscribedAttribute()
    {
        if (!pricing_enabled()) {
            return true;
        }

        return $this->remember('is_subscribed', 5 * 60, function (): bool {
            return $this->hasActiveDefaultSubscription()
                || $this->hasActiveEnterpriseSubscription()
                || in_array($this->email, config('opnform.extra_pro_users_emails'))
                || !is_null($this->activeLicense());
        });
    }

    public function getHasEnterpriseSubscriptionAttribute(): bool
    {
        if (!pricing_enabled()) {
            return true;
        }

        return $this->remember('has_enterprise_subscription', 5 * 60, function (): bool {
            return $this->hasActiveEnterpriseSubscription();
        });
    }

    public function getHasCustomerIdAttribute()
    {
        return !is_null($this->customer?->paddle_id);
    }

    /**
     * Expose the Paddle customer id directly on the user payload so the SPA
     * (admin UI) can gate moderator actions and link out to the Paddle
     * Vendor Dashboard. Replaces the legacy `stripe_id` accessor that
     * Cashier-Stripe stored as a column on users.
     */
    public function getPaddleIdAttribute(): ?string
    {
        return $this->customer?->paddle_id;
    }

    public function getAdminAttribute(): bool
    {
        return $this->hasVerifiedStaffEmail('opnform.admin_emails');
    }

    public function getModeratorAttribute(): bool
    {
        return $this->hasVerifiedStaffEmail('opnform.moderator_emails') || $this->admin;
    }

    public function getTemplateEditorAttribute(): bool
    {
        return $this->admin || $this->hasVerifiedStaffEmail('opnform.template_editor_emails');
    }

    /**
     * Formy: staff roles are granted by address, and signing up or moving an
     * account to a new address hands out a session before the inbox is proven.
     * So a listed address counts only once it is verified; until then a staff
     * address nobody had claimed yet was a free admin account. The lists come
     * from comma-separated env values, so entries are trimmed and lowercased
     * (as stored addresses are) and compared strictly: an unset list parses to
     * [''], which a loose comparison matched against a missing email.
     */
    private function hasVerifiedStaffEmail(string $configKey): bool
    {
        if ($this->email_verified_at === null) {
            return false;
        }

        $email = mb_strtolower(trim((string) $this->email));
        if ($email === '') {
            return false;
        }

        $staffEmails = array_map(
            static fn ($address): string => mb_strtolower(trim((string) $address)),
            (array) config($configKey, [])
        );

        return in_array($email, $staffEmails, true);
    }

    public function getIsProAttribute()
    {
        return $this->remember('is_pro', 5 * 60, function (): bool {
            // Use loaded relationship if available to avoid queries
            if ($this->relationLoaded('workspaces')) {
                return $this->workspaces->some(function ($workspace) {
                    return $workspace->is_pro;
                });
            }

            return $this->workspaces()->get()->some(function ($workspace) {
                return $workspace->is_pro;
            });
        });
    }

    /**
     * The user's effective plan tier (free / lite / basic / pro /
     * enterprise[Unlimited]). Resolved from the active subscription's Paddle
     * product, lifetime licenses and enterprise contracts. Cached 5 minutes
     * and invalidated by subscription webhooks via flushCache().
     */
    public function getPlanTierAttribute(): string
    {
        if (!pricing_enabled()) {
            return \App\Service\Plans\PlanPolicy::TIER_ENTERPRISE;
        }

        return $this->remember('plan_tier', 5 * 60, function (): string {
            return \App\Service\Plans\PlanPolicy::resolveUserTier($this);
        });
    }

    /**
     * The admin-granted free plan the user is currently enjoying, or null when
     * they hold none — which is the case for almost every account.
     *
     * Shape: `['tier' => 'pro', 'ends_at' => ISO8601, 'days_left' => 27,
     * 'accepted_at' => ISO8601|null]`. Cached alongside the other entitlement
     * facts and invalidated by the same `flushCache()` path, so accepting a
     * gift is reflected on the next request rather than up to five minutes
     * later.
     */
    public function getActivePlanGrantAttribute(): ?array
    {
        if (!pricing_enabled()) {
            return null;
        }

        return $this->remember('active_plan_grant', 5 * 60, function (): ?array {
            return app(\App\Service\Admin\AdminSubscriptionService::class)->activeGrantSummary($this);
        });
    }

    /**
     * The signature-form trial this account may start, or null: in `auto`
     * mode (where publishing starts it and nothing offers it), when the trial is off, for anyone not on Free, and for an account
     * that already had one. See {@see \App\Service\Plans\PlanTrialService::offerFor()}.
     *
     * "Nothing to offer" is cached as `false`; a cached null is a miss, and
     * this is read on every `/user`.
     */
    public function getPlanTrialOfferAttribute(): ?array
    {
        if (! \App\Service\Plans\PlanTrialService::offered() || $this->plan_tier !== \App\Service\Plans\PlanPolicy::TIER_FREE) {
            return null;
        }

        $offer = $this->remember('plan_trial_offer', 5 * 60, function () {
            return app(\App\Service\Plans\PlanTrialService::class)->offerFor($this) ?? false;
        });

        if (! is_array($offer)) {
            return null;
        }

        // Outside the cache, so the date is the one the trial would end on if
        // it started now.
        $offer['ends_at_if_started'] = \App\Service\Plans\PlanTrialService::duration()
            ->addTo(\Illuminate\Support\Carbon::now())
            ->toIso8601String();

        return $offer;
    }

    /**
     * The trial that ended in the last two weeks, until the owner closes the
     * notice about it. See {@see \App\Service\Plans\PlanTrialService::endedNoticeFor()}.
     */
    public function getPlanTrialEndedAttribute(): ?array
    {
        if (! \App\Service\Plans\PlanTrialService::enabled() || $this->plan_tier !== \App\Service\Plans\PlanPolicy::TIER_FREE) {
            return null;
        }

        $ended = $this->remember('plan_trial_ended', 5 * 60, function () {
            return app(\App\Service\Plans\PlanTrialService::class)->endedNoticeFor($this) ?? false;
        });

        return is_array($ended) ? $ended : null;
    }

    public function getIsBlockedAttribute()
    {
        return !is_null($this->blocked_at);
    }

    /**
     * Has an operator told us to stop nudging this particular person?
     *
     * Narrower than an unsubscribe on purpose. This silences the onboarding
     * recovery mail and nothing else — password resets, signing invitations and
     * their own forms' notifications keep working, because "stop chasing them"
     * and "cut them off from their account" are different instructions and
     * today only the second one is expressible.
     */
    public function isRecoveryPaused(): bool
    {
        return $this->email_recovery_paused_at !== null;
    }

    /**
     * Whether this account can change its own email address here.
     *
     * Changing the address is the last step of a full account takeover: someone
     * who reaches an open session points the account at their own inbox and then
     * uses "forgot password" to lock the real owner out for good. So we make the
     * change cost the current password.
     *
     * Accounts created through Google never had one (`password` is null), which
     * leaves nothing to re-authenticate against. Rather than either waving them
     * through or trapping them, they are asked to set a password first -- which
     * they can do from the reset flow, using the very inbox the provider already
     * proved they control.
     */
    public function canChangeEmail(): bool
    {
        return filled($this->password);
    }

    public function blockUser(string $reason, ?int $moderatorId): void
    {
        $this->blocked_at = now();
        $history = $this->meta['blocking_history'] ?? [];
        $history[] = [
            'reason' => $reason,
            'blocked_at' => $this->blocked_at,
            'blocked_by' => $moderatorId ?? null,
            'unblock_reason' => null,
            'unblocked_at' => null,
            'unblocked_by' => null,
        ];
        $this->meta = array_merge($this->meta ?? [], ['blocking_history' => $history]);
        $this->save();
    }

    public function unblockUser(string $reason, int $moderatorId): void
    {
        $this->blocked_at = null;
        $history = $this->meta['blocking_history'] ?? [];
        if (empty($history)) {
            $this->save();
            return;
        }

        $lastBlockKey = array_key_last($history);
        $history[$lastBlockKey]['unblock_reason'] = $reason;
        $history[$lastBlockKey]['unblocked_at'] = now();
        $history[$lastBlockKey]['unblocked_by'] = $moderatorId;

        $this->meta = array_merge($this->meta ?? [], ['blocking_history' => $history]);
        $this->save();
    }

    public function getLastBlock(): ?array
    {
        $history = $this->meta['blocking_history'] ?? [];
        if (empty($history)) {
            return null;
        }

        return end($history);
    }

    /**
     * =================================
     *  Helper Related
     * =================================
     */

    /**
     * Send the password reset notification.
     *
     * @param  string  $token
     * @return void
     */
    public function sendPasswordResetNotification($token)
    {
        $this->notify(new ResetPassword($token));
    }

    /**
     * Send the email verification notification.
     *
     * @return void
     */
    public function sendEmailVerificationNotification(string $source = \App\Service\Auth\EmailVerificationSender::SOURCE_UNKNOWN)
    {
        app(\App\Service\Auth\EmailVerificationSender::class)->send($this, $source);
    }

    /**
     * =================================
     *  Relationship
     * =================================
     */
    public function workspaces(): BelongsToMany
    {
        return $this->belongsToMany(Workspace::class);
    }

    public function forms(): HasMany
    {
        return $this->hasMany(Form::class, 'creator_id');
    }

    /**
     * Account feature flags granted to this user from the admin panel.
     * Includes switched-off rows: they are the history of what was granted
     * and withdrawn, which is why the read paths filter on `enabled` rather
     * than on the row existing.
     */
    public function featureFlags(): HasMany
    {
        return $this->hasMany(UserFeatureFlag::class);
    }

    /**
     * Every email the app has addressed to this person.
     *
     * One ledger for all of it — password resets, answer notifications, drip
     * steps, campaigns — because the question an operator asks is "how much
     * have we written to them", and an answer that silently omitted a category
     * would be wrong in the direction that matters.
     */
    public function emailMessages(): HasMany
    {
        return $this->hasMany(EmailMessage::class);
    }

    /**
     * Submissions across every form this user created. Used by the
     * backoffice user list to distinguish "built a form but got 0
     * responses" (stuck, needs unblocking) from genuinely activated
     * users — without loading any form/submission rows into memory.
     */
    public function submissions(): HasManyThrough
    {
        return $this->hasManyThrough(
            \App\Models\Forms\FormSubmission::class,
            Form::class,
            'creator_id',
            'form_id',
            'id',
            'id'
        );
    }

    public function formTemplates(): HasMany
    {
        return $this->hasMany(Template::class, 'creator_id');
    }

    public function licenses(): HasMany
    {
        return $this->hasMany(License::class);
    }

    public function proGrantOffers(): HasMany
    {
        return $this->hasMany(\App\Models\Billing\ProGrantOffer::class);
    }

    public function activeLicense(): ?License
    {
        return $this->remember('active_license', 10 * 60, function (): ?License {
            // Use loaded relationship if available - UserController loads only active licenses
            if ($this->relationLoaded('licenses')) {
                return $this->licenses->first(); // Already filtered to active in eager load
            }

            return $this->licenses()->active()->first();
        });
    }

    /**
     * Default-subscription statuses that keep the paid plan's access.
     *
     * `past_due` is included on purpose. Paddle keeps retrying a failed renewal
     * and only cancels the subscription once dunning gives up, and its own
     * provisioning guide grants full access while past due, with a banner and a
     * payment-method link instead of a lockout. Dropping the customer to Free
     * the moment one charge fails broke their forms during a window in which
     * most failures recover, and contradicted the dunning emails, which warn
     * that the plan *will* be cancelled unless the payment method is updated.
     * Access ends when Paddle moves the subscription to `canceled`.
     */
    public const ENTITLED_DEFAULT_SUBSCRIPTION_STATUSES = ['trialing', 'active', 'past_due'];

    /**
     * The default subscription that supplies the account's paid plan.
     *
     * Can be `past_due` (see {@see self::ENTITLED_DEFAULT_SUBSCRIPTION_STATUSES}).
     * Paddle rejects every change to a past_due subscription except paying it,
     * so code that writes to Paddle must check the status first.
     */
    public function activeDefaultSubscription(): ?Subscription
    {
        if (($scope = app(\App\Service\Plans\NativeEntitlementRoots::class)->current()) !== null
            && ($current = $scope->user($this->id)) !== $this) {
            return $current->activeDefaultSubscription();
        }
        if ($this->relationLoaded('subscriptions')) {
            return $this->subscriptions
                ->where('type', 'default')
                ->whereIn('status', self::ENTITLED_DEFAULT_SUBSCRIPTION_STATUSES)
                ->sortByDesc(fn (Subscription $subscription) => [$subscription->created_at?->timestamp ?? 0, $subscription->id])
                ->first();
        }

        return $this->subscriptions()
            ->where('type', 'default')
            ->whereIn('status', self::ENTITLED_DEFAULT_SUBSCRIPTION_STATUSES)
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->first();
    }

    /**
     * Whether a Paddle renewal of the account's own plan has failed and is
     * still being retried. Drives the in-app "update your payment method"
     * banner. Admin grants carry a synthetic paddle id and are never billed,
     * so they can never be past due.
     */
    public function hasPastDueSubscription(): bool
    {
        return $this->subscriptions()
            ->where('type', 'default')
            ->where('status', 'past_due')
            ->where('paddle_id', 'not like', \App\Service\Admin\AdminSubscriptionService::MANUAL_PREFIX . '%')
            ->exists();
    }

    public function hasActiveDefaultSubscription(): bool
    {
        return !is_null($this->activeDefaultSubscription());
    }

    /**
     * Whether this account's current plan comes from the signature-form trial
     * rather than from a payment, a licence or a staff gift. Anything that
     * costs us money per use or reaches strangers (bulk send, SMS) and the
     * new-account spam heuristics treat a trial as unpaid; see
     * PlanPolicy::TRIAL_WITHHELD_FEATURES.
     *
     * Read from the grant that supplies the tier, not from the clock. The
     * grant stays active until the lifecycle command ends it, which can be
     * after `access_ends_at`, and the restrictions have to last exactly as
     * long as the plan they restrict. For the same reason it stops being a
     * trial the moment something else supplies the plan: a payment, a staff
     * gift that extends the grant, a licence or an enterprise contract.
     */
    public function isOnPlanTrial(): bool
    {
        return $this->planTrialSource() === \App\Models\Billing\ProGrantOffer::SOURCE_TRIAL;
    }

    /**
     * Whether this account's plan comes from the Fireberry (partner) trial:
     * unpaid like the signature-form trial, but with a small SMS allowance
     * because sending from a CRM card is what it is for.
     */
    public function isOnPartnerTrial(): bool
    {
        return $this->planTrialSource() === \App\Models\Billing\ProGrantOffer::SOURCE_PARTNER_TRIAL;
    }

    /**
     * Which trial supplies this account's plan right now, or null for none.
     */
    public function planTrialSource(): ?string
    {
        $subscription = $this->activeDefaultSubscription();
        if (! $subscription instanceof Subscription
            || ! str_starts_with((string) $subscription->paddle_id, \App\Service\Admin\AdminSubscriptionService::MANUAL_PREFIX)) {
            return null;
        }

        // Anything ranked above the default subscription (an enterprise
        // contract, a licence, an allow-listed email) supplies the plan.
        if (\App\Service\Plans\PlanPolicy::tierForUser($this) !== \App\Service\Plans\PlanPolicy::tierForSubscription($subscription)) {
            return null;
        }

        // Who supplied the grant, decided the same way as for the banner.
        $source = app(\App\Service\Admin\AdminSubscriptionService::class)->grantSource($subscription);

        return in_array($source, [\App\Models\Billing\ProGrantOffer::SOURCE_TRIAL, \App\Models\Billing\ProGrantOffer::SOURCE_PARTNER_TRIAL], true)
            ? $source
            : null;
    }

    /**
     * An active default subscription the customer actually pays for through
     * Paddle, as opposed to a staff gift or the signature-form trial (both
     * carry a synthetic `manual_` paddle id).
     *
     * This, not {@see self::hasActiveDefaultSubscription()}, is what decides
     * whether someone may start a checkout: a user on a free grant has to be
     * able to buy before it runs out, which is the whole point of the trial.
     */
    public function hasActivePaidDefaultSubscription(): bool
    {
        return $this->subscriptions()
            ->where('type', 'default')
            ->whereIn('status', ['trialing', 'active'])
            ->where('paddle_id', 'not like', \App\Service\Admin\AdminSubscriptionService::MANUAL_PREFIX . '%')
            ->exists();
    }

    public function activeEnterpriseSubscription(): ?Subscription
    {
        if (($scope = app(\App\Service\Plans\NativeEntitlementRoots::class)->current()) !== null
            && ($current = $scope->user($this->id)) !== $this) {
            return $current->activeEnterpriseSubscription();
        }
        if ($this->relationLoaded('subscriptions')) {
            return $this->subscriptions
                ->where('type', 'enterprise')
                ->whereIn('status', ['trialing', 'active'])
                ->sortByDesc(fn (Subscription $subscription) => [$subscription->created_at?->timestamp ?? 0, $subscription->id])
                ->first();
        }

        return $this->subscriptions()
            ->where('type', 'enterprise')
            ->whereIn('status', ['trialing', 'active'])
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->first();
    }

    public function hasActiveEnterpriseSubscription(): bool
    {
        return !is_null($this->activeEnterpriseSubscription());
    }

    /**
     * =================================
     *  Oauth Related
     * =================================
     */

    /**
     * Get the oauth providers.
     *
     * @return \Illuminate\Database\Eloquent\Relations\HasMany
     */
    public function oauthProviders()
    {
        return $this->hasMany(OAuthProvider::class);
    }

    /**
     * @return int
     */
    public function getJWTIdentifier()
    {
        return $this->getKey();
    }

    /**
     * @return array
     */
    public function getJWTCustomClaims()
    {
        return [
            'ua' => UserAgentFingerprint::hash(request()->userAgent()),
            'rmb' => $this->jwtRemember,
        ];
    }

    public function getIsRiskyAttribute()
    {
        return $this->created_at->isAfter(now()->subDays(3));
    }

    /** The marker `meta.phone_policy` carries on an account that must give a mobile number. */
    public const PHONE_POLICY_REQUIRED = 'required';

    /**
     * Whether this account is held at the phone step until it gives a mobile
     * number.
     *
     * Only an account created while the number was required carries the
     * marker, so every account that existed before is exempt, and taking the
     * mode back down to `optional` releases everyone at once.
     */
    public function needsPhone(): bool
    {
        return app(\App\Service\Auth\RegistrationPolicy::class)->phoneMode() === \App\Service\Auth\RegistrationPolicy::PHONE_REQUIRED
            && data_get($this->meta, 'phone_policy') === self::PHONE_POLICY_REQUIRED
            && blank($this->phone);
    }

    public function flushCache()
    {
        // Clear user's own cached attributes
        $this->flush();

        // The install-wide "which flags are live" set is derived from rows
        // this user may own, so the admin panel's clear-cache button is a
        // complete reset rather than one that leaves overrides stale.
        \App\Service\FeatureFlags\FeatureFlags::invalidate($this);

        // Clear related workspace caches
        $this->workspaces()->with('forms')->get()->each(function (Workspace $workspace) {
            $workspace->flush();
            $workspace->forms->each(function (Form $form) {
                $form->flush();
            });
        });
    }

    public function save(array $options = [])
    {
        if (!$this->exists) {
            app(\App\Service\Plans\NativeEntitlementChanges::class)->assertCreating($this);
            $saved = parent::save($options);
            if ($saved) {
                app(\App\Service\Plans\NativeEntitlementChanges::class)->created($this);
            }

            return $saved;
        }
        if ($this->isDirty('security_revision') || $this->isDirty('entitlement_revision')) {
            throw new \LogicException('Security revisions are managed by canonical security mutations.');
        }
        $changes = array_intersect_key($this->getDirty(), array_flip(['password', 'email', 'email_verified_at', 'blocked_at']));
        if ($changes === []) {
            return parent::save($options);
        }

        $persist = function () use ($options, $changes) {
            $current = app(UserAuthorizationLock::class)->acquire($this->id, array_key_exists('email', $changes));
            $changed = false;
            foreach ($changes as $key => $value) {
                $changed = $changed || $current->getRawOriginal($key) !== $value;
            }
            if ($changed) {
                $this->security_revision = AuthorizationRevision::next($current->security_revision);
            }
            $saved = parent::save($options);
            if (!$saved && $changed) {
                $this->security_revision = $current->security_revision;
                $this->syncOriginalAttribute('security_revision');
            }

            return $saved;
        };

        return array_key_exists('email', $changes)
            ? app(\App\Service\Plans\NativeEntitlementChanges::class)->record($this, $persist)
            : $this->getConnection()->transaction($persist);
    }

    public function delete()
    {
        if (!$this->exists) {
            return parent::delete();
        }

        return app(UserDeletion::class)->run($this, fn () => parent::delete());
    }

    public static function boot()
    {
        parent::boot();
        // Stamped on every new account, whichever path creates it (the
        // register form, Google, One Tap, Facebook, Apple, SSO), so the phone
        // step and the welcome never depend on each provider remembering to.
        static::creating(function (User $user) {
            if (app(\App\Service\Auth\RegistrationPolicy::class)->phoneMode() === \App\Service\Auth\RegistrationPolicy::PHONE_REQUIRED) {
                $user->meta = array_merge($user->meta ?? [], ['phone_policy' => self::PHONE_POLICY_REQUIRED]);
            }
            app(\App\Service\Auth\SignupIntentResolver::class)->stamp($user);
        });
        static::deleting(function (User $user) {
            app(\App\Service\Journey\JourneyRetention::class)->eraseUser($user->id);

            // Nonprofit/student eligibility proofs are personal documents; the
            // request rows cascade, the files have to be deleted.
            app(\App\Service\Billing\DiscountProofStore::class)->eraseUser($user->id);

            // Delete all OAuth providers for this user
            app(\App\Service\Auth\OAuthAuthenticationProvenance::class)->deleteForUserLocked($user);

            // Stop any email journey this account is part-way through. The FK
            // is nullOnDelete, so without this the run survives with the
            // address it denormalised at enrolment and keeps sending to
            // somebody who deleted their account. Any step whose conditions do
            // not happen to re-check the user would go out regardless.
            \App\Models\Email\EmailAutomationRun::query()
                ->where('user_id', $user->id)
                ->where('status', \App\Models\Email\EmailAutomationRun::STATUS_ACTIVE)
                ->update([
                    'status' => \App\Models\Email\EmailAutomationRun::STATUS_EXITED,
                    'exit_reason' => 'user_deleted',
                    'next_run_at' => null,
                    'completed_at' => now(),
                ]);

            // Remove user's workspace if he's the only one with this workspace
            foreach ($user->workspaces()->orderBy('workspaces.id')->get() as $workspace) {
                if ($workspace->users()->count() == 1) {
                    // Revoked first so the evidence records the account
                    // deletion, not the workspace cascade. This hook runs
                    // inside the deletion transaction, so the throw below
                    // rolls these revocations back with everything else.
                    \App\Models\Evidence\EvidenceRequest::query()
                        ->where('workspace_id', $workspace->id)
                        ->lazyById(100)
                        ->each(function ($request): void {
                            app(\App\Services\Evidence\Retention\EvidenceDeletion::class)->revoke(
                                $request,
                                \App\Services\Evidence\Support\EvidenceActor::currentOwnerOr('account-deletion'),
                                'account_deletion'
                            );
                        });
                    if (!$workspace->delete()) {
                        throw new \RuntimeException('Workspace deletion was cancelled.');
                    }
                } else {
                    $workspace->users()->detach($user->id);
                    // Deleting an account cannot be refused, so if this took
                    // the workspace's last admin the keys are handed on rather
                    // than leaving the remaining members with a workspace they
                    // can neither manage nor delete.
                    $workspace->ensureHasAdmin();
                }
            }
            foreach ($user->forms()->withTrashed()->lazyById(100) as $form) {
                if (!$form->forceDelete()) {
                    throw new \RuntimeException('Form deletion was cancelled.');
                }
            }
        });
    }

    public function scopeWithActiveSubscription($query)
    {
        return $query->whereHas('subscriptions', function ($query) {
            $query->where(function ($q) {
                $q->where('status', 'trialing')
                    ->orWhere('status', 'active');
            });
        });
    }
}
