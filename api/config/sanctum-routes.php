<?php

use App\Enums\AccessTokenAbility;

/*
|--------------------------------------------------------------------------
| Sanctum PAT route => required ability contract
|--------------------------------------------------------------------------
|
| `AuthenticateWithJwtOrSanctum` consults this map ONLY for requests that
| authenticated via the Sanctum guard (personal access tokens). JWT/browser
| session requests never look at this file — they are unaffected by any
| change here.
|
| Fail-closed by construction:
|   - A route name absent from this map is unreachable to a PAT — the
|     middleware throws `NotFoundHttpException` (404), so a token can't even
|     detect the route exists.
|   - A route name present here requires the token to satisfy the ability
|     requirement listed for it. A requirement is one of:
|       - a single ability string (e.g. `AccessTokenAbility::FormsRead->value`)
|       - a plain array of ability strings, meaning ALL are required (implicit
|         AND — kept for backward compatibility with the original shape)
|       - `['all' => [...]]`, the explicit form of the same AND semantics,
|         used when a route's controller chains more than one `authorize()`
|         check that itself inspects the token (e.g.
|         `open.workspaces.forms.trashed` requires both a workspace view
|         check and a form view check)
|       - `['any' => [...]]`, meaning ANY ONE of the listed abilities is
|         sufficient (OR semantics), used when the underlying policy itself
|         accepts more than one ability for the same action (e.g.
|         `open.forms.show`, whose `FormPolicy@view` allows `forms-read` OR
|         `manage-integrations`)
|     Missing a required ability raises Sanctum's `MissingAbilityException`,
|     which Laravel renders as a 403. This normalization is implemented once,
|     in `AuthenticateWithJwtOrSanctum::normalizeAbilityRequirement()`, and
|     reused by the test suite so the contract can never silently drift from
|     the runtime behavior. A malformed or empty requirement (wrong types,
|     both `any` and `all` present, an empty ability list, etc.) is fail-closed
|     — it can never be satisfied, never accidentally allowed.
|
| Every ability string used above MUST be an `AccessTokenAbility` case
| (enforced by `SanctumRouteAbilityContractTest`), so a typo fails loudly
| instead of silently granting/blocking access.
|
| Deliberately conservative: only routes whose controllers already gate on
| one of the wired abilities (`forms-read`, `forms-write`,
| `manage-integrations`, `workspaces-read`, `workspaces-write`) are mapped.
| The following categories are intentionally left OFF this list — for a PAT
| they 404 rather than execute — until dedicated scopes exist or the
| operation is judged too destructive for a bearer token:
|   - All submission routes (index/update/export/destroy) — no dedicated
|     submission scope exists yet, so even a read is excluded.
|   - `open.forms.destroy` / `open.forms.force-delete` — permanent data loss.
|   - `open.workspaces.delete` — cascades to every form/submission/Morning
|     issuance row in the workspace.
|   - `open.workspaces.leave` and every member/invite *mutation*
|     (`users.add`, `users.remove`, `users.update-role`,
|     `invites.resend`, `invites.cancel`) — membership changes are left to
|     interactive/browser auth for now.
| `workspace-users-read` / `workspace-users-write` exist on
| `AccessTokenAbility` but are not yet consumed by any policy, so they are
| not used here — the member/invite *read* endpoints kept below are gated
| by the broader `workspaces-read` / `workspaces-write` abilities their
| controllers already check.
|
*/

return [
    'abilities' => [
        // Form CRUD
        'open.forms.index-all' => AccessTokenAbility::FormsRead->value,
        'open.forms.store' => AccessTokenAbility::FormsWrite->value,

        // `FormPolicy@view` allows EITHER ability — a token created purely to
        // manage an integration must still be able to look up the form it's
        // integrating with, without also carrying `forms-read`. Least
        // privilege for that workflow requires OR, not AND.
        'open.forms.show' => [
            'any' => [
                AccessTokenAbility::FormsRead->value,
                AccessTokenAbility::ManageIntegrations->value,
            ],
        ],
        'open.forms.update' => AccessTokenAbility::FormsWrite->value,

        // Trash lifecycle (slug-addressed soft-delete operations). Restore
        // only — force-delete and the top-level destroy stay off this list.
        'open.forms.restore' => AccessTokenAbility::FormsWrite->value,

        // Form Integrations — every action here is additionally gated by
        // `FormPolicy@manageIntegrations`, which independently re-checks the
        // `manage-integrations` ability on the token before authorizing.
        'open.forms.integrations.index' => AccessTokenAbility::ManageIntegrations->value,
        'open.forms.integrations.create' => AccessTokenAbility::ManageIntegrations->value,
        'open.forms.integrations.update' => AccessTokenAbility::ManageIntegrations->value,
        'open.forms.integrations.status' => AccessTokenAbility::ManageIntegrations->value,
        'open.forms.integrations.destroy' => AccessTokenAbility::ManageIntegrations->value,
        'open.forms.integrations.events' => AccessTokenAbility::ManageIntegrations->value,

        // Workspace CRUD
        'open.workspaces.index' => AccessTokenAbility::WorkspacesRead->value,
        'open.workspaces.create' => AccessTokenAbility::WorkspacesWrite->value,
        'open.workspaces.update' => AccessTokenAbility::WorkspacesWrite->value,
        'open.workspaces.forms.index' => AccessTokenAbility::FormsRead->value,

        // Both `WorkspacePolicy@view` (workspaces-read) and
        // `FormPolicy@viewAny` (forms-read) run for this endpoint, so both
        // abilities are required (explicit AND).
        'open.workspaces.forms.trashed' => [
            'all' => [
                AccessTokenAbility::WorkspacesRead->value,
                AccessTokenAbility::FormsRead->value,
            ],
        ],

        // Formy dashboard endpoints (mirrored from MVP surface).
        'open.dashboard.forms.index' => AccessTokenAbility::FormsRead->value,
        'open.dashboard.forms.visibility' => AccessTokenAbility::FormsWrite->value,
        'open.dashboard.forms.rename' => AccessTokenAbility::FormsWrite->value,

        // Workspace member / invite reads only. `listUsers` is gated by
        // `WorkspacePolicy@view` (workspaces-read); `listInvites` is gated by
        // `WorkspacePolicy@adminAction` (workspaces-write + admin role).
        'open.workspaces.users.index' => AccessTokenAbility::WorkspacesRead->value,
        'open.workspaces.invites.index' => AccessTokenAbility::WorkspacesWrite->value,
    ],
];
