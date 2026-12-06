<?php

namespace App\Service\Mcp\Authoring;

use App\Service\Mcp\Approvals\ApprovalPreviewContracts;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Operations\DurableOperationAdapter;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\OperationPayloads;
use App\Service\Mcp\Operations\RetainedResultAdapter;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Projections\FieldDefinition;
use App\Service\Mcp\Projections\FieldSelection;
use App\Service\Mcp\Schemas\AuthoringSchemas;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\ResultEnvelope;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Mcp\Schemas\ViolationCode;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\EntitlementWitness;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementScope;
use InvalidArgumentException;
use stdClass;

final readonly class DraftAuthoringAdapter implements DurableOperationAdapter, RetainedResultAdapter
{
    public function __construct(
        private string $operation,
        private DraftAuthoringArguments $inputs,
        private DraftAuthoringDomain $domain,
        private AuthoringProjector $projector,
        private AuthoringReferences $references,
        private ApprovalPreviewContracts $previews,
        private NativeEntitlementRoots $roots,
        private OperationPayloads $payloads,
        private OperationLimits $limits,
        private ResultEnvelope $results,
        private SafeContractValidator $contracts,
    ) {
        if (! in_array($operation, AuthoringSchemas::OPERATIONS, true)) {
            throw new InvalidArgumentException('The authoring operation is unavailable.');
        }
    }

    public function operationId(): string
    {
        return $this->operation;
    }

    public function version(): int
    {
        return 1;
    }

    public function validate(stdClass $arguments): stdClass
    {
        return $this->inputs->validate($this->operation, $arguments);
    }

    public function lockTargets(McpPolicyContext $context, stdClass $arguments, ?SemanticProposal $proposal): void
    {
        $this->scope($context, $arguments, $proposal)->fresh(fn () => $this->domain->lock($context, $arguments));
    }

    public function prepare(McpCredentialContext $context, stdClass $arguments): SemanticProposal
    {
        $scope = $this->scope($context, $arguments);

        return $scope->fresh(fn () => $this->proposal(
            $this->domain->plan($context, $this->operation, $arguments),
            $scope->witness(),
        ));
    }

    public function refresh(McpCredentialContext $context, SemanticProposal $proposal): SemanticProposal
    {
        $this->scope($context, $proposal->changes->arguments, $proposal);
        try {
            return $this->prepare($context, $proposal->changes->arguments);
        } catch (OperationException $exception) {
            if (in_array($exception->failure, [OperationFailure::NotConfigured, OperationFailure::InvalidInput], true)) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            throw $exception;
        }
    }

    public function preview(McpCredentialContext $context, SemanticProposal $proposal): stdClass
    {
        $this->disclosure($context, $proposal);

        return $this->previews->validate($this->operation, 1, $proposal, $proposal->changes->preview);
    }

    public function commit(McpCredentialContext $context, SemanticProposal $proposal, string $operationId): stdClass
    {
        return $this->scope($context, $proposal->changes->arguments, $proposal)
            ->fresh(fn () => $this->apply($context, $proposal));
    }

    private function apply(McpCredentialContext $context, SemanticProposal $proposal): stdClass
    {
        $plan = $this->domain->plan($context, $this->operation, $proposal->changes->arguments);
        $current = $this->proposal($plan, $proposal->entitlementWitness);
        if (! hash_equals($this->digest($current), $this->digest($proposal))) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        $expected = $this->projector->fingerprint($plan->after);
        $native = $this->domain->apply($context, $this->operation, $plan);
        if ($native['warnings'] !== [] || $native['cleanings'] !== []
            || ! hash_equals($expected, $this->projector->fingerprint($native['form']))) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        $preview = $proposal->changes->preview;
        $generated = [];
        foreach ($native['generated_ids'] as $reference => $id) {
            $generated[] = (object) ['reference' => (string) $reference, 'id' => $id];
        }
        $data = (object) [
            'workspace_id' => $plan->before->workspace_id, 'form_id' => $plan->before->id,
            'previous_revision' => $plan->arguments->expected_revision,
            'revision' => $native['definition_revision'], 'etag' => $native['etag'],
            'status' => $native['status'], 'idempotency_key' => $plan->arguments->idempotency_key,
            'changed_field_ids' => $preview->affected_field_ids,
            'changed_settings' => $this->changedSettings($preview),
            'generated_ids' => $generated, 'warnings' => [], 'cleanings' => [],
        ];

        return $this->results->make(
            $this->operation,
            $native['status'] === 'no_op' ? 'unchanged' : 'saved',
            $data,
            $this->disclosure($context, $proposal),
            $plan->arguments,
        );
    }

    public function revalidateDispatch(McpPolicyContext $context, SemanticProposal $proposal, stdClass $committedResult): void
    {
        // These adapters are database-only. They can never be used as an effect executor.
        throw new OperationException(OperationFailure::NotConfigured);
    }

    public function lockResultTargets(McpCredentialContext $context, SemanticProposal $proposal, stdClass $committedResult): void
    {
        $this->revalidateResult($context, $proposal, $committedResult);
        $this->lockTargets($context, $proposal->changes->arguments, $proposal);
    }

    public function revalidateResult(McpCredentialContext $context, SemanticProposal $proposal, stdClass $committedResult): void
    {
        $this->projectResult($context, $proposal, $committedResult);
    }

    public function projectResult(McpCredentialContext $context, SemanticProposal $proposal, stdClass $result): stdClass
    {
        $preview = $this->previews->validate($this->operation, 1, $proposal, $proposal->changes->preview ?? null);
        $selection = $this->disclosure($context, $proposal);
        $result = $this->contracts->output(
            $this->operation,
            $result,
            $selection,
            $proposal->changes->arguments,
        );
        $target = $proposal->targets[0];
        if ($result->data->workspace_id !== $target->workspace_id || $result->data->form_id !== $target->id
            || $result->data->previous_revision !== $target->revision
            || $result->data->changed_field_ids !== $preview->affected_field_ids
            || $result->data->changed_settings !== $this->changedSettings($preview)
            || ($result->state === 'unchanged') !== ($preview->changes === [])) {
            throw ContractViolation::at(ErrorCode::InvalidOutput, '$.data', ViolationCode::Inconsistent);
        }
        if ($selection->schemaRevision < $result->data->revision) {
            throw new OperationException(OperationFailure::StaleProposal);
        }

        return $result;
    }

    private function proposal(AuthoringPlan $plan, EntitlementWitness $witness): SemanticProposal
    {
        $preview = $this->projector->preview($this->operation, $plan);
        $batch = json_decode(json_encode($plan->batch, JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION), false, 32, JSON_THROW_ON_ERROR);
        $proposal = new SemanticProposal(
            1,
            [(object) [
                'type' => 'form', 'id' => $plan->before->id, 'workspace_id' => $plan->before->workspace_id,
                'revision' => $plan->arguments->expected_revision,
            ]],
            [(object) ['form_id' => $plan->before->id, 'field_ids' => $plan->references]],
            [],
            [],
            null,
            null,
            (object) ['form_fields_delta' => count($plan->after->properties) - count($plan->before->properties)],
            (object) [
                'arguments' => $plan->arguments, 'batch' => $batch,
                'definition_hash' => $this->projector->fingerprint($plan->before), 'preview' => $preview,
            ],
            [],
            $witness,
        );
        $this->previews->validate($this->operation, 1, $proposal, $preview);

        return $proposal;
    }

    private function disclosure(McpCredentialContext $context, SemanticProposal $proposal): FieldSelection
    {
        $arguments = $proposal->changes->arguments;
        $this->scope($context, $arguments, $proposal);
        $form = $this->domain->target($context, $arguments);
        $ids = $proposal->fields[0]->field_ids;
        $contract = OperationRegistry::application()->get($this->operation);
        // Core ANDs original and current retained authority; do not rediscover mutation dependencies here.
        foreach ([...$contract->authorization->grants, ...$contract->authorization->disclosureGrants, Grant::FormsRead, Grant::JobsRead] as $grant) {
            if (! in_array($grant->value, $context->tokenScopes, true)
                || ! $context->grants()->allowsWorkspace($grant, $form->workspace_id, $form->id, $ids)) {
                throw new McpOAuthException('insufficient_scope', 403);
            }
        }
        $definitions = $this->references->fields($form);
        $fields = [];
        foreach ($ids as $id) {
            if (isset($definitions[$id])) {
                $field = FieldDefinition::fromStored($definitions[$id]);
                if ($field->secret) {
                    throw new McpOAuthException('access_denied', 403);
                }
                $fields[] = $field;
            }
        }

        return new FieldSelection($form->workspace_id, $form->id, $form->definition_revision, $fields);
    }

    private function scope(McpPolicyContext $context, stdClass $arguments, ?SemanticProposal $proposal = null): NativeEntitlementScope
    {
        $arguments = $this->validate($arguments);
        $scope = $this->roots->active(new EntitlementReadSet(
            EntitlementProfile::FormDefinition,
            [$arguments->workspace_id],
            [$arguments->form_id => $arguments->workspace_id],
        ));
        $scope->assertUser($context->actor()->id);
        if ($proposal !== null) {
            if ($proposal->entitlementWitness === null) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            $scope->assertWitness($proposal->entitlementWitness);
        }

        return $scope;
    }

    private function digest(SemanticProposal $proposal): string
    {
        return $this->payloads->digest($proposal->value(), $this->limits->get('proposal_bytes'));
    }

    private function changedSettings(stdClass $preview): array
    {
        return array_values(array_filter(array_column($preview->changes, 'setting'), fn ($key) => $key !== null));
    }
}
