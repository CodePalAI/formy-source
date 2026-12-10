# Patch policy

Formy is a narrow, named set of modifications layered on an immutable pinned OpnForm tree. This file is the **single source of truth** for which upstream files Formy may edit in place. Any change to a file not listed here must either:

1. Be reverted, or
2. Add a new entry here with a short rationale, reviewed before merge.

`scripts/check-patches.sh` enforces this in CI and in `scripts/preflight.sh`, which runs CI's guardrails locally before a push to `main`. When it finds unlisted edits, the pre-push hook and `preflight.sh --push` run `scripts/auto-allowlist-patches.sh`. That script drafts an entry here and commits it, for curation into a named seam later.

## Seams (allowlist)

### Seam: Non-blocking AI provenance and editorial assistance

- `api/app/Jobs/Template/GenerateTemplateJob.php`, `api/app/Console/Commands/GenerateTemplate.php`, and `api/app/Service/AI/Prompts/Template/GenerateTemplateMetadataPrompt.php` - record known AI provenance, avoid private related-template links, and remove invented-superiority/SEO-first prompt requirements while preserving publication behavior.
- `client/components/open/forms/components/templates/FormTemplateModal.vue`, `client/i18n/lang/en.json`, and `client/i18n/lang/he.json` - non-blocking fact-check reminders without a mandatory approval field.
- `README.md` and `docs/docs.json` - document advisory tooling, remaining editorial duties and external verification.

The additive provenance migration, read-only inventory command and regressions
are Formy-owned. No new editorial release or publication blocker is introduced.
Translation and taxonomy maintenance retain their existing behavior. These tools do not
certify static/legacy content or change customer form privacy/indexing choices.

### Seam: Repo-owned template files are the template (2026-10-15)

- `api/app/Jobs/Template/GenerateTemplateJob.php` - a template owned by its file (`client/data/templates/content/<slug>.json` with `"origin": "formy"`) is scored for related templates by the file's taxonomy and listing; its row is never written and a new template never takes its slug.
- `api/app/Http/Controllers/HealthCheckController.php` - reports which template files the API reads (`template_content`) without changing the check's status.
- `api/app/Http/Requests/Templates/FormTemplateRequest.php` - a new or renamed template cannot take a slug a template file owns (the API would serve the file under it); a template keeps a slug it already has.
- `api/resources/lang/en/messages.php` and `api/resources/lang/he/messages.php` - `template.slug_owned_by_repo`, that slug error.
- `docker-compose.dev.yml` - mounts `docker/Dockerfile.api` for the test that holds its copy of the template files to the reader's path.

The reader, the translation and inventory commands and the regressions are
Formy-owned. The owned file is the template's only source; its `templates` row
keeps its `id` and its place in the list (`client/data/templates/README.md`).

### Seam: Truthful source attribution and search freshness

- `client/package.json` - explicit static-blog review inventory/check commands, independent of technical compilation and without manufactured approvals.
- `client/runtimeConfig.js` and `client/sitemap.js` - omit unknown modification dates instead of assigning build/filesystem or unrelated family dates.
- `client/pages/templates/[slug].vue` - remove the shared catalog-date fallback for individual template schema; describe official-source links without claiming unverified ongoing human fact-checking.

Static Formy-owned blog copy, alt text, freshness tooling, evidence checks and
regressions use new/upstream-independent paths. Static review checks are intentionally
optional; legacy human review remains outstanding. No content is bulk deindexed.

Each seam lists the upstream files it may modify. New files created by Formy under new paths (e.g. `api/app/Services/CurrentActor.php`) are implicitly allowed — the allowlist only governs **edits to files that existed in the pinned upstream commit**, which `scripts/check-patches.sh` reads from `UPSTREAM.md` rather than hard-coding.

### Seam: Israeli accessibility workflow and shared keyboard access

- `client/app.vue`, `client/layouts/default.vue`, `client/layouts/empty.vue`, `client/layouts/dashboard.vue`, `client/layouts/mvp-dashboard.vue`, and `client/pages/index.vue` - one shared skip-link entry and focusable main landmarks, preserving the homepage's existing layout delegation.
- `client/components/global/Navbar.vue`, `client/components/layouts/AppSidebar.vue`, and `client/components/layouts/BaseSidebar.vue` - named, focusable primary-navigation targets without duplicate landmarks.
- `client/css/app.css` and `client/css/tokens.css` - opaque two-pixel focus outlines and forced-colors support using the existing focus token.
- `client/components/forms/core/validation/HasError.vue` and `client/lib/forms/themes/input-wrapper.theme.js` - readable error text in light/dark themes, including focused fields; remove the inner color override that defeated the shared error style.
- `client/i18n/lang/he.json` and `client/i18n/lang/en.json` - matching bypass/navigation labels.
- `client/package.json` and `client/package-lock.json` - local axe/Playwright auditing alongside existing test tooling.
- `README.md` - document the workflow and distinguish evidence from legal compliance.
- `client/app.config.ts`, `client/components/pages/forms/show/FormBrandingFooter.vue`, `client/css/tour.css`, and `client/composables/useGuidedTour.js` - correct measured status-badge, dark-form footer and tour-progress contrast; remove synthetic popup semantics from the invisible welcome-tour placeholder.
- `client/composables/useAlert.js` - replace the known-bug note with the maintained Reka patch while retaining duplicate-error announcement exclusion.
- `.gitattributes` and `scripts/check-patches.sh` - preserve literal upstream whitespace in versioned dependency-patch context without relaxing checks for production source.
- `client/components/forms/useFormInput.js` and `client/composables/lib/vForm/Errors.js` - connect custom-slot help consistently and opt field controls into descendant-error lookup/clearing without changing exact-only callers.
- `client/test/unit/useFormInput.test.ts` - assert the explicit descendant-clearing option used by changed field controls.
- `client/components/forms/core/components/InputWrapper.vue`, `client/components/forms/core/components/InputHelp.vue`, `client/components/forms/core/CheckboxInput.vue`, and `client/components/forms/core/ToggleSwitchInput.vue` - preserve a single help target, native required semantics and one switch update per key.
- `client/components/forms/core/ScaleInput.vue`, `client/components/forms/core/OptionSelectorInput.vue`, `client/components/forms/core/FocusedSelectorInput.vue`, and `client/components/forms/heavy/RatingInput.vue` - direction-aware keyboard browsing, disabled-item skipping and stable selection.
- `client/components/forms/heavy/MaskInput.vue`, `client/components/forms/heavy/SignatureInput.vue`, `client/components/forms/heavy/components/CaptchaInput.vue`, `client/components/forms/heavy/components/HCaptchaV2.vue`, and `client/components/forms/heavy/components/RecaptchaV2.vue` - truthful empty/required state, named keyboard signature alternatives and announced verification recovery without bypassing verification.
- `client/lib/forms/themes/checkbox-input.theme.js`, `client/lib/forms/themes/phone-input.theme.js`, `client/lib/forms/themes/signature-input.theme.js`, `client/lib/forms/themes/text-area-input.theme.js`, `client/lib/forms/themes/text-input.theme.js`, and `client/lib/forms/themes/toggle-switch-input.theme.js` - measured readable default placeholder/helper colors.
- `client/components/layouts/FormSidebar.vue`, `client/components/global/NavigationList.vue`, and `client/components/global/SegmentedControl.vue` - dismissible mobile navigation without remounting drafts, native link activation, focused-only character shortcuts and RTL radio-group semantics for single-choice view controls.

The Copilot skill/prompt, audit scripts, accessibility adapters, evidence-based
Hebrew statement changes and regression tests use Formy-owned paths. Support
continues using the existing submission service and modal/field primitives;
no accessibility overlay, parallel validation engine or legal certification is added.

### Seam: MCP dependency and protocol qualification

- `api/composer.json` and `api/composer.lock` - add Laravel MCP and a Passport release compatible with the existing Google/Socialite dependency graph; explicitly disable Passport package auto-discovery.
- `api/config/app.php` - register the Formy provider that suppresses stock Passport OAuth routes before registering its package provider. Existing JWT/Sanctum guards and user traits stay unchanged.
- `README.md` - link the foundation's operator qualification record and outstanding production gates.

The provider, configuration, and test-only protocol fixtures use Formy-new paths.
This seam does not register production MCP/OAuth endpoints or application tools.

### Seam: MCP early HTTP and private error boundaries

- `api/app/Http/Kernel.php` - run the reserved-path boundary before request normalization, generic size errors and authentication; use the application empty-string middleware subclass.
- `api/app/Http/Middleware/TrimStrings.php` - retain exact OAuth credentials and tool text on reserved MCP paths.
- `api/app/Exceptions/Handler.php` - render fixed MCP errors before generic exception reporting, with reviewed safe-exception opt-in, late private-worker failure handling and additional non-flashable credentials.
- `api/config/logging.php` - apply reserved-request and scoped private-execution redaction to configured Monolog sinks, including handled service logs and shared diagnostic context.
- `api/config/sentry.php` - suppress structured MCP request logs through the SDK's supported before-send hook.
- `docs/docs.json` - link the operator boundary and ingress qualification documentation.

The application middleware does not prevent the framework's pre-Kernel JSON
allocation. Formy-owned Nginx locations provide the initial body ceiling;
safe telemetry and error responses contain no caller content or credentials.
These controls leave ordinary browser/REST normalization and uploads unchanged
and do not themselves expose an MCP endpoint.

### Seam: Dedicated MCP OAuth identity

- `api/config/auth.php` - add the separate MCP Passport guard and per-consent principal provider without changing the existing browser JWT, session, or Sanctum identity.

The issuer and consent implementation uses Formy-owned routes, models and
services. MCP credentials never become ordinary browser or PAT authority,
and issuer enablement remains separate from production resource exposure.

### Seam: PostgreSQL UTC deadline interpretation

- `api/config/database.php` - pin PostgreSQL sessions, including PostgreSQL-backed read-only connections, to the application's canonical UTC clock.
- `api/config/database.php` - bound connection waits (FORMY-REL-1): PostgreSQL connects time out after `DB_CONNECT_TIMEOUT` (5 s; libpq's default is 30 s), and the Redis connections after `REDIS_TIMEOUT` (2 s) with reads capped by `REDIS_READ_TIMEOUT` (10 s), instead of PHP's 60 s socket default. An unreachable database or Redis then fails a request in seconds and frees the PHP worker, so the health check answers inside the load balancer's 10 s.

Eloquent writes zone-less date values. A non-UTC database session must not
reinterpret those values when persisting authorization, approval or execution
deadlines in timestamp-with-time-zone columns. This connection setting does not
rewrite existing timestamps, extend authority or replace immutable bindings.

### Seam: Private native form safety and operator notification

- `api/app/Listeners/Forms/FormSpamCheckListener.php` - replace the queued full event/model with an after-commit, form-ID-only private job while preserving native security eligibility and current-form semantics.
- `api/app/Service/Forms/FormSpamService.php` - retain the actual production prompt through a protected analysis seam so qualification intercepts only the external transport, not native safety behavior.
- `docs/docs.json` - expose the concrete authoring and coordinated native-safety rollout documentation.

The dedicated jobs, privacy profiles, native alert intent/anti-replay table,
bounded local mail manager, maintenance command, and their tests use
Formy-owned paths. The existing Formy alert service and mailable preserve
admin-only blocking, current operator recipients and canonical mail reporting.
They do not create a second general email/broadcast engine. Queue visibility,
legacy payload quarantine, migration and worker rollout must be coordinated;
no delegated MCP authority is substituted for platform anti-abuse processing.

### Seam: Native blank-form creation context

- `api/app/Events/Models/FormCreated.php` - capture server-issued, serializable initialization context for the optional creation-effect decision without changing the one-`Form` constructor.

Ordinary native creation behavior is unchanged. The approved blank MCP
initialization profile suppresses only optional lifecycle journeys and
first-form marketing effects. Mandatory safety/audit processing remains
unchanged. (The upstream instance telemetry this seam also kept was removed on
2026-10-14; see "Seam: No upstream telemetry; Horizon for Formy admins only".)

### Seam: Shared form-definition revision persistence

- `api/app/Listeners/Billing/HandleSubscriptionCreated.php` - apply the server-owned branding intent under ordered workspace/form locks and the model revision fence, rather than an unfenced bulk definition update.
- `api/app/Listeners/Integration/FormIntegrationSpamCheckListener.php` - defer configuration checks until the outer definition transaction commits, including synchronous queue configurations.
- `api/database/migrations/2021_10_13_142022_create_users_workspaces_table.php` - backfill historical creator data without invoking a current Form model before its revision column exists.
- `api/database/migrations/2024_06_26_092038_add_border_radius_and_size_to_forms_table.php` - keep the historical presentation backfill independent of the current model fence.
- `api/database/migrations/2024_09_23_054851_add_description_to_form_properties.php` - transform historical stored definitions without current-model mutation hooks.
- `api/database/seeders/E2ETestSeeder.php` - delete seeded forms through individual model lifecycle operations rather than bypassing the definition fence.

Historical migrations must preserve their intended live/trashed selection,
stored values and timestamp semantics; malformed definitions must not become
empty data. These bootstrap-only paths do not provide a general revision bypass.
API, worker and browser revision callers require a coordinated release.

### Seam: Shared native draft-only unpublish

- `api/app/Http/Controllers/Forms/FormController.php` - delegate the existing bulk `draft` case to `FormLifecycleOperations::unpublish`, preserving partial failures, no-op counts and revision maps.

The Formy dashboard draft branch shares the same actual update Gate and
revision-locked visibility-only operation. Native publish branches, capacity,
paid-feature behavior, first-publication dates, history and children are
unchanged. The distinct approval-backed MCP consumer is bounded and atomic,
keeps native private safety/auditing, and remains unregistered with readiness
false pending exact renderer/runtime qualification.

### Seam: Live form parents for native integration topology

- `api/app/Models/Integration/FormIntegration.php` and `api/app/Models/Integration/FormZapierWebhook.php` - hold and recheck a live Form through normal/quiet creation and restoration; reject existing-model reparenting.
- `api/app/Http/Controllers/Forms/Integration/FormIntegrationsController.php` and `api/app/Http/Controllers/Forms/Integration/FormZapierWebhookController.php` - retain existing Gates while entering the ordered actor/workspace/live-form boundary; construct creation responses after committed callbacks.
- `api/app/Http/Controllers/Integrations/Make/WebhookController.php` and `api/app/Http/Controllers/Integrations/Zapier/IntegrationController.php` - pass the actual actor into the native subscription operation; HTTP payloads and token abilities do not change.
- `api/app/Listeners/Forms/FormIntegrationCreatedHandler.php` - enqueue created handlers only after the outer transaction commits, discarding rolled-back creation work.

Formy-owned application entrypoints use the same parent boundary for SMS, AI
notifications and automation subscription. Low-level model protection is a
persistence invariant, not authority or a universal raw-SQL fence. It does not
advance parent revisions for unrelated integration configuration, change
delivery payloads or introduce new credentials. Drain old web/worker binaries
before relying on this current-writer topology boundary.

### Seam: Native authorization history and commit-safe model audits

- `api/app/Events/Billing/SubscriptionCreated.php` and `api/app/Events/Billing/SubscriptionUpdated.php` - dispatch existing subscription events only after the outer native transaction commits; rolled-back entitlement changes must not release billing callbacks.
- `api/app/Models/License.php` - track existing native entitlement writes and defer User-cache invalidation until commit. License validation, status meanings, feature decisions and the Enterprise-code boundary are unchanged.
- `api/app/Models/User.php` - serialize genuine account-security mutations and native MFA changes through the existing actor mutex; advance a finite security revision; acquire the canonical deletion prefix before native cleanup callbacks. Preserve JWT and Sanctum identity behavior.
- `api/app/Models/UserWorkspace.php` and `api/app/Models/Workspace.php` - expose the native membership revision and advance it for actual admin succession, without adding delegated or staff authority.
- `api/app/Http/Controllers/WorkspaceUserController.php`, `api/app/Http/Controllers/WorkspaceController.php`, `api/app/Traits/EnsureUserHasWorkspace.php`, and `api/app/Jobs/Billing/RemoveWorkspaceGuests.php` - serialize native membership creation/change/removal in User-before-Workspace order and recheck existing gates and last-admin rules.
- `api/app/Http/Controllers/Auth/RegisterController.php`, `api/app/Service/WorkspaceInviteService.php`, and `api/app/Models/UserInvite.php` - create the canonical signup User before consuming an invitation; lock/recheck Workspace before Invite and defer billing dispatch until commit.
- `api/app/Http/Controllers/Auth/UserController.php` - return a conflict rather than successful account deletion when a native deleting callback cancels it.

The finite revision helper, migration, User-deletion service and MFA wrapper use
Formy-new paths. Password/email/verification/block and MFA configuration histories
fence old MCP consent even if their old values later return. Role reduction and
restoration advance the membership counter; remove/re-add changes the membership
identity. This is not universal interception of SQL or operator configuration.
Do not add Passport token traits to User.

The Formy-owned `AuditLogger::recordAfterCommit` is used by exactly the User,
Workspace, Form, FormIntegration and FormSubmission model observers. It captures
a bounded scalar snapshot, appends after the outer commit with ordered optional
actor/impersonator FK protection, and preserves private execution on delayed
failures. Existing synchronous `record()` callers are unchanged. These
best-effort audit records are not durable MCP consent or operation evidence.

### Seam: Native response revision boundary

- `api/app/Models/Forms/FormSubmission.php`, `api/app/Jobs/Form/StoreFormSubmissionJob.php`, `api/app/Service/Forms/FormSubmissionProcessor.php`, and `api/app/Http/Requests/AnswerFormRequest.php` - persist separate semantic response revisions, require original native intents and share answer validation without repurposing signing passes or rewriting untouched JSON.
- `api/app/Http/Controllers/Forms/FormSubmissionController.php`, `api/app/Http/Controllers/Forms/PublicFormController.php`, `api/app/Http/Resources/FormSubmissionResource.php`, `api/app/Http/Resources/FormResource.php`, and `api/routes/api.php` - expose authorized native revision metadata, enforce reviewed preconditions and exact atomic deletion; keep Personal Access Token reachability unchanged.
- `client/components/open/components/EditSubmissionModal.vue`, `client/components/open/components/RecordOperations.vue`, `client/components/open/components/ViewSubmissionModal.vue`, `client/components/open/tables/OpenTable.vue`, `client/components/open/forms/OpenForm.vue`, `client/composables/query/forms/useFormSubmissions.js`, and `client/api/forms.js` - retain original owner targets/versions and isolate confirmations, acknowledgements and conflict recovery.
- `client/composables/forms/usePartialSubmission.js`, `client/composables/lib/vForm/Form.js`, `client/lib/forms/composables/useFormInitialization.js`, `client/lib/forms/composables/useFormManager.js`, `client/lib/forms/composables/useFormSubmission.js`, and `client/lib/forms/composables/usePendingSubmission.js` - serialize public draft continuations against acknowledged versions, retain legacy/local work, and reject stale navigation results without silently rebasing.
- `api/tests/Feature/Forms/CleanDatabaseTest.php`, `api/tests/Feature/Forms/CreateDynamicSelectOptionTest.php`, `api/tests/Feature/Forms/FormSubmissionAuthorizationTest.php`, `api/tests/Feature/Forms/FormSubmissionSanitizationTest.php`, `api/tests/Feature/Forms/UpdateWorkspaceSelectOptionJobTest.php`, and `api/tests/Feature/Submissions/SubmissionTest.php` - migrate existing response fixtures to captured preconditions and truthful accepted/saved receipts; set historical creation timestamps before first persistence.

The new helpers, migration, native signing/bulk/file-erasure integrations and
writer inventory use Formy-owned paths. This seam does not change licensing,
enable MCP response mutations, or qualify storage adoption and complete native
entitlement-root consumption. API, browser and queued-intent rollout remains
coordinated as documented in `docs/development/submission-revisions.mdx`.

### Seam: Disabled native local submission-file component

- `api/app/Service/Storage/WorkspaceStorageService.php` - compose managed committed usage without changing legacy add/remove/recount or labeling pending reservations as completed usage.
- `api/app/Service/Forms/SubmissionFilePathService.php` - keep exact opaque managed references out of the legacy flat filename tree.
- `api/app/Service/Forms/StageFormSubmissionFileDeletions.php`, `api/app/Jobs/Form/DeletePendingSubmissionFile.php`, `api/app/Models/Forms/FormSubmissionFileDeletion.php`, and `api/app/Service/Forms/SubmissionFileDeletionKind.php` - reuse the sole existing deletion ledger for generation-bound inventory erasure; do not dispatch managed erasure beneath a held stripe or credit the legacy counter.

The new `Forms/Submissions/Files` namespace, inventory/budget migration and
component configuration are standalone and disabled. Native consumers,
client/reference resolution, signing, post-stripe publication, MCP composition
and remote storage remain separately gated. See
`docs/development/native-submission-files.mdx` for the exact interfaces,
accounting-reader inventory and independent-process qualification.

### Seam: frontend build coverage and warning sources

Remove the redundant post-test compilation from manual production deployments
without bypassing the real client image build or weakening CI prerequisites.
Fix diagnostic sources rather than muting Rollup, Nuxt or Sentry warnings.

- `client/package.json`, `client/package-lock.json`, and `docker/Dockerfile.client` - apply pinned dependency patches during local and Docker installation, including the Docker layer that intentionally ignores lifecycle scripts.
- `client/nuxt.config.ts` and `client/composables/index.js` - preserve the existing query auto-import API through direct defining-module registrations; gate source-map uploading on credentials while preserving runtime instrumentation and map generation.
- `client/composables/lib/vForm/Form.js` and `client/lib/forms/composables/useFormManager.js` - remove barrel-return edges and keep submission cloning out of the SSR dependency graph without changing browser payload semantics.
- `client/i18n/lang/en.json` and `client/i18n/lang/he.json` - distinguish email activity from the account email address without duplicate translation keys.
- `client/plugins/00.codex-auto-login.client.js` and `client/test/unit/useOidcLinking.test.ts` - use the same defining API modules in development authentication and its mocked query tests.
- `README.md` and `AGENTS.md` - document status-only CI aggregation, dependency patch maintenance and credentialless build behavior.

The versioned `client/patches/`, direct query registry, reusable/deployment
workflow changes and regression tests are Formy-new paths. Nuxt's patch accepts
valid empty cache files and propagates corruption/write failures; vue-notion's
patch removes only the duplicated ESM component registration. Rollup's patch
adds `getIncludedDependencies` to the `manualChunks` API for the public-form
chunk plan, and shares one lazy cache between the two wrappers Rollup puts on
each transform source map, so the client build no longer keeps a decoded copy
of every module's maps (about 450 MiB); neither part changes output. Remove each patch
only after a compatible upstream release fixes the defect and the corresponding
regression checks pass.

Rollup's two parts have separate removal conditions. On 2026-11-03 rollup/rollup
had no issue or pull request for either, and Rollup 4.67.4 still needed both:

- `getIncludedDependencies`: remove once the `manualChunks` API (or
  `getModuleInfo`) exposes the tree-shaken dependencies Rollup chunks by;
  `client/scripts/public-form-chunks.mjs` then uses that and stops requiring
  the patch.
- The shared map cache: remove once `decodedSourcemap` in
  `src/utils/decodedSourcemap.ts` no longer gives a map it already wrapped a
  cache of its own (it returns that wrapper, or shares its cache), so that
  `Module.setSource` no longer decodes every transform map.
  `client/test/unit/rollup-sourcemap-cache.test.ts` passes without the hunk
  once it does.

The upstream report, unfiled, is in docs/development/upstream-rollup-decodedSourcemap.md.

Whichever Rollup Vite and Nitro build with must be the patched one:
`client/test/unit/rollup-sourcemap-cache.test.ts` resolves Rollup the way they
do and checks the lockfile has one copy, and
`client/test/unit/build-dependency-patches.test.ts` fails when a patch's
version no longer matches the installed package (patch-package only warns). API consumer edits use defining modules, preserving the
public methods and query-cache behavior.

### Seam: capability-aware AI form editing (2026-09-09)

Preserve an explicitly requested dropdown instead of letting option-count
heuristics silently replace it with a focused selector. AI execution and
rendering checks must agree on the input mode respondents actually receive.

- `api/app/Service/AI/Prompts/Form/FocusedFormOptimizer.php` - honor an explicit `use_focused_selector=false` while retaining the existing defaults for unspecified input modes.

### Seam: technical admin users directory

Keep the existing admin permission boundaries while making global account scope,
security filters, fresh account inspection, and partial bulk-verification outcomes
explicit. The directory, query helpers, resources, and regression tests are
Formy-new paths and remain within the backoffice surface.

- `api/routes/api.php` - register read-only global user-summary and numeric user-detail endpoints within the existing admin middleware and rate limits.
- `client/app.vue` - relocate floating plan-testing and support launchers only on the users workbench; retain the support modal and stop-impersonation control.
- `client/i18n/lang/en.json`, `client/i18n/lang/he.json`, and `README.md` - matching Hebrew/English operational labels and directory workflow documentation.

### Seam: reviewed admin email operations

Extend the existing campaign dispatcher rather than introducing another sending
engine. Audience inspection exposes real activity criteria and consent
exclusions; HTTP send/schedule/resume require a fresh saved review. Approved
configuration is retained, schedules explicitly evaluate membership at start,
and uncertain transport outcomes cannot masquerade as sent or be retried blindly.
The workbench, review services, migration, fixture runner and related tests are
Formy-new paths.

- `api/routes/api.php` - register read-only saved-campaign review inside the existing authenticated global-admin boundary.
- `client/app.vue` - extend the existing users-workbench utility placement to email routes only, preserving template-workspace docking and impersonation.
- `client/pages/admin.vue` - extend compact header/navigation and the existing admin tools menu to the email workbench without changing other admin pages.
- `client/i18n/lang/en.json`, `client/i18n/lang/he.json`, and `README.md` - matching operator labels, honest delivery/eligibility semantics and local-only workflow documentation.

### Seam: unified authenticated template workspace (2026-09-11)

- `client/pages/templates/my-templates.vue` - retain the personal shelf and its
  management actions; defer the public-only gallery below it with in-page
  discovery, isolated request failures, and accessible section navigation.
- `client/i18n/lang/he.json` and `client/i18n/lang/en.json` - localized gallery,
  preview, filtering, loading, and recovery labels.
- `README.md` - document the authenticated gallery and safe demo behavior.
- `client/app.vue` and `client/components/layouts/AppSidebar.vue` - provide
  template-workspace-only mobile docking for the existing support and admin
  controls so they cannot cover the page's actions.

### Seam: focused submission browsing and exports (2026-09-05)

The default submissions view is a compact overview, not an arbitrarily wide
spreadsheet. The full data table remains available with per-form field and view
preferences. Selection and one identifying field stay at the logical start;
view/export controls stay at the logical end in both RTL and LTR. The reader
shows all answers independently of visible columns, retains response identity
across refreshes, and reuses the existing field and signing renderers.

Modified upstream surfaces:

- `client/components/open/tables/OpenTable.vue` — overview/table switch, shared export chooser, ID-based page selection, contextual export action, explicit loading/error/empty states, responsive toolbar, logical pinning, and layered fullscreen dismissal.
- `client/components/open/components/RecordOperations.vue` — one export entry per response, delegated to the table rather than mounting a chooser per row; read-only users retain view/export without mutation controls.
- `client/components/open/components/ViewSubmissionModal.vue` — searchable, accessible answer reader with page-local navigation and single-response export.
- `client/components/open/tables/SubmissionCards.vue` — the corresponding mobile selection, preview, and export controls.
- `client/components/open/tables/components/TableColumnManager.vue` — searchable field choices and keyboard-accessible ordering instead of drag-only customization.
- `client/components/open/tables/components/TableHeader.vue` and `client/components/open/tables/components/ColumnHeaderPopover.vue` — accessible field actions and pointer/keyboard resizing with consistent size bounds.
- `client/composables/components/tables/useTableState.js` and `client/composables/components/tables/useTableColumnPreferences.js` — persistent view choice, stable column identity, one bounded identifying column, and field resets that preserve the chosen view.
- `client/components/open/forms/components/FormSubmissions.vue` and `client/composables/query/forms/useFormSubmissions.js` — explicit request failures and one search debounce at the input boundary.
- `client/components/open/tables/components/OpenText.vue` and `client/components/open/tables/components/OpenRichText.vue` — readable answer colors on themed surfaces.
- `client/components/open/forms/FormExportModal.vue` and `client/api/forms.js` — one bulk/single-response chooser, explicit record and field scopes, and binary-aware export requests.
- `client/composables/useSubmissionPdf.js` — observable download/print delivery outcomes, shared in-flight requests, and propagated terminal failures rather than a false success in the chooser.
- `api/app/Http/Controllers/Forms/FormSubmissionController.php`, `api/app/Http/Requests/FormSubmissionExportRequest.php`, and `api/routes/api.php` — validated format dispatch, shared listing/export filters, and authorized export downloads while retaining the existing CSV endpoint.
- `api/app/Jobs/Form/ExportFormSubmissionsJob.php` and `api/app/Service/Forms/FormExportService.php` — multi-format generation and consistent queued-export scope.
- `api/app/Console/Kernel.php` — monitored hourly cleanup of expired generated exports, without overlapping runs or deleting live downloads and original submission files.
- `api/tests/Feature/Forms/FormSubmissionExportTest.php` — isolated generation directories for the existing CSV regressions.
- `api/resources/lang/en/messages.php` and `api/resources/lang/he/messages.php` — localized export failures.
- `docs/api-reference/openapi.yaml` and `docs/api-reference/submissions/export-submissions-csv.mdx` — the extended API contract without changing the existing documentation URL.
- `client/i18n/lang/he.json`, `client/i18n/lang/en.json`, and `README.md` — matching labels and workflow documentation.

Regression coverage includes table/reader components, value normalization,
stable selection and deletion scope, and the isolated-stack browser suite
`client/test/e2e/submissions-workspace.spec.ts`, including a 35-field form,
horizontal pinning in both directions, field preference persistence, responsive
layouts, and request-failure recovery.

### Seam: routing (Phase 1/2)

- `api/routes/api.php` — wiring `resolve.actor` onto MVP routes in Phase 1; additional scope narrowing in Phase 2.

### Seam: dashboard MVP (Phase 4)

- `api/app/Models/Forms/Form.php` — add `published_at` cast/fillable + derived `is_single_step` accessor used by the dashboard list resource. Phase 2 of the Formy PDF feature extends the same entry with a `pdf_settings` JSON column (cast: `array`, fillable) that holds per-form PDF delivery toggles (`attach_to_owner_email`, `attach_to_respondent_email`, `show_on_thank_you`, `include_in_webhooks`, …).
- `api/app/Http/Resources/FormListResource.php` — expose `published_at` and `is_single_step` to the dashboard table.
- `client/api/forms.js` — register the new `dashboard.list/rename/setVisibility` endpoints.
- `client/composables/query/forms/useForms.js` — add `rename` + `togglePublish` mutations with optimistic dashboard cache updates; Phase 4 extends both mutations to also patch the upstream `useFormsList` per-workspace cache so `/home` (OpnForm-parity dashboard) stays in sync with `/home-backup` (MVP).
- `client/composables/query/forms/useFormsList.js` — Phase 4: upstream infinite-query composable extended with reactive `search` + `status` filters, workspace-wide `counts`, and a `useFormsListCache()` helper that fans cache writes across all `{search,status}` variants for optimistic updates from `/home`.
- `api/app/Http/Controllers/Forms/FormController.php` — Phase 4: `index()` accepts validated `search` (string, max:200) + `status` (`all`/`public`/`draft`) query params and returns workspace-wide `counts` via `FormListResource::collection(...)->additional([...])`. Already allowlisted by the actor-abstraction seam; this bullet documents the Phase 4 surface extension.

Formy-new files created under Phase 4 (no allowlist entry required):

- `client/composables/query/forms/useFormsList.helpers.js` — pure helpers (`normalizeFormsListStatus`, `normalizeFormsListSearch`, `buildFormsListQueryKey`) extracted as a sibling of `useFormsList.js` so unit tests can import without the `~/` alias.
- `client/pages/home.vue` — replaced by the OpnForm-parity Hebrew dashboard (card grid + reactive search/status tabs + workspace-wide counts + load-more). The original MVP table dashboard is preserved verbatim at `client/pages/home-backup.vue`.
- `client/test/unit/useFormsList.test.ts`, `client/test/nuxt/home-page.spec.ts`, `api/tests/Feature/Forms/DashboardListFilterTest.php` — Phase 4 coverage for the new helpers, page wiring, and BE contract.

### Seam: editor MVP (Phase 5)

Hebrew RTL editor parity. Adapts existing OpnForm editor primitives in place — keeps navbar-tabs + settings-modal topology, introduces a publish-via-modal flow, adds debounced autosave (2s, 120/min-safe), and restructures the element settings panel into Content/Display with collapsible Logic/Validation. All editor-visible strings routed through `client/i18n/lang/he.json` `editor.*` keys. Non-MVP tabs (Security, SEO, Custom Code) gated behind the `mvp_mode` feature flag.

- `client/components/open/forms/components/FormEditor.vue` — add silent-save pipeline shared by autosave / Cmd+S / save-and-close / publish; remove share-page redirect; autosave debounce + coalescing + publish-in-flight suppression; back arrow always returns to dashboard.
- `client/components/open/forms/components/FormEditorNavbar.vue` — dual CTA (save-and-close draft + continue-to-publish); save-state indicator bound to working_form store timestamps; interactive presentation-style chip (classic ↔ focused) mirroring Phase 4's `is_single_step` accessor; GitHub star + Crisp help button removed (feature suppression); all strings via `editor.*` i18n keys.
- `client/components/open/forms/components/form-components/FormSettingsModal.vue` — `mvp_mode` feature flag gates non-MVP tabs (security/seo/custom-code) so only General + Submission Settings render in MVP mode.
- `client/components/open/forms/fields/FormFieldEdit.vue` — replace options/logic/validation `UTabs` with FieldOptions/BlockOptions rendered directly plus two collapsible `<details>` disclosures for advanced logic and validation; localize dropdown items and empty-state copy.
- `client/stores/working_form.js` — new `lastSavedAt` / `isSaving` / `saveError` / `publishInFlight` state + `markSaveStarted` / `markSaveSucceeded` / `markSaveFailed` / `setPublishInFlight` actions powering the navbar save-state indicator and autosave coordination.
- `api/app/Http/Controllers/Content/FeatureFlagsController.php` — surface `mvp_mode` as an explicit feature flag so the client can gate non-MVP UI deterministically (previously only consumed internally to strip integration flags).
- `api/tests/Feature/FeatureFlagsControllerTest.php` — Phase 1/2 regression fix: the upstream test implicitly exercised the non-MVP branch (integrations=true, cache key `feature_flags`). MVP mode silently broke it. Pinned the two upstream cases to `formy.mvp_mode=false` and added two new MVP-branch cases (`feature_flags_mvp` cache key + `mvp_mode` payload + integrations forced off).

Formy-new files created under Phase 5 (no allowlist entry required):

- `client/components/open/forms/components/form-components/PublishFormModal.vue` — publish / unpublish flow modal invoked from the navbar CTA.
- `api/tests/fixtures/editor-contract.json` — frozen MVP editor payload (title/visibility/styling/properties) used by the Phase 5A contract test to detect upstream validator tightening.
- `client/test/nuxt/working_form-save-state.spec.ts` — Phase 5 store save-state machine coverage (`markSave{Started,Succeeded,Failed}`, `setPublishInFlight`, retry flow, `reset`).
- `client/test/unit/useAppDirection.test.ts`, `client/test/unit/useRichTextEngine.test.ts`, `client/test/unit/lib-utils-formatting.test.ts`, `client/test/nuxt/useResizable.spec.ts` — Phase 3 regression coverage extracted as pure helpers (`resolveIsRtl`, `resolveRichTextEngine`) alongside the existing locale-aware formatters and RTL-aware resize.

### Seam: dashboard Phase 5 (logout / workspaces / settings-gating / trash / dashboard-full-mode)

Hebrew-first dashboard parity work that layers onto the Phase 4 `/home` surface:

- **5e** — `FORMY_DASHBOARD_FULL_MODE` feature flag orthogonal to `mvp_mode`.
- **5a** — Real LocalActor logout that clears auth store + Pinia + TanStack caches + workspace cookie.
- **5b** — End-to-end workspace creation routed through the MVP API (`/open/workspaces/create`) with policy relaxation under MVP mode + throttle.
- **5c** — User + workspace settings modals gate non-MVP tabs (access-tokens/billing, sso/custom-code) behind `isLocalActorMode`.
- **5d** — Soft-delete trash surface: list / restore / force-delete, scoped to the actor's creator_id, mirrored onto both route files.

Upstream files edited:

- `api/config/formy.php` — add `dashboard_full_mode` + `mvp_throttle.workspaces.create_per_minute` keys.
- `client/runtimeConfig.js` — expose `dashboardFullMode` on the Nuxt public runtime config.
- `client/lib/mvp-guards.js` — add `isDashboardFullModeEnabled` normalizer.
- `api/app/Http/Controllers/Content/FeatureFlagsController.php` — publish `dashboard_full_mode` to the client + suffix cache key (`:dfm_off`) so toggling the flag invalidates cleanly.
- `api/tests/Feature/FeatureFlagsControllerTest.php` — coverage for the new flag + cache-key suffix.
- `api/app/Policies/WorkspacePolicy.php` — `create()` bypasses the free-tier cap when `formy.mvp_mode=true`.
- `api/app/Providers/RouteServiceProvider.php` — register `formy.mvp.workspaces.create` rate-limiter.
- `api/routes/api-mvp.php` — add `POST /open/workspaces/create` + `GET /open/workspaces/{workspace}/forms/trashed` + `POST /open/forms/{slug}/restore` + `DELETE /open/forms/{slug}/force` with throttle middleware.
- `api/routes/api.php` — mirror the three trash routes onto the full-route surface so trash is available outside MVP mode.
- `client/api/forms.js` — register `trashed`/`restore`/`forceDelete` endpoints.
- `client/composables/index.js` — re-export the new `useTrashedForms` + mutations.
- `client/composables/auth-providers/LocalAuthProvider.js` — delegate logout to the pure helper.
- `client/composables/useCurrentActor.js` — expose `logout` from the active provider.
- `client/components/dashboard/UserDropdown.vue` — branch logout between LocalActor and real-auth.
- `client/components/dashboard/WorkspaceDropdown.vue` — gate the create-workspace CTA behind `dashboardFullModeEnabled` + LocalActor-aware cap-bypass + cache invalidation on create.
- `client/components/users/settings/Modal.vue`, `client/components/workspaces/settings/Modal.vue` — gate non-MVP tabs behind `!isLocalActorMode`.
- `client/components/layouts/AppSidebar.vue` — add the `/trash` sidebar link (gated by `dashboardFullModeEnabled`). Every bottom group (trash, help) starts on its own separator line, so the «עזרה» title heads its own item rather than reading as a caption under «אשפה».
- `client/i18n/lang/he.json` — new `dashboard.trash.*` keys + `dashboard.toasts.force_deleted|error`.

Formy-new files created under this seam (no allowlist entry required):

- `client/composables/useDashboardFullMode.js`
- `client/composables/auth-providers/localActorLogout.js`
- `api/app/Http/Controllers/Forms/TrashedFormsController.php`
- `client/composables/query/forms/useTrashedForms.js`, `client/composables/query/forms/useTrashedForms.helpers.js`
- `client/components/pages/trash/TrashedFormCard.vue`, `client/pages/trash.vue`
- `api/tests/Feature/Mvp/WorkspaceCreationTest.php`, `api/tests/Feature/Forms/TrashedFormsControllerTest.php`
- `client/test/unit/dashboardFullMode.test.ts`, `client/test/unit/localActorLogout.test.ts`, `client/test/unit/useTrashedForms.test.ts`
- `client/test/nuxt/workspace-create.spec.ts`, `client/test/nuxt/settings-modal-tab-gating.spec.ts`, `client/test/nuxt/trash-page.spec.ts`

### Seam: actor abstraction — BE runtime wiring (Phase 1)

- `api/app/Http/Kernel.php` — register `resolve.actor` middleware + priority ordering.
- `api/app/Http/Middleware/AuthenticateWithJwtOrSanctum.php` — in local actor mode, allow routes explicitly marked `resolve.actor` to bypass JWT/Sanctum checks.
- `api/app/Http/Middleware/ResolveActor.php` — resolve and bind local actor context; deterministic 503 for local-mode misconfiguration.
- `api/app/Providers/AppServiceProvider.php` — provider selection binding (`auth` vs `local`) and `CurrentActor` scoped binding.

### Seam: actor abstraction — BE controllers (Phase 1)

Upstream controllers that call `Auth::user()` and are in the MVP surface. Each swap replaces `Auth::user()` with `CurrentActor::user()`:

- `api/app/Http/Controllers/Forms/FormController.php`
- `api/app/Http/Controllers/WorkspaceController.php`
- `api/app/Http/Controllers/Auth/UserController.php`
- `api/app/Http/Resources/FormResource.php` — actor swap; Phase 2 of the Formy PDF feature also exposes `pdf_settings` on the owner-and-public payload so the editor panel and post-submit channels can read the per-form delivery toggles.
- `api/app/Http/Resources/WorkspaceResource.php`

### Seam: actor abstraction — FE (Phase 1)

- `client/middleware/auth.js` — short-circuit under local-actor mode.
- `client/middleware/guest.js` — keep guest-only pages inaccessible in local-actor mode.
- `client/middleware/setup-redirect.global.js` — skip `/setup` enforcement in local actor mode.
- `client/middleware/01.check-auth.global.js` — provider-based bootstrap in local mode.
- `client/composables/useAuthFlow.js` — shim authentication check through `useCurrentActor()`.
- `client/composables/useOpnApi.js` — auth header source migrated to `useCurrentActor()`.
- `client/runtimeConfig.js` — frontend provider/local-mode flags.
- `client/.env.example` — documents local actor env flags.

### Seam: root README (Phase 0)

- `README.md` — Formy-owned entry point. Upstream's `README.md` is preserved verbatim as `README.opnform.md` so no upstream content is lost; our `README.md` replaces it for workspace-level navigation.

### Seam: seeders (Phase 0)

- `api/database/seeders/DatabaseSeeder.php` — env-guarded call (`FORMY_LOCAL_SEED=true`) into `FormyLocalSeeder`. **This is the only upstream PHP file Formy edits in Phase 0.**

### Seam: dev runtime ports (Phase 0)

- `docker-compose.dev.yml` — replace fixed host-port bindings with env-driven mappings (`FORMY_API_PORT`, `FORMY_UI_PORT`, `FORMY_UI_HMR_PORT`, `FORMY_DB_PORT`) so local bootstrap never binds already-allocated ports; Phase 1 also wires frontend local-actor env flags; Docker dev now mounts `/app/.nuxt` on a named volume so container SSR artifacts cannot be overwritten by host Nuxt runs.
- `api/app/Http/Middleware/DevCorsMiddleware.php` — reflect the request `Origin` when it matches a configurable allowlist (replacing the hard-coded `http://localhost:3000`) so credentialed cross-origin requests work when the Hebrew dev client runs on alternate ports (e.g. 3300, 3010).
- `api/config/app.php` — new `dev_cors_origins` key (env: `APP_DEV_CORS_ORIGINS`) consumed by `DevCorsMiddleware`.

### Seam: legacy MVP compatibility (Phase 1/2)

Initial Formy MVP work introduced backend route/feature gating behind `FORMY_MVP_MODE`. During parity unwind we keep only compatibility shims and remove runtime surface-splitting.

- `api/app/Providers/RouteServiceProvider.php` — always register `api/routes/api.php` + `api/routes/api-external.php`; route surface is no longer switched by `FORMY_MVP_MODE`.
- `api/app/Http/Controllers/Content/FeatureFlagsController.php` — keep `mvp_mode` in payload for client compatibility but pin it to `false`; paid/integration/oidc flags are no longer forcibly suppressed by the legacy MVP bit.

### Seam: storage scaffolding (Phase 0)

Mode-only changes from local bootstrap (`chmod +x` on artisan, executable bit on Laravel storage placeholder `.gitignore` files when restored from backup). Content is byte-identical to upstream; the diff is purely the POSIX mode bit. Allowlisted to keep CI green without forcing developers to chmod-revert before each commit.

- `api/artisan`
- `api/storage/app/.gitignore`
- `api/storage/app/public/.gitignore`
- `api/storage/framework/.gitignore`
- `api/storage/framework/cache/.gitignore`
- `api/storage/framework/cache/data/.gitignore`
- `api/storage/framework/sessions/.gitignore`
- `api/storage/framework/testing/.gitignore`
- `api/storage/framework/views/.gitignore`
- `api/storage/logs/.gitignore`
- `api/storage/framework/disposable_domains.json` — refreshed disposable-domain blocklist captured by upstream's update job during local boot; treated as data, not code.

### Seam: Document Studio change-flow switch

- `client/runtimeConfig.js` — expose `public.studio.inlineRun` from `NUXT_PUBLIC_STUDIO_INLINE_RUN` (only an explicit `false` turns the one-panel change flow off; infra sets it from the `FORMY_STUDIO_INLINE_RUN` repository variable, see `infra/README.md`).

### Seam: i18n + RTL foundation (Phase 3)

Hebrew-first UX for the whole client surface (RTL by default, Heebo web font, locale-aware formatting). Edits are scoped to logical-property mirroring (`ltr:`/`rtl:` prefixes), Hebrew copy on MVP-visible strings, and direction-aware layout primitives.

Configuration & runtime:

- `client/nuxt.config.ts` — `i18n` module config (`defaultLocale: 'he'`, `dir: 'rtl'`, add `he.json`); register Heebo font; expose `richTextEngine` runtime config.
- `client/runtimeConfig.js` — surface `NUXT_PUBLIC_RICH_TEXT_ENGINE` (Quill ⇆ Tiptap feature flag).
- `client/.env.example` — document `NUXT_PUBLIC_RICH_TEXT_ENGINE`.
- `client/package-lock.json` — locked deps for Heebo font asset, Tiptap scaffold, and i18n additions.
- `client/test/nuxt/setup.ts` — provide direction stubs for component tests under RTL.

Styling foundation:

- `client/css/app.css` — Hebrew-first font stack, RTL utility variants.
- `client/css/fonts.css` — self-hosted Heebo `@font-face` declarations.
- `client/lib/utils.js` — locale-aware date/number formatters defaulting to `he-IL`.

Layout shell:

- `client/app.vue` — mirror admin actions corner under RTL.
- `client/components/app/AppProvider.vue` — pass Nuxt UI's Hebrew locale into `UApp` so Reka-backed teleported primitives (dropdowns, modals, popovers, tooltips) receive RTL direction context instead of falling back to LTR portal defaults.
- `client/layouts/dashboard.vue` — direction-aware sidebar offset.
- `client/components/layouts/BaseSidebar.vue` — mirror sidebar position/border under RTL.
- `client/components/layouts/AppSidebar.vue` — mirror workspace button alignment.
- `client/components/layouts/FormSidebar.vue` — mirror back icon under RTL.

Editor shell (Phase 3 surface; superset of Phase 5 seam):

- `client/components/global/ResizeHandle.vue` — RTL-aware handle anchor.
- `client/composables/components/useResizable.js` — direction-aware resize math.
- `client/components/open/editors/EditorRightSidebar.vue` — mirror panel anchor & motion.
- `client/components/open/forms/components/FormEditor.vue` — `:dir`, mirrored borders, RTL handle wiring.
- `client/components/open/forms/components/FormEditorNavbar.vue` — Hebrew copy + mirrored back action.
- `client/components/open/forms/components/FormFieldsEditor.vue` — logical-property mirroring.
- `client/components/open/forms/components/form-components/FormEditorPreview.vue` — mirrored preview chrome.

Hebrew copy / locale formatting on MVP-visible surfaces:

- `client/components/forms/heavy/RichTextAreaInput.client.vue` — `:dir`, mirrored mention anchors, Tiptap adapter seam.
- `client/components/open/forms/OpenCompleteForm.vue` — Hebrew copy on submission states. Phase 2 of the Formy PDF feature also reads `result.pdf_url` from the answer response and renders an anchor button (`forms.buttons.download_pdf`) in the after-submit slot so respondents can download the rendered submission PDF when `pdf_settings.show_on_thank_you=true`.
- `client/composables/forms/initForm.js` — Hebrew defaults for new-form scaffolding.
- `client/components/pages/admin/BlockUser.vue` — `formatDateTime` (he-IL) instead of raw `toLocaleString`.
- `client/components/pages/forms/show/ExtraMenu.vue` — Hebrew menu labels, delete-modal copy, toast/draft-warning strings rewired to `dashboard.form_card.*` i18n keys.
- `client/pages/home.vue` — Hebrew dashboard copy.

Dashboard chrome i18n externalization (Phase 3 follow-up, `dashboard.*` namespace):

- `client/components/layouts/AppSidebar.vue` — sidebar nav labels + upgrade modal title now resolved via `useI18n()` (`dashboard.sidebar.{create_form,home,templates,upgrade_to_pro,upgrade_modal_title}`).
- `client/components/layouts/BaseSidebar.vue` — brand/version footer keys (`dashboard.sidebar.{brand,version_prefix}`) + `aria-label` on both mobile toggles (`dashboard.sidebar.toggle_menu_aria`).
- `client/components/dashboard/WorkspaceDropdown.vue` — plan labels, member-count pipe-plural, invite/settings/create buttons, upgrade modal titles/description, `text-left` → `text-start` for RTL.
- `client/components/dashboard/UserDropdown.vue` — Account / Admin / Logout items via `dashboard.user.*`.
- `client/components/dashboard/UpgradeBanner.vue` — banner title/description/actions via `dashboard.upgrade_banner.*` (routed to `dashboard.sidebar.upgrade_modal_title`).
- `client/components/pages/home/FormCard.vue` — tooltips / stats / updated-at copy via `dashboard.form_card.*`; `<bdi>` bidi-isolation around numeric stats.
- `client/composables/components/useSharedNavigation.js` — Product/Help section names + child labels via `dashboard.sidebar.{sections.*,whats_new,roadmap,feature_requests,help_center,api_docs,contact_support}`.
- `client/i18n/lang/he.json` / `client/i18n/lang/en.json` — frozen 90-key `dashboard.*` contract (Hebrew authoritative, English fallback mirror).
- `client/test/unit/dashboard-i18n.test.ts`, `client/test/unit/dashboard-i18n.render.test.ts`, `client/test/unit/dashboard-phase3.rewire.test.ts` — contract / render / static-rewire regression guards.

Heavy form-input accessibility (Phase 3 follow-up):

- `client/components/forms/heavy/BarcodeInput.vue` — aria-label / placeholder routed through shared i18n.
- `client/components/forms/heavy/DateInput.vue` — aria-label / placeholder routed through shared i18n.
- `client/components/forms/heavy/FileInput.vue` — aria-label / placeholder routed through shared i18n.
- `client/components/forms/heavy/PaymentInput.client.vue` — Stripe element labels + error copy routed through shared i18n.
- `client/components/forms/heavy/PhoneInput.vue` — aria-label / placeholder routed through shared i18n.
- `client/components/forms/core/ScaleInput.vue` — radio aria-label localized to Hebrew (`ערך סקאלה`).

MVP — crawler discovery:

- `client/public/robots.txt` — removed after crawler hints moved to the dynamic Nitro `robots.txt` route, so preview hosts cannot bypass host-specific `Disallow: /` handling through Nuxt public asset serving.
- `client/public/llms.txt` — rewritten. Upstream ships a file that describes OpnForm, links `opnform.com/help`, `opnform.com/docs` and OpnForm-vs-competitor comparison pages, and names OpnForm's plans. It is served verbatim at `formy.co.il/llms.txt`, so every automated reader that fetched it was told Formy is OpnForm and was pointed at another company's documentation, pricing and support. Replaced with a Formy index: identity, links to live `formy.co.il` URLs only, and the capability boundaries (the one-time code verifies mailbox access rather than civil identity; the evidence trail supports a consistency check and is not an immutability guarantee; the PDF signature certificate is off by default; Formy is not a `גורם מאשר`). Upstream attribution is kept and made non-confusing. This is a brand-accuracy correction to an already-live inherited file, not an AI-visibility tactic — `docs/seo/backlink-digital-pr-plan.md` §10 records the standing decision not to add `llms.txt` as an optimization play, and that decision is unchanged. Deliberately carries no prices or quotas, so it cannot drift into a second stale pricing catalog; it points at `/pricing` instead.

Additional Hebrew copy / RTL on editor + share + form-management surfaces:

- `client/components/open/editors/EditorOptionsPanel.vue` — Hebrew labels + RTL anchors.
- `client/components/open/editors/FontCard.vue` — Hebrew font-card copy.
- `client/components/open/forms/components/AdvancedFormUrlSettings.vue` — Hebrew URL settings labels.
- `client/components/open/forms/components/CopyContent.vue` — Hebrew copy-button states.
- `client/components/open/forms/components/FirstSubmissionModal.vue` — Hebrew first-submission celebration copy.
- `client/components/open/forms/components/FormEditorSkeleton.vue` — RTL-correct skeleton.
- `client/components/open/forms/components/FormWorkspaceModal.vue` — Hebrew workspace-pick copy.
- `client/components/open/tables/components/OpenCheckbox.vue` — route boolean badge labels through shared `common.yes/no` i18n keys so submission tables do not render hardcoded English in the Hebrew UI.
- `client/components/open/forms/components/form-components/AddFormBlock.vue` — Hebrew block-picker labels.
- `client/components/open/forms/components/form-components/FormCustomSeo.vue` — Hebrew SEO field copy.
- `client/components/open/forms/components/form-components/FormSubmissionSettings.vue` — Hebrew submission-settings copy. Phase 2 of the Formy PDF feature appends a "Submission PDF" panel (5 toggles + webhook enum) backed by computed v-model wrappers over `form.pdf_settings`, mirroring the existing `translations` write-the-whole-object pattern to avoid mutating readonly proxies.
- `client/components/open/forms/components/form-logic-components/GroupControlSlot.vue` — RTL grouping affordances.
- `client/components/open/forms/components/media/ImageWithSettings.vue` — Hebrew media-settings labels.
- `client/pages/forms/[slug]/show.vue` — Hebrew share-page copy.

### Seam: dashboard parity (Phase 4)

- `client/components/pages/home/FormCard.vue` — OpnForm card retargeted at the Hebrew `/home` grid: menu entries + empty/loading copy routed through `dashboard.form_card.*`, RTL-safe logical padding, stable link overlay to `/forms/:slug/show/submissions`.
- `client/components/dashboard/UpgradeBanner.vue` — `dashboard.upgrade_banner.*` i18n + logical Tailwind props; gated by `dashboardFullModeEnabled`.
- `client/components/dashboard/WorkspaceDropdown.vue` — Hebrew labels (`dashboard.workspace.*`), RTL dropdown placement, create-workspace CTA driven by Phase 5b (see the Phase 5 seam for the policy + route wiring).
- `client/composables/components/useSharedNavigation.js` — sectioned nav refactored to power `AppSidebar` with `dashboard.sidebar.*` keys (product/help sections, MVP gating, keyboard hints).

### Seam: editor parity (Phase 5)

- `client/pages/forms/[slug]/edit.vue` — unsaved-changes route guard reliability fix: short-circuit after the user's confirm/cancel decision so `next()` is no longer called twice when navigation is rejected. Keeps the rest of the upstream editor wrapper untouched.
- `client/components/open/forms/FormExportModal.vue` — Hebrew export-modal copy + RTL layout.
- `client/components/open/forms/components/CustomFieldValidation.vue` — localized validation editor labels.
- `client/components/open/forms/components/form-components/FormCustomCode.vue` — Hebrew custom-code panel copy.
- `client/components/open/forms/components/form-components/FormCustomization.vue` — localized styling/customization panel.
- `client/components/open/forms/components/form-components/FormInformation.vue` — Hebrew general-settings panel.
- `client/components/open/forms/components/form-components/FormSecurityAccess.vue` — Hebrew security + access panel (still MVP-gated at the modal level).
- `client/components/open/forms/components/form-logic-components/FormBlockLogicEditor.vue` — localized logic-editor affordances.
- `client/components/open/forms/fields/components/FieldOptions.vue` — Hebrew field-options panel (labels, helper copy, select placeholders).

### Seam: create flow parity (Phase 5)

- `client/pages/forms/create/index.vue` — stabilize the authenticated create surface: short-circuit the unsaved-changes route guard so cancelling the prompt actually blocks navigation; watch the `useCurrentWorkspace().current` ref directly (not the wrapper getter) and assign `form.value.workspace_id` so the working-form payload reflects the resolved workspace; recompute the dirty baseline inside `formGenerated`, after template hydration, and on create-modal close so the create modal's style/AI/contact choices don't register as immediate unsaved edits.
- `client/pages/forms/create/guest.vue` — replace the upstream fixed 500ms `setTimeout` post-login save with a deterministic watch on workspace hydration so `saveFormCreate()` only fires once the authenticated workspace id is available (5s safety-net fallback retained for stalled hydration).
- `client/composables/forms/initForm.js` — align `setFormDefaults()`'s `dark_mode` fallback with `initForm()`'s `'auto'` default and the backend `Form::DARK_MODE_VALUES` enum so save-time defaulting no longer downgrades user/system dark-mode preference to forced light.
- `client/components/pages/forms/create/CreateFormBaseModal.vue`, `client/components/open/forms/components/AIFormLoadingMessages.vue` — removed after replacing the modal-over-editor wizard with a dedicated start workspace. The new route does not mount the heavy editor until a start resolves, does not commit a contact form on dismiss, and keeps AI generation in a bounded cancellable job.
- `client/components/pages/forms/create/CreateFormStartWorkspace.vue`, `client/composables/forms/useCreateFormFlow.js`, `client/composables/forms/useAiGenerationJob.js` — Formy-owned full-page start workspace, explicit phase model, accessible response-style radios, authenticated import, entitlement-aware AI, and bounded polling.
- `client/lib/forms/createFlow.js` — canonical route-intent resolution and final-form construction so blank/contact/AI/template/hero starts apply presentation invariants only after their final properties are known.
- `client/components/open/forms/components/form-components/PresentationStyleSwitch.vue` — delegate the in-editor style switch to the canonical `applyPresentationStyle` helper and route confirmation copy through `editor.presentation.*` i18n keys (Hebrew authoritative). Removes drift between the navbar chip and this surface.

Formy-new files created under this seam (no allowlist entry required):

- `client/lib/forms/presentation-style.js` — canonical helper (`applyPresentationStyle`, `computeBlocksToRemove`) shared by every style-switching surface.
- `client/test/unit/presentation-style.test.ts` — pin focused/classic transition invariants (size, settings, navigation_arrows, focused-component enablement, image seeding, prune semantics).

### Seam: feature-flag reactivity (Phase 5 hardening)

OpnForm's `useFeatureFlag` returned a plain snapshot value at call time. That breaks consumers that need reactivity across `invalidateFlags()` refreshes (TanStack Query `enabled`, `:disabled` bindings, gated UI). This seam adds a sibling reactive read (`useFeatureFlagRef`) without changing snapshot semantics for legacy call sites, then migrates the high-impact gating paths (Unsplash query enablement + disabled state) so flag refreshes propagate without remount.

- `client/composables/useFeatureFlag.js` — add `useFeatureFlagRef(flag, default)` returning a `ComputedRef` over the underlying `featureFlags` state. The original `useFeatureFlag` snapshot reader is preserved so existing call sites that rely on raw boolean truthiness in JS scope continue to work.
- `client/composables/query/useContent.js` — switch Unsplash query enablement to the reactive flag ref so `enabled` reacts to flag refreshes.
- `client/components/forms/heavy/components/UnsplashImages.vue` — switch component-local Unsplash flag read to the reactive ref so disabled-state and inner query re-evaluate without remount.
- `client/composables/query/useOAuth.js` — wave 2: switch `services.value[i].enabled` to the reactive flag ref so OAuth provider availability tracks `invalidateFlags()` instead of being captured at first composable instantiation.

### Seam: non-MVP RTL parity normalization (Phase 5 wave 2)

Replace fragile left/right-only Tailwind utilities with logical (`ms-`, `me-`, `ps-`, `pe-`, `text-start`) variants on a small set of high-traffic non-MVP surfaces touched during the parity audit. Hebrew-first defaults are preserved; the change only ensures these surfaces mirror correctly when the active locale's direction flips and stops drift from upstream's spacing intent.

- `client/pages/setup.vue` — Hebrew-first copy via new `setup.*` i18n keys, reactive `useFeatureFlagRef` for `setup_required` / `self_hosted` gating, direction-aware shell via `useAppDirection`, and `ml-2` → logical `ms-2` on the brand row.
- `client/pages/templates/[slug].vue` — replace `ml-5` / `mr-5` / `text-left` with `ms-5` / `me-5` / `text-start` on the breadcrumb action cluster, hero text, footer copy, and "How OpnForm works" steps so the page mirrors under RTL without overriding upstream spacing.
- `client/components/pages/pricing/SubscriptionModal.vue` — logical-property sweep (`ml-` → `ms-`, `mr-` → `me-`, `pr-` → `pe-`) across the Pro features grid + price line.
- `client/components/global/NavigationList.vue` — `ml-auto` → `ms-auto` on the trailing-kbd alignment so the keyboard-shortcut hint anchors to the inline-end edge under RTL.

### Seam: feature-flag reactivity hardening (parity audit)

Replace non-reactive `computed(() => useFeatureFlag(...))` reads with the reactive `useFeatureFlagRef(...)` sibling on surfaces that gate UI by a server-published flag. The previous pattern captured a snapshot at component setup, so `invalidateFlags()` (e.g. after login, locale switch, or admin toggles) did not propagate without a remount. Behavior is unchanged when the flag value never changes; under change, the gated UI now updates in place.

- `client/components/global/Navbar.vue` — `self_hosted` gating reactive.
- `client/components/global/YearlyUpgradeModal.vue` — `self_hosted` gating reactive.
- `client/components/open/integrations/EmailIntegration.vue` — `self_hosted` gating reactive.
- `client/components/pages/OpenFormFooter.vue` — `version` reactive.
- `client/components/pages/auth/components/LoginForm.vue` — `oidc.available` / `oidc.forced` reactive so the login form re-renders the OIDC affordance after flag invalidation without a route reload.
- `client/components/provider/widget/TelegramWidget.vue` — `services.telegram.bot_id` reactive.
- `client/components/vendor/GoogleOneTap.vue` — `services.google.client_id` reactive so One-Tap arms once the Google service flag flips on without remount.
- `client/components/workspaces/settings/Oidc.vue` — `self_hosted` + `billing.enabled` reactive.
- `client/components/workspaces/settings/sso/Oidc.vue` — `self_hosted` + `billing.enabled` reactive.

### Seam: parity audit bug fixes (post v1.13.1)

Drift / regression fixes on already-allowlisted files, surfaced by an OpnForm-parity audit. No new files; no new seam scope. Each entry pairs an existing seam (referenced parenthetically) with a one-line fix rationale:

- `api/app/Http/Controllers/WorkspaceController.php` (actor-abstraction BE) — `index()` now fast-fails with 503/401 when `currentUser()` is null instead of dereferencing `$user->workspaces`. Mirrors the deterministic 503 already in `UserController::current()`.
- `api/app/Http/Controllers/Auth/UserController.php` (actor-abstraction BE) — `deleteAccount()` resolves the user via `CurrentActor` (with session fallback) instead of `Auth::user()`, closing an actor-vs-auth divergence under local-actor mode.
- `api/app/Http/Resources/FormListResource.php` (dashboard MVP) — coerce `is_single_step` to `bool` so a missing accessor cannot break the FE table type contract.
- `client/components/open/forms/components/FormEditor.vue` (editor MVP) — fire-time re-check of `workingFormStore.publishInFlight` + `showPublishModal.value` inside the autosave timer callback. Closes a 2s race window where a click-to-publish during the debounce could be overwritten by a stale draft PATCH.
- `client/components/open/forms/components/form-components/FormSettingsModal.vue` (editor MVP) — migrate `mvp_mode` consumer from `useFeatureFlag` snapshot to `useFeatureFlagRef`, restoring reactivity after `invalidateFlags()` without requiring a modal remount.
- `client/components/pages/forms/show/ExtraMenu.vue` (dashboard MVP) — `isMvpMode` now reads the BE-published flag via `useFeatureFlagRef`, with the build-time `runtimeConfig` snapshot as fallback. Aligns this dropdown with `FormSettingsModal` so both surfaces flip together.
- `client/components/dashboard/UserDropdown.vue` (Phase 7 hardening) — defensive guard around `logoutMutation?.mutateAsync`; surfaces a structured error toast instead of crashing the dropdown when the mutation factory mis-initializes.
- `api/app/Policies/WorkspacePolicy.php` (workspace parity) — remove MVP-only free-tier bypass; workspace creation now consistently enforces upstream subscription limits.
- `client/middleware/02.mvp-only.global.js`, `client/test/unit/mvp-only-middleware.test.ts`, `client/test/unit/home-backup.page.test.ts` (frontend parity unwind) — deprecate the path-blocklist middleware into an explicit no-op and update tests/contracts accordingly.
- `client/pages/trash.vue` (dashboard Phase 5d) — force-delete catch surfaces `err?.data?.message` (or response/_data fallback) before the generic toast; new `dashboard.toasts.force_deleted_error` i18n key (Hebrew authoritative + English mirror) replaces the previous generic `dashboard.toasts.error` reuse so the user knows the failure was specifically about permanent deletion.
- `client/i18n/lang/{he,en}.json` (i18n + RTL foundation) — add `dashboard.toasts.force_deleted_error`. The 90-key dashboard contract test (`dashboard-i18n.test.ts`) was extended with the new key.
- `client/test/unit/dashboard-i18n.test.ts`, `client/test/nuxt/form-settings-modal-mvp-gating.spec.ts` — pin the new i18n key + add `useFeatureFlagRef` to the `useFeatureFlag` mock so the modal gating tests still load under the reactive ref.
- `api/tests/Feature/Workspaces/WorkspaceTest.php` (actor-abstraction BE) — add regression coverage for stale relationLoaded authorization paths (`GET /user` then create+update, `GET /open/workspaces` then create+delete) so eager-loaded actor-user relations cannot silently reintroduce 403 ownership regressions.

### Seam: email-appearance Hebrew + RTL (parity bump 2026-04-27)

The 2026-04-27 pin bump from `v1.13.1` to upstream `main` @ `c2982e63` absorbed the new email-appearance editor (commits `5e96a57c` + `e0a1edfd`). To keep the Hebrew-first product UX consistent across the new email customization surface (logo upload, font picker, color inputs, mail layout) we apply RTL + logical-property hardening on the new components and on the Blade mail layout.

Modified upstream files:

- `api/resources/views/vendor/mail/html/layout.blade.php` — emit `lang="<locale>"` + `dir="rtl"` on the `<html>` element when `app()->getLocale()` is one of `he`, `ar`, `fa`, `ur`. Without this, notification emails to Hebrew users render LTR, mis-aligning logo + content. Logical-property approach mirrors the rest of the i18n+RTL foundation.
- `api/resources/views/vendor/mail/html/message.blade.php` — localize the custom-logo image `alt` text through Laravel's translation layer so screen-reader users do not hear an English fallback in Hebrew emails.
- `client/components/open/integrations/EmailIntegration.vue` — convert `pr-12`/`pr-4`/`space-x-4` on the new email-appearance collapse panel and form rows to logical `pe-12`/`pe-4`/`gap-x-4` so the Pro upsell + form fields lay out correctly under RTL. Also already allowlisted under the original integrations seam for `useFeatureFlagRef('self_hosted')` reactivity.
- `client/components/forms/heavy/ImageInput.vue` — `ml-2` → `ms-2` on the upload-icon spacer used by the new logo upload control.

Notes on commits previously skipped at the v1.13.1 pin and now folded by the bump:

- `5e96a57c` + `e0a1edfd` (email-appearance editor) — folded; Hebrew/RTL coverage tracked here.
- `4702f270` + `a4cbaced` (table state conditional columns + CSV row sanitization) — folded; `c2982e63` already applied bug-fix follow-ups so no extra Formy seam needed.
- `013fa0bd` (Sentry user context) — folded; the actor-abstraction FE seam already integrates the new behavior under `isLocalActorMode` guards in `01.check-auth.global.js`.
- `15c1a5fa` + `c2560636` (Italian + Hungarian language packs) — folded; the locale arrays in `api/app/Models/Forms/Form.php::LANGUAGES` and `client/nuxt.config.ts` `i18n.locales` were merged alphabetically while keeping `he`/`ar` `dir: 'rtl'`. Hebrew remains the product default.
- `a905afc6` (Laravel Dusk removal) — folded; `AppServiceProvider.php` no longer registers Dusk; `composer.lock` removes `laravel/dusk` + `php-webdriver/webdriver`.
- `b755e7b9` (Larastan) — folded; `phpstan/phpstan` + `larastan/larastan` + `iamcal/sql-parser` added to `composer.lock`.
- `f9f20dcb` + `24e387fb` (AGENTS.md) — folded; upstream's `AGENTS.md` accepted verbatim.
- `a9ca8d99`, `e774da53` (subscription entitlement / Stripe tax dataset) — folded; billing surface remains MVP-excluded by routing.


### Seam: hardening + compliance (Phase 7)

MVP lockdown polish and release gate wiring.

- `client/components/dashboard/UserDropdown.vue` — hide moderator-only Admin entry when `mvpMode=true` so non-MVP navigation never appears.
- `client/error.vue` — localized, direction-aware error shell with i18n keys for 403/404/500 and generic fallback.
- `client/i18n/lang/he.json` — Hebrew error-page copy (`errors.*`).
- `client/i18n/lang/en.json` — English fallback error-page copy (`errors.*`).
- `docs/deployment/docker.mdx` — Formy deployment section linking AGPL source-availability checklist.
- `docs/docs.json` — add deployment navigation entry for the AGPL compliance page.

### Seam: homepage LP (Phase 8)

Formy-owned Hebrew RTL marketing surface that fully replaces the upstream OpnForm landing page while keeping local-actor/non-local CTA routing behavior from Agent A and the integrated Agent B/C sections.

- `client/pages/index.vue` — full homepage replacement (layout `empty`, `root-redirect` middleware), cinematic hero + cockpit, conversion sections, pricing/testimonials/footer, reduced-motion hardening, and CTA `ref` routing matrix.
- `client/middleware/root-redirect.js` — homepage routing companion used by the replacement landing page.

### Seam: env-driven product naming (Phase 0 plumbing; per-file string swaps in Phases 4/5)

- `api/.env.example` — unchanged in Phase 0 (Formy overrides live in `api/.env.formy.example`). Future phases may introduce targeted edits; log them here when they land.
- `client/.env.example` — same treatment.

### Seam: sanctum stateful route allowlist (Phase 5d)

Upstream `api/config/sanctum-routes.php` enumerates the route names that may use cookie-based session auth. Formy adds the MVP dashboard + trash lifecycle endpoints so the Hebrew dashboard can call them under sessions.

- `api/config/sanctum-routes.php` — append `open.workspaces.forms.trashed`, `open.forms.restore`, `open.forms.force-delete`, `open.dashboard.forms.{index,visibility,rename}`. Names match the routes registered in the Phase 4/5 seams.

### Seam: test suite actor pinning (Phase 1)

Upstream tests rely on `actingAsUser`/`actingAsProUser` helpers which login via `POST /login` and return a JWT. When the host container exports `FORMY_ACTOR_PROVIDER=local` (dev local-actor mode), those helpers stop working because the actor provider short-circuits auth. Pinning the actor provider to `auth` for the test suite keeps upstream coverage green without leaking into production behavior. Twin enforcement at both the env layer and runtime config layer guards against either override path.

- `api/phpunit.xml` — set `FORMY_ACTOR_PROVIDER=auth` with `force="true"` so a host env export cannot override the test suite.
- `api/phpunit.xml` — set `FORMY_EMAIL_ALLOWED_SENDER_DOMAINS=formy.co.il,notionforms.io` so shipped templates (sent from formy.co.il) and the suite's own MAIL_FROM pass `SenderDomainPolicy`.
- `api/tests/TestCase.php` — call `config(['formy.actor_provider' => 'auth'])` in `setUp()` as a belt-and-suspenders guard against direct `config()` overrides in test bootstrap.

### Seam: locale pin for Pest suite (i18n hardening, 2026-04-28)

The upstream OpnForm Pest suite asserts on English copy emitted by controllers, validators, mailables, exception messages, and 2FA flows — roughly 141 `assertJsonFragment(['message' => '...'])` sites across 34 files. Formy's Hebrew-first product wraps response copy in `__()` for runtime localization, which would silently break those assertions whenever the active locale flips to `he`. Editing each assertion site would expand the upstream allowlist by 34 paths and lose regression safety on canonical English copy. Instead, we pin the application + translator locale to `en` for every Feature test in a single seam, so tests continue validating the English source-of-truth regardless of locale-wiring changes elsewhere.

- `api/tests/TestCase.php` — `setUp()` calls `$this->app->setLocale('en')` and `$this->app->setFallbackLocale('en')` so every Pest test (Feature + Unit, since `Pest.php` binds `Tests\TestCase` for `Feature/` and Unit tests `uses(\Tests\TestCase::class)` directly) runs against English translations.

Companion fixes for keys the Hebrew-i18n cycle introduced without backfilling English (verified against the pinned `en` test suite):

- `api/resources/lang/en/validation.php` — added `matrix.{must_be_array,invalid_row,row_required,invalid_column}` and `payment.{amount_required,amount_numeric,amount_min,currency_required,currency_invalid,stripe_account_required,stripe_account_invalid,description_string,metadata_array,unsupported}` blocks mirroring `resources/lang/he/validation.php`. Source callers in `api/app/Rules/MatrixValidationRule.php` and `api/app/Rules/PropertyValidators/PaymentPropertyValidator.php`.
- `api/resources/lang/en/messages.php` — drop trailing period from `form_payment.no_stripe_account` to match the canonical English copy asserted by `tests/Feature/Forms/FormPaymentTest.php`. Add `admin.cannot_disable_2fa_admin` (paired with the controller fix below).
- `api/resources/lang/he/messages.php` — add Hebrew companion `admin.cannot_disable_2fa_admin`.
- `api/app/Http/Controllers/Admin/AdminController.php::disableTwoFactorAuthentication` — switch from the copy-pasted `messages.admin.cannot_impersonate_admin` key to the new dedicated `messages.admin.cannot_disable_2fa_admin` key, and explicitly pass status `400` to `$this->error()` (defaults already to 400; explicit for assertion clarity).

### Seam: Hebrew language acceptance regression (Phase 3)

- `api/tests/Feature/Forms/FormTest.php` — append two Pest tests asserting that `POST /open/forms` accepts `language=he` and rejects unsupported language codes. Coverage protects the Hebrew-first product against upstream tightening of the language validator.

### Seam: public registration override (Formy ops)

OpnForm gates public sign-up on `app.self_hosted` (default `true`), which is the same flag that toggles ~15 unrelated cloud-mode behaviors (Stripe billing, telemetry, official templates, scheduler-self-hosted command, Google One-Tap, custom-code allowance, etc.). To open public sign-up on a self-hosted Formy instance without flipping any of those, we add a dedicated `formy.allow_public_registration` flag (env `FORMY_ALLOW_PUBLIC_REGISTRATION`, default false to preserve OpnForm behavior) that overrides only the registration gates. Toggle it on in operations where the operator wants an open SaaS-style sign-up; leave it off for invitation-only deployments.

Modified upstream files:

- `api/app/Http/Controllers/Auth/RegisterController.php` — `checkRegistrationAllowed()` short-circuits to allow registration when the override is on, before evaluating the self-hosted block.
- `api/app/Http/Controllers/Content/FeatureFlagsController.php` — surface `allow_public_registration` so the FE can react; suffix the cache key (`:apr_on`) so toggling the env var invalidates the cached payload immediately. Always emit a static `integrations.*` map (all true) and a sibling `integrations_configured.*` map derived from env credentials (zapier/google_sheets/telegram); suffix the cache key with a hash of the configured map (`:icfg_<sha1>`) so credential toggles invalidate cleanly. Visibility of integration cards in the FE is now decoupled from configurability — the FE always renders the registry and disables (with tooltip) cards whose admin-side credentials are missing. Already allowlisted under Phase 1/2 + Phase 5e seams.
- `client/middleware/self-hosted.js` — let the `register` route through when the flag is on (in addition to the existing invite-token escape hatch).
- `client/pages/register.vue` — render `<RegisterForm>` when the flag is on instead of the "Registration is not allowed in self host mode" notice.
- `client/components/pages/auth/components/RegisterForm.vue` — show the terms-of-service checkbox when the flag is on (parity with cloud-mode public sign-up).
- `client/components/pages/auth/components/LoginForm.vue` — expose the "Sign Up" link on the login page when the flag is on. Already allowlisted under the feature-flag reactivity hardening seam.
- `client/pages/index.vue` — homepage hero CTA: treat self-hosted-with-override as "open registration" so the CTA points to `/register` instead of `/login`. Already allowlisted under the Phase 8 homepage LP seam.

Formy-new files created under this seam (no allowlist entry required):

- `api/config/formy.php` — `allow_public_registration` config key (Formy-owned file).

### Enterprise code (out of bounds, always)

Formy must not ship or execute OpnForm Enterprise code unless a valid OpnForm Enterprise agreement explicitly allows the intended production SaaS use. `scripts/check-no-enterprise.sh` enforces that no `api/app/Enterprise` files are present in the runtime tree and that runtime API/client code does not reference `App\Enterprise\*` or `@enterprise`.

### Seam: Enterprise-code removal and future SSO boundary (2026-05-13)

Production-safe cleanup for the commercial Formy launch: remove OpnForm Enterprise OIDC source/tests/factories from the tree, replace live Enterprise-backed SSO endpoints with disabled/fallback responses, keep password/OAuth login working, and add a Formy-owned external-user factory so future Auth0/WorkOS SSO can provision users without depending on OpnForm Enterprise implementation code.

Touched files:

- `api/app/Enterprise/**/*` — removed proprietary OpnForm Enterprise OIDC implementation from the Formy runtime/release tree.
- `api/app/Enterprise/Oidc/Policies/IdentityConnectionPolicy.php` — explicit guard allowlist for deleting the upstream Enterprise OIDC policy file.
- `api/tests/Feature/Enterprise/**/*`, `api/tests/Unit/Enterprise/**/*`, `api/tests/TestHelpers/OidcTestHelpers.php`, `api/database/factories/IdentityConnectionFactory.php`, `api/database/factories/UserIdentityFactory.php`, `api/database/migrations/2025_11_17_105202_create_identity_connections_table.php`, `api/database/migrations/2025_11_17_105205_create_user_identities_table.php` — removed Enterprise-specific test/factory/schema code that depended on the deleted module.
- `api/tests/Feature/Enterprise/Oidc/IdentityConnectionPolicyTest.php` — explicit guard allowlist for deleting the upstream Enterprise OIDC policy test.
- `api/app/Http/Controllers/Auth/SsoController.php`, `api/app/Http/Controllers/Auth/OidcLinkController.php`, `api/app/Http/Controllers/Settings/OidcConnectionController.php` — retain route-compatible disabled/fallback responses without importing Enterprise classes.
- `api/app/Http/Controllers/Auth/LoginController.php` — ignore legacy `OIDC_FORCE_LOGIN`; password login remains available because Formy does not ship Enterprise SSO.
- `api/app/Http/Controllers/Content/FeatureFlagsController.php` — hard-disable `oidc.available`, `oidc.forced`, and `oidc.settings_enabled`.
- `api/config/plans.php`, `client/composables/useLandingContent.js`, `client/test/nuxt/settings-modal-tab-gating.spec.ts` — stop advertising SSO as a currently shipped Enterprise feature while retaining roadmap/auth-provider wording for a future Formy-owned Auth0/WorkOS integration.
- `api/app/Providers/AppServiceProvider.php`, `api/app/Providers/AuthServiceProvider.php`, `api/app/Models/User.php`, `api/app/Models/Workspace.php`, `api/app/Service/OAuth/OAuthUserService.php` — remove Enterprise namespace hooks and route OAuth user creation through a Formy-owned factory.
- `api/app/Service/Auth/ExternalUserFactory.php` — new Formy-owned external identity provisioning helper for OAuth today and Auth0/WorkOS later.
- `api/config/oidc.php`, `docs/configuration/oidc-sso.mdx`, `docs/configuration/environment-variables.mdx`, `docs/actor-abstraction.md` — remove legacy OIDC-force-login docs/config and document the future clean SSO boundary.
- `client/components/workspaces/settings/Modal.vue` — hide the SSO settings tab unless a future Formy-owned identity feature explicitly enables it.
- `api/resources/lang/he/messages.php`, `api/resources/lang/en/messages.php` — localized disabled-SSO API response text.
- `client/pages/open-source.vue`, `docs/deployment/agpl-compliance.mdx`, `scripts/check-no-enterprise.sh` — update compliance copy and strengthen the guard from MVP allowlist scanning to broad runtime scanning.

### Seam: AGPL source availability surface (2026-05-12)

User-facing source-code offer for Formy network deployments. Adds a Hebrew
`/open-source` legal page, exposes the source URL and build identifier through
public runtime config, links the page from public footers and the dashboard
sidebar, and narrows the Terms IP section so Formy brand/service assets stay
protected without restricting AGPL rights for OpnForm-derived software.

Touched files:

- `client/runtimeConfig.js` — expose `public.sourceCodeUrl` (env:
  `NUXT_PUBLIC_SOURCE_CODE_URL`) and `public.appVersion` for the source page;
  when the explicit URL is omitted and `APP_VERSION` is a deploy SHA, derive an
  immutable GitHub source archive URL from `NUXT_PUBLIC_SOURCE_REPO_URL`.
- `.github/workflows/deploy-prod.yml`, `docker/Dockerfile.client` — propagate
  the deploy commit SHA and source repository URL into the production client
  image so `/open-source` no longer renders `appVersion: dev` or a moving
  source URL after deploy; keep an explicit `NUXT_PUBLIC_SOURCE_CODE_URL` build
  argument for public source archives when the deployment repository itself is
  private.
- `client/.env.example`, `client/.env.formy.example` — document the source URL
  env vars; production should point them at an immutable release/tag/archive.
- `client/pages/open-source.vue` — new Hebrew source availability, attribution,
  AGPL/no-warranty, and contact surface.
- `client/pages/terms-conditions.vue` — Terms section 9 now distinguishes Formy
  brand/service assets from AGPL-covered software rights.
- `client/components/pages/OpenFormFooter.vue`,
  `client/components/landing/LandingFooter.vue`,
  `client/components/pages/templates/TemplatePageFooter.vue`,
  `client/components/layouts/BaseSidebar.vue` — expose a stable "קוד פתוח" link
  from public and authenticated surfaces.
- `client/i18n/lang/he.json`, `client/i18n/lang/en.json` — sidebar label key for
  the source link.
- `client/nuxt.config.ts`, `client/lib/seo/indexability-contract.js`,
  `client/scripts/seo-sitemap-smoke.mjs` — route cache + sitemap/smoke coverage
  for `/open-source`.
- `docs/deployment/agpl-compliance.mdx` — release checklist now includes
  `NUXT_PUBLIC_SOURCE_CODE_URL` and the user-facing `/open-source` check.
- `.github/workflows/formy-ci.yml`, `scripts/check-commercial-claims.sh` — fail
  CI if disabled SSO/OIDC/SAML is advertised as a currently available
  marketing/pricing feature before the future Formy-owned Auth0/WorkOS
  implementation ships.

No API business logic, schema, or Enterprise runtime behavior is altered.

### Seam: public-source hygiene and trademark boundary (2026-05-14)

Prepare Formy for source-available commercial releases without publishing
private operations or noisy generated artifacts. This seam keeps the deployable
AGPL-covered source complete, removes scanner-triggering placeholders from
examples/tests, and documents the brand boundary separately from software
license rights.

Touched files:

- `.gitignore` — ignore generated dependency caches, Python bytecode, and the disposable-domain runtime cache so they do not return to git.
- `.cursor/rules/docs.mdc` — use non-token placeholders in local docs examples.
- `api/.env.docker` — remove the blank `JWT_SECRET` placeholder because setup already generates it and Gitleaks treats the key name as suspicious.
- `api/storage/framework/disposable_domains.json`, `node_modules/.cache/nuxt/fonts/meta/bunny/meta.json`, `node_modules/.cache/nuxt/fonts/meta/fontshare/meta.json`, `node_modules/.cache/nuxt/fonts/meta/fontsource/meta.json`, `node_modules/.cache/nuxt/fonts/meta/google/meta.json`, `node_modules/.cache/nuxt/fonts/meta/googleicons/meta.json`, `python-sidecar/app/__pycache__/main.cpython-311.pyc` — remove generated/runtime artifacts from tracked source.
- `api/tests/Feature/Forms/FormIntegrationTest.php`, `docs/api-reference/integrations/create-webhook-integration.mdx`, `docs/api-reference/integrations/update-webhook-integration.mdx`, `docs/api-reference/integrations/webhook-security.mdx`, `docs/api-reference/integrations/list-webhook-events.mdx`, `docs/api-reference/integrations/delete-webhook-integration.mdx` — replace fake token-shaped webhook/auth examples with clearly non-secret placeholders.
- `docker-compose.dev.yml` — stop hard-coding reusable dev-only app/JWT secrets; local setup continues to generate them in `api/.env`.
- `docs/deployment/agpl-compliance.mdx`, `README.md`, `TRADEMARKS.md`, `scripts/build-public-source-archive.sh` — document and automate the preferred clean source-archive release model while reserving Formy brand/trademark identifiers.
- `.github/workflows/deploy-prod.yml` — gate production image builds behind an automated public source publication job. The job builds the clean source snapshot, scans it, pushes a `source-<commit>` tag to the public `CodePalAI/formy-source` repo through a limited deploy key, verifies the public tag archive URL, and then points production runtime config at that exact URL while keeping the private dev/deploy repo private.

### Seam: Hebrew-first product mode (2026-04-28)

Formy is a Hebrew-only product. All user-visible English on the client and all
literal user-visible strings on the API (controller responses, mail subjects /
bodies, notifications, validation rules, exceptions) are localized to Hebrew or
moved to grouped i18n keys.

Sources of truth:
- API: `api/resources/lang/he/messages.php` (Hebrew, primary). `api/resources/lang/en/messages.php` mirrors keys for graceful fallback only — `app.fallback_locale` is `he`.
- Client: `client/i18n/lang/he.json` extended with `app.seo` and `app.navbar`; component-local strings translated directly to Hebrew (Hebrew-only product mode, no per-string keys).

Formy-new files (no allowlist entry required):
- `api/resources/lang/he/{auth,passwords,verification,pagination,validation,messages}.php`
- `api/resources/lang/en/messages.php`

Modified upstream files: see the "Hebrew-first product mode" block in
`scripts/check-patches.sh` ALLOWLIST. Edits are limited to:
- swapping literal English strings to `trans('messages.<group>.<key>')` (PHP)
  or `$t('...')` / direct Hebrew literals (Vue/JS),
- localizing mail subjects + Blade body copy via `__()`,
- adding `reset_email_intro/action/outro` and `invalid_input` /
  `custom_logic_error` keys to `lang/{he,en}/{passwords,validation}.php`.

Additional upstream file under this seam:
- `api/resources/views/mail/form/email-notification.blade.php` — localize the edit-submission CTA label through `messages.mail.edit_submission_button` so notification emails use the same Hebrew terminology as the app.

No upstream business logic, schemas, or routes are altered.

### Seam: Hebrew-only product hardening (2026-04-28 wave 2)

Hardens the Hebrew-first seam into a Hebrew-only product:

- Locks runtime locale + direction. `@nuxtjs/i18n` exposes Hebrew as the only
  locale; `useAppDirection` forces RTL regardless of any future locale toggle;
  `app.vue` reads direction from the composable and language from `useI18n()`.
- API ignores `Accept-Language` — `Http/Middleware/SetLocale` always sets the
  app locale to `config('app.locale','he')`; `AnswerFormRequest` no longer
  switches locale based on form metadata.
- Form model `LANGUAGES` constant restricted to `['he']`; `FormFactory`
  defaults to `language='he'`, `layout_rtl=true`, Hebrew submit/refill/edit
  copy. Migration `2026_04_28_000000_lock_forms_to_hebrew_rtl.php` aligns
  existing rows + column defaults.
- Per-form locale switching removed from the runtime renderer:
  `OpenCompleteForm.vue` no longer sets/watches a per-form locale;
  `BlockRenderer.vue` always renders with `locale: 'he'`.
- Custom validation rules (`CssOnlyRule`, `CustomSlugRule`,
  `FormPropertiesRule`, `MatrixValidationRule`, `ValidPhoneInputRule`,
  `PropertyValidators/CorePropertyValidator`,
  `PropertyValidators/PaymentPropertyValidator`) emit `trans('validation.*')`
  keys instead of hardcoded English. New nested groups `custom_slug`, `phone`,
  `css`, `matrix`, `form_properties`, `property`, `payment` added to
  `api/resources/lang/he/validation.php`.
- Auth pages localized end-to-end via `$t('auth.*')`:
  `pages/{login,register}.vue`, `components/pages/auth/components/{Login,Register}Form.vue`,
  with `auth.login`, `auth.register`, `auth.password_reset`, `login_oauth`
  groups added to `client/i18n/lang/he.json`. `working_form.js` alerts
  switched to Hebrew literals.
- RTL hardening: `OpenForm.vue`, `OpenFormFocused.vue`, `forms/core/SliderInput.vue`
  now use `ltr:`/`rtl:` variants and `inset-inline-*` so absolute-positioned
  controls flip under Hebrew.
- Tests aligned: `useAppDirection.test.ts` rewritten to assert the
  Hebrew-only contract; `oidc-link-flow.spec.ts` stubs `useI18n`/`$t` for the
  now-i18n-aware `LoginForm`.

Wave 2 also retro-allowlists in-flight Hebrew localization sweeps from earlier
commits (`b520257c`, `2d384a53`) that translated dashboard, integrations,
settings (incl. 2FA), tables, admin, and AppSumo register surfaces. They are
pure label/copy localization with no behavior change.

Modified upstream files: see the "Seam: Hebrew-only product hardening
(2026-04-28 wave 2)" and "Hebrew-only product hardening — earlier in-flight
Hebrew migration sweeps" blocks in `scripts/check-patches.sh` ALLOWLIST.

Formy-new files created under this seam (no allowlist entry required):
- `api/database/migrations/2026_04_28_000000_lock_forms_to_hebrew_rtl.php`

No upstream business logic, schemas, or routes are altered.

### Seam: Hebrew-only product hardening — Wave 3 (2026-04-28)

Wave 3 finishes the burn-down of remaining English literals on the Nuxt
client and runs a full visual RTL audit so the dashboard, editor, admin,
billing, share, integrations, pricing/welcome, and form-renderer surfaces
all render in Hebrew with a true RTL layout regardless of browser locale.

Three concurrent migrations land under this seam:

- **i18n burn-down (English → `$t(...)` / Hebrew literals).** The
  `scripts/i18n-scan.mjs` ratchet drops from `--max 192` to `--max 0` in
  CI (`.github/workflows/formy-ci.yml`). Brand-name Latin (Stripe, GitHub,
  Slack, Telegram, Discord, Webhook, AppSumo, OAuth, OIDC, SAML, SSO,
  URL, API, JSON, CSS, HTML, iframe, Formy/OpnForm) is preserved per
  Formy brand policy. Code-sample placeholders embedded in the editor's
  custom-code blocks now use a Hebrew comment instead of the English
  "Hello World!" string.
- **Visual RTL pass (physical → logical Tailwind utilities).** A new
  `scripts/rtl-scan.mjs` flags physical-direction classes (`mr-/ml-/pr-/
  pl-`, `text-left/right`, `left-/right-`, `border-l/r`, `rounded-{tl,
  tr,bl,br,l,r}-`, `origin-left/right`) without an `ltr:`/`rtl:` (or
  Formy-custom `ltr-only:`/`rtl-only:`) variant partner, then a
  repository-wide rewrite swaps them for logical equivalents (`me-/ms-/
  pe-/ps-`, `text-end/start`, `end-/start-`, `border-e/s`, `rounded-
  {ss,se,es,ee,e,s}`). The scanner is wired into CI at `--max 0`. A new
  `client/test/unit/dom-direction-lock.test.ts` runtime test mounts a
  layout-shaped component and asserts that `:dir="direction"` resolves
  to `rtl` even if a non-Hebrew locale leaks through `useAppDirection`.
- **Hebrew typography polish.** `client/lib/utils.js`'s `formatNumber`
  switches from English `k`/`m` suffixes to `Intl.NumberFormat('he-IL',
  { notation: 'compact' })` so the dashboard view/submission counters
  read in native Hebrew compact notation (with a Hebrew-letter fallback
  for environments without `Intl` compact support). `client/css/app.css`
  retunes the `#app` font stack to `Heebo, Rubik, "Segoe UI Hebrew",
  "Arial Hebrew", system-ui, ...` so Hebrew glyphs always resolve to a
  true Hebrew face on macOS / iOS / Windows / Linux. Hebrew compound
  words use maqaf (e.g. `דו-שלבי`) consistently across `he.json`. A
  pinning vitest, `client/test/unit/format-number-hebrew.test.ts`,
  guards against future regressions to English compact suffixes.

Modified upstream files: see the "Seam: Hebrew-only product hardening —
Wave 3 (2026-04-28)" block in `scripts/check-patches.sh` ALLOWLIST.

Formy-new files created under this seam (no allowlist entry required):
- `scripts/rtl-scan.mjs`
- `client/test/unit/dom-direction-lock.test.ts`
- `client/test/unit/format-number-hebrew.test.ts`

No upstream business logic, schemas, or routes are altered.

### Seam: Hebrew-only product hardening — Wave 4 / API messages (2026-04-28)

Wave 4 closes the API-side English-leak gap that Wave 3 (client) left
behind. Hardcoded English `'message' => '...'` returns from middleware,
webhook, integration, and OAuth surfaces are routed through the existing
`api/resources/lang/{he,en}/messages.php` bundle via new top-level
groups (`middleware`, `webhook`, `integration_handler`,
`workspace_invite`, `oauth`). Pure i18n routing — no behavior change,
no schema/migration impact.

Internal-only error messages that never reach end users (e.g. the local-
actor dev-mode misconfiguration error in `ResolveActor.php`) are left in
English on purpose, since they surface only to operators reading
backend logs in a misconfigured environment.

Modified upstream files: see the "Wave 3 — API messages light pass"
block in `scripts/check-patches.sh` ALLOWLIST.

Formy-new files created under this seam (no allowlist entry required):
- `api/resources/lang/he/messages.php` (extended with the new groups)
- `api/resources/lang/en/messages.php` (extended with the new groups)

No upstream business logic, schemas, or routes are altered.

### Seam: Hebrew-only product hardening — Wave 5 (2026-04-28)

Wave 5 closes the final tail of the Hebrew/RTL burn-down on the form
builder + form-renderer surfaces that earlier waves did not cover.
Pure i18n routing + logical-Tailwind sweep — no behavior change, no
schema impact.

i18n / Hebrew copy:

- `client/components/open/forms/components/form-logic-components/ColumnCondition.vue` — operator/value placeholders routed through `form_logic.operator_placeholder` / `form_logic.value_placeholder`, plus a translated-fallback path for `form_logic.comparators.<key>` so logic-rule comparator names render in Hebrew.
- `client/components/open/forms/components/form-logic-components/ConditionEditor.client.vue` — `form_logic.operators.{and,or}` translation keys for the QueryBuilder operator labels.
- `client/components/open/forms/components/FormEditorErrorHandler.vue` — Hebrew copy on the editor error/empty states.
- `client/components/open/forms/components/FormStatusBadges.vue` — Hebrew status badge labels.
- `client/components/open/forms/components/ShareFormUrl.vue` — Hebrew copy on the share affordances.
- `client/components/open/forms/components/form-components/FormStructure.vue` — Hebrew copy on the structure panel.
- `client/components/open/forms/components/media/BlockMediaOptions.vue` — Hebrew copy on the media block options.
- `client/components/open/forms/fields/components/HiddenRequiredDisabled.vue` — Hebrew copy on the hidden/required/disabled toggles.
- `client/components/open/forms/fields/components/MatrixFieldOptions.vue` — Hebrew copy on the matrix field options.
- `client/components/open/forms/fields/components/MatrixPrefilledValues.vue` — Hebrew copy on the matrix prefilled values panel.
- `client/data/blocks_types.json` — block registry `title`, `default_block_name`, and `default_values.placeholder` translated to Hebrew so newly-inserted blocks come up with native Hebrew defaults end-to-end.

RTL / logical-Tailwind sweep on the form-input theme system:

- `client/composables/useAlert.js` — `pl-4` → `ps-4` on the rendered list inside structured alert descriptions.
- `client/lib/forms/themes/date-input.theme.js`
- `client/lib/forms/themes/focused-selector-input.theme.js`
- `client/lib/forms/themes/input-label.theme.js`
- `client/lib/forms/themes/mention-input.theme.js`
- `client/lib/forms/themes/option-selector-input.theme.js`
- `client/lib/forms/themes/phone-input.theme.js`
- `client/lib/forms/themes/v-checkbox.theme.js`
- `client/lib/forms/themes/v-select.theme.js` — drop paired `ltr:<physical>`/`rtl:<opposite-physical>` utilities (`ltr:pr-X rtl:pl-X`, `ltr:text-left rtl:text-right`, `ltr:border-l rtl:border-r`, etc.) in favor of logical equivalents (`pe-X`, `ps-X`, `text-start`, `border-s`, `border-e`). Avoids the documented anti-pattern (see `/memories/repo/rtl-tailwind-anti-pattern.md`) where the paired form actually pins to the same physical side under both directions and defeats auto-mirroring. The Vue Form theme system now mirrors automatically under the locked `dir="rtl"` without per-utility direction pairs.

Late Hebrew copy sweep (same wave):

- `client/components/app/Breadcrumb.vue` — Hebrew screen-reader label on the home crumb.
- `client/components/open/tables/components/OpenPayment.vue` — Hebrew copy on the payment-cell summary.
- `client/components/pages/admin/UserWorkspaces.vue` — Hebrew labels on the admin user-workspaces panel.
- `client/components/pages/forms/show/SocialShareButton.vue` — Hebrew copy on the social-share affordance.
- `client/components/tools/StopImpersonation.vue` — Hebrew copy on the stop-impersonation banner.
- `client/components/tools/query-builder/QueryBuilder.vue` — Hebrew default for the `whereText` prop (callers that pass `$t('form_logic.when')` are unaffected; the default only matters for non-form-builder consumers).
- `client/pages/forms/[slug]/show/stats.vue` — Hebrew labels on the form-stats summary tiles.
- `client/pages/templates/industries/[slug].vue` — Hebrew copy on the templates-by-industry browse page.
- `client/pages/templates/types/[slug].vue` — Hebrew copy on the templates-by-type browse page.

Modified upstream files: see the "Seam: Hebrew-only product hardening —
Wave 5 (2026-04-28)" block in `scripts/check-patches.sh` ALLOWLIST.

No upstream business logic, schemas, or routes are altered.

### Seam: Hebrew sweep — Wave 6 (2026-04-28)

Phase 3 / locale system. Pure user-facing copy moved through the trans()/useI18n() seam — no behavior, schema, or route changes. Adds locale keys under `messages.{oidc,notifications,integrations.*}`, `validation.form_stats.*`, and the `forms.{unsaved_changes_confirm,integrations,logic_confirmation,cleanings}` and `integrations.list_option` namespaces in `client/i18n/lang/{he,en}.json`.

Backend:

- `api/app/Http/Middleware/AuthenticateJWT.php`, `RedirectIfAuthenticated.php`, `RequireProPlan.php` — Hebrew copy via `trans()`.
- `api/app/Http/Requests/Auth/OAuthRedirectRequest.php`, `Integration/FormIntegrationsRequest.php`, `Workspace/CustomDomainRequest.php`, `Workspace/EmailSettingsRequest.php`, `FormStatsRequest.php` — validator messages routed through `trans('validation.*')`.
- `api/app/Http/Controllers/Settings/OidcConnectionController.php` — `messages.oidc.connection_already_exists`.
- `api/app/Integrations/Handlers/EmailIntegration.php`, `DiscordIntegration.php`, `SlackIntegration.php`, `TelegramIntegration.php`, `ZapierIntegration.php` — default subjects, section headers, and exception messages routed through `messages.notifications.new_submission`, `messages.integrations.{slack,telegram,zapier}.*`.
- `api/app/Integrations/Handlers/AbstractIntegrationHandler.php` — Phase 2 of the Formy PDF feature appends a single-line decorator call at the tail of `formatWebhookData()` that delegates to `\App\Services\Pdf\WebhookPdfPayloadDecorator::decorate($data, $form)`. The decorator lives entirely in the Formy namespace and appends `pdf_url` / `pdf_base64` when `pdf_settings.enabled=true` and `include_in_webhooks` is `'url'` or `'url+base64'`. Fail-soft: an exception never blocks webhook delivery; since 2026-10-16 it is reported to Sentry through `FailOpenReporter` (operation `pdf.webhook_attachment`) instead of logged-only.
- `api/app/Http/Controllers/Forms/PublicFormController.php` — Phase 2 of the Formy PDF feature appends a single `array_merge(...)` call at the tail of `answer()` that delegates to `\App\Services\Pdf\ThankYouPagePdfPayload::buildPayload($form, $rawSubmissionId)`. The payload class lives entirely in the Formy namespace and appends `pdf_url` / `pdf_expires_in` to the submission response when `pdf_settings.enabled=true` and `show_on_thank_you=true`. Fail-soft: an empty array is returned for any failure so the canonical submission response is preserved.
- `api/app/Service/Forms/FormSubmissionProcessor.php` — `shouldProcessSynchronously()` also returns true when `\App\Services\Pdf\ThankYouPagePdfPayload::isOffered($form)` (the same `pdf.enabled` + `pdf_settings.enabled` + `show_on_thank_you` gate as `buildPayload`). The link names the stored response, and a response left to the queue has no id when `answer()` returns, so before this a standard form never showed the button. Only the store runs in the request; the PDF render, notifications, webhooks and integrations stay queued.
- `api/app/Listeners/Forms/NotifyFormSubmission.php` — `messages.integration.unknown`.
- `api/app/Notifications/Forms/FormEmailNotification.php` — fallback subject `messages.notifications.new_submission`. Phase 2 of the Formy PDF feature extends the same entry to attach the rendered submission PDF (`MailMessage::attachData`) when `pdf.enabled=true` and the form has `pdf_settings.enabled=true` plus *either* `attach_to_owner_email` *or* `attach_to_respondent_email` toggled on. The upstream `EmailIntegration` uses one notification class for both flavors, so per-integration granularity is carried in `FormIntegration->data.attach_pdf`: when present it decides on its own, and the form-wide `attach_to_*` toggles are only the fallback for integrations that predate it. Failures during attachment are logged-only so the email itself never blocks on PDF read errors.
- `api/app/Rules/IntegrationLogicRule.php` — validator strings routed through `validation.integration_logic.*`.
- `api/resources/data/forms/templates/industries.json`, `types.json` — Hebrew template metadata sweep.

Client:

- `client/components/forms/heavy/components/CaptchaWrapper.vue`, `LogicConfirmationModal.vue` — captcha required + logic-confirmation copy.
- `client/components/global/transitions/SlidingTransition.vue` — Hebrew default for the directional slide.
- `client/components/open/integrations/components/IntegrationCard.vue`, `IntegrationModal.vue`, `IntegrationListOption.vue` — coming-soon, subscription, and upgrade-modal copy.
- `client/components/pages/NotFoundForm.vue`, `pages/forms/show/FormCleanings.vue` — Hebrew empty/upgrade copy.
- `client/pages/privacy-policy.vue`, `report-abuse.vue`, `subscriptions/success.vue`, `templates/index.vue`, `forms/[slug]/show/integrations/index.vue` — Hebrew SEO/page copy.

Modified upstream files: see the "Hebrew sweep 2026-04-28" block in `scripts/check-patches.sh` ALLOWLIST.

No upstream business logic, schemas, or routes are altered.

### Seam: Hebrew polish — Wave 7 (2026-04-29)

Hebrew quality polish across `client/i18n/lang/he.json` and `api/resources/lang/he/messages.php`. No new keys or behaviour changes — only copy edits to fix typos (`טופסים` → `טפסים`, `דו־שלבי` → `רב־שלבי` for multi-step), unify imperative voice to plural/gerund design language, replace awkward loanwords (`סקאלה` → `סולם`, `סליידר` → `מחוון`), correct wrong words (`חושפת` → `מבהירה`, `תפסו` → `אספו`, `הוגעה` → `הגיעה`, `מלאים מראש` → `ממולאים מראש`), normalize singular `שלך`/`לך` to plural respectful `שלכם`/`לכם` in user-facing emails and prompts, and align brand text to `Formy`.

Also retro-allowlists three earlier-localized upstream controllers that were not previously listed:

- `api/app/Http/Controllers/Content/FileUploadController.php` — upload-security messages routed through `trans('messages.form.*')`.
- `api/app/Http/Controllers/Content/UnsplashController.php` — Unsplash error responses routed through `trans('messages.content.unsplash.*')`.
- `api/app/Http/Controllers/Forms/FormStatsController.php` — `Unknown` meta sentinel normalized to `__unknown__` and translated client-side via `validation.form_stats.unknown`.

Modified upstream files: see the "Hebrew localization (initial wave)" entry in `scripts/check-patches.sh` ALLOWLIST. Pure copy edits in already-allowlisted locale bundles.

No upstream business logic, schemas, or routes are altered.

### Seam: Hebrew hardening — Wave 10 (2026-04-29)

Last-mile cleanup for remaining user-visible English literals and locale
fallbacks on open-form/editor surfaces.

- `client/components/open/tables/components/OpenDate.vue` — date-range connector `to` localized to Hebrew (`עד`).
- `client/components/open/editors/UndoRedo.vue` — tooltip labels localized (`Undo`/`Redo` -> `ביטול`/`ביצוע מחדש`).
- `client/components/pages/OpenFormFooter.vue` — footer link labels localized to Hebrew; brand label aligned to `Formy`.
- `client/pages/forms/[slug]/index.vue` — open-form document lang fallback switched from `en` to `he`.
- `client/components/forms/heavy/components/CaptchaWrapper.vue` — captcha language fallback switched from `en` to `he`.
- `client/app.vue` — app-name fallback aligned from `OpnForm` to `Formy` for Hebrew-first brand consistency.

Modified upstream files: see the "Hebrew hardening — Wave 10 (2026-04-29)"
block in `scripts/check-patches.sh` ALLOWLIST.

No upstream business logic, schemas, or routes are altered.

### Seam: Hebrew hardening — Wave 11 (2026-04-29)

JS-side user-visible literals the `i18n-scan` ratchet cannot see (it only
walks template/attribute strings). Hebrew copy only — no behaviour change.

- `client/composables/forms/useFormLogic.js` — five validation messages
  rendered by `LogicConfirmationModal` when the FormEditor surfaces logic
  errors (missing conditions / missing actions / non-array condition group
  children / invalid action configuration / invalid condition configuration).
- `client/composables/lib/vForm/Form.js` — `Form.errorMessage` static used
  by `extractErrors()` as the generic fallback whenever the API response
  carries neither `errors` nor `message`.

Modified upstream files: see the "Hebrew hardening — Wave 11 (2026-04-29)"
block in `scripts/check-patches.sh` ALLOWLIST.

No upstream business logic, schemas, or routes are altered.

### Seam: Hebrew hardening — Wave 12 (2026-04-29)

Bulk Hebrew sweep over user-visible English literals reachable through
`alert.success/error/info/confirm` calls, `||`/`??` fallback defaults,
ternary tooltip texts, and `:text=` attribute literals — none of which
are caught by the i18n-scan ratchet (which only walks template text +
fixed attribute names). Hebrew copy only; no behaviour change.

Files in this wave (all already on the upstream-diff allowlist except
`ProTag.vue`, `HasError.vue`, and `CustomBlock.vue`, which are added
this wave for the first-time upstream-fallback edit):

- User settings: `Account.vue`, `AccessTokens.vue`, `AccessTokenModal.vue`,
  `Connections.vue`, `ConnectionModal.vue`, `ProviderWidgetModal.vue`,
  `two-factor-auth/Index.vue`.
- Open form chrome: `OpenTable.vue`, `IntegrationCard.vue`,
  `IntegrationWrapper.vue`, `NotificationsMessageActions.vue`,
  `TableColumnManager.vue`, `FormExportModal.vue`.
- Workspace settings: `Domains.vue`.
- Forms heavy/payment: `PaymentInput.client.vue`.
- Auth surfaces: `LoginForm.vue`, `RegisterForm.vue`,
  `TwoFactorVerificationModal.vue`.
- Misc: `RegenerateFormLink.vue`, `YearlyUpgradeModal.vue`,
  `pages/forms/[slug]/index.vue` (SEO title fallback).
- New allowlist entries: `client/components/app/ProTag.vue` (Pro tooltip
  fallback), `client/components/forms/core/validation/HasError.vue`
  (sub-error header fallback), `client/components/pages/notion/CustomBlock.vue`
  (Notion upgrade card title fallback).

No upstream business logic, schemas, or routes are altered.

### Seam: Hebrew hardening — Wave 12 (2026-04-29)

Retroactive allowlist of three Formy modifications that were committed
earlier without an allowlist entry. No new behaviour is introduced; this
entry only brings `scripts/check-patches.sh` into agreement with the
working tree.

- `client/app.config.ts` — Nuxt UI palette mapped to Formy brand/accent
  scales (Heebo-first typography surfaces).
- `client/components/global/transitions/VTransition.vue` —
  reduced-motion-aware transitions backed by
  `usePreferredReducedMotion` from `@vueuse/core`.
- `client/package.json` — adds Heebo, Tiptap, and `@vueuse/core`
  runtime dependencies (already mirrored in `package-lock.json`).

Modified upstream files: see the "Hebrew hardening — Wave 12 (2026-04-29)"
block in `scripts/check-patches.sh` ALLOWLIST.

No upstream business logic, schemas, or routes are altered.

### Seam: OpnForm parity — publish CTA simplification (2026-04-29)

Reverts Formy's earlier dual-CTA + `PublishFormModal` divergence on the
form-editor navbar back to upstream OpnForm's single Save button shape.
The custom modal mounted but rendered hidden (Vue `nextSibling` teleport
errors and a duplicated description), so clicks appeared to do nothing.
Visibility transitions (draft / public / closed) continue to live in
Form Settings → Form Information, exactly as upstream.

- `client/components/open/forms/components/FormEditorNavbar.vue` — single
  primary CTA. Label flips by `form.visibility`:
  `editor.save.publish_form` ("פרסום הטופס") when `public`,
  `editor.save.save_changes` ("שמירת שינויים") otherwise. Removed the
  Formy-added "save and close as draft" outline button and the
  "publish modal" CTA. Emits narrowed to `['go-back', 'save-form']`;
  `savingMode` prop dropped. `Cmd+S` shortcut preserved.
- `client/components/open/forms/components/FormEditor.vue` — removed the
  `<PublishFormModal>` mount and its import; navbar now binds only
  `@save-form="manualSave"` and `@go-back="goBack"`. Dropped
  `showPublishModal`, `saveAndClose()`, `openPublishModal()` and the
  related autosave guards on `workingFormStore.publishInFlight` /
  `saveAndCloseInFlight`. `proceedWithSave()` edit-mode branch
  collapses to a single `runSilentSave('silent')` call. The
  `savingMode` ref simplifies to `null | 'silent' | 'manual'`.
- `client/components/open/forms/components/form-components/PublishFormModal.vue`
  — deleted. The component is no longer referenced anywhere.
- `client/i18n/lang/{he,en}.json` — adds `editor.save.publish_form`
  ("פרסום הטופס" / "Publish Form").

Modified upstream files: covered by the existing
"Phase 3 — i18n / RTL foundation (editor shell …)" allowlist block in
`scripts/check-patches.sh` for `FormEditor.vue` and
`FormEditorNavbar.vue`. The deleted `PublishFormModal.vue` was a
Formy-new file (not present at the pin) and so requires no allowlist
entry.

No upstream business logic, schemas, or routes are altered.

### Seam: SEO foundations (2026-04-29)

Brand-wide SEO uplift to make Formy crawlable, share-card-friendly, and
schema-rich without altering any upstream business logic, routes, or
schemas. Hebrew-first metadata and a single source of truth for canonical
URLs / Open Graph defaults via `useOpnSeoMeta`. New SEO config namespaces
land under `formy.seo.*` (BE) and `runtimeConfig.public.seo.*` (FE).

- `client/composables/useOpnSeoMeta.js` — extends the Formy SEO helper to
  inject `<link rel="canonical">`, `og:url`, `og:locale`, `og:site_name`,
  `og:image{,Width,Height,Type}`, `twitter:card`, `twitter:site/creator`
  defaults (driven from `runtimeConfig.public.seo.*` + `appUrl`). Caller-
  provided keys still win.
- `client/sitemap.js` — adds `lastmod` to all entries, a static-marketing
  URL set (`/`, `/pricing`, `/ai-form-builder`, `/templates`,
  `/integrations`, `/privacy-policy`, `/terms-conditions`), local Hebrew
  template-detail URLs sourced from the same catalogs used by the rendered
  template pages, and a wider `exclude` list for gated routes.
- `client/server/plugins/embeddable.js` — emits `X-Robots-Tag: noindex,
  nofollow` on non-production hosts, while treating `formy.co.il` and
  `www.formy.co.il` as the only indexable production hosts even if env wiring
  drifts. Known preview/local hosts stay blocked; production requests that reach
  Nuxt through an internal proxy host fall back to the configured production
  `NUXT_PUBLIC_APP_URL`, even when the runtime env drifts. On indexable
  production hosts, it clears stale global robots headers from public sitemap
  surfaces while preserving route-level noindex rules.
- `client/app.vue` and `client/server/routes/robots.txt.js` — use the same
  host-based production indexability contract for robots meta and dynamic
  `robots.txt`; preview hosts return a full-host `Disallow: /` even if the
  build env is set to production.
- `amplify.yml` — production builds export `NUXT_PUBLIC_ENV=production`,
  `NUXT_PUBLIC_APP_URL=https://formy.co.il`, and `SEO_REQUIRE_PRODUCTION=true`
  in the same shell command that runs the SEO env validator and Nuxt build, so
  the committed local `.env` cannot noindex production.
- `client/pages/[...all].vue` — 404 page localized to Hebrew via
  `t('errors.status.404')`/`t('errors.go_home')`; explicit `noindex,
  follow`.
- `client/pages/forms/[slug]/show/submissions.vue` — title + noindex via
  i18n keys (`forms.submissions_page.seo_title{,_with_form}`).
- `api/app/Http/Controllers/Content/SitemapController.php` — adds
  `lastmod`/`changefreq`/`priority` to template entries and emits public
  form URLs gated by `formy.seo.expose_public_forms`.

Formy-only additions (no allowlist needed):
- `client/server/routes/robots.txt.js` — dynamic `robots.txt` with absolute
  Sitemap URL; non-prod responds `Disallow: /`.
- `api/config/formy.php` — adds the `seo.expose_public_forms` toggle.

Modified upstream files: see the "Seam: SEO foundations (2026-04-29)" block
in `scripts/check-patches.sh` ALLOWLIST.

No upstream business logic, schemas, or routes are altered.

### Seam: Server-side PDF pipeline (2026-04-29) — production driver provisioning

Operational follow-up to the Phase 2 PDF delivery channels (owner email,
respondent email, webhook payload, thank-you button). All five channels
already work today against the `null` driver (placeholder bytes); this
seam wires the production driver — `BrowsershotPdfDriver` (headless
Chromium via `spatie/browsershot`) — and provisions the alpine runtime
image with Chromium + Hebrew fonts so PDFs render correctly under the
locked `dir="rtl"` product mode.

- `api/composer.json` — adds `spatie/browsershot` to `require`. The
  `BrowsershotPdfDriver` is wrapped in a `class_exists()` guard so the
  package being absent throws a controlled `RuntimeException` ("Run
  `composer require spatie/browsershot` …") only when the master
  config gate is on AND the driver is `browsershot`. With the package
  installed and `FORMY_PDF_DRIVER="null"` (current dev/CI default), no
  behavior changes.
- `api/composer.lock` — pin update tracking the new dependency.
- `docker/Dockerfile.api` — runtime stage adds `chromium`, `nss`,
  `freetype`, `harfbuzz`, `ca-certificates`, `font-noto`, and
  `font-noto-hebrew` via `apk add` so Chromium can launch with proper
  Hebrew glyph coverage. Sets `FORMY_PDF_CHROME_PATH=/usr/bin/chromium`
  so `BrowsershotPdfDriver`'s `setChromePath` picks it up automatically.
  Since 2026-11-21 puppeteer is no longer installed globally and
  unpinned (`npm install -g puppeteer`): the image copies
  `docker/formy-pdf/package.json` and its `package-lock.json` into
  `/opt/formy-pdf` and runs `npm ci --ignore-scripts` there, so every
  build gets the same puppeteer (25.18.1) and dependency tree, checked
  against the lockfile's integrity hashes, and no install script runs.
  `FORMY_PDF_NODE_MODULE_PATH=/opt/formy-pdf/node_modules` points the
  runner at it, so neither a render nor the batch's shared Chromium
  (the `serve` action of `api/resources/pdf/isolated-browser.cjs`)
  spawns `npm root -g` to find puppeteer. 25.18.1 is what production's
  last uncached `npm install -g puppeteer` resolved (deploy-prod run
  44895010792, 2026-11-21). The next build step runs
  `docker/formy-pdf/check-install.cjs`, which fails the build unless
  puppeteer resolves through `NODE_PATH` from `/opt/formy-pdf/node_modules`
  at exactly the pinned version and the install is root-owned with
  nothing group- or world-writable; no CI job builds this image. To move
  to another puppeteer, change the version in `package.json`, regenerate
  the lockfile with the image's npm
  (`npm install --package-lock-only --ignore-scripts`), and rerun the PDF
  equivalence check.

Formy-only additions (no allowlist needed): `docker/formy-pdf/package.json`,
`docker/formy-pdf/package-lock.json` and `docker/formy-pdf/check-install.cjs`
(the PDF runner's pinned Node dependencies and their build-time check).

Modified upstream files: see the "Seam: Server-side PDF pipeline
(2026-04-29)" block in `scripts/check-patches.sh` ALLOWLIST.

To flip dev to real PDFs once the api container is rebuilt
(`docker compose -f docker-compose.dev.yml -f docker-compose.formy.yml
build api`), set `FORMY_PDF_DRIVER="browsershot"` in `.env` and restart
the api service. Test/CI continues to use `null` for speed.

No upstream business logic, schemas, or routes are altered.

### Seam: Hebrew default workspace name (2026-04-29)

Auto-provisioned workspaces — created when a user signs up without an
invite, when the last workspace they belonged to is removed, or when
`EnsureUserHasWorkspace` re-provisions a missing workspace — now come up
named `סביבת העבודה שלי` instead of the upstream English literal
`'My Workspace'`. Pure UX/copy change; same Hebrew string is used by both
seeds so newly-created and re-provisioned workspaces are indistinguishable
to the user.

- `api/app/Service/WorkspaceInviteService.php` — Hebrew literal on the
  invite-less default-workspace branch (icon unchanged).
- `api/app/Traits/EnsureUserHasWorkspace.php` — Hebrew literal on the
  re-provisioning path.
- `api/tests/Unit/Service/WorkspaceInviteServiceTest.php` — assertion
  pinned to the Hebrew literal.
- `api/tests/Feature/Workspaces/EnsureUserHasWorkspaceTest.php` —
  assertions and `where('name', …)->exists()` guards pinned to the
  Hebrew literal across all detach / leave / guest-removal / direct-trait
  scenarios.

Modified upstream files: covered by the existing
"Phase 1 — BE actor swap" allowlist block (`WorkspaceInviteService.php`
already listed) plus the new `EnsureUserHasWorkspace.php` /
`EnsureUserHasWorkspaceTest.php` entries in `scripts/check-patches.sh`
ALLOWLIST.

No upstream business logic, schemas, or routes are altered.

### Seam: Form-input dark-mode contrast polish (2026-04-30)

The form preview / public form render uses `dark:bg-notion-dark-light`
(#2e2e2e) for input backgrounds with `dark:border-neutral-600` and a
`placeholder-neutral-500`. Against the form's custom dark-mode page
color (often a deep navy/indigo), inputs were blending into the page
chrome and the placeholder text read as low-contrast gray. This seam
brightens the dark-mode `default` and `simple` variants on the form
input theme system without altering light mode, the `notion`/`minimal`/
`transparent` variants, or any non-color behavior:

- Body text: `dark:text-neutral-300` → `dark:text-neutral-100`.
- Placeholder: `dark:placeholder-neutral-500` → `dark:placeholder-neutral-400`
  (and likewise on `v-select`'s placeholder slot).
- Border: `dark:border-neutral-600` → `dark:border-neutral-500/80` plus a
  matching `dark:hover:border-neutral-400` affordance.
- A subtle dark-only inset highlight
  (`dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)]`) and a
  `transition-colors duration-150` for the hover/focus border swap.

Touched themes:

- `client/lib/forms/themes/text-input.theme.js`
- `client/lib/forms/themes/text-area-input.theme.js`
- `client/lib/forms/themes/date-input.theme.js`
- `client/lib/forms/themes/phone-input.theme.js`
- `client/lib/forms/themes/v-select.theme.js`
- `client/lib/forms/themes/file-input.theme.js`

`date-input.theme.js`, `phone-input.theme.js`, and `v-select.theme.js`
are already on the allowlist (RTL / logical-Tailwind sweep on the
form-input theme system, Wave 5). The remaining three are added in the
"Seam: Form-input dark-mode contrast polish (2026-04-30)" block in
`scripts/check-patches.sh` ALLOWLIST.

No upstream business logic, schemas, or routes are altered.

### Seam: Public-form visual uplift (2026-07-01)

Elevates the look of every *live* public form (new and existing) toward a
more polished, product-grade presentation. All changes are respondent-facing
rendering only — no schema, route, or business-logic changes beyond the
progress-bar default described below.

- **Card surface.** The classic renderer (`OpenForm.vue`) and focused
  renderer (`OpenFormFocused.vue`) now wrap the interactive form content in a
  card (background, hairline ring, soft shadow, generous padding). The card
  radius tracks the form's own `border_radius`. It is skipped entirely when
  the form sets `transparent_background` so embeds and custom page
  backgrounds still show through. The focused card is slightly translucent
  with a backdrop blur so it reads well over full-screen cover imagery.
- **Submit button.** `OpenFormButton.vue` gains a subtle hover lift +
  shadow (`hover:-translate-y-0.5 hover:shadow-lg`), transitioned via the
  existing `t-fast` utility and disabled under the global reduced-motion
  guard.
- **Inputs.** The form-input theme objects switch the base transition from
  `transition-colors duration-150` to `transition duration-200` (smoother
  border/shadow/colour changes without animating textarea resize), and the
  select control (`v-select`) gains a keyboard `focus-within` ring — closing
  a real a11y gap where focusing a select showed no indicator until opened.
- **Progress bar on by default.** `initForm()` and `setFormDefaults()` now
  default `show_progress_bar` to `true`; a companion migration flips the
  column default and backfills existing rows. `FormProgressbar.vue` gains a
  guard that hides the bar on classic single-page forms with zero required
  fields (where it would otherwise sit permanently at 100%).

Touched upstream files:

- `client/components/open/forms/OpenForm.vue` (allowlisted — RTL seam)
- `client/components/open/forms/OpenFormFocused.vue` (allowlisted — RTL seam)
- `client/components/open/forms/OpenFormButton.vue` (added to ALLOWLIST here)
- `client/components/open/forms/FormProgressbar.vue` (added to ALLOWLIST here)
- `client/composables/forms/initForm.js` (allowlisted — Hebrew defaults)
- `client/lib/forms/themes/{text-input,text-area-input,phone-input,date-input,v-select}.theme.js`
  (all allowlisted — dark-mode-contrast / RTL seams)

`OpenFormButton.vue` and `FormProgressbar.vue` are added to the
`scripts/check-patches.sh` ALLOWLIST under the matching
"Seam: Public-form visual uplift (2026-07-01)" comment block. The companion
migration is a Formy-owned new file and is always allowed.

No upstream business logic, schemas, or routes are altered beyond the
`show_progress_bar` default flip described above.

### Seam: Formy CI alignment (2026-05-01)

The legacy upstream pipeline `.github/workflows/ci-cd.yml` is bumped from
PHP 8.2 → 8.3 across the `code_lint`, `tests` matrix, and
`production-deploy` jobs to match the production runtime
(`docker/Dockerfile.api` builds on `php:8.3-cli` / `php:8.3-fpm-alpine`)
and the locked composer dependencies — `spatie/macroable`,
`spatie/laravel-data`, `maennchen/zipstream-php`,
`spatie/php-structure-discoverer`, `spatie/ray` — all of which require
PHP `^8.3`. With 8.2 the legacy pipeline either fails immediately at
`composer install` or, when run with `--ignore-platform-reqs`, dies at
runtime as soon as Pest loads an 8.3-only class. No behavior change to
the application; this is a CI-only alignment.

Touched files:

- `.github/workflows/ci-cd.yml`

Allowlisted under "Seam: Formy CI alignment (2026-05-01)" in
`scripts/check-patches.sh` ALLOWLIST.

No upstream business logic, schemas, or routes are altered.

### Seam: Discord notifications muted (2026-05-01)

The upstream `.github/workflows/discord-notifications.yml` workflow runs
on every `push` to `main`, `pull_request`, `issues`, and `release` event
and posts to a Discord channel via `Ilshidur/action-discord@0.3.2`,
which requires `secrets.DISCORD_WEBHOOK`. Formy does not run a Discord
channel for this fork and the webhook secret is not provisioned, so
every trigger produced a red "Send Discord notification" job on every
push/PR/issue/release. The fix keeps the upstream `on:` triggers and the
file structure intact (so YAML linters still resolve event contexts and
the diff against upstream stays minimal) but gates every job with
`if: ${{ false && <upstream condition> }}`, so the workflow never
executes any Discord step. Re-enable by removing the `false &&` guards
and provisioning `secrets.DISCORD_WEBHOOK`.

Touched files:

- `.github/workflows/discord-notifications.yml`

Allowlisted under "Seam: Discord notifications muted (2026-05-01)" in
`scripts/check-patches.sh` ALLOWLIST.

No upstream business logic, schemas, or routes are altered.

### Seam: upstream ci-cd pipeline muted (2026-05-01)

The legacy upstream `.github/workflows/ci-cd.yml` workflow ran on every
push to `main`, every PR, and every tag, duplicating the formy fork's
own CI (`.github/workflows/formy-ci.yml` covers lint, guardrails,
tests, build) and trying to deploy to Vapor/Amplify/Docker Hub via
secrets we don't provision (`AMPLIFY_DEPLOY_URL`, `VAPOR_API_TOKEN`,
`DOCKER_API_REPO`, `DOCKER_UI_REPO`, `DOCKER_USERNAME`,
`DOCKER_ACCESS_TOKEN`). The "Triggers Deployment (Vapor & Amplify)" job
failed on every push because `curl -X POST -d {} ""` against the empty
Amplify deploy URL returned `curl: (3) URL rejected: Malformed input to
a URL function`. The fork's deployments are handled exclusively by
`.github/workflows/deploy-prod.yml`. The fix keeps the upstream `on:`
triggers and the file shape intact (so YAML linters still resolve event
contexts and the diff against upstream stays minimal) but gates every
job with `if: false` (or `if: ${{ false && <upstream condition> }}` on
jobs that already had an `if:`), so no upstream job executes. Re-enable
individual jobs by removing the `false &&` / `if: false` guards and
provisioning the matching secrets.

Touched files:

- `.github/workflows/ci-cd.yml`

Allowlisted under "Seam: Formy CI alignment (2026-05-01)" /
"Seam: upstream ci-cd pipeline muted (2026-05-01)" in
`scripts/check-patches.sh` ALLOWLIST.

No upstream business logic, schemas, or routes are altered.

Deleted on 2026-11-28 (Tomer's cost review). Muted, it still started a
skipped run on every push to `api/**` and `client/**` and on every PR, next to
`formy-ci.yml`'s real one, and its pgsql + mysql matrix tested a database
Formy does not run. Nothing depended on its job names. `scripts/check-patches.sh`
ignores a deleted upstream file, so the allowlist entry is only history now. At
the next upstream bump, keep the file deleted rather than merging upstream's
changes to it.

### Seam: test assertions for localized messages and stripe config (2026-05-01)

Upstream feature tests aligned with the Hebrew-localized error messages and the services.stripe.{key,secret} config seam used by the billing.enabled feature flag. Pure assertion alignment with prior Hebrew-only product hardening + Paddle→Stripe Cashier cutover seams; no behavior change.

Touched files:

- `api/tests/Feature/EmailChangeThrottlingTest.php`

Added 2026-05-01 via `scripts/allowlist-patch.sh`.

### Seam: OpnForm → Formy brand sweep on upstream-shared assets (2026-05-03)

Application name and marketing/help/repo URLs are rebranded from OpnForm
to Formy across upstream-shared user-visible assets that aren't already
covered by the Hebrew-only seams. The change is a literal text/URL swap
(`OpnForm` → `Formy`, `https://github.com/OpnForm/OpnForm` →
`https://github.com/CodePalAI/formy`, `https://help.opnform.com` /
`https://opnform.com` / `api.opnform.com` / `https://twitter.com/opnform` /
`https://feedback.opnform.com` → `https://formy.co.il`) executed by the
2026-05-03 perl one-liner pass. No behavior or schema change. Touched
files cluster into three groups:

1. Non-`he`/`en` i18n bundles. Formy is Hebrew-only at runtime
   (`client/composables/useAppDirection.js` locks the locale), so these
   bundles are dormant — the `app.name` value still flows through
   `client/i18n` lookups when an upstream `$t('app.name')` reference is
   evaluated against a fallback locale. The brand swap keeps every
   bundle internally consistent.
2. Mintlify `docs/` content (api-reference, configuration, contributing,
   deployment, front-end, snippets, introduction, tech-stack). These
   power the public docs site and must reflect Formy branding and our
   GitHub fork URL.
3. Embeddable widget bundles (`client/public/widgets/embed.js`,
   `client/public/widgets/embed-min.js`) where the iframe `title`
   attribute is the only user-visible string, plus
   `client/opnform.config.js` whose `links.*` URLs are surfaced by the
   upstream sidebar/navbar.

Touched files:

- `client/i18n/lang/bn.json`
- `client/i18n/lang/ca.json`
- `client/i18n/lang/cs.json`
- `client/i18n/lang/de.json`
- `client/i18n/lang/es.json`
- `client/i18n/lang/eu.json`
- `client/i18n/lang/fr.json`
- `client/i18n/lang/gl.json`
- `client/i18n/lang/hi.json`
- `client/i18n/lang/hu.json`
- `client/i18n/lang/it.json`
- `client/i18n/lang/ja.json`
- `client/i18n/lang/jv.json`
- `client/i18n/lang/ko.json`
- `client/i18n/lang/mr.json`
- `client/i18n/lang/nl.json`
- `client/i18n/lang/pa.json`
- `client/i18n/lang/pl.json`
- `client/i18n/lang/pt.json`
- `client/i18n/lang/ru.json`
- `client/i18n/lang/sk.json`
- `client/i18n/lang/sr.json`
- `client/i18n/lang/sv.json`
- `client/i18n/lang/ta.json`
- `client/i18n/lang/te.json`
- `client/i18n/lang/tr.json`
- `client/i18n/lang/uk.json`
- `client/i18n/lang/ur.json`
- `client/i18n/lang/vi.json`
- `client/i18n/lang/zh.json`
- `client/opnform.config.js`
- `client/public/widgets/embed.js`
- `client/public/widgets/embed-min.js`
- `docs/api-reference/api-keys.mdx`
- `docs/api-reference/changelog.mdx`
- `docs/api-reference/endpoint/open-forms-list.mdx`
- `docs/api-reference/forms/create-form.mdx`
- `docs/api-reference/forms/delete-form.mdx`
- `docs/api-reference/forms/get-form.mdx`
- `docs/api-reference/forms/list-workspace-forms.mdx`
- `docs/api-reference/forms/update-form.mdx`
- `docs/api-reference/integrations/create-webhook-integration.mdx`
- `docs/api-reference/integrations/delete-webhook-integration.mdx`
- `docs/api-reference/integrations/list-form-integrations.mdx`
- `docs/api-reference/integrations/list-webhook-events.mdx`
- `docs/api-reference/integrations/update-webhook-integration.mdx`
- `docs/api-reference/integrations/webhook-security.mdx`
- `docs/api-reference/introduction.mdx`
- `docs/api-reference/openapi.yaml`
- `docs/api-reference/submissions/create-submission.mdx`
- `docs/api-reference/submissions/delete-submission.mdx`
- `docs/api-reference/submissions/export-status.mdx`
- `docs/api-reference/submissions/export-submissions-csv.mdx`
- `docs/api-reference/submissions/list-submissions.mdx`
- `docs/api-reference/submissions/update-submission.mdx`
- `docs/api-reference/workspace-users/add-workspace-user.mdx`
- `docs/api-reference/workspace-users/cancel-workspace-invite.mdx`
- `docs/api-reference/workspace-users/leave-workspace.mdx`
- `docs/api-reference/workspace-users/list-workspace-invites.mdx`
- `docs/api-reference/workspace-users/list-workspace-users.mdx`
- `docs/api-reference/workspace-users/remove-workspace-user.mdx`
- `docs/api-reference/workspace-users/resend-workspace-invite.mdx`
- `docs/api-reference/workspace-users/update-workspace-user-role.mdx`
- `docs/api-reference/workspaces/create-workspace.mdx`
- `docs/api-reference/workspaces/delete-workspace.mdx`
- `docs/api-reference/workspaces/list-workspaces.mdx`
- `docs/api-reference/workspaces/update-workspace.mdx`
- `docs/configuration/aws-s3.mdx`
- `docs/configuration/custom-domain.mdx`
- `docs/configuration/email-setup.mdx`
- `docs/configuration/environment-variables.mdx`
- `docs/configuration/oauth-setup.mdx`
- `docs/configuration/oidc-sso.mdx`
- `docs/configuration/subdomain-redirect.mdx`
- `docs/contributing/bounties.mdx`
- `docs/contributing/getting-started.mdx`
- `docs/contributing/new-form-block.mdx`
- `docs/contributing/new-integration.mdx`
- `docs/deployment/cloud-vs-self-hosting.mdx`
- `docs/deployment/docker-development.mdx`
- `docs/deployment/local-deployment.mdx`
- `docs/front-end/forms.mdx`
- `docs/introduction.mdx`
- `docs/snippets/cloud-version.mdx`
- `docs/tech-stack.mdx`

No upstream business logic, schemas, or routes are altered.

### Seam: Computed (formula) field type (2026-05-03)

Adds backend + frontend support for a new `computed` property type that
evaluates a per-field formula against existing submission values, both
on submission storage and during payment-intent creation, and surfaces
the resolved values to logic conditions and the open-filters editor.
Changes are additive — no existing property type, condition operator,
or open filter is altered.

- API: `StoreFormSubmissionJob` resolves computed fields via the new
  `App\Service\Forms\Computed\ComputedFieldResolver` (a Formy-new file,
  not in this allowlist) before persisting hidden prefills, so computed
  values land in the submission row alongside user-entered fields.
  `CreatePaymentIntentRequest` mirrors that resolution to compute
  Stripe `amount` totals against the augmented submission data, with
  ISO-4217 zero-decimal / three-decimal currency tables for the
  Stripe-precision conversion. `TypePropertyValidator` accepts
  `computed` with a required `formula` string property; `FormLogicConditionChecker`
  routes the new type through the numeric comparator path.
- Resources: `api/resources/data/open_filters.json` and the mirrored
  `client/data/open_filters.json` declare the comparator/operator menu
  for the new type so the open-filters UI can target it.
- Client: `lib/forms/FormLogicConditionChecker.js` mirrors the API-side
  numeric routing for client-rendered logic.

Touched files:

- `api/app/Http/Requests/Forms/CreatePaymentIntentRequest.php`
- `api/app/Jobs/Form/StoreFormSubmissionJob.php`
- `api/app/Rules/PropertyValidators/TypePropertyValidator.php`
- `api/app/Service/Forms/FormLogicConditionChecker.php`
- `api/resources/data/open_filters.json`
- `client/data/open_filters.json`
- `client/lib/forms/FormLogicConditionChecker.js`

No upstream business logic outside the new opt-in `computed` type is
altered.

### Seam: Time-difference computed fields (2026-07-30)

Extends the `computed` type with a guided "time difference" mode: two `date`
endpoints and a humanised elapsed-time read-out (`3 שעות ו-30 דקות`). Additive
and still gated behind `FORMY_COMPUTED_FIELDS`.

Two design choices keep the blast radius small:

- **No new grammar.** Rather than adding date functions to
  `ArithmeticExpressionEvaluator`, a `{ref}` is now coerced *by the referenced
  property's type* — `date` resolves to epoch seconds, everything else keeps
  the existing numeric coercion. `{leaving} - {entrance}` therefore already
  yields a duration. This also fixes a latent bug: `toNumeric()` regex-grabbed
  the first number in a date string, so `2026-07-30T14:03` evaluated to `2026`.
- **The builder generates the formula.** Time mode writes
  `{to_id} - {from_id}` into the existing `formula` key, so the evaluation
  path, `ComputedFieldResolver::formulaHash()`, the integrity snapshot and the
  submission seams are untouched. The stored value is canonical **seconds**;
  formatting happens at each display edge, so changing the display format never
  invalidates historical submissions.

Granularity is minutes — the date picker is `HH:mm`, so the formatter rounds to
the nearest minute and never emits a seconds component.

The JS and PHP formatters are pinned together by
`client/test/fixtures/computed-parity.json`, asserted by both Vitest and Pest.
Adding a case there covers both implementations.

Touched files (upstream files modified):

- `api/app/Rules/PropertyValidators/TypePropertyValidator.php` — new `computed`
  schema keys (`mode`, `from_field`, `to_field`, `output_format`,
  `duration_style`, `hide_zero_units`, `negative_behavior`, `negative_text`,
  `empty_text`, `display_style`) plus generic `in` enum validation.
- `api/app/Service/Forms/FormSubmissionFormatter.php` — humanises durations in
  `getCleanKeyValue()` (CSV/Excel export) and `getFieldsWithValue()` (email,
  Slack, Discord, Telegram, Google Sheets).
- `client/components/open/forms/BlockRenderer.vue` — `display_style: text`
  read-out with `aria-live`, and direction now follows the form for worded
  durations (only `clock`/`decimal_hours` stay LTR-pinned).
- `client/components/open/forms/fields/components/ComputedFieldOptions.vue` —
  guided builder replacing the bare textarea; number mode is preserved verbatim.
- `client/components/open/forms/fields/components/FieldOptions.vue` — passes
  `:form` so the endpoint pickers have properties to list.
- `client/components/forms/components/FormSubmissionFormatter.js` — `computed`
  case so `nf-text` mentions render the humanised duration.
- `client/components/open/tables/OpenTable.vue` — registers a `computed` cell
  (previously computed columns rendered nothing).
- `client/lib/forms/composables/useFormManager.js` — derived `computedValues` /
  `displayData`; live values are display-and-logic only and deliberately stay
  out of `form.data()`, because the server discards client-supplied computed
  values and logs them as tampering.
- `client/lib/forms/pdf/PdfDocumentModel.js` — humanises durations on paper.

Formy-new files:

- `api/app/Service/Forms/Computed/DurationFormatter.php`
- `api/app/Service/Forms/Computed/ComputedDisplay.php`
- `client/lib/forms/computed/formatDuration.js`
- `client/lib/forms/computed/timeDifference.js`
- `client/components/open/tables/components/OpenComputed.vue`
- `client/test/fixtures/computed-parity.json`

No upstream business logic outside the opt-in `computed` type is altered.

### Seam: Form-input help/label/text-block RTL polish (2026-05-03)


Refines three core form-input chrome components for the locked `dir="rtl"`
runtime so help text, required-asterisk affordances, and rich-text
blocks read consistently across the Hebrew dashboard and public form
pages. `InputHelp` switches to a logical `flex items-start gap-2`
layout with `min-w-0` on the help slot so long Hebrew helper strings
wrap rather than overflowing the input column. `InputLabel` swaps the
required-field icon from `i-ix-mandatory` (a square-leaning glyph) to
the standard `i-lucide-asterisk` so RTL-mirrored required dots match
the rest of the iconify-lucide set already in use across the editor.
`TextBlock` scopes a `.text-block-content` container with logical
list/heading typography rules so user-authored Quill HTML keeps its
spacing under the locked RTL direction. Pure presentation; no behavior
change.

Touched files:

- `client/components/forms/core/TextBlock.vue`
- `client/components/forms/core/components/InputHelp.vue`
- `client/components/forms/core/components/InputLabel.vue`

No upstream business logic, schemas, or routes are altered.

### Seam: PoweredBy runtime branding source (2026-05-03)

`PoweredBy.vue` reads `useRuntimeConfig().public.appName` (Formy) and
the rebranded `links.help_url`/`links.github_url` so the public-form
attribution chip and dashboard footer surface "Powered by Formy" with
the correct URLs without hardcoding upstream's "OpnForm". Pure copy
binding.

Touched files:

- `client/components/pages/forms/show/PoweredBy.vue`

No upstream business logic, schemas, or routes are altered.

### Seam: useBroadcastChannel options-object API (2026-05-03)

`@vueuse/core` 13's `useBroadcastChannel` requires the channel name to
be passed as an options object (`{ name }`) instead of a positional
string. Upstream still passes a positional string in
`pages/subscriptions/error.vue`, which produces a runtime warning under
the locked dependency set. Switching to the options-object form keeps
the success-path mirror in `pages/subscriptions/success.vue` (already
allowlisted under the Hebrew sweep) consistent.

Touched files:

- `client/pages/subscriptions/error.vue`

No upstream business logic, schemas, or routes are altered.

### Seam: GTM plugin runtime config shape (2026-05-03)

`runtimeConfig.js` exposes Google Tag/GTM as a structured
`public.gtm = { id, enabled, enableRouterSync }` object (split from the
legacy flat `gtmCode` string so we can independently gate GA4 vs GTM at
runtime). The upstream `plugins/gtm.client.js` reads the legacy
`config.public.gtmCode`; aligning it to `config.public.gtm?.id` keeps
the GTM injection working under the new shape without forking the
plugin.

Touched files:

- `client/plugins/gtm.client.js`

No upstream business logic, schemas, or routes are altered.

### Seam: GTM Consent Mode v2 wired to marketing consent (2026-08-16)

`applyConsent` hardcoded `ad_storage: 'denied'` on every `consent`
update and only watched `analyticsAllowed`, so the `marketing` category
of the Formy cookie banner was collected from users but never actually
honoured: granting it changed nothing, and granting *only* marketing
left the container disabled so no ad tag could fire at all. Any Google
Ads conversion or remarketing tag in the container was therefore dead
on arrival.

`ad_storage` (plus the Consent Mode v2 signals `ad_user_data` and
`ad_personalization`, which Google requires alongside it) is now driven
by `marketingAllowed`, `analytics_storage` stays on `analyticsAllowed`,
and the container is enabled when either category is granted. Both
categories still hard-deny on public form pages (`forms-slug`) so
respondent traffic is never measured, and the `consent default` block
remains fully denied pre-choice.

Touched files:

- `client/plugins/gtm.client.js`
- `client/test/unit/gtm-consent.test.ts` — regression coverage for the
  consent matrix, public-form suppression, and navigation transitions.

No upstream business logic, schemas, or routes are altered.

Upstream's `RegisterTest` asserts that the `hear_about_us` field round-
trips through registration. Formy's Hebrew-first registration form
omits the "How did you hear about us?" question entirely, so the
backend treats `hear_about_us` as optional and stores `null` when
absent. The test is realigned to drop the field from the request
payload and assert the persisted user has `hear_about_us === null`.
No behavior change; this is regression coverage for the existing
optional-field handling.

Touched files:

- `api/tests/Feature/RegisterTest.php`

No upstream business logic, schemas, or routes are altered.

### Seam: plan-policy enforcement (2026-05-04)

Server-side enforcement of the Formy `PlanPolicy` (Free/Pro/Enterprise)
on top of OpnForm's billing primitives. Free workspaces are now
hard-capped at the configured limits (active forms, file size,
remove-branding, partial submissions, IP tracking, editable
submissions, custom code/CSS, AI prompt length, and SSO access) instead
of relying solely on the client-side locked-state UX. Limits resolve
through `PlanPolicy` so
`config/plans.php` remains the single source of truth and Pro/
Enterprise upgrades take effect on cache expiry (or explicit
invalidation by subscription listeners). No upstream behavior is
broken when `pricing_enabled()` is false (self-hosted): all gates
short-circuit to "uncapped".

Touched files:

- `api/app/Http/Requests/UserFormRequest.php` — write-time strip /
  coerce of Pro-only fields based on the resolved target workspace,
  before validation; mirrors the FE locked-state UX.
- `api/app/Http/Requests/AiGenerateFormRequest.php` — replace the
  hardcoded Free/Pro AI prompt cap with `PlanPolicy::limit(...,
  'ai_prompt_chars')` so the form generator follows the configured tier
  matrix.
- `api/app/Http/Requests/AiGenerateFieldsRequest.php` — same AI prompt
  length enforcement for the field generator endpoint.
- `api/app/Models/Workspace.php` — `getMaxFileSizeAttribute` now
  defers to `PlanPolicy::limit(...)`, fixes the bug where a single
  unsubscribed owner short-circuited the loop and granted Pro upload
  size to Free users; new `max_forms` / `max_submissions_per_month`
  attributes powering quota enforcement.
- `api/app/Policies/FormPolicy.php` — `create()` enforces the
  active-form quota for Free workspaces with a localized
  `messages.form.free_limit_reached` denial message.
### Seam: mail header alt-text i18n (2026-05-04)

The default Laravel mail header template hardcodes `alt="Laravel
Logo"`. Routed through `__('Logo')` so the alt text follows the
recipient locale (Hebrew-first UX), matching the rest of the mail
templates.

Touched files:

- `api/resources/views/vendor/mail/html/header.blade.php`

### Seam: feature-flags plugin via Nitro route (2026-05-04)

Both feature-flags plugins (server + client) now fetch through the
local Nitro route `/api/feature-flags` (already proxied + cached
server-side) instead of importing `contentApi` directly. This avoids
pulling the `~/api/content` chunk into the early-boot plugin bundle
and keeps the SSR/CSR fetch surface symmetrical (`useRequestFetch`
on the server, `$fetch` on the client). Behavior is unchanged: same
endpoint, same payload shape, same cache-busting query on refresh.

Touched files:

- `client/plugins/feature-flags.client.js`
- `client/plugins/feature-flags.server.js`

### Seam: asterisk branding rollout (2026-05-04)

Replace OpnForm's bundled brand assets with the Formy "asterisk"
mark across the api, client, and docs surfaces. Binary asset swap
only — no logic changes. Compatibility SVG aliases (`logo.svg`,
`favicon.svg`) wrap the canonical PNG so any in-tree references that
still load the `.svg` paths continue to resolve to the new mark
without a code change. Tracked in
`/memories/repo/asterisk-branding-rollout-2026-05-04.md`.

Touched files:

- `api/public/favicon.ico`
- `client/public/favicon.ico`
- `client/public/img/logo.png`
- `client/public/img/logo.svg`
- `docs/favicon.ico`
- `docs/favicon.svg`
- `docs/logo.svg`

### Seam: feature-flags Nitro route version-scoped cache (2026-05-11)

Add APP_VERSION-prefixed cache key and shorten maxAge from 10min to 60s on the Nitro proxy at `client/server/api/feature-flags.get.js`. Each deploy gets its own cache namespace, so a new client image cannot serve a feature-flag value cached by the previous image — fixes the SSR 302 loop after env-var rollouts.

Touched files:

- `client/server/api/feature-flags.get.js`

Added 2026-05-11 via `scripts/allowlist-patch.sh`.

### Seam: ignore generated sitemap lastmod (2026-05-11)

Add `client/data/seo/lastmod.generated.json` to client/.gitignore so the CI-generated sitemap freshness map (built by client/scripts/generate-sitemap-lastmod.mjs) is not accidentally committed. No behavioral change.

Touched files:

- `client/.gitignore`

Added 2026-05-11 via `scripts/allowlist-patch.sh`.

### Seam: Paddle checkout overlay + generated-output lint guard (2026-05-12)

Document frontend upstream-file seams introduced by Paddle Billing v2 overlay checkout and Nuxt generated artifact lint hardening: client/api/billing.js exposes /subscription/paddle-config for Paddle.js initialization, while client/eslint.config.cjs ignores .output/** so Nitro build output is never linted.

Touched files:

- `client/api/billing.js`
- `client/eslint.config.cjs`

Added 2026-05-12 via `scripts/allowlist-patch.sh`.

### Seam: Hebrew-first OG social preview card (2026-05-12)

Replace the upstream English OpnForm social-preview.jpg with a Hebrew-first Formy-branded 1200x630 card. Source SVG (client/public/img/social-preview.svg) is committed alongside; client/scripts/build-og-card.sh regenerates the JPG via librsvg + imagemagick.

Touched files:

- `client/public/img/social-preview.jpg`

Touched files:

- `client/public/img/social-preview.jpg`

Added 2026-05-12 via `scripts/allowlist-patch.sh`.

### Seam: client runtime lazy loading (2026-05-13)

Defer non-critical client runtime work until it is actually needed so first-load
and public-form rendering stay lean: Amplitude is dynamically imported on first
event/user call, app settings/subscription modals are async components created
through the lazy plugin getter, and Crisp is configured through the shared
`useCrisp` runtime then loaded after first interaction/idle while remaining
suppressed on public form pages and iframes. No API behavior, schemas, routes,
or form-rendering contracts are altered.

Touched files:

- `client/composables/useAmplitude.js`
- `client/composables/useAppModals.js`
- `client/plugins/app-modals.js`
- `client/plugins/crisp.client.js`

### Seam: backoffice api registry (2026-05-13)

Register the Formy-only `backofficeApi` namespace (`client/api/backoffice.js`) on the upstream API barrel so the lazy-loaded backoffice composables (`client/composables/query/useBackoffice.js`) and downstream views can import it via `@/api`. One-line export addition; no upstream behavior changed.

Touched files:

- `client/api/index.js`

Added 2026-05-13 via `scripts/allowlist-patch.sh`.

### Seam: integration Notion Hebrew content (2026-05-14)

Localize the upstream Notion CMS integration database and page record maps with Formy-owned Hebrew metadata/content so /integrations, integration detail pages, and sitemap labels render Hebrew-first content while preserving the upstream Notion source shape.

Touched files:

- `client/stores/notion_cms.js`

Added 2026-05-14 via `scripts/allowlist-patch.sh`.

### Seam: Hebrew localization sweep — validation, OAuth, mail templates (2026-05-18)

Routes literal English strings on upstream API surfaces through `trans()/__()` so Hebrew-first UX extends to validation errors, OAuth flow aborts, workspace-invite exceptions, the `VerifyEmail` notification, and shared mail layout primitives. Adds matching keys to `api/resources/lang/{en,he}/verification.php` (English untouched as fallback). The `panel.blade.php` mail partial gains an optional `dir`/align prop so notification emails can render RTL content blocks; `themes/default.css` swaps `text-align: left` for `text-align: start` so the shared mail theme follows the document direction. The two `forms` table migrations swap the English `submitted_text`/`notification_subject`/`notification_body` column defaults for their Hebrew equivalents so freshly-created forms ship Hebrew copy without an extra UPDATE.

Touched files:

- `api/app/Http/Requests/FormSubmissionExportRequest.php`
- `api/app/Integrations/Handlers/WebhookIntegration.php`
- `api/app/Models/UserInvite.php`
- `api/app/Notifications/VerifyEmail.php`
- `api/app/Rules/OneEmailPerLine.php`
- `api/app/Rules/PropertyValidators/LogicPropertyValidator.php`
- `api/app/Rules/ValidUrl.php`
- `api/app/Service/OAuth/OAuthContextService.php`
- `api/app/Service/OAuth/OAuthFlowOrchestrator.php`
- `api/app/Service/OAuth/OAuthInviteService.php`
- `api/app/Service/OAuth/OAuthUserDataService.php`
- `api/database/migrations/2021_05_19_140326_create_forms_table.php`
- `api/database/migrations/2024_03_26_170934_remove_notifications_fields_from_forms.php`
- `api/resources/lang/en/verification.php`
- `api/resources/views/vendor/mail/html/panel.blade.php`
- `api/resources/views/vendor/mail/html/themes/default.css`
- `client/lib/forms/composables/useFormInitialization.js`

Added 2026-05-18.

### Seam: locale-safe analytics labels (2026-05-18)

`UserAgentHelper` now stores stable sentinels (`__direct__`, `__unknown__`) for non-brand traffic-source / country fallback labels instead of the English literals `Direct`/`Unknown`. Brand source names (Google, Facebook, …) remain literal. The read side (analytics resource + dashboard) maps the sentinels to localized copy, so historical rows display Hebrew without a backfill while new rows stay locale-neutral at rest.

Touched files:

- `api/app/Service/Forms/Analytics/UserAgentHelper.php`

Added 2026-05-18.

### Seam: structured plan-limit responses (2026-05-18)

Production-grade plan-limit UX: API surfaces structured plan-strip warnings and clients route all 403 PlanLimitException responses into the shared upgrade modal. `FormTemplateResource` gains a lightweight `?summary=1` projection for public lists (reduces over-fetch when the catalog renders cards) with regression coverage in `TemplateTest`. `FormCleaner::getRawCleanings()` exposes the raw cleaning keys so callers can build localized `plan_strip_warnings` payloads without reverse-engineering message strings. On the FE, `useFormAI`, `useFormStats`, `useWorkspaces`, `useWorkspaceUsers`, and `useStripeElements` wire the shared `handlePlanLimitError`/`handlePlanLimitWarning` interceptors so a 403 plan_limit opens the upgrade modal instead of bubbling as a raw network toast; Stripe element error messages also route through i18n keys.

Touched files:

- `api/app/Http/Resources/FormTemplateResource.php`
- `api/app/Service/Forms/FormCleaner.php`
- `api/tests/Feature/TemplateTest.php`
- `client/composables/components/stripe/useStripeElements.js`
- `client/composables/query/forms/useFormAI.js`
- `client/composables/query/forms/useFormStats.js`
- `client/composables/query/useWorkspaceUsers.js`
- `client/composables/query/useWorkspaces.js`

Added 2026-05-18.

### Seam: form submission export Hebrew localization (2026-05-18)

Routes export job status messages and CSV status-column values through trans() (messages.form_submission.*) so the export queue + downloaded CSV render Hebrew. Test pins app locale to he and asserts localized values are emitted (and English literals are not).

Touched files:

- `api/app/Jobs/Form/ExportFormSubmissionsJob.php`
- `api/app/Service/Forms/FormExportService.php`
- `api/tests/Feature/Forms/FormSubmissionExportTest.php`

Added 2026-05-18 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-05-18 (client/components)

Pre-push hook auto-allowlisted 3 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/components/forms/core/FocusedSelectorInput.vue`
- `client/components/forms/heavy/components/HCaptchaV2.vue`
- `client/components/forms/heavy/components/RecaptchaV2.vue`

Added 2026-05-18 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-05-18 (client/components)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/components/forms/heavy/RatingInput.vue`

Added 2026-05-18 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-05-24 (api/config)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/config/sentry.php`

Added 2026-05-24 via `scripts/allowlist-patch.sh`.

### Seam: maintenance-mode Hebrew/RTL (2026-05-24)

Hebrew-first product mode coverage extends to the Laravel maintenance page
served when the API is down for upgrades. Replaces the residual English copy
("We're currently updating NotionForms…") and upstream branding with a Hebrew
sentence, and sets `<html lang="he" dir="rtl">` plus a Hebrew `<title>` so the
page no longer flashes LTR/English when a Hebrew user hits the app during a
deploy or maintenance window.

Touched files:

- `api/resources/views/errors/503.blade.php`

Added 2026-05-24.

### Seam: file-upload validation Hebrew (2026-05-24)

Hebrew-first product mode coverage extends to the `StorageFile` validation
rule used by `AnswerFormRequest` for every form file upload. Routes the three
literal English error strings (`Invalid file.`, `File is too large.`,
`Incorrect file type. Allowed only: …`) through `trans('messages.form.*')`
(matching the key namespace already used by `FileUploadController` /
`FormController`) so Hebrew form fillers see Hebrew validation errors.
Extends the existing `messages.form.file_type_not_allowed` key with a
`:types` placeholder so the list of allowed extensions renders inline.

Touched files:

- `api/app/Rules/StorageFile.php`
- `api/resources/lang/he/messages.php`
- `api/resources/lang/en/messages.php`

Added 2026-05-24.

### Seam: form-cleaner warnings Hebrew + brand (2026-05-24)

`FormCleaner::getPerformedCleanings()` historically returned raw English
strings (including a literal `OpenForm branding is not hidden.`) that are
surfaced verbatim in the dashboard whenever a Free-tier customer creates,
updates, or simulates publishing a form with Pro-only features enabled
(`FormController::store/update/index`, `PublicFormController` cleanings
payload). For the Hebrew-first product mode this both leaked an upstream
brand name and rendered English copy to Hebrew users. The internal mapping
array is now reduced to a whitelist of cleaning identifiers and the
user-facing copy is resolved through `trans('messages.form.cleanings.*')`,
so Hebrew (default) and English deployments render naturally and the brand
warning reads `מיתוג Formy לא יוסתר.` / `Formy branding is not hidden.`.

Touched files:

- `api/app/Service/Forms/FormCleaner.php`
- `api/resources/lang/he/messages.php`
- `api/resources/lang/en/messages.php`

Added 2026-05-24.

### Seam: auto-allowlist 2026-05-31 (client/api)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/api/auth.js`

Added 2026-05-31 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-06-03 (api/app,client/api)

Pre-push hook auto-allowlisted 2 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/app/Console/Kernel.php`
- `client/api/admin.js`

Added 2026-06-03 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-06-03 (api/app)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/app/Exceptions/Handler.php`

Added 2026-06-03 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-06-04 (api/app)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/app/Http/Middleware/TrustProxies.php`

Added 2026-06-04 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-06-07 (api/app,api/resources)

Pre-push hook auto-allowlisted 5 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/app/Http/Resources/FormSubmissionResource.php`
- `api/app/Http/Resources/UserResource.php`
- `api/app/Listeners/Forms/DeleteFormSubmissionFiles.php`
- `api/app/Models/Forms/FormSubmission.php`
- `api/resources/views/vendor/mail/text/message.blade.php`

Added 2026-06-07 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-06-07 (client/test)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/test/nuxt/focused-selector-input.spec.ts`

Added 2026-06-07 via `scripts/allowlist-patch.sh`.

### Seam: signed storage URL — presign via the app S3 disk / IAM task role (2026-06-09)

`SignedStorageUrlController` extends Laravel Vapor's controller, which is written for a Vapor (Lambda) deployment where static `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` env vars are always injected. Formy runs on ECS with an IAM task role, so those env vars do not exist — AWS credentials resolve through the SDK's default provider chain, exactly like every other S3 operation in the app (the `s3` filesystem disk omits credentials when the key/secret are empty and falls back to the provider chain). The upstream `store()` therefore threw `InvalidArgumentException: Unable to issue signed URL. Missing environment variables: AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY` on every upload request (Sentry FORMY-PHP-6).

The override:

- resolves the bucket from `config('filesystems.disks.s3.bucket')` (populated by the infra `AWS_BUCKET` env) instead of `$_ENV['AWS_BUCKET']`;
- builds the presigner from `Storage::disk('s3')->getClient()` so credentials come from the IAM task role rather than a static-env-var client;
- replaces the upstream env-var precondition with a check of the values actually required to presign (bucket + region);
- signs only `Bucket` + `Key` so just the canonical `host` header is committed to the signature. The Formy uploader (client lib/file-uploads.js) PUTs the raw file body without replaying the returned headers, and the uploads bucket has ACLs disabled (S3 Object Ownership = bucket-owner-enforced), so signing an `x-amz-acl` / `content-type` header would otherwise yield `SignatureDoesNotMatch` / `AccessControlListNotSupported`. S3 still records the object Content-Type from the browser PUT request headers.

Touched files:

- `api/app/Http/Controllers/Content/SignedStorageUrlController.php`

### Seam: auto-allowlist 2026-06-10 (client/sentry.client.config.ts,client/sentry.server.config.ts)

Pre-push hook auto-allowlisted 2 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/sentry.client.config.ts`
- `client/sentry.server.config.ts`

Added 2026-06-10 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-06-10 (api/app)

Pre-push hook auto-allowlisted 2 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/app/Policies/OAuthProviderPolicy.php`
- `api/app/Service/Storage/SafeFileResponseService.php`

Added 2026-06-10 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-06-10 (client/lib)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/lib/forms/composables/useFormPayment.js`

Added 2026-06-10 via `scripts/allowlist-patch.sh`.

### Seam: cache-store env var migration to Laravel 11 (2026-06-11)

Laravel 11 renamed the cache-store selector env var from `CACHE_DRIVER` to `CACHE_STORE`, but upstream's config files were left reading the legacy name. Formy's production task definition (`infra/terraform/service_common.tf`) sets `CACHE_STORE=redis`, so the unread `CACHE_DRIVER` meant the app silently fell back to the `file` store: the provisioned ElastiCache cluster went unused for caching and every container cached to its own ephemeral local disk (no shared cache, lost on every restart/deploy). The `.env.example` was already migrated to `CACHE_STORE`, confirming the intent; only the config readers lagged. We complete the migration so the configured store is honored, and so a single env var name drives cache-store selection everywhere (queue/session already use their own Laravel 11 names `QUEUE_CONNECTION`/`SESSION_DRIVER`, which were unaffected).

- `api/config/cache.php` — `default` store now reads `env('CACHE_STORE', 'file')` instead of the legacy `CACHE_DRIVER`. In production this activates the Redis store that `CACHE_STORE=redis` already selected.
- `api/config/purify.php` — the HTMLPurifier serializer-definition cache `driver` now reads `env('CACHE_STORE', 'file')`, keeping it aligned with the app cache rather than the dead legacy var.

Companion env-setting files (already allowlisted under their own seams, updated in lockstep so the rename is consistent): `api/phpunit.xml` (`CACHE_STORE=array` for isolated test caching) and `docker-compose.dev.yml` (`CACHE_STORE: file` for dev).

### Seam: auto-allowlist 2026-06-17 (client/components,client/lib)

Pre-push hook auto-allowlisted 2 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/components/forms/heavy/SignatureInput.vue`
- `client/lib/forms/composables/useFormSubmission.js`

Added 2026-06-17 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-06-17 (api/app)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/app/Providers/EventServiceProvider.php`

Added 2026-06-17 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-06-17 (client/lib)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/lib/forms/composables/useFormManager.js`

Added 2026-06-17 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-06-23 (api/config)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/config/services.php`

Added 2026-06-23 via `scripts/allowlist-patch.sh`.

### Seam: AI form generation — paid gate + Hebrew output (2026-06-29)

Activates the create-flow "Build with AI" entry point (previously a deliberate
no-op "coming soon" stub) and turns AI generation into a paid capability that
emits Hebrew. The OpnForm AI pipeline (controller, jobs, `GptCompleter`, prompts,
`ai_form_completions` table) is otherwise inherited unchanged; the `ai_features`
client flag already reflects whether `OPEN_AI_API_KEY` is configured.

Behavior:

- **Paid gate (Lite and up).** AI form + field generation now require a paid
  plan. `PlanPolicy::assertCanUseAiGeneration()` throws the structured
  `ai_generation` `PlanLimitException` (target plan `lite`) for Free users and
  unauthenticated guests; it no-ops when pricing is disabled (self-hosted) so
  the OSS builder stays open. Enforced in both AI request validators before the
  existing per-tier prompt-length cap.
- **Hebrew-first output.** Both AI prompts' system messages now instruct the
  model to emit every user-facing string (titles, labels, help, placeholders,
  options, button + thank-you text) in natural Hebrew regardless of the prompt
  language, while leaving structural keys / field names / JSON schema untouched.
- **3-state create tile.** The AI tile renders coming-soon (no key), an upgrade
  affordance routing to the `ai_generation` upgrade modal (key present, Free
  plan), or an interactive entry into the existing AI prompt step (entitled).

Upstream files modified (allowlist-required):

- `api/app/Service/AI/Prompts/Form/GenerateFormPrompt.php` — append the
  Hebrew-output directive to the existing `getSystemMessage()`.
- `api/app/Service/AI/Prompts/Form/GenerateFormFieldsPrompt.php` — same
  Hebrew-output directive for the field generator.
- `api/app/Http/Requests/AiGenerateFormRequest.php`,
  `api/app/Http/Requests/AiGenerateFieldsRequest.php` — call
  `PlanPolicy::assertCanUseAiGeneration($this->user())` before the length cap
  (extends the plan-policy enforcement seam above).
- `api/resources/lang/he/messages.php`, `api/resources/lang/en/messages.php` —
  add the `plan_limit.ai_generation` denial copy.
- `client/components/pages/forms/create/CreateFormStartWorkspace.vue` — expose
  AI as an equal-weight start method when configured, route Free users to the
  `ai_generation` upgrade scenario, and expand the prompt inline for entitled users.
- `client/composables/forms/useAiGenerationJob.js` — bound create-form polling
  to 30 attempts, cancel timers on unmount, preserve prompts for retry, and
  ignore late responses from cancelled jobs.
- `client/i18n/lang/he.json`, `client/i18n/lang/en.json` — add the
  `plan_limits.scenarios.ai_generation` upgrade copy and the
  `forms.create.base.ai_upgrade_badge` tile label.

Formy-new files touched (no allowlist entry required):

- `api/config/plans.php` — add the `ai_generation` boolean feature to every
  tier (Free `false`; Lite/Basic/Pro/Unlimited `true`).
- `api/app/Service/Plans/PlanPolicy.php` — add `assertCanUseAiGeneration()`.
- `client/composables/usePlanLimitUpgrade.js` — register the `ai_generation`
  upgrade scenario.

### Seam: auto-allowlist 2026-06-29 (client/components)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/components/users/settings/access-tokens/AbilitiesBadges.vue`

Added 2026-06-29 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-06-29 (api/app,client/lib)

Pre-push hook auto-allowlisted 2 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/app/Exports/Tax/ArrayExport.php`
- `client/lib/file-uploads.js`

Added 2026-06-29 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-07-13 (api/app)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/app/Http/Controllers/Auth/OAuthController.php`

Added 2026-07-13 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-07-14 (api/app,api/tests)

Pre-push hook auto-allowlisted 6 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/app/Http/Controllers/Integrations/Zapier/IntegrationController.php`
- `api/app/Http/Requests/Templates/FormTemplateRequest.php`
- `api/app/Service/Forms/SubmissionUrlService.php`
- `api/tests/Feature/Forms/SubmissionIdentifierTest.php`
- `api/tests/Feature/Submissions/PartialSubmissionTest.php`
- `api/tests/Feature/Zapier/IntegrationsTest.php`

Added 2026-07-14 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-07-14 (client/composables)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/composables/useWindowMessage.js`

Added 2026-07-14 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-07-14 (api/tests)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/tests/Feature/Forms/RedirectUrlLengthTest.php`

Added 2026-07-14 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-07-15 (client/components)

Pre-push hook auto-allowlisted 2 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/components/forms/core/CheckboxInput.vue`
- `client/components/forms/core/components/VCheckbox.vue`

Added 2026-07-15 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-07-15 (api/app)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/app/Service/Forms/FormSubmissionProcessor.php`

Added 2026-07-15 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-07-15 (api/app)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/app/Jobs/Billing/RemoveWorkspaceGuests.php`

Added 2026-07-15 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-07-15 (client/components)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/components/workspaces/settings/sso/index.vue`

Added 2026-07-15 via `scripts/allowlist-patch.sh`.

### Seam: OpnForm security and correctness backports (2026-07-18)

Adapt post-pin OpnForm fixes to Formy's existing Paddle, plan, signature, PDF,
and Hebrew/RTL ownership boundaries. This seam covers webhook SSRF validation,
expiring external file links, stable answer normalization, route-specific upload
limits, and the PostgreSQL database-aware health check.

Touched files:

- `api/app/Http/Requests/Integration/Zapier/StoreFormZapierWebhookRequest.php`
- `api/app/Http/Requests/Zapier/CreateIntegrationRequest.php`
- `api/app/Integrations/Handlers/ActivepiecesIntegration.php`
- `api/app/Integrations/Handlers/N8nIntegration.php`
- `api/app/Models/Integration/FormZapierWebhook.php`
- `api/app/Service/Forms/FormSubmissionFormatter.php`
- `api/config/opnform.php`
- `api/tests/Feature/Forms/EmailNotificationTest.php`
- `api/tests/Feature/Forms/MatrixInputTest.php`
- `api/tests/Feature/Forms/UploadFileSecurityTest.php`
- `api/tests/Feature/Integrations/Google/Sheets/SpreadsheetManagerTest.php`
- `docker-compose.yml`

### Seam: OpnForm 2.2 controlled tree import (2026-07-19)

Import paths selected by the `8a78231` migration manifest, using
`c2982e63` as the explicit merge base. Formy-owned Paddle, plan, PDF,
signature, computed-field, actor/auth, and Hebrew/RTL behavior remains on the
Formy side; optional V2 behavior is independently default-off.

Touched files:

- `.cursor/commands/code-review.md`
- `.cursor/rules/front-end.mdc`
- `AGENTS.md`
- `api/app/Console/Commands/InitializeInstance.php`
- `api/app/Console/Commands/SendTelemetryPing.php`
- `api/app/Enums/SettingsKey.php`
- `api/app/Http/Controllers/Controller.php`
- `api/app/Http/Controllers/HealthCheckController.php`
- `api/app/Integrations/Google/Google.php`
- `api/app/Integrations/OAuth/Drivers/OAuthGoogleDriver.php`
- `api/app/Jobs/Form/GenerateAiForm.php`
- `api/app/Jobs/Template/GenerateTemplateJob.php`
- `api/app/Listeners/Forms/FormCreationConfirmation.php`
- `api/app/Listeners/Forms/FormSpamCheckListener.php`
- `api/app/Listeners/Forms/InvalidateFormSubmissionCache.php`
- `api/app/Models/Setting.php`
- `api/app/Models/Template.php`
- `api/app/Models/UserWorkspace.php`
- `api/app/Open/MentionParser.php`
- `api/app/Policies/FormSubmissionPolicy.php`
- `api/app/Service/AI/Prompts/Form/CheckSpamFormPrompt.php`
- `api/app/Service/AI/Prompts/Integration/CheckSpamEmailIntegrationPrompt.php`
- `api/app/Service/AI/Prompts/Prompt.php`
- `api/app/Service/Forms/FormLogicPropertyResolver.php`
- `api/app/Service/Forms/FormSpamService.php`
- `api/app/Service/Integrations/EmailIntegrationSpamService.php`
- `api/app/Service/OpenAi/GptCompleter.php`
- `api/app/Service/Storage/FilenameUrlEncoder.php`
- `api/app/Service/Telemetry/SendTelemetryJob.php`
- `api/app/Service/Telemetry/TelemetryService.php`
- `api/config/links.php`
- `api/config/spam.php`
- `api/database/migrations/2022_09_12_074636_remove_access_token_from_workspaces.php`
- `api/resources/data/forms/integrations.json`
- `api/tests/Feature/Forms/AnswerFormTest.php`
- `api/tests/Feature/Forms/CustomSmtpTest.php`
- `api/tests/Feature/Forms/FormIntegrationEventTest.php`
- `api/tests/Feature/Forms/FormSubmissionProcessorTest.php`
- `api/tests/Feature/Forms/FormUpdateTest.php`
- `api/tests/Feature/Integrations/Email/EmailIntegrationTest.php`
- `api/tests/Feature/OAuth/OAuthIntegrationFlowTest.php`
- `api/tests/Feature/Submissions/IpTrackingTest.php`
- `api/tests/Feature/Telemetry/SendTelemetryJobTest.php`
- `api/tests/Feature/Workspaces/WorkspaceUserTest.php`
- `api/tests/Unit/Rules/LogicPropertyValidatorTest.php`
- `api/tests/Unit/Service/FormCleanerTest.php`
- `api/tests/Unit/Service/Forms/FormLogicConditionCheckerTest.php`
- `api/tests/Unit/Service/Forms/MentionParserTest.php`
- `api/tests/Unit/Service/OAuth/OAuthFlowOrchestratorTest.php`
- `api/tests/Unit/Service/Storage/FilenameUrlEncoderTest.php`
- `api/tests/Unit/Service/Telemetry/TelemetryServiceTest.php`
- `api/tests/Unit/TestHelpersTest.php`
- `api/vapor.yml`
- `client/api/content.js`
- `client/api/oauth.js`
- `client/components/forms/components/FormSubmissionFormatter.js`
- `client/components/forms/core/ToggleSwitchInput.vue`
- `client/components/forms/core/VForm.vue`
- `client/components/open/forms/components/BlockTypeIcon.vue`
- `client/components/open/forms/components/FormSubmissions.vue`
- `client/components/open/forms/components/layouts/SideMediaSplit.vue`
- `client/composables/components/useParseMention.js`
- `client/composables/query/forms/useFormSubmissions.js`
- `client/lib/forms/FormModeStrategy.js`
- `client/lib/forms/FormPropertyLogicRule.js`
- `client/lib/forms/public-page.js`
- `client/public/img/pages/ai_form_builder/background-pattern.svg`
- `client/public/widgets/iframe.js`
- `client/public/widgets/iframe.min.js`
- `docker/nginx.conf`
- `docs/api-reference/endpoint/open-workspace-users.mdx`
- `scripts/docker-setup.sh`

Final target validation identified additional target-existing paths where
Formy intentionally diverges: security backports, additive Formy schema,
Formy-owned import/PDF/plan behavior, default-off V2 gates, OIDC compatibility,
and the tests and docs that pin those contracts.

- `api/app/Http/Controllers/Forms/FormImportController.php`
- `api/app/Rules/InputMaskRule.php`
- `api/app/Rules/PublicWebhookUrlRule.php`
- `api/app/Service/Forms/FormAutoIncrementSequence.php`
- `api/app/Service/Security/PublicWebhookUrl.php`
- `api/database/migrations/2026_05_28_000000_add_auto_increment_sequence_to_forms_table.php`
- `api/database/migrations/2026_06_20_000000_backfill_public_id_on_form_submissions_table.php`
- `api/resources/data/forms/blocks_types.json`
- `api/tests/Feature/Forms/FormImportTest.php`
- `api/tests/Feature/Forms/FormSummaryTest.php`
- `api/tests/Feature/Forms/SelectOptionSpecialCharsTest.php`
- `api/tests/Feature/Integrations/ExternalSubmissionFileLinkTest.php`
- `api/tests/Feature/Security/AuthenticateJWTTest.php`
- `api/tests/Feature/Security/PublicWebhookUrlTest.php`
- `api/tests/Feature/Telemetry/SendTelemetryPingTest.php`
- `api/tests/Feature/Webhook/AppSumoWebhookTest.php`
- `api/tests/Unit/Rules/IntegrationLogicRuleTest.php`
- `api/tests/Unit/Service/Forms/FormAutoIncrementSequenceTest.php`
- `client/api/oidc.js`
- `client/components/open/forms/components/form-components/FormAnalyticsSettings.vue`
- `client/components/open/forms/fields/components/InputMaskOptions.vue`
- `client/components/open/forms/fields/components/SelectOptionEditor.vue`
- `client/components/workspaces/settings/ExternalFileLinks.vue`
- `client/composables/query/forms/usePdfTemplates.js`
- `client/composables/useEditorEmbedBridge.js`
- `client/lib/forms/conditionInputConfig.js`
- `client/lib/oidc/connection-options.js`
- `client/pages/forms/[slug]/show/summary.vue`
- `client/plugins/overlayscrollbars-global.client.js`
- `client/test/e2e/opnform-flows.spec.ts`
- `client/test/nuxt/column-condition.component.spec.ts`
- `client/test/nuxt/condition-editor.integration.spec.ts`
- `client/test/nuxt/password-strength-indicator.spec.ts`
- `client/test/unit/conditionInputConfig.test.ts`
- `client/test/unit/oidc-connection-options.test.ts`
- `docs/embedding/javascript-sdk.mdx`
- `docs/front-end/javascript-sdk.mdx`
<!-- End of patch policy. -->

### Seam: auto-allowlist 2026-07-19 (api/app,api/tests)

Pre-push hook auto-allowlisted 2 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/app/Http/Controllers/Auth/VerificationController.php`
- `api/tests/Feature/VerificationTest.php`

Added 2026-07-19 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-07-19 (client/components,client/pages)

Pre-push hook auto-allowlisted 18 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/components/forms/import/FormImportModal.vue`
- `client/components/forms/import/FormImportSourcePicker.vue`
- `client/components/open/forms/components/FormSummary.vue`
- `client/components/open/forms/components/summary/BooleanSummary.vue`
- `client/components/open/forms/components/summary/DateSummary.vue`
- `client/components/open/forms/components/summary/DistributionSummary.vue`
- `client/components/open/forms/components/summary/MatrixSummary.vue`
- `client/components/open/forms/components/summary/NumericStatsSummary.vue`
- `client/components/open/forms/components/summary/PaymentSummary.vue`
- `client/components/open/forms/components/summary/RatingSummary.vue`
- `client/components/open/forms/components/summary/SummaryFieldCard.vue`
- `client/components/open/forms/components/summary/TextListSummary.vue`
- `client/components/pages/FaqSection.vue`
- `client/components/pages/welcome/Integrations.vue`
- `client/pages/industry.vue`

Added 2026-07-19 via `scripts/allowlist-patch.sh`.

### Seam: mark E2E JWT fixtures as test-only (2026-07-19)

Use an obvious low-entropy JWT signing fixture in local E2E and Codex worktree environments so public-source secret scanning remains strict without mistaking deterministic test configuration for a deployed credential.

Touched files:

- `docker-compose.e2e.yml`
- `scripts/codex-worktree-lib.sh`

Added 2026-07-19 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-07-19 (api/app)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/app/Http/Requests/FormSummaryRequest.php`

Added 2026-07-19 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-07-20 (api/config,client/components)

Pre-push hook auto-allowlisted 2 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/config/mail.php`
- `client/components/vendor/Clarity.vue`

Added 2026-07-20 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-07-20 (api/config,client/components)

Pre-push hook auto-allowlisted 2 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/config/mail.php`
- `client/components/vendor/Clarity.vue`

Added 2026-07-20 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-07-21 (client/plugins)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/plugins/pinia-history.js`

Added 2026-07-21 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-07-22 (api/app,api/resources)

Pre-push hook auto-allowlisted 8 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/app/Http/Resources/FormIntegrationsEventResource.php`
- `api/app/Integrations/Handlers/GoogleSheetsIntegration.php`
- `api/app/Jobs/Form/GenerateAiFormFields.php`
- `api/app/Rules/PropertyValidators/SelectOptionsPropertyValidator.php`
- `api/app/Service/UserActionService.php`
- `api/resources/views/errors/illustrated-layout.blade.php`
- `api/resources/views/errors/layout.blade.php`
- `api/resources/views/errors/minimal.blade.php`

Added 2026-07-22 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-07-22 (client/components,client/test)

Pre-push hook auto-allowlisted 2 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/components/open/tables/components/OpenSubmissionStatus.vue`
- `client/test/unit/FormSubmissionFormatter.test.ts`

Added 2026-07-22 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-07-23 (api/app)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/app/Mail/OpenFormMail.php`

Added 2026-07-23 via `scripts/allowlist-patch.sh`.

Extended 2026-11-08 (FORMY-PHP-5G): `buildViewData()` lets the data a mailable passes to `markdown()`, `view()` or `with()` win over its public properties. Laravel copies public properties last, so a view key named like a property got the raw property: the Fireberry trial recap's `stats` array reached `{{ $stats }}` and every recap failed. Formy's mailables pass either the property itself or a deliberate replacement under such a key, so none relies on the property winning.

### Seam: auto-allowlist 2026-07-23 (client/vitest.config.ts)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/vitest.config.ts`

Added 2026-07-23 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-07-23 (.cursor/commands)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `.cursor/commands/commit.md`

Added 2026-07-23 via `scripts/allowlist-patch.sh`.

### Seam: form editor accessibility and responsive overhaul (2026-07-26)

The form editor gained a page-level `<h1>` as part of making the navbar
readable on a phone, which left the settings section headers one level too
deep and produced an axe `heading-order` violation. Demote them from `<h3>`
to `<h2>` so the editor's heading outline is contiguous under that `<h1>`.

Touched files:

- `client/components/open/forms/components/form-components/EditorSectionHeader.vue`

Added 2026-07-26 via `scripts/allowlist-patch.sh`.

### Seam: submission file link expiration (2026-07-29)

Dashboard submission file links were signed with a 10-minute TTL, so a
submissions table left open longer than that served dead links: thumbnails
403'd into the filename-badge fallback and clicking one downloaded the API's
JSON error body instead of the file. These links now use the same
workspace-configurable window as every other submission file link
(`ExternalSubmissionFileLinkPolicy`, 24h default). The response summary had
the same TTL nested inside a 15-minute cache — guaranteeing expired links —
plus a missing base64url filename encode. The table cell also carried an
invalid nested `<a>` that the parser hoists out of its own anchor.

Touched files:

- `api/app/Service/Forms/FormSummaryService.php`
- `api/tests/Feature/Forms/FormSubmissionResourceTest.php`
- `client/components/open/tables/components/OpenFile.vue`

Added 2026-07-29 via `scripts/allowlist-patch.sh`.

### Seam: submission file & signature preview (2026-07-29)

Upstream renders a file cell as a bare `<a href="{signed url}">`, which sends
the user out of the dashboard to a raw download. Those URLs carry a 10-minute
TTL, so an open tab reliably produced an expired link — and because
`AcceptsJsonMiddleware` forces `Accept: application/json` across the whole API,
the failure surfaced as a raw JSON body rather than a page.

`OpenFile.vue` now opens an in-app preview modal (Formy-only
`SubmissionFileModal.vue`) that re-mints a signed URL on demand and, for
`signature` fields, shows the evidence bundle Formy records. The middleware
records the client's original `Accept` header before rewriting it, so the
exception handler can answer a browser navigation with an HTML page while API
clients keep receiving JSON. Both edits are the minimum upstream surface needed;
the rest of the feature lives in Formy-owned files.

Touched files:

- `api/app/Http/Middleware/AcceptsJsonMiddleware.php`
- `client/components/open/tables/components/OpenFile.vue`

Added 2026-07-29 via `scripts/allowlist-patch.sh`.

### Seam: S3 uploads — disable Flysystem visibility retention (2026-07-29)

Our bucket uses S3 Object Ownership = BucketOwnerEnforced and the task role has no s3:GetObjectAcl, so Flysystem's visibility carry-over turned every Storage::move() of an uploaded submission file into a silent failure. Setting 'retain_visibility' => env('AWS_RETAIN_VISIBILITY', false) on the s3 disk removes the ACL lookup; all access is through signed URLs, so there is no visibility to retain, and Laravel ships the same override for Cloudflare R2. Upstream has no equivalent seam, so the config stays patched.

Touched files:

- `api/config/filesystems.php`

Added 2026-07-29 via `scripts/allowlist-patch.sh`.

### Seam: backoffice access guards & chunk recovery (2026-07-29)

Upstream has no backoffice, so its `admin`/`moderator` middleware only answer
403/404 and read the user straight off the store. Formy's console is a real
operator surface: an unauthenticated visitor must land on `/login` with their
intended URL preserved rather than a dead 403, and a user whose profile query
has not resolved yet must be treated as unknown rather than denied. Both
middleware now delegate to Formy-owned `client/lib/backoffice/access.js` so the
resolution rules live in one place; the upstream files stay thin adapters.

`0.error-handler.client.js` upstream matched only Chromium's dynamic-import
wording and always ran a bare `location.reload()`, which re-rendered the page
the user was leaving and ran outside Nuxt's own reload guard. It is now a thin
complement to Nuxt's built-in `nuxt:chunk-reload`: it covers the lazy-component
chunk failures the router never sees, matches every engine's phrasing, and
delegates the reload to `reloadNuxtApp` so there is exactly one loop guard. A
failed CSS preload is deliberately excluded — Vite still resolves the module and
Nuxt `preventDefault()`s it, so reloading would discard unsaved editor state.

Touched files:

- `client/middleware/admin.js`
- `client/middleware/moderator.js`
- `client/plugins/0.error-handler.client.js`

Added 2026-07-29 via `scripts/allowlist-patch.sh`.

### Seam: error boundary Sentry reporting (2026-07-30)

`onErrorCaptured` returns `false`, which stops the error propagating to
Vue's global error handler — precisely the hook the Sentry SDK installs.
Upstream therefore swallows every boundary-caught crash into the browser
console. The boundary now captures to Sentry itself, opt-in via a
`sentryTag` prop so recovery-oriented boundaries (the condition editor
drops the bad value and carries on) stay out of Sentry, and exposes the
resulting `eventId` to the `error` slot so the crash screen can offer a
crash report tied to the exact issue.

Touched files:

- `client/components/app/ErrorBoundary.vue`

Added 2026-07-30.

### Seam: integration deployment kill switch (2026-07-30)

Upstream builds the integration registry by decoding integrations.json
verbatim, so an entry exists on every install the moment the file ships.
That is fine for Slack or a webhook and wrong for Morning (חשבונית ירוקה),
which writes irreversible fiscal documents to a real tax authority: a
document cannot be edited or deleted once issued.

Plan tier alone cannot gate it. PlanPolicy::resolveWorkspaceTier resolves
*every* workspace to `enterprise` whenever pricing_enabled() is false —
self-hosted installs without Paddle credentials, plus the whole test suite
— so the `morning_integration` feature reads true exactly where nobody
bought it. getAllIntegrations() therefore honours an optional
`deployment_flag` config key and drops the entry outright when the flag is
off, which is stronger than hiding it: `integration_id` then fails
validation, handler resolution throws, and the submission runner has
nothing to execute. One choke point, fail-closed, default off.

Touched files:

- `api/app/Models/Integration/FormIntegration.php`

Added 2026-07-30 via `scripts/allowlist-patch.sh`.

### Seam: post-pin upstream parity + Hebrew data-loss fixes (2026-07-31)

Adopts the applicable subset of the 17 upstream commits landed after the
`8a78231f` pin, and fixes four Hebrew-specific defects found while porting
them. Each change is pinned by a regression test that was proven to fail
before the fix.

**Hebrew-critical data loss.** `S3KeyCleaner::removeIllegalCharacters()`
allowlisted `0-9a-zA-Z` only, so every Hebrew character was deleted from an
uploaded file's storage key: `חוזה שכירות.pdf` was stored — and downloaded —
as `-.pdf`. The allowlist is now `\p{L}\p{M}\p{N}`, which also fixes
Cyrillic/Arabic/CJK. Latin behaviour is unchanged because
`replaceLatinCharacters()` still transliterates first, and the dangerous set
(`?`, `#`, `%`, `&`, `+`, `:`, quotes, angle brackets and the whole `\p{C}`
category including the U+202E extension-spoofing override) is still stripped.
This closes a contradiction Formy already documented: `FilenameUrlEncoder::isPlausibleFilename()`
allows `\p{L}` and claims to be "in sync with S3KeyCleaner".

**Silent file loss on submission edit** (upstream `3c5befaa`, partial).
`StoreFormSubmissionJob::storeFile()` treated the base64url-encoded basename
of a signed `file_url` as a temp-asset name. Re-saving an edited submission
that kept its original upload therefore failed the move and returned `null`,
dropping the file — and any signature — from the submission.

**CSV export mojibake** (upstream `ac82524e`). The async export path wrote no
UTF-8 BOM, so Excel opened Hebrew exports as mojibake. `config/excel.php`
already sets `exports.csv.use_bom`, so only the async path diverged.

**Email notification double-escaping** (upstream `0f23c45a`).
`FormSubmissionFormatter` escaped values with `e()` but never set
`value_is_html`, so the Blade template escaped them a second time — Hebrew
gershayim (`צה"ל`) and `&` rendered as entity soup.

**RTL date-picker arrows** (upstream `c60e337c`). `[dir="rtl"]` only matched
when the calendar itself carried the attribute and missed `.vc-nav-arrow`;
`:dir(rtl)` matches inherited direction, which is how Formy sets it.

**Parity features.** Bounded `per_page` on the workspace form list (upstream
`5aebe712`, clamped 1–100, default 10 unchanged); Make (`34ade4a2`,
`38262827`, `763d01bf`), Pabbly (`c750914a`) and Albato (`307ccd56`,
`a3494bc9`) webhook integrations, added to both integration registries
(API English, client Hebrew) and the client component registry; grouped, navigable form-save validation errors
(`aab51bfa`) rebuilt on Formy's i18n instead of upstream's hardcoded English
and without upstream's `computed_variables` dimension, which Formy does not
have; and PDF preview (`ee154178`) added to Formy's richer
`SubmissionFileModal` rather than porting upstream's thinner `OpenFile`
lightbox, reusing the `pdfjs-dist` loader already used by `PdfSigner.vue`.

Deliberately not adopted: `3fdc3068`/`a96c082e` (OIDC identity linking —
Formy has no `App\Enterprise`), `333657aa` (lifetime-license entitlements),
`585f98dd` (upstream PDF stack — Formy owns Browsershot/HMAC), and
`5cd7c751`/`64f605a8` (Codex worktree tooling). `ee154178`'s
`DevCorsMiddleware` hunk was skipped because Formy's explicit origin
allowlist is stricter than upstream's reflect-any-Origin.

Touched files:

- `api/app/Service/Storage/S3KeyCleaner.php`
- `api/app/Jobs/Form/StoreFormSubmissionJob.php`
- `api/app/Service/Forms/FormExportService.php`
- `api/app/Service/Forms/FormSubmissionFormatter.php`
- `api/app/Http/Controllers/Forms/FormController.php`
- `api/resources/data/forms/integrations.json`
- `api/tests/Unit/Service/Storage/StorageFileNameParserTest.php`
- `api/tests/Feature/Forms/FormSubmissionExportTest.php`
- `api/tests/Feature/Forms/SubmissionFileStorageTest.php`
- `api/tests/Feature/Forms/DashboardListFilterTest.php`
- `api/tests/Feature/Integrations/Email/EmailIntegrationTest.php`
- `client/components/forms/heavy/DateInput.vue`
- `client/components/open/components/SubmissionFileModal.vue`
- `client/components/open/tables/components/OpenFile.vue`
- `client/components/open/forms/components/FormEditor.vue`
- `client/components/open/forms/components/FormEditorNavbar.vue`
- `client/components/open/forms/components/form-components/FormErrorModal.vue`
- `client/composables/components/useComponentRegistry.js`
- `client/data/forms/integrations.json`
- `client/i18n/lang/he.json`
- `client/i18n/lang/en.json`
- `client/test/unit/upstream-active-parity.test.ts`

Added 2026-07-31.

### Seam: second-pass Hebrew defect sweep (2026-08-02)

A follow-up bug hunt over the same surfaces as the 2026-07-31 seam, looking
for siblings of the two defect classes that pass found: ASCII-only pattern
matching applied to Hebrew, and edit-path data loss. Five defects, each
pinned by a regression test proven to fail before the fix.

**Signature silently erased when a submission is edited.**
`StoreFormSubmissionJob::storeSignature()` kept its own dispatch instead of
delegating to `storeFile()`. Its gate, `preg_match('/^[\/\w\-. ]+$/', $value)`,
can never match a signed URL — `\w` is ASCII-only and the class excludes `:`
and `?` — and a signed URL carries no comma, so the base64 branch returned
`null`. The 2026-07-31 fix to `storeFile()` was therefore never reached for
signatures: re-saving an edited submission dropped the respondent's
signature. Both call sites now share one `isLocalAppUrl()` helper, so the two
paths cannot drift apart again. Verified that `FILTER_VALIDATE_URL` rejects
`data:` URIs, so newly drawn base64 signatures still take the original branch.

**Hebrew names produced unusable slugs.** `Str::slug()` defaults to the
English transliteration map, which maps no Hebrew character, so
`Str::slug('טופס יצירת קשר')` returned `''`. `Form` was masked by its random
six-character suffix, but `Template` has no suffix, so spatie's
`makeSlugUnique()` turned every Hebrew template into `-1`, `-2`, `-3`… Those
values fail Formy's own `CustomSlugRule` (`^[a-z0-9]+(?:-[a-z0-9]+)*$`) — the
same kind of internal contradiction as the `S3KeyCleaner` one. Fixed with
`->usingLanguage('he')`, which activates the Hebrew map that
`voku/portable-ascii` already ships (`tvps-ytsyrt-qshr`). Measured against
Latin, Spanish, Hungarian, Cyrillic and Arabic inputs: the map is strictly
additive, only Hebrew changes. `doNotGenerateSlugsOnUpdate()` means existing
rows keep their slugs, so no migration is required.

**English users were shown Hebrew.** `client/i18n/lang/en.json` was missing
263 keys present in `he.json`, and `nuxt.config.ts` sets
`fallbackLocale: 'he'`, so those strings rendered as Hebrew. `en.json` had no
`auth.login` node at all while `pages/login.vue` calls `t('auth.login.title')`,
which put the entire sign-in, sign-up, 2FA, password-reset, OAuth and SSO
surface into Hebrew for English users. 237 of the 263 were live. A further 6
keys existed in neither bundle, so vue-i18n rendered the raw key path to the
user (a Pro upgrade modal literally read
`editor.field_options.secret_input_upgrade_desc`). Both bundles are now 3282
keys. The pre-existing i18n suites only guarded their own subtree, which is
why this went unnoticed; the new guard is bundle-wide and also fails on
dangling `t()` keys.

**Regex logic conditions matched bytes, not characters.**
`FormLogicConditionChecker::matchesRegex()` compiled without the `u` modifier,
so `^.{4}$` did not match `שלום` — four characters, eight bytes — while the
browser evaluated the identical condition with `new RegExp()`, which counts
characters. Client and server therefore disagreed about whether a field was
visible, and because `CustomFieldValidationRule` runs the same conditions, a
valid Hebrew submission could be rejected outright.
`LogicPropertyValidator` was given the same modifier so a pattern accepted at
save time cannot fail at evaluation time. Invalid patterns still degrade to
"did not match" exactly as before.

**Content-length logic conditions matched bytes, not characters.** The same
divergence survived in `FormLogicConditionChecker::checkLength()`, which the
regex fix did not touch: the six `content_length_*` operators counted bytes
with `strlen()` while the browser counts characters with
`String.prototype.length`. `content_length_greater_than 4` was therefore false
in the browser and true on the server for `שלום`, so a Hebrew answer could be
hidden on screen yet required on submit — and, because the same evaluator
drives `AbstractIntegrationHandler` and Morning issuance, could silently
trigger or suppress an integration. Switched to `mb_strlen()`. The existing
`content_length` test only used ASCII, where bytes and characters coincide,
which is why it never caught this.

**PHP 9 parse error.** `S3KeyCleaner` interpolated `"${separator}"`, a syntax
deprecated in PHP 8.2 and removed in PHP 9, where it becomes a `ParseError`
that would stop the whole file compiling.

Touched files:

- `api/app/Jobs/Form/StoreFormSubmissionJob.php`
- `api/app/Models/Forms/Form.php`
- `api/app/Models/Template.php`
- `api/app/Service/Storage/S3KeyCleaner.php`
- `api/app/Service/Forms/FormLogicConditionChecker.php`
- `api/app/Rules/PropertyValidators/LogicPropertyValidator.php`
- `api/tests/Feature/Forms/SubmissionFileStorageTest.php`
- `api/tests/Unit/Service/Forms/FormLogicConditionCheckerTest.php`
- `api/tests/Feature/Forms/HebrewSlugGenerationTest.php`
- `client/i18n/lang/he.json`
- `client/i18n/lang/en.json`
- `client/test/unit/locale-bundle-parity.test.ts`

Added 2026-08-02.

### Seam: upstream_v2 rollout hardening (2026-08-02)

Preparation for turning on the five `upstream_v2.*` flags imported at the
`8a78231` pin. Each flag was assessed against upstream before being enabled;
the defects below all had to be fixed first, and several turned out to affect
code that is already live.

**Masked input stored a value its own validator rejects.**
`useInputMask().formatValue()` appended every mask literal unconditionally, so
input that had not yet reached a literal still got it: typing `05` into
`999-999-9999` produced `05--`, and that string — not the display string — is
what `MaskInput.vue` assigns to `compVal` and submits.
`api/app/Rules/InputMaskRule.php` then rejects it, so a respondent who
part-filled an optional masked field got a format error on a value they never
typed. Literals are now buffered and flushed only when a following character
actually consumes them.

The same mismatch came back for an optional slot (`9?`) ahead of required
ones (added 2026-10-10). `formatValue()` filled the optional slot whenever the
next character fit, so `99?9-9999` stored six digits as `123-456` and
`999?-999-9999` stored a nine-digit landline as `021-234-567`; the rule leaves
an optional slot empty when the remaining characters are only enough for the
required slots and rejected both. A value that fills every required slot only
that way is now formatted that way (`12-3456`, `02-123-4567`), on screen and in
the stored value, while a value still being typed keeps filling slots in order.
`client/test/fixtures/input-mask-parity.json` holds both suites to one reading.

**Mask presets were US-only.** `(999) 999-9999` and the ZIP+4 `99999-9999`
match nothing an Israeli respondent types. Replaced with mobile, landline,
9-digit ת.ז., the 7-digit postal code, date and card. The pattern editor and
the masked input itself are pinned `dir="ltr"`: the mask engine's cursor
arithmetic is index-based and assumes visual order.

**The SDK bridge could hand form data to an origin it never handshook with.**
`emitMessage()` posted to `window.parent` with `getPostTargetOrigin()`, which
falls back to `'*'` whenever the parent origin cannot be resolved — and
`emitReady()` fires on a 100ms timer carrying `data`, `currentPage` and
`darkMode`, on the public unauthenticated form page. A `window.parent`
reference survives a cross-origin navigation, so a wildcard post can be
delivered to whatever the embedder navigated to. Parent-bound events are now
queued until the handshake locks an origin, then flushed in order (capped at
50). The host SDK starts its handshake independently of `ready` and retries
every 250ms for 3s, so nothing deadlocks; a bare `<iframe>` embed with no SDK
has no listener to begin with.

The same wildcard existed on the **legacy `form-submitted` broadcast** in
`useFormManager.js`, which carries the complete submission payload and is not
behind any flag — it ships today. It now resolves the embedding origin and
pins to it, falling back to `'*'` only when the browser exposes neither
`ancestorOrigins` nor a referrer. The self-directed post is pinned to
`window.location.origin`.

`resolveInitialTrustedOrigin()` also read `ancestorOrigins[length - 1]`, the
*top-level* ancestor. Every post on this bridge targets `window.parent`, so for
a nested embed the browser would silently drop the message. Now reads index 0.
Identical behaviour for the non-nested case.

Host-side `matchesMessageSource()` was left alone: it already pins on
`event.source === iframe.contentWindow`, which cannot be forged, so its
`_targetOrigin === '*'` branch grants nothing.

**Auto-advance stranded keyboard and screen-reader users.** Focus movement was
gated on the *separate* `auto_focus` setting, so with `auto_focus` off the
focused renderer advanced the slide and left the focus ring on a control that
had just been transitioned away. Auto-advance is a navigation the respondent
never requested, so focus now always follows it, while `auto_focus` continues
to govern initial and manual navigation. The slide change is announced through
a polite live region, and the icon-only prev/next buttons carry labels (their
container had an `aria-label` on a plain `div`, which exposes nothing).

**Auto-advance was instantaneous.** Rating, scale and flat-select emitted
`input-filled` on the same tick as the click, so a mis-click was committed
before the respondent could see which option registered.
`FocusedSelectorInput` already waited 300ms for its animation; the other three
now share `AUTO_ADVANCE_FEEDBACK_MS` so the perceived latency is uniform and
cannot drift, and a pending advance is cancelled when the answer changes again
or the component unmounts.

**Select option images were ungated and unvalidated.** Editor-side the control
is now behind the existing `file_upload` plan feature, mirrored server-side by
`PlanPolicy::stripSelectOptionImages()` so a downgraded or duplicated form
cannot retain it. `FormController::uploadAsset()` rejects non-images using the
content-sniffed `UploadSecurityInspection::$isImage` rather than the
client-supplied type; the endpoint is deliberately unauthenticated, so without
this it was a general-purpose file drop onto our S3 bucket. `ImageInput.vue`
carried 12 hardcoded Hebrew strings — invisible to `i18n-scan.mjs`, which
skips strings containing Hebrew — and promised Pro workspaces a 50 MB limit
the server rejects at 5 MB.

Verified: `i18n-scan --max 0` and `rtl-scan --max 0` clean, 2847 client tests
pass (the two `pdfjs-dist` suites remain absent by design).

Touched files:

- `client/composables/useInputMask.js`
- `client/components/forms/heavy/MaskInput.vue`
- `client/components/open/forms/fields/components/InputMaskOptions.vue`
- `client/lib/sdk/sdkBridgeMessaging.js`
- `client/lib/sdk/useSdkBridge.js`
- `client/lib/forms/composables/useFormManager.js`
- `client/lib/forms/focused-auto-next.js`
- `client/components/open/forms/OpenFormFocused.vue`
- `client/components/forms/heavy/RatingInput.vue`
- `client/components/forms/core/ScaleInput.vue`
- `client/components/forms/core/FlatSelectInput.vue`
- `client/components/forms/core/FocusedSelectorInput.vue`
- `client/components/forms/core/SelectInput.vue`
- `client/components/forms/heavy/ImageInput.vue`
- `client/components/open/forms/fields/components/FieldOptions.vue`
- `client/components/open/forms/components/CopyContent.vue`
- `client/components/pages/forms/show/EmbedCode.vue`
- `client/test/unit/use-input-mask.test.ts`
- `client/test/unit/use-sdk-bridge-postmessage.test.ts`
- `client/test/unit/hebrew-locale-audit.test.ts`
- `client/i18n/lang/he.json`
- `client/i18n/lang/en.json`
- `api/app/Service/Plans/PlanPolicy.php`
- `api/app/Http/Controllers/Forms/FormController.php`
- `api/resources/lang/he/messages.php`
- `api/resources/lang/en/messages.php`

Added 2026-08-02.

### Seam: transactional email is signed by the running app (2026-08-02)

Upstream hardcodes `© <year> CodePal.` in the shared mail footer, so every
Formy email — including the very first one a user ever receives — was signed
by a company they have never heard of. The footer now reads
`config('app.name')`, which is the same value already used by the header and
the "Regards," salutation, so all three finally agree.

Touched files:

- `api/resources/views/vendor/mail/html/message.blade.php`
- `api/resources/views/vendor/mail/text/message.blade.php`

Added 2026-08-02.

## Israel-only date timezone, picker removed (2026-08-02)

Upstream exposes a 51-entry timezone picker on the date field because the value
exists to line a form up with a Notion database. Formy has no Notion
integration, and every Formy author and respondent is on Israel time, so the
control asked a question with exactly one right answer — and, since the list is
ordered by UTC offset, it opened on `Etc/GMT+12` with nothing selected.

- Remove the `timezone` `select-input` from the date field options, along with
  the `timezonesOptions` builder and the `~/data/timezones.json` import.
- Stamp `Asia/Jerusalem` when the author switches `with_time` on, via the
  `onFieldWithTimeChange` handler — now the only writer of the value. It fills
  a *blank* value only, so a zone stored while the picker still existed
  survives.
- Drop the `timezone` / `timezone_help` strings from both locales.

Pinned by `client/test/unit/date-field-timezone-default.test.ts`.

Touched files:

- `client/components/open/forms/fields/components/FieldOptions.vue`
- `client/test/unit/date-field-timezone-default.test.ts`
- `client/i18n/lang/he.json`
- `client/i18n/lang/en.json`

Added 2026-08-02.

## Computed field display templates + vue-i18n literal braces (2026-08-02)

A computed field rendered a bare value (`5 דקות`, `120 ₪`). Authors asked to wrap
it in their own sentence. Added an optional `display_template` property carrying
a `{value}` token — consistent with the formula editor's existing `{field_id}`
syntax — applied to rendered numbers in both time-difference and numeric modes.

Design constraints encoded in the resolvers:

- A template missing the `{value}` token is treated as absent. Losing the number
  is worse than ignoring a half-typed template; the editor surfaces a non-blocking
  inline error instead.
- An empty computed value yields empty output, so a field never renders
  `סה״כ  ₪` before the respondent answers.
- `empty_text` / `negative_text` are already whole author-written sentences and
  are not wrapped; a *shown* negative duration is.
- With a template the read-out is natural language, so the LTR pin on the `clock`
  and `decimal_hours` formats is dropped (`dir: null`). No FSI/PDI isolates are
  emitted — those leak invisible characters into CSV/PDF/email exports.

Also fixes a live bug this work uncovered: vue-i18n treats `{token}` as a named
interpolation, so the seven computed messages that document the `{field_id}` /
`{value}` syntax literally were shipping with that syntax deleted at render time
(`formula_help`, `formula_placeholder`, `error_invalid_chars`, …). They compile
cleanly, so the compile-only `i18n-message-syntax.test.ts` could not catch it.
Escaped to `{'{'}token{'}'}` and pinned by a new test that renders through a real
`createI18n`.

Touched files:

- `client/lib/forms/computed/timeDifference.js`
- `client/components/open/forms/fields/components/ComputedFieldOptions.vue`
- `client/i18n/lang/he.json`
- `client/i18n/lang/en.json`
- `client/test/fixtures/computed-parity.json`
- `client/test/unit/computed-field-options.test.ts`
- `client/test/unit/computed-literal-syntax-i18n.test.ts`
- `api/app/Service/Forms/Computed/ComputedDisplay.php`
- `api/app/Rules/PropertyValidators/TypePropertyValidator.php`

### Seam: auto-focus never scrolls past the form header (2026-08-02)

Upstream's `focusOnFirstFormElement()` calls `ele.focus()` on the first
visible control in the *whole document*. `HTMLElement.focus()` scrolls every
scrollport between the element and the viewport until the element is fully
revealed, so on any form whose header (cover image, logo, title, rich-text
description) is taller than the fold, the respondent lands mid-form with the
header scrolled off-screen. Measured on `formy.co.il/forms/1bipos`: the page
jumped to `scrollY` 1016 on iPhone 13 and 797 at 1280×720 — the first field
sat 1328px down, roughly two screens past the fold.

Auto-focus is now conditional instead of unconditional: the first field is
focused only when it is already fully inside the viewport and inside every
scrollport ancestor, and the call always passes `{ preventScroll: true }` so
the page can never jump. The lookup is also scoped to `#public-form`'s
rendered `<form>`, because skipping the focus when the field is below the
fold would otherwise let page chrome above it become the first "visible"
candidate.

Touched files:

- `client/lib/forms/public-page.js`

Formy-new coverage (no allowlist entry required):

- `client/test/unit/public-page-auto-focus.test.ts`

Added 2026-08-02.

Added 2026-08-02.

### Seam: Hebrew field values never render left-to-right (2026-08-02)

Three defects made a Hebrew form read the wrong way round.

The computed read-out (`שדה מחושב`) rendered flush-left inside an RTL form.
`FieldOptions` stamped `align: 'left'` on every input field the moment its
settings panel opened, even though input fields expose no alignment control —
that lives in `BlockOptions`, and only for `nf-text`, `nf-image` and
`nf-video`. `BlockRenderer` honoured the stray value. The default is gone, and
alignment resolves through `resolveBlockAlignClass`, which reads `align` only
for the blocks that can actually set it, so forms that already stored the bad
value heal themselves.

Number-mode computed fields ignored their display template and were pinned
LTR, so `סה״כ לתשלום: {value} ₪` never rendered and would have rendered
backwards. Both modes now bind the resolved display text and take direction
from `resolveComputedDisplay`: bare numbers stay LTR, authored prose follows
the form.

Date fields showed the time before the date — `00:05 06/08/2026`.
`dd/MM/yyyy HH:mm` is two numeric runs separated by a neutral space, and the
bidi algorithm reverses their order in an RTL paragraph (ranges reversed too).
Verified in headless Chromium: `06/08/2026 00:05` rendered as
`00:05 06/08/2026`, and `06/08/2026 - 10/08/2026` as
`10/08/2026 - 06/08/2026`. The formatted value is now isolated as LTR, which
keeps the cell right-aligned while the value reads correctly.

The same reordering hits respondent-supplied phone numbers, IP addresses and
barcodes in the submissions table — none of them carry a strong character, so
`OpenText` and `OpenUrl` resolve direction per value with `dir="auto"`.

Touched files:

- `client/components/forms/heavy/DateInput.vue`
- `client/components/open/forms/BlockRenderer.vue`
- `client/components/open/forms/fields/components/BlockOptions.vue`
- `client/components/open/forms/fields/components/FieldOptions.vue`
- `client/components/open/tables/components/OpenDate.vue`
- `client/components/open/tables/components/OpenText.vue`
- `client/components/open/tables/components/OpenUrl.vue`

Formy-new coverage (no allowlist entry required):

- `client/lib/forms/blockAlignment.js`
- `client/test/unit/rtl-field-rendering.test.ts`

Added 2026-08-02.

### Seam: prefills reach an already-rendered form (2026-08-02)

Upstream applies prefills (`prefill`, date `prefill_today`, matrix `prefill`)
exactly once, during form initialization. The form editor's live preview keeps
that initialized form mounted while the author edits fields, so toggling
"מילוי מראש בתאריך של היום" — or editing any prefill — changed the config but
never the previewed value: the author saw an empty date field and had to
reload the editor to confirm the setting worked.

Prefills are now tracked (`client/lib/forms/prefill.js`) so a *configuration*
change can be re-applied after initialization, in both directions (switching a
prefill on fills the field, switching it off clears it). Only values that are
still exactly what we prefilled are touched — anything the respondent (or the
author, trying the preview) typed is left alone — and the resolved value is
normalized the same way initialization does it, so select prefills still land
as option names. `prefill_today` is keyed off the configuration signature, not
the resolved timestamp, so unrelated edits never refresh the stamped date.

The same class of bug lived in three inputs that mirrored the bound value into
local state only on the *first* change (`if (!oldVal)`), leaving the visible
control stale whenever the value was replaced or cleared from outside. All
three now follow every external change, guarded against echoing their own
writes back.

Touched files:

- `client/lib/forms/composables/useFormInitialization.js` — prefill bookkeeping via the new tracker; `syncPrefillValues()`; select/checkbox normalization extracted into a reusable helper.
- `client/lib/forms/composables/useFormManager.js` — watch the form's prefill signature and re-apply on change.
- `client/components/forms/heavy/DateInput.vue` — follow every external value change (including clears); publish range values as whole assignments and collapse an emptied range to `null`.
- `client/components/forms/core/SelectInput.vue` — mirror every external value change into `selectedValues`.
- `client/components/forms/heavy/FileInput.vue` — re-sync on external changes (loop-guarded against its own `files` watcher) and drop thumbnails when the value is cleared.

Formy-new files (no allowlist entry required):

- `client/lib/forms/prefill.js`
- `client/test/unit/form-prefill-sync.test.ts`
- `client/test/nuxt/form-prefill-live-updates.spec.ts`
- `client/test/nuxt/date-input-external-value.spec.ts`
- `client/test/e2e/form-editor-preview.spec.ts`

Three further divergences from upstream live in `client/lib/forms/prefill.js`:

- `prefill_today` is stamped as a local wall-clock value with the local UTC
  offset (`yyyy-MM-dd'T'HH:mm:ssXXX`), the same shape the date picker produces,
  instead of upstream's `new Date().toISOString()`. The API formats stored dates
  with Carbon under `app.timezone = UTC`, so a `…Z` stamp made every form opened
  after ~21:00 Israel time report the *previous* day in submission emails, CSV
  exports and PDFs. Date-only fields are stamped at local midnight.
- "Has the respondent touched this field?" treats empty containers (`{}`, `[]`,
  `''`) as empty, because `MatrixInput` rewrites `null` to `{}` and `FileInput`
  writes `[]` back through its own watcher — otherwise a cleared matrix/file
  prefill was permanently mistaken for respondent input.
- The initial capture applies the *normalized* value. Upstream's equivalent path
  writes the raw prefill and relies on a later normalization pass that the
  pending-submission path never runs, which rendered select prefills blank.

Added 2026-08-02.

### Seam: the page count can shrink under a mounted form (2026-08-02)

Upstream clamps `state.currentPage` only when the structure adapter is rebuilt
(initialization, or a presentation-style switch). The editor preview keeps one
form manager alive while the author edits, so deleting the only field on the
last page removes the page while the preview is sitting on it — the preview
then rendered nothing, with no control to get back. `useFormManager` now
watches the structure's `pageCount` and clamps into range whenever it shrinks.

Touched file: `client/lib/forms/composables/useFormManager.js`
(`clampCurrentPage()` extracted from `replaceStructure()`, plus the watcher).
Covered by `client/test/nuxt/form-manager-page-clamp.spec.ts` and the page case
in `client/test/e2e/form-editor-preview.spec.ts`.

Added 2026-08-02.

### Seam: hidden "prefill with today" date fields (2026-08-02)

Hidden fields never reach the browser, so `addHiddenPrefills()` is the only
thing that can fill them. Upstream bails out when `prefill` is null and only
*then* checks `prefill_today` — but the editor stores the toggle with a null
`prefill` (there is no literal value to keep), so the date branch was
unreachable and hidden "today" fields arrived empty for every submission that
doesn't come from the browser (API clients, no-JS). The `prefill_today` check
now runs before the null guard, and skips hours-only fields the same way the
client does.

Touched file: `api/app/Jobs/Form/StoreFormSubmissionJob.php`
(already allowlisted). Covered by
`api/tests/Feature/Forms/HiddenDatePrefillTest.php`.

Added 2026-08-02.

### Divergence: "today" is neither past nor future (2026-08-02)

Upstream's date field treats `prefill_today` and `disable_past_dates` /
`disable_future_dates` as mutually exclusive: switching one on silently
animated the other off. "Default to today and don't allow earlier dates" is the
canonical appointment-booking setup and was impossible to express, for no
reason — `DateInput`'s `minDate`/`maxDate` bracket the whole of today
(`startOfDay` / `endOfDay`), and the API's `after:yesterday` / `before:tomorrow`
rules accept it too. The three toggles are now independent; the two limit
toggles still exclude each other, and `prefill_today` still excludes
`date_range` (range prefills are unsupported).

Touched file: `client/components/open/forms/fields/components/FieldOptions.vue`
(already allowlisted). Covered by the toggle case in
`client/test/e2e/form-editor-preview.spec.ts` and
`api/tests/Feature/Forms/HiddenDatePrefillTest.php`.

Added 2026-08-02.

### Seam: integration runs that delivered nothing (2026-08-02)

Upstream records an integration run as `success` whenever the handler doesn't
throw. An email notification whose recipients all fail to resolve — a typo, an
empty answer, a mention the plan can't expand — therefore showed up green in the
events modal, so "no email arrived" was undiagnosable from the product. A third
status, `skipped`, was added alongside `success`/`failed` so a run that resolved
zero recipients is visibly distinct from one that delivered.

Touched file: `api/app/Models/Integration/FormIntegrationsEvent.php`
(the `STATUS_SKIPPED` constant). Produced by
`EmailIntegration::successEvent()`; covered by
`api/tests/Feature/Integrations/Email/EmailIntegrationTest.php`.

Added 2026-08-02.

### Seam: the last run of an integration on the list payload (2026-08-02)

Upstream's integration list answers "is it switched on" and nothing else, so the
form integrations page could not tell an owner whether a row was actually
delivering. Finding that out meant opening the events modal once per row.
`last_event` — the status, skip reason and timestamp of the most recent run —
is added to the resource (via `FormIntegration::latestEvent()`, a
`latestOfMany` relation, and `FormIntegrationLastEventResource`) so the list can
answer it inline. It is emitted through `whenLoaded`, so a caller that does not
eager-load the relation gets the untouched upstream payload.

Touched file: `api/app/Http/Resources/FormIntegrationResource.php`. Covered by
`api/tests/Feature/Integrations/IntegrationHealthTest.php` and, on the client,
`client/test/unit/integration-health.test.ts`.

Added 2026-08-02 via `scripts/allowlist-patch.sh`.

### Seam: scheduler heartbeat survives a cache blip (2026-08-03)

The scheduler heartbeat runs every minute against a networked cache. Upstream calls Cache::put/Cache::get bare, so a transient ElastiCache DNS failure (`RedisException: getaddrinfo for formy-redis...cache.amazonaws.com failed: Try again`) surfaced as an unhandled exception once per tick rather than as an unhealthy run. Both paths now catch, log a warning and return `Command::FAILURE` — the same signal the check mode already uses for "the scheduler is not alive" — so an infrastructure blip degrades instead of crashing. No change to the healthy-path behaviour or exit codes. Covered by `api/tests/Feature/Console/SchedulerStatusCommandTest.php`.

Touched files:

- `api/app/Console/Commands/SchedulerStatusCommand.php`

Added 2026-08-03 via `scripts/allowlist-patch.sh`.

### Seam: a half-configured validation rule no longer blocks submissions (2026-08-03)

The editor persists a condition row the moment a field is picked —
`ColumnCondition.vue::refreshContent()` emits `{operator, property_meta}` with
no `value` key, and `operatorChanged()` never adds one for string/date
operators. Saving a form with a row left half filled therefore stored a
condition the checker could not evaluate: `checkBefore()` read
`$condition['value']` on an absent key, PHP 8 raised *Undefined array key
"value"*, Laravel's error handler rethrew it as an `ErrorException`, and
`CustomFieldValidationRule` swallowed it into the opaque
`validation.custom_logic_error` — "אירעה שגיאה בלוגיקת האימות." The respondent
could not submit, the message named neither the field nor the cause, and
nothing was written to the log. The same throw was *uncaught* in
`FormLogicPropertyResolver::isRequired()/isHidden()`, where a half-configured
show/hide rule produced a 500 instead.

`FormLogicConditionChecker` now knows the difference between "this condition is
false" and "nobody finished writing this condition":
`hasCompleteConditions()` walks the tree, and `and`/`or` groups drop incomplete
children instead of evaluating them, so the finished half of a rule is still
enforced while the unfinished half is ignored. A tree with nothing enforceable
in it evaluates to `false`, so a logic action never fires off an unwritten
rule. `CustomFieldValidationRule` short-circuits to "valid" for such a rule,
catches `\Throwable` rather than `\Exception`, logs the real reason, and names
the offending field in the message it shows the respondent. Whether an operator
needs a value is read from `open_filters.json` — the same source the editor's
`needsInput()` uses — and an operator missing from that map keeps the legacy
behaviour, so unmapped legacy operators such as checkbox `equals` still
evaluate. `client/lib/forms/FormLogicConditionChecker.js` mirrors the rule so
the browser and the API keep agreeing, and the editor now says out loud that a
value-less row will not be enforced. The rule button in the field settings panel
carries the same warning, because the condition editor sits inside a popover
and the per-row hint disappears with it.

The browser checker answers "does this operator take a value" from
`client/lib/forms/conditionValueRequirements.js`, a precomputed slice of
`open_filters.json`, rather than from the 27 KB file itself: the checker is
reached from `useFieldState` on every public form render, and importing the
whole mapping there would have put all 27 KB into the form bundle for one
boolean question. `client/test/unit/condition-value-requirements.test.ts`
rebuilds the slice from `open_filters.json` and fails if the two disagree.

Touched files:

- `api/app/Service/Forms/FormLogicConditionChecker.php`
- `api/app/Rules/CustomFieldValidationRule.php`
- `api/resources/lang/he/validation.php`
- `api/resources/lang/en/validation.php`
- `api/tests/Unit/Service/Forms/FormLogicConditionCheckerTest.php`
- `api/tests/Feature/Forms/FormValidationTest.php`
- `client/lib/forms/FormLogicConditionChecker.js`
- `client/lib/forms/conditionValueRequirements.js`
- `client/components/open/forms/components/form-logic-components/ColumnCondition.vue`
- `client/components/open/forms/components/CustomFieldValidation.vue`
- `client/i18n/lang/he.json`
- `client/i18n/lang/en.json`
- `client/test/unit/FormLogicConditionChecker.test.ts`
- `client/test/unit/condition-value-requirements.test.ts`
- `client/test/nuxt/column-condition.component.spec.ts`
- `client/test/nuxt/custom-field-validation.component.spec.ts`
- `api/tests/Feature/Forms/FormLogicTest.php`

Added 2026-08-03.

### Seam: ignore the Pest log an agent left in api/ (2026-08-03)

`api/output.txt` — a 31,269-line Pest run log carrying 4,952 absolute `/Users/…` paths — was committed by mistake and, because `scripts/build-public-source-archive.sh` archives from `git archive HEAD` and strips only `.cursor .github infra node_modules`, it shipped in every public AGPL source release. The file is deleted and `api/.gitignore` gains a `/output.txt` rule so a regenerated log cannot be re-committed. No behaviour change; the rule is additive and matches nothing upstream tracks.

Touched files:

- `api/.gitignore`

Added 2026-08-03 via `scripts/allowlist-patch.sh`.

### Seam: Logout must clear the impersonation token

An admin who impersonates a user parks their own JWT in the opnform_admin_token cookie. The store's logout() cleared only opnform_token, so isImpersonating stayed true after logging out, <ToolsStopImpersonation /> kept rendering on the login screen, and clicking it restored the admin's JWT with no credentials. logout() now calls clearTokens(), matching the LocalActor provider (composables/auth-providers/localActorLogout.js), which already documented clearTokens() as the correct logout contract.

Touched files:

- `client/stores/auth.js`

Added 2026-08-03 via `scripts/allowlist-patch.sh`.

### Seam: comparing a date field against another date field (2026-08-03)

A date condition could only be compared against a literal date picked from a
calendar, so the most common date rule of all — "כאשר שעת סיום לפני שעת התחלה" —
was not expressible. Text, number, email, url, phone and computed conditions
have always been able to reference another field, because their value input is
`MentionInput`; `date` was the only type left out, because its value input is
`DateInput`.

The stored value is the *same* mention span `MentionInput` emits, so no
evaluation, storage or validation code learns a new shape: a single bare mention
already resolves to the raw referenced answer in both
`FormLogicConditionChecker` implementations, and
`LogicPropertyValidator::valueHasCorrectType()` already whitelists mention
strings. The whole change is authoring UI plus a compatibility gate in the new
`client/lib/forms/conditionFieldReference.js`.

The gate exists because a date answer has three mutually incomparable storage
shapes — `2026-08-01T09:30:00+03:00` for a plain or `with_time` field, `09:30`
for `time_only`, and a two-element array for `date_range` — and both checkers
compare them with a raw `<`/`>`. `'09:30' < '2026-08-01T…'` is *always* true
because `'0' < '2'`, so an hours-only field may only reference another
hours-only field, a range field is never comparable, and only the
value-comparison operators (`equals`, `before`, `after`, `on_or_before`,
`on_or_after`) offer the affordance at all — the relative ones take a day count.
Incompatible fields stay in the list but are disabled with the reason, a
dangling reference is called out inline, and a `with_time` mismatch is hinted
rather than blocked.

Two adjacent bugs are fixed in the same seam:

**The condition picker ignored the field's own date shape.**
`ColumnCondition.inputComponentData` rendered a bare `DateInput` for every date
property, passing none of `timeOnly` / `withTime` / `timeFormat`. A condition on
an hours-only field therefore opened a full calendar and stored an ISO datetime
while the submitted answer was `09:30`, so every fixed-value `before`/`after` on
such a field was decided by `'0' < '2'` instead of by the clock. Saved fixed
values on hours-only fields were already wrong; they now render blank until
re-picked.

**`equals` on dates disagreed between client and server.** JS `checkEquals`
routed through `areValidNumbers`, which uses lenient `parseFloat` —
`parseFloat('2026-08-01T…')` is `2026`, so *any two dates in the same year*
compared equal, and `parseFloat('09:30')` is `9`, so 09:30 equalled 09:45. PHP
never had this bug, because `checkEquals` additionally requires `is_numeric()`
on both operands. The JS now mirrors that. `greater_than`/`less_than` keep their
lenient parsing, which existing forms rely on for answers like "12 apples".

**`equals` treated two unanswered fields as equal.** Both checkers resolve an
unanswered field reference to `null`, and PHP `checkEquals` opens with
`!isset($condition['value']) → false`. The JS had no such guard, so it fell
through to `null === null` and returned `true`: on an untouched form, a rule
like "כאשר שעת סיום שווה שעת התחלה" was met client-side and not met
server-side. The JS now returns `false` for a `null`/`undefined` condition
value, matching `isset()`; `false`, `0` and `''` still compare, and
`checkContains` / `checkStartsWith` / `checkendsWith` already had the
equivalent guard. `does_not_equal` is `!checkEquals` in both engines, so it
flips consistently. Pre-existing — it affected every mention-bearing `equals`
rule — but date references make it easy to reach.

**A stranded reference rendered as an empty date picker.** The affordance is
withdrawn when the condition's own property becomes a range, which also hid the
mention the author had already saved: the rule silently never fired and the
editor showed a blank calendar with nothing to explain it. The warning now also
covers that case, and is scoped to `date` properties so text and number
conditions — where a mention is a legitimate value — are untouched.

Touched files:

- `client/components/open/forms/components/form-logic-components/ColumnCondition.vue`
- `client/lib/forms/FormLogicConditionChecker.js`
- `client/lib/forms/conditionFieldReference.js` (new)
- `client/i18n/lang/he.json`
- `client/i18n/lang/en.json`

Covered by `client/test/unit/condition-field-reference.test.ts`,
`client/test/unit/FormLogicConditionChecker.test.ts`,
`client/test/nuxt/column-condition.component.spec.ts`,
`client/test/nuxt/condition-editor.integration.spec.ts`,
`api/tests/Unit/Service/Forms/FormLogicConditionCheckerTest.php`,
`api/tests/Unit/Rules/LogicPropertyValidatorTest.php` and
`api/tests/Feature/Forms/FormValidationTest.php`.

Added 2026-08-03.

### Seam: Email integration spam gate reads the resolved recipient list

The recipient box is a contenteditable, so data.send_to is markup. Gating the spam check on a raw string comparison to the creator's address stopped matching the moment addresses rendered as chips, silently switching the check off for everyone. The gate now compares the resolved recipient list, and these cases pin that down.

Touched files:

- `api/tests/Unit/Service/Integrations/EmailIntegrationSpamServiceTest.php`

Added 2026-08-03 via `scripts/allowlist-patch.sh`.

### Seam: sliding JWT sessions and a version-insensitive UA fingerprint

Upstream issues a JWT with a fixed lifetime and offers no way to renew it, and the auth cookie's `maxAge` is pinned to that expiry — so an actively-used session still died on a fixed clock. `AuthenticateJWT` compounded this by binding the token to a bcrypt hash of the *exact* User-Agent and calling `auth()->invalidate()` on mismatch, which permanently blacklisted the token every time a browser or OS update rewrote its UA string.

Formy adds `POST /auth/refresh` plus a client plugin that renews past the token's half-life, turning the fixed lifetime into an inactivity window. The remember-me choice rides along in an `rmb` claim so renewals keep the extended lifetime, and the outgoing token is left un-blacklisted so in-flight requests do not 401. The `ua` claim is now built from a version-stripped User-Agent (`App\Service\Auth\UserAgentFingerprint`); pre-existing claims that hashed the raw string are still accepted so the deploy does not sign everyone out.

Touched files:

- `api/app/Http/Controllers/Auth/RefreshTokenController.php` (new)
- `api/app/Service/Auth/UserAgentFingerprint.php` (new)
- `api/app/Http/Controllers/Auth/Traits/ManagesJWT.php`
- `api/app/Http/Controllers/Auth/RegisterController.php`
- `api/app/Http/Controllers/Auth/TwoFactorVerificationController.php`
- `api/app/Http/Middleware/AuthenticateJWT.php`
- `api/app/Models/User.php`
- `api/routes/api.php`
- `client/api/auth.js`
- `client/lib/auth/jwt.js` (new)
- `client/lib/auth/token-refresh.js` (new)
- `client/plugins/auth-token-refresh.client.js` (new)
- `infra/terraform/service_common.tf`

Covered by `api/tests/Feature/Auth/RefreshTokenTest.php`,
`api/tests/Feature/Security/UserAgentFingerprintTest.php`,
`api/tests/Feature/Security/AuthenticateJWTTest.php` and
`client/test/unit/auth-token-refresh.test.ts`.

Added 2026-08-05.

### Seam: Web Storage access cannot throw, and per-day stats are one query (2026-08-06)

Reading `window.localStorage` / `window.sessionStorage` throws `SecurityError`
on iOS Safari once the user blocks cookies — the *property getter itself*
throws, before any method call. That makes `if (!window.sessionStorage)`,
`window.sessionStorage?.removeItem(...)` and `typeof localStorage !== 'undefined'`
non-guards: each throws at the exact point it was meant to protect. All Web
Storage access now goes through `client/lib/browser/safe-storage.js`, which
reads the global inside the `try`.

`useTableColumnPreferences.js` is upstream and held one of those sites: it
passed a bare `localStorage` into vueuse's `useStorage`, which evaluates the
identifier at the call site before vueuse can fall back to its in-memory ref.

`FormStatsController::getFormStats` ran two `whereDate` counts per day across a
range `FormStatsRequest` caps at three months (~184 queries/request). It now
issues a single grouped `COUNT` over a `whereBetween` window, the same shape
`FormController::attachTrends` already uses. `FormStatTest.php` is upstream and
gains a regression case asserting both the series values and the query count.

Touched upstream files:

- `client/composables/components/tables/useTableColumnPreferences.js`
- `api/tests/Feature/Forms/FormStatTest.php`

Covered by `client/test/unit/safe-storage.test.ts` (behaviour plus a repo-wide
source scan for unguarded access) and the new query-count case in
`api/tests/Feature/Forms/FormStatTest.php`.

Added 2026-08-06.

### Seam: Notion page links resolve to a real component (2026-08-06)

`resolveComponent(name)` only searches *globally registered* components. Nuxt
auto-imports — including everything in `components/global/` — are registered by
rewriting tags at compile time, never via `app.component()`, so the lookup fails
and Vue falls back to treating the name as a native tag. Probing the running app
confirms it: `RouterLink` and the one plugin-registered `OverlayScrollbarsComponent`
resolve, while `NuxtLink`, `Loader`, `Navbar` and `NotionPage` all come back as
bare strings.

Upstream `NotionPage.vue` built its `pageLinkOptions.component` with
`resolveComponent('NuxtLink')`, so every internal Notion page link would render
as an inert `<NuxtLink to="...">`: no `href`, no navigation, no link role, and
uncrawlable. It now imports the reference from `#components`.

The same defect was in Formy's own `HeaderAsH2.vue`, which reached vue-notion's
inline-text renderer by name. vue-notion registers that renderer *locally* on
its own blocks and only registers globally if you install its default-export
plugin, which this app does not — so an article heading rendered as
`<h2 class="notion-h2"><notiontextrenderer text="…"></notiontextrenderer></h2>`,
a visually empty heading with the Hebrew stranded in an attribute. It is a named
export, so it is now imported directly.

Touched upstream files:

- `client/components/global/NotionPage.vue`

Covered by `client/test/nuxt/notion-component-resolution.spec.ts` (renders
through the real Nuxt app) and a third check in
`client/test/unit/dynamic-component-resolution-guard.test.ts` that flags any
`resolveComponent('<name>')` outside the router built-ins and whatever a plugin
passes to `.component()`.

Added 2026-08-06.

### Seam: audio blocks (`nf-audio`) ported from upstream (2026-08-07)

Upstream OpnForm added a display-only **Audio** block in
[#1197](https://github.com/OpnForm/OpnForm/pull/1197): the author uploads an
audio file (≤5 MB) or pastes a direct URL, and respondents play, seek and mute
it inside the form. It lands after Formy's pinned SHA, so it is ported here
rather than picked up by a pin bump — and the port is not a copy. Upstream
ships hardcoded English strings, an English-only `AudioInput`, and has no
equivalent of Formy's PDF model, block-palette search aliases, or RTL
alignment resolver.

What the port changes relative to upstream:

- **Every string is localized.** Upstream inlines `"Upload"`, `"Play"`,
  `"Pause"`, `"Mute"`, `"Upload an audio file"` and `"Open block settings to
  add audio."` directly in the templates. Formy routes all of them through
  `audio_input.*`, `audio_player.*`, `forms.block_audio_help` and
  `editor.block_options.upload_audio*` in `he.json`/`en.json`.
- **The transport row is pinned `dir="ltr"`.** A seek bar maps a physical axis
  (elapsed → remaining), not a reading order, so mirroring it would put
  `0:00` on the right and grow the fill leftwards, and would render `1:05` as
  `05:1`. Native `<audio controls>`, YouTube, Spotify and Apple Podcasts all
  keep the transport LTR in Hebrew UI. The block's *width* still follows the
  form layout, and the surrounding block wrapper stays RTL-aware.
- **No alignment control, deliberately unlike upstream.** Upstream added
  `nf-audio` to the same alignment selector `nf-text`/`nf-image`/`nf-video`
  use, but that control only ever emits `text-*` classes onto a wrapper whose
  child is a `w-full` flex row — `text-align` cannot move it, so the switch is
  a visible no-op. Formy omits `nf-audio` from both the BlockOptions selector
  and `ALIGNABLE_BLOCK_TYPES`, which additionally stops a stale editor-default
  `align` from overriding the form direction. Pinned by
  `client/test/unit/nf-audio-block.test.ts`.
- **A filled block can be replaced, not only deleted.** `ImageInput` reopens
  its picker when the author clicks the existing preview; the audio preview
  can't do that, because clicking it plays the clip. The filled state therefore
  gets its own labelled replace button next to the delete button, and a *failed*
  upload leaves the existing clip intact rather than blanking it — the error
  path is now reachable from a filled block, so `ImageInput`'s
  `compVal = null`-on-error would have destroyed working audio.
- **Accessibility beyond upstream.** The seek slider gains an `aria-label` and
  a Hebrew `aria-valuetext` ("{current} מתוך {total}"); the player syncs
  `isMuted` from the native `volumechange` event and reads duration from
  `durationchange` as well as `loadedmetadata`, so a stream whose duration
  arrives late is still seekable.
- **SSR hydration fix (upstream bug).** Formy server-renders forms, so the
  `<audio>` element begins fetching before Vue hydrates and `loadedmetadata`
  routinely fires *before* the listeners are attached. Upstream only ever sets
  duration from those events, which on a server-rendered page leaves the
  duration pinned at `0:00` and the seek bar permanently `disabled`. The player
  therefore seeds duration, position, muted and playing state from the element
  in `onMounted`. Verified live on an RTL form and covered by a regression test
  in `client/test/nuxt/native-audio-player.spec.ts`.
- **The upload size hint is interpolated, not hardcoded.** Upstream prints a
  literal "up to 5mb". Formy interpolates `{size}` from the same
  `UploadAssetRequest::FORM_ASSET_MAX_SIZE` cap `ImageInput` reads, so the
  hint cannot drift from what the backend enforces. Upload and URL failures
  surface through `useAlert()` with Hebrew copy.
- **Formy-only surfaces upstream has none of.** `nf-audio` is registered in
  `blocks_search_aliases.json` (Hebrew *and* English terms, so the palette is
  searchable either way), marked `available_in: ["classic"]` like `nf-image`
  so focused forms prune it, and added to `PDF_INCOMPATIBLE_TYPES` — a printed
  transport bar is a dead control, and the editor now explains why via
  `pdf_display.type_audio`.
- **`EmbedMedia`'s placeholder was localized** on the way past: it hardcoded
  the Hebrew string `כתובת מדיה לא חוקית או לא נתמכת.`, now
  `forms.embed_media_invalid`.
- **The upload gate had to be widened (Formy-only hardening).** Formy hardens
  `FormController::uploadAsset` beyond upstream: it content-sniffs every upload
  through `UploadSecurityService` and rejects anything that isn't an image. That
  gate silently broke the entire Upload tab — only the URL tab worked — because
  `AudioInput` posts to the same endpoint. `UploadSecurityInspection` gained an
  `isAudio` flag and the gate now admits image-or-audio.
  `AudioMimeTypes` exists because `finfo` classifies by *container*, not by
  payload: measured on real files, `.webm` sniffs as `video/webm`, an
  MP4-branded `.m4a` as `video/mp4` and `.ogg` often as `application/ogg`, so a
  naive `str_starts_with($mime, 'audio/')` would still reject three of the five
  formats the UI advertises. The same helper backs the inline-serving decision
  in `SafeFileResponseService`, so the upload gate and the file server can't
  drift apart. Serving these inline stays safe: the response keeps
  `X-Content-Type-Options: nosniff`, a `script-src 'none'; sandbox` CSP and
  `X-Frame-Options: DENY`, and HTML/XML remain blocked outright.
- **The player theme defines every selectable form theme.** tailwind-variants
  contributes *no* classes for an unmatched variant value (`defaultVariants`
  only apply when the prop is `undefined`), so the initially-missing `simple`
  variant rendered the player as a bare `border` with no colour at all.
  `nf-audio-block.test.ts` now asserts every theme offered by
  `FormCustomization.vue` resolves to real colours.
- **Respondent-facing focus/accent colours use `outline-form`,** not
  `outline-brand-500`: a public form's widgets follow the form's own accent
  colour (precedent: `matrix-input.theme.js`). The seek bar also paints a real
  elapsed-progress fill rather than a flat track with a lone thumb.

Touched upstream files:

- `api/app/Rules/PropertyValidators/LogicPropertyValidator.php` — `nf-audio`
  is a layout block, so logic may only show/hide it.
- `api/app/Service/AI/Prompts/Form/FormFieldSchemas.php`,
  `api/app/Service/AI/Prompts/Form/GenerateFormPrompt.php`,
  `api/app/Service/AI/Prompts/Form/GenerateFormFieldsPrompt.php` — the
  AI form generator can emit `nf-audio`.
- `api/app/Service/Storage/SafeFileResponseService.php` — serve audio inline.
  Without this the asset endpoint sends
  `Content-Disposition: attachment` and the browser downloads the file instead
  of playing it. It also now sends `Content-Length` and honours `Range`
  requests (206 / 416). This is not a nicety: the endpoint previously streamed
  with no declared length, so a media element reported `duration: Infinity` for
  any clip without its own duration header — which left the seek bar
  permanently `disabled` and both timestamps stuck on `0:00` for audio uploaded
  through our own uploader. Range support additionally lets the browser seek by
  refetching instead of buffering forward, which upstream does not do.
- `api/app/Http/Controllers/Forms/FormController.php` — `uploadAsset` accepts
  audio, not images only.
- `api/app/Service/Storage/UploadSecurityService.php`,
  `api/app/Service/Storage/UploadSecurityInspection.php` — the `isAudio` flag.
- `api/resources/lang/he/messages.php`, `api/resources/lang/en/messages.php` —
  `asset_must_be_image_or_audio`.
- `api/tests/Feature/Forms/UploadFileSecurityTest.php` — prove an `.mp3` and a
  `video/webm`-sniffing `.webm` upload succeed while non-media is still refused.
- `api/resources/data/forms/blocks_types.json`, `client/data/blocks_types.json`
- `client/data/blocks_search_aliases.json`
- `client/components/forms/heavy/components/EmbedMedia.vue` — `force-audio`
  escape hatch (an uploaded asset URL carries no extension embedkit can
  classify) plus theme/size/radius pass-through.
- `client/components/open/forms/BlockRenderer.vue` — the `nf-audio` branch.
- `client/components/open/forms/fields/components/BlockOptions.vue` — the
  AudioInput section, plus a note on why `nf-audio` is absent from the
  alignment control.
- `client/components/open/forms/fields/components/PdfDisplayOptions.vue`
- `client/components/open/forms/components/form-logic-components/FormBlockLogicEditor.vue`
- `client/composables/components/useComponentRegistry.js`
- `client/lib/forms/FormPropertyLogicRule.js`
- `client/lib/forms/blockAlignment.js`
- `client/lib/forms/pdf/PdfDocumentModel.js`
- `client/i18n/lang/he.json`, `client/i18n/lang/en.json`
- `client/test/unit/hebrew-locale-audit.test.ts` — allowlist
  `audio_input.url_placeholder` alongside the existing
  `image_input.url_placeholder`; both are example URLs, not untranslated copy.

Formy-new files (no allowlist entry required):

- `client/components/forms/heavy/AudioInput.vue`
- `client/components/forms/heavy/components/NativeAudioPlayer.vue`
- `client/lib/forms/themes/native-audio-player.theme.js`
- `api/app/Service/Storage/AudioMimeTypes.php`
- `client/test/nuxt/native-audio-player.spec.ts`,
  `client/test/nuxt/audio-input.spec.ts`,
  `client/test/unit/nf-audio-block.test.ts`,
  `api/tests/Unit/Service/Storage/SafeFileResponseServiceTest.php`

Added 2026-08-07.

### Seam: duplicating a form carries its integrations (2026-08-06)

Upstream's `FormController::duplicate()` is `$form->replicate()` plus a few
attribute fixups. `replicate()` copies columns, never `hasMany` relations, so
every integration on the source form silently vanishes from the copy. Nothing
upstream records this as a decision — no guard, no comment, no test assertion,
no note in the UI. The git history of that function is four reactive patches to
the same class of bug (title prefix, `removed_properties`, slug regeneration,
route-model binding), and `Form::booted()` *does* explicitly cascade integration
deletes on `deleting`. Where the authors thought about integration lifecycle
they wrote it down; `duplicate()` has nothing. It is an omission, not a design.

Restoring them wholesale is unsafe, though, because an integration row is not
always self-contained configuration — sometimes it is a handle on state that
lives outside Formy:

- **Zapier** rows are created by Zapier's platform and torn down by matching
  `data->hook_url` against the form that owns them. Zapier only ever knew about
  the original form, so a copy is unreachable by that unsubscribe: turning the
  Zap off leaves the copy firing into a hook nobody is listening on, and
  nothing marks it as orphaned. The other five `is_external` integrations (n8n,
  Make, Albato, Activepieces, Pabbly) are *not* in this position — the user
  pastes their webhook URL into Formy through the normal integration API, so
  those rows are ordinary self-contained configuration and copy fine.
- **Google Sheets** rows name one spreadsheet by id. Copying the row aims two
  forms with independently editable columns at a single sheet. This is not
  theoretical: merely inserting a `google_sheets` row fires
  `GoogleSheetsIntegrationCreated`, which reaches for an OAuth token and
  provisions a real spreadsheet in someone's Drive from inside a queued
  listener.
- **Morning** issues irreversible fiscal documents. `MorningActivationGuard`
  requires a workspace admin plus a fresh, *form-scoped* provider preview
  before a configuration may go live, and that guard only runs on the HTTP
  persist path — a copied active row would walk straight past it.

So each registry entry now declares its own policy via an optional
`duplication` key, read by `App\Service\Forms\FormIntegrationDuplicator`:
`copy` (the default, for self-contained config like email/Slack/webhook),
`inactive` (keep expensive configuration, arrive switched off — Morning), and
`skip` (Zapier, Google Sheets). `status !== ACTIVE` is already a real enforced
gate in `NotifyFormSubmission`, `IssueMorningDocumentJob` and
`MorningReprocessor`, so `inactive` is a genuine stop rather than a UI hint.

`policyFor()` fails closed: an id the registry does not describe, or a policy
string it does not recognise, is skipped. That composes with the kill-switch
seam above — `getAllIntegrations()` drops entries whose `deployment_flag` is
off, so on an install where Morning is disabled, leftover rows are not
recreated onto a second form by a copy operation.

Whatever was skipped or deactivated comes back on the duplicate response as
`integration_copy_notice`, and both routed duplicate surfaces — the dashboard
`ExtraMenu` and the `/home-backup` MVP fallback — name each one in a warning.
Copying silently in either direction is the actual failure mode: the user finds
out weeks later, either from submissions that never notified anyone or from an
invoice they did not mean to issue. The names are bidi-isolated on the way out;
`Zapier, מורנינג (חשבונית ירוקה)` in an RTL sentence is separated by neutral
commas, which resolve to the paragraph direction and reorder the list.

`pdfTemplates` was lost to `replicate()` the same way and is copied too, but
needs no policy: a PDF layout is pure configuration with no create-time side
effect, and its zones address form properties by id, which the copy keeps.

The admin backoffice `clone()` is untouched. It drops integrations wholesale
and says so in a comment — that is a different operation with a different
purpose (inspect a customer's form in a sandbox without any chance of reaching
their respondents or their third-party accounts).

Because the copy now holds integration and PDF rows that look exactly like the
source's, deleting the throwaway copy must not reach the original. It does not:
every child relation is keyed on `form_id`, `Form::booted()` cascades through
`$form->integrations()`, and no form-delete path touches storage or calls a
provider, so nothing shared by value (`cover_picture`, `logo_picture`) is at
risk either. Slug distinctness matters here too, and is pinned: `force-delete`
and `restore` resolve their target with `whereSlug()`, so a copy sharing its
source's slug would make "permanently delete this copy" resolve to the original.

One deliberate asymmetry shows up in that path. Force-deleting a form leaves its
`form_integrations` rows soft-deleted rather than purged, because
`form_integrations.form_id` carries no FK constraint while
`morning_document_issuances.form_integration_id` is `cascadeOnDelete` — hard
deletion would take the invoice ledger with it, and that ledger has to outlive
the form. Note that `phpunit.xml` sets `DB_FOREIGN_KEYS=(false)`, so the suite
cannot observe DB-level cascades at all; the delete tests assert only what
application code guarantees.

Touched upstream files:

- `api/app/Http/Controllers/Forms/FormController.php`
- `api/resources/data/forms/integrations.json`
- `client/data/forms/integrations.json`
- `client/components/pages/forms/show/ExtraMenu.vue`
- `client/lib/integrations/records.js`

Covered by `api/tests/Feature/Forms/FormDuplicationIntegrationsTest.php`, the
duplication case in `api/tests/Feature/Forms/PdfTemplateTest.php`,
`api/tests/Feature/Forms/FormDuplicationDeleteIsolationTest.php` (the copy and
its source are separate forms on the way out too, in both directions), and
`client/test/unit/integration-duplication-notice.test.ts` — which also pins
that every routed duplicate surface reads the notice, and that the two copies
of `integrations.json` agree on every policy.

Added 2026-08-06.

### Seam: cached model attributes resolve once per request (2026-08-08)

- `api/app/Models/Traits/CachesAttributes.php` — memoize the cache-backed
  branch of `remember()` per model instance.

Upstream only short-circuits the `$ttl === 0 || !$exists` branch in memory; the
normal TTL path calls the cache store on every access. Reading
`$workspace->is_pro` twenty times while serving one request therefore meant
twenty Redis round-trips for a value that cannot change mid-request, and on a
list endpoint that is O(forms).

Sentry ingestion stats (not the issue stream, which is why this went unseen for
so long) recorded 210,210 spans over 7 days dropped as
`invalid: too_large:transaction` against 141,988 accepted. The rejected
transactions hold exactly 1001 spans each — Sentry's per-transaction cap —
so the heaviest requests were the ones with no performance data at all. A
stored `/open/workspaces/{workspace}/forms` event shows 20 `cache.get` spans
for `model_attribute_cache.pgsql.workspaces.8.is_pro` and 10 for `plan_tier`
in one request; with `sentry.tracing.cache` on, the span bloat and the wasted
I/O are the same defect from two angles.

The memo records the cache key next to the value and is only served while the
key still matches. `getCacheKey()` embeds `updated_at`, so saving the model
invalidates the memo exactly when it invalidates the store entry rather than
serving a value the store would already have missed on; `forget()` — and
`flush()` through it — clears it as well. First read, negative-TTL guard and
the zero-TTL/unsaved path are unchanged.

Covered by `api/tests/Unit/Models/CachesAttributesTest.php`, which pins the
memo and both invalidation paths.

Added 2026-08-08.

### Seam: auto-allowlist 2026-08-09 (api/app)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/app/Http/Middleware/EncryptCookies.php`

Added 2026-08-09 via `scripts/allowlist-patch.sh`.
### Seam: product events reach the analytics vendor that production configures

Upstream routes every product event through `useAmplitude().logEvent(...)` — roughly twenty call sites covering auth, `form_created`, `subscribed` and upgrade clicks. Production sets `NUXT_PUBLIC_POSTHOG_KEY` but no `NUXT_PUBLIC_AMPLITUDE_CODE`, so all of those events were discarded and PostHog held pageviews only, leaving the activation funnel (signup → form created → published → submission → paid) unmeasurable.

`useAmplitude` now mirrors each event into `captureProductEvent()`, which owns the PostHog specifics in a Formy file so the upstream composable keeps a two-line diff. Events fired before `posthog.init()` resolves are buffered and flushed on init instead of being dropped.

The editor also gained the two events the funnel was missing: `form_published`, and `form_publish_blocked` for publishes the server soft-coerces back to draft (email verification / active-form limits). Half of all forms sit in `draft`; without the blocked event a rejected publish is indistinguishable from a user who never attempted one.

Touched files:

- `client/composables/useAmplitude.js` — forward each logged event to `captureProductEvent`.
- `client/components/open/forms/components/FormEditor.vue` — emit `form_published` / `form_publish_blocked` from `publishForm()`. Already allowlisted by the editor MVP seam; this bullet documents the added surface.

Formy-new files (no allowlist entry required):

- `client/composables/useProductAnalytics.js` — PostHog sink with a bounded pre-init buffer.
- `client/components/vendor/PostHog.vue` — flushes the buffer on init, clears it on consent withdrawal.
- `client/test/unit/product-analytics.test.ts` — buffering, flush ordering, consent and cap behaviour.

Added 2026-08-07.

### Seam: `/open/forms` shares one workspace instance per page (2026-08-10)

- `api/app/Http/Controllers/Forms/FormController.php` — `indexAll()` now hands
  every form the workspace instance the loop already holds
  (`setRelation('workspace', $workspace)`) instead of letting each form
  lazy-load a private copy.

  Sentry issues FORMY-PHP-1N / 1P flagged `/open/forms` as an N+1 on release
  `733101ff`. A 25-form page emitted ~470 spans: 25 `select * from workspaces`
  (one per form), ~151 `select exists ... user_workspace` probes, and 26
  repetitions of every `cache.get` for the same workspace attribute.

  Three consequences of one cause. `FormResource::userIsFormOwner()` and
  `userIsReadonly()` each document a fast path that is only taken when both
  `workspace` and `workspace.users` are loaded; neither was, so both fell back
  to a per-form `exists()` query. And because each form held a *distinct*
  Workspace object, the per-instance memo added in the 2026-08-08 seam below
  could not help — 25 objects means 25 memos.

  `users` is loaded solely to satisfy those ownership checks and is immediately
  `makeHidden()`, because `JsonResource::parent::toArray()` serialises loaded
  relations: without it the endpoint would begin emitting every workspace
  member's user record — email included — once per form. Verified against the
  installed framework (`HasAttributes::getArrayableItems` filters `$hidden`)
  and by running it: the relation stays usable in PHP while dropping out of the
  serialised payload.

### Seam: auto-allowlist 2026-08-10 (api/tests)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/tests/Feature/TwoFactorTest.php`

Added 2026-08-10 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-08-11 (api/config)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/config/logging.php`

Added 2026-08-11 via `scripts/allowlist-patch.sh`.

### Seam: the condition builder speaks one language (2026-08-11)

The "לוגיקה מתקדמת" panel called the same object three different things and had
stopped being translatable.

- `client/components/tools/query-builder/QueryBuilderGroup.vue`,
  `QueryBuilderRule.vue`, `QueryBuilder.vue` — the Hebrew rework translated the
  two wrappers but wrote the builder's own labels straight into the templates
  ("הוסף חוק", "בחירת שדה...", a `whereText` default of "כאשר"). Two shipped
  consequences: every non-Hebrew locale rendered Hebrew inside the builder,
  because those strings never reached vue-i18n at all; and the vocabulary
  drifted, so one condition was a כלל in the collapsed panel, a חוק in the row
  menu and a תנאי on the add button. All labels now route through
  `form_logic.*`, and the terminology is one word — **תנאי** for a condition,
  **קבוצת תנאים** for a group — across `editor.logic`, `editor.validation`,
  `form_logic`, `forms.logic_confirmation` and `editor.field_panel`.
  `test/unit/condition-builder-i18n.test.ts` guards both halves.

  Same files also: add/add-group split out of the single dropdown (the common
  case was two clicks and grouping was presented at the same weight as adding a
  condition); new group nesting capped at one level, since deeper trees are
  where the panel stops being verifiable by eye — already-deeper trees keep
  rendering and stay editable; destructive menu entries moved off the top slot;
  `aria-label`/`title` on the ellipsis menus and the field picker; an empty
  state; and a fallback that no longer prints an untranslated "And" when a saved
  tree carries an unknown operator id.

- `client/lib/forms/conditionSummary.js` (new) +
  `client/components/open/forms/components/form-logic-components/FormBlockLogicEditor.vue`
  and `client/components/open/forms/components/CustomFieldValidation.vue` —
  upstream collapses the whole tree behind `2 rules`, which says how much is
  configured and nothing about what, so the only way to answer "what does this
  field depend on?" was to reopen the builder and re-read every row. Both
  panels now render the conditions as readable chips
  (`שם מלא · שווה ל · דני · וגם · …`), with the full sentence in `title`.
  Display only: `FormLogicConditionChecker.js` stays the single source of truth
  for what a condition *does*, and the summary mirrors its completeness rule
  rather than restating it.

- `FormBlockLogicEditor.vue` also gained the inline warnings the validation
  editor already had: a condition missing its value is invisible once the
  popover closes, and conditions-without-actions (or the reverse) were only
  reported by `useFormLogic().getLogicErrors` in a modal at save time, after the
  author had moved on.

- `client/components/open/forms/components/form-logic-components/ColumnCondition.vue`
  — `aria-label` on the comparator and field-reference selects. Nuxt UI's
  default is the English "Show popup", which was the last untranslated string
  reachable in the panel.

- `client/components/open/forms/components/form-logic-components/ConditionEditor.client.vue`
  — populates the `icon` the field picker already renders and upstream never
  filled in, from `data/blocks_types.json`.

  Note for future editors: the popover's `side: 'left'` looks like an LTR
  assumption and is not one. Reka's popper mirrors `left`/`right` under
  `dir="rtl"`, so it resolves to `data-side="right"` in Hebrew — measured in a
  browser, not assumed. The inspector is pinned to the shell's inline end, so
  `left` is the content-facing side in both directions; hardcoding a
  direction-aware side pushes the editor off-screen in Hebrew.

- `client/test/nuxt/setup.ts` — registers the default `useI18n` stub. Every
  module, `@nuxtjs/i18n` included, is dropped when `VITEST` is set, so a
  `<script setup>` component that calls `useI18n()` threw `ReferenceError`
  during setup and surfaced as an unrelated render crash on the next binding
  the template touched. The admin suites were each stubbing it locally already.

- `client/composables/useConditionPopoverSide.js` (new) — the popover is 650px
  wide and floating-ui flips between *left* and *right* but never changes axis,
  so once the inspector stops being a side-by-side column there is no side that
  fits and the popover was left off-screen: measured at a 349px viewport, the
  content rendered at x=-305 with its right edge at 12px, i.e. the entire rule
  editor unreachable on a phone. It now drops to `bottom` below `xl` — the same
  breakpoint `EditorRightSidebar` uses to become an overlay — and the content is
  clamped with `max-w-[calc(100vw-2rem)]`. Pre-existing upstream behaviour; the
  summary work is what made it worth fixing rather than inheriting.

- Summary rendering details, each verified in a browser rather than reasoned
  about: a date value is printed with `FORM_DATE_FORMAT` (`01/08/2026`) instead
  of the stored `2026-08-01T09:30:00+03:00`, with time appended only when the
  field asks for one and relative operators left as the day count they are; and
  field names and values carry `dir="auto"`, because they are author content of
  unknown language and a Latin or numeric run beside Hebrew otherwise resolves
  to the paragraph direction and reaches the screen reordered (the treatment
  `OpenText.vue` already gives user values).

- The summary card *is* each section's box now. Wrapping it in the same
  `p-3 border rounded-lg` container the actions block uses drew a border inside
  a border. `aria-label` on that card carries the count and the full sentence:
  it replaces the button's content for assistive tech, so a bare "edit
  conditions" would have hidden the very summary the control exists to show.

- Hebrew copy: `העתקה מ` / `העתקה ל` ended on a dangling preposition and read as
  a string that got cut off — now `העתקה משדה` / `העתקה לשדות`, with the toolbar
  row allowed to wrap. The group hint is rendered once per builder rather than
  under every sibling group.

Modified upstream files are already on the `scripts/check-patches.sh` ALLOWLIST.
No evaluation, storage, or API behaviour changes.
### Seam: AI generator presentation rules parity

The AI generator advertises nf-video and nf-audio blocks in its field schema, but the classic-mode allowed-type list here omitted them, so any generated media block was stripped back out. The list is now derived from a shared INPUT_TYPES constant so the two cannot drift again, and computed fields are permitted now that the generator can emit them.

Touched files:

- `api/app/Service/AI/Prompts/Form/PresentationRules.php`

Added 2026-08-12 via `scripts/allowlist-patch.sh`.

### Seam: Queue retry window above the longest job timeout (AI generation)

AI form generation makes two OpenAI calls and declares a 180s timeout. Laravel requires retry_after to exceed the longest job, otherwise a second worker starts the same generation while the first is still running - which for this job means paying OpenAI twice. retry_after is now env-driven (QUEUE_RETRY_AFTER) and defaults to 300 instead of the stock 90.

Touched files:

- `api/config/queue.php`

Added 2026-08-12 via `scripts/allowlist-patch.sh`.

## Select option named "0" rejected as blank (2026-08-02)

`SelectOptionsPropertyValidator` used `empty()` to require a `name` and an `id`
on every option. PHP reads the string `"0"` as empty, so an option literally
named `0` — "כמה ילדים?" answered 0, a 0-to-5 rating — failed validation with
"option name is required" pointing at an option that plainly had one.

Not an AI-only path: `FieldOptions.vue` sets `id: name` verbatim from the lines
the author types, so hand-built forms hit it too. Fixing the validator rather
than the generator keeps manual editing working as well.

- Reject non-scalars and whitespace-only strings — what the original check was
  reaching for — and accept `"0"`.

Pinned by `api/tests/Unit/Service/AI/Prompts/Form/SanitizedBlueprintValidatesTest.php`
("keeps a select option literally named zero").

Touched files:

- `api/app/Rules/PropertyValidators/SelectOptionsPropertyValidator.php`

Added 2026-08-02.

## Select options pasted from a spreadsheet (2026-08-02)

The one-option-per-line textarea parsed its value with
`val.trim().split('\n')` and mapped every line straight to `{name, id}`.
Authors build these lists by pasting a column out of Sheets or Excel, so the
value arrives with CRLF endings and often a blank line, and both survived:

- Every option name and id kept a trailing `\r`. Invisible in the editor, but
  a logic condition written against the option compared `'כן'` to `'כן\r'` and
  never matched, and the carriage return leaked into CSV and PDF exports.
- A blank line became an option with an empty name and id, which
  `SelectOptionsPropertyValidator` rejects — the author got a save error
  pointing at an option that is not visible in the list.

Extracted `parseSelectOptionLines` next to the existing option helpers: split
on any line ending, trim each line, drop the blank ones. It leaves a `0` option
alone (unlike the PHP side, `"0"` is truthy in JS, so this path was never
affected by that bug).

Pinned by `client/test/unit/select-option-editor.test.ts`.

Touched files:

- `client/components/open/forms/fields/components/FieldOptions.vue`

Added 2026-08-02.

## Falsy answers rendered as blanks in mention text (2026-08-02)

`getFormattedData()` decided whether a field was answered with `!!value`, so
`0` and `false` were dropped before reaching the formatter. Both are real
answers: `SliderInput` initialises to `0` and defaults its minimum to `0`, and
`CheckboxInput` seeds `false` on mount, so neither has an "unanswered" state
distinct from its falsy value.

The rest of the stack already expected them to arrive — `formatFieldValue`'s
`value ? 'כן' : 'לא'` branch could never return `'לא'`, and
`useParseMention` carries the comment *"0 and false are valid values that
should be rendered"* above an emptiness test that allows both. The truthiness
check upstream made all of it dead code.

- Use the same emptiness test as the consumer: `undefined` / `null` / `''`.
- The `computed` special case that worked around this for durations folds away.

Only mention rendering is affected — `getFormattedData()` has no other caller,
and submitted/exported data was always correct.

Pinned by `client/test/unit/FormSubmissionFormatter.test.ts`. The test that
asserted `false` is skipped described the bug, not a decision, and is replaced.

Touched files:

- `client/components/forms/components/FormSubmissionFormatter.js`
- `client/test/unit/FormSubmissionFormatter.test.ts`

Added 2026-08-02.

### Seam: auto-allowlist 2026-08-13 (api/tests,client/components)

Pre-push hook auto-allowlisted 2 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/tests/Feature/Forms/FormCaptchaTest.php`
- `client/components/forms/heavy/components/CaptchaInput.vue`

Added 2026-08-13 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-08-13 (client/public)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/public/widgets/opnform-sdk.js`

Added 2026-08-13 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-08-13 (api/app,api/tests)

Pre-push hook auto-allowlisted 3 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/app/Service/Storage/StorageFileNameParser.php`
- `api/tests/Feature/SettingsTest.php`
- `api/tests/Feature/Workspaces/WorkspaceAuthorizationTest.php`

Added 2026-08-13 via `scripts/allowlist-patch.sh`.

### Seam: delete the unreachable OpnForm live-demo and comparison subtree (2026-08-04)

The ten `client/pages/opnform-vs-*.vue` pages already 301-redirect to their Hebrew `/compare` equivalents in `nuxt.config.ts`, carry `X-Robots-Tag: noindex`, and are excluded from the sitemap — a consolidation `client/test/unit/indexability-contract.test.ts` enforces as a contract. Because the redirect fires at the route-rule level, the page components never render, and the dependency chain below them is closed: `ComparisonPage.vue` is imported only by those ten pages, `LiveDemo.vue` only by `ComparisonPage.vue`, `LiveDemoForm.vue` and `live-demo-scenarios.js` only by `LiveDemo.vue`. The live demo is not mounted on the homepage or anywhere else, which is why it still carried `title: "OpnForm Live Demo"` and `language: "en"` with `layout_rtl: false`.

Translating ~280 English strings into Hebrew would have produced content no user can load. The upstream pages also market Formy on *"Open source"* and *"Self-hosting option"* rows, which are false for a commercial fork and would be a liability if the routes were ever revived.

The Hebrew replacement already ships: `/compare` and `/compare/[slug]` are `dir="rtl"`, driven by `client/data/seo/comparison-pages.js`, and cover eight competitors chosen for the Israeli market with RTL, digital-signature, PDF-export and Israeli-template comparison rows. The 301s stay in `nuxt.config.ts`, so inbound links and residual SEO equity keep flowing there.

Touched files (deleted):

- `client/components/pages/comparisons/ComparisonPage.vue`
- `client/components/pages/welcome/LiveDemo.vue`
- `client/components/pages/welcome/LiveDemoForm.vue`
- `client/data/live-demo-scenarios.js`
- `client/pages/opnform-vs-123formbuilder.vue`
- `client/pages/opnform-vs-fillout.vue`
- `client/pages/opnform-vs-formbricks.vue`
- `client/pages/opnform-vs-formio.vue`
- `client/pages/opnform-vs-googleforms.vue`
- `client/pages/opnform-vs-heyform.vue`
- `client/pages/opnform-vs-jotform.vue`
- `client/pages/opnform-vs-tally.vue`
- `client/pages/opnform-vs-typeform.vue`
- `client/pages/opnform-vs-youform.vue`

Added 2026-08-16 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-08-16 (client/composables)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/composables/query/useAuth.js`

Added 2026-08-16 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-08-16 (api/app,api/tests)

Pre-push hook auto-allowlisted 3 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/app/Integrations/OAuth/Drivers/OAuthStripeDriver.php`
- `api/tests/Feature/Forms/FormPaymentTest.php`
- `api/tests/Unit/Rules/PaymentPropertyValidatorTest.php`

Added 2026-08-16 via `scripts/allowlist-patch.sh`.

### Seam: campaign attribution on submissions (2026-08-16)

Upstream OpnForm #1247 captures the campaign a respondent arrived from and stores it beside the submission. Formy needs the same, but the capture path here is wider: a form can be filled on `forms.formy.co.il`, in an iframe on a customer's site, or through the embed widgets, and only the widget/SDK bridge can see the *host page's* query string. `client/public/widgets/opnform-sdk.min.js` therefore forwards the parent URL's parameters over the existing postMessage bridge, and `usePartialSubmission.js` carries them alongside the partial-submission payload so a campaign is not lost when a respondent starts on one visit and finishes on another.

`FormSubmitted` gained a `$meta` payload so integration listeners can read the attribution without a second query. It is declared with a `[]` property default, not just a constructor default: a payload queued before a deploy is unserialized without invoking the constructor, and an uninitialized typed property would fatal for the whole deploy window.

Sanitization is deliberately lossy rather than rejecting: `SubmissionAttribution::sanitize()` is the single authority on content, and request validation only checks that the field is an array. Telemetry must never cost a respondent their submission.

Touched files:

- `api/app/Events/Forms/FormSubmitted.php`
- `client/composables/forms/usePartialSubmission.js`
- `client/public/widgets/opnform-sdk.min.js`

Added 2026-08-16 via `scripts/allowlist-patch.sh`.

### Seam: AI formula generation (2026-08-16)

Upstream OpnForm #1194 lets an author describe a computed field in prose and have the model write the formula. Formy reuses the existing `ai_form_completions` table for it rather than adding a second one, so the model needs the completion type on its fillable/cast surface to tell a formula generation apart from a form generation when polling.

Touched files:

- `api/app/Models/Forms/AI/AiFormCompletion.php`

Added 2026-08-16 via `scripts/allowlist-patch.sh`.

### Seam: per-option scoring for select fields (2026-08-17)

Turns a `select` / `multi_select` question into a quiz answer worth points, so a
computed field can total a questionnaire and a hidden text block can show a
different result per score band. Additive and opt-in per field
(`option_scores_enabled`); still gated behind `FORMY_COMPUTED_FIELDS`.

The problem it removes: a submission stores the option **label**, and the only
numeric coercion available was `ComputedFieldResolver::toNumeric`'s last-ditch
"first number in the string". Scoring a question therefore meant naming the
answers "1", "2", "3" in front of the respondent, and was impossible outright
for a real Hebrew sentence, which has no digits in it.

Three choices keep the blast radius small:

- **One hook, not a new grammar.** `ArithmeticExpressionEvaluator` is untouched:
  scored answers are resolved to numbers in a *copy* of the submission data
  immediately before evaluation, on both sides
  (`OptionScoreResolver::apply()` / `applySelectOptionScores()`). The stored
  submission keeps its labels, so the results table, notifications, exports and
  the PDF are unchanged.
- **Opt-in.** Enabling scoring changes what a formula reads for that field, so
  every form authored before this keeps resolving exactly as it did — including
  the ones relying on the numeric-label hack.
- **Missing stays missing.** An unanswered scored question is left untouched
  rather than scored 0, so it remains a missing reference and blanks the total.
  A half-finished quiz shows nothing instead of a misleadingly low score. An
  answered option that matches no entry in the table (a respondent's own text
  under `allow_creation`) scores 0, because hiding the rest of the quiz over it
  would be worse.

`formulaHash()` now folds in the score tables of scored fields: re-pricing an
answer changes every total the form produces, and the integrity snapshot must
not claim values it can no longer reproduce. Forms with no scored field hash
exactly as before.

Note that scores ship to the browser inside the public form payload — the live
total a respondent watches is computed client-side. Same exposure model as the
formulas themselves; a scoring key that must stay secret does not belong here.

The JS and PHP resolvers are pinned together by
`client/test/fixtures/computed-option-scores.json`, asserted by both Vitest and
Pest. Adding a case there covers both implementations.

Touched files (upstream files modified):

- `api/app/Rules/PropertyValidators/SelectOptionsPropertyValidator.php` — a
  per-option `score` must be numeric when present; blank stays legal and reads
  as 0.
- `api/app/Rules/PropertyValidators/TypePropertyValidator.php` — the
  `option_scores_enabled` boolean on `select` and `multi_select`.
- `api/resources/lang/{he,en}/validation.php` — `option_score_numeric`.
- `client/components/open/forms/fields/components/FieldOptions.vue` — renders
  the scoring section under the legacy one-option-per-line editor, and passes
  the existing options to `parseSelectOptionLines` so a keystroke no longer
  rebuilds the list without its scores.
- `client/components/open/forms/fields/components/SelectOptionEditor.vue` —
  renders the same section under the per-row option editor.
- `client/components/open/forms/fields/components/ComputedFieldOptions.vue` —
  two authoring shortcuts: sum every scored question, and generate one hidden
  result paragraph per score band. (Both were reworked by the guided-authoring
  seam below; see it for the current behaviour.)
- `client/i18n/lang/{he,en}.json` — `editor.field_options.option_scores.*` and
  the new `editor.field_options.computed.*` keys.
- `client/lib/forms/select-option-editor.js` — `parseSelectOptionLines` carries
  a per-option score across by label.
- `client/lib/forms/computed/timeDifference.js` — `resolveLiveComputedValues`
  resolves scored answers before evaluating.
- `api/app/Service/Forms/Computed/ComputedFieldResolver.php` — same hook on the
  server, plus score tables in `formulaHash()`.

Formy-new files (no allowlist entry required):

- `api/app/Service/Forms/Computed/OptionScoreResolver.php`
- `client/lib/forms/computed/optionScores.js`
- `client/components/open/forms/fields/components/SelectOptionScores.vue`
- `client/test/fixtures/computed-option-scores.json` and the Vitest/Pest suites
  that assert it.

### Seam: auto-allowlist 2026-08-16 (api/app)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/app/Http/Controllers/Auth/ResetPasswordController.php`

Added 2026-08-16 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-08-17 (api/resources)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/resources/lang/en/auth.php`

Added 2026-08-17 via `scripts/allowlist-patch.sh`.

### Seam: choosing where a Google Sheets integration writes (2026-08-17)

Upstream's Google Sheets integration has no destination: connecting it always calls `SpreadsheetManager::create()`, so every form gets its own brand-new spreadsheet and two forms can never feed one file. Customers ask for the opposite constantly — one sheet per team or per process, several forms writing into it.

The scope Formy holds is `drive.file`, which reaches only files the app itself created. That is what shapes the feature: the picker offers exactly the spreadsheets Formy created for other forms **in the same workspace, under the same Google account**, and nothing else. A spreadsheet created by a colleague's account is deliberately never offered, because it would produce an integration that saves cleanly and then fails on every submission. `SpreadsheetDirectory` is the single authority on that list and backs both the endpoint and the `Rule::in` on the request.

Four changes were load-bearing to make it safe:

- **Headers are reconciled, not rewritten.** `updateHeaders()` used to overwrite row 1 wholesale on every submission, which would let two forms sharing a tab destroy each other's columns. `HeaderReconciler` is additive only: a field reclaims the column it owns, adopts an unowned column whose title matches, or appends a new one at the end. Nothing is ever removed or reordered, and columns Formy does not own are written as blanks so rows stay aligned.
- **Ranges are sheet-qualified.** An unqualified `A1:N1` resolves to the first tab. That was harmless while Formy owned the whole file; it is data loss the moment a form is pointed at a chosen tab. `addRow()` also sets `insertDataOption: INSERT_ROWS` so an append cannot overwrite whatever sits below the detected table.
- **Header sync is conditional and locked.** Reconciling ran on every single submission — two wasted Google calls per row, and a chance to damage the sheet each time. It now runs only when a fingerprint of the fields plus destination changes, under a cache lock keyed on the *spreadsheet* rather than on the integration, so two forms sharing one file cannot both read the pre-append header row and both append the same column. The file rather than the tab, because the key is built before the tab has been resolved: a pre-existing row (no `sheet_id`) and a new one aimed at that same first tab (`sheet_id` `0`) would otherwise hold two different locks over one header row.
- **A submission waits for setup to finish.** "Has it got a spreadsheet id yet" was the old readiness test, and it stopped working the moment the owner could supply that id themselves: an `existing`-mode row has one from the instant it is saved, while the queued job that creates its tab has not run. Submissions in that window resolved "the first tab" and appended this form's columns to another form's header row — permanently so, if the job had failed. Readiness is now the presence of `columns`, a key only the server writes, and a chosen `sheet_id` is resolved by gid instead of guessed. `create()` and `attach()` also record the destination before touching the header row, so a failed retry cannot leave a second stray tab behind.

The destination — spreadsheet, tab, *and* connected account — is immutable after creation, in both the API (`SpreadsheetDestinationGuard` forces the stored values back on update, and the request skips destination rules entirely once an integration id is present) and the UI (the modal shows it read-only). Re-pointing a live integration would strand every row already written under headers that no longer describe them, and there is no honest way to migrate them.

Every row also carries the submission's own timestamp, in a column Formy owns like any other. Modelling it as a pseudo field with a fixed id (`SpreadsheetManager::SUBMITTED_AT_COLUMN`) rather than as a special case is what makes it survive reconciliation: an unowned column is written as a blank on every row, so a timestamp bolted on outside the column map would be a header that never fills. It is deliberately kept out of `signature()`: folding it in would have invalidated the fingerprint of every integration that already existed, forcing all of them to reconcile at once, and a reconcile re-decides ownership of every column. A spreadsheet that predates the column instead acquires it through a one-off backfill — `syncHeaders(additiveOnly: true)`, which computes the reconciled result and then refuses to write it unless every column it already owned still holds the same id and title at the same index. That refusal is recorded (`timestamp_backfill_declined`) so a sheet whose headers have drifted does not pay for the read on every submission for the rest of its life; the column still arrives with the next reconcile the owner actually causes. Where it lands is decided by the reconciler like any other field: first on a sheet laid out from scratch, appended at the end on one that already has columns, since inserting would slide every row already written out from under its headers. It is titled in the form's own language, which additionally means a hand-made חותמת זמן column is adopted instead of duplicated, and two forms sharing a tab share the one column. The value is read back from the submission rather than taken from the clock, because a backed-up queue or a retried delivery would otherwise stamp the row with the delivery time. It is written year-first — rows go up with `RAW` so that an answer beginning with `=` is never evaluated as a formula, which makes the cell text rather than a date, and `Y-m-d H:i` is the one layout whose alphabetical order is also its chronological order.

The header row is the one part of the spreadsheet that cannot be edited freely — columns are matched by title, so renaming one in Google releases the claim and the field appends a duplicate beside it. Formatting, filters and extra tabs are all untouched, because only the values API is ever called. That asymmetry is not guessable, so it is stated in the integration card next to the button that opens the spreadsheet — and when it happens anyway, the submission event says so. The row still went up, so the run is a success; it simply carries `sheets_columns_released` and the names of the columns that stopped filling, which the events modal renders as a sentence naming them. Silence was the alternative.

`getSpreadsheetId()` no longer throws when the spreadsheet is missing. Provisioning happens in a queued job, so "no spreadsheet yet" is an ordinary state — and a permanent one if that job failed. Both now reach the `integration_incomplete` skip path the events modal explains, instead of surfacing a raw PHP message.

Touched files:

- `api/app/Http/Controllers/Forms/Integration/FormIntegrationsController.php`
- `api/app/Integrations/Data/SpreadsheetData.php`
- `api/app/Integrations/Google/Sheets/SpreadsheetManager.php`
- `api/app/Integrations/Handlers/Events/GoogleSheetsIntegrationCreated.php`
- `api/app/Integrations/Handlers/GoogleSheetsIntegration.php`
- `api/resources/lang/en/validation.php`
- `api/routes/api.php`
- `client/api/forms.js`
- `api/resources/lang/en/messages.php`
- `api/resources/lang/he/messages.php`
- `client/components/open/integrations/GoogleSheetsIntegration.vue`
- `client/components/open/integrations/components/IntegrationEventsModal.vue`
- `client/i18n/lang/en.json`

### Seam: auto-allowlist 2026-08-17 (api/app)

Pre-push hook auto-allowlisted 2 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/app/Http/Controllers/Auth/ForgotPasswordController.php`
- `api/app/Integrations/OAuth/Drivers/OAuthGoogleOneTapDriver.php`

Added 2026-08-17 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-08-17 (api/tests,docs/features)

Pre-push hook auto-allowlisted 2 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/tests/Unit/Rules/SelectOptionsPropertyValidatorTest.php`
- `docs/features/computed-variables.mdx`

Added 2026-08-17 via `scripts/allowlist-patch.sh`.

### Seam: guided authoring for numeric computed fields (2026-08-17)

Replaces the two authoring surfaces the scoring seam above added, both of which
asked the author to work in a representation only the engine cares about.

**The calculation, not the formula.** A twelve-question total is ~460 characters
of `{uuid} + {uuid} + …` in a textarea, in which one wrong digit is invisible;
the "reads as" line that tried to fix it substituted the names back in and
produced a paragraph of run-on Hebrew sentences. Number mode now renders a
*calculation* — a kind (sum / difference / average / product) and the fields it
runs over, one named row each with the operator in the gutter — and regenerates
the formula from it.

**The bands, as a ladder.** The old button wrote exactly three paragraphs cut at
thirds of the reachable range and then had nothing more to say: no add, no
delete, no re-cut, and a label like `תוצאה 1 (ניקוד 12–24)` whose numbers the
author could not change without hand-editing three logic conditions. Bands are
now an editable ladder in the same panel — add (splits the widest range), delete
(absorbed by the range above, behind an inline confirm), and one box per row for
the range's top, with the range below following it.

Neither feature stores anything new, which is why there is no schema change, no
validator change and no migration:

- The calculation is **parsed back out of `formula`** on every render. A formula
  the builder cannot express — mixed operators, literals, its own parentheses —
  falls through to the raw textarea honestly rather than being silently
  rewritten. The AI generator and manual editing keep working and round-trip.
- The ladder is **read out of the existing `nf-text` blocks by what their logic
  does** — a numeric comparison against the computed field's id — not by a
  marker or an id scheme. Bands hand-built in the logic editor are editable
  here, and forms authored under the previous seam need no migration.

Two invariants worth keeping:

- Only the *top* of a band is editable and the band above follows it, so overlap
  and gaps are unreachable by construction rather than merely validated. Out of
  range input is clamped, not rejected — a box that silently reverts reads as
  broken.
- The ladder's outermost bounds stay **open** in stored logic (no lower bound on
  the first band, no upper on the last), so re-pricing an answer later cannot
  push a total past the ends of the ladder. `readScoreBands` fills the open ends
  from the reachable range for display only.

Band names embed their range and go stale when cuts move. Only names still
matching the *generated shape* are rewritten, matched by a regex built from the
translation itself, so an author's own wording is never clobbered and the check
stays locale-correct.

The arithmetic in both features lives in pure modules rather than in the
components, because the panel's existing spec pokes at an Options API component
through a hand-rolled context shim and cannot mount `<script setup>` children.

Touched files (upstream files modified):

- `client/components/open/forms/fields/components/ComputedFieldOptions.vue` —
  the numeric branch now hosts the two new panels; the formula textarea is
  behind `customFormula`, and the generated formula and the escape hatch to
  manual editing moved under an advanced disclosure.
- `client/i18n/lang/{he,en}.json` — `editor.field_options.computed.calculation_*`,
  `builder_*`, `bands_*`, `band_*`; drops `reads_as_label` and the
  `score_bands_added*` pair.

Formy-new files (no allowlist entry required):

- `client/lib/forms/computed/formulaBuilder.js` — parse/serialize the plan.
  Field ids are UUIDs containing `-`, so operands are split with a token regex,
  never `String.split('-')`; average is matched before sum because its body is a
  `+` chain the sum branch would otherwise claim.
- `client/lib/forms/computed/scoreBands.js` — ladder arithmetic.
- `client/components/open/forms/fields/components/ComputedFormulaBuilder.vue`
- `client/components/open/forms/fields/components/ComputedScoreBands.vue`
- `client/test/unit/computed-formula-builder.test.ts`,
  `client/test/unit/computed-score-bands.test.ts` (includes a fuzz asserting the
  gapless/non-overlapping invariant across random edit sequences),
  `client/test/nuxt/computed-guided-authoring.component.spec.ts`.

Added 2026-08-17 via `scripts/allowlist-patch.sh`.

### Seam: production HA — no single-replica outages (2026-08-18)

`formy-api` and `formy-client` each ran a single task on `FARGATE_SPOT`, so any
loss of that one task emptied its ALB target group and the load balancer served
503s until a replacement passed its health check. This fired repeatedly: a Spot
reclaim on 2026-08-18 (`stopCode: SpotInterruption`) took the client TG to zero
targets for 09:07:32–09:08:01 IDT (12 × `HTTPCode_ELB_503_Count`), and the api
TG for 08:32:55–08:33:44 IDT. The client target group is the HTTPS listener's
default action, so its gap is a whole-site outage.

Both services now run two replicas with `FARGATE` `base = 1` (an on-demand task
Spot cannot reclaim) plus `FARGATE_SPOT` `weight = 1` for the second, keeping
most of the Spot discount. `deployment_minimum_healthy_percent` goes 50 → 100 so
rolling deploys never dip below the full replica count either. All of this lives
in `infra/`, which is Formy-new and needs no allowlist entry.

The one upstream file this requires:

- `docker/php-fpm-entrypoint` — `apply_db_migrations` runs
  `php artisan migrate --force --isolated` instead of `migrate --force`. Only
  the `api` role migrates, so with two api tasks booting together both would
  otherwise run the same migration batch concurrently. `--isolated` takes an
  atomic cache lock (`MigrateCommand implements Isolatable`; production is
  `CACHE_STORE=redis` and the `file` default used by dev/CI also implements
  `LockProvider`), so exactly one task migrates and the loser exits 0
  (`Command::$isolatedExitCode = SUCCESS`) and continues booting. No behavior
  change when only one api task starts.

### Seam: Isracard server-farm security declaration (2026-08-18)

Isracard's "עמידה בהנחיות אבטחת מידע בחוות שרתים" declaration asks a merchant
hosting its own site to attest to a set of controls. Most of them were already
true — Fargate has no shell to harden, the VPC is already segmented, TLS is
already pinned — but four were not, and each is closed here. The infrastructure
half (`infra/`), the new workflow, the new rule and the policy document are all
Formy-new and need no allowlist entry. The upstream files this touches:

- `SECURITY.md` — the vulnerability-reporting address was
  `julien@opnform.com`, the upstream maintainer. A researcher following this
  file was mailing a stranger about someone else's product. Repointed at
  `support@formy.co.il` and linked to the new
  `docs/security/information-security-policy.md`.
- `docs/embedding/editor-embed.mdx` — same address in the partner-access
  warning, same fix, and the surrounding copy no longer tells a Formy customer
  to ask OpnForm for permission.
- `api/app/Http/Requests/AnswerFormRequest.php` — free-text, rich-text and
  number answers gain `NoPaymentCardNumberRule`. Clause 1.6 is a declaration
  that no cardholder data is stored, and that declaration is only true as long
  as nobody builds a form with a text field labelled "credit card". Payments
  already run through Stripe Elements, so the PAN never reaches a Formy server
  through the supported path; this closes the unsupported one. `signature` is
  deliberately excluded — its value is a base64 blob, not prose.

  Two details worth keeping. The rule is appended in `rules()` rather than
  inside `getPropertyRules()`, which leaves that switch at its upstream shape
  and keeps a single `CARD_SCANNED_TYPES` list. And the partial-submission
  branch now returns card-number rules instead of `[]`: partial answers are
  persisted exactly like finished ones (`PublicFormController::answer()` stores
  `$request->all()` on that path), so returning no rules there would have left
  the hole wide open on any form with partial submissions enabled. Partial
  submissions stay otherwise unvalidated — the rules are `nullable` only, and
  the path still reads `all()`, not `validated()`, so nothing about what gets
  stored changes.
- `client/pages/terms-conditions.vue` — section 4 gains the prohibited
  merchandise categories clause 1.7 enumerates (unlicensed gambling,
  pornography, weapons, tobacco, drugs, counterfeit goods, unlicensed financial
  services), an explicit ban on collecting card numbers in free-text fields to
  match the rule above, and a statement that Formy may monitor hosted content —
  which clause 1.9.א asks for and which previously had only the reactive
  `/report-abuse` path behind it.

### Seam: ongoing monitoring of hosted content (2026-08-18)

Follow-up to the Isracard declaration seam above. Two clauses were signed-off
as "documented but not implemented" and are now closed.

Clause 1.8.ב asked for a year of scan history; the quarterly workflow retained
its evidence artifact for 90 days and relied on someone downloading it each
quarter. 90 days is the *public*-repository cap — this repository is private, so
`retention-days` is now 400 and the recurring manual step is gone. The manual
step was the weak part: a quarterly reminder is the control that quietly stops
happening in month seven.

Clause 1.9.א asked for *ongoing* (`שוטפים`) monitoring of hosted forms, which
`/report-abuse` cannot satisfy on its own — it only ever sees what a visitor
chose to report. `formy:scan-hosted-content` now runs weekly.

Formy-new files (no allowlist entry required):

- `api/app/Service/Moderation/HostedContentScanner.php` — the term lists and
  matching, kept separate from the command so they are unit-testable and
  reviewable in one place. Two confidence tiers, deliberately not merged:
  card-collection terms are near-unambiguous, restricted-trade terms are a hint
  that a human must judge.
- `api/app/Console/Commands/Formy/ScanHostedContentCommand.php` — the sweep.
  Re-checks recently stored submissions with the same
  `NoPaymentCardNumberRule` used at submission time (if the two ever disagree,
  the sweep is measuring something other than the control it verifies), and
  reads public form titles, labels and help text — never answers. Records every
  run in the audit log including clean ones, because "we looked and it was
  clean" is the evidence the declaration asks for; only logging hits would
  leave no proof the monitoring ran. Identifiers only ever reach the log:
  writing a PAN into the audit trail to prove we do not store PANs would be
  self-defeating. Nothing is auto-suspended.

The one upstream file this requires:

- `api/app/Console/Kernel.php` — registers the sweep weekly (Sunday 05:00) via
  the existing `monitor()` wrapper, so the watchdog reports it like every other
  scheduled command. No `->sentryMonitor()`: the organisation has one native
  monitor seat and it belongs to the watchdog. Already accepted by
  `check-patches.sh` through this file's backticked mention above.

### Seam: production HA — the queue's silent single replica (2026-08-18)

The morning's HA pass fixed `api` and `client`, whose single-replica Spot shape
announced itself: a reclaim emptied an ALB target group and the site served
503s. `queue` was left on that shape deliberately, on the reasoning that it sits
behind no load balancer and `queue:work` resumes from the broker after a
reclaim. Both halves are true and together they hide the worse failure. Resuming
needs a replacement task, and at `desired_count = 1` with no on-demand base
nothing runs in the meantime — but with no target group there is no 503, no
`HTTPCode_ELB_5XX`, and no external observer at all. Jobs simply accumulate in
Redis.

That stopped being a background risk on 2026-08-17, when `047fef42a` made
`VerifyEmail` a queued notification to keep a transient SES error from 500ing a
sign-up. From that commit onward the single Spot worker was the only thing
sending account-verification mail, so losing it stops verification outright
while every dashboard stays green — accounts keep being created, `requested`
telemetry keeps being written, and no `sent` event ever follows.

`queue` now matches `api`/`client`: `FARGATE base = 1` pins an on-demand task,
the second replica rides `FARGATE_SPOT`. Two workers are safe here (they pop
jobs atomically from Redis) where the scheduler must stay a singleton.
`ignore_changes = [desired_count]` is gone: it would have let the count drift
back to 1, which is the shape being eliminated.

Detection was the other half, because nothing existing can see a worker that is
merely absent. `SENTRY_TRACE_QUEUE_ENABLED` instruments jobs that run;
`failed_jobs` collects jobs that threw; the deployment circuit breaker watches
deployments. A job nobody picks up trips none of them.

Formy-new files (no allowlist entry required):

- `api/app/Service/Observability/QueueWatchdog.php` — the state machine.
  `pending_since` holds the *oldest* unacknowledged dispatch rather than the
  latest, so a multi-hour outage reports its true age instead of being capped at
  one sweep interval. A fresh beat is dispatched every sweep even while stalled,
  so a heartbeat lost outright cannot wedge the check into reporting a stall
  that already recovered. Every cache and dispatch path is exception-swallowing:
  the watchdog must never be why a scheduler run fails.
- `api/app/Jobs/QueueHeartbeat.php` — records its timestamp from *inside* the
  worker, which is what makes this end-to-end rather than a self-report: it only
  lands if Redis accepted the push, a worker popped it, and the container could
  execute it. `$tries = 1` on purpose — a heartbeat that fails and one that
  never ran are the same signal here, so retries would only delay it.
- `api/app/Console/Commands/QueueWatchdogCommand.php` — exits `SUCCESS` even
  when reporting, for the same reason `scheduler:watchdog` does: a non-zero exit
  would fire its own failure hook and raise a second issue about the watchdog
  rather than the queue.

The one upstream file this requires:

- `api/app/Console/Kernel.php` — schedules `queue:watchdog` every five minutes
  through the existing `monitor()` wrapper. It runs on the **scheduler**, a
  different ECS service, so it survives the outage it watches for; a queued
  check would die with the tier it was meant to report. No `->sentryMonitor()`:
  the single native seat still belongs to `scheduler:watchdog`, and a dead
  scheduler is already detected there. Already accepted by `check-patches.sh`
  through this file's backticked mention above.

The same pass pinned the **scheduler** to on-demand `FARGATE`. It cannot take
the two-replica fix — a second replica double-fires every cron job — so the
only way for a singleton to survive a Spot reclaim is not to be reclaimable.
This mattered more once `queue:watchdog` moved onto it: the scheduler and the
queue now report each other's silence, and leaving both exposed to the same
interruption class would let one reclaim blind the monitoring for both. It is
the cheapest task in the cluster (0.25 vCPU / 0.5 GB), so the discount was
worth less than the coupling it created. The comments in `Kernel.php`,
`SchedulerWatchdog.php` and `SentrySchedulerMonitoringTest.php` were corrected
to match: pinning removes the *trigger*, not the failure mode — a crash loop,
a failed placement or a `desired_count` left at 0 still stop every job
silently, which is why the watchdog stays exactly as it was.

### Seam: production HA — the queue/scheduler cost correction (2026-08-18)

Same-day revision of the two entries above, after review of what the on-demand
capacity was actually buying.

The original pass pinned an on-demand `base = 1` under the queue and moved the
scheduler to on-demand outright, at roughly $27/month. That over-insured. The
reasoning had silently carried over from the api/client 503 fix, where a lost
task drops live HTTP requests that no longer exist anywhere. Queued jobs are
not like that: they are durable in Redis, so losing a worker *delays* delivery
rather than dropping it, and a normal Spot reclaim is a ~1-2 minute gap because
ECS is given a two-minute interruption notice.

What actually hurt on 2026-08-18 was not the capacity provider. It was that a
single task *was* the whole tier, and that nothing reported its absence.

So the shape is now two replicas, both on Spot (~$6/month). The subnets span
two AZs and Spot is reclaimed per-AZ, so the common reclaim leaves a worker
running; a Chromium OOM or a crash — the failure modes an on-demand pin does
nothing about, and which this worker is specifically sized for — now degrade
the tier instead of stopping it. The scheduler returns to a Spot singleton:
nearly everything it runs is hourly or daily, the every-minute SES consumer
catches up from SQS, and its Sentry cron monitor already reports a scheduler
that stops for real.

The residual case is a correlated both-AZ Spot crunch. `queue:watchdog` bounds
it at ~15-25 minutes of delayed — not lost — mail, which is worth far less than
the ~$21/month of on-demand capacity it would take to prevent.

`force_new_deployment = true` is deliberately left on both services even though
the queue is back to a single-entry strategy and the scheduler is back to its
original one. Without it the AWS provider marks any capacity-strategy change
ForceNew and *destroys and recreates* the service instead of updating in place
(`capacityProviderStrategyCustomizeDiff`), which is also what makes reverting
the on-demand experiment safe whether or not it had already been applied.

The comments describing the scheduler as on-demand — in `Kernel.php`,
`SchedulerWatchdog.php`, `SentrySchedulerMonitoringTest.php`, `ecs.tf`,
`alerts.tf` and `check-sentry-wiring.sh` — were reverted with it. The watchdog,
its Sentry rule and the wiring guard are unchanged: they cost nothing and are
the part that actually closed the silent failure.

### Seam: auto-allowlist 2026-08-18 (client/lib)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/lib/forms/composables/useFormStructure.js`

Added 2026-08-18 via `scripts/allowlist-patch.sh`.

### Seam: realistic Google account fixtures (2026-08-20)

The factory built a Google account with no scopes at all — a state no consent screen produces. Once integration saves started refusing accounts that lack the file permission, six tests were revealed to be passing against an account production can never create. The default now carries the scopes a connected Google integration actually holds, with a `signInOnly()` state for the account that Google sign-in really does return.

Touched files:

- `api/database/factories/OAuthProviderFactory.php`

Added 2026-08-21 via `scripts/allowlist-patch.sh`.

### Seam: submission links that cannot be weaponised (2026-08-24)

A submission's own answers are rendered as links in notification emails, the submissions table and the CSV export. Upstream builds those anchors from the raw answer, so an answer of `javascript:...` or `data:text/html;base64,...` became a clickable payload aimed at the form owner — the one person guaranteed to open it. The scheme allowlist lives in a new class rather than inline so the same rule governs every render path, and so the rule itself is testable without a submission.

`parse_url()` is deliberately not used: it silently corrupts non-ASCII hosts, which on a Hebrew-first product is the common case rather than the edge.

Touched files:

- `api/app/Service/Forms/FormSubmissionFormatter.php` — route outbound answer URLs through `ExternalLinkSanitizer` instead of interpolating them into an anchor.

Formy-new files (no allowlist entry required):

- `api/app/Service/Forms/ExternalLinkSanitizer.php`
- `api/tests/Unit/Service/Forms/ExternalLinkSanitizerTest.php`
- `api/tests/Feature/Forms/SubmissionLinkHardeningTest.php`

### Seam: registration that cannot half-succeed (2026-08-24)

Registration created a user and a workspace in two unguarded writes. A failure between them left an account with no workspace: the user could log in, saw an empty shell, and could not create a form. The pair is now one transaction, and the "user registered" notification is deferred to after commit so an external call can never fire for a registration that rolled back.

The AppSumo licence path is fixed in the same pass: it called `decrypt()` on attacker-supplied input outside a try/catch, so a malformed licence key was an uncaught exception rather than a validation error. Licence lookup/assignment now also runs inside the registration transaction and locks the row before claiming it; two concurrent signups cannot attach the same licence, and a failed assignment cannot leave a half-created account.

Touched files:

- `api/app/Http/Controllers/Auth/RegisterController.php` — wrap user, workspace, invite and AppSumo assignment in `DB::transaction()`.
- `api/app/Listeners/NotifyMakeOnUserRegistered.php` — `$afterCommit = true`.
- `api/app/Http/Controllers/Auth/AppSumoAuthController.php` — guard `decrypt()` against malformed input.

Formy-new files (no allowlist entry required):

- `api/tests/Feature/Auth/RegistrationAtomicityTest.php`

### Seam: uploaded images inline in notification emails (2026-08-24)

An image upload arrived in the owner's inbox as a signed URL. Opening it meant leaving the mail client, and the link expires — so the notification stopped being a record of the submission. Images are now embedded as `cid:` parts.

Two gates matter and are enforced server-side rather than left to the template: the field loop only renders when no PDF is attached **and** submission data is enabled, so embedding outside those states would attach bytes nothing references, which some clients surface as a stray download. Byte/count limits are joined by 20 MP per-image and 40 MP aggregate decoded-pixel limits. PNG/JPEG/GIF/WebP containers must be complete; GIF/WebP animations stay behind the signed download link so a tiny upload cannot force the inbox to decode the same canvas hundreds of times.

The blade is sensitive in a way that is not obvious: mail bodies render through CommonMark, a raw-HTML block ends at the first blank line, and a Blade comment compiles to nothing while leaving its newlines behind. An indented `<img>` after one becomes a `<pre><code>` sample. The template documents the rule at the point it matters.

Touched files:

- `api/app/Notifications/Forms/FormEmailNotification.php` — embed referenced uploads, count their bytes against the existing attachment budget, and pass the cid map to the view.
- `api/app/Integrations/Handlers/EmailIntegration.php` — carry the `embed_uploaded_images` setting.
- `api/resources/views/mail/form/email-notification.blade.php` — render `cid:` images with mobile-safe, RTL-safe CSS.
- `client/components/open/integrations/EmailIntegration.vue` — the toggle.
- `client/i18n/lang/he.json`, `client/i18n/lang/en.json` — its label and help text.

Formy-new files (no allowlist entry required):

- `api/app/Service/Forms/SubmissionImageEmbedder.php`
- `api/tests/Feature/Forms/InlineEmailImagesTest.php`
- `api/tests/Feature/Forms/InlineEmailImageMimeTest.php`
- `api/tests/Feature/Forms/InlineEmailImageRenderingTest.php`

### Seam: functions in computed formulas (2026-08-24)

The formula grammar was `+ - * / ( )` and references. Every real pricing formula wants rounding — `ROUND({subtotal} * 1.17, 2)` — and clamping, and the absence of both is what pushed authors to the raw textarea. Six numeric functions are added: `ABS`, `CEIL`, `FLOOR`, `ROUND`, `MIN`, `MAX`.

Three things make this riskier than it looks.

**The two evaluators must agree exactly.** The respondent watches the client evaluator while the server persists its own. `ROUND` is therefore hand-rolled on both sides: PHP's `round()` applies a pre-rounding correction JS has no equivalent for, and `Math.round` breaks ties toward positive infinity while PHP rounds away from zero — `Math.round(-2.5)` is `-2` where PHP gives `-3`. Identical IEEE-754 operation sequences are the only way to guarantee the preview equals the stored value. The accepted cost is that `ROUND(1.005, 2)` is `1.0` on both sides rather than `1.01`.

**The static validator is a second parser.** It exists because the evaluator cannot see adjacency: `{a} {b}` becomes `2 3`, and whitespace-stripped that is the valid number `23`. It now also enforces that a name is a known function, is followed by `(`, and is called with an arity the engine accepts — so an author is told "wrong number of arguments" at authoring time rather than watching the field resolve to nothing.

**The model was being told the wrong grammar.** `FormFieldSchemas` advertised `SUM, IF, CONCAT, LEN, UPPER, LOWER` and comparisons at a time when the engine implemented none of them. A model that followed its instructions produced a formula the validator then rejected, and the author saw "generation failed" for syntax the tool itself had suggested. Both prompt surfaces now describe exactly the six functions that exist, and a test parses them back out and evaluates each one to keep it that way.

Negative zero is fixed in the same pass. `ROUND(-0.4)`, `CEIL(-0.5)` and the pre-existing `0 * -1` all produce IEEE-754 `-0`, which reaches the respondent as the string `-0`. Both engines now normalise it at their single exit point.

Touched files:

- `api/app/Service/Forms/Computed/ArithmeticExpressionEvaluator.php` — function-call grammar, hand-rolled `ROUND`, `-0` normalisation.
- `api/app/Service/Forms/Computed/FormulaValidator.php` — function names, commas and arity in the skeleton parser; unknown names reported as unknown tokens.
- `api/app/Service/AI/Prompts/Form/GenerateFormulaPrompt.php` — the grammar the model is shown.
- `api/app/Service/AI/Prompts/Form/FormFieldSchemas.php` — the computed block's formula description.
- `client/lib/forms/computed/evaluateExpression.js` — the client twin, translated literally.
- `client/i18n/lang/he.json`, `client/i18n/lang/en.json` — formula help and the invalid-character message.
- `client/test/fixtures/computed-expression-parity.json` — the shared behavioural contract, 36 → 114 cases.

Formy-new files (no allowlist entry required):

- `api/tests/Unit/Service/Forms/Computed/FormulaFunctionSupportTest.php`
- `api/app/Service/Forms/Computed/DefiniteNullFormulaAnalyzer.php` — conservative
  static nullability analysis rejects only formulas that are provably null,
  replacing respondent-value sampling that rejected valid formulas at unlucky
  sample points.
- `client/test/unit/computed-function-table-parity.test.ts`

### Seam: cross-language number spelling in computed references

Both engines replace `{reference}` with a bare numeric literal before handing
the string to their own tokenizer, which makes the *spelling* of a double part
of the contract between them rather than an implementation detail. Two
divergences were found by differential testing and closed in favour of whatever
the client does, on the principle `ArithmeticExpressionEvaluator::round()`
already documents: the editor and the export must never disagree.

- `client/lib/forms/computed/timeDifference.js` — `numberToExpressionLiteral`
  expands integers through `BigInt` instead of `toFixed(0)`. Per ECMA-262
  `toFixed` falls back to `ToString` at `|value| >= 1e21`, so it emitted
  `1e+21` into a tokenizer that accepts only digits, `.` and operators. The
  live preview blanked while the server stored a number.
- `api/app/Service/Forms/Computed/ComputedFieldResolver.php` —
  `numberToExpressionLiteral` cuts to six decimals with `sprintf('%.6f')`
  rather than `number_format()`. PHP's rounding helpers pre-correct toward the
  decimal a human typed, so `0.1234565` became `0.123457` on the server and
  `0.123456` in the browser. `sprintf` rounds the double actually stored, which
  is what `toFixed` does. Tiny negatives are normalised from `-0` to `0` to
  match how JavaScript spells them.

Formy-new files (no allowlist entry required):

- `client/test/support/reference-literal-fuzz.mjs`
- `client/test/fixtures/computed-reference-literal.json` — 1,710 cases, read by
  both suites.
- `client/test/unit/computed-reference-literal.test.ts`
- `api/tests/Feature/Forms/ComputedReferenceLiteralParityTest.php`

### Seam: email notification image sizing and link hardening

- `api/app/Service/Forms/SubmissionImageEmbedder.php` — `displayWidth()` derives
  the rendered width from both the 506px content-cell width and a 420px height
  cap. Outlook on Windows ignores `max-width` and `max-height` alike, so the
  single `width` attribute is the only bound it honours; deriving it from both
  caps makes that one attribute land on the same box a CSS-capable client
  computes, instead of rendering a phone screenshot ~1400px tall.
- `api/app/Service/Forms/FormSubmissionFormatter.php` — `buildSafeHtmlLink()`
  emits `rel="noopener noreferrer"` for non-`mailto:` hrefs. Webmail renders
  these in a browser, where the referrer would otherwise leak the reader's
  message URL. Deliberately omitted for `mailto:`, where it is meaningless.
  Human-facing output now directionally isolates each Latin/numeric value and
  uploaded-file link while exports remain free of Unicode controls; display
  arrays use comma-space without changing compact export serialization.
- `api/resources/views/mail/form/email-notification.blade.php` — answer blocks
  use `dir="auto"` plus hard wrapping/max-width guards for mixed-language and
  unbroken user content.
- `client/components/open/forms/fields/components/ComputedFieldOptions.vue` —
  formula textarea gains `autocorrect="off"`, `aria-describedby`, `aria-invalid`
  and a live-region message id; the help row aligns to `items-start` so a
  wrapped Hebrew hint does not shove the character counter off-centre on narrow
  screens.
- `client/i18n/lang/{he,en}.json` — `formula_help` and `error_invalid_chars`.
  The Hebrew strings wrap each Latin function run in LRI/PDI isolates and end on
  Hebrew text, because UBA rule L1 otherwise strands the full stop at the far
  left and mirrors the brackets.

Formy-new files (no allowlist entry required):

- `client/test/unit/computed-formula-help-copy.test.ts`

### Seam: fail-closed PAT ability and tenant containment (2026-08-24)

The old named-route allowlist answered only whether a PAT could reach a route,
not which ability it needed. It included destructive, membership and submission
operations, and policies conflated wrong scope, wrong same-tenant role, and a
cross-tenant ID.

The allowlist is now an explicit route-to-requirement map. A requirement may be
one ability, `all`, or `any`; malformed/empty shapes fail closed. PATs receive
404 for unmapped routes and correctly scoped cross-tenant resources, 403 for a
missing ability or same-tenant role denial. JWT/browser and local-actor policy
responses are not rewritten by the middleware. Integration pause/resume is
mapped to `manage-integrations` alongside full update/delete rather than being
an accidental 404-only outlier.

Touched files:

- `api/app/Http/Middleware/AuthenticateWithJwtOrSanctum.php`
- `api/config/sanctum-routes.php`
- `api/routes/api.php`, `api/routes/api-external.php`
- `api/app/Policies/FormPolicy.php`, `api/app/Policies/WorkspacePolicy.php`
- `api/tests/Feature/PublicApiPolicyTest.php`
- `api/tests/Feature/Zapier/IntegrationsTest.php`
- `api/tests/Feature/FormSubmissionUpdateAuthorizationTest.php`
- `api/tests/Feature/Auth/CurrentActorTest.php`

Formy-new files (no allowlist entry required):

- `api/tests/Feature/SanctumRouteAbilityContractTest.php`
- `api/tests/Feature/SanctumMappedRouteAuthorizationTest.php`

### Seam: authenticated AI containment, bounds and metering (2026-08-24)

Pricing policy is not authentication: on a self-hosted deployment it can no-op.
Every existing AI authoring route therefore requires actor resolution plus
JWT/Sanctum authentication. Guest availability is a separate fail-closed
readiness decision and remains code-disabled until capability ownership and
handoff exist.

All AI entry points share explicit prompt/editor/block/output limits. Provider
failure logs contain operation/model/length/error class rather than prompts,
schemas or streamed responses. Formula generation now charges and refunds the
same monthly allowance as the other authenticated AI tools and returns updated
usage to the editor.

Touched files:

- `api/routes/api.php`
- `api/app/Http/Controllers/Content/FeatureFlagsController.php`
- `api/app/Http/Controllers/Forms/AiFormController.php`
- `api/app/Http/Requests/AiChatFormRequest.php`
- `api/app/Http/Requests/AiGenerateFieldsRequest.php`
- `api/app/Http/Requests/AiGenerateFormRequest.php`
- `api/app/Http/Requests/AiGenerateFormulaRequest.php`
- `api/app/Http/Requests/AiReadDocumentRequest.php`
- `api/app/Jobs/Form/GenerateAiFormula.php`
- `api/app/Service/AI/Prompts/Prompt.php`
- `api/app/Service/OpenAi/GptCompleter.php`
- `api/app/Service/Plans/PlanPolicy.php`
- `api/config/formy.php`, `api/.env.example`
- `client/components/open/forms/fields/components/AiFormulaGenerator.vue`
- `client/pages/features/ai-form-builder.vue`
- `client/pages/features/paper-form-to-digital.vue`

Formy-new files (no allowlist entry required):

- `api/app/Service/AI/AiRequestLimits.php`
- `api/app/Service/AI/GuestAiAvailability.php`
- `api/app/Rules/MaxJsonBytes.php`
- `api/tests/Feature/Forms/AiLoggingRedactionTest.php`
- `api/tests/Feature/Forms/AiRouteContainmentTest.php`
- `api/tests/Unit/Rules/MaxJsonBytesTest.php`
- `client/test/unit/ai-guest-containment.test.ts`

### Seam: parity release hardening (2026-08-24)

The final adversarial pass closed failures at the boundaries between the seams
above rather than adding another product surface. Real bearer tokens now
authenticate before actor resolution; authorization runs before useful
validation so malformed cross-tenant requests cannot confirm that a resource
exists; and AI quota charging, completion persistence and queue handoff share
one acceptance boundary. A persistence failure rolls the charge back, while an
ambiguous queue failure retains a terminal audit row and refunds the exact
charge period.

Formula/date parsing now fails closed on non-finite literals, malformed encoded
function tokens and browser-dependent date prose. Notification images count
failed storage candidates, reject APNG and impossible Outlook aspect ratios,
and mixed-direction labels and answers resolve direction independently. The
remaining client changes keep polling for the queue job's real timeout, use the
server-selected upgrade tier, expose the chosen email font to assistive
technology, and scope hosted AI quota claims to Formy Cloud.

Touched upstream files:

- `.github/workflows/upstream-drift.yml` — issue lifecycle follows actionable
  un-triaged lag, closing the issue when review catches up.
- `api/app/Http/Kernel.php` — place JWT/Sanctum authentication before
  `ResolveActor` in Laravel's priority order.
- `api/app/Http/Controllers/Forms/AiFormController.php`,
  `api/app/Models/Forms/AI/AiFormCompletion.php`,
  `api/app/Jobs/Form/GenerateAiFormula.php` — explicit atomic acceptance,
  post-persistence dispatch, cleanup, metered response targets, and a bounded
  one-attempt formula job.
- `api/app/Http/Requests/StoreFormRequest.php`,
  `api/app/Http/Requests/UpdateFormRequest.php`,
  `api/app/Http/Requests/Integration/FormIntegrationsRequest.php` — authorize
  before validation and make unknown integration identifiers validation data,
  not constructor exceptions.
- `api/app/Service/Forms/Computed/ArithmeticExpressionEvaluator.php`,
  `api/app/Service/Forms/Computed/ComputedFieldResolver.php`,
  `api/app/Service/Forms/Computed/FormulaValidator.php` — finite-number guards,
  strict function token parsing, symbolic-zero proofs and ISO-only dates.
- `api/app/Service/Forms/FormSubmissionFormatter.php` — URI-encode mail
  recipients without changing the visible address.
- `api/app/Service/OpenAi/Utils/JsonFixer.php` — keep model output out of repair
  exceptions.
- `api/app/Service/Telemetry/SendTelemetryJob.php` — defer lifecycle telemetry
  until the surrounding transaction commits.
- `api/resources/views/mail/form/email-notification.blade.php` — independent
  `dir="auto"` blocks for labels and answers.
- `client/lib/forms/computed/timeDifference.js` — mirror the server's ISO date
  grammar instead of relying on browser `Date.parse()` extensions.
- `client/components/open/forms/fields/components/AiFormulaGenerator.vue`,
  `client/components/open/forms/components/form-components/components/AiFieldGenerator.vue`,
  `client/components/open/forms/components/form-components/AiFormChatModal.vue`,
  `client/components/pages/forms/create/CreateFormAiComposer.vue` — use the
  backend upgrade target; formula polling covers the 180-second worker window.
- `client/components/open/integrations/EmailIntegration.vue` — include the
  selected font value in the picker's accessible name.
- `client/pages/features/ai-form-builder.vue`,
  `client/pages/features/paper-form-to-digital.vue` — distinguish Formy Cloud
  allowances from operator-defined self-hosted AI and keep primary actions at
  AA contrast across their full rendered surface.
- `api/tests/Feature/Forms/AiFormChatTest.php`,
  `api/tests/Feature/Forms/AiFormulaGenerationTest.php`,
  `api/tests/Feature/Forms/ComputedFieldsTest.php`,
  `api/tests/Feature/Forms/EmailNotificationTest.php`,
  `api/tests/Feature/Telemetry/SendTelemetryJobTest.php`,
  `api/tests/Unit/Service/AI/Prompts/PromptModelDefaultsTest.php` — extend the
  existing upstream test surfaces for these contracts.

Formy-new files extended or added for this pass (no allowlist entry required):

- `api/app/Service/AI/AiCompletionAcceptance.php`
- `api/app/Service/Forms/Computed/DefiniteNullFormulaAnalyzer.php`
- `api/app/Service/Forms/SubmissionImageEmbedder.php`
- `api/app/Service/Plans/PlanUsageCounter.php`
- `api/tests/Feature/AI/AiCompletionAcceptanceTest.php`
- `api/tests/Feature/Forms/AiDocumentUploadLifecycleTest.php`
- `api/tests/Feature/Forms/InlineEmailImageMimeTest.php`
- `api/tests/Feature/Forms/InlineEmailImageRenderingTest.php`
- `api/tests/Feature/Forms/InlineEmailImagesTest.php`
- `api/tests/Feature/Forms/SubmissionLinkHardeningTest.php`
- `api/tests/Feature/SanctumMappedRouteAuthorizationTest.php`
- `api/tests/Unit/Service/Forms/Computed/FormulaFunctionSupportTest.php`
- `api/tests/Unit/Service/OpenAi/JsonFixerTest.php`
- `client/test/nuxt/computed-date-answer-parity.spec.ts` (now `client/test/unit/computed-date-answer-parity.spec.ts`; original path retained for the upstream deletion record)
- `client/test/unit/email-integration-accessibility.test.ts`
- `client/test/unit/hosted-ai-marketing-claims.test.ts`
- `client/test/unit/upstream-ledger-guard.test.ts`

### Seam: auto-allowlist 2026-08-23 (api/tests)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/tests/Feature/Forms/FormAnalyticsTest.php`

Added 2026-08-23 via `scripts/allowlist-patch.sh`.

### Seam: safe strikethrough in field help (2026-08-23)

Formy's rich-text editor can author strikethrough help text, but the server
purifier removed the semantic `<s>` element on save. Upstream fixed the same
round-trip defect in `4f6f371ce`. Formy ports the allowlist change and tests it
through `UserFormRequest`, which is Formy's actual normalization boundary; the
upstream `FormDataNormalizer` regression belongs to the intentionally deferred
MCP subsystem and has no local equivalent.

The expanded allowlist does not admit attributes on `<s>`. The regression sends
an event handler and a sibling script, then proves both are removed while the
safe formatting survives in the response and persisted form definition.

Touched upstream files:

- `api/config/purify.php`
- `api/tests/Feature/Forms/FormTest.php`

### Seam: Hebrew-first AI form quality baseline (2026-08-23)

Upstream `ebb1abb46` consolidated native AI, MCP, and plugin authoring advice.
Formy ports the native prompt half and keeps the transport-specific analyzer
deferred with the rest of remote MCP. One shared guide now teaches both
complete-form and add-fields generation to avoid raw labels, duplicate or
unnecessary questions, placeholder-as-label UX, arbitrary sections, generic
submit buttons, vague completion copy, and invented commitments.

The guide is Hebrew-adapted rather than copied verbatim: it requires natural
modern Hebrew respondent copy and gives contextual Hebrew action examples.
Existing Formy constraints remain authoritative, including payment-claim
containment, computed references, focused-mode rules, notification ownership,
Hebrew output repair, and blueprint sanitization.

Touched upstream files:

- `api/app/Service/AI/Prompts/Form/GenerateFormFieldsPrompt.php`
- `api/app/Service/AI/Prompts/Form/GenerateFormPrompt.php`

Formy-new files (no allowlist entry required):

- `api/app/Service/Forms/AgentFormAuthoringGuide.php`
- `api/tests/Unit/Service/Forms/AgentFormAuthoringGuideTest.php`

### Seam: auto-allowlist 2026-08-25 (client/components)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/components/open/tables/components/OpenRichText.vue`

Added 2026-08-25 via `scripts/allowlist-patch.sh`.

### Seam: Moderation alert queue replaces automatic blocking (2026-08-27)

Upstream blocks accounts from automated spam detection: a positive verdict in
`FormSpamService` / `EmailIntegrationSpamService` calls `UserActionService::block`
directly. Formy removes that path. Detection now files an alert on the
`/admin/alerts` queue and emails the moderation mailbox; suspending an account
is a deliberate admin action.

The upstream files touched here are the seam between that Formy-owned queue and
the moderation endpoints it hands off to:

- `UserBlockRequest` gains an optional `notice` field. The queue pre-fills the
  block reason with the detector's verbatim output — internal, English, written
  for an operator weighing a possible false positive — so `notice=automated`
  keeps that out of the customer's suspension email and substitutes the standard
  Hebrew text, preserving the separation the auto-block path had via its
  `$publicReason` argument.
- The two spam-service tests move from asserting "does not block" against a
  mocked `UserActionService` to the `AdminAlertService` the services now depend
  on.

`UserBlockTest` additionally covers both notice paths: an operator's own wording
still reaches the customer unchanged, and only `notice=automated` swaps it.

Touched upstream files:

- `api/app/Http/Requests/UserBlockRequest.php`
- `api/tests/Feature/Admin/UserBlockTest.php`
- `api/tests/Unit/Service/Forms/FormSpamServiceTest.php`

Formy-new files (no allowlist entry required):

- `api/app/Http/Controllers/Admin/Backoffice/AlertController.php`
- `api/app/Http/Resources/Admin/Backoffice/AdminAlertResource.php`
- `api/app/Mail/AdminAlertMail.php`
- `api/app/Models/AdminAlert.php`
- `api/app/Service/Admin/AdminAlertService.php`
- `api/tests/Feature/Admin/Backoffice/AlertTest.php`

Added 2026-08-27 via `scripts/allowlist-patch.sh`, curated the same day.

### Seam: bound the integration events read (2026-08-30)

One event row is written per submission per integration and nothing prunes them, so the unbounded read shipped a form's entire history to the browser — worst on exactly the busy forms whose owner is most likely to be looking at it. Capped at the 50 most recent, which is enough to see a pattern.

Touched files:

- `api/app/Http/Controllers/Forms/Integration/FormIntegrationsEventController.php`

Added 2026-08-30 via `scripts/allowlist-patch.sh`.

### Seam: publish the API paths the ingress actually serves (2026-08-31)

Every `/external/*` operation in the API reference, plus the public submission
endpoint, was published without the `/api` prefix. The ingress forwards only
`/api/*` and `/open/*` to the API container (`infra/terraform/alb.tf`) and
strips the `/api` segment before php-fpm sees it (`docker/nginx.prod.conf`), so
a path that is correct in `routes/api-external.php` is wrong the moment it
becomes a URL. Checked against production: the documented signing-request URL
answers `404` from the front end, the prefixed one answers `401` from the API.

These are upstream Mintlify pages whose `openapi:` frontmatter names the
operation by path, so they move with the paths in `openapi.yaml`. The change is
mechanical — a `/api` prefix on the operation reference, nothing else.

Two Formy-owned tests keep it from drifting back: every documented path must be
a prefix the load balancer forwards *and* resolve to a registered route, and
every reference page must name an operation the spec still defines. They found
a transposed export-status path and a phantom `/users/{userId}` on first run.

Touched files:

- `docs/api-reference/endpoint/new-submission-trigger.mdx`
- `docs/api-reference/endpoint/sample-submission-polling.mdx`
- `docs/api-reference/endpoint/unsubscribe-webhook.mdx`
- `docs/api-reference/zapier/list-forms.mdx`
- `docs/api-reference/zapier/new-submission-trigger.mdx`
- `docs/api-reference/zapier/sample-submission-polling.mdx`
- `docs/api-reference/zapier/unsubscribe-webhook.mdx`
- `docs/api-reference/zapier/validate-api-key.mdx`

Formy-new files (no allowlist entry required):

- `api/tests/Feature/Formy/ApiReferencePathsResolveTest.php`

Added 2026-08-31 via the pre-push hook, curated the same day.

### Seam: auto-allowlist 2026-09-01 (api/config)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/config/cors.php`

Added 2026-09-01 via `scripts/allowlist-patch.sh`.

### Seam: Facebook sign-in (social auth providers)

Adds Facebook (Meta) as a third way into a Formy account, alongside Google and
email/password. Sign-in only — Meta has no counterpart to Sheets or Drive, so
the provider refuses the `integration` and `forms_import` intents outright
rather than offering a connection that could never be used.

Upstream's OAuth pipeline was already provider-generic in its routing, state
handling and callback page, so the edits below are confined to the two places
that were not: the driver contract, and the enum that maps a provider to its
driver.

- `api/app/Integrations/OAuth/Drivers/Contracts/OAuthDriver.php` — add
  `assertsVerifiedEmail(array $rawUser): bool`. Whether a provider vouches for
  the address it returned decides two security questions downstream (may this
  arrival link into an existing account, and does a new account start
  verified), and providers disagree about how they answer: Google publishes an
  `email_verified` claim, Facebook publishes nothing and instead omits
  unconfirmed addresses entirely. Upstream read Google's field name inside the
  shared `OAuthUserDataService`, which silently answered "unverified" for every
  other provider — closing the account-linking guard against providers that are
  in fact trustworthy. Moving the question onto the driver keeps the knowledge
  next to the API it describes and keeps the guard closed by default for
  drivers with no opinion.
- `api/app/Integrations/OAuth/Drivers/OAuthTelegramDriver.php` — implement the
  new contract method, returning `false`. Telegram hands us no email at all, so
  there is nothing to vouch for; answered explicitly rather than left to a
  default because the one thing this flag must never do is silently open the
  linking guard.
- `api/app/Integrations/OAuth/OAuthProviderService.php` — add the `Facebook`
  case (driver mapping + auth-only `supportsIntent`), and add a `displayName()`
  helper. User-facing messages previously interpolated
  `ucfirst($provider->value)`, which renders the One Tap case as
  "Google_one_tap"; brand names are also not translated, so this returns a
  literal rather than a translation key.

Formy-new files created under this seam (no allowlist entry required):

- `api/app/Integrations/OAuth/Drivers/OAuthFacebookDriver.php` — the driver.
- `api/tests/Feature/OAuth/FacebookAuthTest.php`,
  `api/tests/Feature/OAuth/OAuthMissingEmailTest.php`,
  `api/tests/Feature/OAuth/OAuthUserDataExtractionTest.php` — coverage for the
  redirect leg, the accepted intents, the linking decision in both
  `FACEBOOK_TRUST_EMAIL` positions, and the missing-address guard.
- `client/components/pages/auth/components/SocialAuthButtons.vue` — replaces
  `GoogleAuthButton.vue`, which owned the "or" divider and the terms notice
  itself and so would have drawn both twice once a second provider existed.

Added 2026-09-02 via `scripts/allowlist-patch.sh`, curated by hand.

### Seam: auto-allowlist 2026-09-03 (client/test)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/test/nuxt/checkbox-input.spec.ts`

Added 2026-09-03 via `scripts/allowlist-patch.sh`.

### Seam: a lost connection is reported as a lost connection

Upstream reports every failed page-change validation the same way, by handing
`error.data` to the alert helper. When the request never reached a server there
is no `error.data`, so the helper falls through to its own generic string and
the respondent is told "an unexpected validation error occurred" -- which blames
answers that are perfectly fine and names nothing they can act on. On a phone,
mid-form, a dropped signal is the likeliest failure there is.

Touched files:

- `client/lib/forms/composables/useFormValidation.js` -- branch the catch on
  `isConnectionFailure(error)` before falling through to `formValidationError`.
  Deliberately narrow: the validation path is untouched for anything the server
  actually answered, so a 422 still renders per-field messages exactly as
  upstream does.

Formy-new files created under this seam (no allowlist entry required):

- `client/lib/server-message.js` already existed under the "server error
  messages never reach a Hebrew reader in English" seam; `isConnectionFailure`
  is the complementary case and lives beside it.

Added 2026-09-03 via `scripts/allowlist-patch.sh`, curated by hand.

### Seam: auto-allowlist 2026-09-03 (client/lib)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/lib/forms/themes/rating-input.theme.js`

Added 2026-09-03 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-09-03 (client/lib)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/lib/forms/themes/matrix-input.theme.js`

Added 2026-09-03 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-09-04 (api/tests)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/tests/Pest.php`

Added 2026-09-04 via `scripts/allowlist-patch.sh`.
### Seam: upstream parity through `b80a17b2b` (2026-09-04)

Eight upstream commits adopted after the drift audit, each re-derived against
Formy's diverged code rather than cherry-picked. The rationale for every
divergence is recorded in `UPSTREAM.md` under "Reviewed through `b80a17b2b`";
this entry records only where the edits land.

Touched files:

- `api/app/Http/Controllers/Content/SignedStorageUrlController.php`,
  `api/app/Http/Middleware/Form/ProtectedForm.php` -- accept a relative **or**
  absolute signature. Widened deliberately: links already delivered in webhooks
  and CSV exports carry the absolute form and must keep resolving.
- `client/pages/forms/[slug]/index.vue`, `client/composables/useFormLoader.js` --
  distinguish transient from permanent load failures so the retry affordance is
  only offered when retrying can work.
- `client/components/users/settings/Account.vue` -- reauth before an email
  change. Inputs carry `min-h-11 text-base`: below 16px iOS Safari zooms on
  focus and never zooms back, which strands a one-handed user mid-form.
- `api/app/Service/Forms/FormLogicConditionChecker.php`,
  `api/app/Rules/PropertyValidators/LogicPropertyValidator.php`,
  `api/app/Rules/FormPropertiesRule.php`,
  `client/lib/forms/FormLogicConditionChecker.js` -- depth and count caps on
  condition trees, enforced at save *and* evaluation time, plus duplicate
  property-id rejection. `MAX_CONDITION_DEPTH` is asserted equal on both sides;
  they must move together.
- `api/resources/lang/{en,he}/validation.php` -- new keys, and a pre-existing
  orphan `form_properties.duplicate_id` consolidated. Duplicate PHP array keys
  are silent, so grep before adding.
- `client/plugins/0.error-handler.client.js`, `client/sentry.client.config.ts`,
  `client/error.vue` -- one reload per path per minute, then report rather than
  loop. `error.vue` gains the only user-facing exit from an unrecoverable chunk
  failure; "go home" alone is a dead end for someone mid-form.
- `client/components/forms/core/components/VSelect.vue` -- option ids scoped per
  instance via `this.$.uid`. Two selects on one page produced duplicate DOM ids.
- `scripts/setup-env.sh`, `scripts/docker-setup.sh`, `api/.env.docker` --
  `--public-url` sets `APP_URL`, `FRONT_URL` and `NUXT_PUBLIC_APP_URL` together.
  `.env.docker` never set `FRONT_URL` at all, so every Docker install sent
  emails whose links had no host.
- `api/app/Http/Controllers/Forms/PdfTemplateController.php`,
  `api/app/Service/Forms/PdfTemplateComposer.php` -- reject a zone mapped to a
  field that no longer exists, and skip rather than fatal on a malformed zone.
  The composer runs inside a queued job, where a fatal is a PDF that never
  arrives and no error anyone sees.

Formy-new files created under this seam (no allowlist entry required):

- `api/app/Service/Forms/FormRegex.php` -- the shared user-regex compiler. The
  hardcoded `/` delimiter silently broke `^\d{2}/\d{2}/\d{4}$`, the canonical
  Israeli date.
- `api/app/Console/Commands/Formy/AuditFormDefinitions.php` -- read-only report
  of stored definitions the new rules would reject. Read-only on purpose:
  those forms were saved legally under the old rules.

### Seam: auto-allowlist 2026-09-04 (api/config)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/config/horizon.php`

Added 2026-09-04 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-09-05 (client/api)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/api/templates.js`

Added 2026-09-05 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-09-05 (api/tests)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/tests/Feature/Forms/FormViewsTest.php`

Added 2026-09-05 via `scripts/allowlist-patch.sh`.

### Seam: completed website audit regression coverage and responsive sections (2026-09-05)

Register the two additional upstream-pinned paths changed by the completed
website audit. These entries document the reviewed fixes without changing the
upstream pin, guard implementation, or unrelated allowlist entries.

Touched files:

- `api/tests/Feature/Submissions/EditSubmissionTest.php` -- assert that an
  edited response returns the same explicit UTC timestamp contract as response
  listings, preventing timezone shifts in the owner interface.
- `client/components/dashboard/PageSection.vue` -- stack the heading and
  actions on narrow screens and allow their containers to shrink, keeping
  workspace settings controls inside the viewport.

Added 2026-09-05.

### Seam: form-bound upload ingestion (2026-09-05)

Register the four upstream-pinned paths changed by commit
`3d40ed8f1a19151333098880fd05f8ad0b212a4c` and retained unchanged by
`6f80f28f498c4dbcd710862f079075d6e65361d6`. They implement or cover
verified form-upload context and actual-byte validation. This registration
changes no upload limit, entitlement, source, guard implementation or pin.

Touched files:

- `api/app/Service/Storage/FileUploadPathService.php` -- add workspace/form/field-scoped
  temporary and pending paths, resolving only that context or the legacy
  unbound key for separately capped callers; leave submission paths unchanged.
- `api/tests/Unit/Rules/StorageFileTest.php` -- use real image bytes for the
  existing positive file-type assertions instead of text mislabeled as images.
- `client/api/uploads.js` -- add scoped respondent/owner-edit upload, signing
  and completion calls with encoded route identifiers; preserve unbound APIs.
- `client/test/unit/file-uploads.test.ts` -- reintroduce this upstream-pinned
  test path with mocked coverage for immutable context, invalid owner IDs,
  POST/completion sequencing and failure propagation.

Added 2026-09-05.

### Seam: repeatable field groups (2026-09-06)

One response, several item rows. A respondent fills a form once, adds as many
entries as the answer needs (an invoice split across three budget lines, a
booking with four participants, a claim with six expenses), and the owner gets
one submission, one file in Drive, and — where they ask for it — one
spreadsheet row per entry. Before this, the only way to record N line items was
to submit the form N times, which duplicates every other answer, uploads the
same invoice N times, and gives the owner no way to tell the copies apart.

The group is a general field type, not an accounting feature: it is bounded
(20 entries by default, 100 ceiling, 10 inner fields, 1,000 cells and 1 MiB per
submission), its inner fields are a closed scalar allowlist, and the optional
totals guard is arithmetic the owner opts into rather than a rule the platform
imposes.

Modified upstream surfaces:

- `api/app/Rules/FormPropertiesRule.php` — register the group's authoring
  validator alongside the existing per-property validators.
- `api/app/Http/Requests/AnswerFormRequest.php` — answer rules for the group on
  both the complete and the autosave path, and blank-entry compaction before
  validation so storage, projection and export all see the list the validator
  approved. The autosave path is structure-only: it persists `all()`, so a
  malformed draft is a malformed row, but a mid-typing entry must not be
  refused.
- `api/app/Http/Requests/UserFormRequest.php` — refuse (rather than silently
  strip) a newly introduced group when the workspace lacks the entitlement. A
  group *is* the question; stripping it would delete the field and its children
  without saying so. Groups already saved on the form stay saveable, so a
  downgrade never turns an unrelated edit into an unfixable error.
- `api/app/Http/Controllers/Forms/FormController.php` — archive inner fields the
  author removed. Removing a column inside a group is invisible to the existing
  whole-field archive, so without this every historical entry keyed by that
  child loses its label.
- `api/app/Jobs/Form/StoreFormSubmissionJob.php` — pin a compact display-schema
  snapshot in submission `meta`, so a response collected in March is not
  relabelled by a column added in July. Never overwritten for an
  already-completed response.
- `api/app/Http/Resources/FormSubmissionResource.php` — expose that snapshot on
  authorized owner-side reads only.
- `api/app/Service/Forms/FormSubmissionFormatter.php` — a deliberate
  structured/text split. This method feeds webhooks as well as email and chat;
  flattening unconditionally would hand an automation a pre-joined string in
  place of the list it needs.
- `api/app/Integrations/Handlers/AbstractIntegrationHandler.php` — carry child
  schema descriptors in the ID-keyed webhook payload and keep the deprecated
  name-keyed block readable.
- `api/app/Notifications/Forms/FormEmailNotification.php`,
  `api/app/Service/Forms/FormExportService.php`,
  `api/app/Service/Forms/SubmissionExportWriter.php` — pass submission `meta` so
  each reader uses the definition the response was collected under.
- `api/app/Service/Forms/FormPrefillSanitizer.php` — make the usable-value test
  field-aware for this one type. The scalar rule is right for every field that
  stores one answer; a group does not, and a caller prefilling three budget
  lines would otherwise get a success and a document with no allocations on it.
- `api/app/Service/Plans/PlanPolicy.php` — a group counts as itself plus each
  configured inner field, so a tier's field cap cannot be sidestepped by nesting
  ten questions inside one block. Entries a respondent adds never count.
- `api/config/plans.php`, `api/config/feature-flags.php`, `api/config/formy.php`,
  `api/app/Http/Controllers/Content/FeatureFlagsController.php` — plan
  entitlement, per-account flag, and a deployment switch.
- `api/resources/data/forms/blocks_types.json`, `client/data/blocks_types.json`,
  `client/data/blocks_search_aliases.json` — the block catalog entry and the
  Hebrew/English search aliases an owner would actually type.
- `client/components/open/forms/components/form-components/AddFormBlock.vue` —
  hide the block from the palette when the deployment switch is off.
- `client/composables/components/useComponentRegistry.js`,
  `client/components/open/forms/BlockRenderer.vue` — register and dispatch the
  respondent-facing input, and resolve the sibling field a group's totals guard
  compares against. The group definition is handed down whole rather than
  flattened into props: the input renders its inner fields once per entry, so
  re-flattening them here would only have to be reassembled on the other side.
- `client/i18n/lang/{he,en}.json` — the entry, add, undo and live-region copy.
  Entries are named by position ("פריט 2") to match the server's messages, so a
  rejected entry is identified the same way on both sides.
- `api/resources/lang/{he,en}/validation.php`,
  `api/resources/lang/{he,en}/messages.php` — respondent-facing messages that
  name the entry by position ("פריט 2"), and the plan-limit copy.
- `client/components/open/forms/fields/components/FieldOptions.vue` — mount the
  group's own settings panel, and drop the placeholder control for this type: a
  group has no single input to hold one.
- `client/composables/forms/initForm.js` — normalise a group before every save.
  The server refuses a child field carrying a setting a group cannot support and
  a total naming a field nobody can see; both arrive by duplicating a top-level
  field into a group or from an AI-generated definition, so without this an
  owner gets a rejected save citing a key they never opened.
- `client/components/open/tables/submissionFieldComponents.js`,
  `client/components/open/components/ViewSubmissionModal.vue` — register the
  group's cell and hand the answer reader a `detailed` variant. Every other
  answer on a form is a scalar that survives the generic cell renderer; this
  one prints `[object Object]`. The table and the mobile card show a count and
  the total, because a group can hold twenty allocations and pasting those into
  a table cell pushes every other column off the screen exactly when the owner
  is scanning for one response among many.
- `client/composables/query/forms/useFormSubmissions.js` — carry the pinned
  definitions onto the flattened row. The list flattens
  `FormSubmissionResource` down to its answers and drops the `meta` envelope
  around them, so the snapshot travels under a key no field id can collide
  with, exactly as `signing_status` already does.
- `client/lib/forms/pdf/PdfDocumentModel.js`,
  `client/lib/forms/pdf/buildPdfHtml.js` — print a group as the table it
  becomes downstream, and make it the second block type allowed to divide
  across pages. A group holding twenty allocations is taller than a sheet, and
  a block that cannot split is a block whose tail is silently clipped — on a
  record that exists to account for money. It splits on whole entries, repeats
  its header on each page, and prints the total once, under the last chunk.
- `client/composables/usePdfExport.js`, `client/server/routes/__pdf/render.post.ts`,
  `client/components/open/forms/components/form-components/FormEditorPreview.vue`
  — pass the translator into the model. Preview, browser print and the emailed
  Browsershot render must produce the same document, so the copy inside a group
  table cannot come from whichever of them happens to have an i18n context.
- `api/app/Http/Controllers/Forms/ParticipantSigningController.php` — flatten a
  group into labelled lines on a signing document, against the definitions
  pinned to the response. Consistent with that controller's existing rule that
  stored answers are not display values: a manager approving an allocation
  should read "Budget line: A, Amount: 100", not a run of bare numbers.
- `client/test/nuxt/submission-cell-prop-interface.spec.ts` — the shared cell
  guard now supplies a realistic group answer and a faithful `useI18n` stub
  (the real composable always returns a `locale` ref, and a cell that formats a
  date needs it).
- `api/app/Integrations/Data/SpreadsheetData.php`,
  `api/app/Integrations/Data/SpreadsheetTarget.php` — a Google Sheets
  connection now records whether one response becomes one row or one row per
  entry, and which group drives the split. Both default to the old behaviour
  and an unreadable stored value resolves the same way: a connection that
  cannot be read as item mode must not start behaving like it, because that
  changes what every row in somebody's spreadsheet means.
- `api/app/Integrations/Google/Sheets/SpreadsheetManager.php` — expand the
  chosen group into a column per inner field, in place, so the sheet reads in
  the order the form was designed in; title them `"<group>: <field>"`, because
  a bare "Amount" in row 1 says nothing about which question produced it; and
  lead item-mode sheets with a response reference and an item number, without
  which three ₪100 allocations from one invoice cannot be told apart from
  three separate ₪100 invoices. The header fingerprint folds the new keys in
  **only** in item mode, so a connection that writes one row per response
  produces byte-for-byte the fingerprint it produced before this existed —
  otherwise deploying would make every live integration reconcile its header
  row on its next response, and a reconcile re-decides ownership of every
  column in a spreadsheet nobody touched.
- `api/app/Integrations/Google/Sheets/SpreadsheetDestinationGuard.php`,
  `api/app/Integrations/Handlers/GoogleSheetsIntegration.php` — the row layout
  joins the destination as fixed-at-creation. Rows already written under one
  layout cannot be rewritten into the other, so a sheet allowed to switch would
  hold two meanings with nothing marking the boundary. The guard reverts as a
  floor and the update rules reject outright, because an owner who believes
  they switched their sheet to one row per line and silently did not is worse
  off than one who is told they cannot. Sending the settings back unchanged —
  what the UI does on every save — still succeeds, including for connections
  stored before the setting existed. Item mode also cannot join an existing
  tab: a tab receiving one row per item cannot serve a form writing one row per
  response, because the second form's answers would land under item columns.
- `client/components/open/integrations/GoogleSheetsIntegration.vue` — ask what
  a response becomes before asking where it goes, since the first answer
  decides the second. Item mode shows a preview built from the owner's own
  field names with obviously fake values: repetition is the consequence they
  cannot otherwise see, and an owner who sums a repeated column gets a total
  several times larger than the truth. Five short notes cover the rest — the
  file is stored once, rows are written at submission time, a later edit does
  not reach them, corrections come from a fresh export, and the layout is
  permanent. A form with no list is told what to add rather than shown a
  control it cannot use; a connection already writing one row per response to
  a form that has since gained a list is told so on its own card, which is the
  only place that discovery can happen.
- `client/test/unit/form-editor-preview-live-fill.test.ts` — the extracted
  `buildPreviewPdfOptions` now closes over the translator, so the harness has
  to supply it, and asserting it travels with the options is the point: three
  render paths must produce one document.
- `api/app/Jobs/Form/StoreFormSubmissionJob.php` — records, inside the
  transaction that accepts a response, that it owes rows to any spreadsheet
  connection writing one row per line item, then hands those to the queue after
  the commit. It has to be here rather than in a listener because whether this
  is a first completion or an edit is only knowable under the row lock; a
  listener sees a completed response and would deliver an edit as though it
  were new, turning three rows into six. A spreadsheet append cannot be taken
  back, so a failure to record rolls the response back with it: accepting an
  answer whose delivery was silently dropped is worse, because nothing
  afterwards would ever notice it was missing.
- `api/app/Listeners/Forms/NotifyFormSubmission.php` — the dedicated-runner
  check is now per connection, not per integration. Spreadsheet connections
  that write one row per response are still delivered here and behave exactly
  as they always have; only the ones that split a response into several rows
  are handed to the durable runner, because only those can turn one retry into
  a duplicated set of amounts. Unreadable settings stay with the generic path,
  which is the surface that already reports them.
- `api/app/Console/Kernel.php` — sweeps spreadsheet deliveries every five
  minutes. It does two opposite things on purpose: a delivery whose job never
  reached the queue is sent, because nothing was written and the response is
  merely late; a delivery whose worker died holding a claim is marked
  ambiguous, because an append may have landed and the only safe follow-up is
  to read the sheet. Five minutes rather than fifteen because one of the two is
  a customer waiting on rows that are not there yet.
- `api/app/Integrations/Google/Sheets/SpreadsheetManager.php` — can now expand
  one response into a batch of rows and send the batch as a single append.
  Every shared answer repeats on each row, because a row holding only an amount
  cannot be read on its own and reading one line at a time is the whole point.
  A response with no entries still becomes one row: writing nothing would make
  it invisible in the only place its owner looks, and they would find out from
  a total that came up short. Only a field the author declared as a number is
  sent as a number, and only when the value survives the round trip unchanged —
  a long reference code or a leading zero stays text rather than being silently
  rounded or stripped. The single-row path is untouched, including its types:
  retyping a column on a live sheet would change the meaning of rows already in
  it.
- `api/app/Integrations/Google/Sheets/TableWriter.php` — writes a batch instead
  of a row, in one `appendCells` request. Google applies it atomically, which
  is what makes an invoice split three ways either fully filed or not filed at
  all; a half-written response has no safe repair, since appending the
  remainder means guessing what landed and re-appending duplicates what did.
  Declared numbers go up as `numberValue`, everything else as `stringValue` —
  the same equivalence to the append path's `RAW` option that keeps an answer
  beginning with `=` from being evaluated in someone else's file.
- `api/tests/Feature/Integrations/Google/Sheets/TableWriterTest.php` — follows
  the batch signature, and pins that a batch is one request and that amounts
  arrive as numbers while references stay text.
- `api/app/Service/Forms/SubmissionExportWriter.php` — `write()` accepts a group
  to split by, and when one is given each response becomes a row per line item
  instead of a single row with the group flattened into one cell. That cell is
  the thing the feature exists to remove: a text blob reading
  `"סעיף: א, סכום: 100 | סעיף: ב, סכום: 200"` cannot be pivoted, and a pivot is
  what the report is for. The group's summary column is replaced in place by the
  questions inside it, shared answers repeat on every row, and an item number
  sits beside the response id so a genuine duplicate reads differently from line
  two of two. The response id already repeats on every row, so no second
  reference column was added. A response whose group is empty still gets its
  row, blank item number and all — dropping it would delete a real response from
  the report and the owner would find out from a total that came up short. The
  xlsx cell budget is now also enforced against rows actually written, not just
  the response count, because the two are no longer the same number.
- `api/app/Http/Requests/FormSubmissionExportRequest.php` — validates the new
  row-layout choice: only for csv and xlsx, and only naming a group the form
  currently has. Both refusals are deliberate. JSON keeps its nesting and the
  archives are one file per response, so neither has a row to split; and a form
  can hold more than one group, so picking one on the owner's behalf would
  quietly produce a different report than the one they asked for.
- `api/app/Http/Controllers/Forms/FormSubmissionController.php` and
  `api/app/Jobs/Form/ExportFormSubmissionsJob.php` — carry the choice through
  both the immediate and the queued path. The job holds it as a constructor
  argument so a group deleted while the job waits cannot change the shape of a
  file halfway through writing it.
- `api/app/Service/Integrations/Sheets/SheetsDeliveryRegistrar.php` and
  `api/app/Integrations/Google/Sheets/SpreadsheetManager.php` — both now count
  rows through `SubmissionRowExpander::rowCount()` rather than each keeping its
  own copy of the same arithmetic. The two writers stay separate because
  Google's column ids are already baked into live spreadsheets and cannot be
  renamed, but two implementations of "how many rows is this response" is
  exactly the kind of near-duplicate that drifts — and the drift would be
  invisible, leaving an owner reconciling deliveries against a fresh export with
  a mismatch and no way to tell which number was true.
- `client/lib/forms/submissionExport.js` and
  `client/components/open/forms/FormExportModal.vue` — the row-layout choice,
  offered only for csv and xlsx and only on a form that has a live group, always
  defaulting to one row per response. Never inherited from a spreadsheet
  connection: the same owner wants a per-item sheet feeding their bookkeeping
  and an ordinary download for everything else, and inheriting would silently
  reshape the file their existing scripts read. A choice that stops applying —
  the format changed, the group was deleted — is dropped rather than raised,
  because the responses are the part they cannot recreate.
- The form generator can author a group, but only where the account can open
  one. `GeneratedFormCapabilities` gained a field-*type* gate beside its
  existing setting and flag gates, because the two behave differently on
  failure: a blocked flag is stripped and the field still works, while a
  blocked type has no reduced form at all. So the type is withheld from the
  schema rather than removed from the answer, and `PresentationRules` is the
  one place that filters it, since all four prompt surfaces read their allowed
  types from there. The switch is read through the container only when one is
  booted; a prompt schema built in a plain unit test is not an install with the
  block turned off.
- Schemas now emit only the definitions their allowed types can reach.
  Shipping every definition was harmless while no type was ever withheld — it
  stops being harmless the moment one is, because a model handed a full
  description of a block it is forbidden to use will write it anyway. Pruning
  also stops an author paying tokens for definitions their form can never
  contain.
- Generated groups are repaired to the same closed shape a hand-built one has,
  or dropped. Children get real ids, because a child id is the key its answer
  is stored under and the key its spreadsheet column and export header derive
  from; a child that reaches storage without one has answers nothing can read
  back. Types outside the repeatable allowlist, keys the group cannot honour,
  a choice with no options and a group left with no usable child are all
  removed — an empty group is a control that does nothing, and is worse for the
  author than no group at all.
- The group settings the model writes in one nested object are lifted beside
  the fields on save. The model gets one obvious place to put them; storage
  keeps the shape every existing reader already looks in, and the entry bounds
  go through the same clamp an owner's own edits do, so a generated group can
  never be looser than one built by hand.
- A formula can no longer point at a group. A group holds a list of entries,
  not a number, and a child lives in a scope no top-level formula can see —
  either one evaluates to an error the respondent sees on a form that otherwise
  works. Conditions were already safe, because a group has no comparators to
  match. Per-entry arithmetic is a separate capability that does not exist yet.
- The generator is told a group costs its own budget plus one per child, and
  that entries the respondent adds are free. Without that it either avoids
  groups to protect budget it was never spending, or spends budget on children
  it never counted and overshoots the account's plan — and the author discovers
  it as a save-time warning about a limit they never chose.
- Owners are now told when a delivery goes wrong. Before this the feature could
  fail in the only way that actually loses the customer: silently. An owner
  watching a sheet that is quietly missing a response finds out at the end of
  the month, from their bookkeeper, and by then they have stopped trusting the
  connection rather than fixed it. An ambiguous delivery is mailed per row and
  never collapsed, because each one is a separate set of amounts that may or
  may not be there and folding three into one email is how the third is
  forgotten; a refusing connection is mailed once a day per cause, because a
  revoked token fails identically on every response and per-row mail during one
  outage would send an alert per invoice.
- Causes that clear without anyone are never mailed. A destination still being
  built and a connection refused once both fix themselves on the next sweep,
  and mailing about them is how a product teaches people to filter its mail —
  after which the one alert that mattered goes unread too.
- The failure email names the single action that fixes the actual cause, mapped
  from the codes the writer really records. A mapping that drifts from its
  source sends an owner to reconnect an account that was never disconnected,
  which wastes the one action they were willing to take.
- Rows a connection was holding are sent when the cause is fixed. Pausing a
  connection parks responses rather than discarding them, so an owner who
  resumes and finds the paused week simply absent from their sheet has been
  quietly handed an incomplete book. Switching the connection back on releases
  them; a support command does the same for repairs made on Google's side. Only
  states carrying evidence that nothing was written can be released this way,
  so no retry path can turn one invoice into six budget lines.
- Delivery can be suspended without losing work. The switch retains pending
  rows with their answers intact and refuses to send, while still settling
  claims whose worker died — that ambiguity is something an operator needs to
  see immediately, not whenever the switch comes back.
- Operational logs and the support command carry ids, states, causes and counts
  and never an answer. A support call happens on a shared screen, and the one
  thing an operator will reach for is "just the row we sent".
- The editor assistant knows the feature exists. Its capability list is closed —
  anything absent from it must be answered with "I do not know" — so leaving the
  item list out meant an owner asking the assistant how to split one invoice
  across three budget lines would be told, inside the product that had just
  shipped it, that this is not something Formy does. The two entries separate
  what the assistant can build (the block, its totals and the amount check) from
  what only the owner can set up (the spreadsheet connection and the export), and
  volunteer the two facts that surprise people: the row layout is fixed once a
  connection exists, and the choice does not appear until the form has an item
  list.
- The running total is decided on exact decimals, by the same rule the server
  applies, and a shared fixture holds both implementations to it. Rounding the
  difference to the column's own precision made the hint lie in the one
  direction that costs the respondent something: lines of 100.004, 100.004 and
  99.99 against a target of 300 rounded to a remainder of 0.00, so the form
  showed the invoice fully allocated and the server then refused the submission
  over the 0.002 the form had said was not there. Someone reconciling an
  invoice cannot be told they are balanced and be wrong.
- A shortfall too small to print at the column's precision is now shown at the
  precision it needs. Reporting it as "0.00" restates the same lie in the
  sentence written to correct it.
- The capacity tests assert the ceiling itself — a hundred entries of ten
  fields — rather than a comfortable sample. One Google request, not a hundred;
  no per-entry query; memory that does not grow with the square of the entry
  count. Raising a cap without doing the work fails there rather than on a
  customer's invoice.
- The entitlement is asserted at the save endpoint, not in the editor. The
  editor hides the block from an account that cannot have it, but anything with
  a session can POST a form and the assistant writes properties through the same
  path, so a check that only exists in the interface gives the feature away to
  the first person who notices.
- Turning the deployment switch off stops new groups being authored without
  stranding the forms that already have one. A switch that cannot be thrown
  during an incident is not a switch, and a save that silently dropped the group
  would take the form's data collection with it.
- The webhook payload shape is pinned. The audience for item lists overlaps
  almost exactly with the audience for Make and Zapier, and a scenario built
  against this payload runs unattended for months — a change here does not
  produce a bug report, it produces silently wrong accounting. The deprecated
  name-keyed block stays a readable string, because its consumers parse strings
  and have nothing to do with this feature.
- The capability manifest and the written guide describe the same screens by the
  labels actually rendered in them. A guide that names a control the owner cannot
  find is worse than no guide, so every quoted label was read out of the locale
  files rather than composed.
- Item rows type their cells with `App\Service\Forms\NumericAnswer`, the one rule
  the single-row sheet and the xlsx export already use, rather than a second rule
  of their own. Splitting a response into rows exists so the owner can total a
  column, so a cell that arrives as text defeats the feature outright — and the
  two rules had already drifted, since only this one knew about `rating`, `scale`
  and `slider`. Cells repeated from outside the group are typed the same way: an
  invoice total that is a number in a one-row sheet cannot be text in a
  three-row one, or the owner's own totals stop agreeing with each other.
  `SheetValue` keeps only the text flattening that has no equivalent elsewhere.

Added 2026-09-06.

### Seam: confetti stops when its moment ends (2026-09-06)

The first-form celebration is fired from a composable, not a component, and from a screen the person immediately leaves for the editor. The upstream cleanup could not serve that: its unmount hook cleared the ref object instead of the handle inside it, and even when it fired it only cancelled the pending stop() while leaving the emitter running — confetti kept falling over the editor. Rebound the cleanup to the owning effect scope (so non-component callers dispose correctly), exposed stop() for callers that need to cancel early, and made a second play() restart rather than stack.

Touched files:

- `client/composables/useConfetti.js`

Added 2026-09-07 via `scripts/allowlist-patch.sh`.

### Seam: the worktree stack starts its own client (2026-09-07)

`codex-worktree-up.sh` resolves a supported Node runtime into `CODEX_NPM_BIN`
before starting Nuxt. On a first run it delegates provisioning to
`codex-worktree-setup.sh`, which runs as a **child process**, so the variable it
exported never reached the parent shell that goes on to call `start_client` —
the API came up, migrations ran, and the run then died on
`CODEX_NPM_BIN: unbound variable` with no client. Calling `select_node_runtime`
in that branch resolves the runtime in the shell that actually needs it, so a
first run yields a working stack rather than half of one.

Touched files:

- `scripts/codex-worktree-up.sh`

Added 2026-09-07.

### Seam: amounts reach a spreadsheet as numbers (2026-09-07)

A customer collecting invoice amounts could not total them: every figure in her
connected spreadsheet showed a leading `'` in the formula bar, `SUM` ignored it,
and a pivot table refused to aggregate the column.

The cells were text. Rows go up with `valueInputOption: RAW`, which stores each
cell as the JSON type it is sent as, and every answer is a *string* by the time
it gets there — a Number field is rendered as a text input in the browser,
because a native number input rejects a `-` or a decimal separator while they
are still being typed, so `300` is submitted, validated (`numeric` accepts a
numeric string) and stored as `"300"`. `buildRow()` passed it through unchanged.
Google's own model documents the symptom exactly: "*Leading single quotes are
not included. For example, if the user typed `'123` into the UI, this would be
represented as a `stringValue` of `"123"`.*" The `appendCells` path used for a
tab converted to a table forced `stringValue` explicitly, so it had the same
defect.

The write option is deliberately **not** changed. `USER_ENTERED` would have
Google parse every cell, which is what makes `=IMPORTXML(...)` typed into a
free-text answer execute inside the owner's spreadsheet, and what turns
`050-1234567` into a date and eats the leading zero off an invoice number. Only
the *type sent* changes, under two conditions that must both hold
(`App\Service\Forms\NumericAnswer`):

- **The form author collected a quantity** — `number`, `rating`, `scale`,
  `slider`. Decided by the field type, never by what the value looks like, so a
  phone number, barcode or reference code is text however numeric it reads.
  `computed` is excluded: what reaches a cell is what `ComputedDisplay` produced,
  so the question is about the author's template rather than the field.
- **The answer reads as exactly one number** — a plain, anchored decimal, with a
  significant leading zero rejected (`0012` is an identifier and a number cell
  cannot hold one) along with exponents, signs, padding, separators, and runs
  longer than the 15 digits a spreadsheet stores exactly.

Anything the rule declines stays the string it already was, so the change can
only move a cell from text to number — never the reverse, and never into a
formula. It applies to rows written from then on; existing rows keep their type,
and converting them is a Google Sheets operation the owner does herself — a
`=VALUE(...)` helper column pasted back as values only. (Not `Format → Number`,
which only restyles a value that is already numeric; and Sheets has no "convert
to numbers" command, that one is Excel's.)

The `xlsx` export already wrote these four types as numeric cells and is
repointed at the shared rule, so one answer is one kind of cell in both
spreadsheets. That also fixes the leading zero its looser `is_numeric` test used
to strip. CSV and JSON are untyped and unaffected.

Touched files:

- `api/app/Integrations/Google/Sheets/SpreadsheetManager.php`

Added 2026-09-07.

### Seam: respondent consent for owner tracking scripts (2026-09-09)

A form owner can attach their own Google Analytics, Meta Pixel or GTM container to a
public form. Upstream injects those scripts as soon as the form renders, so Meta Pixel
sent a `PageView` before the respondent had read the first question — third-party
tracking of an identified person, on a page that may be a medical or legal intake form,
with no notice and no choice.

Formy asks first. Nothing loads until the respondent agrees; the decision is stored per
form, versioned, and fails closed on unreadable or corrupt state. Declining is a
first-class outcome that leaves the form fully usable, not a nag that repeats.

Deliberately a consent gate rather than a block: owner analytics is a paid capability in
`STRIP_SCENARIO_MAP`, so refusing to run it outright would delete something customers pay
for. **If upstream reworks this component, the gate must survive the merge** — dropping it
silently reintroduces the original defect, which is why this seam exists rather than a
bare allowlist line.

Modified upstream surfaces:

- `client/components/open/forms/FormAnalyticsScript.vue` — injection gated on a stored
  respondent decision, with a `hydrated` guard so SSR does not flash the prompt, and
  storage read through `getStorageArea('local')` because the bare `window.localStorage`
  getter throws `SecurityError` on iOS Safari with cookies blocked and would take the
  public form render down with it.

Formy-owned files under new paths (implicitly allowed, listed for context):
`client/lib/privacy/form-tracking-consent.js`,
`client/components/open/forms/FormTrackingConsent.vue`, and the three suites that pin the
behaviour — `client/test/unit/form-tracking-consent.test.ts`,
`client/test/nuxt/form-analytics-consent.spec.ts`, and
`client/test/browser/form-tracking-consent.browser.test.ts`, the last of which asserts on
real Chromium network activity that no tracker request leaves before consent.

Added 2026-09-09.

### Seam: auto-allowlist 2026-09-09 (api/app)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/app/Listeners/Forms/FormIntegrationsEventListener.php`

Added 2026-09-09 via `scripts/allowlist-patch.sh`.

### Seam: controlled rich-text hydration and admin preview visibility (2026-09-09)

Canonical save-response reconciliation exposed a pre-existing Quill adapter
defect: `dangerouslyPasteHTML(0, html, 'silent')` inserts at the beginning instead
of replacing the document. Initialization and external hydration then emitted
normalized HTML as if the author had edited it. A server-normalized `<br />`
returning to an editor that serialized `<br/>` therefore grew the body on each
save; paragraph tails could also merge into the next inserted heading.
Keep canonical reconciliation and its concurrent-edit protection. Fix the
controlled input rather than hiding the server's authoritative values.

- `client/components/forms/heavy/components/QuillyEditor.vue` -- convert before
  changing the document, account for Quill's final newline, compare Deltas,
  replace silently, and publish only actual text-change events (including
  intentional API edits). Equivalent server representations preserve selection
  and local undo. Own model echoes are separate from external replacements,
  including an explicit clear of an empty formatted heading. Real clears emit
  `null`; conversion errors propagate without erasing valid content.
- `client/components/forms/heavy/RichTextAreaInput.client.vue` -- remove the
  immediate empty-HTML watcher. Merely mounting a block must not convert its
  stored blank markup to `null` or remove an image-only value.
- `client/components/open/forms/OpenCompleteForm.vue`,
  `client/lib/forms/composables/useFormManager.js` -- forward a narrow,
  per-instance `showHiddenFields` option. It changes visibility only, not
  validation, submission, disabled-input or partial-submission policy.
- `client/pages/admin/forms/[slug].vue` -- retain `READ_ONLY`, but suppress its
  hidden-field reveal in the form preview. Submission inspection keeps the
  existing reveal behavior. Hidden headings stay in the stored definition
  instead of unexpectedly appearing above the visible form.

Coverage includes the real Quill component in Chromium and the actual editor,
save API, canonical response and admin renderer against isolated synthetic
forms. Idle bodies remain byte-for-byte unchanged across multiple autosave
windows; a real edit and clear each settle after their own save. Existing
customer content is not automatically deduplicated or restored: repeated text
can be intentional, and recovery requires a verified source.

### Seam: auto-allowlist 2026-09-10 (api/app)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/app/Integrations/Google/GoogleOAuthClient.php`

Added 2026-09-10 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-09-10 (client/composables)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/composables/useWorkspaceAbilities.js`

Added 2026-09-10 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-09-14 (client/lib,client/test)

Pre-push hook auto-allowlisted 2 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/lib/forms/composables/usePendingSubmission.js`
- `client/test/nuxt/usePendingSubmission.spec.ts`

Added 2026-09-14 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-09-17 (client/lib)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/lib/forms/composables/useFocusedStructure.js`

Added 2026-09-17 via `scripts/allowlist-patch.sh`.

### Seam: Formy email shell

The published Laravel mail components are the only shell both send paths reach
— the templates an operator authors in the database and the system mails under
`resources/views/mail` — so Formy's own typography, colour and layout have to
live in them. These two files are the remainder of that seam; the theme,
layout, message, panel and header were allowlisted when the shell was first
rewritten.

- `button.blade.php` carries a `button-wrap` hook so the CTA can go full-width
  under the mobile breakpoint, and `mso-padding-alt` because Outlook ignores
  padding on an anchor. Upstream has neither, and without them the button is
  either a small target on a phone or the wrong height in Outlook.
- `footer.blade.php` has its `width` attribute moved from 570 to 600 to agree
  with the card. Outlook reads the attribute in preference to the CSS, so a
  disagreement between the two shows up as a footer narrower than the message
  it sits under.

Both are cosmetic and self-contained; an upstream bump can take the incoming
version and re-apply these two edits.

Touched files:

- `api/resources/views/vendor/mail/html/button.blade.php`
- `api/resources/views/vendor/mail/html/footer.blade.php`

Added 2026-09-19 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-09-19 (client/lib)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/lib/quill/quillPatches.js`

Added 2026-09-19 via `scripts/allowlist-patch.sh`.

### Seam: Native OAuth authentication provenance

Route native provider unlink and completed MFA through the reviewed authentication-provenance services. Preserve immutable provider identity and current-actor serialization, and retire prior delegated consent when an enrolled primary identity changes. Non-enrolled ordinary login remains compatible; unavailable namespace configuration does not activate enrollment or a fresh MCP authentication flow.

Touched files:

- `api/app/Http/Controllers/Settings/OAuthProviderController.php`
- `api/app/Models/OAuthProvider.php`
- `api/app/Service/Auth/TwoFactorAuthService.php`

Added 2026-09-21 via `scripts/allowlist-patch.sh`.

### Seam: AI import image cache isolation

Exclude checkout-local Laravel bootstrap caches from Docker build contexts so release images cannot inherit cached host paths or private configuration. This complements the verified qpdf, GD codec and queue-signal runtime changes.

Touched files:

- `.dockerignore`

Added 2026-09-23 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-10-01 (api/app,api/tests)

Pre-push hook auto-allowlisted 2 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `api/app/Service/AI/Prompts/Template/GenerateTemplateMetadataPrompt.php`
- `api/tests/Unit/Jobs/Template/GenerateTemplateJobTest.php`

Added 2026-10-01 via `scripts/allowlist-patch.sh`.

### Seam: account mobile number at sign-up (2026-10-11)

Every new account on the hosted deployment can be asked for a mobile number,
and a WhatsApp welcome follows once one is given. The policy, the consent
registry, the phone normaliser and the welcome lane are Formy-owned files;
these are the upstream ones the account flow runs through.

- `User.php` hides the number and what the account came for from the public
  payload, and stamps every new account in a `creating` hook (the phone-step
  marker `meta.phone_policy` and `signup_intent`) so no sign-in provider has to
  remember to.
- `RegisterController.php` validates `phone` by mode and saves it, with the
  consent its notice grants, inside the registration transaction.
- `UserController.php` adds `POST /user/phone` for the phone step and settings,
  sharing the `GET /user` body; `routes/api.php` registers it with its own
  10-a-minute limiter.
- `UserResource.php` returns `phone`, `phone_display`, `needs_phone` and
  `whatsapp_welcome_preview` to the account owner only.
- `FeatureFlagsController.php` publishes `auth.registration_phone` and
  `auth.whatsapp_welcome`, varying its cache key on both.
- `SettingsKey.php` names the welcome's settings row, `Kernel.php` schedules
  `formy:whatsapp:send-welcomes` every minute, and `EventServiceProvider.php`
  queues the welcome on `UserPhoneAdded`; `routes/api.php` also carries the
  admin-only `/admin/whatsapp-welcome/*` routes.
- `client/middleware/auth.js` sends a signed-in account with `needs_phone` to
  the phone step (`onboarding-phone`) with the page it asked for as `next`,
  except for staff impersonating it, local-actor mode, and a build without the
  step's page. The decision lives in the Formy-owned `lib/auth/phone-gate.js`.
- `client/pages/admin.vue` adds the **וואטסאפ** tab (`/admin/whatsapp`) to the
  admin console.
- `client/components/users/settings/Account.vue` renders the Formy-owned
  `AccountPhone.vue` between the profile and the delete-account sections.
- `client/pages/privacy-policy.vue` adds the `#phone` section (3.6), a row in
  the data table, Meta's WhatsApp Business Platform among the processors and
  the number's retention.
- `client/i18n/lang/en.json` mirrors the Hebrew `admin.backoffice.whatsapp.*`,
  `settings.phone.*` and `whatsapp_welcome.notice.*` keys.

Touched files:

- `api/app/Models/User.php`
- `api/app/Http/Controllers/Auth/RegisterController.php`
- `api/app/Http/Controllers/Auth/UserController.php`
- `api/app/Http/Resources/UserResource.php`
- `api/app/Http/Controllers/Content/FeatureFlagsController.php`
- `api/routes/api.php`
- `api/app/Enums/SettingsKey.php`
- `api/app/Console/Kernel.php`
- `api/app/Providers/EventServiceProvider.php`
- `client/middleware/auth.js`
- `client/pages/admin.vue`
- `client/components/users/settings/Account.vue`
- `client/pages/privacy-policy.vue`
- `client/i18n/lang/en.json`

### Seam: Client address behind the CloudFront site distribution

- `api/config/trustedproxy.php` - adds `edge_proxies` (`FORMY_EDGE_PROXY_CIDRS`) and `edge_secret` (`FORMY_EDGE_PROXY_SECRET`), read by `App\Http\Middleware\TrustProxies` (allowlisted 2026-06-04) to trust exactly one CloudFront hop in `X-Forwarded-For`, and only for requests carrying the site distribution's origin secret from a CloudFront address. Upstream's `proxies` key is unchanged.

Issue #105 put CloudFront in front of the ALB (`infra/terraform/site_cdn.tf`, `infra/README.md` "Site CDN"). Without this, every visitor would resolve to a CloudFront edge for rate limits, ipinfo, reCAPTCHA and signing evidence; trusting CloudFront's ranges without the secret would let anyone's distribution choose the address. Both values are empty unless the distribution exists, which keeps upstream behaviour.

### Seam: respondents are never named; form views keep no IP (2026-10-15)

A public answer arrives with whatever sign-in token the browser holds, because
the dashboard attaches it to every API call. The audit trail took its actor
from that token, so anyone signed in to Formy who answered somebody else's form
was written into that form's submission rows by account id, name and email.
Form views stored a hash of the visitor's IP and sent the IP to ipinfo on every
view, whatever the owner's IP setting. The rule and its reasons are in
`docs/security/respondent-data-privacy.md`.

- `api/app/Jobs/Form/StoreFormSubmissionJob.php` - `handle()` runs a
  respondent's submission (one with no owner actor) inside the Formy-owned
  `RespondentRequest` scope; the body moved unchanged to `process()`. Owner
  writes made through `forOwner()` keep their actor.
- `api/app/Http/Controllers/Forms/PublicFormController.php` - `view()` stores
  no IP. The country is looked up only where `storesRespondentIp()` allows IP
  collection, and a protected questionnaire's view carries no metadata.
- `api/app/Service/Forms/Analytics/UserAgentHelper.php` -
  `getMetadata($withCountry)` adds the country only when asked;
  `getHashedIp()` is gone.
- `api/tests/Feature/Forms/FormViewsTest.php` and
  `api/tests/Unit/Service/Forms/Analytics/UserAgentHelperTest.php` pin the
  three view cases and the metadata without an IP.

`api/tests/Feature/Privacy/AuditTrailRespondentIdentityTest.php` pins the
actor rule, and `scripts/check-privacy-citations.mjs` fails if the code the
privacy document cites stops doing what it says.

### Seam: No upstream telemetry; Horizon for Formy admins only (2026-10-14)

Formy runs without the upstream product's services. Production met every
condition of upstream's telemetry gate (production, `app.self_hosted`, not
opted out), so it reported instance lifecycle and usage events to
`telemetry.opnform.com` every hour and on each tracked event. The infra
`TELEMETRY_ENABLED=false` variable was read by nothing. The reporter is
removed rather than disabled.

- `api/app/Providers/HorizonServiceProvider.php` - the `viewHorizon` gate
  admits Formy admins (`ADMIN_EMAILS`) instead of upstream's hard-coded
  maintainer address, which anyone could register as a Formy account.
- `api/app/Service/Telemetry/SendTelemetryJob.php` - reduced to a no-op drain
  shim with the same public properties, so a job an older task queued during
  the rollout finishes quietly instead of failing on a missing class. Delete it
  after 2026-10-21.
- `api/app/Console/Kernel.php` - no hourly `telemetry:ping`.
- `api/app/Providers/EventServiceProvider.php` - no telemetry subscriber.
- `api/app/helpers.php` - no `telemetry()` helper.
- `api/app/Http/Controllers/Settings/TwoFactorController.php` - enabling 2FA
  no longer reports an event.
- `docker/php-fpm-entrypoint` - the API role no longer runs
  `telemetry:initialize-instance` at boot.
- `docs/configuration/environment-variables.mdx` - the anonymous-telemetry
  section and its opt-out variable are gone.

Deleted upstream files: `api/config/telemetry.php`,
`api/app/Service/Telemetry/TelemetryEvent.php`,
`api/app/Service/Telemetry/TelemetryService.php`,
`api/app/Service/Telemetry/TelemetrySubscriber.php`,
`api/app/Service/Telemetry/OpenPanelClient.php`,
`api/app/Console/Commands/SendTelemetryPing.php`,
`api/app/Console/Commands/InitializeInstance.php` and their tests under
`api/tests/Feature/Telemetry/`, `api/tests/Unit/Service/Telemetry/` and
`api/tests/Feature/Console/InitializeInstanceCommandTest.php`.

The `instance_id` and `instance_created_at` settings rows stay where they
are; nothing reads them. `CompletionFamily::Telemetry` stays in the completion
envelope vocabulary so stored snapshots keep parsing.
`api/tests/Feature/Formy/NoUpstreamTelemetryTest.php` and
`api/tests/Feature/Security/HorizonAccessTest.php` pin both changes.

### Seam: Factory user emails unique across the Postgres suites (2026-10-14)

`UserFactory` appends a random lowercase suffix to the faker email. Faker's `unique()` only remembers values within one test, and the isolated Postgres suites (`api/tests/Postgres`) keep committed users between tests, so a later test could draw a `safeEmail` an earlier one inserted and fail on `users_email_unique`. Same shape and the same safe example domains; no runtime code changes.

Touched files:

- `api/database/factories/UserFactory.php`

Added 2026-10-14 via `scripts/allowlist-patch.sh`.

### Seam: Staff roles need a verified address (2026-10-14)

- `api/app/Models/User.php` - `admin`, `moderator` and `template_editor` still
  come from `ADMIN_EMAILS`, `MODERATOR_EMAILS` and `TEMPLATE_EDITOR_EMAILS`,
  but an address counts only once `email_verified_at` is set. Signing up and
  changing the account address both open a session before the inbox is proven,
  so a listed address nobody had claimed yet was a free staff account
  (backoffice, impersonation, Horizon). Entries are trimmed and lowercased like
  stored addresses and compared strictly: an unset list parses to `['']`, which
  the old loose `in_array` matched against a missing email. Recipient lists
  (moderation, sales and admin alerts, reports) still read the raw config by
  design: sending mail to a listed address grants nothing.
- `docs/configuration/environment-variables.mdx` - the three lists say an
  address must be verified.

`api/tests/Feature/Security/StaffRoleVerificationTest.php` pins it.

### Seam: Integration guides ship in the bundle (2026-10-14)

The `/integrations` section no longer reads the upstream Notion worker
(`notion-forms-worker.notionforms.workers.dev`), a CMS run by the upstream
product whose records describe that product (for example "How to Connect
OpnForm with n8n"). Every guide is a Hebrew article written in this repo.

- `client/pages/integrations/[slug].vue` - renders the bundled article for a
  published slug and answers 404 with `noindex` for any other; heading and SEO
  copy come from `client/data/integrations/meta.he.js` only.
- `client/pages/integrations/index.vue` - the cards come from
  `client/lib/integrations/catalog.js` in a fixed order, with no loading state.
  The FAQ and setup guides now describe the integrations Formy has (no Notion
  integration; Slack takes a channel Webhook URL; real plan names).
- `client/sitemap.js` - integration URLs are `PUBLISHED_INTEGRATION_SLUGS`
  only; the fetch, its retry and the merge with upstream records are gone.
- `client/opnform.config.js` - no `notion.worker` URL.

Deleted upstream file: `client/stores/notion_cms.js` (its 2026-05-14 seam above
is superseded). `client/test/unit/integration-catalog.test.ts` pins the
catalogue and asserts the section makes no network call.

With no Notion content left to render, the renderer goes too:

- `client/package.json` - drops `vue-notion` and `prismjs`, which only it used;
  the lockfile loses them and `vue-notion`'s KaTeX peer chain.
- `client/nuxt.config.ts` - `vue-notion` is no longer transpiled.
- `client/patches/vue-notion+3.0.0.patch` is deleted, and
  `client/test/unit/build-dependency-patches.test.ts` no longer expects it.

Deleted upstream file: `client/components/global/NotionPage.vue` (its
2026-08-06 seam above is superseded), with Formy's block overrides in
`client/components/pages/notion/` and their spec,
`client/test/nuxt/notion-component-resolution.spec.ts`.

### Seam: Formy names in the cookie and agents it sends (2026-10-14)

Upstream identifiers that reached people or other sites now name Formy.

- `api/config/session.php` - the session cookie defaults to `formy_session`
  instead of `OpnForm_session` (`SESSION_COOKIE` still overrides it). Sign-in
  is JWT-based, so the rename signs nobody out; only an integration OAuth
  widget flow in flight during the deploy has to be restarted.
- `api/app/Service/FormImport/Importers/AbstractImporter.php` - imported form
  pages are fetched as `FormyImporter/1.0`.

`api/tests/Feature/Branding/OutboundIdentifiersTest.php` pins both.

### Seam: The embed SDK under Formy file names (2026-10-14)

The embed snippet and the public form page now load the SDK under Formy file
names. The upstream names stay as byte-identical copies, so snippets customers
copied before this change keep working. The `window.opnform` global, the
`opnform:` message prefix and the `opnform_token` cookie stay: customers' code
already depends on them.

- `client/public/widgets/opnform-sdk.js` - its comments and console messages
  name Formy, and the class is `FormySDK`. `client/public/widgets/formy-sdk.js`
  is now the source, and `client/public/widgets/formy-sdk.min.js` and
  `client/public/widgets/opnform-sdk.min.js` are copies of it.
- `client/public/widgets/opnform-local.js` - same for the local stub, copied
  from `client/public/widgets/formy-local.js`.
- `client/public/widgets/iframe.js` - one comment.
- `client/components/pages/forms/show/EmbedCode.vue` - the SDK snippet loads
  `/widgets/formy-sdk.min.js`.
- `client/pages/forms/[slug]/index.vue` - form pages with custom code load
  `/widgets/formy-local.js`.
- `client/lib/sdk/useSdkBridge.js`, `client/lib/sdk/editorEmbedBridge.js` and
  `client/lib/sdk/index.js` - comments and console messages name Formy.
- `docs/embedding/javascript-sdk.mdx` and `docs/embedding/editor-embed.mdx` -
  the Formy URLs.

`client/test/unit/widget-sdk-files.test.ts` keeps the copies identical, checks
every widget file the app loads exists, and fails on an upstream name in any
widget file.

### Seam: Upstream leftovers removed (2026-10-14)

Config and pages that only served upstream's own deployment, and still named
its hosts, are gone.

Deleted upstream files, none of them read or rendered in production:

- `api/config/links.php` - upstream's GitHub, Discord, Twitter, feedback board,
  booking link and helpdesk sitemap. Nothing read it.
- `api/vapor.yml` - upstream's Laravel Vapor deployment (`api.opnform.com`).
  Formy deploys to ECS. Its 2026-07-19 tree-import entry above is superseded.
- `client/pages/industry.vue` - English upstream marketing copy. `/industry`
  already 301s to `/solutions/forms-for-accountants`
  (`client/lib/seo/indexability-contract.js`), so the page never rendered.
  `client/test/unit/site-footer-navigation.test.ts` no longer reads it.
- `client/components/pages/welcome/TemplatesSlider.vue` - only that page used it.

Edited upstream files:

- `api/config/services.php` - drops the `notion` worker (upstream's Notion CMS;
  nothing reads it since the integrations articles became bundled) and the
  `license` endpoints (upstream's self-hosted licence checkout; nothing reads
  them).
- `api/config/mail.php` - an unconfigured install sends as Formy,
  `support@formy.co.il`, not as `NotionForms`, `contact@opnform.com`.
  Production sets both explicitly.
- `api/config/logging.php` - the Slack channel defaults name Formy. Production
  configures no Slack token, so no message is sent either way.

### Seam: The SDK's `formy` global (2026-10-14)

The SDK and the custom-code stub now publish themselves as `window.formy`, and
the integrator docs use that name. `window.opnform` stays as an alias of the
same object, because customers' scripts already call it.

- `client/public/widgets/opnform-sdk.js`, `client/public/widgets/opnform-sdk.min.js`
  and `client/public/widgets/opnform-local.js` - still byte-identical copies of
  `client/public/widgets/formy-sdk.js` and `client/public/widgets/formy-local.js`,
  which set both names. The stub adopts an SDK already present under either
  name.
- `client/lib/sdk/useSdkBridge.js` - reads the SDK from either name and sets
  both, through `getGlobalSdk()` and `setGlobalSdk()`.

`client/test/unit/widget-sdk-files.test.ts` runs both widgets in JSDOM and
checks the two names point at one object.
`client/test/nuxt/sdk-repeater-snapshots.spec.ts` checks the same for the
form page's local SDK, and clears both names between tests.

### Seam: Answers a respondent's own rules hid are not stored (2026-10-15)

The browser keeps what was typed into a question a rule later hid, and sends it. The submit path now drops those answers before it stores the response: `LogicHiddenAnswers` (Formy-new, mirrored by `client/lib/forms/logic-hidden-answers.js`) evaluates each field's own show/hide rule on the answers, with select options read by name and the computed values the respondent saw, and re-evaluates without the dropped answers until nothing more hides. A field hidden with no rule, a field a `set-value` rule writes, a generated id, text blocks, computed totals and payment references are never dropped. Computed totals still count a dropped answer, as the respondent's screen did, and an owner editing a response keeps exactly what they enter. The email already evaluated logic; the PDF now does too, so both list the same answers, and a PDF text block resolves its mentions, escaped.

Touched upstream files:

- `api/app/Jobs/Form/StoreFormSubmissionJob.php` - every respondent write (complete, draft, matched update, edit) drops the hidden answers; totals are computed with them; `publicResultData()` hands them to the redirect step for the totals only.
- `api/app/Service/Forms/FormSubmissionProcessor.php` - `getRedirectData` reads the redirect mention and the conditional ending without the hidden answers.
- `api/app/Service/Forms/FormLogicPropertyResolver.php` - `withSelectOptionNames()` shared with the validator; a field with no `hidden` key is a visible field its rule can hide, as the browser reads it (no rule could hide it before, so the email and the validator disagreed with the screen).
- `api/app/Service/Forms/FormLogicConditionChecker.php` - `conditionsMetWithForm` takes the computed values the caller already has.
- `api/app/Service/Forms/FormSubmissionFormatter.php` - the email's logic reads a select answered with an option id by the option's name, as the validator does.
- `client/lib/forms/composables/useFormManager.js` - the copy posted to the embedding page drops the hidden answers; the request does not.
- `client/components/open/forms/OpenCompleteForm.vue` - the success page and the SDK get the same copy.
- `client/composables/components/useParseMention.js` - `renderMentionFallbacks` moved to `client/lib/forms/mention-text.js`, re-exported.

Pinned by `api/tests/Feature/Forms/LogicHiddenAnswersTest.php` and `client/test/unit/logic-hidden-parity.test.ts`, which share `client/test/fixtures/logic-hidden-parity.json`.

### Seam: automation delivery and PDF failures reach Sentry (2026-10-16)

The monday.com guide (`/integrations/how-to-connect-your-form-with-monday`)
sends every response through the Make card to a Make scenario. Three failures
on that path used to be invisible or indistinguishable in Sentry: every
integration type shared one "Integration failed" issue, a PDF link that could
not be attached was only logged, and a response whose PDF never rendered went
out without it in silence.

- `api/app/Integrations/Handlers/AbstractIntegrationHandler.php` - the failure
  branch of `execute()` calls a new `reportFailure()` hook. Its default is the
  old `Log::error('Integration failed', ...)` line, so every handler that does
  not override it reports exactly as before.
- `api/app/Listeners/Forms/NotifyFormSubmission.php` - `shouldWaitForSubmissionPdf()`
  checks the give-up limit only once it knows the PDF is still missing, and
  reports giving up through `FailOpenReporter` (`pdf.delivered_without_artifact`).
  The wait itself and its limit are unchanged.

Formy-owned: `ExternalAutomationIntegration::reportFailure()` (Make, n8n,
Pabbly, Albato, Activepieces) reports through the new
`App\Service\Observability\AutomationDeliveryReporter`, one Sentry issue per
platform and failure kind (`http_410`, `connection`, ...), with the webhook URL
cut to its host and a warning log instead of the error line, so a failure is
one event, not two. `WebhookPdfPayloadDecorator` reports through
`FailOpenReporter` (`pdf.webhook_attachment`), and `SentryUrlScrubber` redacts
Make webhook tokens from breadcrumbs. Pinned by
`api/tests/Feature/Observability/MondayFlowSentryReportingTest.php` and
`SentryUrlScrubberTest.php`.

### Seam: The formula-engine rule describes Formy's calculated fields (2026-10-16)

- `.cursor/rules/formula-engine.mdc` - the upstream rule described OpnForm's computed-variables engine (`client/lib/formulas`, `api/app/Service/Formulas`, a variables list, IF, CONCAT, SUM), which Formy does not ship. Agents and content written from it claimed functions Formy lacks, and an answer engine repeated them about Formy. The rule now describes Formy's calculated-field engine (`client/lib/forms/computed`, `api/app/Service/Forms/Computed`): the grammar, the nine functions, the caps, the parity tests and how to add a function.

The engine, its tests and the public page (`/features/calculated-fields`) are
Formy-owned. No other upstream rule changes.

### Seam: A public form does not submit natively before it hydrates (2026-10-16)

A public form is server-rendered. Until Vue hydrates it, it is bare HTML: a
`<form>` with no `action`, inputs named by field id, and no submit handler.
Enter in a field, or a press on Send, in that window submitted it natively as
GET `/forms/<slug>?<field id>=<answer>`. That put the answers, or the form's
password, into the address bar, the browser history and the server and CDN
logs, and reloaded the page out of the form. Now the root `<form>` of both
renderers carries `method="dialog"`, so a native submit goes nowhere: outside a
`<dialog>` it closes nothing, and once the page is hydrated `@submit.prevent`
cancels every submit first. Send renders disabled and `aria-busy` until it is
mounted, which also stops Enter's implicit submit. The server render and the
hydrating render agree, so nothing mismatches. Hydration still resets anything
typed before it; that is not addressed here.

Touched upstream files:

- `client/components/open/forms/OpenForm.vue` and
  `client/components/open/forms/OpenFormFocused.vue` - `method="dialog"` on the
  root form.
- `client/components/open/forms/OpenFormButton.vue` - disabled and `aria-busy`
  until mounted. It declares the `disabled` prop its Previous caller already
  passed, so a button its caller disables is not announced as busy.

Pinned by `client/test/unit/public-form-native-submit.test.ts` and
`client/test/nuxt/open-form-button.spec.ts`.
`client/test/e2e/public-form-prehydration-submit.spec.ts` (not in CI) drives it
in a browser with every script held back.

### Seam: Annual report remote signing for representatives (2026-10-17)

Representatives send a client's annual report (דוח שנתי) for remote signing in
one step, under the Israel Tax Authority's remote-signing rules: identification
before the document, the representative's attestation, a read confirmation, a
drawn signature, a server-recorded signing path, a hash-chained event log and
copies for both parties (`docs/features/annual-report-signing.mdx`). Dark
launch: `AnnualReportAccess` admits staff and `ANNUAL_REPORT_SIGNING_USER_IDS`
until `ANNUAL_REPORT_SIGNING_CUSTOMERS_ENABLED` is on. The gate is
configuration, never the feature-flag registry or the plans, so the native
entitlement seal is untouched. Ordinary forms, certificates and evidence are
unchanged: every new key and block appears only for an annual report.

Touched upstream files:

- `api/app/Jobs/Form/StoreFormSubmissionJob.php` - `withAnnualReportEvidence()`
  seals the server-built signing path (`signature_evidence.annual_report`) and
  its identity record into the evidence. Set only by `AnnualReportSigning`,
  never from request input; absent everywhere else. The owner-edit branch also
  refuses a signed annual report (`AnnualReportResponseLock`, rule 2.4.3) as a
  backstop inside the write's transaction.
- `api/app/Http/Requests/AnswerFormRequest.php` - the owner's edit of a signed
  annual report is refused with 423 before validation and logged in the
  request's event log (`AnnualReportResponseLock`); every other form, response
  and edit is unchanged.
- `api/routes/api.php` - the representative routes under
  `open/workspaces/{workspace}/annual-reports`, the client's
  `annual-report-signing/{token}` routes and the signed source link; the public
  `forms` group answers 404 for an annual report's form
  (`SealAnnualReportForms`), which is reachable only through its signing link.
- `api/app/Http/Middleware/DevCorsMiddleware.php` - allows the signer's
  `X-Annual-Report-Access` session header in split-origin development
  (production CORS already allows every header);
  `api/tests/Feature/DevCorsAllowsEveryClientHeaderTest.php` now also reads
  the headers `client/api/*.js` modules pass per call.
- `api/.env.example`, `docs/configuration/environment-variables.mdx` and
  `docs/docs.json` - the switches and the feature page.
- `client/components/layouts/AppSidebar.vue` - a "דוחות שנתיים" entry, shown
  only when the gate answers yes.
- `client/i18n/lang/en.json` - event, actor and signing-path labels.
- `client/nuxt.config.ts` - noindex and no-store route rules for the
  representative pages and the signer's credential page.

The models, migration, services, controllers, mails, renderer limits
(ordinary uploads stay 10 MiB / 30 pages; an annual report may be 25 MiB / 100
pages), the certificate block and the tests are Formy-owned.

### Seam: Privacy policy and terms, October 2026 update (2026-10-18)

The legal pages are brought in line with what Formy already does, and announce
one new use of data. Tomer Gal decided on 2026-10-18 to ship without counsel
review. Every changed text, its reason and its source are in
`docs/legal/drafts-2026-10/README.md`.

In force on publication:
- Paddle, not Stripe, sells the subscriptions, and the billing data described
  is what Formy actually stores.
- Micropay carries the SMS customers send.
- A new §14 describes AI-assistant connections over MCP.
- Terms §4 no longer promises an in-form payment field, and terms §10 names
  integrations that are available.

From 1 December 2026: privacy §15, aggregate statistics, and the customer's
authorisation for them in terms §6, computed only from activity on or after
that day. The notice email goes out at least 30 days ahead.

The dates and the summary items live in the Formy-owned
`client/data/legal/legal-update-2026-10.js`. The Formy-owned
`client/components/pages/legal/LegalUpdateSummary.vue` renders the summary box.

Touched upstream files:

- `client/pages/privacy-policy.vue`. Billing (§3.1, §3.4, §5, data table, FAQ),
  Micropay (§5), the new §14 and §15, retention lines (§7), §4's purpose,
  §3.3's pointers, the summary box, the table of contents and the date.
- `client/pages/terms-conditions.vue`. §4, §6 and §10, the summary box and the
  date.

Pinned by `client/test/unit/legal-update-2026-10.test.ts` and
`client/test/nuxt/legal-pages-update.spec.ts`, plus the existing
`phone-privacy`, `ai-upload-privacy` and `billing-invoice-claims` tests.

### Seam: Dropdown Enter picks the highlighted match (2026-10-18)

Typing in a dropdown's search box and pressing Enter acts on the row the list
highlights. Before, every keystroke cleared the highlight, so Enter after
typing did nothing in a searchable dropdown, and where respondents may add
answers it saved the typed fragment as a new answer while the full option sat
at the top of the list.

- `client/components/forms/core/components/VSelect.vue` - while a search is
  active the best-ranked enabled option is highlighted; where answers may be
  added it must contain the typed text, otherwise the "create" row is the
  target. Local results rank exact, then prefix, word start, contains and
  typo-tolerant matches. The automatic highlight is only Enter's target: the
  first arrow press after typing starts from the top (or, for ArrowUp, the
  bottom) of the list as before, so "type, ArrowDown, Enter" still picks the
  first match. The create row joins arrow-key navigation, is hidden when the
  typed text is already an option, and creates trimmed values. Enter flushes a
  pending search debounce, leaves IME composition alone, and keeps a single
  select's current answer instead of clearing it. The search box points at its
  listbox and active row (`aria-controls`, `aria-autocomplete`,
  `aria-activedescendant`), and the listbox is named after the question
  (`aria-labelledby`, else `aria-label`). A creation-enabled select that is
  not `searchable` now filters as the respondent types, as its placeholder
  says.
- `client/lib/forms/themes/v-select.theme.js` - the search box is transparent
  over its container (the base input style painted it white, hiding the white
  text typed in a dark form), and the create row's text reads in dark mode.
- `client/components/forms/core/SelectInput.vue` (2026-10-24) - declares
  `searchKeys` and forwards it to VSelect. The editor's unavailable-countries
  picker passed English names, codes and dial codes as search keys, but they
  never reached the search box, so `isr` or `us` found nothing.

The matching rules are Formy-owned in `client/lib/forms/select-option-search.js`,
covered by `client/test/unit/select-option-search.test.ts`,
`client/test/nuxt/vselect-interaction.spec.ts` and
`client/test/nuxt/select-input-completion.spec.ts`.

### Seam: Summary totals, breakdowns and viewer time zone (2026-10-18)

The Summary tab now adds number answers up and splits a total by response month or another field, and its date range counts calendar days in the viewer's time zone (an ISO string from toISOString() is the UTC day, which in Israel is still yesterday until 02:00 or 03:00). The summary query key and request gain the browser's IANA zone (tz), and the composable gains a breakdown query (GET form-summary/{form}/fields/{field}/breakdown) keyed under the same ['forms', id, 'summary'] prefix so the existing invalidation refreshes it. Behaviour of the upstream summary and field-values calls is otherwise unchanged.

Touched files:

- `client/composables/query/forms/useFormSummary.js`

Added 2026-10-18 via `scripts/allowlist-patch.sh`.

The same change set edits upstream files that earlier seams already allowlist;
recorded here so the reason travels with them:

- `api/app/Service/Forms/FormSummaryService.php`, `api/app/Http/Controllers/Forms/FormStatsController.php`,
  `api/app/Http/Requests/FormSummaryRequest.php`, `api/routes/api.php` - totals, kinds and decimals on
  `numeric_stats`, calculated fields summarised (an entry in `api/resources/data/forms/blocks_types.json`),
  the breakdown endpoint, and calendar days in the viewer's time zone (`tz`).
- `client/components/open/forms/components/FormSummary.vue`, `client/components/open/forms/components/summary/NumericStatsSummary.vue`,
  `client/components/open/forms/components/summary/SummaryFieldCard.vue` - the total-first readout, the breakdown
  table (Formy-owned `NumericBreakdown.vue`), local default dates and the capped-data note.
- `api/app/Jobs/Form/StoreFormSubmissionJob.php`, `api/app/Service/Forms/FormAutoIncrementSequence.php` - running
  numbers are allocated once per response, formatted per field and never collide with a stored value
  (Formy-owned `api/app/Service/Forms/AutoNumber/`); a value sent for the field is not kept.
- `api/app/Rules/PropertyValidators/TypePropertyValidator.php`, `api/app/Service/Forms/FormCleaner.php`,
  `api/app/Http/Requests/StoreFormRequest.php`, `api/app/Http/Controllers/Forms/FormController.php`,
  `api/app/Models/Forms/Form.php`, `api/resources/lang/en/validation.php` - the prefix and padding keys are validated,
  plan-cleaned with the running number, a new form may start at a chosen number, a duplicate restarts at 1, and the
  counter leaves the public payload.
- `client/components/open/forms/fields/components/FieldOptions.vue`, `client/stores/working_form.js`,
  `client/components/open/forms/components/FormEditor.vue`, `client/api/forms.js`, `client/pages/forms/create/index.vue`,
  `client/pages/forms/create/guest.vue` - the numbering panel, and the first number of an unsaved form carried on create.
- `api/app/Service/AI/Prompts/Form/FormFieldSchemas.php`, `api/app/Service/AI/Prompts/Form/GenerateFormPrompt.php` - the
  generator can set the prefix, padding and first number.

### Seam: Batch fill (מילוי מרוכז) (2026-10-18)

A saved list per form, from which the owner creates one ordinary response per
ticked row. Each response goes through the real submission pipeline, so its
number, PDF, messages and integrations are the ones a respondent's answer
would have produced.

- `api/app/Jobs/Form/StoreFormSubmissionJob.php` - `forBatchFill()`: the owner
  creates a new response with respondent semantics (hidden answers dropped,
  required only where visible), admitted under the run item's lock with the
  plan, eligibility and response cap rechecked; the item is marked created in
  the response's own transaction, and the response carries `meta.batch_fill`
  (run, row, creating user). Record matching is skipped: a row creates.
- `api/app/Listeners/Forms/NotifyFormSubmission.php` - skips the message kinds
  the owner switched off for the run (`deliveryContext.batch_fill.suppress`).
- `api/app/Http/Resources/FormSubmissionResource.php` - exposes the provenance
  nested (`meta.batch_fill`) and flattened (`meta.batch_fill` column) on
  owner-side reads only.
- `api/app/Http/Resources/FormResource.php` - `batch_fill {enabled, eligible,
  has_list}` for the form page's tab, withheld from read-only members.
- `api/app/Http/Requests/FormSubmissionExportRequest.php` - accepts the
  provenance column in exports, and `pdf_names` (`reference` by default, or
  `readable`) for a ZIP of PDFs.
- `api/app/Http/Controllers/Forms/FormSubmissionController.php` and
  `api/app/Jobs/Form/ExportFormSubmissionsJob.php` - carry `pdf_names` to the
  archive writer; a job queued before the field existed names files as before.
  The tab's "download all PDFs" asks for `readable`: files named by running
  number and first short answer (`SubmissionArchiveWriter::readablePdfEntry`),
  while every other export keeps one folder per response id.
- `api/routes/api.php` - the `open/forms/{form}/batch-fill` routes, with their
  own per-action limiters.
- `api/app/Console/Kernel.php` - `formy:batch-fill-sweep` every five minutes
  and `formy:batch-fill-prune` daily.
- `client/pages/forms/[slug]/show.vue` - the "מילוי מרוכז" tab after "תגובות",
  shown on eligible forms and forms that have a list, hidden from read-only
  members.
- `client/composables/components/tables/useTableState.js` and
  `client/components/open/components/ViewSubmissionModal.vue` - the provenance
  column and the "נוצרה במילוי מרוכז על ידי …" line in the response panel.
- `client/i18n/lang/en.json` - the English strings.
- `client/public/llms.txt`, `README.md`, `docs/docs.json` and
  `docs/configuration/environment-variables.mdx` - document the feature, its
  help article and its settings.

Everything else is Formy-owned: `api/app/Services/BatchFill/*`,
`api/app/Jobs/BatchFill/*`, `api/app/Http/Controllers/Forms/BatchFillController.php`,
the models, migration, commands and config, the client page, components,
libraries and composables, the FormChat operation
(`api/app/Service/AI/FormChat/FormChatBatchFillRows.php`), and the tests
(`api/tests/Feature/BatchFill/*`, `api/tests/Feature/Forms/AiChatBatchFillRowsTest.php`,
`client/test/unit/*batch-fill*`). Behaviour: `docs/features/batch-fill.mdx`.

### Seam: AI token usage is logged per provider call (2026-10-17)

Nothing recorded the tokens an AI request used, so what the AI costs - per
form, per page of a scanned document, per plan - could only be estimated. Every
attempt at a provider request now leaves one row in `ai_usage_events`: its
token counts, model, service tier, outcome, latency and cost, and the
completion, account, workspace and plan it was for. No column can hold a
prompt, an answer, a file name or anything read from a file.

Touched upstream files:

- `api/app/Service/OpenAi/GptCompleter.php` - a response middleware nearer the
  wire than the structured-response guard reads `usage`, `model`,
  `service_tier`, `id` and `x-request-id` (so a refused answer, which is
  billed, is still counted); each attempt is handed to `AiUsageMeter` from a
  `finally`, and one that neither answered nor failed - the losing leg of a
  hedged Studio call, its fiber unwound once the other answered - as
  `cancelled`; streamed calls ask for `stream_options.include_usage`;
  `setPurpose()` names the call. Nothing a call returns or throws changes.
- `api/app/Service/AI/Prompts/Prompt.php` - `initialize()` names the call by
  the prompt class.
- `api/app/Service/AI/Prompts/Form/GenerateFormPrompt.php` - notes how many
  pages, slices and stretches of text the reading plan sends.
- `api/app/Jobs/Form/GenerateAiForm.php` and
  `api/app/Jobs/Form/GenerateAiFormFields.php` - the `MetersAiUsage` job
  middleware, which attributes the job's calls to its completion.
- `api/app/Models/Forms/AI/AiFormCompletion.php` - `started_at` and
  `finished_at`, stamped on the status change, for queue and processing time.
- `api/app/Providers/AppServiceProvider.php` - `AiUsageMeter` as a scoped
  instance, so a queue worker starts every job without the last one's
  attribution; and the listeners that write the rows it keeps from calls made
  inside a `ConcurrentRequests` fiber when a queued job, a request or a
  command ends - a job its timeout stops, from the worker's timeout handler
  (`JobTimedOut`, or `JobFailed` for its timeout), wherever it was - and keep
  each with the transaction it was recorded in (a rollback discards it, as it
  would a row written there).
- `api/app/Console/Kernel.php` - `formy:ai-usage-prune` nightly, under the
  watchdog.
- `api/routes/api.php` - `GET admin/analytics/ai-usage`.
- `api/.env.example`, `docs/configuration/environment-variables.mdx` and
  `README.md` - `AI_USAGE_LOGGING`, `AI_USAGE_RETENTION_DAYS`,
  `AI_USAGE_REPORT_TIMEZONE` and the report.

Formy-owned: the table and its migration, `App\Service\AI\Usage\*` (meter,
attribution, pricing, report), `config/ai_usage.php` (prices from OpenAI's
pricing page, read 2026-10-17; unlisted models stay unpriced),
`formy:ai-usage-report`, `formy:ai-usage-prune`, the same middleware on the
Formy-owned AI jobs, and the labels on `AiProviderProbe`,
`StudioCompleterFactory` and `OpenAiReviewModel` (`proposal_review.<stage>`). Pinned by
`api/tests/Feature/AI/AiUsageMeteringTest.php`,
`api/tests/Feature/AI/AiUsageHedgedCallsTest.php` (each hedged leg one row,
no database work inside a race, the winner never waiting on the log) and
`api/tests/Feature/AI/AiUsageReportTest.php`.

### Seam: A pretend Cardcom in Codex worktrees (2026-10-20)

`CODEX_CARDCOM_FAKE=1` makes `scripts/codex-worktree-up.sh` start
`scripts/cardcom-fake.mjs`, a dependency-free Node server that answers
`LowProfile/Create` and `LowProfile/GetLpResult` from the recorded responses in
`api/tests/Fixtures/Cardcom/` and serves a Hebrew payment page with pay,
decline and cancel buttons. `client/test/e2e/payments-cardcom.spec.ts` uses it
to run the whole fill, pay and return flow without a Cardcom terminal. Without
the flag nothing changes: the fake does not start and payments stay off in the
worktree's `.env.codex`. The fake is a separate process rather than app routes,
so a production build has nothing to switch off.

- `scripts/codex-worktree-lib.sh` - the fake's port (38000 plus the checkout
  hash), screen name and URL; `codex_cardcom_fake_enabled`; and, in
  `.env.codex`, `CARDCOM_PAYMENTS_ENABLED`, `CARDCOM_WORKSPACE_ALLOWLIST=1`
  (the seeded workspace), `CARDCOM_BASE_URL` pointed at the fake and
  `CARDCOM_WEBHOOK_BASE_URL` at the worktree's API, which serves its routes
  without the `/api` prefix.
- `scripts/codex-worktree-up.sh` - starts the fake before the API, and restarts
  a running API when the flag changes, because the API reads `.env.codex` only
  when it starts (the mode it started in is stamped in `api.cardcom`).
- `scripts/codex-worktree-down.sh` - stops the fake and removes the stamp.
- `scripts/codex-worktree-test-e2e.sh` - passes the fake's URL to Playwright as
  `PLAYWRIGHT_CARDCOM_FAKE_URL`; the payments spec skips without it.

### Seam: auto-allowlist 2026-10-21 (client/api)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/api/workspace.js`

Added 2026-10-21 via `scripts/allowlist-patch.sh`.

### Seam: the /api route middleware stops redirecting to itself (2026-10-23)

client/middleware/api-redirect.global.js sent every path starting with the text "/api" to apiBase with "/api" cut off. On formy.co.il apiBase is the site's own /api, so /api-reference/openapi.yaml, /api and /apidocs answered a 301 to themselves forever. It now asks client/lib/api-redirect.js, which only treats the /api path segment as an API call and never redirects to the URL the request already has, so on formy.co.il those paths get the site's 404 page; development keeps sending /api/... to the API origin. client/test/unit/api-redirect.test.ts pins both.

Touched files:

- `client/middleware/api-redirect.global.js`

Added 2026-10-23 via `scripts/allowlist-patch.sh`.

### Seam: a changed browser view refuses the request, never ends the session (2026-10-25)

The API binds a session to the browser it began in (the JWT `ua` fingerprint) and refuses a request from a changed view (a phone showing the desktop site, a tablet switching views, a browser's device emulation) with a 401 that does not revoke the token. The client took every 401 for an ended session and deleted the shared `opnform_token` cookie, which signed every tab out, 2FA included. With the API's `code: "invalid_origin_user_agent"` on that 401, the client keeps the token, the user and the cache, and only that tab refuses the token: it stops sending it, so its requests go out without it (a public form still submits) while every other tab keeps the session. That tab is asked to sign in again, or to switch back and try again («ניסיון נוסף» tries the token once more and lifts the refusal when it works). A 401 for a request that left without the token, or for a token since replaced, ends nothing; any other 401 ends the session as before. The rules are in `client/lib/auth/browser-changed.js` (Formy-owned) with `client/composables/useRefusedToken.js` and `client/composables/useUnauthorizedReason.js`; specs `test/unit/auth-browser-changed.test.ts`, `test/nuxt/auth-browser-changed-{api,flow}.spec.ts` and `test/nuxt/quick-login-modal.spec.ts`.

Touched files:

- `client/composables/useOpnApi.js` - requests leave without a token this tab refuses; the 401 interceptor sends a changed browser view to `handleBrowserChanged()`, ignores a 401 for a token since replaced or for a request that left without it while no longer refused, and sends the rest to `handleTokenExpiry()`; `opnFetch` sends a public respondent's request the API refused for this view (a form's answer, uploads, signer verification, payment; never the form itself, which differs for its owner, a form's view, the audit trail or anything that needs the session) once more without the token, once.
- `client/composables/useAuthFlow.js` - `handleBrowserChanged(refusedToken)` refuses that token in this tab and opens the quick sign-in without clearing it; `handleTokenExpiry()` records its reason and lifts any refusal.
- `client/middleware/01.check-auth.global.js` - the client bootstrap's 401 clears the session only for a request that carried the token, for a token still current, and not for a changed browser view.
- `client/components/pages/auth/components/QuickRegister.vue` - the changed-view words and «ניסיון נוסף»; it closes on a new token as well as on signing in, since a kept session never stops being signed in; its sign-out ends a kept session without the API.
- `client/components/open/forms/components/FormEditor.vue` - the save a 401 held is replayed on signing in again and also on a new or usable-again token while signed in (`signedInAgain()`), since a kept session never stops being signed in.
- `client/i18n/lang/he.json`, `client/i18n/lang/en.json` - `auth.quick.browser_changed_title`, `auth.quick.browser_changed_body`, `auth.quick.try_again`.

### Seam: the no-signup converter's backend, closed (2026-10-17)

The converter that turns one PDF, JPG or PNG into a form without an account,
behind `GuestAiAvailability`, which stays closed (`CAPABILITY_HANDOFF_READY =
false`) until the ownership handoff ships and the go-live is approved. Guests
read a result with an opaque, hashed capability token, never by IP; the
authoring routes stop reading completions by IP too.

Touched upstream files:

- `api/app/Models/Forms/AI/AiFormCompletion.php` - `isReadableBy()` is identity
  only (no IP branch; every current writer sets `user_id`, and local actor
  mode always resolves a user); a `guest` flag that queues
  `GenerateGuestAiForm` on `ai-guest` and is never charged; `guestSession()`.
- `api/app/Http/Controllers/Forms/AiFormController.php` - `show()` reads by
  identity alone.
- `api/app/Jobs/Form/GenerateAiForm.php` - `holdAttachments()`,
  `releaseAttachments()` and `returnAttachmentsAfterFailure()` hooks around
  the unchanged retention behaviour, so the guest job can keep nothing.
- `api/routes/api.php` - `forms/ai-guest/{status,generate,completion}` outside
  the authoring group, and `admin/guest-ai` (show, pause, resume).
- `api/app/Providers/RouteServiceProvider.php` - the burst and polling
  limiters, keyed by a hashed IP.
- `api/app/Enums/SettingsKey.php` - `GUEST_AI_PAUSE`, the off switch.
- `api/app/Console/Kernel.php` - `formy:guest-ai-maintain` every five minutes.
- `api/.env.example`, `docs/configuration/environment-variables.mdx` and
  `README.md` - the `FORMY_GUEST_AI_*` limits and the switch.

Formy-owned: `App\Service\AI\Guest\*`, `GuestAiAvailability`,
`GuestAiFormController`, `EnsureGuestAiAvailable`, `GuestAiGenerateRequest`,
`GenerateGuestAiForm`, `GuestAiConcurrency`, `AiGuestSession` and its
migration, `formy:guest-ai` and `formy:guest-ai-maintain`, the admin
`GuestAiController`, `SentryUrlScrubber` redacting the capability and device
headers, and the `guest_ai` messages. Pinned by
`api/tests/Feature/AI/GuestAiConverterTest.php` and
`api/tests/Feature/AI/GuestAiJobTest.php`.

### Seam: the no-signup converter's handoff and widget, closed (2026-10-17)

A guest's converted form moves into the account they sign up or log in with,
and `/features/paper-form-to-digital` gets the converter widget - rendered only
while `guest_ai.enabled`, which stays false until the go-live (the code gate
`CAPABILITY_HANDOFF_READY` is untouched here).

Touched upstream files:

- `api/routes/api.php` - `POST forms/ai-guest/claim`, the one guest route
  behind `resolve.actor` + `auth.multi`.
- `client/api/forms.js` - `aiGuest.{status,generate,get,claim}`, the capability
  in a header, never a URL.
- `api/app/Http/Middleware/DevCorsMiddleware.php` - allows the converter's
  `X-Formy-Guest-Device` and `X-Formy-Guest-Capability` headers in
  split-origin development (production CORS already allows every header).
- `client/pages/forms/create/index.vue` - `?from=guest-ai` claims the stored
  capability once and opens the result through the same review/editor path as
  a form generated in the account; any failure falls back to the create
  screen with a toast.
- `README.md` and `docs/configuration/environment-variables.mdx` - the claim.

Formy-owned: `GuestAiClaims` (idempotent, once per capability, its own
60-minute window, never charged, the hashed IP dropped on claim),
`client/lib/forms/guest-ai-capability.js` (sessionStorage token, localStorage
device id), `useGuestAiConverter`, `GuestAiConverter.vue` (labelled controls,
first-invalid focus, live status, alerts, a CAPTCHA alternative, read-only
preview), the page's flag-driven section, FAQ and limits line,
`post-auth-destination.js` taking a new account to the claim, `createFlow.js`
`GUEST_AI`, and the brief
`docs/seo/briefs/paper-form-to-digital/_batch-2026-10-17-guest-converter.md`.
Pinned by `api/tests/Feature/AI/GuestAiClaimTest.php`,
`client/test/unit/guest-ai-converter.test.ts`,
`client/test/nuxt/guest-ai-converter.spec.ts` and the paper-form page tests.

### Seam: the no-signup converter's accessibility fixes (2026-10-24)

The converter's browser audit (`client/test/e2e/guest-ai-converter-a11y.spec.ts`,
WCAG 2.1 A/AA and IS 5568) found three defects, fixed in the widget:

- focus fell to the page when the form gave way to the upload status, and when
  a submit found the converter paused (2.4.3): the status and the pause notice
  now take focus;
- the region focused for a missing CAPTCHA had no role or name (4.1.2, 3.3.1):
  it is a group named «בדיקת האימות», described by the error and the way
  around the CAPTCHA;
- Google's 304 px reCAPTCHA made the converter's card 346 px wide at 320 px
  (1.4.10): the converter asks for the widget size that fits.
- The widget's four white-text buttons sat on `.bg-brand-gradient`, where white
  falls to 3.6:1 mid-button and 2.4:1 at the cyan end (1.4.3; axe cannot rate
  a gradient, so this was measured from the tokens): they use
  `.bg-brand-gradient-strong` (5.17:1 or more), lightened on hover by 5%
  rather than 10% (4.76:1 rather than 4.43:1).

Then, from the audit's report: the read-only preview showed the form's own
send button, enabled, under a note saying nothing can be sent from it. The
converter's preview now draws it switched off (`disabled`, `type="button"`),
described by a line saying why and by the note.

Touched upstream files:

- `client/components/open/forms/OpenCompleteForm.vue` - passes a caller's
  `submit-btn` slot through to the renderer, as it does `before-submit` and
  `after-submit`. Without the slot, the renderer's own button stays, so every
  other read-only form is unchanged.
- `client/components/forms/heavy/components/RecaptchaV2.vue` - a `size` prop:
  `normal`, the default every form keeps; `compact`; or `auto`, the compact
  widget wherever the normal one does not fit, an unsolved widget drawn again
  when a zoom or a rotation changes that. Each widget is drawn into an element
  of its own, so it can be drawn again.
- `client/components/forms/heavy/components/CaptchaInput.vue` - passes `size`
  to the reCAPTCHA widget.

Formy-owned: `client/lib/forms/captcha-size.js`, and the widget's focus
targets and CAPTCHA group in `GuestAiConverter.vue`. Pinned by
`client/test/unit/captcha-size.test.ts` and
`client/test/nuxt/guest-ai-converter.spec.ts`.

### Seam: planned maintenance copy in every locale (2026-10-30)

A re-seal's load balancer answers formy.co.il/api/* with 503 {"code":"maintenance"} while it drains the API. The public form page and the send say "Formy is being updated" in the visitor's language, so forms.maintenance.* is added to every locale; ar.json is the one locale file not already listed here.

Touched files:

- `client/i18n/lang/ar.json`

Added 2026-10-30 via `scripts/allowlist-patch.sh`.

### Seam: RTL field direction (2026-11-01)

An LTR dir on the import URL field, so a pasted URL keeps its order in the RTL dashboard.

Touched files:

- `client/components/forms/import/FormImportUrlInput.vue`

Added 2026-11-01 via `scripts/allowlist-patch.sh`.

### Seam: the new-account email limit guards strangers, not the owner (2026-11-02)

Upstream's anti-phishing limit (`EmailIntegration::riskLimitReached`) held back
every email notification of a workspace whose owners all signed up in the last
three days once it passed 120 submissions, whoever the email was for. Form 674
(2 Nov 2026), a new account's student survey, lost its owner's own "new
response" emails to it, with an error log, a Sentry issue and a Slack line for
each submission.

The limit now applies only when the resolved recipients include an address
taken from an answer, or any address that is not the verified email of a
current workspace member; a send to the account's own people goes out. A
held-back run still records the same `error` event the owner sees, but is
reported as a warning plus one admin alert per workspace (`email.risk_limit`,
folded for 24 hours by `AdminAlertService`) instead of an error per submission.

Touched file: `api/app/Integrations/Handlers/EmailIntegration.php` (already
allowlisted). Formy-owned: `EmailRiskLimitReached`, `AdminAlert::TYPE_EMAIL_RISK_LIMIT`
and its label on `/admin/alerts`. Covered by
`api/tests/Feature/Integrations/Email/EmailRiskLimitTest.php`.

An admin who has reviewed a new account can lift the limit early, and take it
back, from the user's record in the admin console (`PUT
admin/users/{user}/email-risk-exemption`, audited on every toggle). The marker
lives in the account's `meta` (`EmailRiskExemption`), not in the feature-flag
registry, because flags feed the native entitlement seal and adding one would
need a re-seal. Added 2026-11-02.

### Seam: the template family's main content is its own (2026-11-02)

The seo-booster audit of 2026-11-02 found the same custom-build contact form,
templates call to action and site footer inside `<main>` on all 342
`/templates` pages, and hub sections that said the same thing on every hub
(`docs/seo/decision-log/2026-11-02-seo-booster-policy-fixes.md`).

- `client/pages/templates/index.vue`, `client/pages/templates/[slug].vue`,
  `client/pages/templates/types/[slug].vue` and
  `client/pages/templates/industries/[slug].vue` - use the Formy-owned
  `layouts/templates.vue`, own their `<main id="main">` and render
  `TemplatePageFooter` after it; the hubs show the hero's copy only when it was
  written for that hub. A comment in `index.vue` no longer contains a literal
  script tag, which stopped Nuxt reading its `definePageMeta`.
- `client/components/pages/templates/TemplatesList.vue` - the type and
  industry directories are `<nav>` landmarks listing the hubs in the sitemap.
- `client/composables/data/useTemplateMeta.js` - marks the fallback hub copy
  (`generic_meta_description`, `generic_description`).
- `client/nuxt.config.ts` - `noindex, follow` route rules for the 26 hubs
  added to `PRUNED_TEMPLATE_TYPE_SLUGS` and `PRUNED_TEMPLATE_INDUSTRY_SLUGS`.
- `client/pages/pricing.vue` - a comment only: the plan cards state both
  billing cycles' prices, so the offers JSON-LD restates what the page shows
  (Formy-owned `components/pricing/Tiers.vue` and `lib/seo/pricing-offers.js`).
- `client/pages/templates/index.vue` - the hero says the catalog's exact size,
  not "more than" it.

Formy-owned: `layouts/templates.vue`, `TemplateCategorySeoContent.vue`,
`TemplatePageFooter.vue`, `SiteFooter.vue` (the operator link is
`rel="nofollow noopener"`), the contract and its tests
(`single-main-landmark-guard.test.ts`, `indexability-contract.test.ts`).

### Seam: no guillemets in copy (2026-11-03)

Tomer's house rule: no guillemets anywhere. The seo-booster check
`guillemets-in-copy` found them on 16 public pages. Quotation marks became
straight double quotes; menu and step separators became words or " > ".

- `client/pages/templates/index.vue` - the angle-quote glyph after links is
  the existing `LandingIcon` arrow (decorative, `aria-hidden`).
- `client/i18n/lang/en.json` - the CSV import error names "Save as" in words.
- `client/lib/forms/FormLogicConditionChecker.js` - one comment only; no logic
  changed.

Formy-owned: the feature pages, `refund-policy.vue`,
`components/tools/VatCalculator.vue` and `SignatureVerifier.vue`,
`data/seo/capability-directory.js`, `lib/billing/plan-presentation.js`,
`components/global/CookieConsentBanner.vue` (comments), `he.json`, and their
tests. The Document Studio internals keep theirs: there they can be template
syntax.

### Seam: OAuth tests carry the browser-binding cookie (FORMY-SEC-2, 2026-11-06)

FORMY-SEC-2 binds an OAuth state to the browser that started the flow: the redirect sets an encrypted cookie that the callback must present. The shared OAuth test helper's createOAuthContext() now creates the matching binding, so every OAuth flow test exercises the callback the way a real browser would.

Touched files:

- `api/tests/TestHelpers/OAuthTestHelpers.php`

Added 2026-11-06 via `scripts/allowlist-patch.sh`.

### Seam: a failed Slack post is reported by its kind (2026-11-28)

`SlackLogHandler::write()` wrote the client exception's message to `error_log()`, outside the log formatter. An HTTP client's message names the URL it called, and a Slack webhook URL is the credential. It now writes the exception's class, with the HTTP status or Slack's error code when there is one (`describeFailure()`). Covered by `api/tests/Feature/Observability/SlackLogFailureTest.php`.

Touched files:

- `api/app/Logging/SlackLogHandler.php`

Added 2026-11-28 via `scripts/allowlist-patch.sh`.

### Seam: client API path segments go through pathSegment (2026-11-28)

Every value interpolated into a client API request path is built with `pathSegment()` (`client/lib/api/path-segment.js`), which refuses '', '.', '..' and '/' and encodes the rest, so a route parameter can never re-target a request that carries the session bearer. The exported API objects are wrapped in `rejectingThrows()`, so a refused segment is a rejected promise. The ESLint rule `formy/api-path-segment` (`client/eslint-rules/api-path-segment.cjs`) enforces it. In `client/api/tokens.js` the token id segment changes and the object is wrapped.

Touched files:

- `client/api/tokens.js`

Added 2026-11-28 via `scripts/allowlist-patch.sh`.

### Seam: API token creation re-auth (2026-12-09)

Creating a personal access token now asks for the current password (security hardening, pass 3 MEDIUM-4). The upstream token permission tests send it so they keep testing ability scopes.

Touched files:

- `api/tests/Feature/TokenPermissionsTest.php`

Added 2026-12-09 via `scripts/allowlist-patch.sh`.

### Seam: auto-allowlist 2026-12-09 (client/test)

Pre-push hook auto-allowlisted 1 upstream file(s) edited as part of the in-flight push. Review the diff against the upstream pin and replace this entry with a curated seam title + rationale if these edits belong to a named seam.

Touched files:

- `client/test/unit/public-page-dark-mode.test.ts`

Added 2026-12-09 via `scripts/allowlist-patch.sh`.
