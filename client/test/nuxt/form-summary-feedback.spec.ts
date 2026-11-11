// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, shallowMount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { createI18n } from 'vue-i18n'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

enableAutoUnmount(afterEach)

type SummaryData = {
  total_submissions: number
  processed_submissions: number
  is_limited: boolean
  fields: unknown[]
}
const summaryData = ref<SummaryData>()
const isLoading = ref(false)
const isFetching = ref(false)
const isError = ref(false)
const refetch = vi.fn()
const refreshRelated = vi.fn()

vi.mock('~/composables/query/forms/useFormSummary', () => ({
  useFormSummary: () => ({
    summary: () => ({ data: summaryData, isLoading, isFetching, isError, refetch }),
    fieldValues: vi.fn(),
  }),
}))

vi.mock('~/composables/query/forms/useFormSubmissions', () => ({
  useFormSubmissions: () => ({ invalidateSubmissions: refreshRelated }),
}))

// @ts-expect-error SFC imports do not carry TypeScript declarations.
import FormSummary from '~/components/open/forms/components/FormSummary.vue'
// @ts-expect-error SFC imports do not carry TypeScript declarations.
import SummaryFieldCard from '~/components/open/forms/components/summary/SummaryFieldCard.vue'
// @ts-expect-error SFC imports do not carry TypeScript declarations.
import PageSection from '~/components/dashboard/PageSection.vue'

function localePlugin(locale: 'he' | 'en') {
  const i18n = createI18n({ legacy: false, locale, messages: { he, en } })
  vi.stubGlobal('useI18n', () => i18n.global)
  return i18n
}

function mountSummary(locale: 'he' | 'en' = 'he') {
  return shallowMount(FormSummary, {
    props: { form: { id: 42, workspace_id: 7, properties: [] } },
    global: {
      plugins: [localePlugin(locale)],
      stubs: {
        PageSection: { props: ['title'], template: '<section><h2>{{ title }}</h2><slot name="actions" /><slot /></section>' },
        DashboardPanel: { template: '<div><slot /></div>' },
        UButton: {
          props: ['loading'],
          emits: ['click'],
          template: '<button :disabled="loading" @click="$emit(\'click\')"><slot /></button>',
        },
        UAlert: { props: ['title'], template: '<div role="alert">{{ title }}</div>' },
        DateInput: { inheritAttrs: false, template: '<button aria-label="Date filter" />' },
        SelectInput: true,
        UIcon: true,
        USkeleton: true,
      },
    },
  })
}

beforeEach(() => {
  summaryData.value = { total_submissions: 1, processed_submissions: 1, is_limited: false, fields: [] }
  isLoading.value = false
  isFetching.value = false
  isError.value = false
  refetch.mockReset()
  refreshRelated.mockReset()
})

afterEach(() => vi.unstubAllGlobals())

describe('response summary feedback', () => {
  it('stacks section headings and full-width controls before the desktop breakpoint', () => {
    const wrapper = shallowMount(PageSection, {
      props: { title: 'Summary', description: 'Response summary' },
      slots: { actions: '<button>Refresh</button>' },
    })
    expect(wrapper.get('section > div').classes()).toEqual(expect.arrayContaining(['flex-col', 'sm:flex-row']))
    expect(wrapper.get('button').element.parentElement?.classList.contains('w-full')).toBe(true)
    expect(wrapper.get('button').element.parentElement?.classList.contains('sm:w-auto')).toBe(true)
  })

  it.each([
    ['he', 0, 'מוצגים נתונים עבור 0 תגובות'],
    ['he', 1, 'מוצגים נתונים עבור תגובה אחת'],
    ['he', 2, 'מוצגים נתונים עבור 2 תגובות'],
    ['en', 0, 'Showing stats for 0 submissions'],
    ['en', 1, 'Showing stats for 1 submission'],
    ['en', 2, 'Showing stats for 2 submissions'],
  ] as const)('uses correct %s copy for %i responses', (locale, count, text) => {
    summaryData.value!.total_submissions = count
    const wrapper = mountSummary(locale)
    expect(wrapper.text()).toContain(text)
    if (count === 1) expect(wrapper.text()).not.toContain(locale === 'he' ? '1 תגובות' : '1 submissions')
  })

  it.each(['loading', 'error'])('does not claim zero responses while the result is %s', (state) => {
    summaryData.value = undefined
    isLoading.value = state === 'loading'
    isError.value = state === 'error'
    const wrapper = mountSummary()

    expect(wrapper.text()).not.toContain('מוצגים נתונים עבור')
    if (state === 'error') expect(wrapper.get('[role="alert"]').text()).toBe(he.forms.stats.summary.load_error_title)
  })

  it('names the refresh action and disables it while a refresh is pending', async () => {
    const wrapper = mountSummary()
    const button = wrapper.get(`button[aria-label="${he.forms.submissions.refresh}"]`)
    await button.trigger('click')
    expect(refreshRelated).toHaveBeenCalledExactlyOnceWith(42)
    expect(refetch).not.toHaveBeenCalled()

    isFetching.value = true
    await nextTick()
    expect(button.attributes('disabled')).toBeDefined()
  })

  it.each([0, 1, 2])('uses count-neutral Hebrew labels for %i answered and skipped responses', (count) => {
    const wrapper = shallowMount(SummaryFieldCard, {
      props: {
        field: {
          id: 'message',
          name: 'Message',
          type: 'text',
          summary_type: 'text_list',
          answered_count: count,
          total_submissions: count * 2,
          data: { values: [] },
        },
        form: { id: 42, workspace_id: 7 },
      },
      global: { plugins: [localePlugin('he')], stubs: { UIcon: true } },
    })
    expect(wrapper.text()).toContain(`עם מענה: ${count}`)
    expect(wrapper.text()).toContain(`ללא מענה: ${count}`)
  })

  it.each([
    ['he', 'responses', 'תגובה אחת'],
    ['en', 'responses', '1 response'],
    ['he', 'load_more', 'טעינת התגובה הנוספת'],
    ['en', 'load_more', 'Load 1 more response'],
  ] as const)('uses a singular %s %s label when only one response is involved', (locale, key, text) => {
    const i18n = localePlugin(locale)
    expect(i18n.global.t(`forms.stats.summary.${key}`, { count: 1 })).toBe(text)
  })
})
