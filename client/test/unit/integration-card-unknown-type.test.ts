import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parse } from '@vue/compiler-sfc'
import { createSSRApp, h } from 'vue/dist/vue.esm-bundler.js'
import { renderToString } from 'vue/server-renderer'

/**
 * A stored integration row whose type is not in the client registry.
 *
 * `availableIntegrations` drops any entry whose `integrations.<key>` feature
 * flag is false, and Morning is the only entry whose flag is not hardcoded
 * true — it mirrors `config('morning.enabled')`. Meanwhile the API's
 * `FormIntegrationsController::index` returns stored rows verbatim, with no
 * registry filter, and the page renders one card per row.
 *
 * So flipping the kill switch off — the documented incident lever — leaves
 * every pilot form with a card whose type resolves to `undefined`. The card
 * must degrade rather than throw: a render error there takes down the whole
 * integrations tab, including the customer's unrelated Slack and webhook rows
 * on the same form, at exactly the moment an operator is trying to intervene.
 *
 * This renders the component's real template source, so it cannot drift from
 * the file the way a hand-copied snippet would.
 */
const cardPath = resolve(
  __dirname,
  '../../components/open/integrations/components/IntegrationCard.vue'
)
const template = parse(readFileSync(cardPath, 'utf8')).descriptor.template?.content ?? ''

const stub = (name: string) => ({
  name,
  inheritAttrs: false,
  setup: (_props: unknown, { slots }: { slots: Record<string, unknown> }) =>
    () => h('div', { 'data-stub': name }, (slots.default as (() => unknown) | undefined)?.() as never),
})

async function renderCard(
  integrationTypeInfo: Record<string, unknown> | undefined,
  hasRecords = true
) {
  const app = createSSRApp({
    template,
    setup() {
      return {
        integration: { id: 7, integration_id: 'morning', status: 'active' },
        form: { id: 3 },
        integrationTypeInfo,
        hasRecords,
        requiredFeature: null,
        planWorkspace: null,
        isPlanLocked: false,
        isIntegrationActive: true,
        isFieldLinkedEmail: false,
        health: { state: 'unavailable', icon: 'i-heroicons-exclamation-triangle', needsAttention: true },
        tone: {
          pill: 'bg-amber-50 text-amber-800 ring-amber-600/25',
          detail: 'text-amber-800',
          tile: 'bg-amber-50 text-amber-800 ring-amber-600/20',
        },
        stateLabel: 'integrations.health.state.unavailable',
        lastRunLabel: '',
        attentionDetail: 'integrations.health.unavailable',
        iconTileClass: 'bg-amber-100 text-amber-700',
        openSettings: () => {},
        destinationLabel: '',
        canEditInPlace: !!integrationTypeInfo,
        statusPending: false,
        onToggleStatus: () => {},
        sharedRecipients: [],
        actionsComponent: null,
        loadingDelete: false,
        dropdownItems: [],
        showIntegrationModal: false,
        showIntegrationEventsModal: false,
        showIntegrationRecordModal: false,
      }
    },
  })

  app.config.globalProperties.$t = (key: string) => key
  for (const name of [
    'Icon',
    'UIcon',
    'UBadge',
    'UButton',
    'UDropdownMenu',
    'USkeleton',
    'USwitch',
    'UTooltip',
    'Loader',
    'IntegrationModal',
    'IntegrationEventsModal',
    'IntegrationRecordModal',
  ]) {
    app.component(name, stub(name))
  }

  return renderToString(app)
}

describe('IntegrationCard with an unresolved integration type', () => {
  it('reads a non-empty template out of the component', () => {
    expect(template.length).toBeGreaterThan(0)
  })

  it('renders instead of throwing when the type is missing from the registry', async () => {
    await expect(renderCard(undefined)).resolves.toBeTypeOf('string')
  })

  it('still names the row so an operator can tell what it is', async () => {
    const html = await renderCard(undefined)

    expect(html).toContain('morning')
  })

  it('renders normally when the type does resolve', async () => {
    const html = await renderCard({ name: 'Slack', icon: 'i-mdi-slack' })

    expect(html).toContain('Slack')
  })

  it('still offers the records of what the integration already did', async () => {
    // The settings door is correctly shut — there is no registry entry to
    // configure against — but Morning's records carry the only reconcile and
    // link controls in the product, and they are the sole exit from an
    // `uncertain` row. Losing them with the kill switch would make the switch
    // self-defeating: the incident that prompts flipping it is the incident
    // that creates those rows.
    const html = await renderCard(undefined)

    expect(html).toContain('data-stub="IntegrationRecordModal"')
    expect(html).not.toContain('data-stub="IntegrationModal"')
  })

  it('does not offer records for a type that has none', async () => {
    const html = await renderCard(undefined, false)

    expect(html).not.toContain('data-stub="IntegrationRecordModal"')
  })

  it('keeps a separate records door available even when configuring the known type needs an upgrade', async () => {
    const html = await renderCard({ name: 'Slack', icon: 'i-mdi-slack' })

    expect(html).toContain('data-stub="IntegrationModal"')
    expect(html).toContain('data-stub="IntegrationRecordModal"')
  })
})
