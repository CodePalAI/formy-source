<?php

namespace App\Console\Commands;

use App\Models\Email\EmailAutomationRun;
use App\Models\User;
use App\Service\Email\EmailEventBus;
use App\Service\Email\Recovery\RecoveryPolicy;
use App\Service\Email\Recovery\RecoveryStage;
use App\Service\Email\Recovery\RecoveryStateResolver;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;

/**
 * Time-delayed onboarding "activation" checks. Runs every few minutes (see
 * {@see \App\Console\Kernel}) and, for each user that crosses a window,
 * announces a single trigger on {@see EmailEventBus} so an internal automation
 * can nudge them by email.
 *
 * The windows, the claim markers and the mutual exclusion below predate the
 * email engine and are unchanged by it. Only the last line of each branch moved
 * — from POSTing to Make.com to announcing an event — because deciding *who*
 * qualifies is product logic and has nothing to do with how the mail is sent.
 *
 *  - 1 hour after registration: if the user has NOT created a form, send ONE
 *    webhook (`reason` = `didnt_create_form`). Users who have already built
 *    something get nothing.
 *  - 1 day after registration: if the user has created at least one form
 *    (verified or not), send a webhook (`reason` = created_form_day1).
 *
 * This window used to nudge unverified users too, one hour after the
 * verification mail itself. That branch is gone. To read "please verify your
 * address" you have to open your inbox, and if you had opened your inbox you
 * would have seen the link sitting there from an hour earlier — so the only
 * case it could help is the first mail not arriving, and a second mail from
 * the same sender to the same inbox is the worst available remedy for that.
 * Meanwhile the product already blocks publishing on verification, shows a
 * persistent dashboard banner, and puts a one-tap resend on both, which
 * reaches the person where they demonstrably are.
 *
 * The reminder for people who never come back moved to the one-day window
 * instead of disappearing. Recovery says this better and says it first, but
 * recovery ships disabled, and a reminder that only exists once an operator
 * turns something on is not a backstop. A day later is far enough to be a
 * second attempt rather than an echo, and a day of being unable to publish is
 * the evidence the first mail did not land.
 *
 * Each window is evaluated at most once per user via the
 * `activation_1h_checked_at` / `activation_1d_checked_at` markers, so the
 * command is safe to run repeatedly; overlaps are additionally guarded in the
 * scheduler with `withoutOverlapping()`.
 *
 * Both windows defer while somebody is at the keyboard. A nudge about not
 * having built a form yet is worse than silence if it lands while they are
 * building one, and the marker is deliberately left unclaimed in that case so
 * the next run reconsiders. The lookback bounds above turn that into a
 * bounded defer: somebody who is busy every single time we look never needed
 * the nudge, and eventually ages out of the window rather than being held
 * forever.
 *
 * Both windows also hand over to recovery for the cohort it owns, which means
 * that for every account registered since recovery was switched on this
 * command now decides nothing at all. That is the intended end state: it
 * drains the pre-cohort population and stops.
 *
 * A naming hazard worth keeping in sight, because it is what made the 1d
 * window harmful rather than merely redundant. This command is the only thing
 * in the product that announces `user.activated`, and what it actually means
 * is "the 1d sweep found a form on this account" — not activation in the sense
 * the rest of the system uses, which is {@see RecoveryStage::Activated}: a
 * published form that has received a genuine response. Four journeys treat the
 * event as a reason to exit, written against the second meaning and fired with
 * the first. The handoff below stops the collision for everybody recovery
 * owns; the event keeps its misleading name until there is a reader for the
 * honest one.
 *
 * Only user-scoped journeys were ever reachable by that exit, because
 * {@see EmailEventBus::applyExits()} matches a run's subject and this event
 * carries a User. Form-scoped journeys such as `recovery.first-response` were
 * never closed by it despite listing it. Worth knowing before anybody
 * "corrects" the event to carry a Form.
 */
class SendActivationWebhooks extends Command
{
    protected $signature = 'formy:send-activation-webhooks';

    protected $description = 'Fire delayed onboarding email triggers (1h: no form yet, 1d: created a form)';

    /**
     * Only look back a bounded window so a long scheduler outage can never
     * trigger a retroactive flood of stale onboarding email.
     */
    private const ONE_HOUR_LOOKBACK_DAYS = 2;

    private const ONE_DAY_LOOKBACK_DAYS = 3;

    public function __construct(
        private readonly EmailEventBus $events,
        private readonly RecoveryPolicy $recovery,
        private readonly RecoveryStateResolver $resolver,
    ) {
        parent::__construct();
    }

    public function handle(): int
    {
        $oneHour = $this->processOneHourWindow();
        $oneDay = $this->processOneDayWindow();

        $this->line("1h window: {$oneHour} trigger(s) fired");
        $this->line("1d window: {$oneDay} trigger(s) fired");

        return Command::SUCCESS;
    }

    /**
     * One hour after registration: nudge users who have not created a form
     * yet. Exactly one webhook per user.
     */
    private function processOneHourWindow(): int
    {
        $now = Carbon::now();
        $queued = 0;

        User::query()
            ->whereNull('activation_1h_checked_at')
            ->where('created_at', '<=', $now->copy()->subHour())
            ->where('created_at', '>=', $now->copy()->subDays(self::ONE_HOUR_LOOKBACK_DAYS))
            ->chunkById(200, function ($users) use (&$queued) {
                foreach ($users as $user) {
                    // Before the claim, not after: a claimed marker is final,
                    // and "they were busy just now" is a reason to look again
                    // in a few minutes rather than a decision about the user.
                    if ($this->resolver->isActiveNow($user, $this->recovery)) {
                        continue;
                    }

                    // Quiet hours hold the welcome and this nudge alike, and
                    // both were released at 08:00 in no particular order: an
                    // evening signup was told "you haven't built a form yet"
                    // before being welcomed. Left unclaimed, like the check
                    // above, so the next run looks again once the welcome is out.
                    if ($this->welcomeStillPending($user)) {
                        continue;
                    }

                    if (! User::query()->whereKey($user->id)
                        ->whereNull('activation_1h_checked_at')
                        ->update(['activation_1h_checked_at' => Carbon::now()])) {
                        continue;
                    }

                    // Recovery owns the first-activation nudges for its cohort,
                    // and it says the same thing this branch does — only
                    // sooner, with a follow-up, and with a check that the person
                    // is not mid-session. Both systems running would mean two
                    // emails about one problem within the hour.
                    //
                    // The marker above is claimed either way. This window
                    // genuinely was evaluated for this user; recording anything
                    // else would leave them queued for a decision that has
                    // already been made.
                    if ($this->recovery->owns($user->created_at)) {
                        continue;
                    }

                    // An unverified account is not told it has built nothing.
                    // It has an earlier blocker, the product is already saying
                    // so on screen, and naming the later problem first is how
                    // somebody ends up fixing neither.
                    if (is_null($user->email_verified_at)) {
                        continue;
                    }

                    // An untouched draft the editor kept by itself is not a built form.
                    if (! $user->forms()->authored()->exists()) {
                        $this->events->dispatch('user.no_form_created', $user, ['stage' => '1h']);
                        $queued++;
                    }
                }
            });

        return $queued;
    }

    private function welcomeStillPending(User $user): bool
    {
        return EmailAutomationRun::query()
            ->where('user_id', $user->id)
            ->where('status', EmailAutomationRun::STATUS_ACTIVE)
            ->where('is_shadow', false)
            ->whereHas('automation', fn ($query) => $query->where('trigger_event', 'user.registered'))
            ->exists();
    }

    /**
     * One day after registration: celebrate / follow up with users who have
     * created at least one form.
     */
    private function processOneDayWindow(): int
    {
        $now = Carbon::now();
        $queued = 0;

        User::query()
            ->whereNull('activation_1d_checked_at')
            ->where('created_at', '<=', $now->copy()->subDay())
            ->where('created_at', '>=', $now->copy()->subDays(self::ONE_DAY_LOOKBACK_DAYS))
            ->chunkById(200, function ($users) use (&$queued) {
                foreach ($users as $user) {
                    if ($this->resolver->isActiveNow($user, $this->recovery)) {
                        continue;
                    }

                    if (! User::query()->whereKey($user->id)
                        ->whereNull('activation_1d_checked_at')
                        ->update(['activation_1d_checked_at' => Carbon::now()])) {
                        continue;
                    }

                    // The other half of the handoff the 1h window already does.
                    // Without it this window fired for recovery's cohort too,
                    // and `user.activated` is an exit event on four journeys —
                    // so a person who created a form on their first day had
                    // journeys closed on their second by an event that only
                    // means "a form exists".
                    //
                    // The verification journeys are the casualty. Creating a
                    // draft is enough to trip this, and publishing is gated on
                    // a verified address, so somebody who built something on
                    // day one and had not yet confirmed their address lost the
                    // journey about confirming it on day two — for having done
                    // the thing they were still blocked from finishing.
                    //
                    // Recovery says something better here anyway. This window
                    // congratulates on a schedule; recovery looks at whether
                    // the form is a draft or published with no responses and
                    // offers the step that matches. A fixed-schedule
                    // celebration is exactly the kind of mail that should lose
                    // to a state-aware one.
                    if ($this->recovery->owns($user->created_at)) {
                        continue;
                    }

                    $form = $user->forms()->authored()->oldest('created_at')->oldest('id')->first();

                    // The backstop the one-hour nudge was retired in favour of.
                    //
                    // Removing that nudge was right — it arrived an hour behind
                    // the signup link, to an inbox that already held it — but
                    // recovery ships disabled, so with nothing here an account
                    // that never opened the first mail is never written to
                    // again. A day later is far enough that this is a second
                    // attempt rather than an echo, and being blocked from
                    // publishing for a day is the evidence the first one did
                    // not land.
                    //
                    // It comes first, and it comes alone. `user.activated` is
                    // an exit event on the verification journeys, so announcing
                    // it for somebody who has not confirmed their address would
                    // close the journey about confirming it in the same tick
                    // that opened it — and a draft is enough to trip it.
                    if (is_null($user->email_verified_at)) {
                        $this->events->dispatch('user.email_unverified', $user, ['stage' => '1d']);
                        $queued++;

                        continue;
                    }

                    if ($form !== null) {
                        $this->events->dispatch('user.activated', $user, [
                            'stage' => '1d',
                            'form' => ['id' => $form->id],
                        ]);
                        $queued++;
                    }
                }
            });

        return $queued;
    }
}
