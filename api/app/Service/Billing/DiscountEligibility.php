<?php

namespace App\Service\Billing;

use App\Exceptions\Billing\DiscountRequestRefused;
use App\Mail\DiscountRequestApprovedEmail;
use App\Mail\DiscountRequestReceivedMail;
use App\Mail\DiscountRequestRejectedEmail;
use App\Models\AdminAuditLog;
use App\Models\Billing\DiscountEligibilityRequest;
use App\Models\Billing\Subscription;
use App\Models\User;
use App\Service\Admin\AdminAuditLogger;
use App\Service\Admin\PaddleSubscriptionDiscountService;
use App\Service\Audit\AuditLogger;
use App\Service\BillingHelper;
use App\Service\Sales\SalesMailbox;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;

/**
 * The nonprofit / student discount, claimed before paying.
 *
 * A user asks in the app, with a proof document. A moderator approves or
 * rejects. From the approval on, the server opens that user's checkouts with
 * the Paddle discount already on the transaction
 * ({@see \App\Http\Controllers\SubscriptionController::checkoutBootstrap()}),
 * so the discount counts from the first charge. A subscription the user
 * already had gets it from its next charge, through the same PATCH the admin
 * lookup has always used.
 *
 * Eligibility is decided here and nowhere else: the browser is never given
 * the discount id, and nothing it sends can turn the discount on.
 */
final class DiscountEligibility
{
    /**
     * What the Paddle discount (`pricing.discount_id`) takes off, mirrored for
     * the estimate shown before Paddle's own totals arrive and for the copy.
     * Changing the Paddle discount means changing this and the pricing copy.
     */
    public const PERCENT = 50;

    public function __construct(
        private readonly DiscountProofStore $proofs,
        private readonly PaddleSubscriptionDiscountService $subscriptionDiscounts,
    ) {
    }

    /** Whether this deployment takes requests at all. */
    public function isOffered(): bool
    {
        return pricing_enabled() && $this->subscriptionDiscounts->configuredDiscountId() !== null;
    }

    public function latestFor(User $user): ?DiscountEligibilityRequest
    {
        return DiscountEligibilityRequest::query()
            ->where('user_id', $user->id)
            ->latest('id')
            ->first();
    }

    public function approvedFor(User $user): ?DiscountEligibilityRequest
    {
        return DiscountEligibilityRequest::query()
            ->where('user_id', $user->id)
            ->approved()
            ->latest('id')
            ->first();
    }

    /**
     * The discount a checkout for this user opens with, or null to sell at
     * list price.
     *
     * @return array{id: string, percent: int, kind: string, request_id: int}|null
     */
    public function checkoutDiscountFor(User $user): ?array
    {
        if (! $this->isOffered()) {
            return null;
        }

        $approved = $this->approvedFor($user);
        if ($approved === null) {
            return null;
        }

        return [
            'id' => (string) $this->subscriptionDiscounts->configuredDiscountId(),
            'percent' => self::PERCENT,
            'kind' => $approved->type,
            'request_id' => $approved->id,
        ];
    }

    /**
     * What the user's own screens show: the request that matters (an
     * approval wins over anything later), whether a new one may be sent, and
     * what an approval would do to the subscription they have now.
     *
     * @return array<string, mixed>
     */
    public function statusFor(User $user): array
    {
        $offered = $this->isOffered();
        $request = $this->approvedFor($user) ?? $this->latestFor($user);
        $subscription = $this->subscriptionDiscounts->activePaddleSubscription($user);

        return [
            'offered' => $offered,
            'percent' => self::PERCENT,
            'request' => $request ? $this->presentForUser($request) : null,
            'can_submit' => $offered && $this->refusalFor($user) === null,
            'subscription' => [
                'state' => $subscription?->status ?? 'none',
                'discounted' => $subscription !== null && $this->carriesDiscount($subscription),
                'next_charge_at' => $subscription ? $this->nextChargeAt($subscription) : null,
            ],
            'limits' => [
                'max_proof_kb' => self::maxProofKilobytes(),
                'accept' => array_keys(DiscountProofStore::ALLOWED_MIME_TYPES),
                'proof_retention_days' => (int) config('formy.discount_requests.proof_retention_days', 30),
            ],
        ];
    }

    /**
     * @param  array{type: string, organization_name: string, registration_number?: ?string, note?: ?string, plan_family?: ?string, plan_interval?: ?string, source_surface?: ?string}  $data
     *
     * @throws DiscountRequestRefused
     */
    public function submit(User $user, array $data, UploadedFile $proof): DiscountEligibilityRequest
    {
        if (! $this->isOffered()) {
            throw new DiscountRequestRefused(404, 'messages.discount_request.unavailable');
        }
        $this->assertCanSubmit($user);

        $stored = $this->proofs->store($proof, $user);

        try {
            $request = DB::transaction(function () use ($user, $data, $stored) {
                // Re-checked under the user lock: two tabs submitting at once
                // must not both pass the checks above. The partial unique
                // index is the backstop if this is ever bypassed.
                User::whereKey($user->id)->lockForUpdate()->first();
                $this->assertCanSubmit($user);

                return DiscountEligibilityRequest::create([
                    'user_id' => $user->id,
                    'type' => $data['type'],
                    'organization_name' => $data['organization_name'],
                    'registration_number' => $data['type'] === DiscountEligibilityRequest::TYPE_NONPROFIT
                        ? ($data['registration_number'] ?? null)
                        : null,
                    'note' => $data['note'] ?? null,
                    'status' => DiscountEligibilityRequest::STATUS_PENDING,
                    'plan_family' => $data['plan_family'] ?? null,
                    'plan_interval' => $data['plan_interval'] ?? null,
                    'source_surface' => $data['source_surface'] ?? null,
                    ...$stored,
                ]);
            });
        } catch (UniqueConstraintViolationException) {
            $this->proofs->discard($stored['proof_path']);

            throw new DiscountRequestRefused(409, 'messages.discount_request.already_pending');
        } catch (\Throwable $exception) {
            $this->proofs->discard($stored['proof_path']);

            throw $exception;
        }

        AuditLogger::record('billing.discount_request.submitted', [
            'actor' => $user,
            'category' => AdminAuditLog::CATEGORY_BILLING,
            'target' => $user,
            'summary' => 'Discount request submitted',
            'meta' => [
                'request_id' => $request->id,
                'type' => $request->type,
                'source_surface' => $request->source_surface,
            ],
        ]);

        $this->notifySales($request);

        return $request;
    }

    /** @throws DiscountRequestRefused */
    public function withdraw(User $user): DiscountEligibilityRequest
    {
        $request = DB::transaction(function () use ($user) {
            $request = DiscountEligibilityRequest::query()
                ->where('user_id', $user->id)
                ->pending()
                ->lockForUpdate()
                ->first();

            if ($request === null) {
                throw new DiscountRequestRefused(404, 'messages.discount_request.nothing_to_withdraw');
            }

            $request->forceFill(['status' => DiscountEligibilityRequest::STATUS_WITHDRAWN])->save();

            return $request;
        });

        // Nobody will decide on it now, so there is no reason to keep the file.
        $this->proofs->purge($request);

        AuditLogger::record('billing.discount_request.withdrawn', [
            'actor' => $user,
            'category' => AdminAuditLog::CATEGORY_BILLING,
            'target' => $user,
            'summary' => 'Discount request withdrawn',
            'meta' => ['request_id' => $request->id],
        ]);

        return $request;
    }

    /**
     * Approve a pending request. If the user already pays through Paddle, the
     * discount goes on that subscription from its next charge (the first
     * charge after a trial); otherwise their next checkout opens with it.
     *
     * A Paddle failure does not undo the approval: the eligibility stands, and
     * the lookup's "apply discount" action retries the subscription.
     *
     * @return array{request: DiscountEligibilityRequest, applied: bool, apply_failed: bool}
     *
     * @throws DiscountRequestRefused
     */
    public function approve(DiscountEligibilityRequest $request, User $moderator, ?string $internalNote = null): array
    {
        $request = $this->decide($request, $moderator, DiscountEligibilityRequest::STATUS_APPROVED, [
            'internal_note' => $internalNote,
        ]);
        $user = $request->user;

        $applied = false;
        $applyFailed = false;
        $discountId = $this->subscriptionDiscounts->configuredDiscountId();
        $subscription = $user ? $this->subscriptionDiscounts->activePaddleSubscription($user) : null;

        if ($subscription !== null && $discountId !== null && ! $this->carriesDiscount($subscription)) {
            try {
                $this->subscriptionDiscounts->apply($subscription, $discountId);
                $request->forceFill([
                    'applied_subscription_id' => $subscription->id,
                    'discount_applied_at' => now(),
                ])->save();
                $applied = true;
            } catch (\Throwable $exception) {
                $applyFailed = true;
                Log::error('Approved discount could not be applied to the existing subscription', [
                    'discount_request_id' => $request->id,
                    'user_id' => $request->user_id,
                    'subscription_id' => $subscription->id,
                    'exception' => $exception,
                ]);
            }
        }

        AdminAuditLogger::log(
            'discount_request.approved',
            actor: $moderator,
            targetType: $user ?? User::class,
            targetId: $request->user_id,
            summary: 'Discount request approved',
            meta: array_filter([
                'request_id' => $request->id,
                'type' => $request->type,
                'subscription_id' => $applied ? $subscription?->id : null,
                'subscription_paddle_id' => $applied ? $subscription?->paddle_id : null,
                'applied_to_subscription' => $applied,
                'apply_failed' => $applyFailed ?: null,
            ], fn ($value) => $value !== null),
        );

        if ($user !== null) {
            // Said as a commitment either way: a Paddle failure above is
            // reported to the moderator, who retries before the next charge.
            Mail::to($user)->queue(new DiscountRequestApprovedEmail(
                $user,
                $request,
                $subscription,
                $this->approvalLink($request, $subscription),
            ));
        }

        return ['request' => $request->fresh(), 'applied' => $applied, 'apply_failed' => $applyFailed];
    }

    /** @throws DiscountRequestRefused */
    public function reject(DiscountEligibilityRequest $request, User $moderator, string $reason): DiscountEligibilityRequest
    {
        $request = $this->decide($request, $moderator, DiscountEligibilityRequest::STATUS_REJECTED, [
            'reason' => $reason,
        ]);

        AdminAuditLogger::log(
            'discount_request.rejected',
            actor: $moderator,
            targetType: $request->user ?? User::class,
            targetId: $request->user_id,
            summary: 'Discount request rejected',
            meta: [
                'request_id' => $request->id,
                'type' => $request->type,
                'reason' => $reason,
            ],
        );

        if ($request->user !== null) {
            Mail::to($request->user)->queue(new DiscountRequestRejectedEmail(
                $request->user,
                $request,
                front_url('/discount-request'),
            ));
        }

        return $request;
    }

    /**
     * Whether a subscription already carries the configured discount for
     * good, as last reported by Paddle's webhooks. A `one-off` discount, or
     * one with an end date, is not the recurring one this programme promises.
     */
    public function carriesDiscount(Subscription $subscription): bool
    {
        $discountId = $this->subscriptionDiscounts->configuredDiscountId();

        return $discountId !== null
            && $subscription->paddle_discount_id === $discountId
            && $subscription->discount_type !== 'one-off'
            && $subscription->discount_ends_at === null;
    }

    /**
     * Compare a subscription Paddle just reported with the eligibility on
     * file, and raise an alert when the two disagree. Nothing is written to
     * Paddle from here: a moderator fixes a mismatch from the user lookup.
     *
     * - A **new** subscription carrying the discount for someone never
     *   approved. The discount only reaches a checkout through a transaction
     *   the server created for an approved user, so this is a leak to look at.
     *   Later updates are not judged: that is where a moderator applying the
     *   discount by hand shows up.
     * - An approved user's live subscription that started without the
     *   discount (the checkout was opened before the approval), or lost it.
     */
    public function reconcileSubscription(Subscription $subscription, ?string $previousDiscountId, bool $created): void
    {
        $discountId = $this->subscriptionDiscounts->configuredDiscountId();
        if (! $this->isOffered() || $discountId === null) {
            return;
        }
        if ($subscription->type !== 'default'
            || str_starts_with((string) $subscription->paddle_id, \App\Service\Admin\AdminSubscriptionService::MANUAL_PREFIX)) {
            return;
        }

        $user = $subscription->billable;
        if (! $user instanceof User) {
            return;
        }

        $approved = $this->approvedFor($user);
        $alerts = app(\App\Service\Admin\AdminAlertService::class);

        if ($created && $subscription->paddle_discount_id === $discountId && $approved === null) {
            $alerts->raise(
                \App\Models\AdminAlert::TYPE_DISCOUNT_UNVERIFIED,
                'Discount on a subscription without an approved request',
                user: $user,
                reason: 'A new subscription carries the nonprofit/student discount, but its owner has no approved request.',
                severity: \App\Models\AdminAlert::SEVERITY_WARNING,
                target: $subscription,
                meta: ['subscription_paddle_id' => $subscription->paddle_id, 'discount_id' => $discountId],
            );

            return;
        }

        $live = in_array($subscription->status, ['active', 'trialing'], true);
        $lostIt = $previousDiscountId === $discountId;
        if ($approved !== null && $live && ($created || $lostIt) && ! $this->carriesDiscount($subscription)) {
            $alerts->raise(
                \App\Models\AdminAlert::TYPE_DISCOUNT_MISSING,
                'Approved nonprofit/student subscription without the discount',
                user: $user,
                reason: $created
                    ? 'The subscription started without the recurring discount. Apply it from the user lookup.'
                    : 'The subscription no longer carries the recurring discount. Apply it again from the user lookup.',
                severity: \App\Models\AdminAlert::SEVERITY_WARNING,
                target: $subscription,
                meta: [
                    'subscription_paddle_id' => $subscription->paddle_id,
                    'request_id' => $approved->id,
                    'discount_type' => $subscription->discount_type,
                ],
            );
        }
    }

    public static function maxProofKilobytes(): int
    {
        return max(1, (int) config('formy.discount_requests.max_proof_kb', 10240));
    }

    /** @throws DiscountRequestRefused */
    private function assertCanSubmit(User $user): void
    {
        $refusal = $this->refusalFor($user);
        if ($refusal !== null) {
            throw $refusal;
        }
    }

    private function refusalFor(User $user): ?DiscountRequestRefused
    {
        $requests = DiscountEligibilityRequest::query()->where('user_id', $user->id);

        if ((clone $requests)->approved()->exists()) {
            return new DiscountRequestRefused(409, 'messages.discount_request.already_approved');
        }

        if ((clone $requests)->pending()->exists()) {
            return new DiscountRequestRefused(409, 'messages.discount_request.already_pending');
        }

        $windowDays = max(1, (int) config('formy.discount_requests.submission_window_days', 30));
        $recent = (clone $requests)->where('created_at', '>=', now()->subDays($windowDays))->count();
        if ($recent >= max(1, (int) config('formy.discount_requests.max_submissions', 3))) {
            return new DiscountRequestRefused(429, 'messages.discount_request.too_many');
        }

        return null;
    }

    /**
     * Move a pending request to its decision, once. A second moderator acting
     * on the same request a moment later is told it was already decided
     * instead of overwriting the first decision.
     *
     * @param  array<string, mixed>  $attributes
     *
     * @throws DiscountRequestRefused
     */
    private function decide(DiscountEligibilityRequest $request, User $moderator, string $status, array $attributes): DiscountEligibilityRequest
    {
        return DB::transaction(function () use ($request, $moderator, $status, $attributes) {
            $current = DiscountEligibilityRequest::query()->whereKey($request->id)->lockForUpdate()->first();
            if ($current === null || ! $current->isPending()) {
                throw new DiscountRequestRefused(409, 'messages.discount_request.already_decided');
            }

            $current->forceFill([
                ...$attributes,
                'status' => $status,
                'decided_by_id' => $moderator->id,
                'decided_at' => now(),
            ])->save();

            return $current->load('user');
        });
    }

    private function notifySales(DiscountEligibilityRequest $request): void
    {
        $recipients = SalesMailbox::recipients();
        if ($recipients === []) {
            Log::warning('Discount request received with no sales recipient configured.', [
                'discount_request_id' => $request->id,
            ]);

            return;
        }

        try {
            Mail::to($recipients)->queue(new DiscountRequestReceivedMail($request->load('user')));
        } catch (\Throwable $exception) {
            // The request is saved and on the queue; a mail outage must not
            // tell the user it failed.
            report($exception);
        }
    }

    /**
     * Where the approval email sends the user: back to the checkout they were
     * looking at, or to billing settings when they already subscribe.
     */
    private function approvalLink(DiscountEligibilityRequest $request, ?Subscription $subscription): string
    {
        if ($subscription !== null) {
            return front_url('/home?user-settings=billing');
        }

        $family = in_array($request->plan_family, BillingHelper::selfServeFamilies(), true) ? $request->plan_family : null;
        if ($family === null) {
            return front_url('/pricing');
        }

        return front_url('/redirect/checkout?'.http_build_query([
            'plan' => $family,
            'yearly' => $request->plan_interval === 'yearly' ? 'true' : 'false',
            'source_surface' => 'email',
            'gate' => 'discount_approved_email',
        ]));
    }

    private function nextChargeAt(Subscription $subscription): ?string
    {
        if ($subscription->status === 'trialing' && $subscription->trial_ends_at !== null) {
            return $subscription->trial_ends_at->toIso8601String();
        }

        return null;
    }

    /** @return array<string, mixed> */
    private function presentForUser(DiscountEligibilityRequest $request): array
    {
        return [
            'id' => $request->id,
            'status' => $request->status,
            'type' => $request->type,
            'organization_name' => $request->organization_name,
            'registration_number' => $request->registration_number,
            'submitted_at' => $request->created_at?->toIso8601String(),
            'decided_at' => $request->decided_at?->toIso8601String(),
            'reason' => $request->status === DiscountEligibilityRequest::STATUS_REJECTED ? $request->reason : null,
            'applied_to_subscription' => $request->discount_applied_at !== null,
        ];
    }
}
