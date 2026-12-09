import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import CreateWizardShell from '~/components/pages/forms/create/wizard/CreateWizardShell.vue'
import FormImportSourcePicker from '~/components/forms/import/FormImportSourcePicker.vue'
import FormErrorModal from '~/components/open/forms/components/form-components/FormErrorModal.vue'
import LandingTopicHubs from '~/components/landing/LandingTopicHubs.vue'

const locale = ref('he')
const iconStub = { props: ['name'], template: '<i :data-icon="name" />' }
const stubs = {
  UIcon: iconStub,
  Icon: iconStub,
  NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
  UModal: { template: '<section><slot name="body" /><footer><slot name="footer" /></footer></section>' },
  UButton: {
    props: ['icon', 'leadingIcon', 'trailingIcon', 'label'],
    template: `<button>
      <i v-if="leadingIcon || icon" :data-icon="leadingIcon || icon" />
      <span>{{ label }}<slot /></span>
      <i v-if="trailingIcon" :data-icon="trailingIcon" />
    </button>`,
  },
}

beforeEach(() => {
  locale.value = 'he'
  vi.stubGlobal('useI18n', () => ({
    locale,
    t: (key: string) => key,
    te: () => true,
  }))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('outward navigation arrows', () => {
  it('keeps homepage topic chevrons after their link labels', () => {
    const wrapper = mount(LandingTopicHubs, { global: { stubs } })
    const links = wrapper.findAll('[class~="group/spoke"]')

    expect(links.length).toBeGreaterThan(0)
    for (const link of links) {
      const icon = link.get('[data-icon="i-lucide:chevron-left"]')
      expect(link.element.lastElementChild).toBe(icon.element)
      expect(icon.classes()).toContain('ltr-only:rotate-180')
    }
    wrapper.unmount()
  })

  it.each(['about', 'refund-policy', 'accessibility-statement'])('keeps %s quick-navigation chevrons trailing', (page) => {
    const source = readFileSync(resolve(__dirname, `../../pages/${page}.vue`), 'utf8')
    const navigation = source.match(/<nav\b[\s\S]*?<\/nav>/)?.[0]
    expect(navigation).toBeDefined()
    const wrapper = mount({
      template: navigation,
      setup: () => ({ tableOfContents: [{ id: 'summary', label: 'Summary' }] }),
    }, { global: { stubs } })
    const link = wrapper.get('a')
    const icon = link.get('[aria-hidden="true"]')

    expect(link.attributes('href')).toBe('#summary')
    expect(link.text()).toBe('Summary')
    expect(link.element.lastElementChild).toBe(icon.element)
    expect(icon.attributes('data-icon')).toBe('i-lucide-chevron-left')
    expect(icon.classes()).toContain('ltr-only:rotate-180')
    wrapper.unmount()
  })

  it.each([
    { language: 'he', back: 'right' },
    { language: 'en', back: 'left' },
  ])('puts both wizard back arrows before their labels in $language', async ({ language, back }) => {
    locale.value = language
    const wrapper = mount(CreateWizardShell, {
      props: {
        stage: 'experience',
        stages: [{ id: 'method', label: 'Method' }, { id: 'experience', label: 'Experience' }],
        canGoBack: true,
      },
      global: { stubs },
    })

    for (const action of ['exit', 'back']) {
      const button = wrapper.get(`[data-testid="wizard-${action}"]`)
      expect(button.element.firstElementChild?.getAttribute('data-icon')).toBe(`i-heroicons-arrow-${back}`)
      expect(button.text()).not.toBe('')
      await button.trigger('click')
      expect(wrapper.emitted(action)).toHaveLength(1)
    }
    wrapper.unmount()
  })

  it('updates forward import arrows when the reading direction changes', async () => {
    const wrapper = mount(FormImportSourcePicker, { global: { stubs } })
    const buttons = wrapper.findAll('button')

    expect(buttons).toHaveLength(4)
    expect(wrapper.findAll('[data-icon="i-heroicons-arrow-left"]')).toHaveLength(4)

    locale.value = 'en'
    await nextTick()

    expect(wrapper.findAll('[data-icon="i-heroicons-arrow-right"]')).toHaveLength(4)
    expect(wrapper.find('[data-icon="i-heroicons-arrow-left"]').exists()).toBe(false)
    await buttons[0].trigger('click')
    expect(wrapper.emitted('select')).toEqual([['typeform']])
    wrapper.unmount()
  })

  it.each([
    { language: 'he', back: 'right' },
    { language: 'en', back: 'left' },
  ])('keeps the save-error return arrow on the leading side in $language', async ({ language, back }) => {
    locale.value = language
    const wrapper = mount(FormErrorModal, {
      props: {
        show: true,
        errorSummary: {
          failure: {
            action: 'forms',
            actionLabelKey: 'editor.back_to_dashboard',
          },
        },
      },
      global: { stubs },
    })
    const button = wrapper.get('footer button')

    expect(button.element.firstElementChild?.getAttribute('data-icon')).toBe(`i-heroicons-arrow-${back}`)
    expect(button.text()).toBe('editor.back_to_dashboard')
    await button.trigger('click')
    expect(wrapper.emitted('resolve-failure')).toHaveLength(1)
    wrapper.unmount()
  })
})
