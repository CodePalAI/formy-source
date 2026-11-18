// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

/**
 * Escape closes the editor's settings through their leave guard, like the X
 * button. A dialog opened over the settings (the question before a signature
 * form is published, the plan dialog) used to lose its own Escape to them:
 * the settings closed underneath and the question stayed on screen.
 */

enableAutoUnmount(afterEach)

const shell = vi.hoisted(() => ({
  requestClose: vi.fn(),
  inFront: true,
}))

vi.mock('~/components/pages/settings/SettingsModal.vue', () => ({
  default: {
    name: 'SettingsModalStub',
    props: ['modelValue', 'activeTab', 'guard'],
    emits: ['update:modelValue', 'update:activeTab', 'close'],
    methods: {
      requestClose: () => shell.requestClose(),
      isInFront: () => shell.inFront,
    },
    template: '<div class="settings-modal-stub"><slot /></div>',
  },
}))
vi.mock('~/components/pages/settings/SettingsModalPage.vue', () => ({
  default: { props: ['id', 'label', 'icon'], template: '<div />' },
}))
for (const panel of ['FormInformation', 'FormSubmissionSettings', 'FormPrivacySettings', 'FormSecurityAccess', 'FormCustomSeo', 'FormAnalyticsSettings', 'FormCustomCode']) {
  vi.doMock(`~/components/open/forms/components/form-components/${panel}.vue`, () => ({ default: { template: '<div />' } }))
}
vi.mock('~/components/open/forms/components/form-components/FormSettingsGuardDialog.vue', () => ({
  default: { props: ['modelValue', 'issues', 'tabLabel', 'closing'], template: '<div />' },
}))

const { default: FormSettingsModal } = await import('../../components/open/forms/components/form-components/FormSettingsModal.vue')

const mountModal = (open = true) => mount(FormSettingsModal, {
  props: { modelValue: open, activeTab: 'general' },
  global: { mocks: { $t: (key: string) => key } },
  attachTo: document.body,
})

const pressEscape = () => {
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
  window.dispatchEvent(event)
  return event
}

beforeEach(() => {
  setActivePinia(createPinia())
  shell.requestClose.mockReset()
  shell.inFront = true
})

describe('Escape in the editor settings', () => {
  it('closes them through their guard while they are in front', () => {
    mountModal()
    const event = pressEscape()

    expect(shell.requestClose).toHaveBeenCalledOnce()
    expect(event.defaultPrevented).toBe(true)
  })

  it('leaves Escape to a dialog opened over them', () => {
    mountModal()
    shell.inFront = false
    const event = pressEscape()

    expect(shell.requestClose).not.toHaveBeenCalled()
    // Not taken, so the dialog in front still closes on it.
    expect(event.defaultPrevented).toBe(false)
  })

  it('leaves a field that is being typed in alone', () => {
    mountModal()
    const input = document.createElement('input')
    document.body.appendChild(input)
    input.focus()
    pressEscape()

    expect(shell.requestClose).not.toHaveBeenCalled()
    input.remove()
  })

  it('does nothing while they are closed', () => {
    mountModal(false)
    pressEscape()

    expect(shell.requestClose).not.toHaveBeenCalled()
  })
})
