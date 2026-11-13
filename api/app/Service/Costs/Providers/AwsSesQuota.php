<?php

namespace App\Service\Costs\Providers;

use App\Service\Costs\AwsSigner;
use App\Service\Costs\CheckContext;
use App\Service\Costs\CheckFailed;
use App\Service\Costs\CheckResult;
use Illuminate\Http\Client\Pool;

/**
 * Amazon SES: every email Formy sends. Not a balance but a ceiling: the
 * account may send so many messages in any 24 hours, and past it SES refuses.
 *
 * SESv2 GetAccount (GET /v2/email/account) returns the quota, what was sent
 * in the last 24 hours, and whether AWS has put sending on probation or shut
 * it down. Needs ses:GetAccount on the task role.
 */
class AwsSesQuota extends CostProvider
{
    public function inUse(): bool
    {
        return config('mail.default') === 'ses';
    }

    public function request(Pool $pool, CheckContext $context): void
    {
        $region = $this->region();
        $url = "https://email.{$region}.amazonaws.com/v2/email/account";
        $headers = app(AwsSigner::class)->sign('GET', $url, 'ses', $region);

        $this->http($pool, 'account')->withHeaders($headers)->get($url);
    }

    public function parse(array $responses, CheckContext $context): CheckResult
    {
        $response = $this->response($responses, 'account', false);
        if (! $response->successful()) {
            throw new CheckFailed(AwsCostExplorer::awsFailure($response));
        }

        $quota = $response->json('SendQuota');
        if (! is_array($quota)) {
            throw CheckFailed::error('invalid_response');
        }

        $max = self::number($quota['Max24HourSend'] ?? null);
        $sent = self::number($quota['SentLast24Hours'] ?? null) ?? 0.0;
        $enforcement = strtoupper((string) ($response->json('EnforcementStatus') ?? ''));
        $production = $response->json('ProductionAccessEnabled');

        $signals = [];
        if ($response->json('SendingEnabled') === false) {
            $signals['sending_disabled'] = CheckResult::LEVEL_CRITICAL;
        }
        if ($enforcement === 'SHUTDOWN') {
            $signals['account_shutdown'] = CheckResult::LEVEL_CRITICAL;
        } elseif ($enforcement === 'PROBATION') {
            $signals['account_probation'] = CheckResult::LEVEL_LOW;
        }
        if ($production === false) {
            $signals['sandbox'] = CheckResult::LEVEL_LOW;
        }

        return new CheckResult(
            // A negative maximum means no limit.
            quotaUsed: $sent,
            quotaLimit: $max !== null && $max > 0 ? $max : null,
            quotaUnit: 'emails',
            quotaPeriod: '24h',
            signals: $signals,
            details: array_filter([
                'max_send_rate' => self::number($quota['MaxSendRate'] ?? null),
                'enforcement' => $enforcement !== '' ? $enforcement : null,
                'production_access' => is_bool($production) ? $production : null,
                'region' => $this->region(),
            ], fn ($value) => $value !== null),
        );
    }

    private function region(): string
    {
        $region = (string) (config('services.ses.region') ?: 'us-east-1');

        return preg_match('/\A[a-z]{2}(-[a-z]+)+-\d\z/', $region) === 1 ? $region : 'us-east-1';
    }
}
