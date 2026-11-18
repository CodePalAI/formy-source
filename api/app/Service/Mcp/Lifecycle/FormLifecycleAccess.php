<?php

namespace App\Service\Mcp\Lifecycle;

use App\Models\Forms\Form;
use App\Models\Workspace;
use App\Service\Mcp\Auth\McpCredentialContext;
use App\Service\Mcp\Auth\McpEntitlementLifecycleLocks;
use App\Service\Mcp\Auth\McpOAuthException;
use App\Service\Mcp\Auth\McpOperationAuthorization;
use App\Service\Mcp\Auth\McpPolicyContext;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Contracts\OperationRegistry;
use App\Service\Mcp\Operations\OperationException;
use App\Service\Mcp\Operations\OperationFailure;
use App\Service\Mcp\Operations\SemanticProposal;
use App\Service\Mcp\Projections\StoredDefinitions;
use App\Service\Mcp\Schemas\FormsLifecycle\TrashSchemas;
use App\Service\Mcp\Schemas\FormsLifecycle\UnpublishSchemas;
use App\Service\Mcp\Schemas\Scalars;
use App\Service\Mcp\Schemas\SchemaValidator;
use App\Service\Plans\EntitlementProfile;
use App\Service\Plans\EntitlementReadSet;
use App\Service\Plans\NativeEntitlementRoots;
use App\Service\Plans\NativeEntitlementScope;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\Gate;
use stdClass;

final class FormLifecycleAccess
{
    public function trashReadSet(int $workspaceId, array $formIds): EntitlementReadSet
    {
        return $this->readSet($workspaceId, $formIds, true);
    }

    public function unpublishReadSet(int $workspaceId, array $formIds): EntitlementReadSet
    {
        return $this->readSet($workspaceId, $formIds, false);
    }

    public function metadataReadSet(int $workspaceId, array $formIds): EntitlementReadSet
    {
        return $this->readSet($workspaceId, $formIds, true);
    }

    public function assertFrozenTargets(stdClass $input, ?SemanticProposal $proposal): void
    {
        if ($proposal === null) {
            return;
        }
        if (count($input->targets) !== count($proposal->targets)) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        foreach ($input->targets as $index => $target) {
            $frozen = $proposal->targets[$index];
            if ($frozen->type !== 'form' || $frozen->workspace_id !== $input->workspace_id
                || $frozen->id !== $target->form_id || $frozen->revision !== $target->expected_revision) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
        }
        if (Form::withTrashed()->where('workspace_id', $input->workspace_id)
            ->whereKey(array_column($input->targets, 'form_id'))->count() !== count($input->targets)) {
            throw new OperationException(OperationFailure::NotFound);
        }
    }

    private function readSet(int $workspaceId, array $formIds, bool $includeTrashed): EntitlementReadSet
    {
        $forms = Form::query()->when($includeTrashed, fn ($query) => $query->withTrashed())
            ->where('workspace_id', $workspaceId)->whereKey($formIds)->orderBy('id')->pluck('workspace_id', 'id')->all();
        if (count($forms) !== count($formIds)) {
            throw new McpOAuthException('access_denied', 403);
        }

        return new EntitlementReadSet(EntitlementProfile::FormDefinition, [$workspaceId], $forms);
    }

    public function nativeScope(McpPolicyContext $context, EntitlementReadSet $readSet, ?SemanticProposal $proposal = null): NativeEntitlementScope
    {
        $scope = app(NativeEntitlementRoots::class)->active($readSet);
        $scope->assertUser($context->actor()->id);
        if ($scope->lifecycleBinding() !== McpEntitlementLifecycleLocks::identity($context)) {
            throw new OperationException(OperationFailure::InvalidState);
        }
        if ($proposal !== null) {
            if ($proposal->entitlementWitness === null) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            $scope->assertWitness($proposal->entitlementWitness);
        }

        return $scope;
    }

    public function assertRetainedTargets(SemanticProposal $proposal, McpOperationAuthorization $requirements): void
    {
        if (count($proposal->targets) !== count($requirements->targets)
            || count($proposal->targets) !== count($proposal->fields)) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        $targets = array_column($proposal->targets, null, 'id');
        $fields = array_column($proposal->fields, 'field_ids', 'form_id');
        if (count($targets) !== count($proposal->targets) || count($fields) !== count($proposal->fields)) {
            throw new OperationException(OperationFailure::StaleProposal);
        }
        foreach ($requirements->targets as $required) {
            $target = $targets[$required->formId] ?? null;
            if ($target === null || ! isset($fields[$required->formId])) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            if ($required->workspaceId !== $target->workspace_id || $required->formId !== $target->id
                || $required->collectionKind !== null || $required->collectionIds !== []
                || $required->fieldIds !== $fields[$target->id]) {
                throw new OperationException(OperationFailure::StaleProposal);
            }
            unset($targets[$target->id]);
        }
    }

    public function canDiscoverTrash(McpCredentialContext $context): bool
    {
        return $this->canDiscover($context, TrashSchemas::OPERATION, 'delete', true);
    }

    public function canDiscoverUnpublish(McpCredentialContext $context): bool
    {
        return $this->canDiscover($context, UnpublishSchemas::OPERATION, 'update', false);
    }

    private function canDiscover(McpCredentialContext $context, string $operation, string $ability, bool $includeTrashed): bool
    {
        $authorization = OperationRegistry::application()->get($operation)->authorization;
        $required = array_map(fn (Grant $grant) => $grant->value, [
            ...$authorization->grants, ...$authorization->disclosureGrants, Grant::JobsRead,
        ]);
        if (array_diff($required, $context->scopeCeiling()) !== []) {
            return false;
        }
        $actor = $context->actor();
        $actor->unsetRelation('workspaces');
        foreach ($context->grants()->selection()['workspaces'] as $entry) {
            if (array_diff($required, $entry['grants']) !== []) {
                continue;
            }
            $ids = $entry['forms'] === null ? null : array_column(array_filter(
                $entry['forms'],
                fn (array $form) => $form['field_ids'] === null,
            ), 'form_id');
            if ($ids === []) {
                continue;
            }
            $workspace = Workspace::query()->whereKey($entry['workspace_id'])
                ->whereHas('users', fn ($query) => $query->whereKey($actor->id))->first(['id']);
            if ($workspace === null || Gate::forUser($actor)->denies('view', $workspace)) {
                continue;
            }
            $form = Form::query()->where('workspace_id', $workspace->id)
                ->when($ids !== null, fn ($query) => $query->whereKey($ids))
                ->when($includeTrashed, fn ($query) => $query->withTrashed()
                    ->where(fn ($query) => $query->whereNull('deleted_at')->orWhere('creator_id', $actor->id)))
                ->orderBy('id')->first(['id', 'workspace_id']);
            if ($form !== null) {
                $form->setRelation('workspace', $workspace);
                if (Gate::forUser($actor)->allows($ability, $form)) {
                    return true;
                }
            }
        }

        return false;
    }

    /** Current authority only: no revision, availability, or dependency preconditions. */
    public function authorize(McpPolicyContext $context, int $workspaceId, array $formIds): Collection
    {
        return $this->authorizeForms($context, $workspaceId, $formIds, 'delete', true);
    }

    public function authorizeUnpublish(McpPolicyContext $context, int $workspaceId, array $formIds): Collection
    {
        return $this->authorizeForms($context, $workspaceId, $formIds, 'update', false);
    }

    private function authorizeForms(McpPolicyContext $context, int $workspaceId, array $formIds, string $ability, bool $includeTrashed): Collection
    {
        $actor = $context->actor();
        $actor->unsetRelation('workspaces');
        $workspace = Workspace::query()->find($workspaceId);
        if ($workspace === null || Gate::forUser($actor)->denies('view', $workspace)) {
            throw new McpOAuthException('access_denied', 403);
        }
        $forms = Form::query()->when($includeTrashed, fn ($query) => $query->withTrashed())
            ->where('workspace_id', $workspaceId)->whereKey($formIds)->orderBy('id')->get();
        if ($forms->count() !== count($formIds)) {
            throw new McpOAuthException('access_denied', 403);
        }
        foreach ($forms as $form) {
            $form->setRelation('workspace', $workspace);
            if (Gate::forUser($actor)->denies($ability, $form) || ! $this->wholeForm($context, $form)) {
                throw new McpOAuthException('access_denied', 403);
            }
        }

        return $forms;
    }

    /** @return list<string> Entire current/historical schema, never a read projection that omits secrets. */
    public function fieldScope(Form $form): array
    {
        $definitions = array_replace(
            StoredDefinitions::index($form->removed_properties ?? []),
            StoredDefinitions::index($form->properties ?? []),
        );
        $ids = [];
        foreach ($definitions as $definition) {
            $id = $definition['id'];
            $this->unlocked($definition);
            $ids[] = $id;
            if (($definition['type'] ?? null) !== 'repeater') {
                continue;
            }
            foreach (StoredDefinitions::repeater($definition, null)['fields'] as $child) {
                $this->unlocked($child);
                $ids[] = $id.'::'.$child['id'];
            }
        }
        foreach ($ids as $id) {
            (new SchemaValidator())->validate(Scalars::field(), $id);
        }
        sort($ids, SORT_STRING);

        return $ids;
    }

    private function wholeForm(McpPolicyContext $context, Form $form): bool
    {
        foreach ($context->grants()->selection()['workspaces'] as $workspace) {
            if ($workspace['workspace_id'] !== $form->workspace_id) {
                continue;
            }
            if ($workspace['forms'] === null) {
                return true;
            }
            foreach ($workspace['forms'] as $selected) {
                if ($selected['form_id'] === $form->id && $selected['field_ids'] === null) {
                    return true;
                }
            }
        }

        return false;
    }

    private function unlocked(array $field): void
    {
        if (! empty($field['ai_locked'])) {
            throw new OperationException(OperationFailure::Forbidden);
        }
    }
}
