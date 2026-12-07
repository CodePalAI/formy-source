<?php

namespace App\Http\Controllers\Webhook;

use App\Http\Middleware\VerifyPaddleWebhookSignature;
use App\Models\Billing\Subscription;
use App\Notifications\Subscription\FailedPaymentNotification;
use App\Service\Billing\PaddleTransactionContext;
use App\Service\Email\EmailEventBus;
use App\Service\Plans\NativeEntitlementChanges;
use App\Service\Plans\NativeEntitlementFreeze;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Laravel\Paddle\Cashier;
use Laravel\Paddle\Exceptions\PaddleException;
use Laravel\Paddle\Http\Controllers\WebhookController;
use RuntimeException;
use Sentry\Severity;
use Sentry\State\Scope;
use Symfony\Component\HttpFoundation\Response;

/**
 * Handles inbound Paddle Billing (v2) webhooks. Paddle is the Merchant of
 * Record — every transaction-level state change reaches us here, not by
 * polling. Cashier-Paddle's parent controller verifies the HMAC signature
 * (using config('cashier.webhook_secret')) and then dispatches one method per
 * event family. We override only the events we care about; everything
 * else falls through to Cashier's default reconciliation.
 *
 * Replaces the legacy Cashier-Stripe `StripeController`. Where the Stripe
 * version persisted `stripe_*` columns by hand, we now lean on Cashier-
 * Paddle's `WebhookController` to keep our local `subscriptions` /
 * `subscription_items` / `transactions` tables in sync, and only
 * supplement with Formy-specific behaviour (failed-payment email, type
 * resolution from custom_data).
 */
class PaddleController extends WebhookController
{
    /**
     * Deliberately does not call parent::__construct().
     *
     * Cashier registers its signature middleware only when
     * `cashier.webhook_secret` is set, so an unset secret silently disables
     * verification and leaves this route open to forged subscription events.
     * Ours always registers, fails closed, and reports rejections to Sentry —
     * Laravel treats the 403 it throws as non-reportable, so without this a
     * secret mismatch would drop every Paddle webhook in total silence.
     */
    public function __construct()
    {
        $this->middleware(VerifyPaddleWebhookSignature::class);
    }

    /**
     * Dedupe before dispatching to Cashier's event router.
     *
     * Paddle retries any delivery it does not see a 2xx for, so the same event
     * reaches us again whenever we are slow, redeployed mid-request, or throw.
     * The handlers have customer-visible side effects. The dunning path also
     * deduplicates by transaction because separate event ids can describe the
     * same failure.
     *
     * The unique index on `event_id` is what actually serialises this — an
     * insert-or-ignore claim is atomic, where a select-then-insert would still
     * let two concurrent deliveries both pass the check. If handling throws we
     * release the claim so Paddle's retry can genuinely reprocess the event;
     * otherwise a transient database blip would be recorded as "done" forever.
     */
    public function __invoke(Request $request)
    {
        // While a native entitlement re-seal holds the write freeze, no event
        // is claimed or applied: Paddle sees a 503 and redelivers it later
        // (EntitlementWritesFrozen renders it with Retry-After). The writer
        // fence makes a freeze wait for an event already being applied; one
        // that still meets the freeze mid-way releases its claim below.
        return app(NativeEntitlementFreeze::class)->whileWritable(fn () => $this->claimAndHandle($request));
    }

    private function claimAndHandle(Request $request)
    {
        $eventId = $request->input('event_id') ?: $request->input('notification_id');

        // No identifier to dedupe on (older payload shape, or a hand-crafted
        // replay). Falling back to at-least-once beats rejecting a real event.
        if (!is_string($eventId) || $eventId === '') {
            return parent::__invoke($request);
        }

        $claimed = DB::table('paddle_webhook_events')->insertOrIgnore([
            'event_id' => $eventId,
            'event_type' => $request->input('event_type'),
            'created_at' => Carbon::now(),
            'updated_at' => Carbon::now(),
        ]);

        if ($claimed === 0) {
            Log::info('Ignored duplicate Paddle webhook delivery', [
                'event_id' => $eventId,
                'event_type' => $request->input('event_type'),
            ]);

            // 2xx, or Paddle keeps retrying an event we have already applied.
            return new Response('Webhook already handled');
        }

        try {
            $response = parent::__invoke($request);
        } catch (\Throwable $e) {
            DB::table('paddle_webhook_events')->where('event_id', $eventId)->delete();

            throw $e;
        }

        DB::table('paddle_webhook_events')
            ->where('event_id', $eventId)
            ->update(['processed_at' => Carbon::now(), 'updated_at' => Carbon::now()]);

        return $response;
    }

    /**
     * Subscription created — Paddle just provisioned a recurring billing
     * agreement. Cashier-Paddle persists the row; we tag the local
     * `type` column from `custom_data.subscription_type` so the existing
     * `default` / `extra_user` query helpers keep working unchanged.
     *
     * NOTE: signature MUST match
     * Laravel\Paddle\Http\Controllers\WebhookController::handleSubscriptionCreated(array $payload)
     * — the parent dispatches via `$this->{$method}($payload)` (single
     * arg), and PHP refuses to load the subclass at all if the override
     * declares an incompatible signature, which causes every webhook
     * call to 500.
     */
    protected function handleSubscriptionCreated(array $payload)
    {
        $this->reconcileSubscriptionStatus($payload, function () use ($payload) {
            parent::handleSubscriptionCreated($payload);
            $this->tagSubscriptionType($payload);
        });
    }

    /**
     * Subscription updated — covers plan swaps, cancellations scheduled
     * at period end, pauses, resumes, item-level changes. Cashier-Paddle
     * already updates the local row; we just refresh the `type` tag in
     * case Paddle merged custom_data on a swap.
     */
    protected function handleSubscriptionUpdated(array $payload)
    {
        $this->reconcileSubscriptionStatus($payload, function () use ($payload) {
            parent::handleSubscriptionUpdated($payload);
            $this->tagSubscriptionType($payload);
        });
    }

    protected function handleSubscriptionPaused(array $payload)
    {
        $this->reconcileSubscriptionStatus($payload, fn () => parent::handleSubscriptionPaused($payload));
    }

    protected function handleSubscriptionCanceled(array $payload)
    {
        $this->reconcileSubscriptionStatus($payload, fn () => parent::handleSubscriptionCanceled($payload));
    }

    private function reconcileSubscriptionStatus(array $payload, Closure $handle): void
    {
        $this->withBillingRoots($payload['data']['id'] ?? null, $payload['data']['customer_id'] ?? null, function () use ($payload, $handle) {
            $paddleId = $payload['data']['id'] ?? null;
            $subscription = Subscription::where('paddle_id', $paddleId)->lockForUpdate()->first();
            $occurredAt = $this->paddleEventTime($payload);

            // A recovery can overtake the past-due update in transit. Applying
            // that older update would revive both the local debt and its mail.
            if ($subscription?->paddle_status_updated_at && $occurredAt
                && ($occurredAt->lt($subscription->paddle_status_updated_at)
                    || ($occurredAt->equalTo($subscription->paddle_status_updated_at)
                        && $subscription->status !== 'past_due'
                        && ($payload['data']['status'] ?? null) === 'past_due'))) {
                return;
            }

            $handle();
            $subscription = Subscription::firstWhere('paddle_id', $paddleId);

            if ($subscription === null) {
                return;
            }

            $updates = [];
            if ($occurredAt) {
                $updates['paddle_status_updated_at'] = $occurredAt->format('Y-m-d H:i:s.u');
            }

            // Cashier keeps no record of the subscription's discount; the
            // billing screen and the nonprofit/student checks read it here.
            $previousDiscountId = $subscription->paddle_discount_id;
            $discountReported = is_array($payload['data'] ?? null) && array_key_exists('discount', $payload['data']);
            if ($discountReported) {
                $discount = is_array($payload['data']['discount']) ? $payload['data']['discount'] : null;
                $endsAt = is_string($discount['ends_at'] ?? null) ? $this->parsePaddleTime($discount['ends_at']) : null;
                $updates += [
                    'paddle_discount_id' => is_string($discount['id'] ?? null) ? $discount['id'] : null,
                    'discount_type' => is_string($discount['type'] ?? null) ? substr($discount['type'], 0, 16) : null,
                    'discount_ends_at' => $endsAt?->format('Y-m-d H:i:s'),
                ];
            }

            if ($subscription->status !== 'past_due'
                && (! $occurredAt || ! $subscription->last_payment_failure_at
                    || $occurredAt->gte($subscription->last_payment_failure_at))) {
                $updates += [
                    'past_due_since' => null,
                    'past_due_transaction_id' => null,
                    'past_due_day3_notified_at' => null,
                    'past_due_day7_notified_at' => null,
                    'past_due_email_context' => null,
                ];
            }

            if ($updates !== []) {
                Subscription::whereKey($subscription->id)->update($updates);
            }

            $this->dispatchPendingDunning($subscription->id);

            if ($discountReported) {
                $subscriptionId = $subscription->id;
                $created = ($payload['event_type'] ?? null) === 'subscription.created';
                DB::afterCommit(function () use ($subscriptionId, $previousDiscountId, $created) {
                    $current = Subscription::find($subscriptionId);
                    if ($current === null) {
                        return;
                    }

                    try {
                        app(\App\Service\Billing\DiscountEligibility::class)
                            ->reconcileSubscription($current, $previousDiscountId, $created);
                    } catch (\Throwable $exception) {
                        // A mismatch alert is never worth failing the webhook
                        // over: Paddle would retry the whole event.
                        report($exception);
                    }
                });
            }
        });
    }

    /**
     * Subscription payment failed. Store it now, then notify only once the
     * subscription status webhook confirms dunning; the two can arrive in
     * either order.
     *
     * Two mutually exclusive channels can send that notice:
     *
     *  - An active `subscription.past_due` automation matching payment_failed.
     *    Its email links to the billing portal, while separate stage-filtered
     *    automations own the day 3 / day 7 follow-ups.
     *  - {@see FailedPaymentNotification}, otherwise. It carries the same
     *    payment-method link but none of the amount or follow-ups, so it is
     *    the weaker of the two — but it must stay wired up while the
     *    automation is still in draft or shadow, or a failed renewal would go
     *    out with no notice at all.
     *
     * The event is announced either way: shadow runs are how the automation is
     * proven against production traffic before it is allowed to send.
     *
     * Cashier-Paddle's parent has no `handleTransactionPaymentFailed`
     * method; it dispatches `transaction.payment_failed` events to us
     * via reflection on `$this->{$method}($payload)`, so the signature
     * must accept exactly one `array` argument.
     */
    protected function handleTransactionPaymentFailed(array $payload)
    {
        $customerId = $payload['data']['customer_id'] ?? null;
        if (!$customerId) {
            return;
        }

        $this->startDunning($payload);
    }

    /**
     * Retain only the safe email context until both webhook families agree
     * that this subscription needs dunning.
     *
     * Cashier only mirrors `transaction.completed`, so this is the one moment
     * we ever see the failed transaction id — and without it we cannot build
     * the payment-method-update link that the follow-up nudges depend on.
     */
    private function startDunning(array $payload): void
    {
        $data = $payload['data'] ?? [];
        $paddleSubscriptionId = $data['subscription_id'] ?? null;
        if (!$paddleSubscriptionId) {
            // One-off (non-subscription) transaction — nothing to chase.
            return;
        }

        $transactionId = $data['id'] ?? null;
        if (! is_string($transactionId) || $transactionId === '') {
            return;
        }

        $this->withBillingRoots($paddleSubscriptionId, $data['customer_id'] ?? null, function () use ($payload, $data, $paddleSubscriptionId, $transactionId) {
            $subscription = Subscription::where('paddle_id', $paddleSubscriptionId)->lockForUpdate()->first();
            if ($subscription === null) {
                return;
            }

            $occurredAt = $this->paddleEventTime($payload) ?? now();
            if (($subscription->last_payment_failure_at
                    && $occurredAt->lt($subscription->last_payment_failure_at))
                || ($subscription->status !== 'past_due' && $subscription->paddle_status_updated_at
                    && $occurredAt->lte($subscription->paddle_status_updated_at))) {
                return;
            }

            if (($subscription->last_payment_failure_at
                    && $occurredAt->equalTo($subscription->last_payment_failure_at))
                || $subscription->past_due_notified_transaction_id === $transactionId) {
                if ($subscription->past_due_transaction_id === $transactionId) {
                    $this->dispatchPendingDunning($subscription->id);
                }

                return;
            }

            $subscription->forceFill([
                'past_due_transaction_id' => $transactionId,
                'past_due_since' => $subscription->past_due_since ?? now(),
                'past_due_email_context' => ['stage' => 'payment_failed']
                    + PaddleTransactionContext::fromTransaction($data),
            ])->save();
            Subscription::whereKey($subscription->id)->update([
                'last_payment_failure_at' => $occurredAt->format('Y-m-d H:i:s.u'),
            ]);

            $this->dispatchPendingDunning($subscription->id);
        });
    }

    private function dispatchPendingDunning(int $subscriptionId): void
    {
        $hint = Subscription::find($subscriptionId);
        if ($hint === null) {
            return;
        }
        app(NativeEntitlementChanges::class)->forModel($hint, function () use ($subscriptionId) {
            $subscription = Subscription::whereKey($subscriptionId)->lockForUpdate()->first();
            $context = $subscription?->past_due_email_context;
            $transactionId = $subscription?->past_due_transaction_id;

            if ($subscription?->status !== 'past_due' || ! is_array($context) || ! $transactionId) {
                return;
            }

            $claimed = Subscription::whereKey($subscriptionId)
                ->where('status', 'past_due')
                ->where('past_due_transaction_id', $transactionId)
                ->where(fn ($query) => $query->whereNull('past_due_notified_transaction_id')
                    ->orWhere('past_due_notified_transaction_id', '!=', $transactionId))
                ->update(['past_due_notified_transaction_id' => $transactionId]);

            if (! $claimed) {
                return;
            }

            $events = app(EmailEventBus::class);
            $events->dispatch('subscription.past_due', $subscription->fresh(), $context);

            if (! $events->hasActiveAutomationFor('subscription.past_due', $context)) {
                DB::afterCommit(function () use ($subscription, $subscriptionId, $transactionId) {
                    try {
                        $subscription->user?->notify(new FailedPaymentNotification($subscriptionId, $transactionId));
                    } catch (\Throwable $exception) {
                        Subscription::whereKey($subscriptionId)
                            ->where('past_due_notified_transaction_id', $transactionId)
                            ->update(['past_due_notified_transaction_id' => null]);

                        throw $exception;
                    }
                });
            }

        });
    }

    private function withBillingRoots(?string $subscriptionId, ?string $customerId, Closure $work): mixed
    {
        $hint = $subscriptionId !== null ? Subscription::firstWhere('paddle_id', $subscriptionId) : null;
        $hint ??= $customerId !== null ? Cashier::$customerModel::firstWhere('paddle_id', $customerId) : null;
        $changes = app(NativeEntitlementChanges::class);

        return $hint === null ? $changes->run([], [], $work) : $changes->forModel($hint, $work);
    }

    private function paddleEventTime(array $payload): ?Carbon
    {
        $timestamp = $payload['occurred_at'] ?? $payload['data']['updated_at'] ?? null;

        return $timestamp ? Carbon::parse($timestamp)->utc() : null;
    }

    private function parsePaddleTime(string $timestamp): ?Carbon
    {
        try {
            return Carbon::parse($timestamp)->utc();
        } catch (\Throwable) {
            return null;
        }
    }

    /**
     * Transaction created / ready — stamp a Formy-owned checkout URL on it.
     *
     * The Paddle account is shared with other products, so the account-wide
     * "Default payment link" cannot point at formy.co.il. Without an override
     * every Formy transaction's `checkout.url` falls back to that shared (and
     * currently unset) value, which silently breaks Paddle's own abandoned
     * checkout recovery emails and any transaction payment link we hand out.
     * Paddle lets us pass a different approved website per transaction, so we
     * claim ours the moment the transaction appears.
     *
     * Only transactions Paddle still lets us edit are claimed (see
     * CLAIMABLE_TRANSACTION_STATUSES), and we skip anything that isn't ours so
     * a sibling product's transactions are never rewritten.
     */
    protected function handleTransactionCreated(array $payload)
    {
        $this->claimCheckoutUrl($payload);
    }

    protected function handleTransactionReady(array $payload)
    {
        $this->claimCheckoutUrl($payload);
    }

    /**
     * Cashier owns `transaction.updated`, but it is also the earliest event
     * Formy's production webhook is actually subscribed to, so it doubles as
     * the claim hook. Re-claiming is a no-op once the URL is ours, which keeps
     * the PATCH we issue here from feeding itself.
     */
    protected function handleTransactionUpdated(array $payload)
    {
        parent::handleTransactionUpdated($payload);

        $this->recordTransactionDiscount($payload);
        $this->claimCheckoutUrl($payload);
    }

    /**
     * Cashier stores the completed transaction; the discount it used is kept
     * beside it for the partner statement (App\Service\Partners\PartnerDiscounts).
     *
     * NOTE: signature MUST match the parent's single-array handler.
     */
    protected function handleTransactionCompleted(array $payload)
    {
        parent::handleTransactionCompleted($payload);

        $this->recordTransactionDiscount($payload);
    }

    /**
     * Copy `data.discount_id` onto the stored transaction. Only when the
     * payload carries the key, so an event shape without it never clears one.
     */
    private function recordTransactionDiscount(array $payload): void
    {
        $data = $payload['data'] ?? null;
        if (!is_array($data) || !is_string($data['id'] ?? null) || !array_key_exists('discount_id', $data)) {
            return;
        }
        $discountId = is_string($data['discount_id']) && $data['discount_id'] !== ''
            ? substr($data['discount_id'], 0, 255)
            : null;

        Cashier::$transactionModel::query()
            ->where('paddle_id', $data['id'])
            ->where(fn ($query) => $discountId === null
                ? $query->whereNotNull('paddle_discount_id')
                : $query->whereNull('paddle_discount_id')->orWhere('paddle_discount_id', '!=', $discountId))
            ->update(['paddle_discount_id' => $discountId]);
    }

    private function claimCheckoutUrl(array $payload): void
    {
        $data = $payload['data'] ?? [];
        $transactionId = $data['id'] ?? null;

        if (!$transactionId || !in_array($data['status'] ?? null, self::CLAIMABLE_TRANSACTION_STATUSES, true)) {
            return;
        }

        if (!$this->isFormyTransaction($data)) {
            return;
        }

        $checkoutUrl = $this->formyCheckoutUrl();
        $currentUrl = $data['checkout']['url'] ?? null;
        // Paddle appends `?_ptxn=...` to whatever base we set, so compare on
        // the base to avoid re-patching a transaction we already claimed.
        if (is_string($currentUrl) && str_starts_with($currentUrl, $checkoutUrl)) {
            return;
        }

        try {
            $this->patchCheckoutUrl($transactionId, $checkoutUrl);
        } catch (\Throwable $e) {
            if ($this->isImmutableTransaction($e)) {
                // The event said draft or ready, but the customer paid (or
                // Paddle billed it) before our PATCH landed. A finalised
                // transaction needs no payment link, so there is nothing to
                // claim and nothing to report (Sentry FORMY-PHP-58).
                Log::info('Paddle transaction finalised before its checkout URL claim; nothing to claim', [
                    'transaction_id' => $transactionId,
                    'event_status' => $data['status'] ?? null,
                ]);

                return;
            }

            // A missing payment link degrades recovery emails but must never
            // fail the webhook — Paddle would retry the whole event.
            \App\Service\Billing\PaddleFailureReporter::report($e, 'webhook.claim_checkout_url', [
                'transaction_id' => $transactionId,
            ]);
            Log::warning('Paddle transaction checkout URL claim failed', [
                'transaction_id' => $transactionId,
                'exception' => $e,
            ]);
        }
    }

    /**
     * The only statuses in which Paddle lets a transaction be updated. From
     * `billed` on (billed, paid, past_due, completed, canceled) a transaction is
     * a financial record and every PATCH fails with `transaction_immutable`.
     *
     * That includes the one unpaid status, `past_due`: a renewal is created
     * already billed, so its payment link can never be claimed and falls back
     * to the account default. A past-due customer is sent to Formy's own
     * payment-method page instead ({@see \App\Service\Billing\PaymentMethodUpdateLink}),
     * and Paddle's own emails use the subscription's customer portal link.
     *
     * @see https://developer.paddle.com/errors/transactions/transaction_immutable
     */
    private const CLAIMABLE_TRANSACTION_STATUSES = ['draft', 'ready'];

    /**
     * Paddle rejects a write to an entity another write is still applying with
     * `Concurrent modification of entity txn_…`. We provoke that ourselves:
     * `transaction.created`, `transaction.ready` and `transaction.updated` all
     * claim the same transaction, Paddle delivers them concurrently, and the
     * loser gives up on a transaction that then keeps the shared account-wide
     * payment link — exactly the breakage claiming exists to prevent.
     *
     * The conflict is transient by definition, so it is worth a couple of quick
     * retries. Kept short and few: this runs inside the webhook request, and
     * Paddle re-delivers anything we are too slow to acknowledge.
     */
    private const CLAIM_MAX_ATTEMPTS = 3;

    private const CLAIM_RETRY_DELAY_MS = 120;

    private function patchCheckoutUrl(string $transactionId, string $checkoutUrl): void
    {
        for ($attempt = 1; ; $attempt++) {
            try {
                $response = Cashier::api('PATCH', 'transactions/' . $transactionId, [
                    'checkout' => ['url' => $checkoutUrl],
                ]);

                // Cashier only throws when Paddle answers with a JSON error
                // body, so anything in front of the API - a gateway 502, a
                // rate-limit page - comes back here looking like a success and
                // the claim is dropped without a trace. Say so instead.
                if ($response->failed()) {
                    throw new RuntimeException(
                        "Paddle rejected the checkout URL claim with HTTP {$response->status()}."
                    );
                }

                return;
            } catch (\Throwable $e) {
                if ($attempt >= self::CLAIM_MAX_ATTEMPTS || ! $this->isConcurrentModification($e)) {
                    throw $e;
                }

                usleep(self::CLAIM_RETRY_DELAY_MS * 1000 * $attempt);
            }
        }
    }

    private function isConcurrentModification(\Throwable $e): bool
    {
        // Paddle's own code where the client surfaces it, message otherwise:
        // Cashier flattens the error body into the message and only keeps the
        // structured payload on its own exception type.
        if ($e instanceof PaddleException && ($e->getError()['code'] ?? null) === 'concurrent_modification') {
            return true;
        }

        return Str::contains($e->getMessage(), 'concurrent modification', ignoreCase: true);
    }

    private function isImmutableTransaction(\Throwable $e): bool
    {
        if ($e instanceof PaddleException && ($e->getError()['code'] ?? null) === 'transaction_immutable') {
            return true;
        }

        return Str::contains($e->getMessage(), 'immutable transaction', ignoreCase: true);
    }

    private function formyCheckoutUrl(): string
    {
        $base = rtrim((string) (config('app.front_url') ?: config('app.url')), '/');

        return $base . '/redirect/checkout';
    }

    /**
     * A transaction belongs to Formy when the checkout tagged it as ours, or
     * when any of its line items sits on a product from our own price book —
     * the latter also covers transactions Paddle creates on our behalf (e.g.
     * renewals and payment-method updates), which carry no custom_data.
     */
    private function isFormyTransaction(array $data): bool
    {
        if (($data['custom_data']['app'] ?? null) === 'formy') {
            return true;
        }

        foreach ($data['items'] ?? [] as $item) {
            $productId = $item['price']['product_id'] ?? null;
            if ($productId && \App\Service\BillingHelper::subscriptionTypeForProductId($productId) !== null) {
                return true;
            }
        }

        return false;
    }

    /**
     * Resolve and persist the local `type` value on the subscription row.
     *
     * Paddle does not have first-class "Plan" concepts the way Stripe did;
     * a single Paddle subscription holds N items, each with a price tied
     * to a product. We use two signals (in priority order):
     *
     *   1. `custom_data.subscription_type` — set explicitly when the
     *      checkout was created (see SubscriptionController::checkout)
     *   2. The product_id of the dominant item resolved against
     *      `config('pricing.{env}.{name}.product_id')`
     */
    private function tagSubscriptionType(array $payload): void
    {
        $data = $payload['data'] ?? [];
        $paddleSubscriptionId = $data['id'] ?? null;
        if (!$paddleSubscriptionId) {
            return;
        }

        $subscription = Subscription::firstWhere('paddle_id', $paddleSubscriptionId);
        if (!$subscription) {
            return;
        }

        $explicitType = $data['custom_data']['subscription_type'] ?? null;
        $resolvedType = $explicitType ?? $this->resolveTypeFromItems($data['items'] ?? []);

        if ($resolvedType && $subscription->type !== $resolvedType) {
            $subscription->forceFill(['type' => $resolvedType])->save();
        } elseif (!$subscription->type) {
            $subscription->forceFill(['type' => 'default'])->save();
        }
    }

    private function resolveTypeFromItems(array $items): ?string
    {
        if (empty($items)) {
            return null;
        }

        // Every self-serve paid plan (lite/basic/pro), the grandfathered legacy
        // Pro product, and the metered seat add-on live on a `type = default`
        // subscription; the specific tier is resolved live from the product id
        // at read time. We only need to tag the coarse `type` column here so
        // activeDefaultSubscription() keeps working.
        foreach ($items as $item) {
            $productId = $item['price']['product_id'] ?? null;
            $type = \App\Service\BillingHelper::subscriptionTypeForProductId($productId);
            if ($type !== null) {
                return $type;
            }
        }

        return null;
    }

    /**
     * API key about to expire (Paddle sends this 7 days out).
     *
     * Paddle Billing API keys expire — 90 days by default, one year at most —
     * and an expired key cannot be revalidated, only replaced. On 2026-08-02
     * the production key expired and every Paddle call failed for nine days:
     * no new subscriptions, no invoice downloads, no billing portal, so a
     * past_due customer had no way to fix their card. Nothing paged anyone,
     * because the only visible symptom was two endpoints returning 500.
     *
     * Paddle tells us in advance. We just were not listening.
     *
     * @see https://developer.paddle.com/webhooks/api-keys/api-key-expiring
     */
    protected function handleApiKeyExpiring(array $payload)
    {
        $this->reportApiKeyEvent($payload, 'expiring', Severity::warning());
    }

    /**
     * API key expired — billing is already broken at this point.
     *
     * @see https://developer.paddle.com/webhooks/api-keys/api-key-expired
     */
    protected function handleApiKeyExpired(array $payload)
    {
        $this->reportApiKeyEvent($payload, 'expired', Severity::fatal());
    }

    /**
     * API key revoked, manually or by Paddle's secret scanning if the key
     * leaked publicly. Same blast radius as an expiry, so same severity.
     *
     * @see https://developer.paddle.com/webhooks/api-keys/api-key-revoked
     */
    protected function handleApiKeyRevoked(array $payload)
    {
        $this->reportApiKeyEvent($payload, 'revoked', Severity::fatal());
    }

    /**
     * Paddle's secret scanning found this key exposed publicly — in a commit, a
     * paste, a support ticket. Paddle may revoke it automatically, so treat it
     * as an in-progress outage, not a hygiene note.
     *
     * Note the entity prefix is `api_key_exposure`, not `api_key`, so this is
     * a separate event type rather than another api_key.* state.
     *
     * @see https://developer.paddle.com/webhooks/api-keys/api-key-revoked
     */
    protected function handleApiKeyExposureCreated(array $payload)
    {
        $this->reportApiKeyEvent($payload, 'exposed', Severity::fatal());
    }

    /**
     * Raise an API-key lifecycle event in Sentry.
     *
     * Deliberately a Sentry event rather than a log line: `config/logging.php`
     * has no Sentry channel, so a log alone would be exactly as invisible as
     * the outage this exists to prevent.
     */
    private function reportApiKeyEvent(array $payload, string $state, Severity $severity): void
    {
        $data = $payload['data'] ?? [];

        // Paddle's schema types this field as ApiKeySecretRedacted and
        // constrains it to end in exactly four asterisks
        // ("pdl_live_apikey_01jkdpbhaz****"). The usable secret is shown once,
        // at creation, and never in a webhook — so this is safe to record.
        // Belt and braces anyway: refuse anything not in the redacted shape,
        // rather than trusting the schema to never change.
        $obfuscatedKey = $data['key'] ?? null;
        if (is_string($obfuscatedKey) && ! str_ends_with($obfuscatedKey, '****')) {
            $obfuscatedKey = '[redacted: unexpected key format]';
        }

        $context = [
            'state' => $state,            // Paddle key ids are `apikey_<ulid>`. Sentry's server-side scrubber
            // filters any *value* that looks like a credential, and the
            // `apikey_` prefix trips it, so the full id arrives as
            // "[Filtered]". Strip the prefix to keep the id readable — it is an
            // identifier, not a secret, and it is what you paste into Paddle.
            'key_id_suffix' => is_string($data['id'] ?? null)
                ? Str::after($data['id'], 'apikey_')
                : null,
            'key_name' => $data['name'] ?? null,
            'obfuscated_key' => $obfuscatedKey,
            'expires_at' => $data['expires_at'] ?? null,
            'status' => $data['status'] ?? null,
            // Whoever picks this up needs to know how urgent it is and how to
            // fix it, without going to the Paddle dashboard first.
            'last_used_at' => $data['last_used_at'] ?? null,
            // Rotatable keys can have their expiry extended in place via
            // Secrets Manager rotation, but only while still valid. We store
            // this key in Secrets Manager already, so it decides the remedy.
            'rotatable' => $data['rotatable'] ?? null,
            'permissions' => $data['permissions'] ?? null,
            'exposed_at' => $data['exposed_at'] ?? null,
        ];

        // Paddle sends api_key.* for every key on the seller account, not only
        // the one this app authenticates with. The account also carries keys
        // for other integrations, so an expiry here is not necessarily our
        // expiry — and saying "all Paddle API calls are failing" when someone
        // else's key lapsed is a false outage that costs whoever is on call a
        // real investigation. It already did: the "For Owner Tools" key expired
        // on 2026-08-31 and read as a Formy billing outage for two days, while
        // production had not thrown a single Paddle error.
        $ownership = $this->classifyApiKeyOwnership($obfuscatedKey);
        $context['belongs_to_this_app'] = $ownership;

        if ($ownership === false) {
            // Still reported: it is the same Paddle account, and a key that
            // lapsed unnoticed is worth someone knowing. Just not ours to be
            // paged for, and never described as our outage.
            $severity = $state === 'expiring' ? Severity::info() : Severity::warning();
        }

        Log::warning('Paddle API key ' . $state, $context);

        try {
            \Sentry\withScope(function (Scope $scope) use ($state, $context, $severity, $data, $ownership): void {
                // One issue per state per key: an expiry warning must not
                // collapse into the same issue as an actual expiry.
                $scope->setFingerprint(['paddle-api-key', $state, (string) ($data['id'] ?? 'unknown')]);
                $scope->setTag('paddle_api_key_state', $state);
                // Filterable, so an alert rule can page on ours and ignore the
                // rest without parsing the message.
                $scope->setTag('paddle_api_key_is_ours', match ($ownership) {
                    true => 'yes',
                    false => 'no',
                    default => 'unknown',
                });
                // NOT 'paddle_api_key': Sentry's server-side scrubber nulls
                // an entire context whose *name* looks like a credential, which
                // silently emptied this payload in production — the alert
                // arrived with none of the detail needed to act on it. Verified
                // against the live project: `paddle_api_key` and
                // `paddle_apikey` are nulled, `paddle_credential` survives.
                $scope->setContext('paddle_credential', $context);
                $scope->setLevel($severity);

                \Sentry\captureMessage(
                    $ownership === false
                        ? match ($state) {
                            'expiring' => 'A Paddle API key this app does not use expires soon',
                            'exposed' => 'A Paddle API key this app does not use was exposed publicly',
                            default => "A Paddle API key this app does not use is {$state}",
                        }
                    : match ($state) {
                        'expiring' => 'Paddle API key expires soon — rotate it before billing breaks',
                        'exposed' => 'Paddle API key exposed publicly — Paddle may revoke it automatically',
                        default => "Paddle API key {$state} — all Paddle API calls are failing",
                    },
                    $severity
                );
            });
        } catch (\Throwable) {
            // Never fail the webhook: Paddle would retry the whole event.
        }
    }

    /**
     * Is this the key this app actually authenticates with?
     *
     * Paddle redacts the secret to a visible prefix plus exactly four
     * asterisks — "pdl_live_apikey_01jkdpbhaz****" — and the prefix is enough
     * to tell one key on the account from another. Compared against the
     * configured key rather than against an id, because the id is not something
     * this app stores anywhere.
     *
     * Returns null rather than guessing when the comparison cannot be made at
     * all: no key configured, or a value not in the shape Paddle documents. An
     * unknown answer keeps the original severity, so a missing config makes the
     * alert louder than it needs to be rather than quieter than it must be.
     *
     * @param  string|null  $obfuscatedKey  the redacted value from the webhook
     * @return bool|null  true when it is ours, false when it is not, null when unknowable
     */
    private function classifyApiKeyOwnership(?string $obfuscatedKey): ?bool
    {
        $configured = config('cashier.api_key');

        if (! is_string($configured) || $configured === '') {
            return null;
        }

        if (! is_string($obfuscatedKey) || ! str_ends_with($obfuscatedKey, '****')) {
            return null;
        }

        $prefix = substr($obfuscatedKey, 0, -4);

        // "pdl_live_apikey_" and "pdl_sdbx_apikey_" are shared by every key on
        // the account, so a prefix no longer than the scheme identifies
        // nothing. Refusing to answer is the honest result: matching on it
        // would call every key ours, which is the failure this method exists to
        // stop, only inverted.
        if (! str_contains($prefix, '_') || strlen($prefix) <= strlen('pdl_live_apikey_')) {
            return null;
        }

        return str_starts_with($configured, $prefix);
    }
}
