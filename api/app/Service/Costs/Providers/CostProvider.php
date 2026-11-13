<?php

namespace App\Service\Costs\Providers;

use App\Service\Costs\CheckContext;
use App\Service\Costs\CheckFailed;
use App\Service\Costs\CheckResult;
use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Pool;
use Illuminate\Http\Client\Response;

/**
 * One vendor on /admin/costs.
 *
 * A check runs in two halves so that every vendor is asked at once: request()
 * adds this vendor's calls to a shared Http::pool, and parse() reads what came
 * back. A vendor whose numbers come only from Formy's own tables registers no
 * call and does its work in parse().
 *
 * Adapters never put a key, a token or a provider's response body into what
 * they return or log; failures are short codes (`unauthorized`, `timeout`).
 */
abstract class CostProvider
{
    /** @param  array<string, mixed>  $definition  the registry entry in config/costs.php */
    public function __construct(
        protected readonly string $id,
        protected readonly array $definition,
    ) {
    }

    public function id(): string
    {
        return $this->id;
    }

    /** @return array<string, mixed> */
    public function definition(): array
    {
        return $this->definition;
    }

    public function name(): string
    {
        return (string) ($this->definition['name'] ?? $this->id);
    }

    public function billing(): string
    {
        return (string) ($this->definition['billing'] ?? 'postpaid');
    }

    /** Whether this deployment uses the vendor at all. */
    abstract public function inUse(): bool;

    /**
     * Why the check cannot run yet although the vendor is in use (a missing
     * optional key), or null when it can.
     */
    public function setupMissing(): ?string
    {
        return null;
    }

    /**
     * False for a vendor with nothing to ask: it is judged on the spot from
     * what an admin recorded, and leaves no snapshots.
     */
    public function checkable(): bool
    {
        return true;
    }

    /** Never asked more often than this, whatever the page or the schedule wants. */
    public function minIntervalMinutes(): int
    {
        return 0;
    }

    /** Whether the page offers "record balance / I topped up". */
    public function acceptsManualBalance(): bool
    {
        return (bool) ($this->definition['manual_balance'] ?? false);
    }

    /** @return array<string, string|null> */
    public function links(): array
    {
        return array_map(fn ($url) => is_string($url) ? $url : null, (array) ($this->definition['links'] ?? []));
    }

    public function request(Pool $pool, CheckContext $context): void
    {
    }

    /** @param  array<string, mixed>  $responses  everything the pool returned, keyed "provider:name" */
    abstract public function parse(array $responses, CheckContext $context): CheckResult;

    protected function http(Pool $pool, string $name): PendingRequest
    {
        return $pool->as($this->id.':'.$name)
            ->timeout(max(1, (int) config('costs.timeout_seconds', 8)))
            ->connectTimeout(max(1, (int) config('costs.connect_timeout_seconds', 4)))
            ->withOptions(['allow_redirects' => false]);
    }

    /**
     * The response to one of this vendor's calls, or a CheckFailed saying why
     * there is none. Only the status code is looked at here; the body of a
     * failure is never read into a message.
     *
     * @param  array<string, mixed>  $responses
     */
    protected function response(array $responses, string $name, bool $requireSuccess = true): Response
    {
        $response = $responses[$this->id.':'.$name] ?? null;

        if (! $response instanceof Response) {
            throw CheckFailed::error($response === null ? 'no_response' : 'connection_failed');
        }

        if ($requireSuccess && ! $response->successful()) {
            throw new CheckFailed(static::failureFor($response));
        }

        return $response;
    }

    protected static function failureFor(Response $response): CheckResult
    {
        $status = $response->status();

        return match (true) {
            $status === 401 => CheckResult::error('unauthorized'),
            $status === 403 => CheckResult::error('forbidden'),
            $status === 404 => CheckResult::error('not_found'),
            $status === 429 => CheckResult::error('rate_limited'),
            $status >= 500 => CheckResult::error('provider_unavailable'),
            default => CheckResult::error('http_'.$status),
        };
    }

    protected static function number(mixed $value): ?float
    {
        return is_numeric($value) ? (float) $value : null;
    }

    /** A time for the database: in the application's zone, which the query builder does not convert to. */
    protected static function dbTime(CarbonInterface $time): CarbonImmutable
    {
        return CarbonImmutable::instance($time)->setTimezone((string) (config('app.timezone') ?: 'UTC'));
    }
}
