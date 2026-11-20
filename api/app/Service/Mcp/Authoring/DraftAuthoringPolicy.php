<?php

namespace App\Service\Mcp\Authoring;

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\Workspace;
use App\Service\Mcp\Auth\McpAuthorizationTarget;
use App\Service\Mcp\Auth\McpAuthorityPhase;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpEntitlementPolicy;
use App\Service\Mcp\Auth\McpExecutionPolicy;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Auth\McpRetainedReadPolicy;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Contracts\OperationContract;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Projections\FieldDefinition;
use App\Service\Mcp\Schemas\ContractLimits;
use App\Service\Mcp\Schemas\ErrorCode;
use App\Service\Mcp\Schemas\JsonValue;
use App\Service\Mcp\Schemas\OperationSchemaRegistry;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementScope;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use stdClass;

final readonly class DraftAuthoringPolicy implements McpEntitlementPolicy, McpExecutionPolicy, McpRetainedReadPolicy
{
    public function __construct(
        private DraftAuthoringArguments $inputs,
        private AuthoringReferences $references,
        private OperationSchemaRegistry $schemas,
        private SchemaValidator $validator,
        private NativeEntitlementRoots $roots,
    ) {
    }

    public function entitlementReadSet(
        OperationContract $operation,
        array $arguments,
        ?SemanticProposal $proposal,
        McpAuthorityPhase $phase,
        ?stdClass $committedResult = null,
    ): EntitlementReadSet {
        if ($operation->version !== 1) {
            throw new OperationException(OperationFailure::NotConfigured);
        }
        $input = $this->inputs->validate($operation->id, (object) $arguments);
        if ($proposal !== null) {
            $target = $proposal->targets[0] ?? null;
            $frozen = $proposal->changes->arguments ?? null;
            if ($proposal->schemaVersion !== 1 || count($proposal->targets) !== 1 || $target->type !== 'form'
                || $target->id !== $input->form_id || $target->workspace_id !== $input->workspace_id
                || $target->revision !== $input->expected_revision || ! $frozen instanceof stdClass
                || JsonValue::canonical($frozen) !== JsonValue::canonical($input)) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
        }
        if ($committedResult !== null) {
            $committedResult = $this->validator->validate(
                $this->schemas->get($operation->id)->output,
                $committedResult,
                ErrorCode::InvalidOutput,
                ContractLimits::output(),
            );
            $recorded = $committedResult->data;
            if ($recorded->workspace_id !== $input->workspace_id || $recorded->form_id !== $input->form_id
                || $recorded->previous_revision !== $input->expected_revision
                || $recorded->idempotency_key !== $input->idempotency_key) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
        }
        $form = DB::table('forms')->where('id', $input->form_id)->where('workspace_id', $input->workspace_id)
            ->whereNull('deleted_at')->first(['id', 'workspace_id']);
        if ($form === null) {
            throw new OperationException(OperationFailure::NotFound);
        }

        return new EntitlementReadSet(EntitlementProfile::FormDefinition, [$form->workspace_id], [$form->id => $form->workspace_id]);
    }

    public function authorize(McpPolicyContext $credential, OperationContract $operation, array $arguments): McpOperationAuthorization
    {
        return $this->scope($credential, $operation, $arguments)->fresh(fn () => Workspace::withoutPersistentAttributeCache(fn () => User::withoutPersistentAttributeCache(
            fn () => $this->current($credential, $operation, $arguments),
        )));
    }

    public function lockAuthorization(McpPolicyContext $context, OperationContract $operation, array $arguments): void
    {
        $this->scope($context, $operation, $arguments)->lockWorkspacesAndRecheck();
    }

    public function lockRetainedAuthorization(
        McpCredentialContext $context,
        OperationContract $operation,
        SemanticProposal $proposal,
        stdClass $committedResult,
        McpOperationAuthorization $originalRequirements,
    ): void {
        $arguments = get_object_vars($proposal->changes->arguments);
        $this->scope($context, $operation, $arguments, $proposal, $committedResult)->lockWorkspacesAndRecheck();
        $this->authorizeRetained($context, $operation, $arguments, $proposal, $committedResult, $originalRequirements);
    }

    public function authorizeRetained(
        McpCredentialContext $context,
        OperationContract $operation,
        array $arguments,
        SemanticProposal $proposal,
        stdClass $committedResult,
        McpOperationAuthorization $originalRequirements,
    ): McpOperationAuthorization {
        return $this->scope($context, $operation, $arguments, $proposal, $committedResult)->fresh(function () use ($context, $operation, $arguments, $proposal, $originalRequirements): McpOperationAuthorization {
            $target = $originalRequirements->targets[0] ?? null;
            $selection = $proposal->fields[0] ?? null;
            if (count($originalRequirements->targets) !== 1 || count($proposal->fields) !== 1
                || $target?->formId !== $proposal->targets[0]->id
                || $target?->workspaceId !== $proposal->targets[0]->workspace_id
                || $selection?->form_id !== $target->formId || $selection->field_ids !== $target->fieldIds
                || $target->collectionKind !== null || $target->collectionIds !== []) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            $input = $this->inputs->validate($operation->id, (object) $arguments);
            $form = $this->target($context, $operation->id, $input);
            $this->assertDisclosable($form, $target->fieldIds);

            // A receipt keeps its original fields, not the dependencies of replaying an old edit.
            return new McpOperationAuthorization(
                [McpAuthorizationTarget::form($form, $target->fieldIds)],
                additionalGrants: [Grant::JobsRead],
            );
        });
    }

    private function current(McpPolicyContext $credential, OperationContract $operation, array $arguments): McpOperationAuthorization
    {
        $input = $this->inputs->validate($operation->id, (object) $arguments);
        $form = $this->target($credential, $operation->id, $input);
        $ids = $this->references->resolve($form, $operation->id, $input);
        $fields = $this->assertDisclosable($form, $ids);

        return new McpOperationAuthorization(
            [McpAuthorizationTarget::form($form, $ids)],
            requiresApproval: $this->risk($operation->id, $input, $fields, $ids),
            additionalGrants: [Grant::JobsRead],
        );
    }

    private function target(McpPolicyContext $credential, string $operation, stdClass $input): Form
    {
        $form = Form::query()->whereKey($input->form_id)->where('workspace_id', $input->workspace_id)->first();
        if ($form === null || Gate::forUser($credential->actor())->denies('update', $form)) {
            throw new McpOAuthException('access_denied', 403);
        }
        if ($this->inputs->needsWholeForm($operation, $input)) {
            $this->assertWholeForm($credential, $form);
        }

        return $form;
    }

    private function assertDisclosable(Form $form, array $ids): array
    {
        $fields = $this->references->fields($form);
        foreach ($ids as $id) {
            if (isset($fields[$id]) && FieldDefinition::fromStored($fields[$id])->secret) {
                throw new McpOAuthException('access_denied', 403);
            }
        }

        return $fields;
    }

    private function scope(
        McpPolicyContext $context,
        OperationContract $operation,
        array $arguments,
        ?SemanticProposal $proposal = null,
        ?stdClass $result = null,
    ): NativeEntitlementScope {
        $scope = $this->roots->active($this->entitlementReadSet(
            $operation,
            $arguments,
            $proposal,
            $proposal === null ? McpAuthorityPhase::Admission : McpAuthorityPhase::Result,
            $result,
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

    public function assertWholeForm(McpPolicyContext $credential, Form $form): void
    {
        foreach ($credential->grants()->selection()['workspaces'] as $workspace) {
            if ($workspace['workspace_id'] !== (int) $form->workspace_id) {
                continue;
            }
            if ($workspace['forms'] === null) {
                return;
            }
            foreach ($workspace['forms'] as $selection) {
                if ($selection['form_id'] === (int) $form->id && $selection['field_ids'] === null) {
                    return;
                }
            }
        }
        throw new McpOAuthException('insufficient_scope', 403);
    }

    private function risk(string $operation, stdClass $arguments, array $fields, array $references): bool
    {
        if ($this->hasActiveContent($arguments)) {
            return true;
        }
        if ($operation === 'forms.logic.draft') {
            if (isset($arguments->logic)
                && $this->hasActiveContent(AuthoringLogicAssignment::derivedTexts($arguments->logic, $fields))) {
                return true;
            }
            foreach ($arguments->logic->actions ?? [] as $action) {
                if (in_array($action->kind, ['skip-to-page', 'set-value'], true)) {
                    return true;
                }
            }
            foreach ($arguments->field_ids as $id) {
                if (array_intersect($fields[$id]['logic']['actions'] ?? [], ['skip-to-page', 'set-value']) !== []
                    || $this->hasActiveContent($fields[$id]['logic'] ?? null)) {
                    return true;
                }
            }
        }
        $replacesOptions = false;
        foreach ($arguments->changes ?? [] as $change) {
            if ($operation === 'forms.fields.draft' && ($change->kind ?? null) === 'update'
                && isset($change->patch->options)) {
                $replacesOptions = true;
                if ($this->hasActiveContent($fields[$change->field_id]['select']['options'] ?? null)) {
                    return true;
                }
            }
            // This label may operate an existing URL even though the URL is unchanged.
            if (($change->setting ?? null) === 'set_success_page.success_cta_text') {
                return true;
            }
        }
        if ($replacesOptions) {
            foreach ($references as $id) {
                if (array_intersect($fields[$id]['logic']['actions'] ?? [], ['skip-to-page', 'set-value']) !== []
                    || $this->hasActiveContent($fields[$id]['logic'] ?? null)) {
                    return true;
                }
            }
        }

        return false;
    }

    private function hasActiveContent(mixed $value): bool
    {
        if (is_string($value)) {
            return preg_match('/(?:[a-z][a-z0-9+.-]*:|<\s*[a-z!]|]\s*\()/i', $value) === 1;
        }
        if ($value instanceof stdClass || is_array($value)) {
            foreach ($value as $child) {
                if ($this->hasActiveContent($child)) {
                    return true;
                }
            }
        }

        return false;
    }
}
