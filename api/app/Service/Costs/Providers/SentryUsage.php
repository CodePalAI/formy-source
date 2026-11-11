<?php

namespace App\Service\Costs\Providers;

use App\Service\Costs\CheckContext;
use App\Service\Costs\CheckFailed;
use App\Service\Costs\CheckResult;
use Illuminate\Http\Client\Pool;
use Illuminate\Http\Client\Response;

/**
 * Sentry: error tracking, on a plan with a monthly event quota shared by the
 * whole organization. Past the quota Sentry drops events, and Formy's errors
 * stop being seen.
 *
 * Read from the organization stats API (`GET /api/0/organizations/{org}/stats_v2/`,
 * scope org:read): errors accepted this month, and errors rate-limited in the
 * last 24 hours with the reason. A reason of `usage_exceeded` means the quota
 * ran out and is critical; other drops (spike protection, project limits) are
 * a warning. Needs SENTRY_COSTS_AUTH_TOKEN.
 */
class SentryUsage extends CostProvider
{
    public function inUse(): bool
    {
        return filled(config('sentry.dsn'));
    }

    public function setupMissing(): ?string
    {
        return filled(config('costs.sentry.auth_token')) ? null : 'missing_token';
    }

    public function links(): array
    {
        $org = $this->organization();

        return array_map(fn ($url) => is_string($url) ? str_replace('{org}', $org, $url) : null, parent::links());
    }

    public function request(Pool $pool, CheckContext $context): void
    {
        $url = rtrim((string) config('costs.sentry.base_url', 'https://sentry.io'), '/')
            .'/api/0/organizations/'.$this->organization().'/stats_v2/';
        $token = (string) config('costs.sentry.auth_token');

        $this->http($pool, 'month')->withToken($token)->acceptJson()->get($url, [
            'field' => 'sum(quantity)',
            'groupBy' => 'outcome',
            'category' => 'error',
            'start' => $context->monthStart()->toIso8601ZuluString(),
            'end' => $context->now->utc()->toIso8601ZuluString(),
            'interval' => '1d',
        ]);

        $this->http($pool, 'dropped')->withToken($token)->acceptJson()->get(
            $url.'?'.http_build_query([
                'field' => 'sum(quantity)',
                'category' => 'error',
                'outcome' => 'rate_limited',
                'statsPeriod' => '24h',
                'interval' => '1h',
            ]).'&groupBy=outcome&groupBy=reason',
        );
    }

    public function parse(array $responses, CheckContext $context): CheckResult
    {
        $month = $this->response($responses, 'month');
        $accepted = 0.0;
        foreach ($this->groups($month) as $group) {
            if (($group['by']['outcome'] ?? null) === 'accepted') {
                $accepted += (float) ($group['totals']['sum(quantity)'] ?? 0);
            }
        }

        $signals = [];
        $dropped = 0.0;
        $quotaDropped = 0.0;
        $droppedResponse = $responses[$this->id.':dropped'] ?? null;
        if ($droppedResponse instanceof Response && $droppedResponse->successful()) {
            foreach ($this->groups($droppedResponse) as $group) {
                if (($group['by']['outcome'] ?? null) !== 'rate_limited') {
                    continue;
                }
                $quantity = (float) ($group['totals']['sum(quantity)'] ?? 0);
                $dropped += $quantity;
                if (self::isQuotaReason((string) ($group['by']['reason'] ?? ''))) {
                    $quotaDropped += $quantity;
                }
            }
        }
        if ($quotaDropped > 0) {
            $signals['quota_exceeded'] = CheckResult::LEVEL_CRITICAL;
        } elseif ($dropped > 0) {
            $signals['events_dropped'] = CheckResult::LEVEL_LOW;
        }

        return new CheckResult(
            quotaUsed: $accepted,
            quotaUnit: 'errors',
            quotaPeriod: 'month',
            signals: $signals,
            details: ['dropped_24h' => $dropped, 'organization' => $this->organization()],
        );
    }

    /** Sentry names a quota drop `usage_exceeded` (shown as "Quota" in its UI). */
    public static function isQuotaReason(string $reason): bool
    {
        $reason = strtolower($reason);

        return $reason === 'usage_exceeded' || $reason === 'grace_period' || str_contains($reason, 'quota');
    }

    /** @return list<array<string, mixed>> */
    private function groups(Response $response): array
    {
        $groups = $response->json('groups');
        if (! is_array($groups)) {
            throw CheckFailed::error('invalid_response');
        }

        return array_values(array_filter($groups, 'is_array'));
    }

    private function organization(): string
    {
        $org = (string) config('costs.sentry.organization', 'codepal-lv');

        return preg_match('/\A[a-z0-9][a-z0-9-]{0,63}\z/', $org) === 1 ? $org : 'codepal-lv';
    }
}
