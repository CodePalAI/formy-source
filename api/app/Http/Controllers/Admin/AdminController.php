<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Http\Requests\UserBlockRequest;
use App\Jobs\Template\GenerateTemplateJob;
use App\Mail\ProGrantOfferEmail;
use App\Models\Billing\ProGrantOffer;
use App\Models\Forms\Form;
use App\Models\User;
use App\Service\Auth\AccountPhone;
use App\Service\Admin\AdminAuditLogger;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\Admin\GrantDuration;
use App\Service\Admin\PaddleSubscriptionDiscountService;
use App\Service\Billing\BillingSource;
use App\Service\Billing\TrialHistory;
use App\Service\UserActionService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class AdminController extends Controller
{
    public const ADMIN_LOG_PREFIX = '[admin_action] ';

    public function __construct()
    {
        $this->middleware('moderator');
    }

    public function createTemplate(Request $request)
    {
        $request->validate([
            'template_prompt' => 'required|string|max:4000'
        ]);

        $job = new GenerateTemplateJob($request->template_prompt);
        $job->handle();

        return $this->success([
            'template_slug' => $job->generatedTemplate?->slug ?? null
        ]);
    }

    public function fetchUser($identifier)
    {
        $user = null;
        if (is_numeric($identifier)) {
            $user = User::find($identifier);
        } elseif (filter_var($identifier, FILTER_VALIDATE_EMAIL)) {
            $user = User::whereEmail($identifier)->first();
        } else {
            // Find by form slug
            $form = Form::whereSlug($identifier)->first();
            if ($form) {
                $user = $form->creator;
            }
        }

        // A full mobile number, in any of the ways people write one ("052-123-4567",
        // "+972521234567"). An all-digit local number is tried only after the id
        // lookup missed, so an id keeps meaning an id.
        if (!$user && is_string($identifier) && ($phone = AccountPhone::parse($identifier)) !== null) {
            $user = User::query()->where('phone', $phone->e164)->first();
        }

        if (!$user) {
            return $this->error([
                // Machine-readable reason alongside the human message, so the
                // support UI can tell "no such account" (a normal outcome worth
                // a calm empty state) apart from "this is an admin account"
                // and from a genuine transport failure. Additive: existing
                // consumers keep reading `message`.
                'reason' => 'not_found',
                'message' => trans('messages.admin.user_not_found')
            ]);
        } elseif ($user->admin) {
            return $this->error([
                'reason' => 'is_admin',
                'message' => trans('messages.admin.cannot_fetch_admin')
            ]);
        }

        $user->makeVisible(['meta', 'phone']);
        // How the number reads on screen; the raw E.164 is what is copied and dialled.
        $user->phone_display = AccountPhone::fields($user->phone)['phone_display'];

        // Get two-factor authentication status
        $user->two_factor_enabled = $user->hasTwoFactorEnabled();

        $workspaces = $user->workspaces()
            ->withCount('forms')
            ->withPivot('role')
            ->get()
            ->map(function ($workspace) {
                $plan = $workspace->is_trialing ? 'trialing' : $workspace->plan_tier;
                return [
                    'id' => $workspace->id,
                    'name' => $workspace->name,
                    'plan' => $plan,
                    'forms_count' => $workspace->forms_count,
                    // Which seat the user holds here. A support agent needs to
                    // know whether the person on the line can actually change
                    // the thing they are asking about before promising it.
                    'role' => $workspace->pivot?->role,
                ];
            });
        return $this->success([
            'user' => $user,
            'workspaces' => $workspaces,
            // Additive context block. Kept out of `user` so no existing
            // consumer of that payload sees a changed shape.
            'context' => [
                'signup_source' => $user->hear_about_us,
                'plan_tier' => $user->plan_tier,
                'is_subscribed' => $user->is_subscribed,
                'last_seen_at' => $user->last_seen_at?->toIso8601String(),
                'has_customer' => $user->customer !== null,
                'checkout_intent' => $this->recentCheckoutIntent($user),
                // Where the plan comes from (paid, a trial, a staff grant…)
                // and the account's trial, if it ever had one.
                'billing_source' => BillingSource::forUser($user),
                'trial' => TrialHistory::present($user, withForm: true),
            ],
        ]);
    }

    /**
     * How often, in the last 30 days, this user looked at a price or started
     * a checkout. Null when they never did.
     *
     * Shown next to "offer a free plan" because the gifts we have handed out
     * went, more than once, to people who were already on the checkout page:
     * a gift there does not rescue a sale, it replaces one.
     *
     * @return array{count: int, last_at: string}|null
     */
    private function recentCheckoutIntent(User $user): ?array
    {
        $row = \App\Models\AdminAuditLog::query()
            ->where('actor_id', $user->id)
            ->whereIn('action', [
                'pricing.viewed',
                'checkout.viewed',
                'checkout.plan_selected',
                'checkout.open_requested',
                'checkout.opened',
            ])
            ->where('created_at', '>=', now()->subDays(30))
            ->selectRaw('count(*) as aggregate, max(created_at) as last_at')
            ->first();

        if (! $row || (int) $row->aggregate === 0 || $row->last_at === null) {
            return null;
        }

        return [
            'count' => (int) $row->aggregate,
            'last_at' => \Illuminate\Support\Carbon::parse($row->last_at)->toIso8601String(),
        ];
    }

    public function blockUser(UserBlockRequest $request, UserActionService $userActionService)
    {
        $user = User::findOrFail($request->get('user_id'));

        if ($user->admin) {
            AdminAuditLogger::logFailure(
                'user.block',
                targetType: $user,
                summary: 'Refused to block another admin user',
                meta: ['reason' => $request->get('reason')],
            );
            return $this->error([
                'message' => trans('messages.admin.cannot_block_admin')
            ]);
        }

        $user = $userActionService->block(
            $user,
            $request->get('reason'),
            request()->user()->id,
            // Only diverges when the caller asks for it — see UserBlockRequest.
            $request->input('notice') === 'automated'
                ? trans('messages.spam.automated_block_reason', [], 'he')
                : null,
        );

        AdminAuditLogger::log(
            'user.block',
            targetType: $user,
            summary: 'User blocked',
            meta: ['reason' => $request->get('reason')],
        );

        return $this->success([
            "message" => trans('messages.admin.user_blocked'),
            "user" => $user->makeVisible('meta'),
        ]);
    }

    public function unblockUser(UserBlockRequest $request, UserActionService $userActionService)
    {
        $user = User::findOrFail($request->get('user_id'));

        $user = $userActionService->unblock(
            $user,
            $request->get('reason'),
            request()->user()->id
        );

        AdminAuditLogger::log(
            'user.unblock',
            targetType: $user,
            summary: 'User unblocked',
            meta: ['reason' => $request->get('reason')],
        );

        return $this->success([
            "message" => trans('messages.admin.user_unblocked'),
            "user" => $user->makeVisible('meta'),
        ]);
    }

    public function applyDiscount(Request $request, PaddleSubscriptionDiscountService $discounts)
    {
        $validated = $request->validate([
            'user_id' => 'required|integer|exists:users,id',
        ]);
        $user = User::findOrFail($validated['user_id']);

        $discountId = $discounts->configuredDiscountId();
        if (! $discountId) {
            return $this->error([
                'message' => trans('messages.admin.discount_not_configured'),
            ], 501);
        }

        $subscription = $discounts->activePaddleSubscription($user);
        if (! $subscription) {
            return $this->error([
                'message' => trans('messages.admin.discount_requires_subscription'),
            ], 422);
        }

        try {
            $discounts->apply($subscription, $discountId);
        } catch (\Throwable $e) {
            Log::error('Paddle subscription discount failed', [
                'user_id' => $user->id,
                'subscription_id' => $subscription->id,
                'subscription_paddle_id' => $subscription->paddle_id,
                'discount_id' => $discountId,
                'exception' => $e,
            ]);

            return $this->error([
                'message' => trans('messages.admin.discount_apply_failed'),
            ], 502);
        }

        self::log('Apply discount', [
            '_action' => 'subscription.discount_applied',
            'user_id' => $user->id,
            'subscription_id' => $subscription->id,
            'subscription_paddle_id' => $subscription->paddle_id,
            'discount_id' => $discountId,
        ]);

        return $this->success([
            'message' => trans('messages.admin.discount_applied'),
        ]);
    }

    public function extendTrial(Request $request)
    {
        $request->validate([
            'user_id' => 'required',
            'number_of_day' => 'required|numeric|max:14'
        ]);
        $user = User::find($request->get("user_id"));

        // Phase-2 (Paddle): Paddle Billing v2 trial extension is done via
        // PATCH /subscriptions/{id} with a new `next_billed_at`. Stubbed
        // until we have a Paddle-aware test harness for trial state
        // transitions to avoid silently shifting billing dates.
        self::log('extendTrial stubbed under Paddle', [
            'user_id' => $user?->id,
            'nb_days' => $request->get('number_of_day'),
        ]);

        return $this->error([
            "message" => __('messages.admin.billing_not_implemented'),
        ], 501);
    }

    /**
     * Offer a user free access to any paid plan, for any duration.
     *
     * Nothing is granted here: the user is emailed an invitation they have
     * {@see ProGrantOffer::OFFER_VALID_DAYS} days to accept. That deadline is
     * ours, not the moderator's — an invitation that can be accepted weeks
     * later turns into a surprise entitlement long after the conversation that
     * prompted it — so it is not part of the request.
     */
    public function offerPlanSubscription(Request $request, AdminSubscriptionService $subscriptionService)
    {
        $validated = $request->validate([
            'user_id' => 'required|integer|exists:users,id',
            'tier' => ['required', 'string', Rule::in(\App\Service\BillingHelper::grantableTiers())],
            'duration_amount' => 'required|integer|min:1',
            'duration_unit' => ['required', 'string', Rule::in(GrantDuration::units())],
        ]);

        $user = User::findOrFail($validated['user_id']);

        if ($user->admin) {
            return $this->error([
                'message' => trans('messages.admin.cannot_grant_plan_admin'),
            ], 400);
        }

        $tier = $validated['tier'];

        // Range-checked here rather than in the rules because the ceiling
        // depends on the unit (365 days, 52 weeks, 24 months) and a single
        // `max:` cannot express that.
        try {
            $duration = GrantDuration::make(
                (int) $validated['duration_amount'],
                $validated['duration_unit'],
            );
        } catch (\InvalidArgumentException $e) {
            return $this->error([
                'message' => trans('messages.admin.grant_duration_too_long', [
                    'max' => GrantDuration::maxAmount($validated['duration_unit']),
                    'unit' => trans_choice(
                        'messages.plan_grant.duration.' . $validated['duration_unit'],
                        GrantDuration::maxAmount($validated['duration_unit']),
                        ['count' => GrantDuration::maxAmount($validated['duration_unit'])],
                    ),
                ]),
            ], 422);
        }

        $offer = $subscriptionService->createOffer($user, $tier, $duration, $request->user());

        $planName = \App\Service\Plans\PlanPolicy::tierLabel($tier);
        $durationLabel = $duration->label();

        $acceptUrl = front_url('/pro-offer/' . $offer->token);
        Mail::to($user)->send(new ProGrantOfferEmail($user, $offer, $acceptUrl));

        AdminAuditLogger::log(
            'user.offer_plan',
            targetType: $user,
            summary: 'Offered a free plan subscription',
            meta: [
                'tier' => $tier,
                'plan_name' => $planName,
                'duration_amount' => $duration->amount,
                'duration_unit' => $duration->unit,
                // Pluralised here so the audit trail can render the sentence
                // without re-deriving the moderator's original wording.
                'duration_label' => $durationLabel,
                'days' => $offer->number_of_days,
                'offer_expires_at' => $offer->offer_expires_at?->toIso8601String(),
                'offer_id' => $offer->id,
            ],
        );

        return $this->success([
            'message' => trans('messages.admin.plan_offer_sent', [
                'plan' => $planName,
                'duration' => $durationLabel,
                'date' => $offer->offer_expires_at?->isoFormat('LL'),
            ]),
            'user' => $user->makeVisible('meta'),
            'offer' => [
                'id' => $offer->id,
                'tier' => $offer->tier,
                'duration_amount' => $offer->duration_amount,
                'duration_unit' => $offer->duration_unit,
                'offer_expires_at' => $offer->offer_expires_at?->toIso8601String(),
            ],
        ]);
    }

    /**
     * Self-service plan switch for admins (testing only).
     *
     * Lets an authenticated admin move their own account to any tier on demand
     * so plan-gated behaviour can be exercised on a real account without going
     * through Paddle. A paid tier creates (or re-stamps) a single manual grant;
     * `free` revokes any manual grant. Genuine Paddle subscriptions, lifetime
     * licenses and enterprise contracts are never touched, so an admin entitled
     * through a real subscription keeps it.
     *
     * Admins only — moderators must not be able to alter billing entitlement.
     */
    public function setSelfPlanTier(Request $request, AdminSubscriptionService $subscriptionService)
    {
        $grantableTiers = \App\Service\BillingHelper::grantableTiers();

        $request->validate([
            'tier' => [
                'required',
                'string',
                Rule::in(array_merge([\App\Service\Plans\PlanPolicy::TIER_FREE], $grantableTiers)),
            ],
        ]);

        $user = $request->user();

        if (!$user->admin) {
            return $this->error([
                'message' => trans('messages.middleware.forbidden'),
            ], 403);
        }

        $tier = $request->get('tier');

        if ($tier === \App\Service\Plans\PlanPolicy::TIER_FREE) {
            $subscriptionService->revokeManualGrants($user);
        } else {
            // Long grant so the testing session isn't interrupted; grantTier()
            // is idempotent (re-stamps an existing manual grant, never stacks).
            $subscriptionService->grantTier($user, $tier, 365);
        }

        $user->flushCache();
        $fresh = $user->fresh();

        AdminAuditLogger::log(
            'user.self_plan_tier',
            targetType: $user,
            summary: 'Self-switched plan tier (testing)',
            meta: [
                'requested_tier' => $tier,
                'resolved_plan_tier' => $fresh->plan_tier,
            ],
        );

        return $this->success([
            'message' => trans('messages.admin.self_plan_tier_updated', ['tier' => $fresh->plan_tier]),
            'plan_tier' => $fresh->plan_tier,
            'is_pro' => $fresh->is_pro,
        ]);
    }

    public function cancelSubscription(Request $request)
    {
        $request->validate([
            'user_id' => 'required|integer|exists:users,id',
            'subscription_id' => 'required|integer',
            'cancellation_reason' => 'required|string|max:1000'
        ]);
        $user = User::findOrFail($request->get("user_id"));
        $subscription = $user->subscriptions()->find($request->get("subscription_id"));

        if (! $subscription) {
            return $this->error([
                "message" => trans('messages.admin.subscription_not_found')
            ], 404);
        }

        if ($subscription && !in_array($subscription->status, ['active', 'trialing'])) {
            return $this->error([
                "message" => trans('messages.admin.subscription_not_active')
            ]);
        }

        // Cancel the subscription (Cashier-Paddle: POST /subscriptions/{id}/cancel
        // with effective_from=next_billing_period)
        try {
            $subscription->cancel();
        } catch (\Exception $e) {
            Log::error('Paddle subscription cancellation failed', [
                'user_id' => $user->id,
                'subscription_id' => $subscription->id,
                'subscription_paddle_id' => $subscription->paddle_id,
                'exception' => $e,
            ]);

            return $this->error([
                "message" => trans('messages.admin.subscription_cancel_failed')
            ], 502);
        }

        self::log('Cancel Subscription', [
            'user_id' => $user->id,
            'cancel_reason' => $request->get('cancellation_reason'),
            'subcription_id' => $subscription->id,
            'subscription_paddle_id' => $subscription->paddle_id,
        ]);

        return $this->success([
            "message" => trans('messages.admin.subscription_cancelled')
        ]);
    }

    public function sendPasswordResetEmail(Request $request)
    {
        $user = User::findOrFail($request->user_id);

        $status = Password::sendResetLink(['email' => $user->email]);

        if ($status !== Password::RESET_LINK_SENT) {
            return $this->error([
                'message' => trans('messages.admin.reset_email_failed')
            ]);
        }

        self::log('Sent password reset email', [
            'user_id' => $user->id,
        ]);

        return $this->success([
            'message' => trans('messages.admin.reset_email_sent')
        ]);
    }

    public function sendVerificationEmail(Request $request)
    {
        $validated = $request->validate([
            'user_id' => ['required', 'integer', 'exists:users,id'],
        ]);

        $user = User::findOrFail($validated['user_id']);

        if ($user->hasVerifiedEmail()) {
            return $this->error([
                'message' => trans('messages.admin.verification_email_already_verified'),
            ], 422);
        }

        $user->sendEmailVerificationNotification(\App\Service\Auth\EmailVerificationSender::SOURCE_ADMIN);

        AdminAuditLogger::log(
            'user.verification_email_sent',
            targetType: $user,
            summary: 'Verification email resent',
        );

        return $this->success([
            'message' => trans('messages.admin.verification_email_sent'),
        ]);
    }

    public function refundPayment(Request $request)
    {
        $request->validate([
            'user_id' => 'required',
            'invoice_id' => 'required',
            'refund_reason' => 'required'
        ]);

        $user = User::findOrFail($request->get('user_id'));

        // Phase-2 (Paddle): Refunds are issued via Paddle's Adjustments API
        // (POST /adjustments) referencing a transaction id and item ids.
        // Implementation needs:
        //   - Reverse-lookup the Paddle transaction by the local invoice id
        //   - Build a per-item adjustment payload
        //   - Surface partial-refund vs full-refund choice in moderator UI
        // Stubbed until that flow is end-to-end tested in sandbox.
        self::log('refundPayment stubbed under Paddle', [
            'user_id' => $user->id,
            'invoice_id' => $request->get('invoice_id'),
            'refund_reason' => $request->get('refund_reason'),
        ]);

        return $this->error([
            'message' => __('messages.admin.billing_not_implemented'),
        ], 501);
    }

    public function disableTwoFactorAuthentication(Request $request)
    {
        $request->validate([
            'user_id' => 'required',
            'reason' => 'required'
        ]);

        $user = User::findOrFail($request->get('user_id'));

        if ($user->admin) {
            return $this->error([
                'message' => trans('messages.admin.cannot_disable_2fa_admin')
            ], 400);
        }

        if (!$user->hasTwoFactorEnabled()) {
            return $this->error([
                'message' => trans('messages.settings_2fa.not_enabled')
            ]);
        }

        // Disable 2FA
        $user->disableTwoFactorAuth();

        self::log('Disable Two-Factor Authentication ', [
            'user_id' => $user->id,
            'user_email' => $user->email,
            'reason' => $request->get('reason')
        ]);

        $user->two_factor_enabled = false;

        return $this->success([
            'message' => trans('messages.admin.2fa_disabled'),
            'user' => $user->makeVisible('meta')
        ]);
    }

    public function clearUserCache(Request $request)
    {
        $request->validate([
            'user_id' => 'required|integer|exists:users,id'
        ]);

        $user = User::findOrFail($request->get('user_id'));
        $user->flushCache();

        self::log('Clear user cache', [
            'user_id' => $user->id,
        ]);

        return $this->success([
            'message' => trans('messages.admin.cache_cleared'),
        ]);
    }

    /**
     * Emit a Slack admin alert + persistent audit log row for the given
     * admin/moderator action. Callers may pass `_action` inside `$data`
     * to set an explicit dotted audit slug (e.g. `subscription.cancel`);
     * otherwise we derive it from the $message string. The audit write
     * is wrapped by {@see AdminAuditLogger} and never raises.
     */
    public static function log($message, $data = [])
    {
        $moderator = request()->user();

        // Always include moderator information
        $baseData = [
            'moderator' => $moderator->email . ' (' . $moderator->id . ')',
        ];

        // Add action button for admin panel if user_id or target_id is present
        if (isset($data['user_id'])) {
            $baseData['actions'] = [
                trans('messages.admin.open_admin_action') => front_url('/admin/lookup?user_id=' . $data['user_id'])
            ];
        } elseif (isset($data['target_id'])) {
            $baseData['actions'] = [
                trans('messages.admin.open_admin_action') => front_url('/admin/lookup?user_id=' . $data['target_id'])
            ];
        }

        // Merge with provided data (provided data takes precedence)
        $logData = array_merge($baseData, $data);

        Log::warning(self::ADMIN_LOG_PREFIX . $message, $data);
        Log::channel('slack_admin')->warning($message, $logData);

        // Persistent audit log. Strip the optional `_action` marker so it
        // doesn't leak into the stored meta payload twice.
        $explicitAction = $data['_action'] ?? null;
        $auditMeta = $data;
        unset($auditMeta['_action']);

        $action = $explicitAction
            ?: Str::slug(trim((string) $message), '.');
        if ($action === '') {
            $action = 'admin.action';
        }

        $targetType = null;
        $targetId = null;
        if (isset($data['user_id'])) {
            $targetType = User::class;
            $targetId = (string) $data['user_id'];
        } elseif (isset($data['target_id'])) {
            $targetType = User::class;
            $targetId = (string) $data['target_id'];
        }

        AdminAuditLogger::log(
            $action,
            targetType: $targetType,
            targetId: $targetId,
            summary: (string) $message,
            meta: $auditMeta,
        );
    }
}
