import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

const readClientFile = (path: string) => readFileSync(resolve(__dirname, '../..', path), 'utf8')

const proTagSource = readClientFile('components/app/ProTag.vue')
const fieldOptionsSource = readClientFile('components/open/forms/fields/components/FieldOptions.vue')
const customizationSource = readClientFile('components/open/forms/components/form-components/FormCustomization.vue')
const submissionSource = readClientFile('components/open/forms/components/form-components/FormSubmissionSettings.vue')
const seoSource = readClientFile('components/open/forms/components/form-components/FormCustomSeo.vue')
const codeSource = readClientFile('components/open/forms/components/form-components/FormCustomCode.vue')
const statsSource = readClientFile('components/open/forms/components/FormStats.vue')
const trafficSource = readClientFile('components/open/forms/components/FormTrafficBreakdown.vue')
const blockRendererSource = readClientFile('components/open/forms/BlockRenderer.vue')
const integrationOptionSource = readClientFile('components/open/integrations/components/IntegrationListOption.vue')
const editorSidebarSource = readClientFile('components/open/forms/components/form-components/FormEditorSidebar.vue')
const editPageSource = readClientFile('pages/forms/[slug]/edit.vue')
const createPageSource = readClientFile('pages/forms/create/index.vue')
const domainsSource = readClientFile('components/workspaces/settings/Domains.vue')
const emailsSource = readClientFile('components/workspaces/settings/Emails.vue')
const inviteUserSource = readClientFile('components/workspaces/settings/InviteUser.vue')
const emailIntegrationSource = readClientFile('components/open/integrations/EmailIntegration.vue')
const formIntegrationsComposableSource = readClientFile('composables/query/forms/useFormIntegrations.js')
const formsComposableSource = readClientFile('composables/query/forms/useForms.js')
const planLimitUpgradeSource = readClientFile('composables/usePlanLimitUpgrade.js')
const formEditorSource = readClientFile('components/open/forms/components/FormEditor.vue')
const planFeatureGateSource = readClientFile('composables/usePlanFeatureGate.js')
const statsPageSource = readClientFile('pages/forms/[slug]/show/stats.vue')
const summaryPageSource = readClientFile('pages/forms/[slug]/show/summary.vue')

describe('paid feature enforcement contract', () => {
  it('makes the shared badge entitlement-aware and scenario-aware', () => {
    expect(proTagSource).toMatch(/workspaceHasPlanFeature\([^,]+, props\.feature\)/)
    expect(proTagSource).toContain('openPlanLimitUpgrade(')
    expect(proTagSource).toContain('minimumFamilyForScenario(resolvedScenario.value)')
    expect(proTagSource).toContain(':aria-label="tooltipText"')
  })

  it('blocks secret input immediately with its own upgrade scenario', () => {
    expect(fieldOptionsSource).toContain('feature="secret_input"')
    expect(fieldOptionsSource).toContain("usePlanFeatureGate('secret_input'")
    expect(fieldOptionsSource).toMatch(
      /if \(val && !this\.canUseSecretInput\) \{\s*this\.requestSecretInputUpgrade\(\)\s*return\s*\}\s*this\.field\.secret_input = val/,
    )
  })

  it('blocks generated identifiers immediately with a Lite upgrade scenario', () => {
    expect(fieldOptionsSource).toContain('feature="generated_ids"')
    expect(fieldOptionsSource).toContain("usePlanFeatureGate('generated_ids'")
    for (const key of ['generates_uuid', 'generates_auto_increment_id']) {
      expect(fieldOptionsSource).toMatch(new RegExp(
        `if \\(val && !this\\.canUseGeneratedIds\\) \\{\\s*this\\.requestGeneratedIdsUpgrade\\(\\)\\s*return\\s*\\}\\s*this\\.field\\.${key} = val`,
      ))
    }
  })

  it('guards every paid toggle and selector in form settings', () => {
    expect(customizationSource).toContain("usePlanFeatureGate('remove_branding'")
    expect(customizationSource).not.toContain('form.value.no_branding = false')

    for (const feature of [
      'database_fields_update',
      'partial_submissions',
      'ip_tracking',
      'redirect_url',
      'editable_submissions',
    ]) {
      expect(submissionSource).toContain(`feature="${feature}"`)
      expect(submissionSource).toContain(`usePlanFeatureGate('${feature}'`)
    }
    expect(submissionSource).toContain('set: (value) => onDatabaseActionChange(value)')
    expect(submissionSource).toContain('set: (value) => onSubmissionModeChange(value)')
    expect(submissionSource).toContain(':form="paidSettings"')
  })

  it('keeps paid text and code surfaces inside visible pricing gates', () => {
    expect(seoSource).toMatch(/<PlanFeatureGate\s+feature="seo_meta"/)
    expect(codeSource).toMatch(/<PlanFeatureGate\s+feature="custom_code"/)
    expect(codeSource).toMatch(/<PlanFeatureGate\s+feature="custom_css"/)
    expect(seoSource).not.toContain(':disabled="!canUseSeo"')
    expect(codeSource).not.toContain(':disabled="!canUseCustomCss"')
  })

  it('uses tier features instead of binary paid status for analytics and integrations', () => {
    for (const source of [statsSource, trafficSource]) {
      expect(source).toContain("usePlanFeatureGate('analytics'")
      expect(source).toContain('formPlanWorkspace(')
      expect(source).not.toContain('form.is_pro')
    }
    // The integration gate is registry-driven: the required feature comes
    // from the integration entry, so an integration gated on something other
    // than `pro_integrations` (Morning, for example) is gated correctly too.
    expect(integrationOptionSource).toContain('usePlanFeatureGate(requiredFeature')
    expect(integrationOptionSource).toContain('integrationRequiredFeature(props.integration)')
    expect(integrationOptionSource).toContain('integrationRequiresUpgrade(props.integration')
    expect(integrationOptionSource).not.toContain('currentWorkspace.value.is_pro')
    // `is_pro` is not a key any registry entry defines, so testing it always
    // resolved false and left the paid integrations visibly ungated.
    expect(integrationOptionSource).not.toContain('is_pro')
  })

  it('names the analytics plan in both the preview copy and its context-aware badge', () => {
    expect(planFeatureGateSource).toContain('minimumPlanFamily')
    expect(planFeatureGateSource).toContain('plan_limits.plan_labels.')

    for (const source of [statsSource, trafficSource, statsPageSource]) {
      expect(source).toContain('minimumPlanLabel: analyticsPlanLabel')
      expect(source).toContain('{{ analyticsPlanLabel }}')
      expect(source).toContain('<ProTag')
    }
    expect(summaryPageSource).not.toContain('ProTag')
    // The per-question response summary is free on every tier (see
    // `response_summary` in api/config/plans.php), so the summary page must
    // carry no plan gate at all. Pinned in the negative because what used to
    // be here — a blurred screenshot standing in for the user's own answers —
    // is precisely the comparison Formy loses to Google Forms.
    expect(summaryPageSource).not.toContain('usePlanFeatureGate')
    expect(summaryPageSource).not.toContain('analyticsPlanLabel')
    expect(summaryPageSource).not.toContain('blurred_summary')
  })

  it('imports the file-upload feature gate used by the public form renderer', () => {
    expect(blockRendererSource).toContain("import { workspaceHasPlanFeature } from '~/lib/plan/feature-gates'")
    expect(blockRendererSource).toContain("workspaceHasPlanFeature(form.value, 'file_upload')")
  })

  /**
   * Twice this shipped as an upsell and twice it was removed. The banner and
   * then the toast both titled a single stripped feature with
   * `plan_limits.scenarios.<code>.title` — "שדרגו לשדה מוסתר" — so a save that
   * had just *deleted* the author's hidden field advertised hidden fields at
   * them, on every save, with no de-duplication.
   *
   * What survives from that decision is the part worth keeping: nothing may
   * interrupt a background autosave. What it cannot keep costing is the
   * report itself — `PlanPolicy::coerceProFormFlags()` genuinely deletes
   * custom CSS, secret fields and option images from the stored form, and
   * with no consumer for `plan_strip_warnings` the author was told nowhere,
   * ever. So: named, not advertised; once per thing lost; and only on a save
   * the author asked for.
   */
  it('reports stripped features on explicit saves only, and never advertises them', () => {
    const bannerImport = "import PlanStripWarningsBanner from '~/components/forms/PlanStripWarningsBanner.vue'"
    expect(createPageSource).not.toContain('<PlanStripWarningsBanner />')
    expect(createPageSource).not.toContain(bannerImport)

    // Background autosave is still exempt, and the flag the editor has always
    // set is what exempts it.
    expect(formsComposableSource).toContain('suppressPlanStripWarnings')

    // Both halves of the autosave timer, not just the one with a form id.
    // `runSilentSave` and `runSilentCreate` are both reached with 'silent',
    // and the create branch could not carry the flag until its mutation took
    // an envelope instead of the payload.
    expect(formEditorSource.match(/suppressPlanStripWarnings: mode === 'silent'/g))
      .toHaveLength(2)
    expect(formsComposableSource).toMatch(
      /if \(!vars\?\.suppressPlanStripWarnings\) \{\s*\n\s*handlePlanStripWarnings\(data\)/,
    )

    // Named with its own noun, never with the upsell title that made this an
    // advertisement the first two times.
    expect(planLimitUpgradeSource).toContain('plan_limits.strip_features.')
    expect(planLimitUpgradeSource).not.toMatch(
      /handlePlanStripWarnings[\s\S]*?plan_limits\.scenarios\.\$\{/,
    )

    // Once per capability per form: the editor re-sends what it still holds,
    // so without this the author is told the same thing on every save.
    expect(planLimitUpgradeSource).toMatch(/reportedStripCodes[\s\S]*?\.add\(/)

    // The durable notice reads a snapshot taken when the editor loaded, not
    // the live detail query. The autosave `update` response is written into
    // that query and carries the record the same save just wrote, so reading
    // it live put the notice on screen a couple of seconds into typing — the
    // interruption this whole contract exists to prevent — and made "not now"
    // useless, because the next autosave put it straight back.
    expect(createPageSource).toContain('strippedOnArrival')
    expect(createPageSource).not.toMatch(/:features="editForm/)
    expect(createPageSource).not.toMatch(/:form="editForm"/)

    expect(editPageSource).toContain("export { default } from '../create/index.vue'")
  })

  it('does not block field settings behind an out-in sidebar transition', () => {
    expect(editorSidebarSource).toContain('name="editor-sidebar-swap"')
    expect(editorSidebarSource).not.toMatch(/name="editor-sidebar-swap"[\s\S]{0,80}mode="out-in"/)
  })

  it('gates workspace settings by exact entitlements instead of paid status', () => {
    expect(domainsSource).toContain("workspaceCanUsePlanLimit(workspace.value, 'custom_domains')")
    expect(emailsSource).toContain("usePlanFeatureGate('custom_smtp'")
    expect(inviteUserSource).toContain("usePlanFeatureGate('team_invites'")
    for (const source of [domainsSource, emailsSource, inviteUserSource]) {
      expect(source).not.toContain('workspace.is_pro')
    }
  })

  it('gates advanced email recipients separately from email appearance', () => {
    expect(emailIntegrationSource).toContain("'email_advanced_recipients'")
    expect(emailIntegrationSource).toContain("scenario: 'email_recipients'")
    expect(emailIntegrationSource).not.toContain('form.is_pro')
  })

  it('surfaces soft plan warnings returned while saving integrations', () => {
    expect(formIntegrationsComposableSource).toContain('handlePlanLimitWarning(data)')
  })
})

describe('paid feature scenario translations', () => {
  const requiredScenarios = [
    'secret_input',
    'file_upload',
    'seo_meta',
    'redirect_url',
    'database_fields_update',
    'email_appearance',
    'email_recipients',
    'generated_ids',
  ]
  const locales = {
    he: JSON.parse(readClientFile('i18n/lang/he.json')),
    en: JSON.parse(readClientFile('i18n/lang/en.json')),
  }

  it.each(Object.entries(locales))('%s defines every paid feature scenario', (_locale, messages) => {
    for (const scenario of requiredScenarios) {
      expect(messages.plan_limits.scenarios[scenario]).toMatchObject({
        title: expect.any(String),
        description: expect.any(String),
        cta: expect.any(String),
      })
    }
  })
})