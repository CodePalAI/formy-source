<?php

namespace App\Service\Mcp\Control;

use App\Models\Mcp\McpOperation;
use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpAuthoritySnapshot;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpEntitlementLifecycleLocks;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\OperationPayloads;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Mcp\Schemas\Cancellation\CancellationSchemas;
use Closure;
use Illuminate\Database\DatabaseTransactionRecord;
use Illuminate\Database\DatabaseTransactionsManager;
use Illuminate\Support\Facades\DB;
use PDO;
use stdClass;
use WeakMap;

/** Passed explicitly through one core phase; never stored in a registry or container. */
final class McpCancellationFrame
{
    private bool $closed = false;

    /** @var WeakMap<DatabaseTransactionRecord, bool> */
    private WeakMap $observed;

    private function __construct(
        private readonly McpCancellationTarget $discovered,
        public readonly McpAuthorityPhase $phase,
        private readonly McpAuthoritySnapshot $command,
        private readonly string $lifecycle,
        private readonly string $fingerprint,
        private readonly string $tokenId,
        private readonly string $familyId,
        private readonly PDO $pdo,
        private readonly int $transactionLevel,
        private readonly DatabaseTransactionsManager $transactions,
        private readonly DatabaseTransactionRecord $transaction,
        private readonly ?string $proposalValue,
        private readonly ?string $resultValue,
    ) {
        $this->observed = new WeakMap();
    }

    /** Core calls this only after lifecycle, target facts and the ordered existing ledger pair. */
    public static function invoke(
        McpCredentialContext $caller,
        McpCancellationTarget $target,
        McpAuthorityPhase $phase,
        McpAuthoritySnapshot $command,
        Closure $body,
        ?SemanticProposal $proposal = null,
        ?stdClass $result = null,
    ): mixed {
        if (DB::transactionLevel() < 1) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $transactions = app('db.transactions');
        $transaction = $transactions instanceof DatabaseTransactionsManager
            ? $transactions->getPendingTransactions()->last(static fn ($record) => $record->connection === DB::connection()->getName()
                && $record->level === DB::transactionLevel())
            : null;
        if (! $transaction instanceof DatabaseTransactionRecord) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $frame = new self(
            $target,
            $phase,
            $command,
            McpEntitlementLifecycleLocks::identity($caller),
            $caller->authorityFingerprint(),
            $caller->tokenId,
            $caller->familyId,
            DB::connection()->getPdo(),
            DB::transactionLevel(),
            $transactions,
            $transaction,
            $proposal === null ? null : app(OperationPayloads::class)->canonical($proposal->value(), app(OperationLimits::class)->get('proposal_bytes')),
            $result === null ? null : app(OperationPayloads::class)->canonical($result, app(OperationLimits::class)->get('result_bytes')),
        );
        try {
            $frame->assertActive($caller);

            return $body($frame);
        } finally {
            $frame->closed = true;
        }
    }

    public function assertActive(McpCredentialContext $caller): void
    {
        if ($this->closed || DB::transactionLevel() < $this->transactionLevel
            || DB::connection()->getPdo() !== $this->pdo
            || $this->lifecycle !== McpEntitlementLifecycleLocks::identity($caller)
            || $caller->tokenId !== $this->tokenId || $caller->familyId !== $this->familyId
            || ! hash_equals($this->fingerprint, $caller->authorityFingerprint())
            || ! $this->transactions->getPendingTransactions()->contains(fn ($record) => $record === $this->transaction)) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        foreach ($this->transactions->getPendingTransactions() as $record) {
            if ($record->connection === $this->transaction->connection && $record->level >= $this->transactionLevel
                && ! isset($this->observed[$record])) {
                $this->observed[$record] = true;
                $record->addCallbackForRollback(function (): void {
                    $this->closed = true;
                });
            }
        }
    }

    public function target(McpCredentialContext $caller): McpCancellationTarget
    {
        $this->assertActive($caller);

        return $this->discovered;
    }

    public function proposal(McpCredentialContext $caller): ?SemanticProposal
    {
        $this->assertActive($caller);

        return $this->proposalValue === null ? null
            : SemanticProposal::fromValue(json_decode($this->proposalValue, false, 64, JSON_THROW_ON_ERROR));
    }

    public function result(McpCredentialContext $caller): ?stdClass
    {
        $this->assertActive($caller);

        return $this->resultValue === null ? null : json_decode($this->resultValue, false, 64, JSON_THROW_ON_ERROR);
    }

    public function assertCommand(McpCredentialContext $caller, McpOperation $operation): void
    {
        $this->assertActive($caller);
        app(StoredOperation::class)->assertOwner($caller, $operation);
        if (! $this->command->identifies($operation)
            || $operation->operation_type !== CancellationSchemas::OPERATION
            || $operation->operation_version !== 1 || $operation->execution_authority_version !== 1
            || $operation->subject_operation_id !== $this->discovered->operationId
            || $operation->id === $this->discovered->operationId) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
    }
}
