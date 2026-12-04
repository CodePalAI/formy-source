import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import Quill from 'quill'
import QuillyEditor from '../../components/forms/heavy/components/QuillyEditor.vue'
import RichTextAreaInput from '../../components/forms/heavy/RichTextAreaInput.client.vue'
import TextBlock from '../../components/forms/core/TextBlock.vue'
import InputHelp from '../../components/forms/core/components/InputHelp.vue'
import fixture from '../fixtures/ai-rich-text.json'

// Image resizing is unrelated to table import. Keep Quill and its clipboard
// matchers real so a flattened header cannot pass behind an editor stub.
vi.mock('quill-resize-module', () => ({ default: class {} }))
vi.stubGlobal('defineShortcuts', vi.fn())
vi.stubGlobal('useI18n', () => ({ locale: ref('he'), t: (key: string) => key, te: () => false }))

const wrappers: VueWrapper[] = []
const keep = (wrapper: VueWrapper) => {
  wrappers.push(wrapper)
  return wrapper
}
const rows = (element: Element) => [...element.querySelectorAll('tr')].map(row =>
  [...row.querySelectorAll('th, td')].map(cell => cell.textContent?.trim()),
)
const fromHtml = (html: string) => new DOMParser().parseFromString(html, 'text/html').body

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
})

describe('AI rich text in the real editor', () => {
  it('keeps the Hebrew table cells through import, manual editing, serialization, and reopening', async () => {
    const onReady = vi.fn<(editor: Quill) => void>()
    const wrapper = keep(mount(QuillyEditor, {
      props: { modelValue: fixture.html, dir: 'rtl', options: { modules: { toolbar: false } }, onReady },
    }))
    await nextTick()
    const editor = onReady.mock.calls[0][0]

    expect(rows(wrapper.element)).toEqual(fixture.rows)
    expect(wrapper.findAll('tr')[0].findAll('strong')).toHaveLength(5)
    expect(editor.root.getAttribute('dir')).toBe('rtl')

    const index = editor.getText().indexOf('₪160.00')
    editor.deleteText(index, '₪160.00'.length, 'user')
    editor.insertText(index, '₪170.00', 'user')
    await nextTick()
    const html = editor.getSemanticHTML()
    expect(wrapper.emitted('update:modelValue')?.at(-1)?.[0]).toBe(html)
    const reopened = keep(mount(QuillyEditor, {
      props: { modelValue: html, dir: 'rtl', options: { modules: { toolbar: false } } },
    }))
    await nextTick()

    const expected = fixture.rows.map(row => [...row])
    expected[1][3] = '₪170.00'
    expect(rows(reopened.element)).toEqual(expected)
    expect(reopened.text()).toContain('₪3,174.20')
  })

  it('replaces the previous content when an AI update arrives instead of inserting before it', async () => {
    const wrapper = keep(mount(QuillyEditor, {
      props: { modelValue: '<p>Old content</p>', options: { modules: { toolbar: false } } },
    }))
    await wrapper.setProps({ modelValue: fixture.html })
    await nextTick()

    expect(rows(wrapper.element)).toEqual(fixture.rows)
    expect(wrapper.text()).not.toContain('Old content')

    await wrapper.setProps({ modelValue: '<h2>Replacement</h2><p>New body</p>' })
    await nextTick()
    expect(wrapper.findAll('table')).toHaveLength(0)
    expect(wrapper.text()).not.toContain('₪3,174.20')
    expect(wrapper.find('h2').text()).toBe('Replacement')
  })

  it('does not reinterpret Markdown-looking copy from manual rich-text editing', async () => {
    const wrapper = keep(mount(QuillyEditor, {
      props: { modelValue: '<p>**Literal text**</p>', options: { modules: { toolbar: false } } },
    }))
    await nextTick()

    expect(wrapper.text()).toContain('**Literal text**')
    expect(wrapper.find('strong').exists()).toBe(false)
  })

  it('preserves intentionally empty cells without adding cells for HTML indentation', async () => {
    const wrapper = keep(mount(QuillyEditor, {
      props: {
        modelValue: '<table>\n<tbody>\n<tr>\n<td>A</td>\n<td></td>\n<td>B</td>\n</tr>\n</tbody>\n</table>',
        options: { modules: { toolbar: false } },
      },
    }))
    await nextTick()
    expect(rows(wrapper.element)).toEqual([['A', '', 'B']])
  })

  it('keeps tables with the field options in both the inline and fullscreen editor', async () => {
    const wrapper = keep(mount(RichTextAreaInput, {
      props: { name: 'content', modelValue: fixture.html, allowFullscreen: true },
      global: {
        mocks: { $t: (key: string) => key },
        components: { QuillyEditor },
        stubs: {
          ClientOnly: { template: '<slot />' },
          InputWrapper: { template: '<div><slot /></div>' },
          UModal: { props: ['open'], template: '<div v-if="open"><slot name="content" /></div>' },
          UButton: true,
          USkeleton: true,
        },
      },
    }))
    await nextTick()
    expect(rows(wrapper.element)).toEqual(fixture.rows)

    await wrapper.find('.ql-fullscreen').trigger('click')
    await nextTick()
    expect(wrapper.findAll('.ql-editor')).toHaveLength(1)
    expect(rows(wrapper.element)).toEqual(fixture.rows)
  })
})

describe('AI rich text in public form controls', () => {
  it('renders the same structured table in a text block and field help', () => {
    const text = keep(mount(TextBlock, { props: { content: fixture.html } }))
    const help = keep(mount(InputHelp, { props: { help: fixture.html } }))

    expect(rows(text.element)).toEqual(fixture.rows)
    expect(rows(help.element)).toEqual(fixture.rows)
    expect(rows(fromHtml(fixture.html))).toEqual(fixture.rows)
  })
})
