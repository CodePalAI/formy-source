<?php

namespace App\Service\Costs\Providers;

use App\Service\Costs\CheckContext;
use App\Service\Costs\CheckFailed;
use App\Service\Costs\CheckResult;
use Illuminate\Http\Client\Pool;

/**
 * Unsplash: stock photos in the form editor. Free, but rate limited per hour
 * (50 requests for a demo application, 1,000 once approved for production).
 * Every API answer reports the hour's limit and what remains in
 * X-Ratelimit-Limit and X-Ratelimit-Remaining; the check spends one request
 * of the hour to read them.
 */
class UnsplashRateLimit extends CostProvider
{
    public function inUse(): bool
    {
        return filled(config('services.unsplash.access_key'));
    }

    public function request(Pool $pool, CheckContext $context): void
    {
        $this->http($pool, 'photos')
            ->withHeaders([
                'Authorization' => 'Client-ID '.config('services.unsplash.access_key'),
                'Accept-Version' => 'v1',
            ])
            ->acceptJson()
            ->get('https://api.unsplash.com/photos', ['per_page' => 1]);
    }

    public function parse(array $responses, CheckContext $context): CheckResult
    {
        $response = $this->response($responses, 'photos', false);
        $limit = self::number($response->header('X-Ratelimit-Limit'));
        $remaining = self::number($response->header('X-Ratelimit-Remaining'));

        // An exhausted hour answers 403 with the headers still set.
        if (! $response->successful() && ! ($response->status() === 403 && $remaining === 0.0)) {
            throw new CheckFailed(static::failureFor($response));
        }
        if ($limit === null || $remaining === null) {
            throw CheckFailed::error('invalid_response');
        }

        return new CheckResult(
            quotaUsed: max(0, $limit - $remaining),
            quotaLimit: $limit > 0 ? $limit : null,
            quotaUnit: 'requests',
            quotaPeriod: 'hour',
            quotaResetsAt: $context->now->addHour()->startOfHour(),
            details: ['plan' => $limit > 50 ? 'production' : 'demo'],
        );
    }
}
