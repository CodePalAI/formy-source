<?php

namespace App\Models\Billing;

use App\Events\Billing\SubscriptionCreated;
use App\Events\Billing\SubscriptionUpdated;
use App\Models\Traits\TracksNativeEntitlements;
use App\Service\Plans\NativeEntitlementChanges;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;
use Laravel\Paddle\Subscription as CashierSubscription;

class Subscription extends CashierSubscription
{
    use HasFactory;
    use TracksNativeEntitlements;

    protected $dispatchesEvents = [
        'created' => SubscriptionCreated::class,
        'updated' => SubscriptionUpdated::class,
    ];

    protected function casts(): array
    {
        return [
            'past_due_email_context' => 'array',
            'last_payment_failure_at' => 'datetime',
            'paddle_status_updated_at' => 'datetime',
            'discount_ends_at' => 'datetime',
        ];
    }

    public static function booted(): void
    {
        // Dunning bookkeeping. Kept on the model rather than in a listener
        // because it must observe the *transition* — a queued listener
        // re-hydrates the model from the database and loses the dirty state.
        static::saving(function (Subscription $sub) {
            if (!$sub->isDirty('status')) {
                return;
            }

            if ($sub->status === 'past_due') {
                // Only stamp the first failure; retries keep re-saving `past_due`.
                $sub->past_due_since ??= Carbon::now();

                return;
            }

            // Left dunning (recovered, cancelled, paused…) — drop the whole
            // state so a future failure starts a fresh ladder.
            $sub->past_due_since = null;
            $sub->past_due_transaction_id = null;
            $sub->past_due_day3_notified_at = null;
            $sub->past_due_day7_notified_at = null;
            $sub->past_due_email_context = null;
        });

        static::saved(function (Subscription $sub) {
            $billable = $sub->billable;
            if ($billable && method_exists($billable, 'flushCache')) {
                $id = $billable->id;
                app(NativeEntitlementChanges::class)->defer(static fn () => \App\Models\User::find($id)?->flushCache());
            }

            // `saved` fires before syncOriginal(), so the pre-save values are
            // still readable here — including the markers just cleared above.
            if ($sub->wasChanged('status')
                && $sub->getOriginal('status') === 'past_due'
                && $sub->status === 'active') {
                $pastDueSince = $sub->getOriginal('past_due_since');

                // Announcing this is what stops the ladder: the recovered
                // event is an exit on the dunning automations, so a customer who
                // pays on day 4 never receives the day-7 chase.
                $sub->getConnection()->afterCommit(function () use ($sub, $pastDueSince) {
                    $current = $sub->fresh();

                    if ($current?->status === 'active') {
                        // Seat changes made while past due were never sent to
                        // Paddle (it rejects item changes then), so re-sync
                        // the seat line now that it will accept them.
                        if ($workspace = $current->user?->workspaces()->first()) {
                            \App\Jobs\Billing\WorkspaceUsersUpdated::dispatch($workspace);
                        }

                        app(\App\Service\Email\EmailEventBus::class)->dispatch(
                            'subscription.payment_recovered',
                            $current,
                            [
                                'past_due_since' => $pastDueSince
                                    ? Carbon::parse($pastDueSince)->toIso8601String()
                                    : null,
                            ],
                        );
                    }
                });
            }
        });

        static::deleted(function (Subscription $sub) {
            $billable = $sub->billable;
            if ($billable && method_exists($billable, 'flushCache')) {
                $id = $billable->id;
                app(NativeEntitlementChanges::class)->defer(static fn () => \App\Models\User::find($id)?->flushCache());
            }
        });
    }

    /**
     * The grant offers that put this (manual) subscription in place or
     * extended it: accepted, or since ended. Pending, declined and expired
     * offers never touched a subscription, so they are not part of its
     * history. {@see \App\Service\Billing\BillingSource} reads these to tell
     * the signature-form trial apart from a staff gift.
     */
    public function grantOffers(): HasMany
    {
        return $this->hasMany(ProGrantOffer::class, 'subscription_id')
            ->whereIn('status', [ProGrantOffer::STATUS_ACCEPTED, ProGrantOffer::STATUS_ENDED]);
    }

    /**
     * Compatibility shim for upstream call sites that read
     * `$subscription->user`. Cashier-Paddle stores the owner via the
     * polymorphic `billable` morph (not a `user_id` FK), but every
     * billable in Formy is a User, so we surface it here so existing
     * listeners (HandleSubscriptionCreated, RemoveWorkspaceGuestsIfNeeded)
     * keep working without per-call-site refactors.
     */
    public function getUserAttribute(): ?\App\Models\User
    {
        $billable = $this->billable;

        return $billable instanceof \App\Models\User ? $billable : null;
    }
}
