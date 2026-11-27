// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { ref } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { activationBounds, activationSegment, creatorActivationPayload } from '../fixtures/creator-activation'
import he from '../../i18n/lang/he.json'
// @ts-expect-error Vue SFC import
import CreatorActivation from '../../components/backoffice/analytics/BackofficeCreatorActivation.vue'

const { get, download } = vi.hoisted(() => ({ get: vi.fn(), download: vi.fn() }))
vi.mock('~/api/base', () => ({ apiService: { get } }))
vi.mock('~/composables/query/forms/useFormsList', () => ({ useFormsListCache: vi.fn() }))
vi.mock('~/lib/backoffice/creator-activation.js', async (original) => ({
  ...await original<typeof import('../../lib/backoffice/creator-activation.js')>(),
  downloadCreatorActivation: download,
}))
vi.mock('vue-i18n', async (original) => ({
  ...await original<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))

function i18nStub() {
  return {
    locale: ref('he'),
    t: (key: string, params: Record<string, unknown> = {}) => {
      const message = key.split('.').reduce<any>((node, part) => node?.[part], he)
      return typeof message === 'string'
        ? message.replace(/\{(\w+)\}/g, (_match, part) => String(params[part] ?? `{${part}}`)) : key
    },
  }
}

const copy = he.admin.backoffice.creator_activation
const wrappers: VueWrapper[] = []
const clients: QueryClient[] = []

function mountReport() {
  const client = new QueryClient()
  clients.push(client)
  const wrapper = mount(CreatorActivation, {
    global: {
      plugins: [[VueQueryPlugin, { queryClient: client }]],
      stubs: {
        TextInput: {
          props: ['id', 'name', 'modelValue', 'nativeType', 'label', 'help'],
          emits: ['update:modelValue'],
          template: '<div><label :for="id">{{ label }}</label><input :id="id" :name="name" :type="nativeType || \'text\'" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)"><p>{{ help }}</p></div>',
        },
        UButton: {
          props: ['type', 'loading', 'disabled'],
          template: '<button :type="type || \'button\'" :disabled="disabled || loading"><slot /></button>',
        },
        UAlert: {
          props: ['title', 'description'],
          template: '<div><h4>{{ title }}</h4><p>{{ description }}</p></div>',
        },
        USkeleton: { template: '<div />' },
        UPagination: {
          props: ['page'],
          emits: ['update:page'],
          template: '<button type="button" data-testid="next-segments" @click="$emit(\'update:page\', page + 1)">Next</button>',
        },
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

async function select(wrapper: VueWrapper, values = { from: '2026-08-01', to: '2026-08-29', as_of: activationBounds.as_of }) {
  await wrapper.get('[data-testid="activation-from"] input').setValue(values.from)
  await wrapper.get('[data-testid="activation-to"] input').setValue(values.to)
  await wrapper.get('[data-testid="activation-as-of"] input').setValue(values.as_of)
}

async function apply(wrapper: VueWrapper) {
  await wrapper.get('[data-testid="activation-form"]').trigger('submit')
  await flushPromises()
}

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-09-09T12:00:00.999Z'))
  vi.stubGlobal('useI18n', i18nStub)
  get.mockReset().mockImplementation((_path, options) => Promise.resolve(creatorActivationPayload(options.params)))
  download.mockReset()
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  clients.splice(0).forEach(client => { client.unmount(); client.clear() })
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('explicit creator activation snapshots', () => {
  it('is initially idle, labels the timezone and exclusive end, and makes no request while editing', async () => {
    const wrapper = mountReport()
    expect(wrapper.get('[data-testid="activation-idle"]').text()).toBe(copy.idle)
    expect(wrapper.text()).toContain('Asia/Jerusalem')
    expect(wrapper.text()).toContain(copy.to)
    await select(wrapper)
    expect(get).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="activation-export"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-testid="activation-refresh"]').attributes('disabled')).toBeDefined()
    for (const input of wrapper.findAll('input')) {
      expect(wrapper.find(`label[for="${input.attributes('id')}"]`).exists()).toBe(true)
    }
  })

  it('shows exact applied UTC bounds and the server’s mature denominators, not cumulative funnel ratios', async () => {
    const wrapper = mountReport()
    await select(wrapper)
    await apply(wrapper)
    expect(get.mock.calls[0][1].params).toEqual(activationBounds)
    const bounds = wrapper.get('[data-testid="activation-snapshot-bounds"]').text()
    for (const value of Object.values(activationBounds)) expect(bounds).toContain(value)
    expect(wrapper.get('[data-testid="activation-cohort-count"]').text()).toBe('10')
    const d7 = wrapper.get('[data-testid="activation-totals-d7"]')
    expect(d7.get('[data-metric="eligible_accounts"]').text()).toBe('8')
    expect(d7.get('[data-metric="immature_accounts"]').text()).toBe('2')
    expect(d7.get('[data-metric="accounts_created"]').text()).toBe('6')
    expect(d7.get('[data-metric="accounts_published"]').text()).toBe('3')
    expect(d7.get('[data-metric="accounts_completed_response"]').text()).toBe('2')
    expect(d7.get('[data-testid="activation-rate"]').text()).toBe('25%')
    expect(wrapper.get('[data-testid="activation-totals-d30"] [data-metric="eligible_accounts"]').text()).toBe('2')
    expect(wrapper.text()).toContain(copy.history_note)
    expect(wrapper.text()).toContain('completed-response-creators-v1')
    expect(wrapper.text()).not.toContain('admin.backoffice.')
  })

  it('keeps source, source basis, original channel and capture provenance separate without drill-down links', async () => {
    const wrapper = mountReport()
    await select(wrapper)
    await apply(wrapper)
    const rows = wrapper.findAll('[data-testid="activation-segment"]')
    const chatgpt = rows.find(row => row.get('[data-testid="activation-source"]').text() === 'chatgpt.com')!
    expect(chatgpt.get('[data-testid="activation-source-basis"]').text()).toBe(copy.source_basis_first_referrer_domain)
    expect(chatgpt.get('[data-testid="activation-original-channel"]').text()).toBe(he.admin.backoffice.channels.social)
    expect(chatgpt.text()).toContain(copy.capture_coverage_legacy_or_unknown)
    expect(chatgpt.text()).toContain(copy.payload_source_legacy_utm)
    expect(chatgpt.text()).toContain(copy.landing_family_tools)
    const direct = rows.find(row => row.text().includes(copy.source_unknown))!
    expect(direct.get('[data-testid="activation-original-channel"]').text()).toBe(he.admin.backoffice.channels.direct)
    expect(direct.text()).toContain(copy.source_basis_unknown)
    expect(wrapper.get('[data-testid="activation-source-note"]').text()).toBe(copy.source_note)
    expect(wrapper.findAll('a')).toHaveLength(0)
  })

  it('contains wide tables in keyboard-focusable local scrollers and changes horizons without fetching', async () => {
    const wrapper = mountReport()
    await select(wrapper)
    await apply(wrapper)
    for (const key of ['activation-totals-scroll', 'activation-segments-scroll']) {
      const region = wrapper.get(`[data-testid="${key}"]`)
      expect(region.classes()).toContain('overflow-x-auto')
      expect(region.classes()).toContain('max-w-full')
      expect(region.attributes('tabindex')).toBe('0')
      expect(region.attributes('role')).toBe('region')
      expect(region.attributes('aria-label')).toBeTruthy()
      expect(region.find('caption').exists()).toBe(true)
    }
    await wrapper.get('[data-testid="activation-horizon-d30"]').trigger('click')
    expect(get).toHaveBeenCalledOnce()
    expect(wrapper.get('[data-testid="activation-horizon-d30"]').attributes('aria-pressed')).toBe('true')
    expect(wrapper.get('[data-testid="activation-evidence"]').text()).toContain(copy.horizon_d30)
    expect(wrapper.get('[data-testid="activation-segment"] [data-metric="eligible_accounts"]').text()).toBe('1')
    expect(wrapper.get('[data-testid="activation-evidence"] [data-metric="undated_completed_responses"]').text()).toBe('1')
  })

  it('distinguishes an empty eligible cohort from immature and zero-observed horizons', async () => {
    get.mockResolvedValueOnce(creatorActivationPayload(activationBounds, []))
    const empty = mountReport()
    await select(empty)
    await apply(empty)
    expect(empty.get('[data-testid="activation-empty"]').text()).toBe(copy.no_accounts)
    expect(empty.get('[data-testid="activation-totals-d7"] [data-testid="activation-rate"]').text()).toBe('—')
    expect(empty.get('[data-testid="activation-totals-d7"] [data-testid="activation-outcome"]').text()).toBe(copy.outcome_no_eligible)

    const immature = activationSegment(2, {}, { as_of: [2, 2, 1, 1], d7: [0, 0, 0, 0], d30: [0, 0, 0, 0] })
    get.mockResolvedValueOnce(creatorActivationPayload(activationBounds, [immature]))
    const young = mountReport()
    await select(young)
    await apply(young)
    expect(young.find('[data-testid="activation-empty"]').exists()).toBe(false)
    expect(young.get('[data-testid="activation-totals-d7"] [data-testid="activation-rate"]').text()).toBe('—')
    expect(young.get('[data-testid="activation-totals-d7"] [data-testid="activation-outcome"]').text()).toBe(copy.outcome_immature)

    const zero = activationSegment(2, {}, { as_of: [2, 2, 0, 0], d7: [2, 2, 0, 0], d30: [0, 0, 0, 0] })
    get.mockResolvedValueOnce(creatorActivationPayload(activationBounds, [zero]))
    const unobserved = mountReport()
    await select(unobserved)
    await apply(unobserved)
    expect(unobserved.get('[data-testid="activation-totals-d7"] [data-testid="activation-rate"]').text()).toBe('0%')
    expect(unobserved.get('[data-testid="activation-totals-d7"] [data-testid="activation-outcome"]').text()).toBe(copy.outcome_zero_observed)
    expect(unobserved.get('[data-testid="activation-evidence"] [data-metric="forms_without_publication_evidence"]').text()).toBe('2')
    expect(unobserved.get('[data-testid="activation-evidence"] [data-metric="undated_completed_responses"]').text()).toBe('2')
  })

  it('uses loading rather than zeroes, and does not export a response against edits made in flight', async () => {
    let resolve: (payload: unknown) => void = () => {}
    get.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    const wrapper = mountReport()
    await select(wrapper)
    await wrapper.get('[data-testid="activation-form"]').trigger('submit')
    expect(wrapper.get('[data-testid="activation-loading"]').attributes('aria-busy')).toBe('true')
    expect(wrapper.find('[data-testid="creator-activation-results"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="activation-export"]').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-testid="activation-from"] input').setValue('2026-08-02')
    resolve(creatorActivationPayload())
    await flushPromises()
    expect(wrapper.get('[data-testid="activation-pending-edits"]').text()).toBe(copy.pending_edits)
    expect(wrapper.get('[data-testid="activation-snapshot-bounds"]').text()).toContain(activationBounds.from)
    expect(wrapper.get('[data-testid="activation-export"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-testid="activation-refresh"]').attributes('disabled')).toBeDefined()
    expect(get).toHaveBeenCalledOnce()
  })

  it('blocks stale exports for pending edits, restores the applied snapshot and exports without refetching', async () => {
    const wrapper = mountReport()
    await select(wrapper)
    await apply(wrapper)
    await wrapper.get('[data-testid="activation-to"] input').setValue('2026-08-30')
    await wrapper.get('[data-testid="activation-export"]').trigger('click')
    expect(download).not.toHaveBeenCalled()
    expect(get).toHaveBeenCalledOnce()
    await wrapper.get('[data-testid="activation-restore"]').trigger('click')
    expect(wrapper.find('[data-testid="activation-pending-edits"]').exists()).toBe(false)
    await wrapper.get('[data-testid="activation-export"]').trigger('click')
    await flushPromises()
    expect(download).toHaveBeenCalledOnce()
    expect(download.mock.calls[0][1]).toEqual(activationBounds)
    expect(download.mock.calls[0][0].totals.d7.activation.denominator).toBe(8)
    expect(get).toHaveBeenCalledOnce()
  })

  it('refreshes an unchanged cutoff; setting now is only a draft change until Apply', async () => {
    const wrapper = mountReport()
    await select(wrapper)
    await apply(wrapper)
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-09-10T13:04:05.987Z'))
    await wrapper.get('[data-testid="activation-refresh"]').trigger('click')
    await flushPromises()
    expect(get).toHaveBeenCalledTimes(2)
    expect(get.mock.calls[1][1].params).toEqual(activationBounds)
    await wrapper.get('[data-testid="activation-set-now"]').trigger('click')
    expect(get).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[data-testid="activation-pending-edits"]').exists()).toBe(true)
    await apply(wrapper)
    expect(get.mock.calls[2][1].params.as_of).toBe('2026-09-10T13:04:05Z')
  })

  it.each([
    [{ from: '2026-08-29', to: '2026-08-01', as_of: activationBounds.as_of }, copy.validation_order],
    [{ from: '2026-08-01', to: '2026-08-29', as_of: '2026-09-10T12:00:00Z' }, copy.validation_future],
    [{ from: '2026-08-01', to: '2026-08-29', as_of: '2026-08-01T12:00:00Z' }, copy.validation_observation_before_end],
    [{ from: '2026-08-01', to: '2026-08-29', as_of: '2026-09-09T12:00:00.000Z' }, copy.validation_timestamp],
    [{ from: '2026-01-01', to: '2026-08-29', as_of: activationBounds.as_of }, copy.validation_signup_span],
    [{ from: '2025-08-01', to: '2025-08-29', as_of: activationBounds.as_of }, copy.validation_observation_span],
  ])('validates pending bounds without an API request: %s', async (values, message) => {
    const wrapper = mountReport()
    await select(wrapper, values)
    await apply(wrapper)
    expect(wrapper.get('[data-testid="activation-validation"]').text()).toContain(message)
    expect(get).not.toHaveBeenCalled()
  })

  it.each([
    [401, undefined, copy.error_unauthenticated_title],
    [403, undefined, copy.error_forbidden_title],
    [422, undefined, copy.error_bounds_title],
    [422, { errors: { from: ['Narrow the cohort: maximum 50000 forms per report.'] } }, copy.error_oversized_title],
    [429, undefined, copy.error_throttled_title],
    [500, undefined, copy.error_request_title],
  ])('shows a truthful HTTP %s failure, never raw error text or an empty cohort', async (status, data, title) => {
    get.mockRejectedValueOnce({ statusCode: status, message: 'private-person@example.invalid', data })
    const wrapper = mountReport()
    await select(wrapper)
    await apply(wrapper)
    expect(wrapper.get('[data-testid="activation-error"]').text()).toContain(title)
    expect(wrapper.text()).not.toContain('private-person@example.invalid')
    expect(wrapper.find('[data-testid="activation-empty"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="creator-activation-results"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="activation-export"]').attributes('disabled')).toBeDefined()
    expect(get).toHaveBeenCalledOnce()
  })

  it('hides cached data and disables export after a failed refresh, until an explicit successful retry', async () => {
    const wrapper = mountReport()
    await select(wrapper)
    await apply(wrapper)
    get.mockRejectedValueOnce(new Error('Network failed'))
    await wrapper.get('[data-testid="activation-refresh"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="activation-error"]').text()).toContain(copy.error_request_title)
    expect(wrapper.find('[data-testid="creator-activation-results"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="activation-export"]').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-testid="activation-refresh"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="activation-error"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="activation-export"]').attributes('disabled')).toBeUndefined()
    expect(get).toHaveBeenCalledTimes(3)
  })

  it('does not render a successful but malformed report with a null denominator', async () => {
    const payload = creatorActivationPayload()
    payload.totals.d7.activation.denominator = null
    get.mockResolvedValueOnce(payload)
    const wrapper = mountReport()
    await select(wrapper)
    await apply(wrapper)
    expect(wrapper.get('[data-testid="activation-error"]').text()).toContain(copy.error_invalid_response_title)
    expect(wrapper.find('[data-testid="creator-activation-results"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="activation-export"]').attributes('disabled')).toBeDefined()
  })

  it('paginates locally while exporting every aggregate segment', async () => {
    get.mockResolvedValueOnce(creatorActivationPayload(activationBounds, Array.from({ length: 26 }, () => activationSegment())))
    const wrapper = mountReport()
    await select(wrapper)
    await apply(wrapper)
    expect(wrapper.findAll('[data-testid="activation-segment"]')).toHaveLength(25)
    await wrapper.get('[data-testid="next-segments"]').trigger('click')
    expect(wrapper.findAll('[data-testid="activation-segment"]')).toHaveLength(1)
    await wrapper.get('[data-testid="activation-export"]').trigger('click')
    await flushPromises()
    expect(download.mock.calls[0][0].segments).toHaveLength(26)
    expect(get).toHaveBeenCalledOnce()
  })

  it('reports a download failure and clears it on a successful export retry without refetching', async () => {
    download.mockImplementationOnce(() => { throw new Error('Blob unavailable') })
    const wrapper = mountReport()
    await select(wrapper)
    await apply(wrapper)
    await wrapper.get('[data-testid="activation-export"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="activation-export-error"]').text()).toContain(copy.export_error)
    await wrapper.get('[data-testid="activation-export"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="activation-export-error"]').exists()).toBe(false)
    expect(download).toHaveBeenCalledTimes(2)
    expect(get).toHaveBeenCalledOnce()
  })
})
