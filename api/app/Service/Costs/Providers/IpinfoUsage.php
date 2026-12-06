<?php

namespace App\Service\Costs\Providers;

use App\Service\Costs\CheckContext;
use App\Service\Costs\CheckFailed;
use App\Service\Costs\CheckResult;
use Illuminate\Http\Client\Pool;

/**
 * IPinfo: the visitor-location lookups behind form analytics
 * (IpLocationService, the Lite API).
 *
 * `GET https://ipinfo.io/me` with the token returns the token's own details,
 * request counts among them. IPinfo Lite has no monthly cap; a paid plan has
 * one, past which lookups get HTTP 429. The check also catches a revoked
 * token before analytics quietly stops locating anyone.
 */
class IpinfoUsage extends CostProvider
{
    public function inUse(): bool
    {
        return filled(config('services.ipinfo.token'));
    }

    public function request(Pool $pool, CheckContext $context): void
    {
        $this->http($pool, 'me')
            ->withToken((string) config('services.ipinfo.token'))
            ->acceptJson()
            ->get('https://ipinfo.io/me');
    }

    public function parse(array $responses, CheckContext $context): CheckResult
    {
        $response = $this->response($responses, 'me');
        $requests = $response->json('requests');
        if (! is_array($response->json()) || ($requests !== null && ! is_array($requests))) {
            throw CheckFailed::error('invalid_response');
        }

        $month = self::number($requests['month'] ?? null);
        $limit = self::number($requests['limit'] ?? null);

        return new CheckResult(
            quotaUsed: $month ?? 0.0,
            quotaLimit: $limit !== null && $limit > 0 ? $limit : null,
            quotaUnit: 'requests',
            quotaPeriod: 'month',
            quotaResetsAt: $context->monthStart()->addMonth(),
            details: array_filter([
                'requests_today' => self::number($requests['day'] ?? null),
                'remaining' => self::number($requests['remaining'] ?? null),
            ], fn ($value) => $value !== null),
        );
    }
}
