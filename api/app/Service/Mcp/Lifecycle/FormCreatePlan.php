<?php

namespace App\Service\Mcp\Lifecycle;

use App\Service\Forms\NativeFormCreationContext;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Schemas\FormsLifecycle\CreateSchemas;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Plans\EntitlementProfile;
use stdClass;

final readonly class FormCreatePlan
{
    public const GRANTS = [Grant::FormsDraftsWrite, Grant::FormsRead, Grant::JobsRead];

    private function __construct(public SemanticProposal $proposal)
    {
    }

    public static function fromProposal(SemanticProposal $proposal): self
    {
        $changes = $proposal->changes;
        $keys = array_keys(get_object_vars($changes));
        sort($keys);
        if ($proposal->schemaVersion !== CreateSchemas::PROPOSAL_VERSION || count($proposal->targets) !== 1
            || $proposal->fields !== [] || $proposal->rowIds !== [] || $proposal->recipientIds !== []
            || $proposal->destination !== null || $proposal->cost !== null || $proposal->effects !== []
            || get_object_vars($proposal->quota) !== []
            || $proposal->entitlementWitness?->profile !== EntitlementProfile::FormDefinition
            || $keys !== ['claim_id', 'definition', 'mode', 'preview', 'profile', 'required_grants', 'source_operation_id', 'source_result_hash']
            || $changes->profile !== NativeFormCreationContext::PROFILE
            || ! in_array($changes->mode, ['create', 'recover'], true)
            || ! $changes->definition instanceof stdClass || ! $changes->preview instanceof stdClass
            || $changes->required_grants !== array_column(self::GRANTS, 'value')
            || ($changes->definition->visibility ?? null) !== 'draft'
            || ($changes->definition->properties ?? null) !== []
            || ! is_string($changes->definition->title ?? null)
            || ($changes->mode === 'create' && ($changes->source_operation_id !== null || $changes->source_result_hash !== null))
            || ($changes->mode === 'recover' && (! is_string($changes->source_result_hash)
                || ! preg_match('/\A[a-f0-9]{64}\z/', $changes->source_result_hash)))) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        $validator = new SchemaValidator();
        $validator->validate(CreateSchemas::target(), $proposal->targets[0]);
        $validator->validate(Scalars::uuid(), $changes->claim_id);
        if ($changes->mode === 'recover') {
            $validator->validate(Scalars::uuid(), $changes->source_operation_id);
        }
        $preview = $validator->validate(CreateSchemas::preview(), $changes->preview);
        if ($preview->workspace_id !== $proposal->targets[0]->workspace_id
            || $preview->creation_key !== $proposal->targets[0]->creation_key
            || $preview->mode !== $changes->mode || $preview->title !== $changes->definition->title) {
            throw new OperationException(OperationFailure::StaleProposal);
        }

        return new self($proposal);
    }

    public function assertInput(stdClass $input): void
    {
        $input = CreateSchemas::validateInput($input);
        if ($input->workspace_id !== $this->workspaceId() || $input->idempotency_key !== $this->creationKey()) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
    }

    public function workspaceId(): int
    {
        return $this->proposal->targets[0]->workspace_id;
    }

    public function creationKey(): string
    {
        return $this->proposal->targets[0]->creation_key;
    }

    public function definition(): array
    {
        return json_decode(JsonValue::canonical($this->proposal->changes->definition), true, 64, JSON_THROW_ON_ERROR);
    }

    public function recovering(): bool
    {
        return $this->proposal->changes->mode === 'recover';
    }
}
