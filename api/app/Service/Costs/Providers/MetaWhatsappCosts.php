<?php

namespace App\Service\Costs\Providers;

use App\Service\Costs\CheckContext;
use App\Service\Costs\CheckFailed;
use App\Service\Costs\CheckResult;
use App\Service\Costs\CostEvaluator;
use Carbon\CarbonImmutable;
use Illuminate\Http\Client\Pool;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\DB;

/**
 * WhatsApp through Meta's Cloud API: account welcomes, signing invitations,
 * codes. Billed per delivered template message to the payment method on the
 * WhatsApp Business Account, monthly.
 *
 * - Spend: the WABA's `pricing_analytics` (daily cost, in the WABA's
 *   `currency`) since the start of the month.
 * - Quota: the business portfolio's messaging limit, read from the phone
 *   number's `whatsapp_business_manager_messaging_limit` (TIER_250, TIER_2K,
 *   ...: users a business may start conversations with per rolling 24 hours),
 *   against the distinct recipients Formy sent to in the last 24 hours.
 * - The number's `quality_rating`: RED is a warning, the step before Meta
 *   lowers the limit. Its `health_status.can_send_message`: LIMITED is a
 *   warning, BLOCKED critical.
 * - Error 131042 on a send means Meta refused it over the payment method:
 *   critical while it is less than a day old.
 */
class MetaWhatsappCosts extends CostProvider
{
    private const PAYMENT_ERROR = '131042';

    public function inUse(): bool
    {
        return filled(config('messaging.meta.access_token'));
    }

    public function setupMissing(): ?string
    {
        return $this->wabaId() === null || $this->phoneNumberId() === null ? 'missing_waba_id' : null;
    }

    public function request(Pool $pool, CheckContext $context): void
    {
        $base = 'https://graph.facebook.com/'.$this->version();
        $token = (string) config('messaging.meta.access_token');

        $this->http($pool, 'phone')
            ->withToken($token)
            ->acceptJson()
            ->get($base.'/'.$this->phoneNumberId(), [
                'fields' => 'whatsapp_business_manager_messaging_limit,quality_rating,health_status',
            ]);

        $start = $this->windowStart($context);
        $this->http($pool, 'pricing')
            ->withToken($token)
            ->acceptJson()
            ->get($base.'/'.$this->wabaId(), [
                'fields' => sprintf(
                    'currency,pricing_analytics.start(%d).end(%d).granularity(DAILY)',
                    $start->getTimestamp(),
                    $context->now->getTimestamp(),
                ),
            ]);
    }

    public function parse(array $responses, CheckContext $context): CheckResult
    {
        $now = $context->now;
        $details = [];
        $signals = [];
        $failures = [];

        $limit = null;
        $used = null;
        try {
            $phone = $this->response($responses, 'phone', false);
            if (! $phone->successful()) {
                throw new CheckFailed(self::graphFailure($phone));
            }
            $tier = (string) ($phone->json('whatsapp_business_manager_messaging_limit') ?? '');
            $details['tier'] = $tier !== '' ? $tier : null;
            $limit = self::tierLimit($tier);
            $quality = strtoupper((string) ($phone->json('quality_rating') ?? ''));
            if ($quality !== '') {
                $details['quality'] = $quality;
            }
            if ($quality === 'RED') {
                $signals['quality_red'] = CheckResult::LEVEL_LOW;
            }
            $health = strtoupper((string) ($phone->json('health_status.can_send_message') ?? ''));
            if ($health !== '') {
                $details['can_send'] = $health;
            }
            if ($health === 'BLOCKED') {
                $signals['sending_blocked'] = CheckResult::LEVEL_CRITICAL;
            } elseif ($health === 'LIMITED') {
                $signals['sending_limited'] = CheckResult::LEVEL_LOW;
            }
            $used = (float) DB::table('messaging_deliveries')
                ->where('provider', 'meta_cloud')
                ->where('created_at', '>=', self::dbTime($now->subDay()))
                ->distinct()
                ->count('recipient_hash');
        } catch (CheckFailed $failure) {
            $failures['phone'] = $failure->result;
        }

        $spendMtd = null;
        $perDay = null;
        $currency = null;
        try {
            $pricing = $this->response($responses, 'pricing', false);
            if (! $pricing->successful()) {
                throw new CheckFailed(self::graphFailure($pricing));
            }
            $currency = strtoupper((string) ($pricing->json('currency') ?? 'USD')) ?: 'USD';
            [$spendMtd, $week] = $this->sumCost((array) $pricing->json('pricing_analytics.data', []), $context);
            $perDay = round($week / 7, 4);
        } catch (CheckFailed $failure) {
            $failures['pricing'] = $failure->result;
        }

        if (count($failures) === 2) {
            // Both calls failed the same way more often than not; report the first.
            throw new CheckFailed($failures['phone']);
        }
        foreach ($failures as $name => $failure) {
            $details[$name.'_error'] = $failure->errorCode;
        }

        $paymentError = DB::table('messaging_deliveries')
            ->where('provider', 'meta_cloud')
            ->where('error_code', self::PAYMENT_ERROR)
            ->max('created_at');
        $exhaustedAt = $paymentError !== null ? CarbonImmutable::parse((string) $paymentError, (string) (config('app.timezone') ?: 'UTC')) : null;
        if ($exhaustedAt !== null && $exhaustedAt->greaterThan($now->subDay())) {
            $signals['payment_issue'] = CheckResult::LEVEL_CRITICAL;
        }

        return new CheckResult(
            quotaUsed: $used,
            quotaLimit: $limit,
            quotaUnit: 'recipients',
            quotaPeriod: '24h',
            spendMtd: $spendMtd,
            spendForecast: CostEvaluator::monthEndForecast($spendMtd, $perDay, $now),
            spendPerDay: $perDay,
            spendCurrency: $spendMtd !== null ? $currency : null,
            spendSource: $spendMtd !== null ? 'provider' : null,
            signals: $signals,
            details: array_filter($details, fn ($value) => $value !== null),
            exhaustedAt: $exhaustedAt,
        );
    }

    /** TIER_250 => 250, TIER_2K => 2000, TIER_100K => 100000; unlimited or unknown => null. */
    public static function tierLimit(string $tier): ?float
    {
        if (preg_match('/\ATIER_(\d+)(K?)\z/', strtoupper($tier), $match) !== 1) {
            return null;
        }

        return (float) ((int) $match[1] * ($match[2] === 'K' ? 1000 : 1));
    }

    /**
     * Graph errors carry a numeric code; 190 is a bad or expired token, 10 and
     * 200-299 a missing permission. Only the code's meaning is kept.
     */
    public static function graphFailure(Response $response): CheckResult
    {
        $code = (int) ($response->json('error.code') ?? 0);

        return match (true) {
            $code === 190 => CheckResult::error('unauthorized'),
            $code === 10 || ($code >= 200 && $code < 300) => CheckResult::setupNeeded('missing_permission'),
            $code === 4 || $code === 80007 => CheckResult::error('rate_limited'),
            default => static::failureFor($response),
        };
    }

    /**
     * @param  array<int, mixed>  $data
     * @return array{0: float, 1: float} month to date, last seven days
     */
    private function sumCost(array $data, CheckContext $context): array
    {
        $monthStart = $context->monthStart()->getTimestamp();
        $weekAgo = $context->now->subDays(7)->getTimestamp();
        $mtd = 0.0;
        $week = 0.0;

        foreach ($data as $series) {
            foreach ((array) ($series['data_points'] ?? []) as $point) {
                $cost = (float) ($point['cost'] ?? 0);
                $start = (int) ($point['start'] ?? 0);
                if ($start >= $monthStart) {
                    $mtd += $cost;
                }
                if ($start >= $weekAgo) {
                    $week += $cost;
                }
            }
        }

        return [round($mtd, 4), round($week, 4)];
    }

    private function windowStart(CheckContext $context): CarbonImmutable
    {
        $weekAgo = $context->now->utc()->subDays(7)->startOfDay();

        return $weekAgo->lessThan($context->monthStart()) ? $weekAgo : $context->monthStart();
    }

    private function version(): string
    {
        $version = (string) config('messaging.meta.graph_version', 'v26.0');

        return preg_match('/\Av\d+\.\d+\z/', $version) === 1 ? $version : 'v26.0';
    }

    private function wabaId(): ?string
    {
        $id = (string) config('messaging.meta.waba_id', '');

        return preg_match('/\A\d{5,30}\z/', $id) === 1 ? $id : null;
    }

    private function phoneNumberId(): ?string
    {
        $id = (string) config('messaging.meta.phone_number_id', '');

        return preg_match('/\A\d{5,30}\z/', $id) === 1 ? $id : null;
    }
}
