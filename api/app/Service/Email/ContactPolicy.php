<?php

namespace App\Service\Email;

use App\Models\Email\EmailMessage;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;

/**
 * The single answer to "may we contact this person right now".
 *
 * Both halves of that question already had good implementations.
 * {@see EmailContactCeiling} knows how much mail somebody has had;
 * {@see EmailSendWindow} knows whether it is a reasonable hour. Neither was the
 * problem. The problem was that exactly one caller in the product consulted
 * either of them — the automation engine — and every direct `notify()` and
 * `Mail::send()` went around both. A ceiling of "one governed email a day" was
 * switched on and correct while an account received four emails in an hour,
 * because none of the four came through the engine.
 *
 * So this is not new policy. It is the existing policy with one door instead of
 * a door and three open windows:
 *
 *  - Planners call {@see reserve()} before deciding to send. A refusal carries
 *    the moment to retry, so a held step is rescheduled rather than dropped.
 *  - {@see \App\Listeners\Email\EnforceContactPolicy} calls {@see decide()} at
 *    the transport boundary, catching anything that never asked.
 *
 * It reads the initiation axis rather than the category, which is what lets a
 * verification reminder be transactional for consent and still spend budget.
 */
class ContactPolicy
{
    /**
     * How long a reservation stays valid.
     *
     * Long enough for a queued mail job to actually run, short enough that a
     * planner which decided to send and then crashed does not leave a person's
     * budget quietly spent for the rest of the day.
     */
    private const RESERVATION_TTL_MINUTES = 30;

    public function __construct(
        private readonly EmailContactCeiling $ceiling,
        private readonly EmailSendWindow $window,
    ) {
    }

    /**
     * Whether the *budget* has anything to say about this kind of email.
     *
     * Only proactive mail is governed. Requested and reactive mail is the
     * product working — a reset link, a form-submission notification, "your
     * first response is in" — and holding one back to protect a volume budget
     * breaks the product to spare the inbox.
     *
     * Note the narrowness. This governs the ceiling only, not the whole policy.
     * Quiet hours keep their own axis — see {@see decide()}.
     */
    public function governs(?string $initiation): bool
    {
        return $initiation === EmailMessage::INITIATION_PROACTIVE;
    }

    /**
     * May this email go out now, and if not, when?
     *
     * @param  array  $windowOverrides  Per-journey quiet-hours overrides, as
     *                                  accepted by {@see EmailSendWindow}.
     * @param  ?int  $ignoreMessageId  A ledger row to leave out of the budget.
     *                                 The transport gate needs this: by the
     *                                 time it runs, the row for the message it
     *                                 is judging already exists.
     * @param  ?Carbon  $triggeredAt  When the thing this email answers
     *                                happened. For a journey, its enrolment.
     *                                Only read for reactive mail; see
     *                                {@see isFreshReaction()}.
     */
    public function decide(
        ?User $user,
        ?string $category,
        ?string $initiation,
        ?Carbon $now = null,
        array $windowOverrides = [],
        ?int $ignoreMessageId = null,
        ?Carbon $triggeredAt = null,
    ): ContactPolicyDecision {
        $now ??= now();

        // The two halves read different axes, and conflating them was the
        // mistake worth naming. The *clock* is mostly a property of the
        // category: a password reset must arrive at 3am, a thirty-day drip
        // must not. `email.send_window.categories` encodes that, so the window
        // is asked on the same terms it always was.
        //
        // With one exception, made after a real signup at 21:09 got its
        // welcome at 11:10 the next morning, fourteen hours after creating
        // the form the welcome invited him to create. A reply to something
        // the person did minutes ago reaches somebody who is awake, so fresh
        // reactive mail skips quiet hours. It does not skip Shabbat or the
        // festivals, and it does not skip a journey's own quiet hours. Once
        // the reply is no longer fresh it waits like everything else.
        //
        // The *budget* is a property of initiation: how much mail we have
        // chosen to push at somebody. Mail they asked for or earned spends
        // nothing.
        //
        // Deliberately checked in this order. A blocked hour is true for
        // everybody; a spent budget is true only for this person. Reporting the
        // more general reason first makes the admin explanation read the way an
        // operator would ask it.
        if ($this->isFreshReaction($initiation, $triggeredAt, $now)) {
            $windowOverrides = $this->window->forFreshReaction($windowOverrides);
        }

        if ($category !== null) {
            $blocked = $this->window->blockReason($category, $now, $windowOverrides);

            if ($blocked !== null) {
                return ContactPolicyDecision::held(
                    $blocked,
                    $this->window->nextOpening($category, $now, $windowOverrides),
                );
            }
        }

        if (! $this->governs($initiation)) {
            return ContactPolicyDecision::allowed();
        }

        $until = $this->ceiling->holdUntil($user, $category, $initiation, $now, $ignoreMessageId);

        if ($until !== null) {
            return ContactPolicyDecision::held('contact_ceiling', $until);
        }

        return ContactPolicyDecision::allowed();
    }

    /**
     * Whether this is a reply to something the person did moments ago.
     *
     * Reactive mail only, judged at most `email.send_window.reactive_fresh_minutes`
     * after its trigger. The clock starts at the trigger and not at the
     * evaluation, so a run that was itself held overnight does not become
     * fresh again when it is retried at 02:00.
     */
    public function isFreshReaction(?string $initiation, ?Carbon $triggeredAt, ?Carbon $now = null): bool
    {
        if ($initiation !== EmailMessage::INITIATION_REACTIVE || $triggeredAt === null) {
            return false;
        }

        $minutes = (int) config('email.send_window.reactive_fresh_minutes', 30);

        if ($minutes <= 0) {
            return false;
        }

        return ($now ?? now())->lessThanOrEqualTo($triggeredAt->copy()->addMinutes($minutes));
    }

    /**
     * Decide, and if the answer is yes, take the slot.
     *
     * The check-then-send in the engine was a `SELECT` followed by a send, with
     * nothing between them. Two runs for the same person on one scheduler tick
     * both read a budget with room and both sent — which is the mechanism
     * behind two byte-identical emails a second apart, and no amount of tuning
     * the limits fixes it.
     *
     * The atomic claim below closes that: `Cache::add` is a single operation
     * that succeeds for exactly one caller. It covers the cooldown window,
     * which is the one where the race is both likely and visible; the weekly
     * and monthly budgets stay ledger-counted, because losing that race costs
     * one email inside a window that still has room.
     *
     * A refusal returns the same shape as {@see decide()}, so a caller
     * rescheduling on `retryAt` needs no special case for a lost race.
     */
    public function reserve(
        ?User $user,
        ?string $category,
        ?string $initiation,
        ?Carbon $now = null,
        array $windowOverrides = [],
        ?int $ignoreMessageId = null,
        ?Carbon $triggeredAt = null,
    ): ContactPolicyDecision {
        $decision = $this->decide($user, $category, $initiation, $now, $windowOverrides, $ignoreMessageId, $triggeredAt);

        // Nothing to claim for mail the budget does not govern. A password
        // reset that took a slot would silence the day's one proactive email
        // for a person who did nothing but forget their password.
        if (! $decision->allowed || $user === null || ! $this->governs($initiation)) {
            return $decision;
        }

        $now ??= now();
        $cooldownHours = $this->ceiling->cooldownHours();

        if ($cooldownHours <= 0) {
            return $decision->withToken($this->issueToken($user));
        }

        $claimed = Cache::add(
            $this->slotKey($user->id),
            $now->toIso8601String(),
            $now->copy()->addHours($cooldownHours),
        );

        if (! $claimed) {
            // Somebody else took the slot between the read and here. The
            // cooldown is the binding window, so it reopens a cooldown from
            // whenever that send happened — approximated forward from now,
            // which is at most seconds later and never too early.
            return ContactPolicyDecision::held(
                'contact_ceiling',
                $now->copy()->addHours($cooldownHours),
            );
        }

        return $decision->withToken($this->issueToken($user));
    }

    /**
     * Mint a receipt for a send a human explicitly asked for, without taking a
     * slot.
     *
     * Three callers need this and they are all the same case: an administrator
     * resending a failed email, an administrator sending themselves a test, an
     * engineer running the console test-send command. The budget exists to stop
     * *us* from over-contacting somebody on our own initiative. A person
     * clicking "resend" is the opposite situation, and a resend refused because
     * the original already spent the day's slot would be the feature failing at
     * precisely the moment it is used.
     *
     * No slot is taken, so an operator action cannot silence the automated mail
     * that was going to reach the same person later.
     */
    public function authorise(?User $user): ?string
    {
        return $user === null ? null : $this->issueToken($user);
    }

    /**
     * Hand back a slot taken by a send that then did not happen.
     *
     * Without this a failed render or a suppressed recipient would silence the
     * person for a day over an email they never received.
     */
    public function release(?User $user): void
    {
        if ($user !== null) {
            Cache::forget($this->slotKey($user->id));
        }
    }

    /**
     * Whether a receipt presented at the transport boundary is one of ours.
     *
     * The token is stored rather than signed because it has to be single-use:
     * a mail job that retries three times must not be able to present the same
     * receipt three times and spend one slot on three emails.
     */
    public function consumeToken(?string $token): bool
    {
        if ($token === null || $token === '') {
            return false;
        }

        return Cache::pull($this->tokenKey($token)) !== null;
    }

    private function issueToken(User $user): string
    {
        $token = bin2hex(random_bytes(16));

        Cache::put(
            $this->tokenKey($token),
            $user->id,
            now()->addMinutes(self::RESERVATION_TTL_MINUTES),
        );

        return $token;
    }

    private function slotKey(int $userId): string
    {
        return 'email.contact-policy.slot:' . $userId;
    }

    private function tokenKey(string $token): string
    {
        return 'email.contact-policy.token:' . $token;
    }
}
