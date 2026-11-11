// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import { createI18n } from 'vue-i18n'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

enableAutoUnmount(afterEach)

const breakdownState = vi.hoisted(() => ({ calls: [] as unknown[] }))
const breakdownData = ref<unknown>(undefined)
const breakdownPending = ref(false)
const breakdownError = ref(false)
const refetch = vi.fn()

vi.mock('~/composables/query/forms/useFormSummary', () => ({
  useFormSummary: () => ({
    breakdown: (...args: unknown[]) => {
      breakdownState.calls.push(args)
      return { data: breakdownData, isPending: breakdownPending, isError: breakdownError, refetch }
    },
  }),
}))

// @ts-expect-error SFC imports do not carry TypeScript declarations.
import NumericStatsSummary from '~/components/open/forms/components/summary/NumericStatsSummary.vue'

const copy = he.forms.stats.summary

const form = {
  id: 9,
  workspace_id: 3,
  properties: [
    { id: 'amount', type: 'number', name: 'סכום' },
    { id: 'kind', type: 'select', name: 'סוג תשלום' },
    { id: 'apartment', type: 'text', name: 'מספר דירה' },
    { id: 'notes', type: 'text', name: 'הערות', multi_lines: true },
    { id: 'paid_on', type: 'date', name: 'תאריך תשלום' },
    { id: 'with_vat', type: 'computed', name: 'כולל מע״מ', display_template: '{value} ₪' },
    { id: 'hours', type: 'computed', name: 'שעות', mode: 'time_difference', output_format: 'decimal_hours' },
    { id: 'satisfaction', type: 'scale', name: 'שביעות רצון' },
  ],
}

function card(id: string, data: Record<string, unknown>) {
  const property = form.properties.find(item => item.id === id)!
  return { id, name: property.name, type: property.type, summary_type: 'numeric_stats', data }
}

function mountCard(field: Record<string, unknown>, scope = { isLimited: false, processed: 3, total: 3 }) {
  const i18n = createI18n({ legacy: false, locale: 'he', messages: { he, en } })
  vi.stubGlobal('useI18n', () => i18n.global)
  return mount(NumericStatsSummary, {
    props: { field, form, filters: { date_from: '2026-05-01', date_to: '2026-10-31', status: 'completed', tz: 'Asia/Jerusalem' }, scope },
    global: {
      plugins: [i18n],
      stubs: {
        UIcon: true,
        USkeleton: { template: '<div data-testid="skeleton" />' },
        UButton: { props: ['label'], emits: ['click'], template: '<button @click="$emit(\'click\')">{{ label }}</button>' },
        USelect: {
          props: ['modelValue', 'items'],
          emits: ['update:modelValue'],
          template: '<select data-testid="numeric-breakdown-select" :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value)"><option v-for="item in items" :key="item.value" :value="item.value">{{ item.label }}</option></select>',
        },
      },
    },
  })
}

beforeEach(() => {
  localStorage.clear()
  breakdownState.calls = []
  breakdownData.value = undefined
  breakdownPending.value = false
  breakdownError.value = false
  refetch.mockReset()
})

afterEach(() => vi.unstubAllGlobals())

describe('numeric summary card', () => {
  it('leads a number field with its total, then the average, extremes and answers', () => {
    const wrapper = mountCard(card('amount', { count: 3, sum: 1900.5, average: 633.5, min: 350, max: 1200.5, decimals: 1, kind: 'quantity' }))
    const readout = wrapper.get('[data-testid="numeric-readout"]')

    expect(readout.find('dt').text()).toBe(copy.sum)
    expect(wrapper.get('[data-testid="numeric-lead-value"]').text()).toBe('1,900.5')
    expect(readout.text()).toContain(copy.average)
    expect(readout.text()).toContain('633.5')
    expect(readout.text()).toContain('350')
    expect(readout.text()).not.toContain('350.0')
    expect(readout.text()).toContain(copy.answers_count)
    expect(wrapper.find('[data-testid="numeric-limited-note"]').exists()).toBe(false)
  })

  it('says when a total covers only the latest responses', () => {
    const wrapper = mountCard(
      card('amount', { count: 10000, sum: 3500000, average: 350, min: 350, max: 350, decimals: 0, kind: 'quantity' }),
      { isLimited: true, processed: 10000, total: 12345 },
    )
    expect(wrapper.get('[data-testid="numeric-limited-note"]').text()).toBe('מחושב על 10,000 התגובות האחרונות מתוך 12,345')
  })

  it('leads a scale with its average and shows no total', () => {
    const wrapper = mountCard(card('satisfaction', { count: 4, sum: null, average: 4.25, min: 3, max: 5, decimals: 0, kind: 'measure' }))
    expect(wrapper.get('[data-testid="numeric-readout"] dt').text()).toBe(copy.average)
    expect(wrapper.get('[data-testid="numeric-lead-value"]').text()).toBe('4.25')
    expect(wrapper.text()).not.toContain(copy.sum)
  })

  it('writes a calculated total with its currency and a time difference as total time', () => {
    const vat = mountCard(card('with_vat', { count: 2, sum: 826, average: 413, min: 413, max: 413, decimals: 2, kind: 'quantity' }))
    expect(vat.get('[data-testid="numeric-lead-value"]').text()).toBe('826.00 ₪')

    const hours = mountCard(card('hours', { count: 2, sum: 549000, average: 274500, min: 270000, max: 279000, decimals: 0, kind: 'duration' }))
    expect(hours.get('[data-testid="numeric-readout"] dt').text()).toBe(copy.total_time)
    expect(hours.get('[data-testid="numeric-lead-value"]').text()).toBe('152.5 שעות')
  })
})

describe('numeric breakdown', () => {
  const amount = card('amount', { count: 3, sum: 1900.5, average: 633.5, min: 350, max: 1200.5, decimals: 1, kind: 'quantity' })

  it('offers the response month and the fields a total can be split by', () => {
    const wrapper = mountCard(amount)
    const labels = wrapper.findAll('[data-testid="numeric-breakdown-select"] option').map(option => option.text())

    expect(labels).toEqual([copy.breakdown_none, copy.breakdown_month, 'סוג תשלום', 'מספר דירה', 'תאריך תשלום (לפי חודש)'])
  })

  it('ranks the groups, folds the rest and keeps answers without a value apart', async () => {
    breakdownData.value = {
      by: 'kind', by_type: 'choice', kind: 'quantity', decimals: 1, multi_valued: false,
      groups: [
        { key: 'תיקון מעלית', label: 'תיקון מעלית', count: 1, sum: 1200.5, average: 1200.5 },
        { key: 'דמי ועד', label: 'דמי ועד', count: 2, sum: 700, average: 350 },
      ],
      others: { groups: 3, count: 3, sum: 225.75, average: 75.25 },
      empty: { count: 1, sum: 50, average: 50 },
      total: { count: 7, sum: 2176.25, average: 310.89 },
      processed_submissions: 7, total_submissions: 7, is_limited: false,
    }
    const wrapper = mountCard(amount)
    await wrapper.get('[data-testid="numeric-breakdown-select"]').setValue('kind')
    await flushPromises()

    const rows = wrapper.findAll('[data-testid="numeric-breakdown-table"] tbody tr')
    expect(rows.map(row => row.get('[data-testid="numeric-breakdown-label"]').text())).toEqual(['תיקון מעלית', 'דמי ועד', 'אחרים (3 קבוצות)', copy.breakdown_empty_group])
    expect(rows[0].text()).toContain('1,200.5')
    expect(rows[0].text()).toContain('55%')
    // In a narrow card the share folds under the group, labelled for screen readers, not under the count.
    expect(rows[0].get('th [data-testid="numeric-breakdown-share-folded"]').text()).toBe(`${copy.breakdown_share}: 55%`)
    expect(rows[0].findAll('td')[1].text()).toBe('1')
    expect(rows[1].text()).toContain('700')
    expect(wrapper.get('[data-testid="numeric-breakdown-table"] tfoot').text()).toContain('2,176.3')
    expect(wrapper.get('[data-testid="numeric-breakdown-table"] caption').text()).toBe('סכום לפי סוג תשלום')
    expect(JSON.parse(localStorage.getItem('formy:summary-breakdown:9') || '{}')).toEqual({ amount: 'kind' })
  })

  it('keeps the group label column readable in a narrow card', async () => {
    const longName = 'משפחת בן־שושן כהן־לוי מדירה 12 בקומה השלישית'
    breakdownData.value = {
      by: 'apartment', by_type: 'text', kind: 'quantity', decimals: 0, multi_valued: false,
      groups: [{ key: longName, label: longName, count: 2, sum: 700, average: 350 }],
      others: null, empty: null,
      total: { count: 2, sum: 700, average: 350 },
      processed_submissions: 2, total_submissions: 2, is_limited: false,
    }
    const wrapper = mountCard(amount)
    await wrapper.get('[data-testid="numeric-breakdown-select"]').setValue('apartment')
    await flushPromises()

    // Columns follow the card's own width (a container query), not the
    // viewport's: a third of a wide screen once left the label 0px wide.
    expect(wrapper.get('[data-testid="numeric-breakdown"]').classes()).toContain('@container')
    const cols = wrapper.findAll('[data-testid="numeric-breakdown-table"] col').map(col => col.classes())
    expect(cols[0]).toEqual([])
    expect(cols[1]).toEqual(expect.arrayContaining(['w-[38%]', '@md:w-36']))
    expect(cols[2]).toEqual(expect.arrayContaining(['w-[22%]', '@md:w-20']))
    // Viewport variants (`sm:`), as opposed to the container's own (`@sm:`, `@md:`).
    expect(wrapper.get('[data-testid="numeric-breakdown"]').html()).not.toMatch(/(?<![@\w-])sm:(table-cell|table-column|hidden|w-)/)

    // A long label wraps to two lines and keeps its full text, instead of truncating to nothing.
    const label = wrapper.get('[data-testid="numeric-breakdown-label"]')
    expect(label.text()).toBe(longName)
    expect(label.attributes('title')).toBe(longName)
    expect(label.classes()).toEqual(expect.arrayContaining(['line-clamp-2', 'break-words']))
    expect(label.classes()).not.toContain('truncate')
  })

  it('names months, warns about multiple choices and recovers from an error', async () => {
    breakdownData.value = {
      by: '_month', by_type: 'month', kind: 'quantity', decimals: 0, multi_valued: true,
      groups: [{ key: '2026-09', label: '2026-09', count: 2, sum: 700, average: 350 }, { key: '2026-10', label: '2026-10', count: 1, sum: 350, average: 350 }],
      others: null, empty: null, total: { count: 3, sum: 1050, average: 350 },
      processed_submissions: 3, total_submissions: 3, is_limited: false,
    }
    localStorage.setItem('formy:summary-breakdown:9', JSON.stringify({ amount: '_month' }))
    const wrapper = mountCard(amount)
    await flushPromises()

    expect(wrapper.findAll('[data-testid="numeric-breakdown-label"]').map(cell => cell.text())).toEqual(['ספטמבר 2026', 'אוקטובר 2026'])
    expect(wrapper.get('[data-testid="numeric-breakdown-multi-note"]').text()).toBe(copy.breakdown_multi_note)

    breakdownError.value = true
    await flushPromises()
    await wrapper.get('[data-testid="numeric-breakdown-error"] button').trigger('click')
    expect(refetch).toHaveBeenCalledTimes(1)
  })

  it('shows skeleton rows while loading and says when the range has nothing to split', async () => {
    localStorage.setItem('formy:summary-breakdown:9', JSON.stringify({ amount: 'kind' }))
    breakdownPending.value = true
    const wrapper = mountCard(amount)
    await flushPromises()
    expect(wrapper.findAll('[data-testid="numeric-breakdown-loading"] [data-testid="skeleton"]')).toHaveLength(3)

    breakdownPending.value = false
    breakdownData.value = { by: 'kind', by_type: 'choice', kind: 'quantity', decimals: 0, multi_valued: false, groups: [], others: null, empty: null, total: { count: 0, sum: 0, average: null }, processed_submissions: 0, total_submissions: 0, is_limited: false }
    await flushPromises()
    expect(wrapper.get('[data-testid="numeric-breakdown-empty"]').text()).toBe(copy.breakdown_empty)
  })
})
