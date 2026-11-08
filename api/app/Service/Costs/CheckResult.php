<?php

namespace App\Service\Costs;

use Carbon\CarbonImmutable;
use Carbon\CarbonInterface;

/**
 * What one check learned about one vendor. Adapters build it; CostMonitor
 * stores it as a snapshot and CostEvaluator judges it.
 *
 * Only numbers and short codes: an adapter never puts a key, a token or a
 * provider's error body in here, so nothing in a snapshot can leak one.
 */
final class CheckResult
{
    public const OUTCOME_OK = 'ok';
    public const OUTCOME_ERROR = 'error';
    public const OUTCOME_SETUP = 'setup_needed';

    public const LEVEL_LOW = 'low';
    public const LEVEL_CRITICAL = 'critical';

    /**
     * @param  array<string, string>  $signals  code => low|critical, for what the
     *                                         numbers alone do not show (an
     *                                         account the provider suspended)
     * @param  array<string, mixed>  $details  scalars and short lists for the card
     */
    public function __construct(
        public readonly string $outcome = self::OUTCOME_OK,
        public readonly ?string $errorCode = null,
        public readonly ?float $balance = null,
        public readonly ?string $balanceUnit = null,
        public readonly bool $balanceEstimated = false,
        public readonly ?float $quotaUsed = null,
        public readonly ?float $quotaLimit = null,
        public readonly ?string $quotaUnit = null,
        public readonly ?string $quotaPeriod = null,
        public readonly ?CarbonInterface $quotaResetsAt = null,
        public readonly ?float $spendMtd = null,
        public readonly ?float $spendForecast = null,
        public readonly ?float $spendPerDay = null,
        public readonly ?string $spendCurrency = null,
        public readonly ?string $spendSource = null,
        public readonly array $signals = [],
        public readonly array $details = [],
        public readonly ?CarbonInterface $exhaustedAt = null,
    ) {
    }

    public static function error(string $code, array $details = []): self
    {
        return new self(outcome: self::OUTCOME_ERROR, errorCode: self::code($code), details: $details);
    }

    public static function setupNeeded(string $code, array $details = []): self
    {
        return new self(outcome: self::OUTCOME_SETUP, errorCode: self::code($code), details: $details);
    }

    public function succeeded(): bool
    {
        return $this->outcome === self::OUTCOME_OK;
    }

    /** Whether the check measured anything the evaluator can judge. */
    public function hasMeasurements(): bool
    {
        return $this->balance !== null
            || $this->quotaUsed !== null
            || $this->spendMtd !== null
            || $this->signals !== [];
    }

    /** @param  array<string, mixed>  $changes */
    public function with(array $changes): self
    {
        $values = get_object_vars($this);

        return new self(...array_merge($values, $changes));
    }

    /**
     * Back from a stored snapshot, so a page load can judge it again under
     * whatever thresholds are current.
     *
     * @param  array<string, mixed>  $row
     */
    public static function fromSnapshot(array $row): self
    {
        $details = is_array($row['details'] ?? null) ? $row['details'] : [];
        $signals = is_array($details['signals'] ?? null) ? $details['signals'] : [];
        unset($details['signals']);

        $exhaustedAt = $details['exhausted_at'] ?? null;
        unset($details['exhausted_at']);

        return new self(
            outcome: (string) ($row['outcome'] ?? self::OUTCOME_ERROR),
            errorCode: $row['error_code'] ?? null,
            balance: self::float($row['balance'] ?? null),
            balanceUnit: $row['balance_unit'] ?? null,
            balanceEstimated: (bool) ($row['balance_estimated'] ?? false),
            quotaUsed: self::float($row['quota_used'] ?? null),
            quotaLimit: self::float($row['quota_limit'] ?? null),
            quotaUnit: $row['quota_unit'] ?? null,
            quotaPeriod: $row['quota_period'] ?? null,
            quotaResetsAt: self::time($row['quota_resets_at'] ?? null),
            spendMtd: self::float($row['spend_mtd'] ?? null),
            spendForecast: self::float($row['spend_forecast'] ?? null),
            spendPerDay: self::float($row['spend_per_day'] ?? null),
            spendCurrency: $row['spend_currency'] ?? null,
            spendSource: $row['spend_source'] ?? null,
            signals: array_filter($signals, fn ($level, $code) => is_string($code) && in_array($level, [self::LEVEL_LOW, self::LEVEL_CRITICAL], true), ARRAY_FILTER_USE_BOTH),
            details: $details,
            exhaustedAt: self::time($exhaustedAt),
        );
    }

    /** @return array<string, mixed> the snapshot columns, without status and timestamps */
    public function toSnapshot(): array
    {
        $details = $this->details;
        if ($this->signals !== []) {
            $details['signals'] = $this->signals;
        }
        if ($this->exhaustedAt !== null) {
            $details['exhausted_at'] = $this->exhaustedAt->toIso8601String();
        }

        return [
            'outcome' => $this->outcome,
            'error_code' => $this->errorCode,
            'balance' => $this->balance,
            'balance_unit' => $this->balanceUnit,
            'balance_estimated' => $this->balanceEstimated,
            'quota_used' => $this->quotaUsed,
            'quota_limit' => $this->quotaLimit,
            'quota_unit' => $this->quotaUnit,
            'quota_period' => $this->quotaPeriod,
            'quota_resets_at' => $this->quotaResetsAt,
            'spend_mtd' => $this->spendMtd,
            'spend_forecast' => $this->spendForecast,
            'spend_per_day' => $this->spendPerDay,
            'spend_currency' => $this->spendCurrency,
            'spend_source' => $this->spendSource,
            'details' => $details === [] ? null : $details,
        ];
    }

    /** Error codes are short identifiers; anything else is replaced, never stored. */
    public static function code(string $code): string
    {
        return preg_match('/\A[a-z][a-z0-9_]{0,63}\z/', $code) === 1 ? $code : 'check_failed';
    }

    private static function float(mixed $value): ?float
    {
        return is_numeric($value) ? (float) $value : null;
    }

    private static function time(mixed $value): ?CarbonImmutable
    {
        if ($value instanceof CarbonInterface) {
            return CarbonImmutable::instance($value);
        }
        if ($value instanceof \DateTimeInterface) {
            return CarbonImmutable::instance($value);
        }
        if (is_string($value) && $value !== '') {
            try {
                return CarbonImmutable::parse($value);
            } catch (\Throwable) {
                return null;
            }
        }

        return null;
    }
}
