<?php

namespace App\Console\Commands\Email;

use App\Listeners\Email\AnnounceUserVerified;
use App\Models\User;
use App\Service\Email\EmailEventBus;
use App\Service\Email\Recovery\RecoveryContactCoordinator;
use App\Service\Email\Recovery\RecoveryPolicy;
use App\Service\Email\Recovery\RecoveryStage;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/**
 * Puts stuck users in front of the recovery journeys, and tidies up after
 * sends that did not finish cleanly.
 *
 * Most enrolments do not need this. Creating a form announces `form.created`;
 * verifying announces `user.email_verified`; both claim a one-shot marker on
 * the way through and open the matching journey by themselves. Two cases have
 * no such moment, and they are what this command exists for:
 *
 *   Nobody ever "becomes unverified". A user who registers and stops is a
 *   non-event, and the only way to notice is to look. The old sweep looked once
 *   an hour, which is a reasonable cadence for a webhook and far too slow for a
 *   reminder meant to arrive while the confirmation email is still on screen.
 *
 *   Social signup writes `email_verified_at` straight onto the row without
 *   firing {@see \Illuminate\Auth\Events\Verified}, so nothing announces it.
 *
 * Everything here is idempotent through claim markers and bounded by the
 * cohort line and the onboarding window, so an outage cannot be followed by a
 * flood: a scheduler that has been down for a day comes back and finds the same
 * small set of currently-stuck people, not a day's worth of backlog.
 */
class ReconcileRecoveryStages extends Command
{
    protected $signature = 'formy:email:reconcile-recovery {--limit=200 : Users examined per stage per run}';

    protected $description = 'Enrol stuck users into recovery journeys and reclaim abandoned send slots';

    /**
     * How far back to look for someone who never verified.
     *
     * Beyond this the reminder has stopped being help and started being a
     * reminder that they did not want the product. The onboarding window caps
     * this again; the shorter of the two wins.
     */
    private const UNVERIFIED_LOOKBACK_DAYS = 3;

    public function __construct(
        private readonly RecoveryPolicy $policy,
        private readonly RecoveryContactCoordinator $contacts,
        private readonly EmailEventBus $events,
    ) {
        parent::__construct();
    }

    public function handle(): int
    {
        // Reclaiming runs even when recovery is switched off. A slot is held
        // open by a send that was interrupted, and switching the feature off
        // mid-flight is one of the ways that happens; leaving those rows
        // reserved forever would block the purpose for good if it were ever
        // switched back on.
        $reclaimed = $this->contacts->reclaimStale();

        if (! $this->policy->enabled()) {
            $this->line("recovery disabled; reclaimed {$reclaimed} stale slot(s)");

            return self::SUCCESS;
        }

        $this->policy->ensureCohortStart();

        $unverified = $this->enrolUnverified();
        $verified = $this->announceMissedVerifications();

        $this->line("unverified: {$unverified} enrolled");
        $this->line("verification announced: {$verified}");
        $this->line("reclaimed: {$reclaimed} stale slot(s)");

        return self::SUCCESS;
    }

    /**
     * People who registered, did not confirm, and are past the initial delay.
     *
     * The delay is checked here as well as in the gate, even though the gate
     * would defer an early one harmlessly. Enrolling on the minute of signup
     * means every new registration opens a run that then sits deferring every
     * five minutes until it is due — correct, and a waste of a scheduler tick
     * for every person who verifies normally within a minute or two.
     */
    private function enrolUnverified(): int
    {
        $delay = $this->policy->initialDelayFor(RecoveryStage::Unverified);
        $now = Carbon::now();

        $earliest = max(
            $now->copy()->subDays(self::UNVERIFIED_LOOKBACK_DAYS),
            $now->copy()->subDays($this->policy->onboardingWindowDays()),
            $this->policy->cohortStart() ?? $now->copy()->subDays(self::UNVERIFIED_LOOKBACK_DAYS),
        );

        $candidates = User::query()
            ->whereNull('email_verified_at')
            ->where('created_at', '<=', $now->copy()->subMinutes($delay))
            ->where('created_at', '>=', $earliest)
            ->whereNotExists(fn ($query) => $query
                ->select(DB::raw(1))
                ->from('user_email_events')
                ->whereColumn('user_email_events.user_id', 'users.id')
                ->where('user_email_events.event_key', 'user.email_unverified'))
            ->orderBy('created_at')
            ->limit((int) $this->option('limit'))
            ->get();

        $enrolled = 0;

        foreach ($candidates as $user) {
            if ($this->claim($user, 'user.email_unverified')) {
                $this->events->dispatch('user.email_unverified', $user, ['stage' => 'recovery']);
                $enrolled++;
            }
        }

        return $enrolled;
    }

    /**
     * Verified accounts whose verification nobody announced.
     *
     * Social signups, and anyone verified while the listener was failing. The
     * announcement is idempotent on its own marker, so this can look at the
     * same account every minute without consequence; the marker query is what
     * keeps it from doing so.
     */
    private function announceMissedVerifications(): int
    {
        $now = Carbon::now();
        $earliest = $this->policy->cohortStart() ?? $now->copy()->subDays($this->policy->onboardingWindowDays());

        $candidates = User::query()
            ->whereNotNull('email_verified_at')
            ->where('created_at', '>=', $earliest)
            ->where('created_at', '>=', $now->copy()->subDays($this->policy->onboardingWindowDays()))
            ->whereNotExists(fn ($query) => $query
                ->select(DB::raw(1))
                ->from('user_email_events')
                ->whereColumn('user_email_events.user_id', 'users.id')
                ->where('user_email_events.event_key', 'user.email_verified'))
            ->orderBy('created_at')
            ->limit((int) $this->option('limit'))
            ->get();

        $announced = 0;

        foreach ($candidates as $user) {
            if (AnnounceUserVerified::announce($user)) {
                $announced++;
            }
        }

        return $announced;
    }

    /**
     * Take the one-shot marker for a milestone, or find somebody else has.
     */
    private function claim(User $user, string $eventKey): bool
    {
        DB::table('user_email_events')->insertOrIgnore([
            'user_id' => $user->id,
            'event_key' => $eventKey,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return (bool) DB::table('user_email_events')
            ->where('user_id', $user->id)
            ->where('event_key', $eventKey)
            ->whereNull('processed_at')
            ->update(['processed_at' => now(), 'updated_at' => now()]);
    }
}
