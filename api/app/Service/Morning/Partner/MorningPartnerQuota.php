<?php

namespace App\Service\Morning\Partner;

use App\Service\Morning\MorningTelemetry;
use Illuminate\Support\Carbon;
use Sentry\Severity;
use Sentry\State\Scope;

/**
 * Formy's daily budget of approval requests at Morning.
 *
 * Morning caps the connection requests a partner may send each day — 30 in
 * production and 10 in the sandbox, per Morning's partner team, re-sends
 * included — and the cap is shared by every Formy customer. Past it, Morning
 * answers 3007 and nobody can connect until its day turns.
 *
 * Every request Formy sends is counted here, by Israel's calendar day (the
 * same guess the 3007 hold uses: Morning does not document its reset). When
 * the count reaches two thirds of the cap, one warning goes to Sentry, where
 * someone sees it the same day, so the quota can be raised with Morning
 * before customers meet the refusal.
 */
class MorningPartnerQuota
{
    public function recordRequest(string $environment): int
    {
        $store = MorningDurableCache::store();
        $day = $this->today();
        $expires = $this->nextLocalMidnight()->addDay();
        $key = 'morning:partner:requests:' . $environment . ':' . $day;

        $store->add($key, 0, $expires);
        $count = (int) $store->increment($key);

        $warnAt = $this->warningLevel($environment);

        if ($warnAt > 0 && $count >= $warnAt
            && $store->add('morning:partner:quota-warned:' . $environment . ':' . $day, true, $expires)) {
            $this->warn($environment, $count, $warnAt);
        }

        return $count;
    }

    public function sentToday(string $environment): int
    {
        return (int) MorningDurableCache::store()->get('morning:partner:requests:' . $environment . ':' . $this->today(), 0);
    }

    public function quota(string $environment): int
    {
        return max(0, (int) config('morning.partner.daily_quota.' . $environment, 0));
    }

    /** Two thirds of the cap: 20 of production's 30, 7 of the sandbox's 10. */
    public function warningLevel(string $environment): int
    {
        $quota = $this->quota($environment);

        return $quota > 0 ? (int) ceil($quota * 2 / 3) : 0;
    }

    private function warn(string $environment, int $count, int $warnAt): void
    {
        app(MorningTelemetry::class)->record(MorningTelemetry::PARTNER_QUOTA_NEARING, [
            'environment' => $environment,
            'count' => $count,
            'warning_level' => $warnAt,
            'quota' => $this->quota($environment),
        ]);

        try {
            \Sentry\withScope(function (Scope $scope) use ($environment, $count, $warnAt): void {
                $scope->setFingerprint(['morning-partner-quota-nearing', $environment]);
                $scope->setTag('morning_environment', $environment);
                $scope->setContext('morning_partner_quota', [
                    'requests_today' => $count,
                    'warning_level' => $warnAt,
                    'daily_quota' => $this->quota($environment),
                ]);
                $scope->setLevel(Severity::warning());

                \Sentry\captureMessage(
                    "Morning connection requests today ({$environment}): {$count} of " . $this->quota($environment)
                        . ' — ask Morning to raise the daily quota before customers get 3007',
                    Severity::warning(),
                );
            });
        } catch (\Throwable) {
            // A warning must never fail the customer's request.
        }
    }

    private function today(): string
    {
        return now('Asia/Jerusalem')->toDateString();
    }

    private function nextLocalMidnight(): Carbon
    {
        return now('Asia/Jerusalem')->addDay()->startOfDay()->utc();
    }
}
