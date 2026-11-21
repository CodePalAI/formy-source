// @vitest-environment nuxt
//
// The batch fill tab, mounted whole: the real page and workbench over a mocked
// API, after a round (rows carry their last response) and during one (created,
// failed and waiting rows), on a desktop and on a phone.
//
// A binding that throws while rendering leaves the tab's body empty in
// production, with nothing on screen to say why. That is how a key that
// useSubmissionPdf never returned (`pending`) shipped and blanked the tab for
// every form that had had a round. `nuxt.config.ts` drops `@nuxt/ui` under
// VITEST, so its components do not render here, but every binding the page and
// its own components evaluate still does, which is what this pins.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises } from '@vue/test-utils'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { ref } from 'vue'
import template from '~/data/templates/content/building-committee-receipt-template.json'

enableAutoUnmount(afterEach)

const mobile = ref(false)
const state = ref<Record<string, unknown> | null>(null)
const run = ref<Record<string, unknown> | null>(null)

vi.mock('@vueuse/core', async importOriginal => ({
  ...await importOriginal<typeof import('@vueuse/core')>(),
  useMediaQuery: () => mobile,
}))
vi.mock('~/api/batch-fill', () => ({
  batchFillApi: {
    state: vi.fn(async () => state.value),
    saveList: vi.fn(),
    deleteList: vi.fn(),
    normalize: vi.fn(),
    check: vi.fn(),
    runs: {
      list: vi.fn(async () => ({ runs: [] })),
      get: vi.fn(async () => ({ run: run.value })),
      create: vi.fn(),
      retry: vi.fn(),
      resume: vi.fn(),
      cancel: vi.fn(),
    },
  },
}))
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: ref({ id: 1, is_readonly: false, plan_tier: 'lite' }) }),
}))
vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn(), confirm: vi.fn() }),
}))
vi.mock('~/composables/useOpnSeoMeta', () => ({ useOpnSeoMeta: vi.fn() }))
// A PDF that never arrives keeps its row's download in flight.
vi.mock('~/api/forms', async (importOriginal) => {
  const actual = await importOriginal<typeof import('~/api/forms')>()
  return {
    ...actual,
    formsApi: {
      ...actual.formsApi,
      submissions: { ...actual.formsApi.submissions, pdfLink: vi.fn(() => new Promise(() => {})) },
    },
  }
})

// The three dialogs switch between a drawer and a modal or side panel through
// @nuxt/ui components imported from #components, which the VITEST build leaves
// out. They only render once opened; the tab itself is what is under test.
const { dialogStub } = vi.hoisted(() => ({
  dialogStub: (name: string) => async () => {
    const { defineComponent, h } = await import('vue')
    return { default: defineComponent({ name, inheritAttrs: false, setup: () => () => h('div', { 'data-stub': name }) }) }
  },
}))
vi.mock('~/components/batch-fill/BatchFillConfirm.vue', dialogStub('BatchFillConfirm'))
vi.mock('~/components/batch-fill/BatchFillImport.vue', dialogStub('BatchFillImport'))
vi.mock('~/components/batch-fill/BatchFillPreview.vue', dialogStub('BatchFillPreview'))

import BatchFillPage from '../../pages/forms/[slug]/show/batch-fill.vue'

type Field = { id: string, type: string, [key: string]: unknown }

const structure = (template as { template: { structure: { properties: Field[], [key: string]: unknown } } }).template.structure
const properties = structure.properties
  .map(field => (field.id === 'bcr-receipt-number' ? { ...field, generates_auto_increment_id: true, hidden: true } : field))

const form = {
  ...structure,
  id: 559,
  slug: 'qa-receipts',
  title: 'QA בדיקת קבלות',
  workspace_id: 1,
  definition_revision: 3,
  layout_rtl: true,
  pdf_settings: { enabled: true },
  properties,
}

function row(key: string, name: string, apartment: string, amount: number, last: Record<string, unknown> | null) {
  return {
    key,
    position: Number(key.slice(1)) - 1,
    values: { 'bcr-payer-name': name, 'bcr-apartment': apartment, 'bcr-amount': amount },
    source: 'paste',
    contact_id: null,
    problems: {},
    last,
  }
}

function stateWith(overrides: Record<string, unknown> = {}) {
  return {
    enabled: true,
    entitled: true,
    plan: { target_plan: 'lite', trial_withheld: false },
    form_revision: 3,
    eligibility: { eligible: true, blockers: [], capacity: { max: null, used: 2, remaining: null } },
    fields: {
      writable: properties.filter(field => !field.type.startsWith('nf-') && field.id !== 'bcr-receipt-number').map(field => field.id),
      automatic: ['bcr-receipt-number'],
      running_number: {
        field_id: 'bcr-receipt-number',
        field_name: 'מספר קבלה',
        next: 'QA-001046',
        upcoming: ['QA-001046', 'QA-001047', 'QA-001048'],
      },
    },
    list: {
      version: 2,
      columns: ['bcr-payer-name', 'bcr-apartment', 'bcr-amount'],
      missing_columns: [],
      rows: [
        row('r1', 'משה כהן', '1', 350, { submission_id: 1529, created_at: '2026-10-19T13:20:00+00:00', number: 'QA-001044' }),
        row('r2', 'דנה לוי', '2', 350, { submission_id: 1530, created_at: '2026-10-19T13:20:05+00:00', number: 'QA-001045' }),
        row('r3', 'אבי מזרחי', '3', 420, null),
      ],
      updated_at: '2026-10-19T13:00:00+00:00',
      updated_by: { id: 1, name: 'Tomer' },
    },
    active_run: null,
    last_run: {
      uuid: '6f1d2c1e-6a3b-4b8e-9d0c-1a2b3c4d5e6f',
      created_at: '2026-10-19T13:19:58+00:00',
      shared_values: { 'bcr-payment-date': '2026-10-19', 'bcr-method': 'מזומן' },
    },
    previous_run: null,
    limits: { max_list_rows: 1000, max_list_columns: 30, max_run_rows: 500, max_cell_length: 500 },
    ...overrides,
  }
}

const activeRun = {
  uuid: '0b7a8f5e-2c4d-4e6f-8a1b-3c5d7e9f1a2b',
  status: 'running',
  pause_reason: null,
  resume_at: null,
  total: 3,
  created_count: 1,
  failed_count: 1,
  options: {},
  form_revision: 3,
  created_by: { id: 1, name: 'Tomer' },
  created_at: '2026-10-19T14:00:00+00:00',
  started_at: '2026-10-19T14:00:01+00:00',
  finished_at: null,
  items: [
    { id: 1, position: 0, row_key: 'r1', status: 'created', submission_id: 1531, submission_created_at: '2026-10-19T14:00:02+00:00', number: 'QA-001046', errors: null, overridden: [], values: null },
    { id: 2, position: 1, row_key: 'r2', status: 'failed', submission_id: null, submission_created_at: null, number: null, errors: { 'bcr-amount': ['The amount is required.'] }, overridden: [], values: { 'bcr-amount': '' } },
    { id: 3, position: 2, row_key: 'r3', status: 'pending', submission_id: null, submission_created_at: null, number: null, errors: null, overridden: [], values: null },
  ],
}

async function mountTab() {
  const wrapper = await mountSuspended(BatchFillPage, {
    props: { form },
    global: { mocks: { $t: (key: string) => key, $te: () => true } },
  })
  await vi.waitFor(async () => {
    await flushPromises()
    expect(wrapper.find('[data-testid="batch-fill-bar"]').exists()).toBe(true)
  })
  return wrapper
}

describe('batch fill tab, mounted whole', () => {
  let renderErrors: unknown[]

  beforeEach(() => {
    renderErrors = []
    run.value = null
    const app = useNuxtApp().vueApp
    app.config.errorHandler = (error) => {
      renderErrors.push(error)
    }
  })

  for (const device of ['desktop', 'phone'] as const) {
    describe(`on a ${device}`, () => {
      beforeEach(() => {
        mobile.value = device === 'phone'
      })

      it('renders the list after a round, each row with its last response', async () => {
        state.value = stateWith()
        const wrapper = await mountTab()

        expect(renderErrors).toEqual([])
        expect(wrapper.find('[data-testid="batch-fill-tab"]').exists()).toBe(true)
        expect(wrapper.find(device === 'phone' ? '[data-testid="batch-fill-cards"]' : '[data-testid="batch-fill-grid"]').exists()).toBe(true)
        if (device === 'phone') expect(wrapper.text()).toContain('משה כהן')
      })

      it('renders a round in progress, with created, failed and waiting rows', async () => {
        state.value = stateWith({ active_run: activeRun })
        run.value = activeRun
        const wrapper = await mountTab()

        expect(renderErrors).toEqual([])
        expect(wrapper.find(device === 'phone' ? '[data-testid="batch-fill-cards"]' : '[data-testid="batch-fill-grid"]').exists()).toBe(true)
        expect(wrapper.find('[data-testid="batch-fill-stop"]').exists()).toBe(true)
        if (device === 'phone') expect(wrapper.text()).toContain('QA-001046')
      })
    })
  }

  // The tab passes the grid the responses whose PDF is on its way, so a row's
  // PDF button shows it is busy. It read a key useSubmissionPdf never returned:
  // the production build threw and blanked the tab, while this runtime only
  // handed the grid nothing, so the busy row is what this pins.
  it('tells the grid which created row is fetching its PDF', async () => {
    mobile.value = false
    state.value = stateWith({ active_run: activeRun })
    run.value = activeRun
    const wrapper = await mountTab()
    const grid = wrapper.findComponent({ name: 'BatchFillGrid' })

    expect([...grid.props('pdfPendingIds') as Set<number>]).toEqual([])
    grid.vm.$emit('pdf', activeRun.items[0])
    await flushPromises()

    expect([...grid.props('pdfPendingIds') as Set<number>]).toEqual([1531])
  })
})
