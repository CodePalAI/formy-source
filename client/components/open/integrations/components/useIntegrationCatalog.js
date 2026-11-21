import { computed, toValue } from 'vue'
import integrationsList from '~/data/forms/integrations.json'
import { formPlanWorkspace, workspaceHasPlanFeature } from '~/lib/plan/feature-gates'
import {
  integrationIsVisible,
  integrationRequiredFeature,
  integrationRequiresUpgrade,
} from '~/lib/plan/integration-gates'

export function emailCreationRequiresAdvancedRecipients(integrations) {
  return (integrations ?? []).some(integration => integration.integration_id === 'email')
    && !(useFeatureFlag('self_hosted') && !useFeatureFlag('managed_mail_transport'))
}

function morningPlanRequired(workspace) {
  // These availability fields are admin-only; other members receive redacted false values.
  if (workspace?.is_admin !== true) return undefined
  return typeof workspace.morning_plan_required === 'boolean' ? workspace.morning_plan_required : undefined
}

export function integrationHasPlanFeature(feature, workspace, fallbackAllowed) {
  const planRequired = morningPlanRequired(workspace)
  return feature === 'morning_integration' && planRequired !== undefined
    ? !planRequired
    : fallbackAllowed
}

export function integrationUnavailableWithoutUpgrade(integration, workspace) {
  return integrationRequiredFeature(integration) === 'morning_integration'
    && workspace?.morning_available !== true
    && morningPlanRequired(workspace) === false
}

export function useIntegrationCatalog(form, existingIntegrations = []) {
  const { current, workspaces } = useCurrentWorkspace()
  const { t } = useI18n()
  const workspace = computed(() => formPlanWorkspace(toValue(form), current.value, workspaces?.value))
  const emailRequiresPlan = computed(() => emailCreationRequiresAdvancedRecipients(toValue(existingIntegrations)))

  // Resolve deployment exceptions against the form's workspace, not whichever
  // workspace happened to be active when a deep link was opened.
  const availableIntegrations = computed(() => new Map(
    Object.entries(integrationsList)
      .filter(([id, integration]) => integrationIsVisible(
        integration,
        useFeatureFlag(`integrations.${id}`, true),
        workspace.value,
      ))
      .map(([id, integration]) => {
        const entry = {
          ...integration,
          ...(id === 'email' && emailRequiresPlan.value
            ? { required_feature: 'email_advanced_recipients', required_tier: 'lite' }
            : {}),
          id,
          name: integration.name_key ? t(integration.name_key) : integration.name,
          is_configured: useFeatureFlag(`integrations_configured.${id}`, id !== 'sms'),
        }
        const feature = integrationRequiredFeature(entry)
        const fallbackAllowed = feature === 'phone_delivery' && workspace.value?.plan_tier === 'free'
          ? false
          : !useFeatureFlag('billing.enabled') || workspaceHasPlanFeature(workspace.value, feature)
        const hasFeature = integrationHasPlanFeature(feature, workspace.value, fallbackAllowed)
        const unavailableWithoutUpgrade = integrationUnavailableWithoutUpgrade(entry, workspace.value)
        return [id, {
          ...entry,
          unavailable_without_upgrade: unavailableWithoutUpgrade,
          requires_subscription: !unavailableWithoutUpgrade && integrationRequiresUpgrade(entry, hasFeature),
        }]
      }),
  ))

  const integrationsBySection = computed(() => {
    const sections = {}
    for (const [id, integration] of availableIntegrations.value) {
      // Known so the rows its own connector creates render and toggle like
      // any other, but not offered here: an n8n or Activepieces connection
      // is made from that platform, not from Formy.
      if (integration.catalog === false) continue
      sections[integration.section_name] ??= {}
      sections[integration.section_name][id] = integration
    }
    return sections
  })

  return { workspace, availableIntegrations, integrationsBySection }
}
