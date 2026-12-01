<?php

namespace App\Http\Controllers;

use App\Http\Requests\Subscriptions\UpdateBillingDetailsRequest;
use App\Models\Billing\Subscription;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\Billing\CustomerBillingService;
use App\Service\Billing\PaddleFailureReporter;
use App\Service\BillingHelper;
use App\Service\PaddleCheckoutContext;
use App\Service\Plans\PlanPolicy;
use App\Service\UserHelper;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Laravel\Paddle\Cashier;
use Laravel\Paddle\Exceptions\PaddleException;

class SubscriptionController extends Controller
{
    public const SUBSCRIPTION_PLANS = ['monthly', 'yearly'];

    /**
     * Analytics-only attribution for a checkout. These values are echoed into
     * Paddle `custom_data` and the Meta Conversions payload, so the allow-list
     * exists to keep unbounded client strings out of those systems — it is not
     * a security or billing control.
     *
     * Anything unrecognized is therefore coerced to the default rather than
     * rejected (see {@see self::normalizeAttribution}). Hard-failing here once
     * cost us every upgrade from Settings -> Billing and the homepage pricing
     * cards: both surfaces were added front-end side after this list was
     * frozen, and the resulting 422 is classified as non-retryable by the
     * checkout page, so users hit a terminal "contact support" screen. Losing
     * an attribution label is a reporting inconvenience; blocking the payment
     * is lost revenue.
     *
     * Keep in sync with the front-end producers: `components/pricing/Tiers.vue`,
     * `components/users/settings/Billing.vue`,
     * `components/pages/pricing/PricingTable.vue`,
     * `composables/usePlanLimitUpgrade.js`, `lib/auth/post-auth-destination.js`
     * and `pages/discount-request.vue`.
     */
    public const CHECKOUT_SOURCE_SURFACES = [
        'pricing_page',
        'upgrade_modal',
        'plan_limit',
        'billing_settings',
        'home_pricing',
        'email',
        'discount_request',
    ];

    public const CHECKOUT_GATES = [
        'pricing_page_cta',
        'subscription_modal',
        'plan_limit',
        'billing_settings',
        'home_pricing_cta',
        'signer_blocked_email',
        'quota_warning_email',
        'quota_exhausted_email',
        'trial_email',
        'trial_midpoint_email',
        'trial_last_day_email',
        'uploads_unavailable_email',
        'storage_blocked_email',
        'storage_warning_email',
        'storage_exhausted_email',
        'discount_approved_email',
        'discount_request_cta',
    ];

    public const DEFAULT_CHECKOUT_SOURCE_SURFACE = 'upgrade_modal';

    public const DEFAULT_CHECKOUT_GATE = 'subscription_modal';

    /**
     * Self-serve paid plan families, each mapping 1:1 to a Paddle product in
     * config/pricing.php. The top "Unlimited" tier is contact-sales and has no
     * self-serve checkout. The {subscription} route param is constrained to
     * these keys.
     */
    public const PLAN_FAMILIES = ['lite', 'basic', 'pro'];

    /**
     * Back-compat alias for the canonical paid family (was the single Stripe/
     * Paddle "default" plan). Retained for older tests/integrations.
     */
    public const PRO_SUBSCRIPTION_NAME = 'pro';

    /**
     * Checkout bootstraps one account may start per minute. A bootstrap can
     * call Paddle (a customer, a discounted transaction), and every Formy
     * checkout shares one Paddle API rate limit; the per-checkout lock only
     * stops parallel calls, so this caps a loop of sequential ones.
     */
    public const CHECKOUT_BOOTSTRAPS_PER_MINUTE = 10;

    public const SUBSCRIPTION_NAMES = self::PLAN_FAMILIES;

    public function paddleConfig()
    {
        return $this->success([
            'client_side_token' => config('cashier.client_side_token'),
            'environment' => config('cashier.sandbox') ? 'sandbox' : 'production',
        ]);
    }

    /**
     * Return trusted inputs for Paddle.js to create a web-origin checkout.
     * Web-origin transactions are eligible for Paddle's native abandoned
     * checkout recovery; API-created transactions are not.
     */
    public function checkoutBootstrap(
        Request $request,
        string $pricing,
        string $plan,
        \App\Service\Marketing\MetaConversions $metaConversions,
    ) {
        // NOTE: no `$this->middleware('not-subscribed')` here. Laravel resolves
        // the middleware pipeline before the action runs, so registering it
        // from inside the action is a silent no-op. The explicit
        // already-active / past-due guards below ARE the enforcement — do not
        // remove them as "redundant".
        $attribution = $request->validate([
            'source_surface' => ['nullable', 'string', 'max:64'],
            'gate' => ['nullable', 'string', 'max:64'],
            // The partner link kept in the buyer's tab, for a partner's member
            // discount (PartnerDiscounts). Anything else is ignored.
            'ref' => ['nullable', 'string', 'max:128'],
        ]);

        $user = Auth::user();
        $throttleKey = "subscription_checkout_bootstrap:{$user->id}";
        if (RateLimiter::tooManyAttempts($throttleKey, self::CHECKOUT_BOOTSTRAPS_PER_MINUTE)) {
            return $this->error([
                'message' => trans('messages.subscription.checkout_too_many_attempts'),
            ], 429)->header('Retry-After', (string) RateLimiter::availableIn($throttleKey));
        }
        RateLimiter::hit($throttleKey, 60);

        $lockKey = "subscription_checkout:{$user->id}:{$pricing}";
        $checkoutLock = Cache::lock($lockKey, 15);

        if (!$checkoutLock->get()) {
            return $this->error([
                'message' => trans('messages.subscription.checkout_in_progress'),
            ], 429);
        }

        try {
            // No active paid subscription. A staff gift or the signature-form
            // trial does not count: those users must be able to buy before
            // the free access runs out.
            if ($user->hasActivePaidDefaultSubscription()) {
                return $this->error([
                    'message' => trans('messages.subscription.already_active'),
                ]);
            }

            // No past_due subscription (Paddle equivalent: status === 'past_due')
            if ($user->subscriptions()->where('status', 'past_due')->exists()) {
                return $this->error([
                    'message' => trans('messages.subscription.past_due'),
                ]);
            }

            $priceId = BillingHelper::priceId($pricing, $plan);
            if (!$priceId) {
                // Misconfiguration (missing Paddle price id for a plan we still
                // advertise): the customer can never complete this checkout by
                // retrying, so say so plainly and alert us instead of showing
                // the "retry in a few seconds" message. Logged at error level so
                // the `sentry` stack channel raises it as an issue.
                Log::error('Checkout blocked: no Paddle price configured for plan', [
                    'plan_family' => $pricing,
                    'interval' => $plan,
                    'environment' => app()->environment(),
                    'user_id' => $user->id,
                ]);

                return $this->error([
                    'message' => trans('messages.subscription.plan_unavailable'),
                ], 422);
            }

            // Ensure a Paddle customer exists so the Transaction can be tied to it.
            // Paddle can reject this (credential scope, or an outage), and this is
            // the checkout path: an unhandled failure here means a paying customer
            // gets a 500 on the one page where they are trying to give us money.
            // Same treatment as the billing portal and invoice paths below.
            //
            // The LogicException is not a Paddle failure but Cashier refusing to
            // re-link a Paddle customer whose id is already in our `customers`
            // table. resolvePaddleCustomer() adopts that orphan; anything it
            // cannot recover from still lands here.
            try {
                $this->resolvePaddleCustomer($user);
            } catch (PaddleException|ConnectionException|\LogicException $exception) {
                PaddleFailureReporter::report($exception, 'checkout.create_customer', [
                    'user_id' => $user->id,
                    'plan' => $plan,
                    'pricing' => $pricing,
                ]);

                return $this->error([
                    'message' => trans('messages.subscription.checkout_unavailable'),
                ], 502);
            }

            $sourceSurface = self::normalizeAttribution(
                $attribution['source_surface'] ?? null,
                self::CHECKOUT_SOURCE_SURFACES,
                self::DEFAULT_CHECKOUT_SOURCE_SURFACE,
            );
            $gate = self::normalizeAttribution(
                $attribution['gate'] ?? null,
                self::CHECKOUT_GATES,
                self::DEFAULT_CHECKOUT_GATE,
            );
            // A first-time buyer opens the checkout on the plan's trial copy:
            // same product and amount, nothing charged for the first days.
            $trialPriceId = app(\App\Service\Billing\PaddleTrialOffer::class)->priceFor($user, $pricing, $plan);
            $trialDays = $trialPriceId !== null ? \App\Service\Billing\PaddleTrialOffer::days() : null;

            // An approved nonprofit or student pays half from the first charge
            // (from the first charge after the trial, when there is one).
            $discount = app(\App\Service\Billing\DiscountEligibility::class)->checkoutDiscountFor($user);
            // Otherwise a partner's member discount, for the partner the
            // account is credited to. The nonprofit discount wins: it is
            // larger and lasts, and Paddle takes one discount per transaction.
            $partnerDiscount = $discount === null
                ? app(\App\Service\Partners\PartnerDiscounts::class)->checkoutDiscountFor($user, $plan, $attribution['ref'] ?? null)
                : null;

            $marketingConsent = $metaConversions->requestAllowsMarketing($request) ? 'granted' : 'denied';
            $customData = array_filter([
                'app' => 'formy',
                'user_id' => (string) $user->id,
                'subscription_type' => 'default',
                'plan_family' => $pricing,
                'plan' => $plan,
                'source_surface' => $sourceSurface,
                'gate' => $gate,
                'checkout_variant' => 'one-page',
                'marketing_consent' => $marketingConsent,
                'trial_days' => $trialDays !== null ? (string) $trialDays : null,
                'eligibility_discount' => $discount['kind'] ?? null,
                'partner_discount' => $partnerDiscount['partner_code'] ?? null,
            ], fn ($value) => $value !== null);
            $transactionDiscountId = $discount['id'] ?? $partnerDiscount['id'] ?? null;
            $discountPercent = $discount['percent'] ?? $partnerDiscount['percent'] ?? null;

            // The discount travels on a transaction created here, never as an
            // id handed to the browser: a checkout-enabled discount id can be
            // redeemed by anyone who reads it, while one on a transaction
            // only ever discounts that transaction. The trade is that Paddle
            // sends no abandoned-checkout emails for API-created transactions.
            $transactionId = null;
            if ($transactionDiscountId !== null) {
                try {
                    $transactionId = $this->createDiscountedTransaction(
                        $user,
                        $trialPriceId ?? $priceId,
                        $transactionDiscountId,
                        $customData,
                    );
                } catch (PaddleException|ConnectionException|\RuntimeException $exception) {
                    // Never fall back to the full price silently: the person
                    // was told the discounted price before checkout.
                    PaddleFailureReporter::report($exception, 'checkout.create_discounted_transaction', [
                        'user_id' => $user->id,
                        'plan' => $plan,
                        'pricing' => $pricing,
                        'discount' => $discount !== null ? 'eligibility' : ($partnerDiscount['partner_code'] ?? null),
                    ]);

                    return $this->error([
                        'message' => trans('messages.subscription.checkout_unavailable'),
                    ], 502);
                }
            }

            $marketingEventId = \App\Service\Marketing\MetaConversions::checkoutEventId((string) Str::uuid());
            $metaConversions->recordInitiateCheckout(
                $user,
                $request,
                $pricing,
                $plan,
                $marketingEventId,
                $sourceSurface,
                $gate,
                $discountPercent,
            );

            return $this->success([
                'client_side_token' => config('cashier.client_side_token'),
                'environment' => config('cashier.sandbox') ? 'sandbox' : 'production',
                'price_id' => $trialPriceId ?? $priceId,
                'customer_id' => $user->customer->paddle_id,
                'trial' => $trialDays !== null ? ['days' => $trialDays] : null,
                'custom_data' => $customData,
                // Present only for a discounted checkout, which the client opens
                // by transaction. The discount id itself is never sent.
                'transaction_id' => $transactionId,
                'discount' => match (true) {
                    $discount !== null => ['percent' => $discount['percent'], 'kind' => $discount['kind']],
                    // `payments`: how many charges the partner discount covers.
                    $partnerDiscount !== null => [
                        'percent' => $partnerDiscount['percent'],
                        'kind' => 'partner',
                        'payments' => $partnerDiscount['payments'],
                        'interval' => $partnerDiscount['interval'],
                        'partner' => [
                            'code' => $partnerDiscount['partner_code'],
                            'name' => $partnerDiscount['name'],
                        ],
                    ],
                    default => null,
                },
                'marketing_event' => [
                    'name' => \App\Service\Marketing\MetaConversions::INITIATE_CHECKOUT,
                    'id' => $marketingEventId,
                    'data' => [
                        'content_name' => ucfirst($pricing) . ' subscription',
                        'content_category' => 'subscription',
                        'content_ids' => [$pricing],
                        'currency' => strtoupper((string) config('plans.currency', 'ILS')),
                        'value' => \App\Service\Marketing\MetaConversions::planValue($pricing, $plan, $discountPercent),
                        'plan_family' => $pricing,
                        'billing_interval' => $plan,
                        'source_surface' => $sourceSurface,
                        'gate' => $gate,
                    ],
                ],
            ]);
        } finally {
            $checkoutLock->release();
        }
    }

    /**
     * The partner member discount this account's first checkout would open
     * with, for the plan modal to say before checkout. `ref` is the partner
     * link kept in the tab. Null when none applies; never a discount id.
     */
    public function partnerOffer(Request $request, \App\Service\Partners\PartnerDiscounts $partnerDiscounts)
    {
        $validated = $request->validate([
            'ref' => ['nullable', 'string', 'max:128'],
        ]);
        $user = Auth::user();
        $offer = $user->hasActivePaidDefaultSubscription()
            ? null
            : $partnerDiscounts->offerFor($user, $validated['ref'] ?? null);

        return $this->success(['offer' => $offer]);
    }

    /**
     * Create the Paddle transaction a discounted checkout (an approved
     * nonprofit or student, or a partner's member discount) opens on, with
     * the discount already applied, and return its id.
     *
     * `checkout.url` is set here for the same reason the webhook claims it on
     * every Formy transaction (see Webhook\PaddleController::claimCheckoutUrl):
     * Formy shares its Paddle account, and the account-wide default link is
     * not ours.
     *
     * @param  array<string, string>  $customData
     */
    private function createDiscountedTransaction(User $user, string $priceId, string $discountId, array $customData): string
    {
        $response = Cashier::api('POST', 'transactions', [
            'items' => [['price_id' => $priceId, 'quantity' => 1]],
            'customer_id' => $user->customer->paddle_id,
            'discount_id' => $discountId,
            'collection_mode' => 'automatic',
            'custom_data' => $customData,
            'checkout' => [
                'url' => rtrim((string) (config('app.front_url') ?: config('app.url')), '/') . '/redirect/checkout',
            ],
        ]);

        // Cashier only throws on a JSON error body; a gateway page in front of
        // the API would otherwise read as success.
        if ($response->failed()) {
            throw new \RuntimeException("Paddle refused the discounted transaction with HTTP {$response->status()}.");
        }

        $transactionId = $response->json('data.id');
        if (! is_string($transactionId) || ! preg_match('/^txn_[a-z0-9]{26}$/', $transactionId)) {
            throw new \RuntimeException('Paddle returned no transaction id for the discounted checkout.');
        }

        return $transactionId;
    }

    /**
     * Reduce a client-supplied attribution label to a known value.
     *
     * Unknown labels are silently replaced with the default rather than
     * rejected: the allow-list only exists to keep arbitrary strings out of
     * Paddle `custom_data` and the Meta payload, and no analytics label is
     * worth failing a payment over.
     */
    private static function normalizeAttribution(?string $value, array $allowed, string $default): string
    {
        return in_array($value, $allowed, true) ? $value : $default;
    }

    /**
     * Resolve (or create) the Paddle customer backing a checkout.
     *
     * Formy shares its Paddle account with other products, so
     * {@see \Laravel\Paddle\Concerns\ManagesCustomer::createAsCustomer()} often
     * resolves an *existing* Paddle customer by email rather than creating one.
     * When that Paddle id is already stored locally against another billable
     * row (a stale/duplicate record from an earlier signup), Cashier throws a
     * plain `LogicException` — not a `PaddleException` — and every checkout
     * attempt by that user fails permanently, with no self-serve way out.
     *
     * We recover by adopting the orphaned customer row instead of letting the
     * user hit an unrecoverable error. A row still owned by a *live* billable
     * is never stolen: that case rethrows for a human to look at.
     */
    private function resolvePaddleCustomer(User $user)
    {
        if ($user->customer) {
            return $user->customer;
        }

        try {
            $customer = $user->createAsCustomer([
                'name' => $user->name ?? '',
                'email' => $user->email,
            ]);
            $user->refresh();

            return $customer;
        } catch (\LogicException $exception) {
            $customer = $this->adoptOrphanedPaddleCustomer($user, $exception);
            $user->refresh();

            return $customer;
        }
    }

    /**
     * Re-attach a locally-stored Paddle customer row to $user when the billable
     * that owns it no longer exists. Rethrows when the row is still claimed.
     */
    private function adoptOrphanedPaddleCustomer(User $user, \LogicException $exception)
    {
        if (!preg_match('/\[([^\]]+)\]/', $exception->getMessage(), $matches)) {
            throw $exception;
        }

        $customer = Cashier::$customerModel::where('paddle_id', $matches[1])->first();
        if (!$customer) {
            throw $exception;
        }

        $customer->forceFill([
            'billable_id' => $user->getKey(),
            'billable_type' => $user->getMorphClass(),
            'email' => $user->email,
        ]);
        $customer = app(\App\Service\Plans\NativeEntitlementChanges::class)->forModel($customer, function () use ($customer, $user, $exception) {
            $current = Cashier::$customerModel::whereKey($customer->id)->lockForUpdate()->firstOrFail();
            $ownedByUser = $current->billable_type === $user->getMorphClass()
                && (string) $current->billable_id === (string) $user->getKey();
            if ($current->billable()->exists() && ! $ownedByUser) {
                throw $exception;
            }
            $current->forceFill([
                'billable_id' => $user->getKey(),
                'billable_type' => $user->getMorphClass(),
                'email' => $user->email,
            ])->save();

            return $current;
        });

        Log::warning('Adopted orphaned Paddle customer record for checkout', [
            'user_id' => $user->id,
            'paddle_id' => $customer->paddle_id,
        ]);

        return $customer;
    }

    /**
     * Verify a Paddle recovery transaction before exposing checkout config.
     * Formy shares its Paddle account with other products, so the transaction
     * must be both Formy-branded and owned by the signed-in Paddle customer.
     */
    public function checkoutRecoveryBootstrap(Request $request, PaddleCheckoutContext $checkoutContext)
    {
        $validated = $request->validate([
            'transaction_id' => ['required', 'string', 'regex:/^txn_[a-z0-9]{26}$/'],
        ]);
        $transactionId = $validated['transaction_id'];

        $user = Auth::user();

        try {
            $context = $checkoutContext->resolve($user, $transactionId);
        } catch (PaddleException|ConnectionException $exception) {
            // The customer deliberately gets a generic answer here (never leak
            // whether a transaction exists), but we still need to see it.
            PaddleFailureReporter::report($exception, 'checkout.recovery_lookup', [
                'user_id' => $user->id,
            ]);

            return $this->invalidCheckoutRecovery();
        }

        if ($context === null) {
            return $this->invalidCheckoutRecovery();
        }
        if (($context['flow'] ?? null) === 'new_subscription_recovery'
            && ($user->hasActivePaidDefaultSubscription()
                || $user->subscriptions()->where('status', 'past_due')->exists())) {
            return $this->invalidCheckoutRecovery();
        }

        return $this->success([
            'client_side_token' => config('cashier.client_side_token'),
            'environment' => config('cashier.sandbox') ? 'sandbox' : 'production',
            ...$context,
        ]);
    }

    private function invalidCheckoutRecovery()
    {
        return $this->error([
            'message' => trans('messages.subscription.invalid_checkout_recovery'),
        ], 404);
    }

    public function getUsersCount()
    {
        // Authentication comes from the `auth.multi` route group in
        // routes/api.php; calling `$this->middleware('auth')` here would be a
        // no-op (the pipeline is already built by the time the action runs).
        return [
            'count' => (new UserHelper(Auth::user()))->getActiveMembersCount() - 1,
        ];
    }

    public function billingOverview(CustomerBillingService $billing)
    {
        return $this->success($billing->overview(Auth::user()));
    }

    /**
     * Update the Paddle customer's name & email (used by the SPA's billing
     * settings page before checkout, when we want the invoice to show the
     * customer's preferred billing identity).
     */
    public function updateBillingDetails(UpdateBillingDetailsRequest $request)
    {
        $user = Auth::user();

        // Both branches talk to Paddle, and neither was guarded: a provider
        // failure here 500'd the billing settings page. Same failure mode as
        // checkoutBootstrap above.
        try {
            if (!$user->customer) {
                $user->createAsCustomer([
                    'name' => $request->name,
                    'email' => $request->email,
                ]);
            } else {
                // Paddle: PATCH /customers/{id}
                Cashier::api('PATCH', 'customers/' . $user->customer->paddle_id, [
                    'name' => $request->name,
                    'email' => $request->email,
                ]);
                $user->customer->update([
                    'name' => $request->name,
                    'email' => $request->email,
                ]);
            }
        } catch (PaddleException|ConnectionException $exception) {
            PaddleFailureReporter::report($exception, 'billing.update_customer_details', [
                'user_id' => $user->id,
                'has_customer' => (bool) $user->customer,
            ]);

            return $this->error([
                'message' => trans('messages.subscription.details_save_unavailable'),
            ], 502);
        }

        return $this->success([
            'message' => trans('messages.subscription.details_saved'),
        ]);
    }

    /**
     * Backwards-compatible alias for the old Stripe-named endpoint. Routes
     * still hit /update-customer-details; controller method name updated.
     */
    public function updateStripeDetails(UpdateBillingDetailsRequest $request)
    {
        return $this->updateBillingDetails($request);
    }

    /**
     * Statuses whose subscriptions are still worth deep-linking into the
     * Paddle portal. Deliberately wider than activeDefaultSubscription():
     * `past_due` and `paused` subscribers are precisely the people who need
     * to reach the portal to update a card or cancel, so gating them out
     * leaves them with no self-serve exit at all.
     *
     * Ordered by preference — the first matching subscription wins.
     */
    private const PORTAL_SUBSCRIPTION_STATUSES = ['active', 'trialing', 'past_due', 'paused'];

    public function billingPortal(Request $request)
    {
        $user = Auth::user();
        if (!$user->customer) {
            return $this->error([
                'message' => trans('messages.subscription.subscribe_first_for_billing'),
            ]);
        }

        // A subscription is optional: Paddle returns a working portal session
        // (with `urls.general.overview`, from which a customer can view
        // invoices and cancel) even with no `subscription_ids`. Passing one
        // just yields richer per-subscription deep links.
        $subscription = $this->portalSubscription($user);

        // The payment-method page is the one action that fixes a failed
        // renewal, so a past_due customer lands on it straight away. Paddle's
        // overview would make them find it themselves, in English.
        $preferPaymentMethod = $request->query('intent') === \App\Service\Billing\PaymentMethodUpdateLink::INTENT
            || $subscription?->status === 'past_due';

        $response = $this->createPortalSession($user, $subscription?->paddle_id);
        if ($response === null && $subscription !== null) {
            // Paddle rejected the deep link (e.g. the subscription is no
            // longer one it will link to). Never strand the customer: retry
            // for the general portal, which still exposes cancellation.
            $response = $this->createPortalSession($user, null);
            $subscription = null;
        }

        if ($response === null) {
            return $this->error([
                'message' => trans('messages.subscription.billing_portal_unavailable'),
            ], 502);
        }

        $portalUrl = $this->resolvePortalUrl($response, $subscription?->paddle_id, $preferPaymentMethod);

        if (!$portalUrl) {
            Log::error('Paddle billing portal session returned no usable URL', [
                'user_id' => $user->id,
                'paddle_customer_id' => $user->customer->paddle_id,
            ]);

            return $this->error([
                'message' => trans('messages.subscription.billing_portal_unavailable'),
            ], 502);
        }

        return $this->success([
            'portal_url' => $portalUrl,
        ]);
    }

    public function transactionInvoice(string $transaction)
    {
        $user = Auth::user();
        $billingTransaction = $user->transactions()
            ->where('paddle_id', $transaction)
            ->firstOrFail();

        if (!$billingTransaction->invoice_number) {
            return $this->error([
                'message' => trans('messages.subscription.invoice_not_available'),
            ], 422);
        }

        try {
            $invoiceUrl = $billingTransaction->invoicePdf();
        } catch (PaddleException|ConnectionException $exception) {
            PaddleFailureReporter::report($exception, 'billing.invoice_url', [
                'user_id' => Auth::id(),
                'transaction_id' => $billingTransaction->paddle_id,
            ]);
            Log::warning('Paddle invoice URL request failed', [
                'user_id' => $user->id,
                'transaction_id' => $billingTransaction->paddle_id,
                'exception' => $exception::class,
            ]);

            return $this->error([
                'message' => trans('messages.subscription.invoice_unavailable'),
            ], 502);
        }

        if (!$this->isSafeInvoiceUrl($invoiceUrl)) {
            Log::error('Paddle invoice request returned an invalid URL', [
                'user_id' => $user->id,
                'transaction_id' => $billingTransaction->paddle_id,
            ]);

            return $this->error([
                'message' => trans('messages.subscription.invoice_unavailable'),
            ], 502);
        }

        return $this->success([
            'invoice_url' => $invoiceUrl,
        ]);
    }

    private function isSafeInvoiceUrl(?string $url): bool
    {
        return is_string($url)
            && filter_var($url, FILTER_VALIDATE_URL) !== false
            && parse_url($url, PHP_URL_SCHEME) === 'https';
    }

    /**
     * Pick the subscription to deep-link into the portal. Spans every
     * subscription `type` (a contact-managed `enterprise` subscriber gets the
     * same "manage billing" button in the SPA) and every non-canceled status,
     * preferring healthy subscriptions and then the most recent one.
     */
    private function portalSubscription(User $user): ?Subscription
    {
        $priority = array_flip(self::PORTAL_SUBSCRIPTION_STATUSES);

        return $user->subscriptions()
            ->whereIn('status', self::PORTAL_SUBSCRIPTION_STATUSES)
            // Admin-granted comped plans carry a synthetic `manual_*` paddle_id
            // with no Paddle counterpart; deep-linking one is a guaranteed
            // rejection, so let those users straight through to the general
            // portal instead.
            ->where('paddle_id', 'not like', AdminSubscriptionService::MANUAL_PREFIX . '%')
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->get()
            ->sortBy(fn (Subscription $subscription) => $priority[$subscription->status] ?? PHP_INT_MAX)
            ->first();
    }

    /**
     * Paddle: POST /customers/{id}/portal-sessions. Returns the `data` payload,
     * or null when Paddle is unreachable or rejects the request.
     *
     * Passing `null` (rather than `[]`) as the payload sends no request body at
     * all — an empty PHP array would serialise to a JSON *array*, which Paddle
     * cannot deserialise into its request object.
     */
    private function createPortalSession(User $user, ?string $paddleSubscriptionId): ?array
    {
        try {
            return Cashier::api(
                'POST',
                'customers/' . $user->customer->paddle_id . '/portal-sessions',
                $paddleSubscriptionId ? ['subscription_ids' => [$paddleSubscriptionId]] : null
            )->json('data');
        } catch (\Exception $e) {
            PaddleFailureReporter::report($e, 'billing.portal_session', [
                'user_id' => $user->id,
                'paddle_customer_id' => $user->customer->paddle_id,
            ]);
            Log::error('Paddle billing portal session failed', [
                'user_id' => $user->id,
                'paddle_customer_id' => $user->customer->paddle_id,
                'paddle_subscription_id' => $paddleSubscriptionId,
                'exception' => $e,
            ]);

            return null;
        }
    }

    /**
     * The portal overview is the richest landing page (invoices, payment
     * method, and cancellation), so prefer it — unless the customer came to
     * update their payment method, in which case the authenticated deep link
     * for that action on *our* subscription wins. Fall back to the deep link
     * for our subscription — never a positional guess, which on a customer
     * with several subscriptions can point at the wrong one.
     */
    private function resolvePortalUrl(array $response, ?string $paddleSubscriptionId, bool $preferPaymentMethod = false): ?string
    {
        $urls = $response['urls'] ?? [];

        if ($preferPaymentMethod && $paddleSubscriptionId !== null) {
            foreach ($urls['subscriptions'] ?? [] as $entry) {
                if (($entry['id'] ?? null) === $paddleSubscriptionId
                    && ! empty($entry['update_subscription_payment_method'])) {
                    return $entry['update_subscription_payment_method'];
                }
            }
        }

        if ($overview = ($urls['general']['overview'] ?? null)) {
            return $overview;
        }

        foreach ($urls['subscriptions'] ?? [] as $entry) {
            if ($paddleSubscriptionId !== null && ($entry['id'] ?? null) !== $paddleSubscriptionId) {
                continue;
            }

            $link = $entry['cancel_subscription'] ?? $entry['update_subscription_payment_method'] ?? null;
            if ($link) {
                return $link;
            }
        }

        return null;
    }

    public function upgradeToYearly(Request $request)
    {
        $request->validate([
            'workspace_id' => 'required|exists:workspaces,id',
        ]);

        $user = Auth::user();
        if (!$user->is_subscribed) {
            return $this->error([
                "message" => trans('messages.subscription.subscribe_first_for_yearly'),
            ]);
        }

        $workspace = Workspace::findOrFail($request->get('workspace_id'));
        if (!$workspace->isAdminUser($user)) {
            return $this->error([
                "message" => trans('messages.subscription.ask_admin_for_yearly'),
            ]);
        }

        if (!$workspace->owners()->where('users.id', $user->id)->exists()) {
            return $this->error([
                "message" => trans('messages.subscription.owner_required_for_upgrade'),
            ]);
        }

        if ($workspace->is_yearly_plan) {
            return $this->error([
                "message" => trans('messages.subscription.already_yearly'),
            ]);
        }

        try {
            $subscription = $user->activeDefaultSubscription();
            if (!$subscription) {
                return $this->error([
                    "message" => trans('messages.subscription.no_active_subscription'),
                ]);
            }

            // A past_due subscription keeps its plan, but Paddle rejects every
            // change to it until the failed payment is settled.
            if ($subscription->status === 'past_due') {
                return $this->error([
                    "message" => trans('messages.subscription.past_due'),
                ]);
            }

            // Resolve the subscriber's current plan family so the yearly switch
            // stays on the same tier (lite/basic/pro). Grandfathered legacy
            // plans have no self-serve price book and are skipped.
            $family = BillingHelper::planFamilyForSubscription($subscription);
            if (!$family || $family === 'legacy_default') {
                return $this->error([
                    "message" => trans('messages.subscription.yearly_unavailable'),
                ]);
            }

            $yearlyPriceId = BillingHelper::getPricing($family)['yearly'] ?? null;
            if (!$yearlyPriceId) {
                return $this->error([
                    "message" => trans('messages.subscription.yearly_unavailable'),
                ]);
            }

            // Paddle: PATCH /subscriptions/{id} with new items + proration policy.
            // `prorated_immediately` matches Stripe's `always_invoice`. We rebuild
            // the *full* item set (plan line + any metered extra_user seats on the
            // yearly interval) so switching to yearly never silently drops seats
            // or strands the seat add-on on the old monthly cycle.
            $swapItems = $this->buildSwapItems($subscription, $user, $family, $yearlyPriceId, 'yearly');
            if ($swapItems === null) {
                return $this->error([
                    "message" => trans('messages.subscription.change_unavailable'),
                ]);
            }

            Cashier::api(
                'PATCH',
                'subscriptions/' . $subscription->paddle_id,
                [
                    'items' => $swapItems,
                    'proration_billing_mode' => BillingHelper::prorationBillingMode($subscription),
                ]
            );

            // Invalidate cached is_yearly_plan attribute; webhook will
            // reconcile authoritative state shortly.
            $workspace->forget('is_yearly_plan');
        } catch (\Exception $e) {
            PaddleFailureReporter::report($e, 'billing.yearly_upgrade', [
                'user_id' => Auth::id(),
            ]);
            Log::error('Paddle yearly plan upgrade failed', [
                'workspace_id' => $workspace->id,
                'user_id' => $user->id,
                'exception' => $e,
            ]);

            return $this->error([
                'message' => trans('messages.subscription.update_failed'),
            ]);
        }

        return $this->success(['message' => trans('messages.subscription.upgraded_to_yearly')]);
    }

    /**
     * Switch a workspace's active subscription to a different self-serve plan
     * family and/or billing interval (e.g. Lite → Pro, or monthly → yearly).
     *
     * Performs an immediate, prorated Paddle subscription swap (PATCH
     * /subscriptions/{id}). Unlike checkout(), this never creates a new
     * subscription — it requires an existing active one — so it is exempt from
     * the not-subscribed duplicate-checkout guard. The Paddle webhook
     * reconciles authoritative tier/interval state shortly after; we flush the
     * local attribute caches immediately for a responsive UI.
     */
    public function changePlan(Request $request)
    {
        $request->validate([
            'workspace_id' => 'required|exists:workspaces,id',
            'plan' => ['required', Rule::in(self::PLAN_FAMILIES)],
            'interval' => ['required', Rule::in(self::SUBSCRIPTION_PLANS)],
        ]);

        $user = Auth::user();
        if (!$user->is_subscribed) {
            return $this->error([
                'message' => trans('messages.subscription.subscribe_first_for_change'),
            ]);
        }

        $workspace = Workspace::findOrFail($request->get('workspace_id'));
        if (!$workspace->isAdminUser($user)) {
            return $this->error([
                'message' => trans('messages.subscription.ask_admin_for_change'),
            ]);
        }

        if (!$workspace->owners()->where('users.id', $user->id)->exists()) {
            return $this->error([
                'message' => trans('messages.subscription.owner_required_for_upgrade'),
            ]);
        }

        $targetFamily = $request->get('plan');
        $targetInterval = $request->get('interval');

        $targetPriceId = BillingHelper::priceId($targetFamily, $targetInterval);
        if (!$targetPriceId) {
            // Same config drift that blocks checkout: an advertised plan with no
            // Paddle price behind it. Alert instead of failing silently.
            Log::error('Plan change blocked: no Paddle price configured', [
                'user_id' => $user->id,
                'workspace_id' => $workspace->id,
                'target_plan' => $targetFamily,
                'target_interval' => $targetInterval,
            ]);

            return $this->error([
                'message' => trans('messages.subscription.change_unavailable'),
            ]);
        }

        try {
            $subscription = $user->activeDefaultSubscription();
            if (!$subscription) {
                return $this->error([
                    'message' => trans('messages.subscription.no_active_subscription'),
                ]);
            }

            // A past_due subscription keeps its plan, but Paddle rejects every
            // change to it until the failed payment is settled.
            if ($subscription->status === 'past_due') {
                return $this->error([
                    'message' => trans('messages.subscription.past_due'),
                ]);
            }

            // A pending cancellation would survive the swap: the customer gets
            // charged a prorated amount now and still lapses at `ends_at`. That
            // is never what "move me to another plan" means, so the resume has
            // to come first.
            if ($subscription->ends_at !== null) {
                return $this->error([
                    'message' => trans('messages.subscription.resume_before_change'),
                ]);
            }

            // No-op guard: refuse a swap to the exact same price so we never
            // issue a pointless prorated Paddle transaction.
            $planItem = BillingHelper::planItem($subscription);
            if ($planItem && in_array($planItem->price_id, [
                $targetPriceId,
                BillingHelper::trialPriceId($targetFamily, $targetInterval),
            ], true)) {
                return $this->error([
                    'message' => trans('messages.subscription.already_on_plan'),
                ]);
            }

            $swapItems = $this->buildSwapItems($subscription, $user, $targetFamily, $targetPriceId, $targetInterval);
            if ($swapItems === null) {
                return $this->error([
                    'message' => trans('messages.subscription.change_unavailable'),
                ]);
            }

            Cashier::api(
                'PATCH',
                'subscriptions/' . $subscription->paddle_id,
                [
                    'items' => $swapItems,
                    'proration_billing_mode' => BillingHelper::prorationBillingMode($subscription),
                ]
            );

            // Invalidate cached plan_tier / is_yearly_plan across the owner's
            // user + workspaces + forms; the webhook confirms authoritative
            // state shortly after.
            $user->flushCache();
        } catch (\Exception $e) {
            PaddleFailureReporter::report($e, 'billing.change_plan', [
                'user_id' => Auth::id(),
            ]);
            Log::error('Paddle plan change failed', [
                'workspace_id' => $workspace->id,
                'user_id' => $user->id,
                'target_plan' => $targetFamily,
                'target_interval' => $targetInterval,
                'exception' => $e,
            ]);

            return $this->error([
                'message' => trans('messages.subscription.update_failed'),
            ]);
        }

        return $this->success(['message' => trans('messages.subscription.plan_changed')]);
    }

    /**
     * Cancel the customer's own self-serve subscription at the end of the
     * period they already paid for. Deliberately never cancels immediately:
     * the customer keeps the plan they bought until `ends_at`, which is both
     * the fair behaviour and the one the billing screen promises.
     *
     * Manual (admin-granted) subscriptions carry no Paddle id to cancel, so
     * they are refused here and handled by support instead.
     */
    public function cancelSubscription(Request $request)
    {
        $request->validate([
            'reason' => 'nullable|string|max:500',
        ]);

        $user = Auth::user();
        $subscription = $this->selfServeSubscription($user, includeCanceling: true);

        if ($subscription === null) {
            return $this->error([
                'message' => trans('messages.subscription.no_active_subscription'),
            ]);
        }

        if ($subscription->ends_at !== null) {
            return $this->error([
                'message' => trans('messages.subscription.already_canceling'),
            ]);
        }

        try {
            // Cashier-Paddle: POST /subscriptions/{id}/cancel with
            // effective_from=next_billing_period, then mirrors `ends_at`
            // locally. The webhook reconciles authoritative state after.
            $subscription->cancel();
            $user->flushCache();
        } catch (\Exception $e) {
            PaddleFailureReporter::report($e, 'billing.cancel', [
                'user_id' => $user->id,
            ]);
            Log::error('Paddle subscription cancellation failed', [
                'user_id' => $user->id,
                'subscription_id' => $subscription->id,
                'exception' => $e,
            ]);

            return $this->error([
                'message' => trans('messages.subscription.cancel_failed'),
            ]);
        }

        Log::info('billing.subscription_canceled_by_customer', [
            'user_id' => $user->id,
            'subscription_id' => $subscription->id,
            'reason' => (string) $request->input('reason', ''),
        ]);

        return $this->success([
            'message' => trans('messages.subscription.canceled'),
            'ends_at' => $subscription->ends_at?->toIso8601String(),
        ]);
    }

    /**
     * Undo a scheduled cancellation while the subscription is still inside the
     * period it was paid for. Nothing is charged: Paddle just drops the
     * pending `scheduled_change`.
     */
    public function resumeSubscription()
    {
        $user = Auth::user();
        $subscription = $this->selfServeSubscription($user, includeCanceling: true);

        if ($subscription === null || $subscription->ends_at === null) {
            return $this->error([
                'message' => trans('messages.subscription.no_scheduled_cancellation'),
            ]);
        }

        if ($subscription->ends_at->isPast()) {
            return $this->error([
                'message' => trans('messages.subscription.no_scheduled_cancellation'),
            ]);
        }

        try {
            $subscription->stopCancelation();
            $user->flushCache();
        } catch (\Exception $e) {
            PaddleFailureReporter::report($e, 'billing.resume', [
                'user_id' => $user->id,
            ]);
            Log::error('Paddle subscription resume failed', [
                'user_id' => $user->id,
                'subscription_id' => $subscription->id,
                'exception' => $e,
            ]);

            return $this->error([
                'message' => trans('messages.subscription.resume_failed'),
            ]);
        }

        return $this->success(['message' => trans('messages.subscription.resumed')]);
    }

    /**
     * The customer's own Paddle-billed subscription, i.e. the one they are
     * allowed to cancel or resume themselves. Admin grants (synthetic paddle
     * ids) and enterprise contracts are excluded on purpose — there is no
     * self-serve action to take on either.
     *
     * `past_due` is excluded as well: Paddle rejects any change to a past_due
     * subscription, so accepting one here would only produce a failure the
     * customer can retry forever. They have to settle the payment first.
     */
    private function selfServeSubscription(User $user, bool $includeCanceling = false): ?Subscription
    {
        $subscription = $user->subscriptions()
            ->where('type', 'default')
            ->whereIn('status', [
                Subscription::STATUS_ACTIVE,
                Subscription::STATUS_TRIALING,
            ])
            ->when(!$includeCanceling, fn ($query) => $query->whereNull('ends_at'))
            ->latest('id')
            ->first();

        if ($subscription === null) {
            return null;
        }

        if (str_starts_with($subscription->paddle_id, AdminSubscriptionService::MANUAL_PREFIX)) {
            return null;
        }

        return $subscription;
    }

    /**
     * Build the full Paddle `items` payload for a subscription swap to the
     * given plan price + interval, re-deriving the metered extra_user seat
     * line for that interval so the base plan and the seat add-on never drift
     * onto different billing cycles. Mirrors the item shape produced by
     * WorkspaceUsersUpdated, sharing its seat maths via
     * PlanPolicy::billableExtraSeats() so the two cannot drift apart.
     *
     * Returns null when seats are owed but the target interval has no
     * extra_user price configured. Proceeding would PATCH a plan-only item set
     * and make Paddle drop the customer's existing seat line, silently giving
     * away paid seats; the caller surfaces this as a blocked change instead.
     *
     * @return array<int, array{price_id: string, quantity: int}>|null
     */
    private function buildSwapItems(Subscription $subscription, User $owner, string $targetFamily, string $targetPlanPriceId, string $targetInterval): ?array
    {
        $planItem = BillingHelper::planItem($subscription);
        $planQuantity = ($planItem && $planItem->quantity) ? (int) $planItem->quantity : 1;

        $items = [
            ['price_id' => $targetPlanPriceId, 'quantity' => $planQuantity],
        ];

        // Seats bundled into the target tier's base price are free. Deriving
        // this from the *target* family matters: an upgrade to Pro raises the
        // bundle from 3 to 10, so the seat line must shrink in the same PATCH
        // that raises the plan line.
        $extraQuantity = PlanPolicy::billableExtraSeats(
            $owner,
            $targetFamily,
            $targetFamily === 'legacy_default',
        );

        if ($extraQuantity > 0) {
            $extraUserPriceId = BillingHelper::getPricing('extra_user')[$targetInterval] ?? null;
            if (!$extraUserPriceId) {
                Log::error('billing.extra_user.missing_extra_user_price', [
                    'user_id' => $owner->id,
                    'target_plan' => $targetFamily,
                    'interval' => $targetInterval,
                ]);

                return null;
            }
            $items[] = ['price_id' => $extraUserPriceId, 'quantity' => $extraQuantity];
        }

        return $items;
    }
}
