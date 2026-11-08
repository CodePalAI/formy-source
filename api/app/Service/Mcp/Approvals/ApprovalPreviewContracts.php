<?php

namespace App\Service\Mcp\Approvals;

use App\Service\Mcp\Contracts\Classification;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Schemas\ContractLimits;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\SchemaValidator;
use InvalidArgumentException;
use stdClass;

final class ApprovalPreviewContracts
{
    /** @var array<string, ApprovalPreviewContract> */
    private array $contracts = [];

    public function register(ApprovalPreviewContract $contract): void
    {
        $operation = OperationRegistry::application()->get($contract->operationId());
        $schema = $contract->schema();
        if (isset($this->contracts[$operation->id])
            || ! in_array($operation->classification, [Classification::Direct, Classification::ApprovalGated], true)
            || $operation->availability === 'disabled_in_checkout'
            || $operation->version !== $contract->operationVersion()
            || ! preg_match('/\A[a-z][a-z0-9_]{0,63}\z/', $contract->kind())
            || $contract->version() < 1
            || $schema->type !== 'object' || $schema->allowsNull) {
            throw new InvalidArgumentException('Approval previews require an exact eligible operation and closed versioned contract.');
        }
        foreach (['kind' => [$contract->kind()], 'operation_type' => [$operation->id]] as $key => $values) {
            $property = $schema->properties[$key] ?? null;
            if (! in_array($key, $schema->required, true) || $property?->type !== 'string' || $property->allowsNull
                || ($property->constraints['enum'] ?? null) !== $values) {
                throw new InvalidArgumentException('Approval preview discriminators must be required exact constants.');
            }
        }
        foreach (['version' => $contract->version(), 'operation_version' => $operation->version] as $key => $value) {
            $property = $schema->properties[$key] ?? null;
            if (! in_array($key, $schema->required, true) || $property?->type !== 'integer' || $property->allowsNull
                || ($property->constraints['minimum'] ?? null) !== $value || ($property->constraints['maximum'] ?? null) !== $value) {
                throw new InvalidArgumentException('Approval preview versions must be required exact integers.');
            }
        }
        $this->contracts[$operation->id] = $contract;
    }

    public function has(string $operationId, int $operationVersion): bool
    {
        return isset($this->contracts[$operationId])
            && $this->contracts[$operationId]->operationVersion() === $operationVersion;
    }

    public function forOperation(string $operationId, int $operationVersion): ApprovalPreviewContract
    {
        if (! $this->has($operationId, $operationVersion)) {
            throw new OperationException(OperationFailure::NotConfigured);
        }

        return $this->contracts[$operationId];
    }

    public function validate(string $operationId, int $operationVersion, SemanticProposal $proposal, mixed $preview): stdClass
    {
        $contract = $this->forOperation($operationId, $operationVersion);
        try {
            $validated = (new SchemaValidator())->validate(
                $contract->schema(),
                $preview,
                ErrorCode::InvalidOutput,
                new ContractLimits(bytes: 65536, stringBytes: 40000),
            );
            $contract->assertBindings($validated, $proposal);

            return $validated;
        } catch (ContractViolation) {
            throw new OperationException(OperationFailure::InternalFailure);
        }
    }
}
