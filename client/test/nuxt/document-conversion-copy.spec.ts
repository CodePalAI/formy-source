// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { createI18n } from 'vue-i18n'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'
import DocumentConversionNote from '~/components/pages/forms/create/DocumentConversionNote.vue'
import AnswerImport from '~/components/studio/map/AnswerImport.vue'

enableAutoUnmount(afterEach)

const { rows, limits, refresh } = vi.hoisted(() => ({
  rows: { value: [] as Record<string, unknown>[] },
  limits: { value: null as Record<string, unknown> | null },
  refresh: vi.fn(),
}))
vi.mock('~/composables/studio/useStudioFormImport', () => ({
  useStudioFormImport: () => ({
    rows,
    refusal: { value: null },
    isActive: () => true,
    add: vi.fn(),
  }),
}))
vi.mock('~/composables/forms/useAiQuota', () => ({
  useAiQuota: () => ({ limits, refresh }),
}))

const payload = {
  studio_upload_max_bytes: 8 * 1024 * 1024,
  ai_attachment_max_bytes: 2.5 * 1024 * 1024,
  max_reading_units: 7,
  text_segment_chars: 3000,
}

function language(locale: 'he' | 'en') {
  const i18n = createI18n({ legacy: false, locale, messages: { he, en } as never }).global
  vi.stubGlobal('useI18n', () => ({ t: i18n.t, locale: ref(locale) }))
  return i18n
}

beforeEach(() => {
  language('en')
  rows.value = []
  limits.value = { document_conversion: payload }
  refresh.mockClear()
})
afterEach(() => vi.unstubAllGlobals())

describe('document conversion limits and reading units', () => {
  it('uses the supplied limits for ordinary attachments, each file separately', () => {
    const wrapper = mount(DocumentConversionNote, { props: { limits: payload } })
    expect(wrapper.text()).toContain('2.5 MB per attached file')
    expect(wrapper.text()).toContain('7 reading units')
    expect(wrapper.text()).toContain('across all its files combined')
    expect(wrapper.text()).not.toContain('15 MB')
    expect(wrapper.text()).not.toContain('40 reading units')
  })

  it('does not confuse Studio upload acceptance with the conversion ceiling', () => {
    const wrapper = mount(DocumentConversionNote, { props: { limits: payload, studio: true } })
    expect(wrapper.text()).toContain('8 MB per file')
    expect(wrapper.text()).toContain('separate step, limited to 7 reading units')
    expect(wrapper.text()).not.toContain('2.5 MB')
  })

  it.each(['he', 'en'] as const)('distinguishes PDF pages, Word text chunks and image tiles in %s', (locale) => {
    const { t } = language(locale)
    const wrapper = mount(DocumentConversionNote, { props: { limits: payload } })
    const detail = wrapper.get('details').text()
    expect(wrapper.get('summary').text()).toBe(t('forms.create.ai.document.reading_details'))
    expect(detail).toContain('PDF')
    expect(detail).toContain('Word')
    expect(detail).toContain('3,000')
    expect(detail).toContain(locale === 'he' ? 'לא עמודי הדפסה' : 'not printed pages')
    expect(detail).toContain(locale === 'he' ? 'תמונה עשויה להתחלק' : 'image may be split into tiles')
    expect(detail).toContain(locale === 'he' ? 'לא הבטחה להמרה מלאה' : 'not a promise of complete conversion')
    expect(detail).toContain(locale === 'he' ? 'בדוח הייבוא' : 'import report')
  })

  it.each([null, {}])('does not invent numeric limits before the backend supplies them: %s', (value) => {
    const wrapper = mount(DocumentConversionNote, { props: { limits: value } })
    expect(wrapper.text()).not.toMatch(/NaN|undefined|\d+\s*MB|\d+\s*reading units/)
    expect(wrapper.text()).toContain('draft to check against the source')
  })

  it.each(['he', 'en'] as const)('words mixed-file partial counts as reading units, not printed pages in %s', (locale) => {
    const { t } = language(locale)
    const messages = [
      t('dashboard.import.partial', { read: 7, total: 12 }),
      t('forms.create.ai.import_report.title', { read: 7, total: 12 }),
    ]
    for (const message of messages) {
      expect(message).toContain(locale === 'he' ? 'יחידות' : 'reading units')
      expect(message).not.toMatch(/עמודים|pages/)
    }
  })
})

describe('Studio partial import result', () => {
  it('shows the reading gap and still lets the author open the partial draft', () => {
    rows.value = [{
      workspaceId: 1,
      documentId: 'word-1',
      status: 'done',
      form: { slug: 'partial-word' },
      report: { pages_read: 7, pages_total: 12 },
    }]
    const wrapper = mount(AnswerImport, {
      props: { workspaceId: 1, alternatives: [{ label: 'Import', documentIds: ['word-1'] }] },
      global: {
        stubs: {
          UIcon: true,
          UButton: { props: ['label', 'to'], template: '<a :href="to?.params?.slug">{{ label }}</a>' },
        },
      },
    })
    expect(wrapper.get('[data-testid="studio-answer-import-partial"]').text()).toBe('7 of 12 reading units read')
    expect(wrapper.get('[data-testid="studio-answer-import-open-word-1"]').attributes('href')).toBe('partial-word')
    expect(refresh).toHaveBeenCalledOnce()
  })
})
