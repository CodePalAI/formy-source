<?php

namespace App\Console\Commands;

use App\Service\BillingHelper;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Log;
use Laravel\Paddle\Cashier;
use Throwable;

/**
 * Asserts that what Paddle will actually charge matches the advertised ladder.
 *
 * `plans:verify-purchasable` only proves a price id is *configured*. It cannot
 * see the amount behind that id, so the expensive mistakes all slip past it:
 *
 *  - the yearly slot holding a ₪29/year price instead of ₪29/month billed
 *    annually (₪348/year). Our config states yearly prices as ₪/month, so this
 *    off-by-twelve is the single easiest error to make when wiring the catalog;
 *  - monthly and yearly ids pasted into each other's slot;
 *  - a price created under the wrong product, which silently breaks tier
 *    mapping because `tierForProductId()` keys off the product id;
 *  - a price in the wrong currency, or archived after launch.
 *
 * Expected amounts are derived from `config/plans.php` — the same source the
 * pricing page renders — so this can never drift from what we advertise.
 */
class VerifyPaddlePrices extends Command
{
    protected $signature = 'plans:verify-paddle-prices {--json : Emit a machine-readable report}';

    protected $description = 'Check every configured Paddle price charges the amount, interval, currency and product the plan matrix advertises.';

    public function handle(): int
    {
        if (!pricing_enabled()) {
            $this->info('Pricing is disabled on this instance; nothing to verify.');

            return self::SUCCESS;
        }

        $currency = strtoupper((string) config('plans.currency', 'ILS'));
        $problems = [];
        $rows = [];
        $reads = 0;
        $authFailures = 0;

        foreach ($this->expectations() as $expected) {
            $priceId = ($expected['trial'] ?? false)
                ? BillingHelper::trialPriceId($expected['family'], $expected['interval'])
                : BillingHelper::priceId($expected['family'], $expected['interval']);

            if ($priceId === null) {
                // `plans:verify-purchasable` owns unconfigured plan families and
                // reports them with the right wording, so this stays quiet for
                // them and only speaks up for the seat add-on it alone covers.
                if ($expected['family'] === 'extra_user') {
                    $problems[] = sprintf(
                        'extra_user/%s has no price id configured — seats cannot be billed, so teams over their bundle would be given away free.',
                        $expected['interval'],
                    );
                }
                $rows[] = [$expected['label'], '—', 'not configured', ''];

                continue;
            }

            try {
                $reads++;
                $price = Cashier::api('GET', 'prices/' . $priceId)->json('data');
            } catch (Throwable $e) {
                if ($this->looksLikeCredentialFailure($e->getMessage())) {
                    $authFailures++;
                }
                $problems[] = sprintf('%s (%s): could not be read from Paddle — %s', $expected['label'], $priceId, $e->getMessage());
                $rows[] = [$expected['label'], $priceId, 'unreadable', ''];

                continue;
            }

            if (!is_array($price)) {
                $problems[] = sprintf('%s (%s): Paddle returned no price. Is the id from the other environment?', $expected['label'], $priceId);
                $rows[] = [$expected['label'], $priceId, 'missing', ''];

                continue;
            }

            $issues = $this->inspect($price, $expected, $currency);
            foreach ($issues as $issue) {
                $problems[] = sprintf('%s (%s): %s', $expected['label'], $priceId, $issue);
            }

            $rows[] = [
                $expected['label'],
                $priceId,
                $issues === [] ? 'ok' : 'MISMATCH',
                $this->describe($price),
            ];
        }

        // Every single read rejected on credentials is not eight price problems,
        // it is one account problem. Reporting it per price buries the cause and
        // sends the reader auditing prices that may be perfectly correct.
        $credentialFailure = $reads > 0 && $authFailures === $reads;
        if ($credentialFailure) {
            $problems = [
                'Paddle rejected every read as unauthorised, so no price could be checked. '
                . 'This is a credentials problem rather than a pricing one: the PADDLE_API_KEY is expired, '
                . 'revoked, belongs to the other environment, or lacks the "Prices: Read" permission. '
                . 'Paddle answers all four cases with the same generic "forbidden", so confirm in '
                . 'Paddle → Developer tools → Authentication that the key this instance uses is Active '
                . 'and that its id matches the key in the dashboard — an expired key looks identical to a '
                . 'permissions problem from here.',
            ];
        }

        if ($this->option('json')) {
            $this->line((string) json_encode(['ok' => $problems === [], 'problems' => $problems, 'prices' => $rows], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));
        } else {
            $this->table(['Plan / interval', 'Paddle price', 'Status', 'Paddle says'], $rows);
        }

        if ($problems === []) {
            $this->info('Every configured Paddle price matches the advertised ladder.');

            return self::SUCCESS;
        }

        foreach ($problems as $problem) {
            $this->error($problem);
        }

        Log::error($credentialFailure
            ? 'Paddle credentials rejected, prices could not be verified'
            : 'Paddle prices do not match the advertised plan matrix', [
                'problems' => $problems,
                'environment' => app()->environment(),
            ]);

        return self::FAILURE;
    }

    /**
     * Whether a Paddle failure is about who is asking rather than what was
     * asked for. Paddle collapses expired keys, revoked keys, wrong-environment
     * keys and missing permissions into one generic `forbidden`, so this
     * matches the shape of the message rather than trying to tell them apart.
     */
    private function looksLikeCredentialFailure(string $message): bool
    {
        $message = strtolower($message);

        foreach (['forbidden', "aren't permitted", 'not permitted', 'unauthorized', 'unauthorised', 'authentication', 'invalid_token', 'api key'] as $needle) {
            if (str_contains($message, $needle)) {
                return true;
            }
        }

        return false;
    }

    /**
     * What each configured price is supposed to charge.
     *
     * Yearly rows are the subtle ones: `config/plans.php` states yearly prices
     * as ₪ per month, so the amount Paddle must hold is twelve times the
     * configured figure.
     *
     * @return array<int, array{family: string, interval: string, label: string, amount: float, cycle: string, trial?: bool}>
     */
    private function expectations(): array
    {
        $out = [];

        foreach (BillingHelper::selfServeFamilies() as $family) {
            $price = config('plans.tiers.' . $family . '.price');
            if (!is_array($price)) {
                continue;
            }

            foreach (['monthly' => 'month', 'yearly' => 'year'] as $interval => $cycle) {
                if (!isset($price[$interval])) {
                    continue;
                }

                $out[] = [
                    'family' => $family,
                    'interval' => $interval,
                    'label' => $family . ' / ' . $interval,
                    'amount' => $this->chargedAmount((float) $price[$interval], $interval),
                    'cycle' => $cycle,
                ];

                // The trial copy renews at the same amount on the same product,
                // so it is held to the same row plus its trial period. Listed
                // only once configured: most instances sell without one.
                if (BillingHelper::trialPriceId($family, $interval) !== null) {
                    $out[] = [
                        'family' => $family,
                        'interval' => $interval,
                        'label' => $family . ' / ' . $interval . ' (trial)',
                        'amount' => $this->chargedAmount((float) $price[$interval], $interval),
                        'cycle' => $cycle,
                        'trial' => true,
                    ];
                }
            }
        }

        $seat = config('plans.extra_seat_price');
        if (is_array($seat)) {
            foreach (['monthly' => 'month', 'yearly' => 'year'] as $interval => $cycle) {
                if (!isset($seat[$interval])) {
                    continue;
                }

                $out[] = [
                    'family' => 'extra_user',
                    'interval' => $interval,
                    'label' => 'extra seat / ' . $interval,
                    'amount' => $this->chargedAmount((float) $seat[$interval], $interval),
                    'cycle' => $cycle,
                ];
            }
        }

        return $out;
    }

    /** The sum Paddle actually charges per billing period, in major units. */
    private function chargedAmount(float $displayed, string $interval): float
    {
        return $interval === 'yearly' ? $displayed * 12 : $displayed;
    }

    /**
     * @param  array<string, mixed>  $price
     * @param  array{family: string, interval: string, label: string, amount: float, cycle: string}  $expected
     * @return array<int, string>
     */
    private function inspect(array $price, array $expected, string $currency): array
    {
        $issues = [];

        $status = $price['status'] ?? null;
        if ($status !== null && $status !== 'active') {
            $issues[] = sprintf('is "%s" in Paddle, so checkout will refuse it.', $status);
        }

        $actualCurrency = strtoupper((string) ($price['unit_price']['currency_code'] ?? ''));
        if ($actualCurrency !== '' && $actualCurrency !== $currency) {
            $issues[] = sprintf('is priced in %s but the plan matrix advertises %s.', $actualCurrency, $currency);
        }

        // Paddle holds amounts in minor units. ILS has two decimal places, so
        // ₪348 arrives as "34800"; comparing in minor units keeps this exact
        // and free of float rounding.
        $rawAmount = $price['unit_price']['amount'] ?? null;
        if ($rawAmount !== null && is_numeric($rawAmount)) {
            $actualMinor = (int) $rawAmount;
            $expectedMinor = (int) round($expected['amount'] * 100);

            if ($actualMinor !== $expectedMinor) {
                $issues[] = sprintf(
                    'charges %s %s per %s but should charge %s. %s',
                    number_format($actualMinor / 100, 2),
                    $actualCurrency !== '' ? $actualCurrency : $currency,
                    $expected['cycle'],
                    number_format($expectedMinor / 100, 2),
                    $this->hint($actualMinor, $expectedMinor, $expected),
                );
            }
        }

        $cycle = $price['billing_cycle'] ?? null;
        if (is_array($cycle)) {
            $interval = $cycle['interval'] ?? null;
            $frequency = (int) ($cycle['frequency'] ?? 1);

            if ($interval !== $expected['cycle'] || $frequency !== 1) {
                $issues[] = sprintf(
                    'renews every %d %s(s) but this slot is the %s price.',
                    $frequency,
                    (string) $interval,
                    $expected['interval'],
                );
            }
        } elseif ($cycle === null) {
            $issues[] = 'is a one-time price, but plans are subscriptions.';
        }

        if ($expected['trial'] ?? false) {
            array_push($issues, ...$this->trialIssues($price));
        } elseif (is_array($price['trial_period'] ?? null)) {
            $issues[] = 'has a trial period, but this slot is the plan price every buyer pays; the trial copy belongs in the *_TRIAL slot.';
        }

        // A price living under the wrong product is the dangerous silent one:
        // access is mapped from the product id, so the customer pays for Pro
        // and is entitled to whatever tier that product maps to.
        $expectedProduct = BillingHelper::getProductId($expected['family']);
        $actualProduct = $price['product_id'] ?? null;
        if (is_string($expectedProduct) && trim($expectedProduct) !== '' && is_string($actualProduct) && $actualProduct !== $expectedProduct) {
            $issues[] = sprintf(
                'belongs to product %s but this family is mapped to %s, so paying customers would be granted the wrong tier.',
                $actualProduct,
                $expectedProduct,
            );
        }

        return $issues;
    }

    /**
     * What the app promises about the trial has to be what Paddle runs: the
     * length in `pricing.trial_days`, nothing charged during it, and a card
     * taken up front (the checkout never offers a cardless trial).
     *
     * @param  array<string, mixed>  $price
     * @return array<int, string>
     */
    private function trialIssues(array $price): array
    {
        $trial = $price['trial_period'] ?? null;
        if (!is_array($trial)) {
            return ['has no trial period, so buyers promised a free trial would be charged at checkout.'];
        }

        $issues = [];
        $days = match ($trial['interval'] ?? null) {
            'day' => (int) ($trial['frequency'] ?? 0),
            'week' => 7 * (int) ($trial['frequency'] ?? 0),
            default => null,
        };
        $promised = \App\Service\Billing\PaddleTrialOffer::days();
        if ($days !== $promised) {
            $issues[] = sprintf(
                'has a trial of %s %s(s), but the app promises %d days (pricing.trial_days).',
                (string) ($trial['frequency'] ?? '?'),
                (string) ($trial['interval'] ?? '?'),
                $promised,
            );
        }
        if (is_array($trial['unit_price'] ?? null) && (int) ($trial['unit_price']['amount'] ?? 0) !== 0) {
            $issues[] = 'charges for the trial period, but the app promises a free trial.';
        }
        if (($trial['requires_payment_method'] ?? true) === false) {
            $issues[] = 'is a cardless trial, but the checkout takes a card and says so.';
        }

        return $issues;
    }

    /**
     * @param  array{family: string, interval: string, label: string, amount: float, cycle: string}  $expected
     */
    private function hint(int $actualMinor, int $expectedMinor, array $expected): string
    {
        if ($expected['interval'] === 'yearly' && $actualMinor * 12 === $expectedMinor) {
            return 'That is exactly one twelfth: the yearly figure in the plan matrix is ₪/month, so the Paddle price must be it times twelve.';
        }

        if ($expected['interval'] === 'monthly' && $actualMinor === $expectedMinor * 12) {
            return 'That is exactly twelve times: this looks like the yearly price pasted into the monthly slot.';
        }

        return '';
    }

    /** @param array<string, mixed> $price */
    private function describe(array $price): string
    {
        $amount = $price['unit_price']['amount'] ?? null;
        $currency = $price['unit_price']['currency_code'] ?? '';
        $cycle = $price['billing_cycle']['interval'] ?? 'one-time';

        if ($amount === null || !is_numeric($amount)) {
            return '';
        }

        return sprintf('%s %s / %s', number_format(((int) $amount) / 100, 2), $currency, $cycle);
    }
}
