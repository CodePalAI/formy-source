<?php

namespace App\Service\Enterprise;

use App\Exceptions\PlanLimitException;
use App\Models\Enterprise\EnterpriseContract;
use App\Models\Enterprise\EnterpriseUsageLedgerEntry;
use App\Models\User;
use App\Models\Workspace;

/**
 * AI requests under an enterprise contract: one pooled yearly quota for every
 * user and workspace of the organisation, charged by weight.
 *
 * Only ever reached for a workspace an active contract covers. Everywhere else
 * {@see governs()} is false and the self-serve per-user allowance applies
 * exactly as before.
 *
 * Weights come from the contract (`ai_weights`), falling back to
 * `config('enterprise.ai_weights')`: a Studio question or change request is 1,
 * a new form is 3, a document converted to a form is 5 plus one per planned
 * reading unit beyond five (PDF pages, text chunks or image tiles). Charges
 * are refused when the pool is spent and the contract's
 * overage policy is `pause`, or when staff paused AI by hand; nothing that is
 * not AI is ever refused here.
 */
final class EnterpriseAiQuota
{
    public const METRIC = EnterpriseContract::METRIC_AI;

    public const OP_STUDIO_CHAT = 'studio_chat';
    public const OP_STUDIO_RUN = 'studio_run';
    public const OP_STUDIO_DESCRIBE = 'studio_describe';
    public const OP_STUDIO_GENERATE_FIRST = 'studio_generate_first';
    public const OP_STUDIO_GENERATE_FOLLOWUP = 'studio_generate_followup';
    public const OP_FORM_GENERATE = 'form_generate';
    public const OP_FORM_CHAT_FIRST = 'form_chat_first';
    public const OP_FORM_CHAT = 'form_chat';
    public const OP_FORM_FIELDS = 'form_fields';
    public const OP_FORM_FORMULA = 'form_formula';
    public const OP_DOCUMENT = 'document';
    public const OP_DOCUMENT_PAGES = 'document_pages';
    public const OP_ADJUSTMENT = 'adjustment';

    public function __construct(
        private readonly EnterpriseContracts $contracts,
        private readonly EnterpriseQuota $quota,
    ) {
    }

    /** The contract whose pool this workspace's AI draws on, if any. */
    public function contractFor(Workspace|int|null $workspace): ?EnterpriseContract
    {
        if ($workspace === null || ! $this->contracts->enabled()) {
            return null;
        }

        return $this->contracts->entitledContract($workspace);
    }

    public function governs(Workspace|int|null $workspace): bool
    {
        return $this->contractFor($workspace) !== null;
    }

    public function weight(EnterpriseContract $contract, string $operation): int
    {
        return $contract->weight($operation);
    }

    /**
     * Units for converting a document of `$pages` reading units into a form:
     * the configured base, plus the extra-unit weight beyond the included
     * reading units. The legacy `$pages` name does not mean printed Word pages.
     */
    public function documentUnits(EnterpriseContract $contract, int $pages): int
    {
        $included = $contract->weight('document_included_pages');
        $extra = max(0, $pages - $included) * $contract->weight('document_extra_page');

        return $contract->weight('document_base') + $extra;
    }

    /**
     * Charge an AI operation to the workspace's contract.
     *
     * Returns null when no contract covers the workspace, and the caller's
     * self-serve path applies. Charging the same key again returns the first
     * charge.
     *
     * @param  array{parent_key?: ?string, source_type?: ?string, source_id?: string|int|null, meta?: ?array}  $source
     *
     * @throws PlanLimitException when AI is paused or the pool is spent
     */
    public function charge(
        Workspace|int|null $workspace,
        ?User $user,
        string $operation,
        int $units,
        string $key,
        array $source = [],
    ): ?EnterpriseUsageLedgerEntry {
        $contract = $this->contractFor($workspace);
        if ($contract === null) {
            return null;
        }

        return $this->chargeContract($contract, $workspace, $user, $operation, $units, $key, $source);
    }

    /**
     * Charge an operation at the contract's own weight for it.
     *
     * @param  array{parent_key?: ?string, source_type?: ?string, source_id?: string|int|null, meta?: ?array}  $source
     *
     * @throws PlanLimitException when AI is paused or the pool is spent
     */
    public function chargeOperation(
        Workspace|int|null $workspace,
        ?User $user,
        string $operation,
        string $key,
        array $source = [],
    ): ?EnterpriseUsageLedgerEntry {
        $contract = $this->contractFor($workspace);
        if ($contract === null) {
            return null;
        }

        return $this->chargeContract($contract, $workspace, $user, $operation, $contract->weight($operation), $key, $source);
    }

    /**
     * @param  array{parent_key?: ?string, source_type?: ?string, source_id?: string|int|null, meta?: ?array}  $source
     *
     * @throws PlanLimitException
     */
    public function chargeContract(
        EnterpriseContract $contract,
        Workspace|int|null $workspace,
        ?User $user,
        string $operation,
        int $units,
        string $key,
        array $source = [],
    ): EnterpriseUsageLedgerEntry {
        if (($existing = $this->quota->find($key)) !== null) {
            return $existing;
        }

        if ($contract->aiPausedManually()) {
            throw $this->refusal($contract, 'paused');
        }

        try {
            $charge = $this->quota->charge(
                $contract,
                self::METRIC,
                $units,
                $key,
                [
                    'workspace_id' => $workspace instanceof Workspace ? $workspace->id : $workspace,
                    'user_id' => $user?->id,
                    'operation' => $operation,
                    'parent_key' => $source['parent_key'] ?? null,
                    'source_type' => $source['source_type'] ?? null,
                    'source_id' => $source['source_id'] ?? null,
                    'meta' => $source['meta'] ?? null,
                ],
                allowOverage: $this->allowsOverage($contract),
            );
        } catch (EnterpriseQuotaExceeded $exceeded) {
            throw $this->refusal($contract, 'exhausted', $exceeded->used, $exceeded->limit);
        }

        return $charge->entry;
    }

    /**
     * Raise a document conversion charged at its base to its full weight once
     * the capped reading plan's weight is known, not the number of successfully
     * converted pages. A no-op when the base was not a contract charge, was
     * refunded, or already covers the planned reading units.
     *
     * @throws PlanLimitException when the extra reading units do not fit the pool
     */
    public function topUpDocument(string $baseKey, int $pages): ?EnterpriseUsageLedgerEntry
    {
        $base = $this->quota->find($baseKey);
        if ($base === null || $base->status !== EnterpriseUsageLedgerEntry::STATUS_CHARGED) {
            return null;
        }

        $contract = EnterpriseContract::query()->find($base->enterprise_contract_id);
        if ($contract === null) {
            return null;
        }

        $target = $this->documentUnits($contract, $pages);
        $delta = $target - (int) $base->units;
        if ($delta <= 0) {
            return null;
        }

        return $this->chargeContract(
            $contract,
            $base->workspace_id,
            $base->user_id ? User::query()->find($base->user_id) : null,
            self::OP_DOCUMENT_PAGES,
            $delta,
            $baseKey . ':pages',
            [
                'parent_key' => $baseKey,
                'source_type' => $base->source_type,
                'source_id' => $base->source_id,
                'meta' => ['pages' => $pages, 'base_operation' => $base->operation],
            ],
        );
    }

    /** The charge kept under `$key`, refunded or not. */
    public function entry(string $key): ?EnterpriseUsageLedgerEntry
    {
        return $this->quota->find($key);
    }

    /** Whether `$key` was charged to a contract (refunded or not). */
    public function charged(string $key): bool
    {
        return $this->quota->find($key) !== null;
    }

    /**
     * The completions behind `$user`'s editor chat turns in `$workspace` that
     * were charged to `$contract` since `$since` and not given back. A turn
     * refunded because it failed or changed nothing is not among them.
     *
     * @return list<int>
     */
    public function chatTurnsSince(
        EnterpriseContract $contract,
        Workspace|int|null $workspace,
        User $user,
        \DateTimeInterface $since,
    ): array {
        $workspaceId = $workspace instanceof Workspace ? $workspace->id : $workspace;
        if ($workspaceId === null) {
            return [];
        }

        return EnterpriseUsageLedgerEntry::query()
            ->where('user_id', $user->id)
            ->where('created_at', '>=', $since)
            ->where('enterprise_contract_id', $contract->id)
            ->where('metric', self::METRIC)
            ->where('workspace_id', $workspaceId)
            ->whereIn('operation', [self::OP_FORM_CHAT_FIRST, self::OP_FORM_CHAT])
            ->where('status', EnterpriseUsageLedgerEntry::STATUS_CHARGED)
            ->where('source_type', 'ai_completion')
            ->pluck('source_id')
            ->map(static fn ($id): int => (int) $id)
            ->filter()
            ->values()
            ->all();
    }

    /** Give back a charge and its top-ups. Returns the units given back. */
    public function refund(string $key, string $reason): int
    {
        return $this->quota->refund($key, $reason);
    }

    /**
     * Whether AI is refused right now for this contract: paused by hand, or
     * the pool is spent under the `pause` policy.
     */
    public function paused(EnterpriseContract $contract): bool
    {
        if ($contract->aiPausedManually()) {
            return true;
        }
        if ($this->allowsOverage($contract)) {
            return false;
        }

        $snapshot = $this->quota->snapshot($contract, self::METRIC);

        return $snapshot['limit'] !== null && $snapshot['used'] >= $snapshot['limit'];
    }

    /**
     * Refuse up front when the workspace's contract has AI paused, before
     * anything is kept for a request that cannot be answered.
     *
     * @throws PlanLimitException
     */
    public function assertAvailable(Workspace|int|null $workspace): void
    {
        $contract = $this->contractFor($workspace);
        if ($contract !== null && $this->paused($contract)) {
            throw $this->refusal($contract, $contract->aiPausedManually() ? 'paused' : 'exhausted');
        }
    }

    /**
     * The pool for the meters: used, remaining, the year it covers, and
     * whether AI is paused.
     *
     * @return array<string, mixed>
     */
    public function snapshot(EnterpriseContract $contract): array
    {
        $snapshot = $this->quota->snapshot($contract, self::METRIC);
        $exhausted = $snapshot['limit'] !== null && $snapshot['used'] >= $snapshot['limit'];

        return $snapshot + [
            'paused' => $contract->aiPausedManually() || ($exhausted && ! $this->allowsOverage($contract)),
            'paused_manually' => $contract->aiPausedManually(),
            'overage_policy' => $contract->ai_overage_policy,
            'pack_units' => (int) $contract->ai_pack_units,
        ];
    }

    private function allowsOverage(EnterpriseContract $contract): bool
    {
        return $contract->quota(self::METRIC) === null || ! $contract->pausesAiWhenExhausted();
    }

    private function refusal(EnterpriseContract $contract, string $reason, ?int $used = null, ?int $limit = null): PlanLimitException
    {
        if ($used === null || $limit === null) {
            $snapshot = $this->quota->snapshot($contract, self::METRIC);
            $used ??= $snapshot['used'];
            $limit ??= (int) ($snapshot['limit'] ?? 0);
        }

        [, $periodEnd] = $contract->periodFor();
        $key = $reason === 'paused' ? 'messages.plan_limit.enterprise_ai_quota_paused' : 'messages.plan_limit.enterprise_ai_quota';

        return new PlanLimitException(
            limitCode: 'enterprise_ai_quota',
            feature: 'ai_units',
            limit: $limit,
            current: $used,
            targetPlan: null,
            message: trans($key, ['limit' => number_format($limit)]),
            context: [
                'scope' => 'contract',
                'reason' => $reason,
                'period_end' => $periodEnd->toIso8601String(),
            ],
        );
    }
}
