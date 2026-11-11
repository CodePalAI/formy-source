<?php

namespace App\Service\Studio;

use App\Exceptions\PlanLimitException;
use App\Models\Enterprise\EnterpriseUsageLedgerEntry;
use App\Models\User;
use App\Models\Workspace;
use App\Service\AI\Usage\AiUsageAttribution;
use App\Service\AI\Usage\AiUsageMeter;
use App\Service\Enterprise\EnterpriseAiQuota;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * What Studio's AI costs a workspace under an enterprise contract, and whose
 * the model calls are in the usage log.
 *
 * A question or a change request is charged once, when it is asked; the
 * model calls that work it (compile, plan, occurrences, preview, apply) are
 * free. Outside a contract nothing is charged: self-serve Studio is
 * unchanged.
 */
class StudioAiUsage
{
    public function __construct(private readonly EnterpriseAiQuota $quota)
    {
    }

    public static function chatKey(string $turnId): string
    {
        return 'studio_chat:' . $turnId;
    }

    public static function runKey(string $runId): string
    {
        return 'studio_run:' . $runId;
    }

    public static function describeKey(string $requestId): string
    {
        return 'studio_describe:' . $requestId;
    }

    /** An edited answer's phrase looked up in the forms' Arabic (POST /query `arabic_for`). */
    public static function queryKey(string $requestId): string
    {
        return 'studio_query:' . $requestId;
    }

    public static function generateKey(string $formId, string $turn): string
    {
        return 'studio_generate:' . $formId . ':' . $turn;
    }

    /**
     * Charge one Studio AI operation at the contract's weight. Null when no
     * contract covers the workspace.
     *
     * @param  array{source_type?: ?string, source_id?: string|int|null, meta?: ?array}  $source
     *
     * @throws PlanLimitException when the contract's AI is paused or spent
     */
    public function charge(Workspace $workspace, ?User $user, string $operation, string $key, array $source = []): ?EnterpriseUsageLedgerEntry
    {
        return $this->quota->chargeOperation($workspace, $user, $operation, $key, $source);
    }

    /**
     * Charge a request that may be asked again under the same key after a
     * failure of ours gave its charge back: the new attempt is charged under
     * the next free key (`key#2`, `key#3`…), and a live charge is reused.
     * Refund with the returned entry's `idempotency_key`.
     *
     * @param  array{source_type?: ?string, source_id?: string|int|null, meta?: ?array}  $source
     *
     * @throws PlanLimitException when the contract's AI is paused or spent
     */
    public function chargeAttempt(Workspace $workspace, ?User $user, string $operation, string $key, array $source = []): ?EnterpriseUsageLedgerEntry
    {
        $at = $key;
        for ($attempt = 2; ($entry = $this->quota->entry($at)) !== null && $entry->status === EnterpriseUsageLedgerEntry::STATUS_REFUNDED; $attempt++) {
            $at = $key . '#' . $attempt;
        }

        return $this->charge($workspace, $user, $operation, $at, $source);
    }

    /**
     * @throws PlanLimitException when the contract's AI is paused or spent
     */
    public function assertAvailable(Workspace $workspace): void
    {
        $this->quota->assertAvailable($workspace);
    }

    /** Give a charge back. Never throws: a refund failing must not fail what it follows. */
    public function refund(string $key, string $reason): void
    {
        try {
            $this->quota->refund($key, $reason);
        } catch (Throwable $exception) {
            Log::warning('Studio AI refund failed', ['key' => $key, 'reason' => $reason, 'error' => $exception->getMessage()]);
            report($exception);
        }
    }

    /**
     * Run `$callback` with its model calls logged against this person and
     * workspace.
     *
     * @template T
     *
     * @param  callable(): T  $callback
     * @return T
     */
    public static function within(?int $userId, ?int $workspaceId, callable $callback): mixed
    {
        $meter = AiUsageMeter::instance();
        if ($meter === null) {
            return $callback();
        }

        return $meter->within(AiUsageAttribution::forStudio($userId, $workspaceId), $callback);
    }
}
