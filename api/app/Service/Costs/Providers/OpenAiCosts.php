<?php

namespace App\Service\Costs\Providers;

use App\Service\AI\AiFailure;
use App\Service\Costs\CheckContext;
use App\Service\Costs\CheckFailed;
use App\Service\Costs\CheckResult;
use App\Service\Costs\CostEvaluator;
use Carbon\CarbonImmutable;
use Illuminate\Http\Client\Pool;
use Illuminate\Support\Facades\DB;

/**
 * OpenAI: every AI feature in Formy runs on one prepaid account.
 *
 * OpenAI publishes no balance API, so the balance is the one an admin
 * records on the page, less what has been spent since. Spend comes from the
 * organization Costs API (`GET /v1/organization/costs`, admin key only) when
 * OPENAI_ADMIN_API_KEY is set, and otherwise from Formy's own usage log
 * (`ai_usage_events`, priced by config/ai_usage.php), which counts only the
 * calls it can price.
 *
 * With the admin key it also reads the organization's hard monthly spend
 * limit (`GET /v1/organization/spend_limit`, in cents) and treats the month's
 * spend as a quota against it.
 *
 * The provider probe (AiProviderProbe, every five minutes) is what notices an
 * empty account first: while AiFailure reports the provider unavailable, this
 * check is critical whatever the numbers say.
 */
class OpenAiCosts extends CostProvider
{
    /** The Costs API returns at most 180 daily buckets per page. */
    private const MAX_DAYS = 180;

    public function inUse(): bool
    {
        return filled(config('services.openai.api_key'));
    }

    public function acceptsManualBalance(): bool
    {
        return true;
    }

    public function request(Pool $pool, CheckContext $context): void
    {
        $adminKey = config('costs.openai.admin_api_key');
        if (! is_string($adminKey) || $adminKey === '') {
            return;
        }

        $base = rtrim((string) config('costs.openai.base_url', 'https://api.openai.com/v1'), '/');
        $start = $this->windowStart($context);
        $this->http($pool, 'costs')
            ->withToken($adminKey)
            ->acceptJson()
            ->get($base.'/organization/costs', [
                'start_time' => $start->getTimestamp(),
                'end_time' => $context->now->getTimestamp(),
                'bucket_width' => '1d',
                'limit' => self::MAX_DAYS,
            ]);

        // The organization's hard monthly spend limit, if one is set (404 when not).
        $this->http($pool, 'spend_limit')
            ->withToken($adminKey)
            ->acceptJson()
            ->get($base.'/organization/spend_limit');
    }

    public function parse(array $responses, CheckContext $context): CheckResult
    {
        $now = $context->now;
        $weekAgo = $now->subDays(7);
        $anchor = $context->anchor();
        $details = [];

        $spend = null;
        if (array_key_exists($this->id.':costs', $responses)) {
            try {
                $spend = $this->providerSpend($this->response($responses, 'costs'), $context->monthStart(), $weekAgo, $anchor);
                $details['spend_source'] = 'provider';
            } catch (CheckFailed $failure) {
                // A wrong admin key must not hide the account's state: fall
                // back to the usage log and say why.
                $details['admin_key_error'] = $failure->result->errorCode;
            }
        } else {
            $details['admin_key'] = false;
        }

        if ($spend === null) {
            $spend = [
                'mtd' => $this->internalSpend($context->monthStart(), $now),
                'week' => $this->internalSpend($weekAgo, $now),
                'since_anchor' => $anchor !== null ? $this->internalSpend($anchor, $now) : null,
                'source' => 'internal',
            ];
        }

        $perDay = round($spend['week'] / 7, 4);

        [$spendLimit, $limitDetails] = $this->spendLimit($responses);
        $details += $limitDetails;

        $balance = null;
        if ($anchor !== null) {
            $balance = round((float) $context->state->manual_balance - (float) ($spend['since_anchor'] ?? 0), 4);
        }

        $status = AiFailure::status();
        $signals = [];
        $exhaustedAt = null;
        if ($status['unavailable']) {
            $signals['exhausted'] = CheckResult::LEVEL_CRITICAL;
            $exhaustedAt = isset($status['unavailable_since']) ? CarbonImmutable::parse((string) $status['unavailable_since']) : $now;
        }
        if (is_array($status['probe'])) {
            $details['probe'] = (string) ($status['probe']['outcome'] ?? '');
            $details['probe_at'] = (string) ($status['probe']['checked_at'] ?? '');
        }

        return new CheckResult(
            balance: $balance,
            balanceUnit: $balance !== null ? 'USD' : null,
            balanceEstimated: $balance !== null,
            // With a hard spend limit, the month's spend is a quota: OpenAI
            // refuses every request once it is reached.
            quotaUsed: $spendLimit !== null ? round($spend['mtd'], 2) : null,
            quotaLimit: $spendLimit,
            quotaUnit: $spendLimit !== null ? 'USD' : null,
            quotaPeriod: $spendLimit !== null ? 'month' : null,
            quotaResetsAt: $spendLimit !== null ? $context->monthStart()->addMonth() : null,
            spendMtd: round($spend['mtd'], 4),
            spendForecast: CostEvaluator::monthEndForecast($spend['mtd'], $perDay, $now),
            spendPerDay: $perDay,
            spendCurrency: 'USD',
            spendSource: $spend['source'],
            signals: $signals,
            details: $details,
            exhaustedAt: $exhaustedAt,
        );
    }

    /**
     * The hard spend limit in dollars, or null when none is set or it could
     * not be read.
     *
     * @param  array<string, mixed>  $responses
     * @return array{0: ?float, 1: array<string, mixed>}
     */
    private function spendLimit(array $responses): array
    {
        if (! array_key_exists($this->id.':spend_limit', $responses)) {
            return [null, []];
        }

        try {
            $response = $this->response($responses, 'spend_limit', false);
        } catch (CheckFailed $failure) {
            return [null, ['spend_limit_error' => $failure->result->errorCode]];
        }

        if ($response->status() === 404) {
            return [null, ['spend_limit' => false]];
        }
        if (! $response->successful()) {
            return [null, ['spend_limit_error' => static::failureFor($response)->errorCode]];
        }

        $cents = self::number($response->json('threshold_amount'));
        if ($cents === null || $cents <= 0 || strtoupper((string) $response->json('currency')) !== 'USD') {
            return [null, []];
        }

        return [round($cents / 100, 2), array_filter([
            'spend_limit_enforcement' => is_string($response->json('enforcement.status')) ? $response->json('enforcement.status') : null,
        ])];
    }

    /**
     * Sums the daily buckets: since the start of the month, over the last
     * seven days, and since the recorded balance. Buckets are whole UTC days,
     * so "since the recorded balance" also counts what was spent earlier on
     * the day it was recorded: the estimate errs low, which is the safe side.
     *
     * @return array{mtd: float, week: float, since_anchor: ?float, source: string}
     */
    private function providerSpend($response, CarbonImmutable $monthStart, CarbonImmutable $weekAgo, ?CarbonImmutable $anchor): array
    {
        $buckets = $response->json('data');
        if (! is_array($buckets)) {
            throw CheckFailed::error('invalid_response');
        }

        $anchorDay = $anchor?->startOfDay()->getTimestamp();
        $mtd = 0.0;
        $week = 0.0;
        $sinceAnchor = $anchor !== null ? 0.0 : null;

        foreach ($buckets as $bucket) {
            $start = (int) ($bucket['start_time'] ?? 0);
            $amount = 0.0;
            foreach ((array) ($bucket['results'] ?? []) as $result) {
                $currency = strtolower((string) ($result['amount']['currency'] ?? 'usd'));
                if ($currency === 'usd') {
                    $amount += (float) ($result['amount']['value'] ?? 0);
                }
            }

            if ($start >= $monthStart->getTimestamp()) {
                $mtd += $amount;
            }
            if ($start >= $weekAgo->startOfDay()->getTimestamp()) {
                $week += $amount;
            }
            if ($anchorDay !== null && $start >= $anchorDay) {
                $sinceAnchor += $amount;
            }
        }

        return ['mtd' => $mtd, 'week' => $week, 'since_anchor' => $sinceAnchor, 'source' => 'provider'];
    }

    private function internalSpend(CarbonImmutable $from, CarbonImmutable $to): float
    {
        $micros = DB::table('ai_usage_events')
            ->where('created_at', '>=', self::dbTime($from))
            ->where('created_at', '<', self::dbTime($to))
            ->sum('cost_micros');

        return round(((int) $micros) / 1_000_000, 4);
    }

    private function windowStart(CheckContext $context): CarbonImmutable
    {
        $start = $context->monthStart();
        $weekAgo = $context->now->utc()->subDays(7)->startOfDay();
        if ($weekAgo->lessThan($start)) {
            $start = $weekAgo;
        }
        $anchor = $context->anchor()?->startOfDay();
        if ($anchor !== null && $anchor->lessThan($start)) {
            $start = $anchor;
        }

        $earliest = $context->now->utc()->subDays(self::MAX_DAYS - 1)->startOfDay();

        return $start->lessThan($earliest) ? $earliest : $start;
    }
}
