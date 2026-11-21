import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import McpConsentPage from '~/pages/settings/mcp/consent.vue'
import McpAuthorityEditor from '~/components/mcp/McpAuthorityEditor.vue'
import he from '../../i18n/lang/he.json'
import { projectMcpFields } from '~/lib/mcp/selectors.js'
import { consentFixture, formFixture } from '../utils/mcp-fixtures'

// The consent screen an owner sees when Claude, ChatGPT or another assistant
// asks to connect. On 2026-10-17 the first real attempt failed at this screen
// and the owner found it overwhelming, so it now opens on one screen: a
// read-only level, the forms, one approval. The full editor, its review and
// confirmation stay behind "advanced settings".

const { selectors, connections, flow } = vi.hoisted(() => ({
  selectors: { current: null },
  connections: { current: null },
  flow: { current: null },
}))
vi.mock('~/composables/query/useMcpSelectors', () => ({ useMcpSelectors: () => selectors.current }))
vi.mock('~/composables/query/useMcpConnections', () => ({ useMcpConnections: () => connections.current }))
vi.mock('~/composables/mcp/useMcpConsent', () => ({ useMcpConsent: () => flow.current }))

// The 16 permissions Claude requests from formy.co.il today, besides mcp:use.
const CLAUDE_GRANTS = [
  'context.read', 'account.read', 'workspaces.read', 'forms.metadata.read', 'forms.history.read', 'integrations.read',
  'submissions.read', 'submissions.aggregate', 'data.sensitive.read', 'forms.drafts.write', 'forms.publish',
  'forms.delete', 'data.export', 'artifacts.read', 'operations.read', 'operations.cancel',
]

function translate(key: string, params = {}) {
  const value = key.split('.').reduce((message, part) => message?.[part], he)
  if (typeof value !== 'string') return key
  return value.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? `{${name}}`))
}

const stubs = {
  UButton: {
    props: ['label', 'loading', 'disabled', 'to'],
    template: '<button :disabled="disabled || loading"><slot>{{ label }}</slot></button>',
  },
  URadioGroup: {
    props: ['modelValue', 'items', 'disabled'],
    emits: ['update:modelValue'],
    template: `<div><label v-for="item in items" :key="item.value"><input type="radio" :value="item.value"
      :checked="modelValue === item.value" :disabled="disabled || item.disabled"
      @change="$emit('update:modelValue', item.value)">{{ item.label }}</label></div>`,
  },
  Icon: true,
}

function query(data) {
  return { data: ref(data), isPending: ref(false), isError: ref(false), isFetching: ref(false), error: ref(null), refetch: vi.fn() }
}

function consent(grants = CLAUDE_GRANTS) {
  const value = consentFixture()
  value.client = { ...value.client, name: 'Claude' }
  value.requested_scopes = ['mcp:use', ...grants]
  value.requested_grants = grants.map(grant => ({ value: grant, category: 'domain', default_granted: false }))
  return value
}

function render(grants = CLAUDE_GRANTS) {
  flow.current = {
    session: { actor: { user: ref({ id: 7, name: 'משתמש בדיקה' }) }, available: ref(true), problem: ref(null), generation: ref(0) },
    consent: ref(consent(grants)),
    error: ref(null), pending: ref(false), continuing: ref(false), ready: ref(true),
    bind: vi.fn(), decide: vi.fn(() => Promise.resolve()),
  }
  const wrapper = mount(McpConsentPage, { global: { stubs } })
  mounted.push(wrapper)
  return wrapper
}

function buttonByText(wrapper, text: string) {
  return wrapper.findAll('button').find(item => item.text() === text)
}

function checkboxByLabel(wrapper, label: string) {
  const inputLabel = wrapper.findAll('label').find(item => item.text() === label)
  expect(inputLabel, label).toBeTruthy()
  return wrapper.find(`input[id="${inputLabel.attributes('for')}"]`)
}

const mounted = []

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('useI18n', () => ({ locale: ref('he'), t: translate, te: key => translate(key) !== key }))
  selectors.current = {
    workspaces: vi.fn(() => query([{ id: 42, name: 'סביבת עבודה לבדיקה' }])),
    forms: vi.fn(() => query({ forms: [{ id: 81, title: 'טופס בדיקה', workspace_id: 42 }, { id: 82, title: 'טופס שני', workspace_id: 42 }], has_more: false })),
    fields: vi.fn(() => query(projectMcpFields(formFixture(), 42, 81))),
  }
  connections.current = { list: vi.fn(() => query({ connections: [], has_more: false })) }
})

afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
  vi.unstubAllGlobals()
})

describe('MCP consent page', () => {
  it('opens on one screen with a read-only default, and grants nothing until a form is ticked', async () => {
    const wrapper = render()
    await flushPromises()

    expect(wrapper.text()).toContain(he.mcp.simple.level_structure)
    expect(wrapper.text()).toContain(he.mcp.simple.level_responses)
    expect((wrapper.find('[data-testid=mcp-simple-level-structure]').element as HTMLInputElement).checked).toBe(true)
    expect(wrapper.text()).toContain('טופס בדיקה')
    expect(wrapper.find('[data-testid=mcp-simple-summary]').text()).toContain(he.mcp.simple.summary_empty)
    expect(wrapper.find('[data-testid=mcp-consent-approve]').attributes('disabled')).toBeDefined()
    // Advanced settings are collapsed, and write permissions are not on the first screen.
    expect(wrapper.find('[data-testid=mcp-consent-advanced-toggle]').attributes('aria-expanded')).toBe('false')
    expect(wrapper.findComponent(McpAuthorityEditor).exists()).toBe(false)
    for (const grant of ['forms_delete', 'forms_publish', 'data_export', 'forms_drafts_write']) {
      expect(wrapper.text()).not.toContain(he.mcp.grants[grant])
    }
    expect(flow.current.decide).not.toHaveBeenCalled()
  })

  it('approves read-only access to the ticked forms in one click', async () => {
    const wrapper = render()
    await flushPromises()
    await checkboxByLabel(wrapper, 'טופס בדיקה').setValue(true)
    await flushPromises()

    expect(wrapper.find('[data-testid=mcp-simple-summary]').text()).toContain(
      translate('mcp.simple.summary_structure_some', { name: '\u2068Claude\u2069' }),
    )
    const approve = wrapper.find('[data-testid=mcp-consent-approve]')
    expect(approve.attributes('disabled')).toBeUndefined()
    await approve.trigger('click')

    expect(flow.current.decide).toHaveBeenCalledWith('approve', {
      account_grants: ['context.read'],
      workspaces: [{ workspace_id: 42, grants: ['workspaces.read', 'forms.metadata.read'], forms: [{ form_id: 81, field_ids: null }] }],
    }, null)
  })

  it('adds responses and every form only when the owner chooses them', async () => {
    const wrapper = render()
    await flushPromises()
    await wrapper.find('[data-testid=mcp-simple-level-responses]').setValue(true)
    await wrapper.find('[data-testid=mcp-simple-forms-all]').setValue(true)
    await flushPromises()

    expect(wrapper.text()).toContain(he.mcp.simple.summary_limits)
    await wrapper.find('[data-testid=mcp-consent-approve]').trigger('click')
    expect(flow.current.decide).toHaveBeenCalledWith('approve', {
      account_grants: ['context.read'],
      workspaces: [{
        workspace_id: 42,
        grants: ['workspaces.read', 'forms.metadata.read', 'submissions.read', 'submissions.aggregate', 'data.sensitive.read'],
        forms: null,
      }],
    }, null)
  })

  it('opens the full editor from the simple choice, and keeps its review and confirmation', async () => {
    const wrapper = render()
    await flushPromises()
    await checkboxByLabel(wrapper, 'טופס בדיקה').setValue(true)
    await flushPromises()
    await wrapper.find('[data-testid=mcp-consent-advanced-toggle]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid=mcp-consent-advanced-toggle]').attributes('aria-expanded')).toBe('true')
    const editor = wrapper.findComponent(McpAuthorityEditor)
    expect(editor.props('modelValue')).toEqual({
      account_grants: ['context.read'],
      workspaces: [{ workspace_id: 42, grants: ['workspaces.read', 'forms.metadata.read'], forms: [{ form_id: 81, field_ids: null }] }],
    })
    expect(wrapper.find('[data-testid=mcp-consent-approve]').exists()).toBe(false)
    await buttonByText(wrapper, he.mcp.review_access).trigger('click')
    await flushPromises()
    const approve = wrapper.find('[data-testid=mcp-consent-approve]')
    expect(approve.attributes('disabled')).toBeDefined()
    await checkboxByLabel(wrapper, he.mcp.confirm_exact_access).setValue(true)
    await approve.trigger('click')
    expect(flow.current.decide).toHaveBeenCalledWith('approve', editor.props('modelValue'), null)
  })

  it('returns from the full editor to the simple choice as the owner left it', async () => {
    const wrapper = render()
    await flushPromises()
    await checkboxByLabel(wrapper, 'טופס שני').setValue(true)
    await flushPromises()
    await wrapper.find('[data-testid=mcp-consent-advanced-toggle]').trigger('click')
    await flushPromises()
    await wrapper.find('[data-testid=mcp-consent-advanced-toggle]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid=mcp-consent-advanced-toggle]').attributes('aria-expanded')).toBe('false')
    expect(wrapper.findComponent(McpAuthorityEditor).exists()).toBe(false)
    expect((checkboxByLabel(wrapper, 'טופס שני').element as HTMLInputElement).checked).toBe(true)
    await wrapper.find('[data-testid=mcp-consent-approve]').trigger('click')
    expect(flow.current.decide).toHaveBeenCalledWith('approve', {
      account_grants: ['context.read'],
      workspaces: [{ workspace_id: 42, grants: ['workspaces.read', 'forms.metadata.read'], forms: [{ form_id: 82, field_ids: null }] }],
    }, null)
  })

  it('goes straight to the full editor when the request offers no read-only level', async () => {
    const wrapper = render(['account.read'])
    await flushPromises()

    expect(wrapper.findComponent(McpAuthorityEditor).exists()).toBe(true)
    expect(wrapper.find('[data-testid=mcp-simple-level-structure]').exists()).toBe(false)
    expect(wrapper.find('[data-testid=mcp-consent-advanced-toggle]').exists()).toBe(false)
  })

  it('lets the owner decline from the first screen', async () => {
    const wrapper = render()
    await flushPromises()
    await buttonByText(wrapper, he.mcp.deny).trigger('click')
    expect(flow.current.decide).toHaveBeenCalledWith('deny', { account_grants: [], workspaces: [] }, null)
  })
})
