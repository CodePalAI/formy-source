<?php

namespace App\Console\Commands;

use App\Models\Billing\Subscription;
use App\Service\Email\EmailEventBus;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Log;
use Laravel\Paddle\Cashier;

/**
 * Follow-up nudges for subscriptions that are still `past_due`. Runs daily (see
 * {@see \App\Console\Kernel}) and announces one trigger per stage so an
 * internal automation can chase the customer while Paddle is still retrying.
 *
 *  - day 3 and day 7 after the first failed payment, each at most once, claimed
 *    via the `past_due_day3_notified_at` / `past_due_day7_notified_at` markers.
 *  - The markers (and `past_due_since`) are cleared by the model the moment the
 *    subscription leaves `past_due`, so a recovered-then-failed-again customer
 *    gets a fresh ladder.
 *
 * The immediate `payment_failed` stage is not fired here — it comes straight
 * off the Paddle webhook, which is the only place the decline reason exists.
 */
class SendPastDueWebhooks extends Command
{
    protected $signature = 'formy:send-past-due-webhooks';

    protected $description = 'Fire dunning email triggers for subscriptions still past due (day 3 / day 7)';

    /**
     * Only look back a bounded window so a long scheduler outage can never
     * trigger a retroactive flood, and so subscriptions Paddle has effectively
     * abandoned stop being chased.
     */
    private const LOOKBACK_DAYS = 30;

    /** Stage labels, carried in the payload so one trigger drives three emails. */
    public const STAGE_DAY_3 = 'day_3';

    public const STAGE_DAY_7 = 'day_7';

    public function __construct(private readonly EmailEventBus $events)
    {
        parent::__construct();
    }

    public function handle(): int
    {
        $now = Carbon::now();
        $queued = 0;

        Subscription::query()
            ->where('status', 'past_due')
            ->whereNotNull('past_due_since')
            ->where('past_due_since', '>=', $now->copy()->subDays(self::LOOKBACK_DAYS))
            ->chunkById(200, function ($subscriptions) use (&$queued, $now) {
                foreach ($subscriptions as $subscription) {
                    $days = Carbon::parse($subscription->past_due_since)->diffInDays($now);

                    $stage = match (true) {
                        $days >= 7 && is_null($subscription->past_due_day7_notified_at) => self::STAGE_DAY_7,
                        $days >= 3 && is_null($subscription->past_due_day3_notified_at) => self::STAGE_DAY_3,
                        default => null,
                    };

                    if ($stage === null) {
                        continue;
                    }

                    // Claim the stage first so an overlapping run can never
                    // double-send, even if the dispatch below were to fail.
                    $marker = $stage === self::STAGE_DAY_7
                        ? 'past_due_day7_notified_at'
                        : 'past_due_day3_notified_at';
                    $subscription->forceFill([$marker => Carbon::now()])->save();

                    // One trigger, three emails: the stage rides in the payload
                    // and each automation filters on it. Splitting the ladder
                    // into three triggers would mean three near-identical
                    // registry entries that only differ by how long the
                    // customer has been in arrears.
                    $this->events->dispatch(
                        'subscription.past_due',
                        $subscription,
                        ['stage' => $stage] + $this->resolvePaymentContext($subscription),
                    );
                    $queued++;
                }
            });

        $this->line("past-due sweep: {$queued} trigger(s) fired");

        return Command::SUCCESS;
    }

    /**
     * Read the failed transaction back from Paddle so a follow-up nudge can
     * quote the same amount and decline reason as the first one.
     *
     * Also covers subscriptions that went past due before this feature shipped
     * — or whose `transaction.payment_failed` webhook we never saw — which have
     * no stored transaction id, and therefore no recovery link at all.
     *
     * Returns an empty context on any failure: a nudge missing the amount is
     * worth far more than a nudge that never goes out.
     */
    private function resolvePaymentContext(Subscription $subscription): array
    {
        try {
            $transaction = $this->fetchTransaction($subscription);

            if (!$transaction) {
                return [];
            }

            if (empty($subscription->past_due_transaction_id) && !empty($transaction['id'])) {
                $subscription->forceFill(['past_due_transaction_id' => $transaction['id']])->save();
            }

            return \App\Service\Billing\PaddleTransactionContext::fromTransaction($transaction);
        } catch (\Throwable $e) {
            \App\Service\Billing\PaddleFailureReporter::report($e, 'dunning.resolve_transaction', [
                'subscription_id' => $subscription->id,
            ]);
            Log::warning('Could not resolve past-due transaction from Paddle', [
                'subscription_id' => $subscription->id,
                'message' => $e->getMessage(),
            ]);

            return [];
        }
    }

    private function fetchTransaction(Subscription $subscription): ?array
    {
        if (!empty($subscription->past_due_transaction_id)) {
            $response = Cashier::api('GET', 'transactions/' . urlencode($subscription->past_due_transaction_id));

            return $response->json('data');
        }

        $response = Cashier::api(
            'GET',
            'transactions?status=past_due&subscription_id=' . urlencode($subscription->paddle_id),
        );

        return $response->json('data.0');
    }
}
