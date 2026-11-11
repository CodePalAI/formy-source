<?php

namespace App\Service\Email;

use App\Models\Email\EmailMessage;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Database\Eloquent\Builder;

/**
 * How much mail one person may receive from us, across everything.
 *
 * The rest of the email system reasons about a single journey at a time: this
 * automation may send this step, this broadcast matches this audience, this
 * recovery stage has one message left. Each of those is individually
 * reasonable and none of them can see the others. The felt experience of
 * being emailed is the sum, and until now nothing measured the sum.
 *
 * Two things make that gap matter more than it used to. A drip that runs for
 * thirty days is alive long enough to collide with anything an operator sends
 * by hand, and a campaign audience like "never created a form" selects for
 * exactly the people a drip is already working on. Without a ceiling the two
 * stack, and the person who was least engaged to begin with receives the most
 * mail — which is both the worst outcome for them and the fastest route to a
 * spam complaint.
 *
 * Scope is deliberately narrow in two directions:
 *
 *  - **Only proactive mail is governed.** A password reset, a verification
 *    link, the notification that somebody answered your form: those are the
 *    account working, and holding one back to protect a volume budget would
 *    break the product to spare the inbox. They do not count toward the
 *    ceiling either, so a busy form owner does not lose their nudges because
 *    their form is doing well.
 *
 *  - **It holds automated mail, not human mail.** The automation engine
 *    reschedules a step when the ceiling is full; a broadcast an admin wrote, reviewed and sent is an act of intent; the drip is a
 *    standing instruction. When they collide the standing instruction yields.
 *    The broadcast still consumes budget, so the drip goes quiet around it.
 *
 * Windows roll rather than align to the calendar. A calendar day would permit
 * two emails eight hours apart on either side of midnight and call it one a
 * day.
 */
class EmailContactCeiling
{
    /**
     * The one kind of email the ceiling governs.
     *
     * This used to be a category list — lifecycle and marketing — and it was
     * the right idea read off the wrong column. Category answers whether an
     * unsubscribe stops an email; it was being asked whether we chose to send
     * it, which is a different question that mostly gave the same answer.
     *
     * Mostly, but not always, and the exception is the case that matters. A
     * verification reminder has to reach somebody who opted out of marketing,
     * so it is transactional — and under the old rule that made it exempt from
     * the budget, free to arrive on top of everything else. Reading the
     * initiation axis instead puts it inside the budget where it belongs,
     * without touching what an unsubscribe does to it.
     *
     * Requested and reactive mail is neither held nor counted. Not counting it
     * is the part that matters: a person whose form is going well would
     * otherwise spend their whole budget on congratulations and fall silent
     * afterwards. The ceiling bounds how often we interrupt somebody who has
     * not asked for anything, and measuring that against mail they provoked
     * would answer a different question.
     */
    private const GOVERNED_INITIATION = EmailMessage::INITIATION_PROACTIVE;

    private const HOURS_PER_WEEK = 168;

    private const HOURS_PER_MONTH = 720;

    public function enabled(): bool
    {
        return (bool) config('email.contact_ceiling.enabled', true);
    }

    /**
     * Whether mail of this initiation is subject to the ceiling at all.
     */
    public function governs(?string $initiation): bool
    {
        return $initiation === self::GOVERNED_INITIATION;
    }

    /**
     * When this person may next receive governed mail, or null for "now".
     *
     * Null is the answer in every case where the ceiling has nothing to say —
     * disabled, requested, reactive, or no recipient on file — so callers can
     * treat a non-null return as the single meaning "hold until this moment".
     *
     * `$category` is accepted but no longer decides anything here; it stays in
     * the signature because the caller has it and the admin explanation reads
     * better when the two axes travel together.
     */
    public function holdUntil(
        ?User $user,
        ?string $category,
        ?string $initiation = null,
        ?Carbon $now = null,
        ?int $ignoreMessageId = null,
    ): ?Carbon {
        if ($user === null || ! $this->enabled() || ! $this->governs($initiation)) {
            return null;
        }

        $now ??= now();

        $holds = [
            // The cooldown is the same rule as the other two with a limit of
            // one: no second governed email inside the window, whatever the
            // longer budgets still allow.
            $this->windowHold($user->id, $now, $this->cooldownHours(), 1, $ignoreMessageId),
            $this->windowHold($user->id, $now, self::HOURS_PER_WEEK, $this->maxPerWeek(), $ignoreMessageId),
            $this->windowHold($user->id, $now, self::HOURS_PER_MONTH, $this->maxPerMonth(), $ignoreMessageId),
        ];

        $until = null;

        foreach ($holds as $hold) {
            if ($hold !== null && ($until === null || $hold->greaterThan($until))) {
                $until = $hold;
            }
        }

        return $until !== null && $until->isAfter($now) ? $until : null;
    }

    /**
     * How many governed emails this person was sent since a given moment.
     *
     * Exposed for the admin surfaces, which have to be able to show the number
     * the engine is actually deciding on rather than a second count computed a
     * slightly different way.
     */
    public function contactsSince(User $user, Carbon $since): int
    {
        return $this->query($user->id)
            ->where('created_at', '>=', $since)
            ->count();
    }

    public function cooldownHours(): int
    {
        return (int) config('email.contact_ceiling.cooldown_hours', 24);
    }

    public function maxPerWeek(): int
    {
        return (int) config('email.contact_ceiling.max_per_week', 3);
    }

    public function maxPerMonth(): int
    {
        return (int) config('email.contact_ceiling.max_per_month', 6);
    }

    /**
     * When a single rolling window next has room, or null if it has room now.
     *
     * Answered by finding the created_at of the Nth most recent contact inside
     * the window: if there is no Nth the budget is not spent, and if there is,
     * room opens the moment that message ages out. Computing the exact
     * reopening rather than retrying in an hour matters because a held run is
     * re-read on every scheduler tick — an approximate answer is either
     * wasteful or late, and this one is neither.
     */
    private function windowHold(
        int $userId,
        Carbon $now,
        int $windowHours,
        int $max,
        ?int $ignoreMessageId = null,
    ): ?Carbon {
        // A non-positive limit disables the window rather than blocking
        // everything: operators reach for 0 to mean "off", and the alternative
        // reading would silence a person permanently.
        if ($windowHours <= 0 || $max <= 0) {
            return null;
        }

        $nth = $this->query($userId, $ignoreMessageId)
            ->where('created_at', '>=', $now->copy()->subHours($windowHours))
            ->orderByDesc('created_at')
            ->offset($max - 1)
            ->limit(1)
            ->value('created_at');

        if ($nth === null) {
            return null;
        }

        return Carbon::parse($nth)->addHours($windowHours);
    }

    /**
     * Proactive mail that reached a transport, for one person.
     *
     * `attempted()` is the same denominator the delivery figures use: a message
     * the consent gate blocked was never received, and counting it here would
     * let a suppression silence somebody twice over.
     *
     * `$ignoreMessageId` exists for the transport gate, which runs after the
     * ledger row for the message it is judging has already been written. Asked
     * without it, a cooldown whose limit is one would find that row, conclude
     * the budget is spent, and cancel every proactive email in the product.
     *
     * The join onto reactive automation triggers that used to live here is
     * gone. It was inferring, from the journey that produced a message, a fact
     * the message can now simply state — and inference could only ever answer
     * for automation-sent mail, which is precisely why every direct send
     * escaped the budget.
     */
    private function query(int $userId, ?int $ignoreMessageId = null): Builder
    {
        return EmailMessage::query()
            ->where('user_id', $userId)
            ->when($ignoreMessageId !== null, fn (Builder $query) => $query->whereKeyNot($ignoreMessageId))
            ->proactive()
            ->attempted();
    }
}
