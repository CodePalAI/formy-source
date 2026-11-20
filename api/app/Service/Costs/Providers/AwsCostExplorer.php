<?php

namespace App\Service\Costs\Providers;

use App\Service\Costs\AwsSigner;
use App\Service\Costs\CheckContext;
use App\Service\Costs\CheckFailed;
use App\Service\Costs\CheckResult;
use Illuminate\Http\Client\Pool;
use Illuminate\Http\Client\Response;

/**
 * AWS: everything Formy runs on (ECS, RDS, S3, CloudFront, SES...), billed
 * monthly in arrears.
 *
 * Month-to-date cost by service from Cost Explorer's GetCostAndUsage, and the
 * rest of the month from GetCostForecast, both filtered by Formy's
 * cost-allocation tags (config costs.aws.cost_tag). Cost Explorer bills
 * $0.01 per request, so this runs at most every twelve hours.
 *
 * Needs ce:GetCostAndUsage and ce:GetCostForecast on the task role
 * (infra/terraform/ecs.tf), and Cost Explorer enabled on the account.
 */
class AwsCostExplorer extends CostProvider
{
    private const ENDPOINT = 'https://ce.us-east-1.amazonaws.com/';
    private const TARGET = 'AWSInsightsIndexService';
    private const CONTENT_TYPE = 'application/x-amz-json-1.1';

    public function inUse(): bool
    {
        return (bool) config('costs.aws.enabled', false);
    }

    public function minIntervalMinutes(): int
    {
        return max(0, (int) config('costs.aws.min_interval_minutes', 720));
    }

    public function request(Pool $pool, CheckContext $context): void
    {
        $today = $context->now->utc()->startOfDay();
        $tomorrow = $today->addDay();
        $nextMonth = $context->monthStart()->addMonth();
        $filter = self::filter();

        $usage = [
            'TimePeriod' => ['Start' => $context->monthStart()->toDateString(), 'End' => $tomorrow->toDateString()],
            'Granularity' => 'MONTHLY',
            'Metrics' => ['UnblendedCost'],
            'GroupBy' => [['Type' => 'DIMENSION', 'Key' => 'SERVICE']],
        ] + ($filter ? ['Filter' => $filter] : []);
        $this->signed($pool, 'usage', 'GetCostAndUsage', $usage);

        // On the month's last day there is nothing left to forecast.
        if ($tomorrow->lessThan($nextMonth)) {
            $forecast = [
                'TimePeriod' => ['Start' => $tomorrow->toDateString(), 'End' => $nextMonth->toDateString()],
                'Metric' => 'UNBLENDED_COST',
                'Granularity' => 'MONTHLY',
            ] + ($filter ? ['Filter' => $filter] : []);
            $this->signed($pool, 'forecast', 'GetCostForecast', $forecast);
        }
    }

    public function parse(array $responses, CheckContext $context): CheckResult
    {
        $usage = $this->response($responses, 'usage', false);
        if (! $usage->successful()) {
            throw new CheckFailed(self::awsFailure($usage));
        }

        $services = [];
        $estimated = false;
        $currency = 'USD';
        foreach ((array) $usage->json('ResultsByTime', []) as $period) {
            $estimated = $estimated || (bool) ($period['Estimated'] ?? false);
            foreach ((array) ($period['Groups'] ?? []) as $group) {
                $name = (string) ($group['Keys'][0] ?? 'Other');
                $metric = $group['Metrics']['UnblendedCost'] ?? [];
                $currency = (string) ($metric['Unit'] ?? $currency);
                $services[$name] = ($services[$name] ?? 0) + (float) ($metric['Amount'] ?? 0);
            }
            // Ungrouped answers carry the sum in Total instead.
            if (empty($period['Groups']) && isset($period['Total']['UnblendedCost']['Amount'])) {
                $services['Total'] = ($services['Total'] ?? 0) + (float) $period['Total']['UnblendedCost']['Amount'];
            }
        }

        $mtd = round(array_sum($services), 4);
        arsort($services);
        $breakdown = [];
        foreach (array_slice($services, 0, 8, true) as $name => $amount) {
            if ($amount >= 0.01) {
                $breakdown[] = ['label' => mb_substr($name, 0, 80), 'amount' => round($amount, 2)];
            }
        }

        $details = ['breakdown' => $breakdown, 'estimated' => $estimated, 'cost_tag' => (string) config('costs.aws.cost_tag', '')];

        $remaining = null;
        if (array_key_exists($this->id.':forecast', $responses)) {
            $forecast = $responses[$this->id.':forecast'];
            if ($forecast instanceof Response && $forecast->successful()) {
                $remaining = self::number($forecast->json('Total.Amount'));
            } else {
                // Too little history is the usual reason; the month-to-date
                // figure stands on its own.
                $details['forecast_error'] = $forecast instanceof Response ? self::awsFailure($forecast)->errorCode : 'connection_failed';
            }
        }

        $elapsedDays = max(1 / 24, ($context->now->getTimestamp() - $context->monthStart()->getTimestamp()) / 86400);

        return new CheckResult(
            spendMtd: $mtd,
            spendForecast: $remaining !== null ? round($mtd + $remaining, 4) : null,
            spendPerDay: round($mtd / $elapsedDays, 4),
            spendCurrency: $currency,
            spendSource: 'provider',
            details: $details,
        );
    }

    /**
     * `Key=value` or `Key=value1,value2`: cost carrying any of the values.
     * Formy's main stack is `Project=formy` and its evidence plane
     * `Project=formy-evidence`, in an account other products share.
     *
     * @return array<string, mixed>|null
     */
    public static function filter(?string $tag = null): ?array
    {
        $tag = trim($tag ?? (string) config('costs.aws.cost_tag', ''));
        if ($tag === '' || ! str_contains($tag, '=')) {
            return null;
        }
        [$key, $values] = array_map('trim', explode('=', $tag, 2));
        $values = array_values(array_unique(array_filter(array_map('trim', explode(',', $values)), 'strlen')));

        return $key === '' || $values === [] ? null : ['Tags' => ['Key' => $key, 'Values' => $values]];
    }

    /** @param  array<string, mixed>  $payload */
    private function signed(Pool $pool, string $name, string $operation, array $payload): void
    {
        $body = json_encode($payload, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES);
        $headers = app(AwsSigner::class)->sign('POST', self::ENDPOINT, 'ce', 'us-east-1', [
            'Content-Type' => self::CONTENT_TYPE,
            'X-Amz-Target' => self::TARGET.'.'.$operation,
        ], $body);

        $this->http($pool, $name)
            ->withHeaders($headers)
            ->withBody($body, self::CONTENT_TYPE)
            ->post(self::ENDPOINT);
    }

    /**
     * AWS JSON errors name their type in `__type` (sometimes prefixed with a
     * namespace) or the x-amzn-ErrorType header. Only the type is kept.
     */
    public static function awsFailure(Response $response): CheckResult
    {
        $type = (string) ($response->json('__type') ?? $response->header('x-amzn-ErrorType') ?? '');
        $type = preg_replace('/^.*#|:.*$/', '', $type) ?? '';

        return match (true) {
            str_starts_with($type, 'AccessDenied') => CheckResult::setupNeeded('iam_permission_missing'),
            $type === 'DataUnavailableException' => CheckResult::setupNeeded('cost_explorer_not_enabled'),
            in_array($type, ['UnrecognizedClientException', 'InvalidClientTokenId', 'ExpiredTokenException', 'InvalidSignatureException'], true) => CheckResult::error('unauthorized'),
            in_array($type, ['LimitExceededException', 'ThrottlingException', 'TooManyRequestsException'], true) => CheckResult::error('rate_limited'),
            $response->status() === 403 => CheckResult::setupNeeded('iam_permission_missing'),
            default => static::failureFor($response),
        };
    }
}
