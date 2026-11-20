<?php

namespace App\Console\Commands;

use App\Mail\AbandonedCheckoutAlertMail;
use App\Models\AbandonedCheckoutAlert;
use App\Models\User;
use App\Service\Sales\AbandonedCheckouts;
use App\Service\Sales\SalesMailbox;
use Illuminate\Console\Command;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Throwable;

/**
 * Tell the founder about an unfinished checkout about an hour after it, while
 * the person is still deciding, instead of in the next morning's digest.
 *
 * Internal mail only. The alert goes to the sales mailbox (`FORMY_SALES_EMAIL`,
 * falling back to `ADMIN_EMAILS`); the customer is never emailed, and the
 * alert's button only drafts a note in the founder's own mail client.
 *
 * Every attempt is decided once and recorded in `abandoned_checkout_alerts`,
 * which is what keeps it to one alert per attempt and transaction and at most
 * one per account a day. See {@see AbandonedCheckouts} for what counts.
 */
class SendAbandonedCheckoutAlerts extends Command
{
    protected $signature = 'formy:abandoned-checkout-alerts
                            {--dry-run : Print what would be decided without recording or sending anything}';

    protected $description = 'Email the sales mailbox about checkouts left unfinished about an hour ago';

    public function handle(AbandonedCheckouts $checkouts): int
    {
        $dryRun = (bool) $this->option('dry-run');

        if (! $dryRun && ! config('formy.sales.abandoned_checkout_alert.enabled')) {
            $this->info('abandoned checkout alerts: disabled (FORMY_ABANDONED_CHECKOUT_ALERT_ENABLED)');

            return self::SUCCESS;
        }

        // Before deciding anything, so attempts wait for a mailbox rather than
        // being recorded as reported to nobody.
        $recipients = SalesMailbox::recipients();
        if ($recipients === [] && ! $dryRun) {
            $this->warn('abandoned checkout alerts: no recipient configured (FORMY_SALES_EMAIL or ADMIN_EMAILS)');

            return self::SUCCESS;
        }

        $now = now();
        $delay = (int) config('formy.sales.abandoned_checkout_alert.delay_minutes', 60);
        $counts = array_fill_keys([
            AbandonedCheckoutAlert::OUTCOME_ALERTED,
            AbandonedCheckoutAlert::OUTCOME_PAID,
            AbandonedCheckoutAlert::OUTCOME_THROTTLED,
            AbandonedCheckoutAlert::OUTCOME_DUPLICATE,
            AbandonedCheckoutAlert::OUTCOME_FAILED,
        ], 0);

        foreach ($checkouts->due($now, $delay) as $due) {
            $user = $due['user'];
            $decision = $checkouts->decide($user, $due['attempts'], $now);

            if ($dryRun) {
                $this->line(sprintf(
                    'would %s user %d: %s',
                    $decision['alert'] ? 'alert about' : 'skip',
                    $user->id,
                    json_encode(array_count_values($decision['outcomes'])),
                ));

                foreach ($decision['outcomes'] as $outcome) {
                    $counts[$outcome]++;
                }

                continue;
            }

            if (! $this->record($user->id, $due['attempts'], $decision['outcomes'], $now)) {
                continue;
            }

            $reported = array_values(array_filter(
                $due['attempts'],
                fn (array $attempt) => $decision['outcomes'][$attempt['attempt_id']] === AbandonedCheckoutAlert::OUTCOME_ALERTED,
            ));

            $outcomes = $decision['outcomes'];
            if ($reported !== [] && ! $this->send($checkouts, $user, $reported, $due, $recipients)) {
                foreach ($reported as $attempt) {
                    $outcomes[$attempt['attempt_id']] = AbandonedCheckoutAlert::OUTCOME_FAILED;
                }
            }

            foreach ($outcomes as $outcome) {
                $counts[$outcome]++;
            }
        }

        $this->line(($dryRun ? 'abandoned checkout alerts (dry run)' : 'abandoned checkout alerts').': '.json_encode($counts));

        return $counts[AbandonedCheckoutAlert::OUTCOME_FAILED] > 0 ? self::FAILURE : self::SUCCESS;
    }

    /**
     * Claim the attempts before sending. The unique attempt id is the lock: an
     * overlapping run that got there first makes this a no-op.
     */
    private function record(int $userId, array $attempts, array $outcomes, Carbon $now): bool
    {
        try {
            DB::transaction(function () use ($userId, $attempts, $outcomes, $now) {
                foreach ($attempts as $attempt) {
                    $outcome = $outcomes[$attempt['attempt_id']];
                    AbandonedCheckoutAlert::create([
                        'user_id' => $userId,
                        'attempt_id' => $attempt['attempt_id'],
                        'transaction_id' => $attempt['transaction_id'],
                        'outcome' => $outcome,
                        'opened_at' => $attempt['opened_at'] ?? $attempt['started_at'],
                        'alerted_at' => $outcome === AbandonedCheckoutAlert::OUTCOME_ALERTED ? $now : null,
                    ]);
                }
            });
        } catch (UniqueConstraintViolationException) {
            return false;
        }

        return true;
    }

    /**
     * A failed send is recorded rather than retried: the attempt still shows
     * in the next morning's digest, and a mail outage that repeated every five
     * minutes would bury the one alert that matters under copies of itself.
     */
    private function send(AbandonedCheckouts $checkouts, User $user, array $attempts, array $due, array $recipients): bool
    {
        try {
            Mail::to($recipients)->send(new AbandonedCheckoutAlertMail(
                $checkouts->alert($user, $attempts, $due['attempt_count'], $due['last_activity_at']),
            ));
        } catch (Throwable $e) {
            AbandonedCheckoutAlert::query()
                ->whereIn('attempt_id', array_column($attempts, 'attempt_id'))
                ->update(['outcome' => AbandonedCheckoutAlert::OUTCOME_FAILED, 'alerted_at' => null]);

            Log::error('Abandoned checkout alert could not be sent', [
                'user_id' => $user->id,
                'attempts' => count($attempts),
                'exception' => $e,
            ]);

            return false;
        }

        return true;
    }
}
