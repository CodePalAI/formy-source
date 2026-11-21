// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive, ref } from 'vue'
import { mount } from '@vue/test-utils'
import SelectInput from '~/components/forms/core/SelectInput.vue'

const translate = (key: string) => key
vi.mock('vue-i18n', async importOriginal => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: translate, locale: ref('en') }),
}))
vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('en') }))

type Answer = string | number | boolean | null | string[]
const OPTIONS = [
  { name: 'Zero', value: 0 },
  { name: 'False', value: false },
  { name: 'Alpha', value: 'alpha' },
]
const mounted: (() => void)[] = []

beforeEach(() => {
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(500)
})

afterEach(() => {
  mounted.splice(0).forEach(dispose => dispose())
  vi.restoreAllMocks()
})

function mountInput(answer: Answer = null, multiple = false, extra: Record<string, unknown> = {}) {
  const form = reactive<{ answer: Answer }>({ answer })
  const host = document.createElement('div')
  document.body.append(host)
  const wrapper = mount(SelectInput, {
    attachTo: host,
    props: {
      form, name: 'answer', label: 'Choice', placeholder: 'Choose',
      options: OPTIONS, clearable: true, multiple, ...extra,
    },
    global: {
      mocks: { $t: translate },
      stubs: {
        UPopover: {
          props: ['open'],
          template: '<div><slot name="anchor" /><slot v-if="open" name="content" /></div>',
        },
        Icon: { template: '<span aria-hidden="true" />' },
      },
    },
  })
  mounted.push(() => {
    wrapper.unmount()
    host.remove()
  })
  return { form, wrapper }
}

describe('SelectInput answer and completion wiring', () => {
  it.each([
    [0, 'Zero'],
    [false, 'False'],
  ] as const)('renders and marks the existing %s answer as selected', async (value, name) => {
    const { form, wrapper } = mountInput(value)
    expect(wrapper.get('button[aria-haspopup]').text()).toContain(name)
    expect(wrapper.find('button:not([aria-haspopup])').exists()).toBe(true)
    await wrapper.get('button[aria-haspopup]').trigger('click')
    expect(wrapper.get('[role="option"][aria-selected="true"]').text()).toBe(name)
    expect(form.answer).toBe(value)
    expect(wrapper.emitted('input-filled')).toBeUndefined()
  })

  it.each([
    [0, 0],
    [false, 1],
  ] as const)('reports a newly chosen %s answer as filled', async (value, index) => {
    const { form, wrapper } = mountInput()
    await wrapper.get('button[aria-haspopup]').trigger('click')
    await wrapper.findAll('[role="option"]')[index].trigger('click')
    expect(form.answer).toBe(value)
    expect(wrapper.emitted('input-filled')).toHaveLength(1)
  })

  it('does not announce a cleared single choice as filled', async () => {
    const { form, wrapper } = mountInput('alpha')
    await wrapper.get('button:not([aria-haspopup])').trigger('click')
    expect(form.answer).toBeNull()
    expect(wrapper.emitted('input-filled')).toBeUndefined()
  })

  it('does not announce toggling off the selected single choice as filled', async () => {
    const { form, wrapper } = mountInput('alpha')
    await wrapper.get('button[aria-haspopup]').trigger('click')
    await wrapper.findAll('[role="option"]')[2].trigger('click')
    expect(form.answer).toBeNull()
    expect(wrapper.emitted('input-filled')).toBeUndefined()
  })

  it('still clears a multiple choice without announcing completion', async () => {
    const { form, wrapper } = mountInput(['alpha'], true)
    await wrapper.get('button:not([aria-haspopup])').trigger('click')
    expect(form.answer).toEqual([])
    expect(wrapper.emitted('input-filled')).toBeUndefined()
  })
})

describe('SelectInput typing and Enter', () => {
  it('answers with the full option when a prefix is typed where new answers are allowed', async () => {
    const { form, wrapper } = mountInput(null, false, { allowCreation: true })
    await wrapper.get('button[aria-haspopup]').trigger('click')
    const search = wrapper.get('input[type="text"]')
    await search.setValue('Al')
    await search.trigger('keydown', { key: 'Enter' })
    expect(form.answer).toBe('alpha')
    expect(wrapper.vm.additionalOptions).toEqual([])
    expect(wrapper.emitted('input-filled')).toHaveLength(1)
  })

  it('still records a new answer typed where new answers are allowed', async () => {
    const { form, wrapper } = mountInput(null, false, { allowCreation: true })
    await wrapper.get('button[aria-haspopup]').trigger('click')
    const search = wrapper.get('input[type="text"]')
    await search.setValue('  Brand new ')
    await search.trigger('keydown', { key: 'Enter' })
    expect(form.answer).toBe('Brand new')
    expect(wrapper.vm.additionalOptions).toEqual([{ id: 'Brand new', name: 'Brand new', value: 'Brand new' }])
  })
})

describe('SelectInput open list name', () => {
  it('names the open list with the question label the respondent sees', async () => {
    const { wrapper } = mountInput()
    await wrapper.get('button[aria-haspopup]').trigger('click')
    const labelledBy = wrapper.get('[role="listbox"]').attributes('aria-labelledby')
    expect(labelledBy).toBeTruthy()
    expect(document.getElementById(labelledBy!)?.textContent).toContain('Choice')
  })
})
