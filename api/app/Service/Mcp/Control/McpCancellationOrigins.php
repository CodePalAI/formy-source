<?php

namespace App\Service\Mcp\Control;

use App\Models\Mcp\McpOperation;
use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpConditionalEntitlementPolicy;
use App\Service\Mcp\Auth\McpEntitlementPolicy;
use App\Service\Mcp\Auth\McpExecutionPolicy;
use App\Service\Mcp\Auth\McpOperationPolicies;
use App\Service\Mcp\Auth\McpOperationPolicy;
use App\Service\Mcp\Auth\McpRetainedReadPolicy;
use App\Service\Mcp\Authoring\DraftAuthoringAdapter;
use App\Service\Mcp\Authoring\DraftAuthoringPolicy;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Exports\ExportPlan;
use App\Service\Mcp\Exports\SubmissionExportAdapter;
use App\Service\Mcp\Exports\SubmissionExportPolicy;
use App\Service\Mcp\Lifecycle\FormTrashAdapter;
use App\Service\Mcp\Lifecycle\FormTrashPolicy;
use App\Service\Mcp\Lifecycle\FormUnpublishAdapter;
use App\Service\Mcp\Lifecycle\FormUnpublishPolicy;
use App\Service\Mcp\Operations\DurableOperationAdapter;
use App\Service\Mcp\Operations\OperationAdapters;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\OperationLimits;
use App\Service\Mcp\Operations\OperationAdapter;
use App\Service\Mcp\Operations\OperationPayloads;
use App\Service\Mcp\Operations\RetainedResultAdapter;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Schemas\Cancellation\CancellationSchemas;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Plans\EntitlementProfile;
use stdClass;

final readonly class McpCancellationOrigins
{
    public function __construct(
        private OperationAdapters $adapters,
        private McpOperationPolicies $policies,
        private OperationPayloads $payloads,
        private OperationLimits $limits,
    ) {
    }

    public function discover(
        McpOperation $origin,
        stdClass $arguments,
        SemanticProposal $proposal,
        CancellationProofMode $mode,
        McpAuthorityPhase $phase,
    ): NativeCancellationRoot|CompletedExportCancellationRoot {
        if (! in_array($origin->operation_type, CancellationSchemas::ORIGINS, true)
            || $origin->operation_version !== 1 || $origin->schema_version !== 1
            || $origin->execution_authority_version !== 1 || $origin->subject_operation_id !== null) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        $adapter = $this->adapters->get($origin->operation_type, 1);
        $policy = $this->policies->forOperation($origin->operation_type);
        if ($origin->operation_type === 'submissions.export') {
            if (! $adapter instanceof SubmissionExportAdapter || ! $policy instanceof SubmissionExportPolicy
                || $proposal->entitlementWitness !== null) {
                throw new OperationException(OperationFailure::NotConfigured);
            }
            $plan = ExportPlan::fromProposal($proposal);
            $input = $plan->value()->arguments;
            if ($input->status !== 'completed' || ! in_array($input->format, ['csv', 'json', 'xlsx'], true)
                || JsonValue::canonical($input) !== JsonValue::canonical($arguments)) {
                throw new OperationException(OperationFailure::StaleProposal);
            }

            return new CompletedExportCancellationRoot($input->workspace_id, $input->form_id, $proposal->rowIds, $policy, $adapter);
        }
        if (! self::nativeCandidate($origin->operation_type, $adapter, $policy) || $proposal->effects !== []) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        $sourcePhase = $phase === McpAuthorityPhase::Status ? $phase
            : ($mode === CancellationProofMode::Committed ? McpAuthorityPhase::Result : McpAuthorityPhase::Admission);
        $result = $sourcePhase === McpAuthorityPhase::Result
            ? $this->payloads->open($origin->result_ciphertext, $this->limits->get('result_bytes')) : null;
        $readSet = $policy->entitlementReadSet(
            OperationRegistry::application()->get($origin->operation_type),
            get_object_vars($arguments),
            $proposal,
            $sourcePhase,
            $result,
        );
        $forms = [];
        foreach ($proposal->targets as $target) {
            if ($target->type !== 'form' || isset($forms[$target->id])) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            $forms[$target->id] = $target->workspace_id;
        }
        ksort($forms, SORT_NUMERIC);
        if ($readSet->profile !== EntitlementProfile::FormDefinition || $readSet->formWorkspaces !== $forms
            || ($phase !== McpAuthorityPhase::Status && ($proposal->entitlementWitness === null
                || $proposal->entitlementWitness->profile !== $readSet->profile))) {
            throw new OperationException(OperationFailure::StaleProposal);
        }

        return new NativeCancellationRoot($readSet, $policy, $adapter);
    }

    public function assertInstalled(McpCancellationTarget $target): void
    {
        if ($this->adapters->get($target->operationType, $target->operationVersion) !== $target->root->adapter
            || $this->policies->forOperation($target->operationType) !== $target->root->policy) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
    }

    public static function nativeCandidate(string $operationId, OperationAdapter $adapter, McpOperationPolicy $policy): bool
    {
        $matches = match ($operationId) {
            'forms.fields.draft', 'forms.settings.draft', 'forms.calculations.draft', 'forms.logic.draft' =>
                $adapter instanceof DraftAuthoringAdapter && $policy instanceof DraftAuthoringPolicy,
            'forms.trash' => $adapter instanceof FormTrashAdapter && $policy instanceof FormTrashPolicy,
            'forms.visibility' => $adapter instanceof FormUnpublishAdapter && $policy instanceof FormUnpublishPolicy,
            default => false,
        };

        return $matches && $adapter->operationId() === $operationId && $adapter->version() === 1
            && $adapter instanceof DurableOperationAdapter && $adapter instanceof RetainedResultAdapter
            && $policy instanceof McpEntitlementPolicy && $policy instanceof McpExecutionPolicy
            && $policy instanceof McpRetainedReadPolicy && ! $policy instanceof McpConditionalEntitlementPolicy;
    }
}
