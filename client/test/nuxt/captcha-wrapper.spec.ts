// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { reactive, ref, nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import CaptchaWrapper from '../../components/forms/heavy/components/CaptchaWrapper.vue'
import { FormMode, createFormModeStrategy } from '~/lib/forms/FormModeStrategy'

/**
 * The captcha slot is rendered by every surface that renders a form, including
 * three that never talk to the submission endpoint: the editor preview, the
 * template preview and the submission viewer. Loading a live challenge there
 * asks the viewer to solve a puzzle whose token is thrown away — and, because
 * the widget used to key off the manager's unified `isProcessing` flag, merely
 * opening the submission viewer (which initializes the manager) painted a red
 * "complete the security check" under it.
 */

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))

function i18nStub() {
  return { locale: { __v_isRef: true, value: 'he' }, t: (key: string) => key }
}

vi.stubGlobal('useI18n', i18nStub)

function createManager(mode: string) {
  const errors = reactive<Record<string, string>>({})

  const form = reactive({
    'g-recaptcha-response': null,
    errors: {
      set: (field: string, message: string) => { errors[field] = message },
      any: () => Object.keys(errors).length > 0,
      clear: (field: string) => { delete errors[field] },
    },
  })

  return {
    manager: {
      form,
      config: ref({
        use_captcha: true,
        captcha_provider: 'recaptcha',
        captcha_site_keys: { recaptcha: 'site-key' },
        language: 'he',
      }),
      structure: ref({ isLastPage: ref(true) }),
      strategy: ref(createFormModeStrategy(mode)),
      state: reactive({ currentPage: 0, isProcessing: false, isSubmitting: false }),
      darkMode: ref(false),
    },
    errors,
  }
}

const mountWrapper = (formManager: unknown) => mount(CaptchaWrapper, {
  props: { formManager },
  global: {
    mocks: { $t: (key: string) => key },
    stubs: {
      ClientOnly: { template: '<div><slot /></div>' },
      USkeleton: true,
      UIcon: true,
      CaptchaInput: { name: 'CaptchaInput', template: '<div data-testid="captcha-input" />' },
    },
  },
})

describe('CaptchaWrapper', () => {
  it('renders the real widget on a live form', () => {
    const { manager } = createManager(FormMode.LIVE)
    const wrapper = mountWrapper(manager)

    expect(wrapper.find('[data-testid="captcha-input"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="captcha-placeholder"]').exists()).toBe(false)
  })

  it.each([FormMode.READ_ONLY, FormMode.PREVIEW, FormMode.TEST, FormMode.TEMPLATE])(
    'renders an inert placeholder instead of the widget in %s mode',
    (mode) => {
      const { manager } = createManager(mode)
      const wrapper = mountWrapper(manager)

      expect(wrapper.find('[data-testid="captcha-placeholder"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="captcha-input"]').exists()).toBe(false)
    },
  )

  it('never raises the "complete the security check" error on a preview surface', async () => {
    const { manager, errors } = createManager(FormMode.READ_ONLY)
    mountWrapper(manager)

    // The submission viewer initializes the manager on open, then closes via a
    // plain button - neither is a submit attempt.
    manager.state.isProcessing = true
    manager.state.isSubmitting = true
    await nextTick()

    expect(errors).toEqual({})
  })

  it('does not raise the error while a live form is merely initializing', async () => {
    const { manager, errors } = createManager(FormMode.LIVE)
    mountWrapper(manager)

    manager.state.isProcessing = true
    await nextTick()

    expect(errors).toEqual({})
  })

  it('raises the error when a live form is submitted without a token', async () => {
    const { manager, errors } = createManager(FormMode.LIVE)
    mountWrapper(manager)

    manager.state.isSubmitting = true
    await nextTick()

    expect(errors['g-recaptcha-response']).toBe('forms.captcha.required')
  })
})
