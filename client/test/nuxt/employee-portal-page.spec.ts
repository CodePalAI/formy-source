// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { reactive } from 'vue'
// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import PortalPage from '../../pages/k/[token].vue'

const TOKEN = 'A'.repeat(48)

const { api, routeState, router } = vi.hoisted(() => ({
  api: {
    show: vi.fn(),
    contract: vi.fn(),
    draft: vi.fn(),
    submit: vi.fn(),
    upload: vi.fn(),
    bundle: vi.fn(),
    file: vi.fn(),
    removeFile: vi.fn(),
    confirmBundle: vi.fn(),
  },
  routeState: { current: null as null | { params: Record<string, string>, query: Record<string, string>, path: string } },
  router: {
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    resolve: vi.fn(() => ({ path: '/k/x', query: {} })),
  },
}))

vi.mock('~/api/employeePortal', () => ({ employeePortalApi: api }))
mockNuxtImport('useRoute', () => () => routeState.current)
mockNuxtImport('useRouter', () => () => router)
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('onBeforeRouteLeave', () => () => {})

const translate = (key: string, params?: unknown) => (params && typeof params === 'object'
  ? `${key}:${JSON.stringify(params)}`
  : key)
const i18n = () => ({ t: translate, locale: { value: 'he' }, setLocale: vi.fn() })
vi.stubGlobal('useI18n', i18n)
vi.mock('vue-i18n', async original => ({
  ...await original<typeof import('vue-i18n')>(),
  useI18n: i18n,
}))

function station(id: number, name: string, kind: string, state: string) {
  return { id, document_type_id: id, key: `k${id}`, index: String(100 + id), name, kind, signature_mode: 'none', state, required: true, due_date: null }
}

function item(id: number, name: string, kind: string, state = 'missing', extra: Record<string, unknown> = {}) {
  return {
    id,
    station: station(id, name, kind, state),
    kind,
    signature_mode: 'none',
    state,
    required: true,
    due_date: null,
    days_left: null,
    instructions: null,
    example: null,
    consent_text: null,
    parts: [],
    fields: [],
    draft: null,
    data: null,
    rejection_reason: null,
    files: [],
    pension: null,
    ...extra,
  }
}

function payload(overrides: Record<string, unknown> = {}) {
  return {
    org: { name: 'גן השקמה', logo_url: null },
    hire: { first_name: 'נועה', full_name: 'נועה לוי', id_last4: '6782' },
    scope: 'case',
    scoped_item_id: null,
    expires_at: '2026-12-01T00:00:00Z',
    contract: { type_name: 'סייעת', role: 'סייעת', hourly_rate: 40, start_date: '2026-11-01', site: null, has_document: false },
    progress: { done: 1, total: 3 },
    completed: false,
    items: [
      item(1, 'חוזה העסקה', 'contract', 'approved'),
      item(2, 'פרטים אישיים', 'fill', 'missing', {
        fields: [{ id: 'city', type: 'text', name: 'עיר מגורים', required: true }],
      }),
      item(3, 'צילום תעודת זהות', 'upload'),
    ],
    bundles: [],
    ...overrides,
  }
}

function visit(query: Record<string, string> = {}, token = TOKEN) {
  routeState.current = reactive({ params: { token }, query, path: `/k/${token}` })
  return mount(PortalPage, {
    global: {
      mocks: { $t: translate },
      stubs: {
        UButton: {
          props: ['label', 'disabled', 'loading'],
          emits: ['click'],
          template: '<button :disabled="disabled" @click="$emit(`click`, $event)">{{ label }}<slot /></button>',
        },
        UIcon: true,
        Icon: true,
        UModal: true,
      },
    },
  })
}

beforeEach(() => {
  Object.values(api).forEach(mock => mock.mockReset())
  Object.values(router).forEach(mock => mock.mockClear())
})

describe('employee portal page', () => {
  it('rejects a malformed link without asking the server', async () => {
    const wrapper = visit({}, 'short')
    await flushPromises()

    expect(api.show).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('employees.portal.notice.invalid.title')
  })

  it('shows the route home with the next station named on the primary action', async () => {
    api.show.mockResolvedValue(payload())
    const wrapper = visit()
    await flushPromises()

    expect(api.show).toHaveBeenCalledWith(TOKEN)
    const text = wrapper.text()
    expect(text).toContain('employees.portal.greeting:{"name":"נועה"}')
    expect(text).toContain('employees.portal.handed_in:{"done":1,"total":3}')
    expect(text).toContain('employees.portal.continue:{"name":"פרטים אישיים"}')
    expect(wrapper.find('.employee-portal').attributes('dir')).toBe('rtl')
    expect(wrapper.find('.employee-portal').attributes('lang')).toBe('he')
  })

  it('opens a station as a step through the query, so back works', async () => {
    api.show.mockResolvedValue(payload())
    const wrapper = visit()
    await flushPromises()

    const cta = wrapper.findAll('button').find(button => button.text().includes('employees.portal.continue'))
    await cta!.trigger('click')

    expect(router.push).toHaveBeenCalledWith({ query: { step: '2' } })
  })

  it('renders the step named in the query', async () => {
    api.show.mockResolvedValue(payload())
    const wrapper = visit({ step: '2' })
    await flushPromises()

    expect(wrapper.find('[data-portal-heading]').text()).toContain('פרטים אישיים')
    expect(wrapper.find('input').exists()).toBe(true)
  })

  it('summarises what is missing instead of sending an incomplete form', async () => {
    api.show.mockResolvedValue(payload())
    const wrapper = visit({ step: '2' })
    await flushPromises()

    expect(wrapper.find('button[type="submit"]').text()).toContain('employees.portal.submit.fill')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(api.submit).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('employees.portal.errors.summary')
    expect(wrapper.find('input').attributes('aria-invalid')).toBe('true')
  })

  it('sends the answers and returns to the route', async () => {
    api.show.mockResolvedValue(payload())
    api.draft.mockResolvedValue({ saved_at: '2026-11-01T10:00:00Z' })
    api.submit.mockResolvedValue({
      item: item(2, 'פרטים אישיים', 'fill', 'submitted'),
      progress: { done: 2, total: 3 },
      completed: false,
    })
    const wrapper = visit({ step: '2' })
    await flushPromises()

    await wrapper.find('input').setValue('חיפה')
    expect(wrapper.find('button[type="submit"]').text()).toContain('employees.portal.submit.fill')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(api.submit).toHaveBeenCalledWith(TOKEN, 2, expect.objectContaining({ answers: { city: 'חיפה' } }))
    expect(router.replace).toHaveBeenCalledWith({ query: {} })
  })

  it('drops a step that is not on this route', async () => {
    api.show.mockResolvedValue(payload())
    visit({ step: '999' })
    await flushPromises()

    expect(router.replace).toHaveBeenCalledWith({ query: {} })
  })

  it('says the link is no longer valid on a 404, naming nobody', async () => {
    api.show.mockRejectedValue({ status: 404, data: { message: 'not_found' } })
    const wrapper = visit()
    await flushPromises()

    expect(wrapper.text()).toContain('employees.portal.notice.invalid.title')
    expect(wrapper.text()).not.toContain('גן השקמה')
  })

  it('asks for a moment when rate limited', async () => {
    api.show.mockRejectedValue({ status: 429, data: { message: 'Too Many Attempts.' } })
    const wrapper = visit()
    await flushPromises()

    expect(wrapper.text()).toContain('employees.portal.notice.rate_limited.title')
  })

  it('shows the completion screen once everything is handed in', async () => {
    api.show.mockResolvedValue(payload({
      completed: true,
      progress: { done: 3, total: 3 },
      items: [
        item(1, 'חוזה העסקה', 'contract', 'approved'),
        item(2, 'פרטים אישיים', 'fill', 'review'),
        item(3, 'צילום תעודת זהות', 'upload', 'submitted'),
      ],
    }))
    const wrapper = visit()
    await flushPromises()

    expect(wrapper.text()).toContain('employees.portal.done.title')
  })

  it('opens a fix link straight on its one item', async () => {
    api.show.mockResolvedValue(payload({
      scope: 'item',
      scoped_item_id: 3,
      items: [item(3, 'צילום תעודת זהות', 'upload', 'rejected', { rejection_reason: 'התמונה מטושטשת' })],
    }))
    const wrapper = visit()
    await flushPromises()

    expect(wrapper.find('[data-portal-heading]').text()).toContain('צילום תעודת זהות')
    expect(wrapper.text()).toContain('התמונה מטושטשת')
    expect(wrapper.text()).not.toContain('employees.portal.continue')
  })

  it('does not offer a bundle the hire already confirmed', async () => {
    api.show.mockResolvedValue(payload({ bundles: [{ id: 'b1', status: 'filed', page_count: 2 }] }))
    api.file.mockResolvedValue({ file: { id: 'b1', status: 'filed' }, pages: [{ id: 1, confirmed: true }, { id: 2, confirmed: true }] })
    const wrapper = visit()
    await flushPromises()

    expect(api.file).toHaveBeenCalledWith(TOKEN, 'b1')
    expect(wrapper.text()).not.toContain('employees.portal.bundles.pending')
  })

  it('offers a filed bundle that still waits for the hire', async () => {
    api.show.mockResolvedValue(payload({ bundles: [{ id: 'b1', status: 'filed', page_count: 2 }] }))
    api.file.mockResolvedValue({ file: { id: 'b1', status: 'filed' }, pages: [{ id: 1, confirmed: false }] })
    const wrapper = visit()
    await flushPromises()

    expect(wrapper.text()).toContain('employees.portal.bundles.pending')
  })
})
