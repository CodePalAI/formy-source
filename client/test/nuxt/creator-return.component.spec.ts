// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { ref } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { creatorReturnBounds, creatorReturnPayload, creatorReturnSegment } from '../fixtures/creator-return'
import he from '../../i18n/lang/he.json'
// @ts-expect-error Vue SFC import
import CreatorReturn from '../../components/backoffice/analytics/BackofficeCreatorReturn.vue'

const { get, download } = vi.hoisted(() => ({ get: vi.fn(), download: vi.fn() }))
vi.mock('~/api/base', () => ({ apiService: { get } }))
vi.mock('~/composables/query/forms/useFormsList', () => ({ useFormsListCache: vi.fn() }))
vi.mock('~/lib/backoffice/creator-return.js', async (original) => ({
  ...await original<typeof import('../../lib/backoffice/creator-return.js')>(),
  downloadCreatorReturn: download,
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

const copy = he.admin.backoffice.creator_return
const shared = he.admin.backoffice.creator_activation
const wrappers: VueWrapper[] = []
const clients: QueryClient[] = []

function mountReport() {
  const client = new QueryClient()
  clients.push(client)
  const wrapper = mount(CreatorReturn, {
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
        UAlert: { props: ['title', 'description'], template: '<div><h4>{{ title }}</h4><p>{{ description }}</p></div>' },
        USkeleton: { template: '<div />' },
        UPagination: {
          props: ['page'],
          emits: ['update:page'],
          template: '<button type="button" data-testid="next-return-segments" @click="$emit(\'update:page\', page + 1)">Next</button>',
        },
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

async function openAndSelect(wrapper: VueWrapper, values = {
  from: '2026-08-01', to: '2026-08-28', history_from: '2026-07-01', as_of: creatorReturnBounds.as_of,
}) {
  if (!wrapper.find('[data-testid="return-form"]').exists()) await wrapper.get('[data-testid="return-toggle"]').trigger('click')
  for (const [field, value] of Object.entries(values)) {
    await wrapper.get(`[data-testid="return-${field.replaceAll('_', '-')}"] input`).setValue(value)
  }
}

async function apply(wrapper: VueWrapper) {
  await wrapper.get('[data-testid="return-form"]').trigger('submit')
  await flushPromises()
}

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-09-09T12:00:00.999Z'))
  vi.stubGlobal('useI18n', i18nStub)
  get.mockReset().mockImplementation((_path, options) => Promise.resolve(creatorReturnPayload(options.params)))
  download.mockReset()
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  clients.splice(0).forEach(client => { client.unmount(); client.clear() })
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('activation-anchored creator return panel', () => {
  it('applies a fully mature default cohort without moving the observation cutoff backward', async () => {
    get.mockImplementation((_path, options) => Promise.resolve(
      creatorReturnPayload(options.params, [creatorReturnSegment(2, 2, 1, 0)]),
    ))
    const wrapper = mountReport()
    await wrapper.get('[data-testid="return-toggle"]').trigger('click')
    expect(get).not.toHaveBeenCalled()
    await apply(wrapper)
    expect(get.mock.calls[0][1].params).toEqual({
      from: '2026-07-12T21:00:00Z',
      to: '2026-08-09T21:00:00Z',
      history_from: '2026-04-13T21:00:00Z',
      as_of: '2026-09-09T12:00:00Z',
    })
    expect(wrapper.get('[data-testid="return-total-rate"] [data-testid="return-rate"]').text()).toBe('50%')
  })

  it('starts closed and performs no hidden, opening or draft request', async () => {
    const wrapper = mountReport()
    expect(wrapper.get('[data-testid="return-toggle"]').attributes('aria-expanded')).toBe('false')
    expect(wrapper.find('[data-testid="return-form"]').exists()).toBe(false)
    expect(get).not.toHaveBeenCalled()
    await openAndSelect(wrapper)
    expect(wrapper.get('[data-testid="return-toggle"]').attributes('aria-expanded')).toBe('true')
    expect(wrapper.get('[data-testid="return-idle"]').text()).toBe(copy.idle)
    expect(wrapper.text()).toContain('Asia/Jerusalem')
    expect(wrapper.text()).toContain(copy.to)
    expect(wrapper.text()).toContain(copy.history_from_help)
    expect(get).not.toHaveBeenCalled()
    for (const input of wrapper.findAll('input')) expect(wrapper.find(`label[for="${input.attributes('id')}"]`).exists()).toBe(true)
  })

  it('sends four bounds with an exclusive next-midnight end and displays exact applied history', async () => {
    const wrapper = mountReport()
    await openAndSelect(wrapper)
    await apply(wrapper)
    expect(get).toHaveBeenCalledOnce()
    expect(get.mock.calls[0][0]).toBe('/admin/analytics/creator-return')
    expect(get.mock.calls[0][1].params).toEqual(creatorReturnBounds)
    for (const value of Object.values(creatorReturnBounds)) expect(wrapper.get('[data-testid="return-snapshot-bounds"]').text()).toContain(value)
    expect(wrapper.get('[data-metric="cohort_accounts"]').text()).toBe('9')
    expect(wrapper.get('[data-metric="mature_accounts"]').text()).toBe('5')
    expect(wrapper.get('[data-metric="immature_accounts"]').text()).toBe('4')
    expect(wrapper.get('[data-metric="observed_returning_accounts"]').text()).toBe('5')
    expect(wrapper.get('[data-metric="mature_returning_accounts"]').text()).toBe('3')
    expect(wrapper.get('[data-metric="immature_observed_returning_accounts"]').text()).toBe('2')
    expect(wrapper.get('[data-testid="return-total-rate"] [data-testid="return-rate"]').text()).toBe('60%')
    expect(wrapper.text()).not.toContain('admin.backoffice.')
    expect(wrapper.text()).not.toContain('D7')
  })

  it('makes discovery, first-ever uncertainty, early-anchor vetoes and coverage censoring explicit', async () => {
    const wrapper = mountReport()
    await openAndSelect(wrapper)
    await apply(wrapper)
    expect(wrapper.get('[data-testid="return-unseeded"]').text()).toBe(copy.unseeded_note)
    expect(wrapper.get('[data-testid="return-history-note"]').text()).toContain(copy.history_note.replace('{count}', '3'))
    expect(wrapper.text()).toContain(copy.interpretation_note)
    expect(wrapper.text()).toContain(copy.response_note)
    expect(wrapper.get('[data-selection="first_observed_before_history"]').text()).toBe('2')
    expect(wrapper.get('[data-selection="first_observed_between_history_and_cohort"]').text()).toBe('1')
    expect(wrapper.get('[data-population="eligible_candidate_accounts"]').text()).toBe('15')
    expect(wrapper.get('[data-coverage="undated_completed_responses"]').findAll('td').map(cell => cell.text())).toEqual(['1', '2'])
    expect(wrapper.get('[data-coverage="left_censored_accounts"]').findAll('td').map(cell => cell.text())).toEqual(['3', copy.not_reported])
  })

  it('preserves legacy ChatGPT social, unknown/direct distinctions and provenance without links', async () => {
    const wrapper = mountReport()
    await openAndSelect(wrapper)
    await apply(wrapper)
    const rows = wrapper.findAll('[data-testid="return-segment"]')
    const chatgpt = rows.find(row => row.get('[data-testid="return-source"]').text() === 'chatgpt.com')!
    expect(chatgpt.get('[data-testid="return-source-basis"]').text()).toBe(shared.source_basis_first_referrer_domain)
    expect(chatgpt.get('[data-testid="return-original-channel"]').text()).toBe(he.admin.backoffice.channels.social)
    expect(chatgpt.text()).toContain(shared.payload_source_legacy_utm)
    expect(chatgpt.text()).toContain(shared.capture_coverage_legacy_or_unknown)
    expect(rows.find(row => row.text().includes(shared.source_unknown))!.get('[data-testid="return-original-channel"]').text())
      .toBe(he.admin.backoffice.channels.direct)
    expect(wrapper.get('[data-testid="return-source-note"]').text()).toBe(shared.source_note)
    expect(wrapper.findAll('a')).toHaveLength(0)
  })

  it('distinguishes empty bounded discovery, immature observed returns, and measured mature zero returns', async () => {
    get.mockResolvedValueOnce(creatorReturnPayload(creatorReturnBounds, []))
    const empty = mountReport()
    await openAndSelect(empty)
    await apply(empty)
    expect(empty.get('[data-testid="return-empty"]').text()).toBe(copy.no_anchors)
    expect(empty.get('[data-testid="return-total-rate"] [data-testid="return-rate"]').text()).toBe('—')
    expect(empty.get('[data-testid="return-total-rate"] [data-testid="return-outcome"]').text()).toBe(copy.outcome_no_anchors)

    get.mockResolvedValueOnce(creatorReturnPayload(creatorReturnBounds, [creatorReturnSegment(2, 0, 0, 1)]))
    const immature = mountReport()
    await openAndSelect(immature)
    await apply(immature)
    expect(immature.find('[data-testid="return-empty"]').exists()).toBe(false)
    expect(immature.get('[data-metric="immature_observed_returning_accounts"]').text()).toBe('1')
    expect(immature.get('[data-testid="return-total-rate"] [data-testid="return-rate"]').text()).toBe('—')
    expect(immature.get('[data-testid="return-total-rate"] [data-testid="return-outcome"]').text()).toBe(copy.outcome_immature)

    get.mockResolvedValueOnce(creatorReturnPayload(creatorReturnBounds, [creatorReturnSegment(2, 2, 0)]))
    const zero = mountReport()
    await openAndSelect(zero)
    await apply(zero)
    expect(zero.get('[data-testid="return-total-rate"] [data-testid="return-rate"]').text()).toBe('0%')
    expect(zero.get('[data-testid="return-total-rate"] [data-testid="return-outcome"]').text()).toBe(copy.outcome_zero_observed)
  })

  it('blocks history-only pending exports and refreshes until Apply or restore', async () => {
    const wrapper = mountReport()
    await openAndSelect(wrapper)
    await apply(wrapper)
    await wrapper.get('[data-testid="return-history-from"] input').setValue('2026-06-30')
    expect(wrapper.get('[data-testid="return-pending-edits"]').text()).toBe(copy.pending_edits)
    expect(wrapper.get('[data-testid="return-refresh"]').attributes('disabled')).toBeDefined()
    expect(wrapper.get('[data-testid="return-export"]').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-testid="return-export"]').trigger('click')
    expect(download).not.toHaveBeenCalled()
    expect(get).toHaveBeenCalledOnce()
    await wrapper.get('[data-testid="return-restore"]').trigger('click')
    await wrapper.get('[data-testid="return-export"]').trigger('click')
    await flushPromises()
    expect(download.mock.calls[0][1]).toEqual(creatorReturnBounds)
    expect(get).toHaveBeenCalledOnce()
  })

  it('displays loading rather than zeroes and cannot export an in-flight response against newer history edits', async () => {
    let resolve: (payload: unknown) => void = () => {}
    get.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    const wrapper = mountReport()
    await openAndSelect(wrapper)
    await wrapper.get('[data-testid="return-form"]').trigger('submit')
    expect(wrapper.get('[data-testid="return-loading"]').attributes('aria-busy')).toBe('true')
    expect(wrapper.find('[data-testid="creator-return-results"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="return-toggle"]').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-testid="return-history-from"] input').setValue('2026-06-30')
    resolve(creatorReturnPayload())
    await flushPromises()
    expect(wrapper.get('[data-testid="return-snapshot-bounds"]').text()).toContain(creatorReturnBounds.history_from)
    expect(wrapper.get('[data-testid="return-export"]').attributes('disabled')).toBeDefined()
  })

  it('keeps cutoff/history fixed on refresh and closes/reopens without an automatic report', async () => {
    const wrapper = mountReport()
    await openAndSelect(wrapper)
    await apply(wrapper)
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-09-10T13:04:05.987Z'))
    await wrapper.get('[data-testid="return-refresh"]').trigger('click')
    await flushPromises()
    expect(get.mock.calls[1][1].params).toEqual(creatorReturnBounds)
    await wrapper.get('[data-testid="return-toggle"]').trigger('click')
    await wrapper.get('[data-testid="return-toggle"]').trigger('click')
    expect(get).toHaveBeenCalledTimes(2)
    await wrapper.get('[data-testid="return-set-now"]').trigger('click')
    expect(get).toHaveBeenCalledTimes(2)
    await apply(wrapper)
    expect(get.mock.calls[2][1].params).toEqual({ ...creatorReturnBounds, as_of: '2026-09-10T13:04:05Z' })
  })

  it.each([
    [{ history_from: '2026-08-02' }, copy.validation_history_order],
    [{ history_from: '2025-01-01' }, copy.validation_history_span],
    [{ from: '2026-08-29' }, copy.validation_order],
    [{ as_of: '2026-08-28T20:59:59Z' }, copy.validation_observation_before_end],
    [{ as_of: '2026-09-10T12:00:00Z' }, copy.validation_future],
    [{ as_of: '2026-09-09T12:00:00.000Z' }, copy.validation_timestamp],
  ])('rejects invalid history/activation choices without fetching: %s', async (changes, message) => {
    const wrapper = mountReport()
    await openAndSelect(wrapper, { from: '2026-08-01', to: '2026-08-28', history_from: '2026-07-01', as_of: creatorReturnBounds.as_of, ...changes })
    await apply(wrapper)
    expect(wrapper.get('[data-testid="return-validation"]').text()).toContain(message)
    expect(get).not.toHaveBeenCalled()
  })

  it.each([
    [401, undefined, copy.error_unauthenticated_title],
    [403, undefined, copy.error_forbidden_title],
    [422, undefined, copy.error_bounds_title],
    [422, { errors: { from: ['Narrow the cohort: maximum 50000 forms per report.'] } }, copy.error_oversized_title],
    [429, undefined, copy.error_throttled_title],
    [500, undefined, copy.error_request_title],
  ])('shows HTTP %s explicitly without raw error text or fake empty metrics', async (status, data, title) => {
    get.mockRejectedValueOnce({ statusCode: status, data, message: 'private-person@example.invalid' })
    const wrapper = mountReport()
    await openAndSelect(wrapper)
    await apply(wrapper)
    expect(wrapper.get('[data-testid="return-error"]').text()).toContain(title)
    expect(wrapper.text()).not.toContain('private-person@example.invalid')
    expect(wrapper.find('[data-testid="return-empty"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="creator-return-results"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="return-export"]').attributes('disabled')).toBeDefined()
    expect(get).toHaveBeenCalledOnce()
  })

  it('hides cached metrics after a failed refresh and rejects malformed successful responses', async () => {
    const wrapper = mountReport()
    await openAndSelect(wrapper)
    await apply(wrapper)
    get.mockRejectedValueOnce(new Error('Network failed'))
    await wrapper.get('[data-testid="return-refresh"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="return-error"]').text()).toContain(copy.error_request_title)
    expect(wrapper.find('[data-testid="creator-return-results"]').exists()).toBe(false)
    const invalid = creatorReturnPayload()
    invalid.totals.return_24h_30d.denominator = null
    get.mockResolvedValueOnce(invalid)
    await wrapper.get('[data-testid="return-refresh"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="return-error"]').text()).toContain(copy.error_invalid_response_title)
    expect(wrapper.get('[data-testid="return-export"]').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-testid="return-refresh"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="return-export"]').attributes('disabled')).toBeUndefined()
  })

  it('contains tables in labelled keyboard scrollers and exports all pages without refetching', async () => {
    get.mockResolvedValueOnce(creatorReturnPayload(creatorReturnBounds, Array.from({ length: 26 }, () => creatorReturnSegment())))
    const wrapper = mountReport()
    await openAndSelect(wrapper)
    await apply(wrapper)
    for (const key of ['return-segments-scroll', 'return-coverage-scroll']) {
      const region = wrapper.get(`[data-testid="${key}"]`)
      expect(region.classes()).toContain('overflow-x-auto')
      expect(region.classes()).toContain('max-w-full')
      expect(region.attributes('tabindex')).toBe('0')
      expect(region.attributes('role')).toBe('region')
      expect(region.attributes('aria-label')).toBeTruthy()
      expect(region.find('caption').exists()).toBe(true)
    }
    expect(wrapper.findAll('[data-testid="return-segment"]')).toHaveLength(25)
    await wrapper.get('[data-testid="next-return-segments"]').trigger('click')
    expect(wrapper.findAll('[data-testid="return-segment"]')).toHaveLength(1)
    await wrapper.get('[data-testid="return-export"]').trigger('click')
    await flushPromises()
    expect(download.mock.calls[0][0].segments).toHaveLength(26)
    expect(download.mock.calls[0][1]).toEqual(creatorReturnBounds)
    expect(get).toHaveBeenCalledOnce()
  })

  it('clears a failed download on explicit successful export retry without requesting another report', async () => {
    download.mockImplementationOnce(() => { throw new Error('Blob unavailable') })
    const wrapper = mountReport()
    await openAndSelect(wrapper)
    await apply(wrapper)
    await wrapper.get('[data-testid="return-export"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="return-export-error"]').text()).toContain(shared.export_error)
    expect(wrapper.find('[data-testid="creator-return-results"]').exists()).toBe(true)
    await wrapper.get('[data-testid="return-export"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="return-export-error"]').exists()).toBe(false)
    expect(download).toHaveBeenCalledTimes(2)
    expect(get).toHaveBeenCalledOnce()
  })
})
