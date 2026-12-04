// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { defineComponent, h, nextTick, ref } from 'vue'
import { SelectContent, SelectItem, SelectItemText, SelectRoot, SelectTrigger, SelectValue, SelectViewport } from 'reka-ui'
import AnnualReportsPage from '../../pages/annual-reports/index.vue'

const api = vi.hoisted(() => ({
  list: vi.fn(),
  get: vi.fn(),
  create: vi.fn(),
  resend: vi.fn(),
  cancel: vi.fn(),
  downloadSigned: vi.fn(),
}))
vi.mock('~/api/annualReports', () => ({ annualReportsApi: api }))
vi.mock('~/composables/annual-report/useAnnualReportGate', async () => {
  const { ref } = await import('vue')
  return {
    useAnnualReportGate: () => ({
      workspaceId: ref(7),
      ready: ref(true),
      enabled: ref(true),
      canWrite: ref(true),
      limits: ref({ max_bytes: 25 * 1024 * 1024, max_pages: 100 }),
      smsAvailable: ref(false),
      statements: ref(null),
      query: { data: ref({ enabled: true, pdf_available: true }) },
    }),
  }
})
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('useAlert', () => () => ({ success: vi.fn(), error: vi.fn() }))
mockNuxtImport('useRoute', () => () => ({ query: {} }))
mockNuxtImport('useRouter', () => () => ({ replace: vi.fn() }))
vi.stubGlobal('useI18n', () => ({ t: (key: string) => key, locale: { value: 'he' } }))
vi.mock('vue-i18n', async original => ({
  ...await original<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key, locale: { value: 'he' } }),
}))

// The nuxt project drops @nuxt/ui. USelect renders each item through reka-ui's
// SelectItem, which throws on an empty-string value; the component left behind
// then throws "Cannot read properties of null (reading 'type')" when the page
// unmounts. Render the real SelectItem so both would surface here.
const RekaSelect = defineComponent({
  name: 'RekaSelect',
  props: { modelValue: { type: [String, Number], default: undefined }, items: { type: Array, default: () => [] } },
  emits: ['update:modelValue'],
  setup(props, { emit }) {
    return () => h(SelectRoot, { 'modelValue': props.modelValue, 'onUpdate:modelValue': (value: unknown) => emit('update:modelValue', value) }, {
      default: () => [
        h(SelectTrigger, null, { default: () => h(SelectValue) }),
        h(SelectContent, null, { default: () => h(SelectViewport, null, { default: () => (props.items as Array<{ label: string, value: string }>).map(item => h(SelectItem, { key: item.value, value: item.value }, { default: () => h(SelectItemText, null, { default: () => item.label }) })) }) }),
      ],
    })
  },
})

const stubs = {
  USelect: RekaSelect,
  UInput: { props: ['modelValue'], emits: ['update:modelValue'], template: '<input :value="modelValue" @input="$emit(`update:modelValue`, $event.target.value)" />' },
  UButton: { props: ['disabled'], template: '<button :disabled="disabled"><slot /></button>' },
  UBadge: { template: '<span><slot /></span>' },
  UModal: { props: ['open'], template: '<div v-if="open"><slot name="content" /></div>' },
  NuxtLink: { template: '<a><slot /></a>' },
  AppBreadcrumbs: { template: '<nav />' },
  AnnualReportCreateModal: { template: '<div />' },
  AnnualReportDetails: { template: '<div />' },
}

function render() {
  return mount(AnnualReportsPage, { global: { stubs } })
}

beforeEach(() => {
  Object.values(api).forEach(mock => mock.mockReset())
  api.list.mockResolvedValue({
    data: [{ id: '9b1c0b5e-1111-4111-8111-111111111111', client_name: 'ישראלה ישראלי', client_email: 'client@example.test', status: 'sent', file_name: 'report.pdf', page_count: 3 }],
    meta: { current_page: 1, last_page: 1, total: 1 },
  })
})

describe('annual reports page', () => {
  it('opens and leaves the page without either error the QA crawl saw', async () => {
    // As in a development build, where nothing swallows the error: the empty
    // value threw on the way in ("A <SelectItem /> must have a value prop…"),
    // and the half-mounted select threw again on the way out ("Cannot read
    // properties of null (reading 'type')").
    const errors: string[] = []
    const Host = defineComponent({
      setup: () => ({ shown: ref(false) }),
      render() { return this.shown ? h(AnnualReportsPage) : h('div') },
    })
    const host = mount(Host, { global: { stubs, config: { errorHandler: (error: unknown) => { throw error } } } })

    for (const shown of [true, false]) {
      host.vm.shown = shown
      await nextTick().catch((error: Error) => errors.push(error.message))
      await flushPromises()
      if (shown) {
        const select = host.findComponent(RekaSelect)
        expect(select.exists()).toBe(true)
        expect((select.props('items') as Array<{ value: string }>).map(item => item.value)).not.toContain('')
        expect(host.text()).toContain('ישראלה ישראלי')
      }
    }

    expect(errors).toEqual([])
    expect(host.findComponent(RekaSelect).exists()).toBe(false)
  })

  it('lists every status by default and only the chosen one after a pick, never sending the "all" choice', async () => {
    const wrapper = render()
    await flushPromises()
    expect(api.list).toHaveBeenLastCalledWith(7, { search: '', status: undefined, page: 1 })

    const select = wrapper.findComponent(RekaSelect)
    select.vm.$emit('update:modelValue', 'signed')
    await flushPromises()
    expect(api.list).toHaveBeenLastCalledWith(7, { search: '', status: 'signed', page: 1 })

    select.vm.$emit('update:modelValue', 'all')
    await flushPromises()
    expect(api.list).toHaveBeenLastCalledWith(7, { search: '', status: undefined, page: 1 })
    expect(api.list.mock.calls.every(([, query]) => !['all', ''].includes(query.status))).toBe(true)
  })
})
