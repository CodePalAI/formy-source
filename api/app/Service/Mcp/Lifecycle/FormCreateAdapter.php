<?php

namespace App\Service\Mcp\Lifecycle;

use App\Models\Mcp\McpOperation;
use App\Service\Forms\FormDefinitionOperations;
use App\Service\Forms\NativeFormCreationContext;
use App\Service\Forms\NativeFormInitialization;
use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Operations\DurableOperationAdapter;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\RetainedResultAdapter;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Projections\Lifecycle\CreateResult;
use App\Service\Mcp\Schemas\FormsLifecycle\CreateSchemas;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\ValueSchema;
use Carbon\CarbonImmutable;
use Closure;
use Illuminate\Validation\ValidationException;
use stdClass;

final readonly class FormCreateAdapter implements DurableOperationAdapter, RetainedResultAdapter
{
    public function __construct(
        private FormCreateAccess $access,
        private FormCreationDiscovery $discovery,
        private FormCreationClaims $claims,
        private FormDefinitionOperations $definitions,
        private NativeFormInitialization $initializer,
        private ApprovalPreviewContracts $previews,
        private CreateResult $results,
    ) {
    }

    public function operationId(): string
    {
        return CreateSchemas::OPERATION;
    }

    public function version(): int
    {
        return 1;
    }

    public function resultSchema(): ValueSchema
    {
        return CreateSchemas::result();
    }

    public function services(): array
    {
        return [
            NativeFormInitialization::class => $this->initializer,
            FormCreationDiscovery::class => $this->discovery,
            FormCreationClaims::class => $this->claims,
        ];
    }

    public function validate(stdClass $arguments): stdClass
    {
        return CreateSchemas::validateInput($arguments);
    }

    public function withDiscovery(McpCredentialContext $context, stdClass $arguments, string $hash, Closure $work): mixed
    {
        return $this->discovery->run($context, $arguments, $hash, $work);
    }

    public function lockTargets(McpPolicyContext $context, stdClass $arguments, ?SemanticProposal $proposal): void
    {
        if (! $context instanceof McpCredentialContext) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        $frame = $this->discovery->forArguments($this->validate($arguments), $context);
        $this->access->authorize($context, $frame, $proposal);
        $this->claims->lock($context, $frame);
    }

    public function prepare(McpCredentialContext $context, stdClass $arguments): SemanticProposal
    {
        $frame = $this->discovery->forArguments($this->validate($arguments), $context);
        $workspace = $this->access->authorize($context, $frame);
        $claim = $this->claims->lock($context, $frame);
        $facts = $claim === null ? null : $this->claims->facts($context, $frame, $claim);
        if ($facts === null) {
            try {
                $prepared = $this->definitions->previewCreate($context->actor(), $workspace, [
                    'title' => $arguments->title, 'visibility' => 'draft', 'properties' => [],
                ]);
            } catch (ValidationException) {
                throw new OperationException(OperationFailure::InvalidInput);
            }
            $definition = json_decode(json_encode($prepared['data'], JsonValue::FLAGS), false, 64, JSON_THROW_ON_ERROR);
        } else {
            $definition = $facts->definition;
        }
        $mode = $facts === null ? 'create' : 'recover';
        $preview = (object) [
            'kind' => 'form_initialization', 'version' => 1, 'operation_type' => $this->operationId(),
            'operation_version' => 1, 'variant' => 'blank', 'workspace_id' => $workspace->id,
            'creation_key' => $arguments->idempotency_key, 'profile' => NativeFormCreationContext::PROFILE,
            'mode' => $mode, 'title' => $definition->title,
            'cost' => (object) ['kind' => 'not_applicable'], 'quota' => [], 'effect' => 'not_executed',
        ];
        $scope = (new FormLifecycleAccess())->nativeScope($context, $frame->readSet());
        $proposal = new SemanticProposal(
            CreateSchemas::PROPOSAL_VERSION,
            [(object) ['type' => 'form_initialization', 'workspace_id' => $workspace->id, 'creation_key' => $arguments->idempotency_key]],
            [],
            [],
            [],
            null,
            null,
            (object) [],
            (object) [
                'profile' => NativeFormCreationContext::PROFILE,
                'mode' => $mode,
                'claim_id' => $frame->claimId,
                'definition' => $definition,
                'required_grants' => array_column(FormCreatePlan::GRANTS, 'value'),
                'source_operation_id' => $claim?->source_operation_id,
                'source_result_hash' => $claim?->result_hash,
                'preview' => $preview,
            ],
            [],
            $scope->witness(),
        );
        $this->previews->validate($this->operationId(), $this->version(), $proposal, $preview);

        return $proposal;
    }

    public function refresh(McpCredentialContext $context, SemanticProposal $proposal): SemanticProposal
    {
        $plan = FormCreatePlan::fromProposal($proposal);
        $frame = $this->frame($context, $plan);
        $workspace = $this->access->authorize($context, $frame, $proposal);
        $claim = $this->claims->current($context, $frame);
        if ($plan->recovering()) {
            $facts = $this->claims->facts($context, $frame, $claim);
            if ($claim->source_operation_id !== $proposal->changes->source_operation_id
                || $claim->result_hash !== $proposal->changes->source_result_hash
                || JsonValue::canonical($facts->definition) !== JsonValue::canonical($proposal->changes->definition)) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
        } else {
            if ($claim->state !== 'reserved' || $claim->completed_at !== null || $claim->payload_pruned_at !== null) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            try {
                $prepared = $this->definitions->previewCreate($context->actor(), $workspace, [
                    'title' => $frame->input()->title, 'visibility' => 'draft', 'properties' => [],
                ]);
            } catch (ValidationException) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            $definition = json_decode(json_encode($prepared['data'], JsonValue::FLAGS), false, 64, JSON_THROW_ON_ERROR);
            if (JsonValue::canonical($definition) !== JsonValue::canonical($proposal->changes->definition)) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
        }

        return $proposal;
    }

    public function preview(McpCredentialContext $context, SemanticProposal $proposal): stdClass
    {
        // No browser initializer renderer is shipped by this direct-only profile.
        throw new OperationException(OperationFailure::NotConfigured);
    }

    public function retention(McpCredentialContext $context, SemanticProposal $proposal, CarbonImmutable $retention): CarbonImmutable
    {
        $plan = FormCreatePlan::fromProposal($proposal);
        if (! $plan->recovering()) {
            return $retention;
        }
        $frame = $this->frame($context, $plan);
        $this->access->authorize($context, $frame, $proposal);

        return $retention->min($this->claims->retention($this->claims->current($context, $frame)));
    }

    public function withAdmission(McpCredentialContext $context, McpOperation $operation, SemanticProposal $proposal, Closure $work): mixed
    {
        $plan = FormCreatePlan::fromProposal($proposal);
        $frame = $this->frame($context, $plan);
        $workspace = $this->access->authorize($context, $frame, $proposal);
        $this->claims->admit($context, $operation, $proposal, $frame);
        if ($plan->recovering()) {
            return $work();
        }

        return $this->initializer->run($context->actor(), $workspace, $plan->definition(), $work);
    }

    public function commit(McpCredentialContext $context, SemanticProposal $proposal, string $operationId): stdClass
    {
        $plan = FormCreatePlan::fromProposal($this->refresh($context, $proposal));
        $frame = $this->frame($context, $plan);
        $frame->assertAdmitted();
        $workspace = $this->access->authorize($context, $frame, $proposal);
        if ($plan->recovering()) {
            $facts = $this->claims->facts($context, $frame, $this->claims->current($context, $frame));
            $result = clone $facts->result;
            $result->outcome = 'recovered';
            $result->effect = 'not_reexecuted';

            return $this->results->validate($result, $proposal);
        }
        $saved = $this->initializer->create($context->actor(), $workspace, $plan->definition());
        $result = $this->results->validate((object) [
            'kind' => 'form_creation_result', 'version' => 1, 'operation_type' => $this->operationId(),
            'operation_version' => 1, 'variant' => 'blank', 'observation' => 'recorded',
            'workspace_id' => $workspace->id, 'form_id' => $saved['form']->id,
            'initial_revision' => $saved['definition_revision'], 'initial_etag' => $saved['etag'],
            'visibility' => 'draft', 'outcome' => 'created', 'effect' => 'committed',
        ], $proposal);
        $this->claims->complete($context, $frame, $proposal, $operationId, $result);

        return $result;
    }

    public function revalidateDispatch(McpPolicyContext $context, SemanticProposal $proposal, stdClass $committedResult): void
    {
        throw new OperationException(OperationFailure::NotConfigured);
    }

    public function lockResultTargets(McpCredentialContext $context, SemanticProposal $proposal, stdClass $committedResult): void
    {
        $this->revalidateResult($context, $proposal, $committedResult);
    }

    public function revalidateResult(McpCredentialContext $context, SemanticProposal $proposal, stdClass $committedResult): void
    {
        $plan = FormCreatePlan::fromProposal($proposal);
        $result = $this->results->validate($committedResult, $proposal);
        $frame = $this->frame($context, $plan);
        $workspace = $this->access->authorize($context, $frame, $proposal, $result);
        $facts = $this->claims->facts($context, $frame, $this->claims->current($context, $frame));
        $original = clone $result;
        $original->outcome = 'created';
        $original->effect = 'committed';
        if (JsonValue::canonical($original) !== JsonValue::canonical($facts->result)
            || $this->access->form($context, $workspace, $result->form_id)->definition_revision < $result->initial_revision) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
    }

    public function projectResult(McpCredentialContext $context, SemanticProposal $proposal, stdClass $result): stdClass
    {
        $this->revalidateResult($context, $proposal, $result);

        return $this->results->validate($result, $proposal);
    }

    public function frame(McpCredentialContext $context, FormCreatePlan $plan): FormCreationDiscoveryFrame
    {
        $frame = $this->discovery->forPlan($plan, $context);
        $plan->assertInput($frame->input());
        if ($plan->proposal->changes->claim_id !== $frame->claimId) {
            throw new OperationException(OperationFailure::StaleProposal);
        }

        return $frame;
    }
}
