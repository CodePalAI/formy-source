import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import McpAuthorityEditor from '~/components/mcp/McpAuthorityEditor.vue'
import McpFieldScope from '~/components/mcp/McpFieldScope.vue'
import McpGrantPicker from '~/components/mcp/McpGrantPicker.vue'
import McpClientIdentity from '~/components/mcp/McpClientIdentity.vue'
import McpAuthoritySummary from '~/components/mcp/McpAuthoritySummary.vue'
import McpConnectionsPage from '~/pages/settings/mcp/index.vue'
import he from '../../i18n/lang/he.json'
import { emptyMcpAuthority } from '~/lib/mcp/authority.js'
import { projectMcpFields } from '~/lib/mcp/selectors.js'
import { mcpError } from '~/lib/mcp/errors.js'
import { authorityFixture, connectionFixture, consentFixture, formFixture } from '../utils/mcp-fixtures'

const { selectors, connections } = vi.hoisted(() => ({
  selectors: { current: null },
  connections: { current: null },
}))
vi.mock('~/composables/query/useMcpSelectors', () => ({ useMcpSelectors: () => selectors.current }))
vi.mock('~/composables/query/useMcpConnections', () => ({ useMcpConnections: () => connections.current }))

function translate(key: string, params = {}) {
  const value = key.split('.').reduce((message, part) => message?.[part], he)
  if (typeof value !== 'string') return key
  return value.replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? `{${name}}`))
}

const buttonStub = {
  props: ['label', 'loading', 'disabled', 'to'],
  template: '<button :disabled="disabled || loading"><slot>{{ label }}</slot></button>',
}
const radioStub = {
  props: ['modelValue', 'items', 'disabled'],
  emits: ['update:modelValue'],
  template: `<div><label v-for="item in items" :key="item.value"><input type="radio" :value="item.value"
    :checked="modelValue === item.value" :disabled="disabled || item.disabled"
    @change="$emit('update:modelValue', item.value)">{{ item.label }}</label></div>`,
}
const stubs = {
  UButton: buttonStub,
  URadioGroup: radioStub,
  UBadge: { template: '<span><slot /></span>' },
  UModal: {
    props: ['open', 'title', 'description'],
    template: '<section v-if="open" role="dialog"><h2>{{ title }}</h2><p>{{ description }}</p><slot name="body" /><slot name="footer" /></section>',
  },
  Icon: true,
  // The trail is its own contract, covered by dashboard-breadcrumb-coverage.
  // It renders through `$t`, which this mount does not install.
  AppBreadcrumbs: true,
}

function query(data) {
  return {
    data: ref(data), isPending: ref(false), isError: ref(false), isFetching: ref(false), error: ref(null),
    refetch: vi.fn(),
  }
}

function checkboxByLabel(wrapper, label: string) {
  const inputLabel = wrapper.findAll('label').find(item => item.text() === label)
  expect(inputLabel, label).toBeTruthy()
  const input = wrapper.findAll('input[type=checkbox]').find(item => item.attributes('id') === inputLabel.attributes('for'))
  expect(input, label).toBeTruthy()
  return input!
}

function buttonByText(wrapper, text: string) {
  const button = wrapper.findAll('button').find(item => item.text() === text)
  expect(button, text).toBeTruthy()
  return button!
}

const mounted = []
function render(component, options = {}) {
  const wrapper = mount(component, { ...options, global: { stubs, ...options.global } })
  mounted.push(wrapper)
  return wrapper
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('useI18n', () => ({
    locale: ref('he'),
    t: translate,
    te: key => translate(key) !== key,
  }))
  selectors.current = {
    workspaces: vi.fn(() => query([{ id: 42, name: 'סביבת עבודה לבדיקה' }])),
    forms: vi.fn(() => query({ forms: [{ id: 81, title: 'טופס בדיקה', workspace_id: 42 }], has_more: false })),
    fields: vi.fn(() => query(projectMcpFields(formFixture(), 42, 81))),
  }
  const listQuery = query({ connections: [connectionFixture()], has_more: false })
  const detailQuery = query(null)
  const reduce = { isPending: ref(false), mutateAsync: vi.fn() }
  const revoke = { isPending: ref(false), mutateAsync: vi.fn() }
  connections.current = {
    session: { problem: ref(null), generation: ref(0) },
    list: vi.fn(() => listQuery), detail: vi.fn(() => detailQuery),
    reduce: vi.fn(() => reduce), revoke: vi.fn(() => revoke),
  }
})

afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
  vi.unstubAllGlobals()
})

describe('MCP identity and authority presentation', () => {
  it('renders untrusted client metadata as text, not HTML, links or remote images', () => {
    const wrapper = render(McpClientIdentity, { props: { client: consentFixture().client } })
    expect(wrapper.text()).toContain('<img src=x onerror=alert(1)>')
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('a').exists()).toBe(false)
    expect(wrapper.find('bdi[dir=ltr]').text()).toBe(consentFixture().client.id)
    expect(wrapper.text()).toContain(he.mcp.unverified_client)
  })

  it('shows explicit no-access separately from all forms and all fields', async () => {
    const authority = authorityFixture()
    authority.workspaces[0].forms[0].field_ids = []
    const wrapper = render(McpAuthoritySummary, { props: { authority } })
    expect(wrapper.text()).toContain(he.mcp.no_fields_summary)
    expect(wrapper.text()).not.toContain(he.mcp.all_fields_summary)
    authority.workspaces[0].forms[0].field_ids = null
    await wrapper.setProps({ authority: structuredClone(authority) })
    expect(wrapper.text()).toContain(he.mcp.all_fields_summary)
    authority.workspaces[0].forms = null
    await wrapper.setProps({ authority: structuredClone(authority) })
    expect(wrapper.text()).toContain(he.mcp.all_forms_summary)
  })

  it('shows no default grants, labels inputs, explains risk and supports keyboard toggling', async () => {
    const wrapper = render(McpGrantPicker, { props: {
      modelValue: [], grants: consentFixture().requested_grants, legend: 'Permissions',
    } })
    expect(wrapper.findAll('input[type=checkbox]').every(input => !input.element.checked)).toBe(true)
    const input = checkboxByLabel(wrapper, he.mcp.grants.submissions_read)
    expect(wrapper.text()).toContain(he.mcp.warnings.disclosure)
    await input.trigger('keydown', { key: ' ' })
    await nextTick()
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([['submissions.read']])
  })

  it('does not offer unknown purposes as identifier-only permission choices', () => {
    const wrapper = render(McpGrantPicker, { props: {
      modelValue: [], grants: [{ value: 'future.permission', category: 'domain' }], legend: 'Permissions',
    } })
    expect(wrapper.find('input').element.disabled).toBe(true)
    expect(wrapper.text()).toContain(he.mcp.unknown_grant)
  })
})

describe('MCP explicit resource selection', () => {
  it('adds a selected workspace and form with zero grants and zero fields, never implied wildcards', async () => {
    const authority = ref(emptyMcpAuthority())
    const wrapper = render(defineComponent({
      setup: () => () => h(McpAuthorityEditor, {
        modelValue: authority.value, 'onUpdate:modelValue': value => { authority.value = value },
        grants: consentFixture().requested_grants, session: {},
      }),
    }))
    expect(authority.value).toEqual(emptyMcpAuthority())
    await checkboxByLabel(wrapper, 'סביבת עבודה לבדיקה').setValue(true)
    await flushPromises()
    expect(authority.value.workspaces).toEqual([{ workspace_id: 42, grants: [], forms: [] }])
    await checkboxByLabel(wrapper, 'טופס בדיקה').setValue(true)
    await flushPromises()
    expect(authority.value.workspaces[0].forms).toEqual([{ form_id: 81, field_ids: [] }])
    expect(authority.value.account_grants).toEqual([])
  })

  it('requires explicit parent metadata selection before a group-local child and never selects siblings', async () => {
    const selection = ref({ form_id: 81, field_ids: [] })
    const wrapper = render(defineComponent({
      setup: () => () => h(McpFieldScope, {
        modelValue: selection.value, 'onUpdate:modelValue': value => { selection.value = value },
        workspaceId: 42, session: {},
      }),
    }))
    expect(selectors.current.fields.mock.calls[0][2].value).toBe(false)
    await buttonByText(wrapper, he.mcp.choose_fields).trigger('click')
    await nextTick()
    const child = checkboxByLabel(wrapper, 'סכום')
    expect(child.element.disabled).toBe(true)
    await checkboxByLabel(wrapper, 'פריטים').setValue(true)
    await nextTick()
    expect(selection.value.field_ids).toEqual(['items'])
    expect(child.element.disabled).toBe(false)
    await child.setValue(true)
    await nextTick()
    expect(selection.value.field_ids).toEqual(['items', 'items::amount'])
    expect(checkboxByLabel(wrapper, 'כמות').element.disabled).toBe(true)
    await checkboxByLabel(wrapper, 'פריטים').setValue(false)
    await nextTick()
    expect(selection.value.field_ids).toEqual([])
  })

  it('allows all fields only through an explicit action and disallows expansion in a reduction', async () => {
    const wrapper = render(McpFieldScope, { props: {
      modelValue: { form_id: 81, field_ids: [] }, workspaceId: 42, session: {},
    } })
    await wrapper.find('input[value=all]').setValue(true)
    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual([{ form_id: 81, field_ids: null }])
    await wrapper.setProps({ ceiling: ['name'] })
    expect(wrapper.find('input[value=all]').element.disabled).toBe(true)
    await buttonByText(wrapper, he.mcp.choose_fields).trigger('click')
    expect(wrapper.findAll('input[type=checkbox]')).toHaveLength(1)
    expect(wrapper.text()).toContain('שם')
  })

  it('renders selector failures explicitly rather than pretending there are no workspaces', () => {
    const failed = query(null)
    failed.isError.value = true
    failed.error.value = mcpError('network_error')
    selectors.current.workspaces.mockReturnValue(failed)
    const wrapper = render(McpAuthorityEditor, { props: {
      modelValue: emptyMcpAuthority(), grants: consentFixture().requested_grants, session: {},
    } })
    expect(wrapper.find('[role=alert]').text()).toContain(he.mcp.errors.network_error)
    expect(wrapper.text()).not.toContain(he.mcp.no_workspaces)
  })
})

describe('MCP connection management', () => {
  it('opening exact access is read-only and triggers no detail or mutation network operation', async () => {
    const wrapper = render(McpConnectionsPage)
    await wrapper.find('summary').trigger('click')
    expect(connections.current.detail).toHaveBeenCalledTimes(1)
    expect(connections.current.detail.mock.calls[0][0].value).toBeNull()
    expect(connections.current.reduce().mutateAsync).not.toHaveBeenCalled()
    expect(connections.current.revoke().mutateAsync).not.toHaveBeenCalled()
    expect(wrapper.attributes('dir')).toBe('rtl')
  })

  it('shows the honest empty state and does not put connections behind a PAT paywall', () => {
    connections.current.list().data.value = { connections: [], has_more: false }
    const wrapper = render(McpConnectionsPage)
    expect(wrapper.text()).toContain(he.mcp.empty_title)
    expect(wrapper.text()).toContain(he.mcp.plan_limits)
  })

  it('turns the empty state into a guided connection with the server address and one vendor at a time', async () => {
    localStorage.removeItem('formy:mcp:connect-vendor')
    connections.current.list().data.value = { connections: [], has_more: false }
    const wrapper = render(McpConnectionsPage)
    await flushPromises()
    const radios = wrapper.findAll('input[type=radio][name]')
    expect(radios.map(radio => radio.attributes('value'))).toEqual(['claude', 'chatgpt', 'cursor', 'vscode', 'claude-code'])
    expect(radios[0].element.checked).toBe(true)
    expect(wrapper.find('code').text()).toMatch(/\/mcp$/)
    expect(wrapper.text()).toContain('Add custom connector')
    expect(wrapper.text()).not.toContain('→')
    expect(wrapper.text()).toContain(he.mcp.connect.waiting)
    expect(wrapper.text()).not.toContain(he.mcp.disconnect_effect)

    await radios[2].setValue(true)
    const install = wrapper.findAllComponents(buttonStub).find(button => button.text().includes(he.mcp.connect.add_cursor))
    expect(install?.props('to')).toMatch(/^cursor:\/\/anysphere\.cursor-deeplink\/mcp\/install\?name=formy&config=/)
    expect(wrapper.text()).not.toContain('Add custom connector')
    expect(localStorage.getItem('formy:mcp:connect-vendor')).toBe('cursor')

    await radios[4].setValue(true)
    expect(wrapper.find('code').text()).toMatch(/^claude mcp add --transport http formy .+\/mcp$/)
  })

  it('offers form creation only when the server can actually create drafts', async () => {
    localStorage.setItem('formy:mcp:connect-vendor', 'claude')
    connections.current.list().data.value = { connections: [], has_more: false, capabilities: { draft_authoring: false } }
    const wrapper = render(McpConnectionsPage)
    await flushPromises()
    expect(wrapper.text()).toContain(he.mcp.connections_intro_read)
    expect(wrapper.text()).toContain(he.mcp.connect.prompt_3_read)
    expect(wrapper.text()).toContain(he.mcp.connect.prompts_help_read)
    expect(wrapper.text()).not.toContain(he.mcp.connect.prompt_3)
    expect(wrapper.text()).not.toContain(he.mcp.connections_intro)

    connections.current.list().data.value = { connections: [], has_more: false, capabilities: { draft_authoring: true } }
    await flushPromises()
    expect(wrapper.text()).toContain(he.mcp.connections_intro)
    expect(wrapper.text()).toContain(he.mcp.connect.prompt_3)
    expect(wrapper.text()).toContain(he.mcp.connect.prompts_help)
    expect(wrapper.text()).not.toContain(he.mcp.connect.prompt_3_read)
  })

  it('walks ChatGPT through adding Formy as a custom MCP server plugin', async () => {
    localStorage.setItem('formy:mcp:connect-vendor', 'chatgpt')
    connections.current.list().data.value = { connections: [], has_more: false }
    const wrapper = render(McpConnectionsPage)
    await flushPromises()
    // OpenAI's current Plugins flow: no developer mode before the server is added.
    const steps = wrapper.findAll('ol > li').map(step => step.text())
    expect(steps[0]).toContain('Plugins')
    expect(steps[0]).toContain('Add custom MCP server')
    for (const label of ['Connection', 'OAuth', 'I understand and want to continue', 'Create as a plugin']) {
      expect(steps.join('\n')).toContain(label)
    }
    expect(steps.join('\n')).not.toContain('Developer mode')
    expect(wrapper.text()).not.toContain('Server URL')
    expect(wrapper.text()).not.toContain('Security and login')
    // Accounts still on the older screens are told where developer mode lives.
    for (const label of ['Settings', 'Apps', 'Advanced settings', 'Developer mode']) {
      expect(wrapper.text()).toContain(label)
    }
    expect(wrapper.text()).toContain(he.mcp.connect.chatgpt_req)
    expect(wrapper.find('code').text()).toMatch(/\/mcp$/)
  })

  it('walks Claude through the OAuth client step before connecting', async () => {
    localStorage.setItem('formy:mcp:connect-vendor', 'claude')
    connections.current.list().data.value = { connections: [], has_more: false }
    const wrapper = render(McpConnectionsPage)
    await flushPromises()
    const steps = wrapper.findAll('ol > li').map(step => step.text())
    expect(steps).toHaveLength(6)
    expect(steps[1]).toContain('+ Add')
    expect(steps[2]).toContain('Continue')
    for (const label of ['Continue', 'OAuth client', 'Use Claude\'s published identity', 'Add']) {
      expect(steps[3]).toContain(label)
    }
    expect(steps[4]).toContain('Connect')
    expect(wrapper.text()).toContain('Organization settings')
  })

  it('polls only while nothing is connected, and announces a connection that arrives', async () => {
    const listQuery = connections.current.list()
    listQuery.data.value = { connections: [], has_more: false }
    const wrapper = render(McpConnectionsPage)
    const options = connections.current.list.mock.calls.at(-1)[1]
    expect(options.refetchOnWindowFocus).toBe(true)
    expect(options.refetchInterval({ state: { data: { connections: [] } } })).toBe(5000)
    expect(options.refetchInterval({ state: { data: { connections: [connectionFixture()] } } })).toBe(false)

    listQuery.data.value = { connections: [connectionFixture()], has_more: false }
    await flushPromises()
    const name = connectionFixture().client.name
    expect(wrapper.text()).toContain(translate('mcp.connect.connected_title', { name }))
    expect(wrapper.text()).toContain(he.mcp.connect.title_more)
  })

  it('requires explicit revocation confirmation, keeps failed operations visible and does not claim success', async () => {
    const mutation = connections.current.revoke()
    mutation.mutateAsync.mockRejectedValueOnce(mcpError('network_error'))
    const wrapper = render(McpConnectionsPage)
    await buttonByText(wrapper, he.mcp.disconnect).trigger('click')
    expect(wrapper.find('[role=dialog]').text()).toContain(he.mcp.disconnect_effect)
    expect(mutation.mutateAsync).not.toHaveBeenCalled()
    await buttonByText(wrapper, he.mcp.confirm_disconnect).trigger('click')
    await flushPromises()
    expect(wrapper.find('[role=alert]').text()).toContain(he.mcp.errors.network_error)
    expect(wrapper.find('[role=status]').text()).toBe('')
    mutation.mutateAsync.mockResolvedValueOnce(undefined)
    await buttonByText(wrapper, he.mcp.confirm_disconnect).trigger('click')
    await flushPromises()
    expect(wrapper.find('[role=dialog]').exists()).toBe(false)
    expect(wrapper.find('[role=status]').text()).toContain(he.mcp.disconnected)
  })

  it('requires review before reducing access and reloads after a version conflict', async () => {
    const detail = connections.current.detail()
    const mutation = connections.current.reduce()
    const wrapper = render(McpConnectionsPage)
    await buttonByText(wrapper, he.mcp.reduce_access).trigger('click')
    detail.data.value = connectionFixture()
    await flushPromises()
    const dialog = wrapper.find('[role=dialog]')
    await checkboxByLabel(dialog, he.mcp.grants.account_read).setValue(false)
    await buttonByText(dialog, he.mcp.review_reduction).trigger('click')
    expect(mutation.mutateAsync).not.toHaveBeenCalled()
    mutation.mutateAsync.mockRejectedValueOnce(mcpError('consent_conflict', 409))
    await buttonByText(dialog, he.mcp.save_reduction).trigger('click')
    await flushPromises()
    expect(wrapper.find('[role=alert]').text()).toContain(he.mcp.errors.consent_conflict)
    expect(buttonByText(dialog, he.mcp.save_reduction).element.disabled).toBe(true)
    detail.refetch.mockResolvedValue({ data: detail.data.value, error: null })
    await buttonByText(dialog, he.mcp.reload_access).trigger('click')
    await flushPromises()
    expect(checkboxByLabel(dialog, he.mcp.grants.account_read).element.checked).toBe(true)
    expect(wrapper.find('[role=alert]').exists()).toBe(false)
  })
})
