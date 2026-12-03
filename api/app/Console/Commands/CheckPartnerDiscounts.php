<?php

namespace App\Console\Commands;

use App\Service\BillingHelper;
use App\Service\Partners\PartnerDiscounts;
use Illuminate\Console\Command;
use Laravel\Paddle\Cashier;
use Throwable;

/**
 * Read-only check that every configured partner member discount
 * (`pricing.partner_discounts`) is the Paddle discount Formy promises:
 * active, a recurring percentage of the configured amount, over the
 * configured number of payments, and restricted to the right interval's plan
 * prices, trial copies included. A checkout whose discount Paddle refuses
 * fails rather than charging the list price, so run this before a partner
 * link goes out and after any change to the discount in Paddle.
 *
 * See docs/growth/partner-program.md, "Partner discounts".
 */
class CheckPartnerDiscounts extends Command
{
    protected $signature = 'formy:partner-discounts:check {--json : Emit a machine-readable report}';

    protected $description = 'Check each configured partner member discount against Paddle (read-only).';

    public function handle(): int
    {
        $configured = PartnerDiscounts::configured();
        if ($configured === []) {
            $this->info('No partner discount is configured; nothing to check.');

            return self::SUCCESS;
        }

        $problems = [];
        $warnings = [];
        $rows = [];
        foreach ($configured as $code => $entry) {
            foreach (PartnerDiscounts::INTERVALS as $interval) {
                $side = $entry[$interval];
                if ($side === null) {
                    $rows[] = [$code, $interval, '-', 'not configured'];

                    continue;
                }
                $label = "{$code} {$interval} ({$side['discount_id']})";
                try {
                    $discount = Cashier::api('GET', 'discounts/'.$side['discount_id'])->json('data');
                } catch (Throwable $exception) {
                    $problems[] = "{$label}: could not be read from Paddle: {$exception->getMessage()}";
                    $rows[] = [$code, $interval, $side['discount_id'], 'unreadable'];

                    continue;
                }
                if (!is_array($discount)) {
                    $problems[] = "{$label}: Paddle returned no discount. Is the id from the other environment?";
                    $rows[] = [$code, $interval, $side['discount_id'], 'missing'];

                    continue;
                }

                [$issues, $notes] = $this->inspect($discount, $side, $interval);
                foreach ($issues as $issue) {
                    $problems[] = "{$label}: {$issue}";
                }
                foreach ($notes as $note) {
                    $warnings[] = "{$label}: {$note}";
                }
                $rows[] = [$code, $interval, $side['discount_id'], $issues === [] ? 'ok' : 'MISMATCH'];
            }
        }

        if ($this->option('json')) {
            $this->line((string) json_encode(['ok' => $problems === [], 'problems' => $problems, 'warnings' => $warnings, 'discounts' => $rows], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
        } else {
            $this->table(['Partner', 'Interval', 'Paddle discount', 'Status'], $rows);
            foreach ($warnings as $warning) {
                $this->warn($warning);
            }
        }

        if ($problems === []) {
            $this->info('Every configured partner discount matches its configuration.');

            return self::SUCCESS;
        }
        foreach ($problems as $problem) {
            $this->error($problem);
        }

        return self::FAILURE;
    }

    /**
     * @param array{discount_id: string, percent: int, payments: int} $side
     * @return array{0: list<string>, 1: list<string>}
     */
    private function inspect(array $discount, array $side, string $interval): array
    {
        $issues = [];
        $notes = [];
        if (($discount['status'] ?? null) !== 'active') {
            $issues[] = 'status is '.json_encode($discount['status'] ?? null).', not "active"';
        }
        if (($discount['type'] ?? null) !== 'percentage') {
            $issues[] = 'type is '.json_encode($discount['type'] ?? null).', not "percentage"';
        }
        if ((string) ($discount['amount'] ?? '') !== (string) $side['percent']) {
            $issues[] = 'amount is '.json_encode($discount['amount'] ?? null).", not \"{$side['percent']}\"";
        }
        if (($discount['recur'] ?? null) !== true) {
            $issues[] = 'recur is not true, so only the first payment would be discounted';
        }
        if ((int) ($discount['maximum_recurring_intervals'] ?? 0) !== $side['payments']) {
            $issues[] = 'maximum_recurring_intervals is '.json_encode($discount['maximum_recurring_intervals'] ?? null).", not {$side['payments']}";
        }
        if (!empty($discount['expires_at'])) {
            $notes[] = "expires at {$discount['expires_at']}; checkouts after that fail until the id is replaced";
        }
        if (($discount['enabled_for_checkout'] ?? false) === true) {
            $notes[] = 'enabled_for_checkout is on: anyone who has the code can redeem it at any Formy checkout (and is credited to this partner when no partner signup_ref names another)';
        }

        $restrict = array_values(array_filter((array) ($discount['restrict_to'] ?? []), 'is_string'));
        if ($restrict === []) {
            $issues[] = 'restrict_to is empty: the discount would apply to every price in the shared Paddle account';

            return [$issues, $notes];
        }
        $other = $interval === 'monthly' ? 'yearly' : 'monthly';
        foreach (BillingHelper::selfServeFamilies() as $family) {
            $product = BillingHelper::getProductId($family);
            $covers = fn (?string $price) => $price !== null && (in_array($price, $restrict, true) || ($product && in_array($product, $restrict, true)));
            foreach (['plan' => BillingHelper::priceId($family, $interval), 'trial' => BillingHelper::trialPriceId($family, $interval)] as $kind => $price) {
                if ($price !== null && !$covers($price)) {
                    $issues[] = "restrict_to does not cover the {$family} {$interval} ".($kind === 'trial' ? 'trial-copy ' : '')."price {$price}; checkouts on it would fail";
                }
            }
            foreach ([BillingHelper::priceId($family, $other), BillingHelper::trialPriceId($family, $other)] as $price) {
                if ($price !== null && $covers($price)) {
                    $notes[] = "restrict_to also covers the {$family} {$other} price {$price}: a typed code would discount it too";
                }
            }
        }

        return [$issues, $notes];
    }
}
