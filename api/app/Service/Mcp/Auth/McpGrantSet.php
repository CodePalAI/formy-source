<?php

namespace App\Service\Mcp\Auth;

use App\Models\Forms\Form;
use App\Models\User;
use App\Models\UserWorkspace;
use App\Service\Auth\AuthorizationRevision;
use App\Service\Mcp\Contracts\Grant;
use App\Service\Mcp\Schemas\Scalars;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;

final readonly class McpGrantSet
{
    private function __construct(private array $selection, private array $memberships)
    {
    }

    public static function select(User $actor, array $selection, array $requestedScopes): self
    {
        $selection = self::validateSelection($selection);
        $memberships = [];
        foreach ($selection['workspaces'] as $workspace) {
            $membership = UserWorkspace::query()->where('user_id', $actor->id)
                ->where('workspace_id', $workspace['workspace_id'])->first();
            if (! $membership || ! AuthorizationRevision::valid($membership->authorization_revision)) {
                throw new McpOAuthException('access_denied', 403);
            }
            foreach ($workspace['forms'] ?? [] as $form) {
                if (! Form::query()->whereKey($form['form_id'])->where('workspace_id', $workspace['workspace_id'])->exists()) {
                    throw new McpOAuthException('access_denied', 403);
                }
            }
            $memberships[] = [
                'workspace_id' => (int) $workspace['workspace_id'],
                'membership_id' => (int) $membership->id,
                'authorization_revision' => $membership->authorization_revision,
                'role' => $membership->role,
                'updated_at' => $membership->updated_at?->format('Y-m-d H:i:s.u'),
            ];
        }
        $grants = new self($selection, $memberships);
        if (array_diff($grants->scopes(), $requestedScopes) !== []) {
            throw new McpOAuthException('invalid_scope');
        }

        return $grants;
    }

    public static function restore(array $stored): self
    {
        if (array_keys($stored) !== ['selection', 'memberships'] || ! is_array($stored['selection'])
            || ! is_array($stored['memberships']) || ! array_is_list($stored['memberships'])) {
            throw new McpOAuthException('invalid_grant');
        }
        $selection = self::validateSelection($stored['selection']);
        if (count($selection['workspaces']) !== count($stored['memberships'])) {
            throw new McpOAuthException('invalid_grant');
        }

        return new self($selection, $stored['memberships']);
    }

    public function assertCurrentMemberships(User $actor): void
    {
        foreach ($this->memberships as $index => $snapshot) {
            $workspaceId = $this->selection['workspaces'][$index]['workspace_id'];
            $membership = UserWorkspace::query()->where('user_id', $actor->id)
                ->where('workspace_id', $workspaceId)->first();
            if (! $membership || ($snapshot['workspace_id'] ?? null) !== $workspaceId
                || ($snapshot['membership_id'] ?? null) !== (int) $membership->id
                || ! AuthorizationRevision::valid($membership->authorization_revision)
                || ($snapshot['authorization_revision'] ?? null) !== $membership->authorization_revision
                || ($snapshot['role'] ?? null) !== $membership->role
                || ($snapshot['updated_at'] ?? null) !== $membership->updated_at?->format('Y-m-d H:i:s.u')) {
                throw new McpOAuthException('invalid_grant');
            }
        }
    }

    public function scopes(): array
    {
        $scopes = ['mcp:use', ...$this->selection['account_grants']];
        foreach ($this->selection['workspaces'] as $workspace) {
            $scopes = [...$scopes, ...$workspace['grants']];
        }
        $scopes = array_values(array_unique($scopes));
        sort($scopes);

        return $scopes;
    }

    public function selection(): array
    {
        return $this->selection;
    }

    public function snapshot(): array
    {
        return ['selection' => $this->selection, 'memberships' => $this->memberships];
    }

    public function hash(): string
    {
        return hash('sha256', json_encode($this->snapshot(), JSON_THROW_ON_ERROR));
    }

    public function allowsAccount(Grant $grant): bool
    {
        return in_array($grant->value, $this->selection['account_grants'], true);
    }

    public function allowsWorkspace(Grant $grant, int $workspaceId, ?int $formId = null, array $fieldIds = []): bool
    {
        foreach ($this->selection['workspaces'] as $workspace) {
            if ($workspace['workspace_id'] !== $workspaceId || ! in_array($grant->value, $workspace['grants'], true)) {
                continue;
            }
            if ($workspace['forms'] === null) {
                return true;
            }
            // Form-limited consent is never authority over the workspace itself.
            if ($formId === null) {
                return false;
            }
            foreach ($workspace['forms'] as $form) {
                if ($form['form_id'] === $formId) {
                    return $form['field_ids'] === null || array_diff($fieldIds, $form['field_ids']) === [];
                }
            }
        }

        return false;
    }

    /** Metadata collection permission, never authority over the workspace itself. */
    public function allowsFormCollection(int $workspaceId, array $formIds): bool
    {
        if (! array_is_list($formIds)) {
            return false;
        }
        foreach ($this->selection['workspaces'] as $workspace) {
            if ($workspace['workspace_id'] !== $workspaceId
                || ! in_array(Grant::FormsRead->value, $workspace['grants'], true)) {
                continue;
            }
            foreach ($formIds as $formId) {
                if (! is_int($formId) || $formId < 1 || ! $this->allowsWorkspace(Grant::FormsRead, $workspaceId, $formId)) {
                    return false;
                }
            }

            return true;
        }

        return false;
    }

    /** @return list<int> Explicit navigation universe, independent of form breadth. */
    public function workspaceNavigationIds(): array
    {
        $ids = [];
        foreach ($this->selection['workspaces'] as $workspace) {
            if (in_array(Grant::WorkspacesRead->value, $workspace['grants'], true)) {
                $ids[] = $workspace['workspace_id'];
            }
        }

        return $ids;
    }

    public function isSubsetOf(self $previous): bool
    {
        if (array_diff($this->selection['account_grants'], $previous->selection['account_grants'])) {
            return false;
        }
        foreach ($this->selection['workspaces'] as $workspace) {
            $old = collect($previous->selection['workspaces'])->firstWhere('workspace_id', $workspace['workspace_id']);
            if (! $old || array_diff($workspace['grants'], $old['grants'])) {
                return false;
            }
            if ($old['forms'] === null) {
                continue;
            }
            if ($workspace['forms'] === null) {
                return false;
            }
            foreach ($workspace['forms'] as $form) {
                $oldForm = collect($old['forms'])->firstWhere('form_id', $form['form_id']);
                if (! $oldForm || ($oldForm['field_ids'] !== null
                    && ($form['field_ids'] === null || array_diff($form['field_ids'], $oldForm['field_ids'])))) {
                    return false;
                }
            }
        }

        return true;
    }

    /**
     * An empty list is an explicit "nothing", never a wildcard: no grants in a
     * workspace, no forms in it, or no fields of a form. The consent page sends
     * one for whatever the owner left unselected, so refusing it refused the
     * whole consent (2026-10-17). Only null widens, and only where chosen.
     */
    private static function validateSelection(array $selection): array
    {
        $config = app(McpOAuthConfig::class);
        $grantLimit = count(Grant::cases());
        $validator = Validator::make(['authority' => $selection], [
            'authority' => 'required|array:account_grants,workspaces',
            'authority.account_grants' => 'present|array|max:'.$grantLimit,
            'authority.account_grants.*' => ['required', 'string', 'distinct:strict', Rule::enum(Grant::class)],
            'authority.workspaces' => 'present|array|max:'.$config->limit('max_workspaces', 100),
            'authority.workspaces.*' => 'required|array:workspace_id,grants,forms',
            'authority.workspaces.*.workspace_id' => 'required|integer|min:1|distinct:strict',
            'authority.workspaces.*.grants' => 'present|array|max:'.$grantLimit,
            'authority.workspaces.*.grants.*' => ['required', 'string', Rule::enum(Grant::class)],
            'authority.workspaces.*.forms' => 'present|nullable|array|max:'.$config->limit('max_forms_per_workspace', 1000),
            'authority.workspaces.*.forms.*' => 'required|array:form_id,field_ids',
            'authority.workspaces.*.forms.*.form_id' => 'required|integer|min:1',
            'authority.workspaces.*.forms.*.field_ids' => 'present|nullable|array|max:'.$config->limit('max_fields_per_form', 1000),
            'authority.workspaces.*.forms.*.field_ids.*' => ['required', 'string', 'max:'.Scalars::field()->constraints['maxLength'], 'regex:/^[a-zA-Z0-9_.:-]+$/D'],
        ]);
        if ($validator->fails() || ! array_is_list($selection['account_grants'] ?? [])
            || ! array_is_list($selection['workspaces'] ?? [])) {
            throw new McpOAuthException('invalid_scope');
        }
        $selection = $validator->validated()['authority'];
        foreach ($selection['workspaces'] as &$workspace) {
            $workspace['workspace_id'] = (int) $workspace['workspace_id'];
            if (! array_is_list($workspace['grants']) || count(array_unique($workspace['grants'])) !== count($workspace['grants'])
                || ($workspace['forms'] !== null && ! array_is_list($workspace['forms']))) {
                throw new McpOAuthException('invalid_scope');
            }
            $formIds = [];
            foreach ($workspace['forms'] ?? [] as $index => $form) {
                $id = (int) $form['form_id'];
                if (in_array($id, $formIds, true) || ($form['field_ids'] !== null
                    && (! array_is_list($form['field_ids']) || count(array_unique($form['field_ids'])) !== count($form['field_ids'])))) {
                    throw new McpOAuthException('invalid_scope');
                }
                $formIds[] = $id;
                $workspace['forms'][$index]['form_id'] = $id;
            }
        }
        unset($workspace);

        return $selection;
    }
}
