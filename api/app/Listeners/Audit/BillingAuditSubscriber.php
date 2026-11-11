<?php

namespace App\Listeners\Audit;

use App\Events\Billing\SubscriptionCreated;
use App\Events\Billing\SubscriptionUpdated;
use App\Service\Audit\AuditLogger;
use App\Models\User;
use App\Service\Revenue\RevenueMetricContract;
use Illuminate\Events\Dispatcher;
use Laravel\Paddle\Events\TransactionCompleted;
use Laravel\Paddle\Events\TransactionUpdated;

/**
 * Billing events: a subscription starting, changing state, a transaction
 * completing.
 *
 * These arrive from Paddle webhooks, which means there is no authenticated
 * user on the request — the row is written with a `system` actor and the
 * subscription's owner recorded in `meta` instead. Attributing a webhook to
 * whoever happened to be signed in would be worse than attributing it to
 * nobody.
 */
class BillingAuditSubscriber
{
    public function subscribe(Dispatcher $events): void
    {
        $events->listen(SubscriptionCreated::class, [self::class, 'handleSubscriptionCreated']);
        $events->listen(SubscriptionUpdated::class, [self::class, 'handleSubscriptionUpdated']);
        $events->listen(TransactionCompleted::class, [self::class, 'handleTransactionCompleted']);
        $events->listen(TransactionUpdated::class, [self::class, 'handleTransactionUpdated']);
    }

    public function handleSubscriptionCreated(SubscriptionCreated $event): void
    {
        $subscription = $event->subscription;

        AuditLogger::record('subscription.created', [
            'actor' => null,
            'target' => $subscription,
            'summary' => 'Subscription started.',
            'meta' => array_filter([
                'paddle_id' => $subscription->paddle_id ?? null,
                'status' => $subscription->status ?? null,
                'type' => $subscription->type ?? null,
                'billable_id' => $subscription->billable_id ?? null,
            ], static fn ($value) => $value !== null),
        ]);
    }

    public function handleSubscriptionUpdated(SubscriptionUpdated $event): void
    {
        $subscription = $event->subscription;
        $changed = array_values(array_diff(array_keys($subscription->getChanges()), ['updated_at']));

        if ($changed === []) {
            return;
        }

        // A cancellation is the state change anyone reading this log is
        // looking for, so it is named rather than buried in a change list.
        $cancelled = in_array('ends_at', $changed, true) && $subscription->ends_at !== null;

        AuditLogger::record($cancelled ? 'subscription.cancelled' : 'subscription.updated', [
            'actor' => null,
            'target' => $subscription,
            'summary' => $cancelled ? 'Subscription cancelled.' : 'Subscription updated.',
            'meta' => array_filter([
                'paddle_id' => $subscription->paddle_id ?? null,
                'status' => $subscription->status ?? null,
                'changed' => $changed,
                'ends_at' => $subscription->ends_at?->toIso8601String(),
            ], static fn ($value) => $value !== null),
        ]);
    }

    public function handleTransactionCompleted(TransactionCompleted $event): void
    {
        AuditLogger::record('transaction.completed', [
            'actor' => null,
            'target' => 'Transaction',
            'target_id' => $this->paddleId($event),
            'summary' => 'Provider transaction completed; capture and settlement not established.',
            'meta' => $this->transactionMeta($event),
        ]);
    }

    public function handleTransactionUpdated(TransactionUpdated $event): void
    {
        AuditLogger::record('transaction.updated', [
            'actor' => null,
            'target' => 'Transaction',
            'target_id' => $this->paddleId($event),
            'summary' => 'Provider transaction record updated.',
            'meta' => $this->transactionMeta($event),
        ]);
    }

    private function paddleId(object $event): ?string
    {
        $id = $event->transaction->paddle_id ?? null;

        return is_scalar($id) ? mb_substr((string) $id, 0, 64) : null;
    }

    /**
     * Only the scalars an operator can act on. The raw Paddle payload is
     * large, nested, and already retained by Paddle — mirroring it here would
     * spend the whole meta budget on one row.
     *
     * @return array<string, mixed>
     */
    private function transactionMeta(object $event): array
    {
        $transaction = $event->transaction;
        $billable = $event->billable ?? null;
        $owned = $billable instanceof User
            && $transaction->billable_type === $billable->getMorphClass()
            && (string) $transaction->billable_id === (string) $billable->getKey();

        return array_filter([
            'financial_contract' => RevenueMetricContract::VERSION,
            'evidence_source' => 'local_cashier_transaction',
            'status' => $transaction->status,
            'currency' => $transaction->currency,
            'original_total' => $transaction->getRawOriginal('total'),
            'original_tax' => $transaction->getRawOriginal('tax'),
            'billable_id' => $owned ? $billable->getKey() : null,
            'billable_type' => $owned ? $billable->getMorphClass() : null,
            'ownership' => $owned ? 'matched_user' : 'unmatched_or_non_user',
            'captured_payment' => 'unavailable',
            'settlement' => 'unavailable',
        ], static fn ($value) => $value !== null);
    }
}
