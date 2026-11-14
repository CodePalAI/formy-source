<?php

namespace App\Service\Email;

use Illuminate\Support\Carbon;

/**
 * What the contact policy decided, and why.
 *
 * The "why" is not decoration. An operator looking at an account that stopped
 * receiving mail has to be able to tell "the budget is spent until Thursday"
 * from "it is Shabbat" from "they unsubscribed", and those three have entirely
 * different answers. A boolean would make all of them look like a bug.
 */
class ContactPolicyDecision
{
    private function __construct(
        public readonly bool $allowed,
        public readonly ?string $reason = null,
        public readonly ?Carbon $retryAt = null,
        public readonly ?string $token = null,
    ) {
    }

    public static function allowed(): self
    {
        return new self(allowed: true);
    }

    /**
     * Not now, but at a stated moment.
     *
     * Always a moment, never just "no". A held step is rescheduled rather than
     * dropped: an activation nudge that silently disappears because it came due
     * on a Saturday is a worse failure than one arriving on Saturday night.
     *
     * In the application's timezone, whatever the caller computed it in. The
     * send window works in Asia/Jerusalem, and Eloquent writes a Carbon's wall
     * clock without converting it: 08:09 Jerusalem was stored as 08:09 UTC, so
     * every held message went out three hours late (11:09 in summer).
     */
    public static function held(string $reason, Carbon $retryAt): self
    {
        return new self(
            allowed: false,
            reason: $reason,
            retryAt: $retryAt->copy()->setTimezone(config('app.timezone') ?: 'UTC'),
        );
    }

    public function withToken(string $token): self
    {
        return new self(
            allowed: $this->allowed,
            reason: $this->reason,
            retryAt: $this->retryAt,
            token: $token,
        );
    }

    /**
     * @return array<string, mixed>
     */
    public function toLog(): array
    {
        return array_filter([
            'allowed' => $this->allowed,
            'reason' => $this->reason,
            'retry_at' => $this->retryAt?->toIso8601String(),
        ], static fn ($value) => $value !== null);
    }
}
