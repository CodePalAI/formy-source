// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { computed, ref } from 'vue'
import he from '../../i18n/lang/he.json'

enableAutoUnmount(afterEach)

/**
 * The studio's audit page: the contract's promised trail of uploads,
 * downloads, requests and approvals, for the workspace's admins only. A
 * question shows as asked, never by its text, and staff by their role.
 */

const { listApi, exportApi, workspace, alertError } = vi.hoisted(() => ({
  listApi: vi.fn(),
  exportApi: vi.fn(),
  workspace: { __v_isRef: true, value: null as Record<string, unknown> | null },
  alertError: vi.fn(),
}))

vi.mock('~/api/studio', () => ({
  studioApi: { audit: { list: listApi, exportCsv: exportApi } },
}))

vi.mock('~/composables/studio/useStudioGate', () => ({
  useStudioGate: () => ({
    workspace: computed(() => workspace.value),
    workspaceId: computed(() => (workspace.value?.id as number | undefined) ?? null),
  }),
}))

vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: computed(() => workspace.value) }),
}))

mockNuxtImport('useAlert', () => () => ({ success: vi.fn(), error: alertError, warning: vi.fn(), confirm: vi.fn() }))
mockNuxtImport('useChildBreadcrumbs', () => () => {})
mockNuxtImport('useOpnSeoMeta', () => () => {})

/** The real Hebrew locale file, with vue-i18n's two-branch plural rule. */
function translate(key: string, params: Record<string, unknown> = {}, plural?: number) {
  const resolved = key.split('.').reduce<unknown>((node, segment) => (
    node && typeof node === 'object' ? (node as Record<string, unknown>)[segment] : undefined
  ), he as unknown)
  if (typeof resolved !== 'string') return key
  const branches = resolved.split(' | ')
  const text = branches.length > 1 && plural !== undefined ? branches[plural === 1 ? 0 : 1] : resolved
  return text.replace(/\{(\w+)\}/g, (_match, name: string) => String(params[name] ?? ''))
}

function i18nStub() {
  return {
    locale: ref('he'),
    t: translate,
    te: (key: string) => translate(key) !== key,
  }
}

vi.mock('vue-i18n', async importOriginal => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))
vi.stubGlobal('useI18n', i18nStub)

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import AuditPage from '../../pages/studio/audit.vue'

const stubs = {
  NuxtLink: {
    props: ['to'],
    template: '<a :href="`/${to.name}/${to.params?.id ?? \'\'}`"><slot /></a>',
  },
  UButton: {
    props: ['label', 'disabled', 'loading'],
    template: '<button type="button" v-bind="$attrs" :disabled="disabled">{{ label }}</button>',
  },
  USelect: { props: ['modelValue', 'items'], template: '<select v-bind="$attrs" />' },
  UInput: {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template: '<input v-bind="$attrs" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)">',
  },
  UFormField: { props: ['label', 'error'], template: '<label><slot /><span v-if="error" class="field-error">{{ error }}</span></label>' },
  UAlert: { props: ['description'], template: '<div role="note">{{ description }}</div>' },
  UIcon: true,
  USkeleton: true,
  UPagination: true,
  DashboardErrorState: { props: ['title'], template: '<div data-testid="error-state">{{ title }}</div>' },
}

const ROWS = [
  {
    id: '30',
    action: 'studio.chat.asked',
    group: 'requests',
    actor: { type: 'member', name: 'דנה לוי', id: 4 },
    target: { type: 'turn', id: null, label: null },
    details: { surface: 'library', length: 42 },
    occurred_at: '2026-11-03T08:15:00+00:00',
  },
  {
    id: '29',
    action: 'studio.document.downloaded',
    group: 'downloads',
    actor: { type: 'staff', name: null, id: null },
    target: { type: 'document', id: 'doc-1', label: 'בקשה לקבלת מענק' },
    details: { version: 3, format: 'pdf' },
    occurred_at: '2026-11-03T08:10:00+00:00',
  },
  {
    id: '28',
    action: 'studio.document.deleted',
    group: 'changes',
    actor: { type: 'member', name: 'דנה לוי', id: 4 },
    target: { type: 'document', id: 'doc-2', label: 'טופס ישן' },
    details: {},
    occurred_at: '2026-11-02T12:00:00+00:00',
  },
]

function page(rows = ROWS) {
  return {
    data: rows,
    meta: { current_page: 1, last_page: 1, per_page: 50, total: rows.length },
    groups: ['uploads', 'downloads', 'requests', 'approvals', 'changes', 'settings'],
    actors: [{ id: 4, name: 'דנה לוי' }],
  }
}

let client: QueryClient

function mountPage() {
  return mount(AuditPage as never, {
    global: { plugins: [[VueQueryPlugin, { queryClient: client }]], stubs },
  })
}

beforeEach(() => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  workspace.value = { id: 7, is_admin: true, features: { activity_log: true } }
  for (const mock of [listApi, exportApi, alertError]) mock.mockReset()
  listApi.mockResolvedValue(page())
})

describe('studio audit page', () => {
  it('shows who did what, a question only as asked and staff only by role', async () => {
    const wrapper = mountPage()
    await flushPromises()

    expect(listApi).toHaveBeenCalledWith(7, { page: 1 }, expect.objectContaining({ signal: expect.anything() }))

    const question = wrapper.get('[data-testid="studio-audit-row-30"]').text()
    expect(question).toContain('שאלה או בקשה')
    expect(question).toContain('דנה לוי')
    expect(question).toContain('בספרייה · 42 תווים')

    const download = wrapper.get('[data-testid="studio-audit-row-29"]')
    expect(download.text()).toContain('הורדת טופס')
    expect(download.text()).toContain('צוות Formy')
    expect(download.text()).toContain('PDF · גרסה 3')
    expect(download.get('a').attributes('href')).toBe('/studio-documents-id/doc-1')

    // A form the row deleted is named, not linked.
    const deleted = wrapper.get('[data-testid="studio-audit-row-28"]')
    expect(deleted.text()).toContain('טופס ישן')
    expect(deleted.find('a').exists()).toBe(false)

    expect(wrapper.text()).toContain('3 פעולות')
    expect(wrapper.text()).toContain(he.studio.audit.scope_note)
  })

  it('stays closed, without asking the API, to a member who is not an admin', async () => {
    workspace.value = { id: 7, is_admin: false, features: { activity_log: true } }
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.find('[data-testid="studio-audit-unavailable"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="studio-audit-export"]').exists()).toBe(false)
    expect(listApi).not.toHaveBeenCalled()
  })

  it('stays closed to a workspace no contract gives an activity log', async () => {
    workspace.value = { id: 7, is_admin: true, features: { activity_log: false } }
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.find('[data-testid="studio-audit-unavailable"]').exists()).toBe(true)
    expect(listApi).not.toHaveBeenCalled()
  })

  it('says it is closed when the API refuses', async () => {
    listApi.mockRejectedValue(Object.assign(new Error('forbidden'), { status: 403 }))
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.find('[data-testid="studio-audit-unavailable"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="error-state"]').exists()).toBe(false)
  })

  it('tells an empty log from a filter that matches nothing', async () => {
    listApi.mockResolvedValue(page([]))
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.get('[data-testid="studio-audit-empty"]').text()).toContain(he.studio.audit.empty.title)

    await wrapper.get('[data-testid="studio-audit-from"]').setValue('2026-11-01')
    await flushPromises()
    expect(listApi).toHaveBeenLastCalledWith(7, { from: '2026-11-01', page: 1 }, expect.anything())
    expect(wrapper.get('[data-testid="studio-audit-empty"]').text()).toContain(he.studio.audit.no_results)
  })

  it('refuses a range that ends before it starts, without asking the API', async () => {
    const wrapper = mountPage()
    await flushPromises()
    listApi.mockClear()

    await wrapper.get('[data-testid="studio-audit-from"]').setValue('2026-11-05')
    await wrapper.get('[data-testid="studio-audit-to"]').setValue('2026-11-01')
    await flushPromises()

    expect(wrapper.text()).toContain(he.studio.audit.filters.range_invalid)
    expect(wrapper.get('[data-testid="studio-audit-export"]').attributes('disabled')).toBeDefined()
    expect(listApi).not.toHaveBeenCalledWith(7, expect.objectContaining({ to: '2026-11-01' }), expect.anything())
  })

  it('downloads the filtered trail as a CSV in the reader’s language', async () => {
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:audit'), revokeObjectURL: vi.fn() })
    const clicks: string[] = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push(this.download)
    })
    exportApi.mockResolvedValue(new Blob(['\uFEFFתאריך ושעה'], { type: 'text/csv' }))

    const wrapper = mountPage()
    await flushPromises()
    await wrapper.get('[data-testid="studio-audit-from"]').setValue('2026-11-01')
    await wrapper.get('[data-testid="studio-audit-export"]').trigger('click')
    await flushPromises()

    expect(exportApi).toHaveBeenCalledWith(7, { from: '2026-11-01', locale: 'he' })
    expect(clicks).toHaveLength(1)
    expect(clicks[0]).toMatch(/^יומן-ביקורת-סטודיו-\d{4}-\d{2}-\d{2}\.csv$/)
    expect(alertError).not.toHaveBeenCalled()
    click.mockRestore()
  })
})
