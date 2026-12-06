// @vitest-environment nuxt
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import DocumentTemplatePreview from '../../components/open/forms/document/DocumentTemplatePreview.vue'

vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))
const wrappers: ReturnType<typeof mount>[] = []
afterEach(() => wrappers.splice(0).forEach(wrapper => wrapper.unmount()))

const template = {
  source_id: 'original-source',
  revision_hash: 'a'.repeat(64),
  sha256: 'b'.repeat(64),
  pages: [{ width: 612, height: 792 }],
  zones: [{ id: 'zone', field_id: 'name', page: 1, x: 0.1, y: 0.2, width: 0.3, height: 0.1, font_size: 12 }],
}
const visibleField = { id: 'name', type: 'text', name: 'Name' }

function render(fields = [visibleField]) {
  const wrapper = mount(DocumentTemplatePreview, {
    props: { template, fields, answers: { name: 'Sensitive answer' } },
    global: {
      mocks: { $t: (key: string) => key },
      stubs: {
        PdfSourceViewer: {
          props: ['template'],
          emits: ['ready'],
          template: `<section>
            <slot name="before-pages" />
            <button @click="$emit('ready', { revisionHash: template.revision_hash, sha256: template.sha256, page: 1 })">Source ready</button>
            <slot :page-width="612" />
          </section>`,
        },
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

describe('PDF field visibility and readiness', () => {
  it.each([
    { fields: [{ ...visibleField, hidden: true }] },
    { fields: [{ ...visibleField, web_only: true }] },
    { fields: [{ ...visibleField, type: 'files' }] },
    { fields: [] },
  ])('fails explicitly rather than exposing unavailable mapped values: %j', async ({ fields }) => {
    const wrapper = render(fields)
    await wrapper.get('button').trigger('click')
    expect(wrapper.text()).not.toContain('Sensitive answer')
    expect(wrapper.get('[role=alert]').text()).toBe('document_template.mapping_unavailable')
    expect(wrapper.emitted('ready')).toBeUndefined()
    expect(wrapper.emitted('error')?.at(-1)).toEqual(['invalid_mapping'])
  })

  it('allows a mapped field with a frozen definition and no answer to remain blank', async () => {
    const wrapper = render()
    await wrapper.setProps({
      fields: [{ id: 'name', type: 'text', label: 'Name', value: null }],
      answers: {},
    })
    await wrapper.get('button').trigger('click')
    expect(wrapper.get('[data-zone-id=zone]').text()).toBe('')
    expect(wrapper.find('[role=alert]').exists()).toBe(false)
    expect(wrapper.emitted('error')).toBeUndefined()
    expect(wrapper.emitted('ready')).toEqual([[
      { revisionHash: template.revision_hash, sha256: template.sha256, page: 1 },
    ]])
  })

  it('invalidates readiness when a mapped field is hidden, and recovers after it is repaired', async () => {
    const wrapper = render()
    await wrapper.get('button').trigger('click')
    expect(wrapper.emitted('ready')).toHaveLength(1)
    expect(wrapper.text()).toContain('Sensitive answer')
    await wrapper.setProps({ fields: [{ ...visibleField, hidden: true }] })
    expect(wrapper.text()).not.toContain('Sensitive answer')
    expect(wrapper.emitted('error')?.at(-1)).toEqual(['invalid_mapping'])
    await wrapper.setProps({ fields: [visibleField] })
    expect(wrapper.emitted('ready')).toHaveLength(2)
    expect(wrapper.find('[role=alert]').exists()).toBe(false)
  })
})
