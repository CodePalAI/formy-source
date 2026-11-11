// @vitest-environment nuxt
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import BlockOptions from '~/components/open/forms/fields/components/BlockOptions.vue'

/**
 * A page break that opens no page is indistinguishable from one that does —
 * same block in the list, same options panel. These assertions stand for the
 * moment an author drops a break at the end of a form, sees it added, and
 * believes a new page now exists.
 */

const HE = {
  'editor.block_options.page_break_trailing_warning': 'מעבר עמוד בסוף הטופס לא יוצר עמוד חדש. כדי שייווצר עמוד נוסף, הוסיפו אחריו תוכן.',
  'editor.block_options.page_break_empty_warning': 'אין תוכן בין מעבר העמוד הזה לקודם, ולכן לא ייווצר ממנו עמוד.',
}

const translate = (key: string) => HE[key] ?? key

const field = (id: string) => ({ id, name: id, type: 'text' })
const pageBreak = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: id,
  type: 'nf-page-break',
  next_btn_text: 'הבא',
  previous_btn_text: 'חזרה',
  ...extra,
})

const mountPanel = (properties: Array<Record<string, unknown>>, fieldId: string, formOverrides = {}) => {
  const form = { language: 'he', layout_rtl: true, properties, ...formOverrides }

  return mount(BlockOptions, {
    props: { field: properties.find(p => p.id === fieldId), form },
    global: {
      mocks: { $t: translate },
      stubs: {
        Icon: true,
        UIcon: true,
        HiddenRequiredDisabled: true,
        PdfDisplayOptions: true,
        BlockMediaOptions: true,
        OptionSelectorInput: true,
        'text-input': true,
        'rich-text-area-input': true,
        'image-input': true,
        TextInput: true,
        'code-input': true,
      },
    },
  })
}

describe('BlockOptions page-break warnings', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.stubGlobal('useI18n', () => ({ locale: ref('he'), t: translate }))
  })

  it('warns that a page break ending the form opens nothing', () => {
    const properties = [field('a'), pageBreak('tail')]

    expect(mountPanel(properties, 'tail').text()).toContain(HE['editor.block_options.page_break_trailing_warning'])
  })

  it('warns when nothing sits between two page breaks', () => {
    const properties = [field('a'), pageBreak('b1'), pageBreak('b2'), field('b')]

    expect(mountPanel(properties, 'b2').text()).toContain(HE['editor.block_options.page_break_empty_warning'])
  })

  it('stays quiet for a page break that opens a real page', () => {
    const properties = [field('a'), pageBreak('b1'), field('b')]
    const text = mountPanel(properties, 'b1').text()

    expect(text).not.toContain(HE['editor.block_options.page_break_trailing_warning'])
    expect(text).not.toContain(HE['editor.block_options.page_break_empty_warning'])
  })

  it('stays quiet in focused mode, where pagination is per field', () => {
    const properties = [field('a'), pageBreak('tail')]
    const text = mountPanel(properties, 'tail', { presentation_style: 'focused' }).text()

    expect(text).not.toContain(HE['editor.block_options.page_break_trailing_warning'])
  })
})
