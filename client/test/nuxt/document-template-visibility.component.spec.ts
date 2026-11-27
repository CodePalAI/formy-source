// @vitest-environment nuxt
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref, shallowRef } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import OpenForm from '../../components/open/forms/OpenForm.vue'
import { createFormModeStrategy, FormMode } from '../../lib/forms/FormModeStrategy'

const wrappers: ReturnType<typeof mount>[] = []
vi.stubGlobal('useI18n', () => ({ t: (key: string) => key }))
vi.mock('vue-i18n', async original => ({
  ...await original<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => key }),
}))
afterEach(() => wrappers.splice(0).forEach(wrapper => wrapper.unmount()))

function render({ password = false, closed = false, submitted = false, document = true, preview = false } = {}) {
  setActivePinia(createPinia())
  const mode = preview ? FormMode.PREVIEW : FormMode.LIVE
  const wrapper = mount(OpenForm, {
    props: {
      formManager: {
        config: ref({
          properties: [],
          ...(document ? { document_template: { source_id: 'source' } } : {}),
          is_closed: closed,
        }),
        strategy: ref(createFormModeStrategy(mode)),
        mode: ref(mode),
        state: { currentPage: 0, isSubmitted: submitted },
        form: { data: () => ({ name: 'Current answer' }) },
        structure: shallowRef({ getPageFields: () => [], isLastPage: ref(true), pageCount: ref(1) }),
      },
    },
    slots: password ? { password: '<p>Password required</p>' } : {},
    global: {
      mocks: { $t: (key: string) => key },
      stubs: {
        DocumentTemplatePreview: { props: ['answers'], template: '<div data-pdf>{{ answers.name }}</div>' },
        FormProgressbar: true,
        Icon: true,
        VueDraggable: { template: '<div><slot /></div>' },
        FormBrandingFooter: true,
        OpenFormButton: true,
        OpenFormField: true,
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

describe('public PDF visibility follows existing form gates', () => {
  it('shows the original with live answers only when the form can be opened', () => {
    expect(render().get('[data-pdf]').text()).toBe('Current answer')
  })
  it.each([
    { password: true },
    { closed: true },
    { submitted: true },
    { document: false },
  ])('does not load a source behind a gate or on ordinary forms: %j', options => {
    expect(render(options).find('[data-pdf]').exists()).toBe(false)
  })
  it('keeps the owner preview available for a closed form without changing public access', () => {
    expect(render({ preview: true, closed: true }).find('[data-pdf]').exists()).toBe(true)
  })
})
