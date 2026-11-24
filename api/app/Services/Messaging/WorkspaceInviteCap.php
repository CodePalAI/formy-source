<?php

namespace App\Services\Messaging;

use Illuminate\Support\Facades\Cache;

/**
 * How much invitation mail one workspace may send us to send in an hour.
 *
 * Every invitation is mail leaving our domain, from our IP, to somebody who
 * never asked us for anything. The address is chosen entirely by the sender,
 * so a form plus a recipient list is an open relay with our reputation behind
 * it, and the damage from abusing it lands on every other workspace rather
 * than on the one that caused it. This cap is therefore deliberately
 * independent of plan limits: it protects us, not the customer's allowance.
 *
 * One counter covers every kind of invitation. Signing rounds and bulk fill
 * batches draw on the same allowance because they consume the same thing, and
 * separate counters would let a workspace double its outbound volume simply by
 * alternating between the two.
 *
 * Counted rather than enforced per-send: reaching the cap stops further
 * invitations, it does not fail the operation that was sending them. A
 * signing chain keeps its state, and a bulk batch keeps its unsent recipients
 * pending so the next attempt picks up exactly where this one stopped.
 */
class WorkspaceInviteCap
{
    public static function make(): self
    {
        return new self();
    }

    /**
     * Claim one invitation against this hour's allowance.
     *
     * @return bool false when the allowance is spent and the caller should stop
     */
    public function attempt(?int $workspaceId): bool
    {
        $limit = $this->limit();

        if ($limit <= 0 || $workspaceId === null) {
            return true;
        }

        $key = $this->key($workspaceId);

        // `add` then `increment` rather than get-then-put: the read and the
        // write have to be one operation or two concurrent claimants both see
        // the same count and both take the last slot. `add` is a no-op once
        // the key exists, so it only ever establishes the hour's counter.
        Cache::add($key, 0, now()->addHour());

        $used = (int) Cache::increment($key);

        if ($used > $limit) {
            // Put back what we took. Another claimant may increment between
            // these two statements, but every such claimant is over the limit
            // too and will decrement in turn, so the counter converges and
            // nobody is let through on the strength of the overshoot.
            Cache::decrement($key);

            return false;
        }

        return true;
    }

    /**
     * What is left of this hour's allowance, for callers that need to tell
     * somebody how far a batch will get before it pauses.
     */
    public function remaining(?int $workspaceId): int
    {
        $limit = $this->limit();

        if ($limit <= 0 || $workspaceId === null) {
            return PHP_INT_MAX;
        }

        return max(0, $limit - (int) Cache::get($this->key($workspaceId), 0));
    }

    private function limit(): int
    {
        // Read from the signing config because that is where it shipped and
        // where operators already know to look. The name is the historical
        // accident; the allowance it names is shared.
        return (int) config('signing.abuse.max_invitations_per_workspace_per_hour', 200);
    }

    private function key(int $workspaceId): string
    {
        return sprintf('signing:invites:%d:%s', $workspaceId, now()->format('YmdH'));
    }
}
