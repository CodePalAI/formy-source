// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import FormSuccessPage from '../../components/open/forms/FormSuccessPage.vue'

function i18nStub() {
  return {
    t: (key: string) => key,
  }
}

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))

const mountSuccessPage = (form: Record<string, unknown>) =>
  mount(FormSuccessPage, {
    props: { form },
    global: {
      stubs: {
        TextBlock: { template: '<div />' },
        UIcon: { template: '<i />' },
        UButton: { template: '<button><slot /></button>' },
        'open-form-button': { template: '<button><slot /></button>' },
      },
    },
  })

describe('FormSuccessPage signing-flow notice', () => {
  it('tells respondents that their form continues for approval', () => {
    const wrapper = mountSuccessPage({
      signing_flow_enabled: true,
      signing_flow_notify_respondent: true,
    })

    expect(wrapper.text()).toContain('signing.respondent_success.title')
    expect(wrapper.text()).toContain('signing.respondent_success.body')
  })

  it('does not show the notice when the owner disables respondent notifications', () => {
    const wrapper = mountSuccessPage({
      signing_flow_enabled: true,
      signing_flow_notify_respondent: false,
    })

    expect(wrapper.text()).not.toContain('signing.respondent_success.title')
  })
})
