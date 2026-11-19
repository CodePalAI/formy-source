<?php

declare(strict_types=1);

namespace App\Service\Plans;

use InvalidArgumentException;

/** Charge facts only; authorization and one-time settlement belong to the owning attempt. */
final readonly class MessagingCreditReceipt
{
    public const CHARGED = 'charged';
    public const DENIED = 'denied';
    public const PRICING_DISABLED = 'pricing_disabled';
    public const UNLIMITED = 'unlimited';
    /** Charged to an enterprise contract's pool, under its ledger key. */
    public const CONTRACT = 'contract';

    public bool $allowed;
    public bool $charged;

    private function __construct(
        public string $status,
        public ?int $workspaceId,
        public ?string $period,
        public ?string $ledgerKey = null,
    ) {
        if (!in_array($status, [self::CHARGED, self::DENIED, self::PRICING_DISABLED, self::UNLIMITED, self::CONTRACT], true)
            || ($workspaceId !== null && $workspaceId < 1)
            || (in_array($status, [self::CHARGED, self::UNLIMITED, self::CONTRACT], true) && $workspaceId === null)
            || ($status === self::CHARGED
                ? $period === null || preg_match('/\A[0-9]{4}-(?:0[1-9]|1[0-2])\z/', $period) !== 1
                : $period !== null)
            || ($status === self::CONTRACT
                ? $ledgerKey === null || preg_match('/\Amessage:[0-9a-f-]{36}\z/', $ledgerKey) !== 1
                : $ledgerKey !== null)) {
            throw new InvalidArgumentException('Invalid messaging credit receipt.');
        }

        $this->allowed = $status !== self::DENIED;
        $this->charged = $status === self::CHARGED || $status === self::CONTRACT;
    }

    public static function contract(int $workspaceId, string $ledgerKey): self
    {
        return new self(self::CONTRACT, $workspaceId, null, $ledgerKey);
    }

    public static function charged(int $workspaceId, string $period): self
    {
        return new self(self::CHARGED, $workspaceId, $period);
    }

    public static function denied(?int $workspaceId): self
    {
        return new self(self::DENIED, $workspaceId, null);
    }

    public static function pricingDisabled(?int $workspaceId): self
    {
        return new self(self::PRICING_DISABLED, $workspaceId, null);
    }

    public static function unlimited(int $workspaceId): self
    {
        return new self(self::UNLIMITED, $workspaceId, null);
    }

    public static function fromArray(array $value): self
    {
        if (($value['format_version'] ?? null) === 2) {
            if (count($value) !== 5
                || array_diff(array_keys($value), ['format_version', 'status', 'workspace_id', 'period', 'ledger_key'])
                || $value['status'] !== self::CONTRACT
                || !is_int($value['workspace_id'])
                || $value['period'] !== null
                || !is_string($value['ledger_key'])) {
                throw new InvalidArgumentException('Invalid messaging credit receipt.');
            }

            return new self(self::CONTRACT, $value['workspace_id'], null, $value['ledger_key']);
        }

        if (count($value) !== 4
            || array_diff(array_keys($value), ['format_version', 'status', 'workspace_id', 'period'])
            || $value['format_version'] !== 1
            || !is_string($value['status'])
            || ($value['workspace_id'] !== null && !is_int($value['workspace_id']))
            || ($value['period'] !== null && !is_string($value['period']))) {
            throw new InvalidArgumentException('Invalid messaging credit receipt.');
        }

        return new self($value['status'], $value['workspace_id'], $value['period']);
    }

    /** @return array{format_version: int, status: string, workspace_id: ?int, period: ?string, ledger_key?: string} */
    public function toArray(): array
    {
        if ($this->status === self::CONTRACT) {
            return [
                'format_version' => 2,
                'status' => $this->status,
                'workspace_id' => $this->workspaceId,
                'period' => null,
                'ledger_key' => $this->ledgerKey,
            ];
        }

        return [
            'format_version' => 1,
            'status' => $this->status,
            'workspace_id' => $this->workspaceId,
            'period' => $this->period,
        ];
    }
}
