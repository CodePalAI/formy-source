<?php

namespace App\Jobs\Form\Concerns;

use App\Models\Forms\AI\AiFormCompletion;
use App\Service\AI\AiCompletionAcceptance;

/**
 * Give back the generation a customer paid for and did not receive.
 *
 * The monthly allowance is charged when the request is accepted, not when the
 * job succeeds — that ordering is deliberate, and it is what stops a burst of
 * concurrent requests from overshooting the cap. The cost of it is that an
 * accepted request which then fails has still been charged, and being billed
 * for an error is indefensible in a feature whose most common complaint is
 * that the allowance runs out.
 */
trait RefundsFailedAiGeneration
{
    /**
     * How many turns that changed nothing are given back in one period.
     *
     * The refund exists so an owner is not billed for answers about the
     * product, and the conversation behind it burned four consecutive messages
     * on one question. Six is comfortably above a bad run and well below a
     * free-forever chat channel: every one of those turns is a model call we
     * pay for, so an uncapped refund is an uncapped bill.
     *
     * Past the cap the turn is charged. It is still answered.
     */
    private const MAX_EMPTY_TURN_REFUNDS_PER_PERIOD = 6;

    /**
     * Refund the completion's charge, once.
     *
     * `onError()` is reachable twice for one failure — from the `catch` inside
     * `handle()` and again from Laravel's `failed()` hook — so the refund is
     * guarded on the row rather than on the call. Only the attempt that wins
     * the claim gives the credit back. Call it *before* writing the failed
     * status.
     *
     * A completion that was never charged takes the other branch. A generation
     * built from a document read rides on that read's charge, so refunding it
     * would decrement a counter it never incremented — handing back a
     * generation the author did pay for and still holds. What it gets instead
     * is its claim on the read released, so the retry rides free too: the read
     * was bought to produce one form, and a failure on our side is not the
     * author spending it.
     */
    protected function refundFailedGeneration(): void
    {
        if ($this->completion->wasRefunded()) {
            return;
        }

        if ($this->completion->status === AiFormCompletion::STATUS_FAILED) {
            return;
        }

        if (! $this->completion->wasCharged()) {
            $this->completion->update(['source_completion_id' => null]);

            return;
        }

        // The completion row is created in the same request that charges the
        // allowance, so its `created_at` is the period the charge landed in.
        if (! $this->claimRefund(AiFormCompletion::REFUND_REASON_FAILURE)) {
            return;
        }

        AiCompletionAcceptance::refundCharge(
            $this->completion,
            $this->completion->user,
            $this->completion->created_at,
            AiFormCompletion::REFUND_REASON_FAILURE,
        );
    }

    /**
     * Refund a turn that answered in words and did nothing else.
     *
     * The allowance is sold as edits to a form. A turn that changed no block
     * and put no form-level change to the owner did not spend one — whatever
     * the model wrote back, the form is byte-for-byte what it was.
     *
     * This is not a courtesy. The conversation that prompted it spent four
     * consecutive messages asking where a field id lives, got four answers that
     * were wrong about the product, and paid for each. Charging for that is
     * charging a customer to be misinformed about the thing they are being
     * charged for.
     *
     * A turn carrying `proposals` is deliberately excluded. It produced work
     * that is waiting on a decision the owner has not made yet; the change is
     * held back, not absent.
     *
     * @param  array<int, mixed>  $changes
     * @param  array<int, mixed>  $proposals
     */
    protected function refundIfNothingHappened(array $changes, array $proposals): void
    {
        if ($this->completion->wasRefunded() || $changes !== [] || $proposals !== []) {
            return;
        }

        if (! $this->completion->wasCharged() || $this->emptyTurnRefundsUsed() >= self::MAX_EMPTY_TURN_REFUNDS_PER_PERIOD) {
            return;
        }

        if (! $this->claimRefund(AiFormCompletion::REFUND_REASON_NO_CHANGE)) {
            return;
        }

        AiCompletionAcceptance::refundCharge(
            $this->completion,
            $this->completion->user,
            $this->completion->created_at,
            AiFormCompletion::REFUND_REASON_NO_CHANGE,
        );
    }

    /**
     * No-change refunds already given to this owner in the period being charged.
     *
     * Counted by when each generation was *charged*, not when it was given
     * back, so the cap protects the same monthly allowance the credit lands in.
     * A turn charged on 31 August and refunded on 1 September credits August,
     * and counting it against September would let the cap be walked past at
     * every month boundary.
     *
     * Only no-change refunds are counted. A refund for a generation that failed
     * on our side is not the owner spending anything, and letting it fill this
     * cap would mean an outage on the provider's side quietly turns their next
     * questions back into billable turns — charging a customer for our own bad
     * afternoon.
     */
    private function emptyTurnRefundsUsed(): int
    {
        if ($this->completion->user_id === null) {
            return 0;
        }

        return AiFormCompletion::where('user_id', $this->completion->user_id)
            ->where('id', '!=', $this->completion->id)
            ->where('refund_reason', AiFormCompletion::REFUND_REASON_NO_CHANGE)
            ->whereBetween('created_at', [
                $this->completion->created_at->copy()->startOfMonth(),
                $this->completion->created_at->copy()->endOfMonth(),
            ])
            ->count();
    }

    /**
     * Take ownership of this row's one refund, and say why it was given.
     *
     * Written before the credit is applied, and written as a conditional
     * update so the decision is the database's rather than this process's. Two
     * attempts at the same completion — the `catch` and the `failed()` hook,
     * or a retry racing its predecessor — both reach here, and exactly one
     * finds `refunded_at` still null. The loser returns false and applies
     * nothing, so the allowance cannot be credited twice for one turn.
     *
     * A read-then-write guard could not promise that: both attempts would read
     * "not yet refunded" before either wrote.
     *
     * The order matters in the other direction too. A crash between the stamp
     * and the credit costs the customer one turn; the reverse leaves a credit
     * with nothing recording it, claimable again on every retry.
     */
    private function claimRefund(string $reason): bool
    {
        $claimed = AiFormCompletion::whereKey($this->completion->getKey())
            ->whereNull('refunded_at')
            ->update([
                'refunded_at' => $refundedAt = now(),
                'refund_reason' => $reason,
            ]);

        if ($claimed === 0) {
            return false;
        }

        $this->completion->forceFill([
            'refunded_at' => $refundedAt,
            'refund_reason' => $reason,
        ])->syncOriginal();

        return true;
    }
}
