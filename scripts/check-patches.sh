#!/usr/bin/env bash
#
# CI guard: fail if Formy has modified any upstream-pinned file outside the
# allowlist declared in PATCHES.md.
#
# Mechanism: diff current HEAD's tracked files against the upstream tree at
# the SHA declared in UPSTREAM.md. Any file present at the pin that differs in HEAD must be on
# the allowlist. Files absent at the pin (Formy-new files) are always
# allowed.
#
# Exits 0 if clean, non-zero if any unauthorized edit is detected, and non-zero
# (2) when it cannot compare at all: the pin is not a commit in this repository
# (a fresh clone has no upstream objects; fetch upstream) or the diff fails.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

# Override via env to validate against a different ref while preparing a bump.
PINNED_COMMIT="$(sed -nE 's/^- Pinned commit: `([0-9a-f]{40})`/\1/p' UPSTREAM.md | head -n1)"
if [ -z "$PINNED_COMMIT" ]; then
  echo "check-patches: FAIL — could not parse the pinned commit from UPSTREAM.md." >&2
  exit 1
fi
UPSTREAM_TAG="${UPSTREAM_TAG:-$PINNED_COMMIT}"

# Allowlist: edits to these upstream files are permitted. Keep in sync with PATCHES.md.
ALLOWLIST=(
  # Phase 0 — root README is Formy-owned; upstream's is preserved verbatim as README.opnform.md
  "README.md"
  ".gitattributes"
  ".dockerignore"
  "amplify.yml"

  # Phase 0 — seeders
  "api/database/seeders/DatabaseSeeder.php"

  # Phase 0 — dev compose uses env-driven host ports to avoid collisions
  "docker-compose.dev.yml"
  # OpnForm parity hardening — health checks target the configured database.
  "docker-compose.yml"

  # Phase 1 — BE actor swap (empty today; populate as Phase 1 lands)
  "api/routes/api.php"
  "api/app/Http/Kernel.php"
  "api/app/Http/Middleware/AuthenticateWithJwtOrSanctum.php"
  "api/app/Http/Middleware/ResolveActor.php"
  "api/app/Providers/AppServiceProvider.php"
  "api/app/Http/Controllers/Forms/FormController.php"
  "api/app/Http/Controllers/WorkspaceController.php"
  "api/app/Http/Controllers/Auth/UserController.php"
  "api/app/Http/Resources/FormResource.php"
  "api/app/Http/Resources/WorkspaceResource.php"

  # Phase 1 — FE auth shim
  "client/middleware/auth.js"
  "client/middleware/guest.js"
  "client/middleware/setup-redirect.global.js"
  "client/middleware/01.check-auth.global.js"
  "client/composables/useAuthFlow.js"
  "client/composables/useOpnApi.js"
  "client/runtimeConfig.js"
  "client/.env.example"

  # Phase 2 — additional routing scope narrowing

  # Phase 1/2 — legacy MVP compatibility unwind (BE)
  "api/app/Http/Controllers/Content/FeatureFlagsController.php"
  "api/app/Providers/RouteServiceProvider.php"
  # Phase 1/2 + parity unwind regression coverage: canonical cache key,
  # dashboard_full_mode suffix handling, and legacy mvp_mode compatibility bit.
  "api/tests/Feature/FeatureFlagsControllerTest.php"

  # Phase 0 — storage scaffolding (mode-only changes + refreshed disposable-domains data)
  "api/artisan"
  "api/storage/app/.gitignore"
  "api/storage/app/public/.gitignore"
  "api/storage/framework/.gitignore"
  "api/storage/framework/cache/.gitignore"
  "api/storage/framework/cache/data/.gitignore"
  "api/storage/framework/sessions/.gitignore"
  "api/storage/framework/testing/.gitignore"
  "api/storage/framework/views/.gitignore"
  "api/storage/logs/.gitignore"
  "api/storage/framework/disposable_domains.json"

  # Phase 3 — i18n / RTL foundation (config & runtime)
  "client/nuxt.config.ts"
  "client/package-lock.json"
  "client/test/nuxt/setup.ts"

  # Phase 3 — i18n / RTL foundation (styling)
  "client/css/app.css"
  "client/css/fonts.css"
  "client/lib/utils.js"

  # Phase 3 — i18n / RTL foundation (layout shell)
  "client/app.vue"
  "client/layouts/dashboard.vue"
  "client/components/layouts/BaseSidebar.vue"
  "client/components/layouts/AppSidebar.vue"
  "client/components/layouts/FormSidebar.vue"

  # Phase 3 — i18n / RTL foundation (editor shell; superset of Phase 5)
  "client/components/global/ResizeHandle.vue"
  "client/composables/components/useResizable.js"
  "client/components/open/editors/EditorRightSidebar.vue"
  "client/components/open/forms/components/FormEditor.vue"
  "client/components/open/forms/components/FormEditorNavbar.vue"
  "client/components/open/forms/components/FormFieldsEditor.vue"
  "client/components/open/forms/components/form-components/FormEditorPreview.vue"

  # Phase 3 — Hebrew copy / locale formatting on MVP surfaces
  "client/components/forms/heavy/RichTextAreaInput.client.vue"
  "client/components/open/forms/OpenCompleteForm.vue"
  "client/composables/forms/initForm.js"
  "client/components/pages/admin/BlockUser.vue"
  "client/components/pages/forms/show/ExtraMenu.vue"
  "client/pages/home.vue"

  # Phase 3 — Hebrew copy / RTL on additional editor + share + form surfaces
  "client/components/open/editors/EditorOptionsPanel.vue"
  "client/components/open/editors/FontCard.vue"
  "client/components/open/forms/components/AIFormLoadingMessages.vue"
  "client/components/open/forms/components/AdvancedFormUrlSettings.vue"
  "client/components/open/forms/components/CopyContent.vue"
  "client/components/open/forms/components/FirstSubmissionModal.vue"
  "client/components/open/forms/components/FormEditorSkeleton.vue"
  "client/components/open/forms/components/FormWorkspaceModal.vue"
  "client/components/open/forms/components/form-components/AddFormBlock.vue"
  "client/components/open/forms/components/form-components/FormCustomSeo.vue"
  "client/components/open/forms/components/form-components/FormSubmissionSettings.vue"
  "client/components/open/forms/components/form-logic-components/GroupControlSlot.vue"
  "client/components/open/forms/components/media/ImageWithSettings.vue"
  "client/pages/forms/[slug]/show.vue"

  # Phase 4 — dashboard
  "client/components/pages/home/FormCard.vue"
  "api/app/Models/Forms/Form.php"
  "api/app/Http/Resources/FormListResource.php"
  "client/api/forms.js"
  "client/composables/query/forms/useForms.js"
  # Phase 4 — dashboard (upstream `useFormsList` extended with server-side
  # search + status filters + Hebrew-parity dashboard query-key shape).
  "client/composables/query/forms/useFormsList.js"
  # Phase 4 — sidebar nav Hebrew-parity rewire (sectioned nav powering
  # AppSidebar + dashboard chrome).
  "client/composables/components/useSharedNavigation.js"
  # Phase 4 — dashboard chrome i18n + RTL sweep (workspace dropdown, upgrade
  # banner copy + logical properties).
  "client/components/dashboard/UpgradeBanner.vue"
  "client/components/dashboard/WorkspaceDropdown.vue"

  # Phase 5 — editor (additional)
  "client/pages/forms/[slug]/edit.vue"
  "client/pages/forms/create/index.vue"
  "client/components/open/forms/components/form-components/FormSettingsModal.vue"
  "client/components/open/forms/fields/FormFieldEdit.vue"
  "client/stores/working_form.js"

  # Phase 5 — editor i18n + RTL sweeps on upstream settings/logic panels
  # (Hebrew strings routed through shared i18n keys + logical Tailwind props).
  "client/components/open/forms/FormExportModal.vue"
  "client/components/open/forms/components/CustomFieldValidation.vue"
  "client/components/open/forms/components/form-components/FormCustomCode.vue"
  "client/components/open/forms/components/form-components/FormCustomization.vue"
  "client/components/open/forms/components/form-components/FormInformation.vue"
  "client/components/open/forms/components/form-components/FormSecurityAccess.vue"
  "client/components/open/forms/components/form-logic-components/FormBlockLogicEditor.vue"
  "client/components/open/forms/fields/components/FieldOptions.vue"

  # Phase 5 — create flow parity
  "client/pages/forms/create/guest.vue"
  "client/components/pages/forms/create/CreateFormBaseModal.vue"
  "client/components/open/forms/components/form-components/PresentationStyleSwitch.vue"

  # Phase 5 — feature-flag reactivity (sibling reactive read; Unsplash gating)
  "client/composables/useFeatureFlag.js"
  "client/composables/query/useContent.js"
  "client/components/forms/heavy/components/UnsplashImages.vue"

  # Phase 5 wave 2 — non-MVP RTL parity normalization + reactive flag refs
  "client/pages/setup.vue"
  "client/pages/templates/[slug].vue"
  "client/components/pages/pricing/SubscriptionModal.vue"
  "client/components/global/NavigationList.vue"
  "client/composables/query/useOAuth.js"

  # Parity hardening — replace non-reactive `computed(() => useFeatureFlag(...))`
  # with `useFeatureFlagRef(...)` so flag-driven UI reacts to invalidateFlags()
  # without remount across navbar/sidebar/footer/auth/integration surfaces.
  "client/components/global/Navbar.vue"
  "client/components/global/YearlyUpgradeModal.vue"
  "client/components/open/integrations/EmailIntegration.vue"
  "client/components/pages/OpenFormFooter.vue"
  "client/components/pages/auth/components/LoginForm.vue"
  "client/components/provider/widget/TelegramWidget.vue"
  "client/components/vendor/GoogleOneTap.vue"
  "client/components/workspaces/settings/Oidc.vue"
  "client/components/workspaces/settings/sso/Oidc.vue"

  # Phase 5b — workspace creation on MVP (single-seat local actor bypass of
  # the free-tier cap in the policy).
  "api/app/Policies/WorkspacePolicy.php"

  # Phase 5c — account + workspace settings modals: Hebrew i18n sweep so the
  # modals opened from UserDropdown/WorkspaceDropdown render in Hebrew/RTL.
  "client/components/users/settings/Modal.vue"
  "client/components/workspaces/settings/Modal.vue"

  # Phase 5d — trash composable barrel exports (useTrashedForms and
  # restore/force-delete mutations used by pages/trash.vue).
  "client/composables/index.js"

  # Phase 0 — dev CORS hardening: reflect trusted Origin instead of a fixed
  # http://localhost:3000 so the Hebrew dev client on alternate ports can
  # exchange credentialed requests with the API.
  "api/app/Http/Middleware/DevCorsMiddleware.php"
  "api/config/app.php"

  # Phase 7 — hardening + compliance
  "client/components/dashboard/UserDropdown.vue"
  "client/error.vue"
  "client/i18n/lang/he.json"
  "client/i18n/lang/en.json"
  "docs/deployment/docker.mdx"
  "docs/docs.json"

  # Phase 8 — homepage LP
  "client/pages/index.vue"

  # Phase 3 follow-up — i18n accessibility labels on upstream form inputs
  # (aria-label / placeholder strings routed through the shared i18n
  # namespace so Hebrew-first UX extends to heavy inputs).
  "client/components/forms/heavy/BarcodeInput.vue"
  "client/components/forms/heavy/DateInput.vue"
  "client/components/forms/heavy/FileInput.vue"
  "client/components/forms/heavy/PaymentInput.client.vue"
  "client/components/forms/heavy/PhoneInput.vue"
  "client/components/forms/core/ScaleInput.vue"

  # MVP — expose sitemap discovery hint to crawlers (single-line addition).
  "client/public/robots.txt"

  # Phase 5d — sanctum stateful route allowlist extended with MVP dashboard
  # endpoints (dashboard list/rename/visibility) + trash lifecycle routes
  # (forms.trashed/restore/force-delete) so the Hebrew dashboard can call
  # them under cookie-based sessions.
  "api/config/sanctum-routes.php"

  # Phase 1 — test suite pinned to JWT/Sanctum (`auth`) actor provider so
  # upstream `actingAsUser`/`actingAsProUser` helpers keep working when the
  # host container exports `FORMY_ACTOR_PROVIDER=local` (dev local-actor
  # mode). Twin enforcement at the env layer (phpunit.xml) and the runtime
  # config layer (TestCase::setUp) so neither override path leaks.
  "api/phpunit.xml"
  "api/tests/TestCase.php"

  # Phase 3 — Hebrew language acceptance regression coverage (form
  # creation accepts `language=he`, rejects unsupported codes).
  "api/tests/Feature/Forms/FormTest.php"

  # Actor ownership regression coverage: ensures eager-loaded actor-user
  # relations cannot break create+update/delete authorization sequences.
  "api/tests/Feature/Workspaces/WorkspaceTest.php"

  # Seam: email-appearance Hebrew + RTL (parity bump 2026-04-27)
  # When the upstream/main bump from v1.13.1 -> c2982e63 absorbed the new
  # email-customization editor (5e96a57c + e0a1edfd), Formy added:
  #   - dir="rtl" + lang attribute on the mail layout when app locale is
  #     he/ar/fa/ur, so notification emails respect Hebrew-first UX;
  #   - logical pe-/gap-x- classes on the new email-appearance collapse
  #     panel in EmailIntegration.vue;
  #   - ms-2 (logical) on the upload-icon spacer in ImageInput.vue, used
  #     by the new logo upload control.
  # NOTE: client/components/open/integrations/EmailIntegration.vue is
  # already allowlisted above under the original integrations seam.
  "api/resources/views/vendor/mail/html/layout.blade.php"
  "api/resources/views/vendor/mail/html/message.blade.php"
  "client/components/forms/heavy/ImageInput.vue"

  # Seam: public registration override (Formy ops)
  # `formy.allow_public_registration` re-opens /register on a self-hosted
  # Formy instance without flipping `app.self_hosted` (which would also
  # toggle Stripe / telemetry / official templates / Google One-Tap / ...).
  # See PATCHES.md "Seam: public registration override".
  "api/app/Http/Controllers/Auth/RegisterController.php"
  "client/middleware/self-hosted.js"
  "client/pages/register.vue"
  "client/components/pages/auth/components/RegisterForm.vue"

  # Seam: Hebrew-first product mode (2026-04-28)
  # Formy product is Hebrew-only (he-IL). All user-visible English on the
  # client and all literal API/mail strings on the server are localized
  # to Hebrew or moved to grouped i18n keys (api/resources/lang/{he,en}/
  # messages.php, client i18n bundle). See PATCHES.md
  # "Seam: Hebrew-first product mode".
  # API controllers / mail / notifications / rules / exceptions
  "api/app/Exceptions/VerifyEmailException.php"
  "api/app/Exceptions/Workspaces/WorkspaceAlreadyExisting.php"
  "api/app/Http/Controllers/Admin/AdminController.php"
  "api/app/Http/Controllers/Admin/BillingController.php"
  "api/app/Http/Controllers/Admin/FormController.php"
  "api/app/Http/Controllers/Admin/ImpersonationController.php"
  "api/app/Http/Controllers/Auth/LoginController.php"
  "api/app/Http/Controllers/Auth/OidcLinkController.php"
  "api/app/Http/Controllers/Auth/SsoController.php"
  "api/app/Http/Controllers/Auth/UserInviteController.php"
  "api/app/Http/Controllers/CaddyController.php"
  "api/app/Http/Controllers/Forms/AiFormController.php"
  "api/app/Http/Controllers/Forms/FormPaymentController.php"
  "api/app/Http/Controllers/Forms/FormSubmissionController.php"
  "api/app/Http/Controllers/Forms/Integration/FormIntegrationsController.php"
  "api/app/Http/Controllers/Forms/Integration/FormZapierWebhookController.php"
  "api/app/Http/Controllers/Forms/PublicFormController.php"
  "api/app/Http/Controllers/Forms/TemplateController.php"
  "api/app/Http/Controllers/Settings/TokenController.php"
  "api/app/Http/Controllers/Settings/TwoFactorController.php"
  "api/app/Http/Controllers/SubscriptionController.php"
  "api/app/Http/Controllers/WorkspaceUserController.php"
  "api/app/Mail/Forms/FormCreationConfirmationMail.php"
  "api/app/Mail/Forms/FormIntegrationsEventCreationConfirmationMail.php"
  "api/app/Mail/UserBlockedEmail.php"
  "api/app/Mail/UserInvitationEmail.php"
  "api/app/Mail/UserUnblockedEmail.php"
  "api/app/Notifications/Forms/MobileEditorEmail.php"
  "api/app/Notifications/ResetPassword.php"
  "api/app/Notifications/Subscription/FailedPaymentNotification.php"
  "api/app/Rules/CustomFieldValidationRule.php"
  "api/resources/lang/en/passwords.php"
  "api/resources/lang/en/validation.php"
  "api/resources/views/mail/form/created.blade.php"
  "api/resources/views/mail/form/email-notification.blade.php"
  "api/resources/views/mail/form/integrations-event-created.blade.php"
  "api/resources/views/mail/user/blocked.blade.php"
  "api/resources/views/mail/user/invitation.blade.php"
  "api/resources/views/mail/user/unblocked.blade.php"
  # Client UI Hebrew migration
  "client/components/forms/core/SelectInput.vue"
  "client/components/forms/useFormInput.js"
  "client/components/open/forms/components/SeoPreview.vue"
  "client/components/open/forms/components/form-components/components/AiFieldGenerator.vue"
  "client/components/open/forms/components/templates/FormTemplateModal.vue"
  "client/components/open/forms/fields/components/PaymentFieldOptions.vue"
  "client/components/open/integrations/components/IntegrationWrapper.vue"
  "client/components/pages/admin/AddUserToWorkspace.vue"
  "client/components/pages/admin/EditWorkSpaceUser.vue"
  "client/components/pages/auth/components/QuickRegister.vue"
  "client/components/pages/forms/show/AdvancedFormUrlSettingsPopover.vue"
  "client/components/pages/forms/show/EmbedFormAsPopupModal.vue"
  "client/components/pages/forms/show/FormQrCode.vue"
  "client/components/users/settings/AccessTokens.vue"
  "client/components/users/settings/ConnectionModal.vue"
  "client/components/users/settings/two-factor-auth/RegenerateRecoveryCodesModal.vue"
  "client/components/workspaces/settings/CustomCode.vue"
  "client/components/workspaces/settings/Domains.vue"
  "client/components/workspaces/settings/Emails.vue"
  "client/components/workspaces/settings/Information.vue"
  "client/components/workspaces/settings/InviteUser.vue"
  "client/components/workspaces/settings/Members.vue"
  "client/components/workspaces/settings/sso/OidcConnectionModal.vue"
  "client/components/workspaces/settings/sso/Saml.vue"
  "client/composables/query/useTokens.js"
  "client/composables/useCrisp.js"
  "client/pages/forms/[slug]/show/share.vue"
  "client/pages/integrations/index.vue"
  "client/pages/oauth/[provider]/callback.vue"
  "client/pages/redirect/billing-portal.vue"
  "client/pages/redirect/checkout.vue"
  "client/pages/templates/my-templates.vue"

  # Seam: Hebrew-only product hardening (2026-04-28 wave 2)
  # Lock locale + RTL direction at runtime so non-Hebrew leakage paths
  # (Accept-Language, per-form locale switching, default fallbacks) are
  # eliminated. Custom validation rules and property validators emit
  # translation keys instead of hardcoded English so API responses match
  # the Hebrew-only policy. Form factory + new migration align defaults
  # with the policy. RTL hardening for runtime form components removes
  # remaining LTR-locked positions/transforms. See PATCHES.md
  # "Seam: Hebrew-only product hardening".
  "api/app/Http/Middleware/SetLocale.php"
  "api/app/Http/Requests/AnswerFormRequest.php"
  "api/app/Models/Forms/Form.php"
  "api/app/Rules/CssOnlyRule.php"
  "api/app/Rules/CustomSlugRule.php"
  "api/app/Rules/FormPropertiesRule.php"
  "api/app/Rules/MatrixValidationRule.php"
  "api/app/Rules/PropertyValidators/CorePropertyValidator.php"
  "api/app/Rules/PropertyValidators/PaymentPropertyValidator.php"
  "api/app/Rules/ValidPhoneInputRule.php"
  "api/database/factories/FormFactory.php"
  "api/resources/lang/he/validation.php"
  "client/app.vue"
  "client/components/forms/core/SliderInput.vue"
  "client/components/open/forms/BlockRenderer.vue"
  "client/components/open/forms/OpenCompleteForm.vue"
  "client/components/open/forms/OpenForm.vue"
  "client/components/open/forms/OpenFormField.vue"
  "client/components/open/forms/OpenFormFocused.vue"
  "client/components/pages/auth/components/LoginForm.vue"
  "client/composables/useAppDirection.js"
  "client/i18n/lang/he.json"
  "client/pages/login.vue"
  "client/stores/working_form.js"
  "client/test/nuxt/oidc-link-flow.spec.ts"
  "client/test/unit/useAppDirection.test.ts"

  # Hebrew-only product hardening — earlier in-flight Hebrew migration sweeps
  # (commits b520257c, 2d384a53) that translated additional dashboard,
  # integrations, settings, table, and admin surfaces to Hebrew. They land
  # under the same seam since they are pure user-facing-string and label
  # localization with no behavior changes.
  "client/components/open/components/RecordOperations.vue"
  "client/components/open/components/ViewSubmissionModal.vue"
  "client/components/open/forms/components/templates/QuestionsEditor.vue"
  "client/components/open/integrations/DiscordIntegration.vue"
  "client/components/open/integrations/GoogleSheetsIntegration.vue"
  "client/components/open/integrations/SlackIntegration.vue"
  "client/components/open/integrations/TelegramIntegration.vue"
  "client/components/open/integrations/WebhookIntegration.vue"
  "client/components/open/integrations/components/GoogleSheetsIntegrationActions.vue"
  "client/components/open/integrations/components/IntegrationEventsModal.vue"
  "client/components/open/integrations/components/NotificationsMessageActions.vue"
  "client/components/open/tables/OpenTable.vue"
  "client/components/open/tables/components/TableColumnManager.vue"
  "client/components/users/settings/AccessTokenModal.vue"
  "client/components/users/settings/Account.vue"
  "client/components/users/settings/Billing.vue"
  "client/components/users/settings/Connections.vue"
  "client/components/users/settings/Security.vue"
  "client/components/users/settings/two-factor-auth/DisableTwoFactorModal.vue"
  "client/components/users/settings/two-factor-auth/Index.vue"
  "client/components/users/settings/two-factor-auth/RecoveryCodesModal.vue"
  "client/components/users/settings/two-factor-auth/TwoFactorEnableFlow.vue"
  "client/components/vendor/appsumo/AppSumoRegister.vue"
  "client/composables/useOidcLinking.js"
  "client/pages/admin.vue"

  # Seam: Hebrew-only product hardening — Wave 3 (2026-04-28)
  # Wave-3 burn-down across the remaining English literals on the client +
  # full visual RTL audit. Migrates user-facing strings to $t(...) /
  # Hebrew literals (auth/onboarding tail, editor sidebar, admin/billing,
  # workspaces/integrations, pricing/welcome, share/embed/regenerate,
  # query-builder, AppSumo billing, async loader, code-sample
  # placeholders), and rewrites physical-direction Tailwind utilities
  # (mr-/ml-/pr-/pl-, text-left/right, left-/right-, border-l/r,
  # rounded-{tl,tr,bl,br,l,r}-) to logical equivalents (me-/ms-/pe-/ps-,
  # text-end/start, end-/start-, border-e/s, rounded-{ss,se,es,ee,e,s})
  # so the layout follows the locked dir="rtl" without per-utility
  # rtl:/ltr: pairing. Also tightens the Hebrew compact number format
  # (`formatNumber` in lib/utils.js) and the Hebrew-first font stack +
  # adds the rtl-scan / dom-direction-lock CI guards. See PATCHES.md
  # "Seam: Hebrew-only product hardening — Wave 3".
  "client/components/app/Collapse.vue"
  "client/components/app/Steps.vue"
  "client/components/dashboard/ScrollableContainer.vue"
  "client/components/forms/core/ColorInput.vue"
  "client/components/forms/core/components/VSelect.vue"
  "client/components/forms/core/ScaleInput.vue"
  "client/components/forms/heavy/CodeInput.client.vue"
  "client/components/forms/heavy/LogicConfirmationModal.vue"
  "client/components/forms/heavy/MatrixInput.vue"
  "client/components/forms/heavy/MentionInput.vue"
  "client/components/forms/heavy/components/CameraUpload.vue"
  "client/components/forms/heavy/components/MentionDropdown.vue"
  "client/components/forms/heavy/components/UploadedFile.vue"
  "client/components/global/GitHubStar.vue"
  "client/components/open/components/EditSubmissionModal.vue"
  "client/components/open/editors/GoogleFontPicker.vue"
  "client/components/open/forms/FormProgressbar.vue"
  "client/components/open/forms/components/FormStats.vue"
  "client/components/open/forms/components/FormTrafficBreakdown.vue"
  "client/components/open/forms/components/FormUrlPrefill.vue"
  "client/components/open/forms/components/form-components/FormErrorModal.vue"
  "client/components/open/forms/components/media/FocalPointPicker.vue"
  "client/components/open/forms/fields/components/BlockOptions.vue"
  "client/components/open/integrations/components/IntegrationCardSkeleton.vue"
  "client/components/open/integrations/components/IntegrationListOption.vue"
  "client/components/open/tables/components/ColumnHeaderPopover.vue"
  "client/components/open/tables/components/OpenMatrix.vue"
  "client/components/open/tables/components/TableHeader.vue"
  "client/components/pages/admin/AdminCard.vue"
  "client/components/pages/admin/BillingCustomer.vue"
  "client/components/pages/admin/ClarityLink.vue"
  "client/components/pages/admin/ClearUserCacheButton.vue"
  "client/components/pages/admin/DeletedForms.vue"
  "client/components/pages/admin/DiscountOnSubscription.vue"
  "client/components/pages/admin/ExtendTrial.vue"
  "client/components/pages/admin/ImpersonateUser.vue"
  "client/components/pages/admin/SendPasswordResetEmail.vue"
  "client/components/pages/admin/TwoFactorDisable.vue"
  "client/components/pages/admin/UserPayments.vue"
  "client/components/pages/admin/UserSubscriptions.vue"
  "client/components/pages/auth/ForgotPasswordModal.vue"
  "client/components/pages/auth/PasswordStrengthIndicator.vue"
  "client/components/pages/auth/TwoFactorVerificationModal.vue"
  "client/components/pages/forms/show/EmbedCode.vue"
  "client/components/pages/forms/show/FormCleanings.vue"
  "client/components/pages/forms/show/RegenerateFormLink.vue"
  "client/components/pages/forms/show/ShareLink.vue"
  "client/components/pages/forms/show/UrlFormPrefill.vue"
  "client/components/pages/pricing/CustomPlan.vue"
  "client/components/pages/pricing/MonthlyYearlySelector.vue"
  "client/components/pages/pricing/PricingTable.vue"
  "client/components/pages/settings/SettingsModal.vue"
  "client/components/pages/templates/SingleTemplate.vue"
  "client/components/pages/templates/TemplatesList.vue"
  "client/components/pages/welcome/AiFeature.vue"
  "client/components/pages/welcome/Features.vue"
  "client/components/pages/welcome/MoreFeatures.vue"
  "client/components/pages/welcome/Testimonials.vue"
  "client/components/tools/query-builder/QueryBuilderGroup.vue"
  "client/components/tools/query-builder/QueryBuilderRule.vue"
  "client/components/users/settings/ProviderWidgetModal.vue"
  "client/components/vendor/FeatureBase.vue"
  "client/components/vendor/appsumo/AppSumoBilling.vue"
  "client/components/workspaces/CreateWorkspaceModal.vue"
  "client/composables/components/useComponentRegistry.js"
  "client/pages/ai-form-builder.vue"
  "client/pages/auth/[slug]/callback.vue"
  "client/pages/integrations/[slug].vue"
  "client/pages/password/email.vue"
  "client/pages/password/reset/[token].vue"
  "client/pages/pricing.vue"

  # Wave 3 — API messages light pass: route remaining hardcoded English
  # strings in middleware / webhook / OAuth / integration handlers /
  # workspace-invite service through the existing
  # `api/resources/lang/{he,en}/messages.php` bundle (new top-level
  # `middleware`, `webhook`, `integration_handler`, `workspace_invite`,
  # and `oauth` groups). Pure i18n routing — no behavior change.
  "api/app/Http/Middleware/IsModerator.php"
  "api/app/Http/Middleware/IsAdmin.php"
  "api/app/Http/Middleware/IsSubscribed.php"
  "api/app/Http/Middleware/IsNotSubscribed.php"
  "api/app/Http/Middleware/Form/ProForm.php"
  "api/app/Http/Middleware/Form/ProtectedForm.php"
  "api/app/Http/Middleware/CustomDomainRestriction.php"
  "api/app/Http/Middleware/CaddyRequestMiddleware.php"
  "api/app/Http/Middleware/CheckUserIsBlocked.php"
  "api/app/Http/Middleware/ImpersonationMiddleware.php"
  "api/app/Http/Controllers/Webhook/AppSumoController.php"
  "api/app/Http/Controllers/Auth/AppSumoAuthController.php"
  "api/app/Integrations/Handlers/AbstractIntegrationHandler.php"
  "api/app/Service/WorkspaceInviteService.php"
  # Hebrew default for the auto-provisioned "My Workspace" — same Hebrew
  # string used by `WorkspaceInviteService` so newly-created and re-provisioned
  # workspaces both surface a native Hebrew name.
  "api/app/Traits/EnsureUserHasWorkspace.php"
  "api/tests/Feature/Workspaces/EnsureUserHasWorkspaceTest.php"
  "api/app/Service/OAuth/OAuthUserService.php"
  "api/app/Service/OAuth/OAuthProviderService.php"
  "api/app/Http/Controllers/Auth/Traits/ManagesJWT.php"
  # Wave 3 — test assertion updates that pin the new Hebrew API messages
  # so the i18n rewiring above is regression-tested.
  "api/tests/Unit/Service/WorkspaceInviteServiceTest.php"
  "api/tests/Feature/Forms/FormPasswordTest.php"
  "api/tests/Feature/LoginTest.php"
  "api/tests/Feature/UserManagementTest.php"
  "api/tests/Feature/Enterprise/Oidc/SsoControllerTest.php"

  # Seam: Hebrew-only product hardening — Wave 5 (2026-04-28)
  # Final tail of the Hebrew/RTL burn-down across the form builder
  # surface: the form-logic editor (operator/value placeholders + the
  # `form_logic.comparators.*` translated-fallback path), share/status
  # affordances on the editor card, the `data/blocks_types.json` block
  # registry titles + default block names + Hebrew placeholders, the
  # field-options panels (matrix, hidden/required/disabled, prefilled
  # values), media-block options, the editor error-handler chrome, and
  # `composables/useAlert.js` (logical `ps-4` on the rendered list).
  # Same wave also drops paired `ltr:`/`rtl:` physical-direction
  # utilities from the form-input theme objects in `lib/forms/themes/*`
  # (date/focused-selector/input-label/mention/option-selector/phone/
  # v-checkbox/v-select) in favor of logical equivalents (`pe-`, `ps-`,
  # `text-start`, `border-s`, `border-e`) so the Vue Form theme system
  # mirrors automatically under the locked `dir="rtl"` without per-
  # utility direction pairs.
  "client/components/open/forms/components/FormEditorErrorHandler.vue"
  "client/components/open/forms/components/FormStatusBadges.vue"
  "client/components/open/forms/components/ShareFormUrl.vue"
  "client/components/open/forms/components/form-components/FormStructure.vue"
  "client/components/open/forms/components/form-logic-components/ColumnCondition.vue"
  "client/components/open/forms/components/form-logic-components/ConditionEditor.client.vue"
  "client/components/open/forms/components/media/BlockMediaOptions.vue"
  "client/components/open/forms/fields/components/HiddenRequiredDisabled.vue"
  "client/components/open/forms/fields/components/MatrixFieldOptions.vue"
  "client/components/open/forms/fields/components/MatrixPrefilledValues.vue"
  "client/composables/useAlert.js"
  "client/data/blocks_types.json"
  "client/lib/forms/themes/date-input.theme.js"
  "client/lib/forms/themes/focused-selector-input.theme.js"
  "client/lib/forms/themes/input-label.theme.js"
  "client/lib/forms/themes/mention-input.theme.js"
  "client/lib/forms/themes/option-selector-input.theme.js"
  "client/lib/forms/themes/phone-input.theme.js"
  "client/lib/forms/themes/v-checkbox.theme.js"
  "client/lib/forms/themes/v-select.theme.js"

  # Wave 5 (continued) — late Hebrew copy sweep across breadcrumb,
  # query-builder default props, payment table summary, admin user-
  # workspaces, social share button, impersonation banner, form stats,
  # and template browse pages. Pure label/copy localization to Hebrew
  # literals; no behavior change.
  "client/components/app/Breadcrumb.vue"
  "client/components/open/tables/components/OpenPayment.vue"
  "client/components/pages/admin/UserWorkspaces.vue"
  "client/components/pages/forms/show/SocialShareButton.vue"
  "client/components/tools/StopImpersonation.vue"
  "client/components/tools/query-builder/QueryBuilder.vue"
  "client/pages/forms/[slug]/show/stats.vue"
  "client/pages/templates/industries/[slug].vue"
  "client/pages/templates/types/[slug].vue"

  # Hebrew sweep 2026-04-28 — second/third wave localization across
  # backend middleware, request validation, integration handlers,
  # notifications, and client surfaces. Pure user-facing copy
  # routed through the trans()/useI18n() seam; no behavior change.
  "api/app/Http/Middleware/AuthenticateJWT.php"
  "api/app/Http/Middleware/RedirectIfAuthenticated.php"
  "api/app/Http/Middleware/RequireProPlan.php"
  "api/app/Http/Requests/Auth/OAuthRedirectRequest.php"
  "api/app/Http/Requests/Integration/FormIntegrationsRequest.php"
  "api/app/Http/Requests/Workspace/CustomDomainRequest.php"
  "api/app/Http/Requests/Workspace/EmailSettingsRequest.php"
  "api/app/Http/Requests/FormStatsRequest.php"
  "api/app/Http/Controllers/Settings/OidcConnectionController.php"
  "api/app/Integrations/Handlers/EmailIntegration.php"
  "api/app/Integrations/Handlers/DiscordIntegration.php"
  "api/app/Integrations/Handlers/SlackIntegration.php"
  "api/app/Integrations/Handlers/TelegramIntegration.php"
  "api/app/Integrations/Handlers/ZapierIntegration.php"
  "api/app/Listeners/Forms/NotifyFormSubmission.php"
  "api/app/Notifications/Forms/FormEmailNotification.php"
  "api/app/Rules/IntegrationLogicRule.php"
  "api/resources/data/forms/templates/industries.json"
  "api/resources/data/forms/templates/types.json"
  "client/components/forms/heavy/components/CaptchaWrapper.vue"
  "client/components/global/transitions/SlidingTransition.vue"
  "client/components/open/integrations/components/IntegrationCard.vue"
  "client/components/open/integrations/components/IntegrationModal.vue"
  "client/components/pages/NotFoundForm.vue"
  "client/pages/forms/[slug]/show/integrations/index.vue"
  "client/pages/privacy-policy.vue"
  "client/pages/report-abuse.vue"
  "client/pages/subscriptions/success.vue"
  "client/pages/templates/index.vue"

  # Hebrew hardening — Wave 10 (2026-04-29): final user-visible residue
  # sweep on open form/editor surfaces plus Hebrew-first locale fallback.
  "client/components/open/editors/UndoRedo.vue"
  "client/components/open/tables/components/OpenDate.vue"
  "client/pages/forms/[slug]/index.vue"

  # Hebrew hardening — Wave 11 (2026-04-29): JS-side user-visible literals
  # the i18n-scan ratchet does not cover. `useFormLogic` validation messages
  # render inside `LogicConfirmationModal` when the FormEditor surfaces
  # logic errors; `Form.errorMessage` is the generic vForm fallback used by
  # `extractErrors()` whenever the API response carries neither `errors`
  # nor `message`. Hebrew copy only — no behaviour change.
  "client/composables/forms/useFormLogic.js"
  "client/composables/lib/vForm/Form.js"

  # Hebrew hardening — Wave 12 (2026-04-29): user-visible English fallbacks
  # in alert/error/tooltip strings — `||`/`??` JS defaults, `alert.confirm/
  # success/error` calls, ternary tooltips, and `:text` attribute literals
  # — that the scanner cannot see. Pure copy edits, no behavior change.
  "client/components/app/ProTag.vue"
  "client/components/forms/core/validation/HasError.vue"

  # Pre-existing Formy modifications retro-allowlisted (no diff in this
  # commit, just allowlist entries):
  # - `client/app.config.ts`            — Nuxt UI palette mapping
  #   (primary/secondary/info pointing at the Formy brand/accent scales).
  # - `client/components/global/transitions/VTransition.vue` — reduced-motion
  #   aware fade/fadeHeight transitions backed by `usePreferredReducedMotion`.
  # - `client/package.json`             — Heebo font, Tiptap scaffold,
  #   `@vueuse/core`, and i18n additions matching `package-lock.json`.
  "client/app.config.ts"
  "client/components/global/transitions/VTransition.vue"
  "client/package.json"

  # Hebrew localization (initial wave) — file upload security, Unsplash gating,
  # and form-stats unknown-meta normalization were rerouted through trans()
  # so that Hebrew responses render correctly. No behavior change.
  "api/app/Http/Controllers/Content/FileUploadController.php"
  "api/app/Http/Controllers/Content/UnsplashController.php"
  "api/app/Http/Controllers/Forms/FormStatsController.php"

  # Hebrew hardening — Wave 12 (2026-04-29): retroactive allowlist of three
  # Formy modifications committed earlier without an allowlist entry.
  # `app.config.ts` maps Nuxt UI palette to Formy brand/accent scales;
  # `VTransition.vue` adds reduced-motion-aware transitions backed by
  # `usePreferredReducedMotion`; `package.json` adds Heebo, Tiptap, and
  # `@vueuse/core` dependencies (already mirrored in `package-lock.json`,
  # which is allowlisted via the lockfile rule). See PATCHES.md "Seam:
  # Hebrew-only product hardening — Wave 12".
  "client/app.config.ts"
  "client/components/global/transitions/VTransition.vue"
  "client/package.json"

  # Seam: SEO foundations (2026-04-29) — global Schema.org Organization +
  # WebSite JSON-LD, canonical/og:url/og:locale defaults via useOpnSeoMeta,
  # absolute-URL sitemap with lastmod, dynamic robots.txt route, X-Robots-Tag
  # for non-prod, and per-page noindex on auth/dashboard surfaces. No behavior
  # change to public form rendering. See PATCHES.md "Seam: SEO foundations".
  "client/sitemap.js"
  "client/composables/useOpnSeoMeta.js"
  "client/server/plugins/embeddable.js"
  "client/pages/[...all].vue"
  "client/pages/forms/[slug]/show/submissions.vue"
  "api/app/Http/Controllers/Content/SitemapController.php"

  # Seam: Server-side PDF pipeline (2026-04-29) — production driver
  # provisioning. `api/composer.json` + `api/composer.lock` add
  # `spatie/browsershot` (used by `BrowsershotPdfDriver` to render the
  # signed-token Nuxt HTML to PDF). `docker/Dockerfile.api` adds Chromium,
  # Noto Sans Hebrew, and the runtime libraries Browsershot needs to
  # execute Chromium inside the alpine runtime image. No behavior change
  # when `FORMY_PDF_DRIVER="null"` (the existing test/CI default). See
  # PATCHES.md "Seam: Server-side PDF pipeline".
  "api/composer.json"
  "api/composer.lock"
  "docker/Dockerfile.api"

  # Seam: Form-input dark-mode contrast polish (2026-04-30). Brightens
  # default/simple variant borders, placeholder, and body text in the
  # form-input theme objects under `lib/forms/themes/*` so inputs read
  # clearly in dark mode against custom form background colors. Adds a
  # subtle dark-only inset highlight + hover border affordance. No
  # behavior, schema, or layout changes. See PATCHES.md "Seam: Form-input
  # dark-mode contrast polish (2026-04-30)".
  "client/lib/forms/themes/text-input.theme.js"
  "client/lib/forms/themes/text-area-input.theme.js"
  "client/lib/forms/themes/file-input.theme.js"

  # Seam: Public-form visual uplift (2026-07-01). Card surface on the
  # classic + focused public renderers, submit-button hover lift, softer
  # input transitions + a keyboard focus ring on selects, and progress bar
  # on by default (incl. a guard that hides it on all-optional single-page
  # forms). See PATCHES.md "Seam: Public-form visual uplift (2026-07-01)".
  "client/components/open/forms/OpenFormButton.vue"
  "client/components/open/forms/FormProgressbar.vue"

  # Seam: Hebrew-only product hardening — Wave 15 (2026-05-01)
  # Continuation of the Hebrew-first / RTL / parity sweeps absorbed into
  # the production cutover. Same seam as earlier waves (PATCHES.md
  # "Seam: Hebrew-only product hardening"): user-facing string
  # localization, logical-property RTL conversions, dashboard/editor
  # parity affordances, and Paddle billing → Stripe Cashier alignment
  # follow-ups documented in /memories/repo/paddle-cutover-2026-05-01.md.
  # No behavioral changes to upstream public-form rendering.
  "api/app/Http/Controllers/Auth/TwoFactorVerificationController.php"
  "api/app/Http/Controllers/Settings/PasswordController.php"
  "api/app/Http/Controllers/Settings/ProfileController.php"
  "api/app/Jobs/Billing/WorkspaceUsersUpdated.php"
  "api/app/Models/Billing/Subscription.php"
  "api/app/Models/User.php"
  "api/app/Service/BillingHelper.php"
  "api/app/helpers.php"
  "api/config/cashier.php"
  "api/config/pricing.php"
  "api/database/migrations/2019_05_03_000002_create_subscriptions_table.php"
  "api/database/migrations/2019_05_03_000003_create_subscription_items_table.php"
  "api/tests/Feature/Forms/HideBrandingOnUpgradeTest.php"
  "api/tests/Feature/Subscriptions/DuplicateSubscriptionHandlingTest.php"
  "api/tests/TestHelpers.php"
  "client/components/app/EditableTag.vue"
  "client/components/forms/core/FlatSelectInput.vue"
  "client/components/forms/core/OptionSelectorInput.vue"
  "client/components/forms/core/TextAreaInput.vue"
  "client/components/forms/core/TextInput.vue"
  "client/components/forms/core/components/InputWrapper.vue"
  "client/components/forms/heavy/components/EmbedMedia.vue"
  "client/components/forms/heavy/components/QuillyEditor.vue"
  "client/components/open/forms/components/BlockMediaLayout.vue"
  "client/components/open/forms/components/form-components/FormEditorSidebar.vue"
  "client/components/open/integrations/ZapierIntegration.vue"
  "client/components/open/integrations/components/ActivepiecesIntegrationActions.vue"
  "client/components/open/integrations/components/N8nIntegrationActions.vue"
  "client/components/pages/home/FormCardSkeleton.vue"
  "client/components/pages/templates/TemplateTags.vue"
  "client/components/pages/welcome/TemplatesSlider.vue"
  "client/components/workspaces/WorkspaceIcon.vue"
  "client/components/workspaces/settings/sso/OidcConnectionCard.vue"
  "client/composables/components/tables/useTableState.js"
  "client/composables/data/useTemplateMeta.js"
  "client/composables/query/forms/useFormIntegrations.js"
  "client/composables/query/useCurrentWorkspace.js"
  "client/composables/query/useTemplates.js"
  "client/data/forms/integrations.json"
  "client/data/forms/templates/industries.json"
  "client/data/forms/templates/types.json"
  "client/layouts/default.vue"
  "client/layouts/empty.vue"
  "client/lib/forms/composables/useFieldState.js"
  "client/middleware/readonly-block.js"
  "client/pages/terms-conditions.vue"
  "client/plugins/01.vue-query.ts"
  "client/test/nuxt/two-factor-enable-flow.spec.ts"
  "client/test/nuxt/two-factor-verification-modal.spec.ts"
  "docker/nginx.dev.conf"
  "docker/php-fpm-entrypoint"
  "docker/Dockerfile.client"

  # Seam: Formy CI alignment (2026-05-01). The legacy upstream pipeline
  # `.github/workflows/ci-cd.yml` is bumped from PHP 8.2 → 8.3 across the
  # `code_lint`, `tests` matrix, and `production-deploy` jobs to match the
  # production runtime (`docker/Dockerfile.api` builds on `php:8.3`) and the
  # locked composer dependencies (`spatie/macroable`, `spatie/laravel-data`,
  # `maennchen/zipstream-php`, `spatie/php-structure-discoverer`,
  # `spatie/ray`) which all require PHP `^8.3`. No behavioral change. Also
  # muted under "Seam: upstream ci-cd pipeline muted (2026-05-01)" — the
  # fork ships its own CI in `.github/workflows/formy-ci.yml` and its own
  # deploy in `.github/workflows/deploy-prod.yml`, while the legacy jobs
  # target Vapor/Amplify/Docker Hub via secrets we don't provision; every
  # job is gated with `if: false` (file shape kept diff-aligned with
  # upstream). See PATCHES.md "Seam: Formy CI alignment" and
  # "Seam: upstream ci-cd pipeline muted". Deleted on 2026-11-28; a plain
  # deletion needs no entry, so this one is history.
  ".github/workflows/ci-cd.yml"

  # Seam: Discord notifications muted (2026-05-01). The upstream
  # `.github/workflows/discord-notifications.yml` workflow runs on every
  # push/PR/issue/release and calls a third-party Discord webhook action
  # that requires `secrets.DISCORD_WEBHOOK`. Formy doesn't provision that
  # secret, so each trigger produced a red "Send Discord notification"
  # failure. Each job is gated with `if: false` so the file stays
  # diff-aligned with upstream while no jobs execute. See PATCHES.md
  # "Seam: Discord notifications muted".
  ".github/workflows/discord-notifications.yml"
  # Seam: product events reach the configured analytics vendor (2026-08-07).
  # Upstream logs every product event to Amplitude, which production does not
  # configure; the events are mirrored to PostHog, which it does. See
  # PATCHES.md "Seam: product events reach the analytics vendor that
  # production configures".
  "client/composables/useAmplitude.js"

  # Seam: security contact points at Formy, not upstream (2026-08-18).
  # Both files carried `julien@opnform.com`, the upstream maintainer's
  # address. A vulnerability report or a partner enquiry about *Formy*
  # reaching OpnForm's maintainer is a dead letter, and SECURITY.md is the
  # address a researcher is told to use. Repointed at support@formy.co.il and
  # linked to the Formy information security policy. See PATCHES.md
  # "Seam: security and partner contact".
  "SECURITY.md"
  "docs/embedding/editor-embed.mdx"
)
# Also accept any backticked path mentioned in PATCHES.md that points at a
# tracked top-level directory or tracked root config path (api/, client/,
# docker/, docs/, scripts/, .github/, .cursor/, infra/, python-sidecar/,
# docker-compose*.yml, AGENTS.md, .gitignore). PATCHES.md is the canonical source of
# truth; the inline ALLOWLIST above is preserved as belt-and-braces. This
# union means seam edits only need a PATCHES.md entry — no second update to
# this script — and `scripts/allowlist-patch.sh` automates that step too.
PATCHES_ALLOWLIST=()
if [ -f PATCHES.md ]; then
  while IFS= read -r p; do
    PATCHES_ALLOWLIST+=("$p")
  done < <(
    # Extract any backticked path that starts with a known top-level dir.
    grep -oE '`[^`]+`' PATCHES.md \
      | tr -d '`' \
      | grep -E '^((api|client|docker|docs|scripts|infra|python-sidecar|\.github|\.cursor)/|docker-compose(\.[A-Za-z0-9_-]+)?\.yml$|AGENTS\.md$|\.gitignore$)' \
      | sort -u
  )
fi

if ! git cat-file -e "$UPSTREAM_TAG^{commit}" 2>/dev/null; then
  # `git rev-parse` accepts any 40-hex string, present or not, and a diff
  # against a missing commit used to fail unseen and pass as "OK": a fresh
  # clone of CodePalAI/formy has none of upstream's objects.
  echo "check-patches: FAIL — the upstream pin $UPSTREAM_TAG is not a commit in this repository, so nothing can be compared." >&2
  echo "hint:  git remote add upstream https://github.com/OpnForm/OpnForm.git && git fetch upstream main --no-tags" >&2
  echo "       (or just git fetch upstream main --no-tags when the remote is there)" >&2
  exit 2
fi

# Every upstream file that HEAD changed but kept: rewritten, re-moded or
# retyped in place, or replaced by a directory, which a diff reports as a
# deletion. (Plain deletions are ignored — removal policy is a separate
# concern.) One tree diff and one allowlist filter: a git call and an allowlist
# scan per upstream file took most of a minute, and this runs on every push.
# The diff goes to a file first, so a failing diff fails the guard instead of
# leaving an empty list; so do the allowlist filter's inputs and output.
work="$(mktemp -d "${TMPDIR:-/tmp}/check-patches.XXXXXX")"
trap 'rm -rf "$work"' EXIT
diff_list="$work/diff"
if ! git diff -z --no-color --name-status --no-renames --diff-filter=MTD "$UPSTREAM_TAG" HEAD >"$diff_list"; then
  echo "check-patches: FAIL — git diff against the upstream pin $UPSTREAM_TAG failed, so nothing was compared." >&2
  exit 2
fi
head_dirs="
$(git ls-tree -r -d -z --name-only HEAD | tr '\0' '\n')
"
changed=()
while IFS= read -r -d '' status && IFS= read -r -d '' file; do
  # The allowlist filter matches whole lines, so a path with a newline in it
  # could be read as two allowlisted paths.
  case "$file" in
    *$'\n'*)
      echo "check-patches: FAIL — an upstream path HEAD changes has a newline in its name, which the allowlist cannot match safely: $(printf '%q' "$file")" >&2
      exit 2
      ;;
  esac
  if [ "$status" = D ]; then
    case "$head_dirs" in
      *"
$file
"*) ;;
      *) continue ;;
    esac
  fi
  changed+=("$file")
done <"$diff_list"

violations=()
if [ "${#changed[@]}" -gt 0 ]; then
  # Files, not process substitutions, so a failing grep (exit 2) fails the
  # guard instead of reading as "no violations". Exit 1 is grep's "no line
  # selected": every changed file is allowlisted.
  printf '%s\n' "${changed[@]}" >"$work/changed"
  printf '%s\n' "${ALLOWLIST[@]}" ${PATCHES_ALLOWLIST[@]+"${PATCHES_ALLOWLIST[@]}"} | sed '/^$/d' >"$work/allowlist"
  filter_rc=0
  LC_ALL=C grep -aFxv -f "$work/allowlist" "$work/changed" >"$work/found" || filter_rc=$?
  if [ "$filter_rc" -gt 1 ]; then
    echo "check-patches: FAIL — filtering the changed upstream files against the allowlist failed (grep exit $filter_rc), so nothing was checked." >&2
    exit 2
  fi
  while IFS= read -r file; do
    violations+=("$file")
  done <"$work/found"
fi

if [ ${#violations[@]} -eq 0 ]; then
  echo "check-patches: OK — no unauthorized edits against $UPSTREAM_TAG."
  exit 0
fi

echo "check-patches: FAIL — ${#violations[@]} upstream file(s) modified outside PATCHES.md allowlist:" >&2
for f in "${violations[@]}"; do
  echo "  - $f" >&2
done
echo "" >&2
echo "Either revert the change or add an entry to PATCHES.md (e.g. via" >&2
echo "  scripts/allowlist-patch.sh \"<seam title>\" \"<rationale>\")" >&2
echo "with a short rationale. PATCHES.md is now auto-parsed by this guard," >&2
echo "so a PATCHES.md entry alone is sufficient — no second edit to" >&2
echo "scripts/check-patches.sh ALLOWLIST is required." >&2
exit 1
