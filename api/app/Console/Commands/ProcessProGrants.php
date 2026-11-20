<?php

namespace App\Console\Commands;

use App\Mail\PlanTrialLastDayEmail;
use App\Mail\PlanTrialMidpointEmail;
use App\Mail\ProGrantEndedEmail;
use App\Mail\ProGrantExpiringSoonEmail;
use App\Models\Billing\ProGrantOffer;
use App\Service\Admin\AdminSubscriptionService;
use App\Service\Plans\NativeEntitlementFreeze;
use App\Service\Plans\PlanPolicy;
use App\Service\Plans\PlanTrialService;
use App\Service\Plans\TrialEmailWindow;
use App\Service\Plans\TrialUsageSummary;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Mail;

/**
 * Drives the full lifecycle of admin-granted free plan offers:
 *  - expires pending offers the user never accepted,
 *  - sends a trial its halfway check-in,
 *  - sends a trial its last-day reminder in its final 24 hours,
 *  - sends a gentle "expiring soon" reminder a few days before access ends,
 *  - ends lapsed grants (cancels the subscription) and emails the user to
 *    gently invite them to subscribe.
 *
 * Runs hourly (see {@see \App\Console\Kernel}). Each email is sent at most once
 * thanks to the `midpoint_sent_at` / `last_day_sent_at` / `reminder_sent_at` /
 * `ended_email_sent_at` markers. The check-in and the last-day reminder are
 * the trial's alone; a staff gift keeps its reminder and its ended email.
 *
 * A trial's emails also keep the send window ({@see TrialEmailWindow}):
 * outside it the email is held to the next opening and a later run sends it.
 * The grant still ends on time.
 */
class ProcessProGrants extends Command
{
    protected $signature = 'subscriptions:process-pro-grants';

    protected $description = 'Process admin-granted free plan offers: expire stale offers, send reminders, and wind down ended grants';

    public function handle(AdminSubscriptionService $service, TrialEmailWindow $emailWindow, PlanTrialService $trials, NativeEntitlementFreeze $freeze): int
    {
        // Ending a grant is an entitlement write. While a re-seal holds the
        // freeze the whole pass waits for the next hour: a success, so the
        // scheduler watchdog does not count a missed run.
        if (($frozen = $freeze->current()) !== null) {
            $this->info('Skipped: a native entitlement re-seal holds the entitlement write freeze until '
                .$frozen->until->toIso8601String().'.');

            return self::SUCCESS;
        }

        $pricingUrl = front_url('/pricing');

        $expired = $service->expireStalePendingOffers();
        $this->line($expired->count() . ' pending offer(s) expired');

        $held = 0;

        $midpoints = 0;
        foreach ($trials->offersNeedingMidpoint() as $offer) {
            if (! $this->stillOnTrial($offer)) {
                continue;
            }
            if ($emailWindow->holdUntil($offer, TrialEmailWindow::MIDPOINT, PlanTrialMidpointEmail::class) !== null) {
                $held++;

                continue;
            }
            Mail::to($offer->user)->send(new PlanTrialMidpointEmail(
                $offer->user,
                $offer->access_ends_at,
                front_url('/home'),
                $offer->tier(),
                TrialUsageSummary::for($offer, PlanTrialService::MIDPOINT_GATE),
            ));
            $offer->forceFill(['midpoint_sent_at' => Carbon::now()])->save();
            $midpoints++;
        }
        $this->line($midpoints . ' trial check-in(s) sent');

        // Before the reminder: a trial already in its last day whose earlier
        // reminder never went (held, or the trial began late) gets this one
        // only, and the reminder query then skips it.
        $lastDays = 0;
        foreach ($trials->offersNeedingLastDay() as $offer) {
            if (! $this->stillOnTrial($offer)) {
                continue;
            }
            if ($emailWindow->holdUntil($offer, TrialEmailWindow::LAST_DAY, PlanTrialLastDayEmail::class) !== null) {
                $held++;

                continue;
            }
            Mail::to($offer->user)->send(new PlanTrialLastDayEmail(
                $offer->user,
                $offer->access_ends_at,
                $pricingUrl,
                $offer->tier(),
                TrialUsageSummary::for($offer, PlanTrialService::LAST_DAY_GATE),
            ));
            $offer->forceFill(['last_day_sent_at' => Carbon::now()])->save();
            $lastDays++;
        }
        $this->line($lastDays . ' trial last-day reminder(s) sent');

        $reminders = 0;
        foreach ($service->offersNeedingReminder() as $offer) {
            if (! $offer->user) {
                continue;
            }
            // The Fireberry trial speaks for itself: day-10 and day-13 recaps
            // with what Formy did in the CRM (fireberry:trial-recaps).
            if ($offer->isPartnerTrial()) {
                continue;
            }
            // A trial that no longer supplies the plan (a licence, a contract,
            // or a payment whose callback has not landed yet) is not ending
            // for them. Checked again next hour, in case that changes.
            if ($offer->isTrial()) {
                $offer->user->flushCache();
                if (! $offer->user->isOnPlanTrial()) {
                    continue;
                }
                if ($emailWindow->holdUntil($offer, TrialEmailWindow::REMINDER, ProGrantExpiringSoonEmail::class) !== null) {
                    $held++;

                    continue;
                }
            }
            $daysLeft = max(1, (int) ceil(Carbon::now()->floatDiffInDays($offer->access_ends_at)));
            Mail::to($offer->user)->send(
                new ProGrantExpiringSoonEmail(
                    $offer->user,
                    $offer->access_ends_at,
                    $daysLeft,
                    $pricingUrl,
                    $offer->tier(),
                    $offer->isTrial(),
                    $offer->isTrial() ? TrialUsageSummary::for($offer) : null,
                )
            );
            $offer->forceFill(['reminder_sent_at' => Carbon::now()])->save();
            $reminders++;
        }
        $this->line($reminders . ' expiring-soon reminder(s) sent');

        $ended = 0;
        foreach ($service->offersNeedingEnding() as $offer) {
            // Read before endGrant(), which does not change the tier but may
            // refresh the model — the email has to name the plan that lapsed.
            $tier = $offer->tier();
            // Before endGrant(): the summary's plan fit is worked out while the
            // trial's own window still describes what they did.
            $summary = $offer->isTrial() ? TrialUsageSummary::for($offer) : null;
            $accessEnded = $service->endGrant($offer);
            // Ended on time like any grant, but told in its own words.
            if ($offer->isPartnerTrial()) {
                continue;
            }
            // "Your account is back on the free plan" is only true when it
            // is: a licence, a contract, or a payment this run overtook may
            // supply the plan now.
            if ($accessEnded && $offer->user && $offer->isTrial()) {
                $offer->user->flushCache();
                $accessEnded = PlanPolicy::resolveUserTier($offer->user) === PlanPolicy::TIER_FREE
                    && ! $offer->user->hasActivePaidDefaultSubscription();
            }
            // Only email when access genuinely lapsed — an offer that was
            // superseded by a later, still-active grant is wound down silently.
            if ($accessEnded && $offer->user) {
                $ended++;
                // The plan has ended on time; only the email waits for the
                // window. endGrant() marked it sent, which it is not yet.
                if ($offer->isTrial()) {
                    $offer->refresh();
                    if ($emailWindow->holdUntil($offer, TrialEmailWindow::ENDED, ProGrantEndedEmail::class) !== null) {
                        $offer->forceFill(['ended_email_sent_at' => null])->save();
                        $held++;

                        continue;
                    }
                }
                Mail::to($offer->user)->send(new ProGrantEndedEmail($offer->user, $pricingUrl, $tier, $offer->isTrial(), $summary));
            }
        }
        $this->line($ended . ' ended grant(s) wound down');

        // "Trial ended" emails held back above on an earlier run.
        foreach ($emailWindow->endedEmailsDue() as $offer) {
            if (! $offer->user) {
                continue;
            }
            if ($emailWindow->holdUntil($offer, TrialEmailWindow::ENDED, ProGrantEndedEmail::class) !== null) {
                $held++;

                continue;
            }
            // Same check as above, made again at send time: a payment or a
            // licence since the trial ended makes "you're on Free" untrue.
            $offer->user->flushCache();
            if (PlanPolicy::resolveUserTier($offer->user) !== PlanPolicy::TIER_FREE
                || $offer->user->hasActivePaidDefaultSubscription()) {
                $offer->forceFill([TrialEmailWindow::ENDED => null])->save();

                continue;
            }
            // The summary's window closes at the trial's end, so it reads the
            // same now as it would have then.
            Mail::to($offer->user)->send(new ProGrantEndedEmail(
                $offer->user,
                $pricingUrl,
                $offer->tier(),
                true,
                TrialUsageSummary::for($offer),
            ));
            $offer->forceFill(['ended_email_sent_at' => Carbon::now()])->save();
        }
        $this->line($held . ' trial email(s) held for the send window');

        // Safety net: cancel any manual grant subscription that has lapsed
        // without a tracking offer (e.g. legacy or directly created rows).
        $service->expireOverdueGrants();

        return Command::SUCCESS;
    }

    /**
     * A trial that no longer supplies the plan (a licence, a contract, a staff
     * extension, or a payment whose callback has not landed yet) is not ending
     * for them. Checked again next hour, in case that changes.
     */
    private function stillOnTrial(ProGrantOffer $offer): bool
    {
        if (! $offer->user) {
            return false;
        }
        $offer->user->flushCache();

        return $offer->user->isOnPlanTrial();
    }
}
