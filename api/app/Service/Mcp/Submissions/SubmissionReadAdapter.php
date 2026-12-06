<?php

namespace App\Service\Mcp\Submissions;

use App\Exceptions\PlanLimitException;
use App\Models\Forms\Form;
use App\Models\Workspace;
use App\Service\Forms\Submissions\ScopedSubmissionReader;
use App\Service\Forms\Submissions\SubmissionDefinitions;
use App\Service\Mcp\Auth\McpAuthorizationTarget;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Projections\FieldSelection;
use App\Service\Mcp\Runtime\McpLiveEntitlements;
use App\Service\Mcp\Runtime\McpReadAccess;
use App\Service\Mcp\Runtime\McpReadAdapter;
use App\Service\Mcp\Runtime\McpReadOperation;
use App\Service\Mcp\Runtime\McpRuntimeFailure;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Schemas\ContractViolation;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\SafeContractValidator;
use App\Service\Plans\PlanPolicy;
use App\Service\Plans\EntitlementReadSet;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Support\Facades\Gate;
use LogicException;
use stdClass;

abstract class SubmissionReadAdapter implements McpReadAdapter
{
    public function __construct(
        protected readonly ScopedSubmissionReader $reader,
        protected readonly SubmissionReadFields $fields,
        protected readonly McpReadAccess $access,
        protected readonly OperationSchemaRegistry $schemas,
        protected readonly SafeContractValidator $contracts,
        protected readonly McpLiveEntitlements $entitlements,
    ) {
    }

    public function ready(): bool
    {
        return $this->reader->available();
    }

    public function discoverable(McpCredentialContext $credential): bool
    {
        return $this->discover($credential);
    }

    public function requiresNativeEntitlements(stdClass $arguments): bool
    {
        return match ($this->operation()) {
            McpReadOperation::Analytics => true,
            McpReadOperation::Submissions => match ($arguments->status ?? null) {
                'completed' => false,
                'partial' => true,
                default => throw new ContractViolation(ErrorCode::InvalidInput),
            },
            default => throw McpRuntimeFailure::unavailable(),
        };
    }

    public function readyFor(stdClass $arguments): bool
    {
        return $this->ready() && (! $this->requiresNativeEntitlements($arguments) || $this->entitlements->available());
    }

    public function entitlementReadSet(stdClass $arguments): EntitlementReadSet
    {
        return $this->entitlements->readSet($arguments);
    }

    public function requiresNativeDiscovery(): bool
    {
        return $this->operation() === McpReadOperation::Analytics;
    }

    public function discoveryWorkspaceIds(McpCredentialContext $credential): array
    {
        return $this->entitlements->discoveryWorkspaceIds($this->operation(), $credential, $this->access);
    }

    public function discoverableIn(McpCredentialContext $credential, int $workspaceId): bool
    {
        return $this->discover($credential, $workspaceId);
    }

    private function discover(McpCredentialContext $credential, ?int $workspaceId = null): bool
    {
        if (! $this->ready()) {
            return false;
        }
        $required = [SubmissionReadFields::grant($this->operation()->value)];
        if ($this->operation() !== McpReadOperation::Analytics) {
            $required[] = Grant::SensitiveDataRead;
        }
        foreach ($required as $grant) {
            if (! in_array($grant->value, $credential->scopeCeiling(), true)) {
                return false;
            }
        }
        foreach ($credential->grants()->selection()['workspaces'] as $scope) {
            if ($workspaceId !== null && $scope['workspace_id'] !== $workspaceId) {
                continue;
            }
            foreach ($required as $grant) {
                if (! in_array($grant->value, $scope['grants'], true)) {
                    continue 2;
                }
            }
            try {
                $workspace = $this->access->workspace($credential, $scope['workspace_id']);
                if ($this->operation() === McpReadOperation::Analytics) {
                    $workspace = $this->entitlements->refresh($workspace);
                    PlanPolicy::assertCanViewResponseSummary($workspace);
                }
                $query = Form::query()->select(['id', 'workspace_id', 'definition_revision'])
                    ->where('workspace_id', $workspace->id)->orderBy('id');
                if ($scope['forms'] !== null) {
                    $query->whereKey(array_column($scope['forms'], 'form_id'));
                }
                $form = $query->first();
                if ($form === null) {
                    continue;
                }
                foreach ($required as $grant) {
                    if (! $credential->grants()->allowsWorkspace($grant, (int) $workspace->id, (int) $form->id)) {
                        continue 2;
                    }
                }
                if (Gate::forUser($this->access->actor($credential))->allows('view', $form)) {
                    return true;
                }
            } catch (AuthorizationException|ModelNotFoundException|PlanLimitException|McpRuntimeFailure) {
                continue;
            }
        }

        return false;
    }

    public function authorize(McpCredentialContext $credential, stdClass $arguments): McpOperationAuthorization
    {
        [$form, , $selection] = $this->prepare($credential, $arguments);

        return new McpOperationAuthorization(
            [McpAuthorizationTarget::form($form, $selection->ids())],
            usesSensitiveData: $selection->ids() !== [],
        );
    }

    /** @return array{Form, SubmissionDefinitions, FieldSelection, stdClass} */
    protected function prepare(McpCredentialContext $credential, stdClass $arguments, ?McpOperationAuthorization $authorization = null): array
    {
        $operation = $this->operation()->value;
        $references = $this->fields->assertBounds($credential, $operation, $arguments);
        if ($authorization !== null) {
            $target = $this->access->formTarget($authorization, $arguments->workspace_id, $arguments->form_id);
            if ($target->fieldIds !== $references) {
                throw McpRuntimeFailure::denied();
            }
        }
        $form = $authorization === null
            ? $this->access->form($credential, $arguments->workspace_id, $arguments->form_id)
            : $this->access->authorizedForm($credential, $authorization, $arguments->workspace_id, $arguments->form_id);
        if (! $form->relationLoaded('workspace') || ! $form->getRelation('workspace') instanceof Workspace) {
            throw new LogicException('Submission reads require the locked workspace relation.');
        }
        $workspace = $form->getRelation('workspace');
        if ($this->operation() === McpReadOperation::Analytics || ($arguments->status ?? null) === 'partial') {
            $workspace = $this->entitlements->refresh($workspace);
        }
        if ($this->operation() === McpReadOperation::Analytics) {
            PlanPolicy::assertCanViewResponseSummary($workspace);
        }
        if (($arguments->status ?? null) === 'partial' && ! PlanPolicy::workspaceHasFeature($workspace, 'partial_submissions')) {
            throw McpRuntimeFailure::entitlementRequired();
        }
        $definitions = $this->reader->definitions($form, $references);
        $selection = $this->fields->selection($credential, $form, $operation, $arguments, $definitions);
        $input = $this->contracts->input($operation, $arguments, $selection);

        return [$form, $definitions, $selection, $input];
    }
}
