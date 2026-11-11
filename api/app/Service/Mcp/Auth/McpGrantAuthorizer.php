<?php

namespace App\Service\Mcp\Auth;

use App\Models\Forms\Form;
use App\Models\Mcp\McpOperation;
use App\Models\User;
use App\Models\UserWorkspace;
use App\Models\Workspace;
use App\Service\Audit\AuditLogger;
use App\Service\Mcp\Contracts\Classification;
use App\Service\Mcp\Contracts\Disclosure;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Contracts\OperationContract;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Contracts\Risk;
use App\Service\Mcp\Cancellation\CancellationPolicy;
use App\Service\Mcp\Control\McpCancellationFrame;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Operations\StoredOperation;
use App\Service\Mcp\Schemas\Cancellation\CancellationSchemas;
use App\Service\Plans\EntitlementException;
use App\Service\Plans\NativeEntitlementRoots;
use Closure;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\DB;
use OutOfBoundsException;
use stdClass;

final class McpGrantAuthorizer
{
    public function __construct(
        private McpCredentialValidator $credentials,
        private McpOperationPolicies $policies,
    ) {
    }

    /** Checks common authority only. Approval-gated results must not be executed. */
    public function authorize(
        McpCredentialContext $credential,
        string $operationId,
        array $arguments,
        ?McpCancellationFrame $frame = null,
    ): McpOperationAuthorization {
        $credential = $this->credentials->revalidate($credential);

        return $this->authorizePolicy($credential, $operationId, $arguments, frame: $frame);
    }

    /** Current original-action authority and JobsRead on every original target; not artifact availability. */
    public function authorizeResult(
        McpCredentialContext $credential,
        string $operationId,
        array $arguments,
        ?McpCancellationFrame $frame = null,
    ): McpOperationAuthorization {
        $credential = $this->credentials->revalidate($credential);

        return $this->authorizePolicy($credential, $operationId, $arguments, [Grant::JobsRead], McpAuthorityPhase::Result, frame: $frame);
    }

    public function authorizeRetained(
        McpCredentialContext $credential,
        string $operationId,
        array $arguments,
        SemanticProposal $proposal,
        stdClass $committedResult,
        McpOperationAuthorization $originalRequirements,
        ?McpCancellationFrame $frame = null,
    ): McpOperationAuthorization {
        $credential = $this->credentials->revalidate($credential);
        $operation = $this->contract($operationId);
        $policy = $this->policy($operationId, $frame);
        if (! $policy instanceof McpRetainedReadPolicy || ! $policy instanceof McpExecutionPolicy) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        $this->assertNativeScope($credential, $operation, $policy, $arguments, McpAuthorityPhase::Result, $proposal, $committedResult);
        $sourceReadExport = $this->sourceReadExport($operation, $policy);
        $this->authorizeRequirements($credential, $operation, $originalRequirements, $sourceReadExport, [Grant::JobsRead]);
        $current = $policy->authorizeRetained($credential, $operation, $arguments, $proposal, $committedResult, $originalRequirements);

        return $this->authorizeRequirements($credential, $operation, $current, $sourceReadExport, [Grant::JobsRead]);
    }

    /** Metadata only: no execution lease, frozen content witness, refresh or mutation callback. */
    public function authorizeStatus(McpCredentialContext $credential, McpOperation $record, ?McpCancellationFrame $frame = null): McpOperationAuthorization
    {
        $frame?->assertCommand($credential, $record);
        $credential = $this->credentials->revalidate($credential);
        app(StoredOperation::class)->assertOwner($credential, $record);
        $metadata = $this->authorizePolicy($credential, 'operations.status', ['operation_id' => $record->id]);
        $operation = $this->contract($record->operation_type);
        $policy = $this->policy($record->operation_type, $frame);
        $stored = app(StoredOperation::class);
        $this->assertNativeScope($credential, $operation, $policy, get_object_vars($stored->arguments($record)), McpAuthorityPhase::Status, $stored->proposal($record));

        return $this->authorizeRequirements(
            $credential,
            $operation,
            $metadata,
            $this->sourceReadExport($operation, $policy),
            [Grant::JobsRead],
            metadataOnly: true,
        );
    }

    /** Original frozen source requirements, before any current originating content hook. */
    public function authorizeControlRequirements(
        McpCredentialContext $context,
        string $originOperationId,
        McpOperationAuthorization $requirements,
    ): McpOperationAuthorization {
        if (DB::transactionLevel() < 1 || ! in_array($originOperationId, CancellationSchemas::ORIGINS, true)) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        $context = $this->credentials->revalidate($context);
        $operation = $this->contract($originOperationId);
        $policy = $this->policies->forOperation($originOperationId);

        return $this->authorizeRequirements($context, $operation, $requirements, $this->sourceReadExport($operation, $policy), [Grant::JobsRead]);
    }

    /** Policy check only for the operation already bound to a validated worker grant. */
    public function authorizeExecution(McpExecutionContext $context): McpOperationAuthorization
    {
        $operation = McpOperation::query()->find($context->operationId)
            ?? throw new OperationException(OperationFailure::Revoked);
        $context = app(McpExecutionGrantValidator::class)->revalidate($context, $operation);
        if (! $this->policies->forOperation($operation->operation_type) instanceof McpExecutionPolicy) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        $authorization = $this->authorizePolicy(
            $context,
            $operation->operation_type,
            get_object_vars(app(StoredOperation::class)->arguments($operation)),
            phase: McpAuthorityPhase::Execution,
            proposal: app(StoredOperation::class)->proposal($operation),
        );
        if (! hash_equals($operation->execution_targets_hash, app(McpExecutionBinding::class)->authorizationHash($authorization))) {
            throw new OperationException(OperationFailure::StaleProposal);
        }

        return $authorization;
    }

    private function authorizePolicy(
        McpPolicyContext $credential,
        string $operationId,
        array $arguments,
        array $requiredForRead = [],
        McpAuthorityPhase $phase = McpAuthorityPhase::Direct,
        ?SemanticProposal $proposal = null,
        ?McpCancellationFrame $frame = null,
    ): McpOperationAuthorization {
        $operation = $this->contract($operationId);
        $policy = $this->policy($operationId, $frame);
        $this->assertNativeScope($credential, $operation, $policy, $arguments, $phase, $proposal);
        $sourceReadExport = $this->sourceReadExport($operation, $policy);
        $authorization = $policy->authorize($credential, $operation, $arguments);

        return $this->authorizeRequirements($credential, $operation, $authorization, $sourceReadExport, $requiredForRead);
    }

    private function assertNativeScope(
        McpPolicyContext $context,
        OperationContract $operation,
        McpOperationPolicy $policy,
        array $arguments,
        McpAuthorityPhase $phase,
        ?SemanticProposal $proposal = null,
        ?stdClass $result = null,
    ): void {
        if ($policy instanceof CancellationPolicy) {
            if (! $context instanceof McpCredentialContext) {
                throw new OperationException(OperationFailure::InvalidState);
            }
            $policy->assertScope($context, $phase, $proposal);

            return;
        }
        if (! $policy instanceof McpEntitlementPolicy || ! McpAuthorityPhases::requiresNativeEntitlements($policy, $operation, $arguments, $phase)) {
            return;
        }
        try {
            $roots = app(NativeEntitlementRoots::class);
            $scope = $roots->current();
            if ($scope === null || $scope->lifecycleBinding() !== McpEntitlementLifecycleLocks::identity($context)) {
                throw new OperationException(OperationFailure::InvalidState);
            }
            $scope->assertUser($context->actor()->id);
            $roots->active($policy->entitlementReadSet($operation, $arguments, $proposal, $phase, $result));
            if ($proposal !== null && $phase !== McpAuthorityPhase::Status) {
                if ($proposal->entitlementWitness === null) {
                    throw new OperationException(OperationFailure::StaleProposal);
                }
                $scope->assertWitness($proposal->entitlementWitness);
            }
        } catch (EntitlementException) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
    }

    private function policy(string $operationId, ?McpCancellationFrame $frame): McpOperationPolicy
    {
        $policy = $this->policies->forOperation($operationId);
        if ($policy instanceof CancellationPolicy) {
            if ($operationId !== CancellationSchemas::OPERATION || $frame === null) {
                throw new OperationException(OperationFailure::InvalidState);
            }

            return $policy->forPhase($frame);
        }
        if ($frame !== null) {
            throw new OperationException(OperationFailure::InvalidState);
        }

        return $policy;
    }

    private function contract(string $operationId): OperationContract
    {
        try {
            $operation = OperationRegistry::application()->get($operationId);
        } catch (OutOfBoundsException) {
            throw new McpOAuthException('operation_policy_unavailable', 403);
        }
        if (in_array($operation->classification, [Classification::Excluded, Classification::BrowserCompleted], true)) {
            throw new McpOAuthException('access_denied', 403);
        }

        return $operation;
    }

    private function sourceReadExport(OperationContract $operation, McpOperationPolicy $policy): bool
    {
        $sourceReadExport = $policy instanceof McpSourceReadExportPolicy;
        if ($sourceReadExport && ($operation->id !== 'submissions.export' || $operation->version !== 1
            || $operation->classification !== Classification::ApprovalGated || $operation->semantics->risk !== Risk::Export
            || ! $operation->semantics->mutates || $operation->semantics->writesFormDefinition
            || $operation->disclosure !== Disclosure::Artifact
            || $operation->semantics->target !== 'selection' || $operation->semantics->selection !== 'frozen'
            || $operation->semantics->revision !== 'required' || $operation->semantics->provider !== 'none'
            || $operation->semantics->job !== 'durable' || $operation->semantics->approval !== 'fresh_formy')) {
            throw new McpOAuthException('access_denied', 403);
        }

        return $sourceReadExport;
    }

    private function authorizeRequirements(
        McpPolicyContext $credential,
        OperationContract $operation,
        McpOperationAuthorization $authorization,
        bool $sourceReadExport,
        array $requiredForRead,
        bool $metadataOnly = false,
    ): McpOperationAuthorization {
        if ($authorization->targets === [] || ! array_is_list($authorization->targets)) {
            throw new McpOAuthException('access_denied', 403);
        }
        $additionalGrants = $authorization->additionalGrants;
        if ($sourceReadExport && ! in_array(Grant::JobsRead, $additionalGrants, true)) {
            $additionalGrants[] = Grant::JobsRead;
        }
        $required = [
            ...$operation->authorization->grants,
            ...$operation->authorization->disclosureGrants,
            ...($authorization->usesSensitiveData ? $operation->authorization->conditionalGrants : []),
            ...$additionalGrants,
            ...$requiredForRead,
        ];
        if ($authorization->usesSensitiveData && ! in_array(Grant::SensitiveDataRead, $required, true)) {
            $required[] = Grant::SensitiveDataRead;
        }
        $hasPrimaryTarget = false;
        foreach ($authorization->targets as $target) {
            if (! $target instanceof McpAuthorizationTarget) {
                throw new McpOAuthException('access_denied', 403);
            }
            if ($sourceReadExport && ($target->workspaceId === null || $target->formId === null
                || $target->collectionKind !== null || ! array_is_list($target->fieldIds) || (! $metadataOnly && $target->fieldIds === [])
                || array_filter($target->fieldIds, static fn ($id) => ! is_string($id) || $id === '') !== []
                || count(array_unique($target->fieldIds, SORT_STRING)) !== count($target->fieldIds))) {
                throw new McpOAuthException('access_denied', 403);
            }
            if ($target->collectionKind !== null
                || in_array($operation->semantics->target, ['form_collection', 'workspace_navigation'], true)) {
                $this->authorizeReadCollection($credential, $operation, $target, $required);
                $hasPrimaryTarget = true;

                continue;
            }
            $hasPrimaryTarget = $hasPrimaryTarget || match ($operation->semantics->target) {
                'principal' => $target->workspaceId === null,
                'workspace' => $target->workspaceId !== null && $target->formId === null,
                'form', 'live_form' => $target->formId !== null,
                default => true,
            };
            if ($target->workspaceId !== null) {
                $membership = UserWorkspace::query()->where('user_id', $credential->actor()->id)
                    ->where('workspace_id', $target->workspaceId)->first();
                if (! $membership || ($operation->semantics->mutates && $membership->role === 'readonly' && ! $sourceReadExport)) {
                    throw new McpOAuthException('access_denied', 403);
                }
                if ($target->formId !== null && ! Form::withTrashed()->whereKey($target->formId)
                    ->where('workspace_id', $target->workspaceId)->exists()) {
                    throw new McpOAuthException('access_denied', 403);
                }
                if ($sourceReadExport) {
                    $form = Form::query()->where('workspace_id', $target->workspaceId)->find($target->formId, ['id', 'workspace_id']);
                    if (! $form || Gate::forUser($credential->actor())->denies('view', $form)) {
                        throw new McpOAuthException('access_denied', 403);
                    }
                }
            }
            foreach ($required as $grant) {
                if (! $grant instanceof Grant || ! in_array($grant->value, $credential->scopeCeiling(), true)
                    || ($target->workspaceId === null
                        ? ! $credential->grants()->allowsAccount($grant)
                        : ! $credential->grants()->allowsWorkspace($grant, $target->workspaceId, $target->formId, $target->fieldIds))) {
                    throw new McpOAuthException('insufficient_scope', 403);
                }
            }
        }
        if (! $hasPrimaryTarget) {
            throw new McpOAuthException('access_denied', 403);
        }

        return new McpOperationAuthorization(
            $authorization->targets,
            $authorization->usesSensitiveData,
            $authorization->requiresApproval || $operation->classification === Classification::ApprovalGated,
            $additionalGrants
        );
    }

    private function authorizeReadCollection(
        McpPolicyContext $credential,
        OperationContract $operation,
        McpAuthorizationTarget $target,
        array $required,
    ): void {
        [$kind, $grant] = match ($operation->id) {
            'forms.list' => ['form_collection', Grant::FormsRead],
            'workspaces.read' => ['workspace_navigation', Grant::WorkspacesRead],
            default => throw new McpOAuthException('access_denied', 403),
        };
        if ($operation->semantics->target !== $kind || $target->collectionKind !== $kind
            || $operation->classification !== Classification::Direct || $operation->semantics->risk !== Risk::Read
            || $operation->semantics->mutates || $operation->semantics->writesFormDefinition
            || $operation->semantics->provider !== 'none' || $operation->semantics->job !== 'none'
            || $operation->semantics->revision !== 'not_applicable' || $operation->semantics->selection !== 'frozen'
            || $target->formId !== null || $target->fieldIds !== [] || $required === []) {
            throw new McpOAuthException('access_denied', 403);
        }
        foreach ($required as $requiredGrant) {
            if ($requiredGrant !== $grant || ! in_array($grant->value, $credential->scopeCeiling(), true)) {
                throw new McpOAuthException('insufficient_scope', 403);
            }
        }

        if ($kind === 'workspace_navigation') {
            $universe = $credential->grants()->workspaceNavigationIds();
            if ($target->workspaceId !== null || $universe === []) {
                throw new McpOAuthException('insufficient_scope', 403);
            }
            foreach ($target->collectionIds as $workspaceId) {
                if (! in_array($workspaceId, $universe, true)) {
                    throw new McpOAuthException('insufficient_scope', 403);
                }
                $this->authorizeCollectionWorkspace($credential, $workspaceId);
            }

            return;
        }

        if ($target->workspaceId === null
            || ! $credential->grants()->allowsFormCollection($target->workspaceId, $target->collectionIds)) {
            throw new McpOAuthException('insufficient_scope', 403);
        }
        $this->authorizeCollectionWorkspace($credential, $target->workspaceId);
        if ($target->collectionIds === []) {
            return;
        }
        $forms = Form::query()->where('workspace_id', $target->workspaceId)->whereKey($target->collectionIds)
            ->get(['id', 'workspace_id']);
        if ($forms->count() !== count($target->collectionIds)) {
            throw new McpOAuthException('access_denied', 403);
        }
        foreach ($forms as $form) {
            if (Gate::forUser($credential->actor())->denies('view', $form)) {
                throw new McpOAuthException('access_denied', 403);
            }
        }
    }

    private function authorizeCollectionWorkspace(McpPolicyContext $credential, int $workspaceId): void
    {
        $workspace = Workspace::query()->find($workspaceId, ['id']);
        if (! $workspace || ! UserWorkspace::query()->where('user_id', $credential->actor()->id)->where('workspace_id', $workspaceId)->exists()
            || Gate::forUser($credential->actor())->denies('view', $workspace)) {
            throw new McpOAuthException('access_denied', 403);
        }
    }

    public function authorizeDirect(McpCredentialContext $credential, string $operationId, array $arguments): McpOperationAuthorization
    {
        $authorization = $this->authorize($credential, $operationId, $arguments);
        if ($authorization->requiresApproval) {
            throw new McpOAuthException('approval_required', 403);
        }

        return $authorization;
    }

    /** @param Closure(User, McpCredentialContext, McpOperationAuthorization): mixed $operation */
    public function executeDirect(
        McpCredentialContext $credential,
        string $operationId,
        array $arguments,
        Closure $operation,
    ): mixed {
        return app(McpAuthorityPhases::class)->run($credential, $operationId, $arguments, McpAuthorityPhase::Direct, function (McpCredentialContext $current) use ($operationId, $arguments, $operation) {
            $authorization = $this->authorizeDirect($current, $operationId, $arguments);
            $actor = $current->actor();

            return AuditLogger::withMcpActor($actor, 'live', fn () => $operation($actor, $current, $authorization));
        });
    }
}
