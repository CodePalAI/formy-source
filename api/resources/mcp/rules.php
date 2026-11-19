<?php

$formSources = ['api/app/Policies/FormPolicy.php', 'api/app/Service/Plans/PlanPolicy.php'];
$workspaceSources = ['api/app/Policies/WorkspacePolicy.php', 'api/app/Models/Workspace.php', 'api/app/Service/Plans/PlanPolicy.php'];

return [
    'context' => [
        'role' => 'Authenticated canonical customer; no staff impersonation or local actor bypass.',
        'object' => 'Only current connection and explicitly granted memberships. Resolve workspace ambiguity explicitly.',
        'entitlements' => 'MCP transport on every plan. Resolve actual feature/usage/deployment limits with PlanPolicy; do not reuse the PAT paywall.',
        'sources' => ['api/app/Service/Auth/CurrentActor.php', 'api/app/Http/Controllers/Auth/UserController.php', 'api/app/Service/Plans/PlanPolicy.php', 'api/config/sanctum-routes.php'],
    ],
    'form.read' => [
        'role' => 'FormPolicy view/viewAny; readonly workspace members may read within grants.',
        'object' => 'Server-loaded form and owning workspace membership; index also checks ownsWorkspace. Never infer respondent access.',
        'entitlements' => 'Existing visibility/deployment/plan restrictions; read projections exclude form passwords and integration secrets.',
        'sources' => $formSources,
    ],
    'form.collection.read' => [
        'role' => 'FormPolicy viewAny, current ownsWorkspace membership and FormPolicy view for every server-resolved result/peek form; readonly members retain metadata reads.',
        'object' => 'A read-only form_collection target binds a real selected workspace and exact server-frozen result/peek IDs. Require forms.metadata.read and its token scope within that workspace, intersect explicit consent form IDs before filtering/counting/ordering/pagination, and check each returned/peek form against current tenant, role and object bounds. Explicit forms:null may cover the workspace; missing authority never does. Empty resolved IDs are valid only within this authorized universe, with no synthetic anchor, ungranted-tenant success fallback or excluded-object count oracle. Stored empty consent form lists remain invalid. Do not relax allowsWorkspace with formId:null or grant create/import/move/destination authority.',
        'entitlements' => 'Preserve existing visibility/deployment/plan restrictions; bounded form metadata only, without respondent answers, passwords or provider secrets.',
        'sources' => [...$formSources, 'api/app/Policies/WorkspacePolicy.php', 'api/app/Models/Workspace.php', 'api/app/Http/Controllers/Forms/FormController.php'],
    ],
    'form.write' => [
        'role' => 'FormPolicy create/update/restore; writable member, never readonly.',
        'object' => 'Form belongs to granted workspace; creation/import requires explicit workspace-level create authority, not a grant limited to existing forms. Move requires independently granted source form and destination workspace. Membership alone does not expand connection bounds; bulk checks each form and intersects every effective subaction grant, including privacy, disclosure, publication and destructive effects. Import/bulk/undo cannot bypass specialized grants or browser-owned secrets.',
        'entitlements' => 'PlanPolicy field/feature/active-form limits, coercion warnings, publishing verification and deployment flags. Draft creation is not activation.',
        'sources' => [...$formSources, 'api/app/Http/Controllers/Forms/FormController.php', 'api/app/Http/Requests/UpdateFormRequest.php'],
    ],
    'form.history' => [
        'role' => 'FormVersionController checks form view/update and workspace/form binding.',
        'object' => 'Version must belong to the selected form; restore respects all current writers and plan rules. Intersect every effective subaction grant/classification, including forms.privacy.manage, forms.publish, notifications.configure and destructive grants when relevant. History restore is not an administrative/disclosure bypass; secret restoration remains browser-owned.',
        'entitlements' => 'Existing history currently uses PlanPolicy::assertCanViewAnalytics; do not silently remove that gate.',
        'sources' => [...$formSources, 'api/app/Http/Controllers/Forms/FormVersionController.php'],
    ],
    'submissions.read' => [
        'role' => 'Existing form/submission view policies plus separate delegated response-data and sensitive-field grants.',
        'object' => 'Submission belongs to granted form/workspace. Authorize historical/removed fields and partial/completed rows, including filter/count oracles.',
        'entitlements' => 'Preserve partial-submission, analytics/summary, file/PDF and external-file-link feature/deployment policies. No Zapier/Make sample fallback.',
        'sources' => [...$formSources, 'api/app/Policies/FormSubmissionPolicy.php', 'api/app/Http/Controllers/Forms/FormSubmissionController.php', 'api/app/Http/Controllers/Forms/FormStatsController.php'],
    ],
    'submissions.write' => [
        'role' => 'Writable form member; FormSubmissionPolicy update plus explicit delegated management/deletion grants.',
        'object' => 'Form-scoped submission and upload ownership; never fabricate signer identity, evidence or payment.',
        'entitlements' => 'Existing field validation, edit/provenance restrictions, quotas, retention and file access remain in force.',
        'sources' => [...$formSources, 'api/app/Policies/FormSubmissionPolicy.php', 'api/app/Http/Controllers/Forms/FormSubmissionController.php'],
    ],
    'workspace.read' => [
        'role' => 'WorkspacePolicy view/viewAny or ownsWorkspace as used by the source controller.',
        'object' => 'Current canonical user membership in every granted workspace; never return another tenant from a client-supplied ID.',
        'entitlements' => 'Preserve current limits and feature/deployment availability; navigation does not upgrade a plan.',
        'sources' => $workspaceSources,
    ],
    'workspace.navigation.read' => [
        'role' => 'WorkspacePolicy viewAny/view and current canonical membership for every selected result/peek workspace, including readonly members; no adminAction requirement for navigation.',
        'object' => 'A read-only workspace_navigation target freezes exact server-resolved result/peek workspace IDs from explicit consent entries carrying workspaces.read and its token scope, even when their forms are limited. An empty resolved page requires a nonempty explicitly granted workspaces.read universe; no account-level grant or token-scope-only substitute. Intersect eligible workspaces before filtering/counting/ordering/pagination and disclose no excluded-object counts. Return safe navigation metadata only; no whole-workspace form expansion, administration, creation/import/move rights, implicit destination grant or persisted active-tenant selection. Stored consent validation and general allowsWorkspace semantics remain unchanged.',
        'entitlements' => 'Preserve product limits and deployment availability; navigation does not upgrade a plan or underlying feature rights.',
        'sources' => [...$workspaceSources, 'api/app/Http/Controllers/WorkspaceController.php'],
    ],
    'workspace.write' => [
        'role' => 'WorkspacePolicy create/update, writable member; separately verify membership because update alone is insufficient for browser callers.',
        'object' => 'Server-loaded granted workspace and destination folders/forms; creator/account bounds for workspace creation.',
        'entitlements' => 'PlanPolicy workspace count and domain feature/usage limits; do not widen current controller semantics.',
        'sources' => [...$workspaceSources, 'api/app/Http/Controllers/WorkspaceController.php', 'api/app/Http/Controllers/Forms/FolderController.php'],
    ],
    'workspace.create' => [
        'role' => 'Account-scoped WorkspacePolicy create plus explicit workspaces.create administrative opt-in.',
        'object' => 'Canonical account is the target, not an inferred current workspace. Creating a workspace does not add it to this connection tenant grants; fresh explicit consent is needed to operate there.',
        'entitlements' => 'PlanPolicy account workspace limit and existing creation checks. MCP is available on all plans but does not bypass workspace quotas.',
        'sources' => [...$workspaceSources, 'api/app/Http/Controllers/WorkspaceController.php'],
    ],
    'workspace.admin' => [
        'role' => 'WorkspacePolicy adminAction/inviteUser/delete as appropriate; explicit administrative or destructive opt-in.',
        'object' => 'Membership, invite and related objects belong to granted workspace. Preserve last-admin/last-workspace invariants.',
        'entitlements' => 'Existing licensed seats, workspace limits, custom-domain/custom-SMTP/custom-code and external-file-link rules.',
        'sources' => [...$workspaceSources, 'api/app/Http/Controllers/WorkspaceUserController.php', 'api/app/Http/Controllers/Auth/UserInviteController.php', 'api/app/Http/Controllers/WorkspaceController.php'],
    ],
    'workspace.sso' => [
        'role' => 'Intended customer workspace administrator with stronger browser verification; not global staff SSO administration.',
        'object' => 'Workspace-scoped connection only; domains and credentials require trusted ownership/secret verification.',
        'entitlements' => 'OidcConnectionController currently returns sso_disabled (404). Classify the workflow without implementing or bypassing unavailable licensed code.',
        'sources' => [...$workspaceSources, 'api/app/Http/Controllers/Settings/OidcConnectionController.php'],
    ],
    'audit' => [
        'role' => 'WorkspaceActivityLogController adminAction and existing activity-log entitlement/rollout gate.',
        'object' => 'Customer-visible records of the granted workspace only; no admin/backoffice logs or unrestricted event payloads.',
        'entitlements' => 'Keep existing feature/flag gates, retention, redaction and bounded time windows; export adapter is not implemented.',
        'sources' => [...$workspaceSources, 'api/app/Http/Controllers/Audit/WorkspaceActivityLogController.php'],
    ],
    'contacts' => [
        'role' => 'Contact/ContactGroup controllers use workspace view for reads and update for writes; require actual membership and exclude readonly writes.',
        'object' => 'Contacts/groups and all selected recipients belong to the same granted workspace.',
        'entitlements' => 'Preserve import validation/deduplication and supported search/sort/filter limits; PII and export consent are separate from form metadata.',
        'sources' => [...$workspaceSources, 'api/app/Http/Controllers/ContactController.php', 'api/app/Http/Controllers/ContactGroupController.php'],
    ],
    'sending' => [
        'role' => 'BulkSendController workspace view/update plus per-form authorization and explicit sending grants.',
        'object' => 'Bound form, workspace, recipient selection and bulk-send ownership; independently verify every contact/group reference.',
        'entitlements' => 'PlanPolicy::assertCanUseBulkSend, eligible fill/sign form, recipient/routing constraints, invite/message/signing caps and schedule state.',
        'sources' => [...$workspaceSources, 'api/app/Http/Controllers/BulkSendController.php', 'api/app/Models/BulkSend.php'],
    ],
    'signing' => [
        'role' => 'Owner-side form view/update authority, explicit signing grants; not participant authority.',
        'object' => 'Step/chain/participant/submission belongs to the granted form; external signing requests separately validate workspace and fields.',
        'entitlements' => 'Existing signing/deployment/usage limits, routing and request state checks; actual signature and OTP remain human.',
        'sources' => [...$formSources, 'api/app/Http/Controllers/Forms/FormSigningStepController.php', 'api/app/Http/Controllers/Forms/SigningFlowManagementController.php', 'api/app/Http/Controllers/Integrations/External/CreateSigningRequestController.php'],
    ],
    'integration' => [
        'role' => 'FormPolicy::manageIntegrations and provider ownership; PAT manage-integrations reachability is not delegated MCP authority.',
        'object' => 'Integration belongs to granted form; provider account/destination ownership verified server-side; egress destinations approved.',
        'entitlements' => 'FormIntegrationGate, PlanPolicy, provider deployment flags, licensing and quotas; no credential material in projections.',
        'sources' => [...$formSources, 'api/app/Service/Forms/FormIntegrationGate.php', 'api/app/Http/Controllers/Forms/Integration/FormIntegrationsController.php', 'api/app/Policies/OAuthProviderPolicy.php'],
    ],
    'morning' => [
        'role' => 'MorningConnectionPolicy workspace administrator plus finance/integration opt-ins.',
        'object' => 'Connection, form, issuance and document reference share the granted workspace; preserve immutable issuance snapshots.',
        'entitlements' => 'MorningAvailability deployment/account/plan gates for new effects, supported document/currency rules and provider state. Preserve guardStoredWorkspace access to existing history/disconnect when availability is off; setup requests have a separate member-only rule.',
        'sources' => ['api/app/Policies/Morning/MorningConnectionPolicy.php', 'api/app/Service/Morning/MorningAvailability.php', 'api/app/Http/Controllers/Morning/MorningIssuanceController.php', 'api/app/Service/Morning/MorningReconciler.php'],
    ],
    'templates' => [
        'role' => 'Public catalogue reads; authenticated customer create; update/delete only own templates under TemplatePolicy, never staff promotion.',
        'object' => 'Customer-owned template and source form membership; public catalogue publication is consequential.',
        'entitlements' => 'Preserve current template policy, validation and underlying form feature availability.',
        'sources' => ['api/app/Policies/TemplatePolicy.php', 'api/app/Http/Controllers/Forms/TemplateController.php'],
    ],
    'account' => [
        'role' => 'Current canonical user only; stronger reauthentication/MFA for security changes stays in browser.',
        'object' => 'Own profile, preferences, provider connections and account. No target-user or impersonation parameter.',
        'entitlements' => 'Existing account state, email verification and security checks; ordinary MCP access is independent of PAT eligibility.',
        'sources' => ['api/app/Http/Controllers/Auth/UserController.php', 'api/app/Http/Controllers/Settings/ProfileController.php', 'api/app/Http/Controllers/Email/EmailPreferencesController.php'],
    ],
    'credentials' => [
        'role' => 'Own credentials under PersonalAccessTokenPolicy; secret lifecycle requires trusted browser and existing verification.',
        'object' => 'Only current canonical user tokens/provider connections; metadata allowlist never includes token values.',
        'entitlements' => 'Preserve existing PAT eligibility/UI/deployment behavior and AccessTokenAbility allowlist; never apply that eligibility to MCP connection access.',
        'sources' => ['api/app/Policies/PersonalAccessTokenPolicy.php', 'api/app/Http/Controllers/Settings/TokenController.php', 'api/app/Http/Requests/CreateTokenRequest.php', 'client/components/users/settings/AccessTokenModal.vue', 'api/config/sanctum-routes.php'],
    ],
    'billing' => [
        'role' => 'Current customer/billable subscription owner, not merely another workspace member; explicit finance grant for changes.',
        'object' => 'Customer, subscription, transaction and invoice belong to the canonical billable owner; selected workspace is also authorized.',
        'entitlements' => 'SubscriptionController supported families/intervals, provider/deployment availability, license exclusions, seat counts, proration and current state.',
        'sources' => ['api/app/Http/Controllers/SubscriptionController.php', 'api/app/Service/Plans/PlanPolicy.php'],
    ],
    'jobs' => [
        'role' => 'Original operation domain permissions plus current actor/client/connection/grant checks on status, result, cancellation and reconciliation.',
        'object' => 'Tenant-bound operation, approval, artifact and job ownership; possessing an ID never authorizes access.',
        'entitlements' => 'Recheck current plan/quota and grants before protected phases; existing cache-only jobs need durable adapters, not false durability claims.',
        'sources' => ['api/app/Jobs/Form/ExportFormSubmissionsJob.php', 'api/app/Jobs/Form/BulkReplaceFormTextJob.php', 'api/app/Http/Controllers/Forms/FormBulkTextReplaceController.php'],
    ],
    'respondent' => [
        'role' => 'Actual respondent or signer with their own browser authority and consent; never owner-authorized impersonation.',
        'object' => 'Existing protected-form/token-bound participant rules, CAPTCHA, form password, OTP and payment requirements remain intact.',
        'entitlements' => 'Form availability, submission/signature/message caps and provider/deployment gates; a preview must not create real responses.',
        'sources' => ['api/app/Policies/FormPolicy.php', 'api/app/Http/Controllers/Forms/PublicFormController.php', 'api/app/Http/Controllers/Forms/ParticipantSigningController.php'],
    ],
    'excluded' => [
        'role' => 'Not a delegated customer operation.',
        'object' => 'No tool or application grant can authorize these inventoried infrastructure/staff/protocol surfaces.',
        'entitlements' => 'No MCP implementation; do not expose by route discovery or turn exclusions into paid features.',
        'sources' => ['api/routes/api.php', 'api/routes/api-external.php', 'api/routes/api-mvp.php'],
    ],
];
