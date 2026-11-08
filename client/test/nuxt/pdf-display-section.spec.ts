// @vitest-environment nuxt
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { reactive, ref } from 'vue'
import PdfDisplayOptions from '~/components/open/forms/fields/components/PdfDisplayOptions.vue'

/**
 * The PDF display section.
 *
 * On most fields these three controls are noise — the field prints exactly as
 * it renders — so in web preview the section folds away and stays quiet. In PDF
 * preview it is the reason the author opened the panel, so it opens and cannot
 * be folded shut by a preference set in the other mode.
 */

const translate = (key: string, params?: Record<string, unknown>) => (
  params ? `${key}:${Object.values(params).join(',')}` : key
)

// The component imports `useI18n` from `vue-i18n` directly, so it needs the
// module mocked rather than a global stub.
vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: translate, locale: { __v_isRef: true, value: 'he' } }),
}))

const mountSection = (field: Record<string, unknown>, primary = false) => mount(PdfDisplayOptions, {
  props: { field: reactive(field), primary },
  global: {
    mocks: { $t: translate },
    stubs: {
      Icon: true,
      UIcon: true,
      UAlert: true,
      'flat-select-input': true,
      OptionSelectorInput: true,
    },
  },
})

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('he') }))
})

const body = (wrapper: ReturnType<typeof mountSection>) => (
  wrapper.find('[id^="field-settings-group-pdf-display"]')
)

describe('PDF display section', () => {
  it('folds away in web preview, where it is rarely what the author wants', () => {
    const wrapper = mountSection({ id: 'a', type: 'text' })

    expect(body(wrapper).attributes('style')).toContain('display: none')
  })

  it('opens, and offers no chevron, when the author is in PDF preview', () => {
    const wrapper = mountSection({ id: 'a', type: 'text' }, true)

    expect(body(wrapper).attributes('style') ?? '').not.toContain('display: none')
    expect(wrapper.find('button[aria-expanded]').exists()).toBe(false)
  })

  it('keeps its own collapsed state per placement', () => {
    // Two distinct group ids, so collapsing the web-preview section cannot
    // arrive pre-collapsed in the PDF preview where it is the main event.
    expect(body(mountSection({ id: 'a', type: 'text' })).attributes('id'))
      .not.toBe(body(mountSection({ id: 'a', type: 'text' }, true)).attributes('id'))
  })

  it('says nothing on a field that prints exactly as it renders', () => {
    const wrapper = mountSection({ id: 'a', type: 'text' })

    expect(wrapper.find('span.rounded-full').exists()).toBe(false)
  })

  it('marks the collapsed section once the field departs from the web layout', () => {
    const wrapper = mountSection({ id: 'a', type: 'text', pdf_display_mode: 'web_only', pdf_width: '1/2' })

    expect(wrapper.find('span.rounded-full').text()).toBe('2')
  })

  it('drops the controls, and the badge, for a type that cannot print', () => {
    const wrapper = mountSection({ id: 'a', type: 'payment' }, true)

    expect(wrapper.find('flat-select-input-stub').exists()).toBe(false)
    expect(wrapper.find('span.rounded-full').exists()).toBe(false)
  })

  it('says a running number prints on the PDF, until the author picks web only', () => {
    const numbered = { id: 'r', type: 'text', hidden: true, generates_auto_increment_id: true }
    const note = '[data-testid="pdf-display-running-number-note"]'

    expect(mountSection(numbered, true).find(note).attributes('description'))
      .toBe('editor.field_options.pdf_display.running_number_note')
    expect(mountSection({ ...numbered, pdf_display_mode: 'web_only' }, true).find(note).exists()).toBe(false)
    expect(mountSection({ id: 'a', type: 'text', hidden: true }, true).find(note).exists()).toBe(false)
  })
})
