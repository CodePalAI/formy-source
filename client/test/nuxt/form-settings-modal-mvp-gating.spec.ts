// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref, nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'

/**
 * Strict-parity contract — FormSettingsModal tab surface.
 *
 * Legacy `mvp_mode` no longer hides editor settings tabs. The modal always
 * exposes the full Formy tab set and never rewrites `activeTab` based on
 * the legacy flag value.
 */

const mvpFlagRef = ref(true)

vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlag: (name: string) => (name === 'mvp_mode' ? mvpFlagRef.value : null),
  useFeatureFlagRef: (name: string) => (name === 'mvp_mode' ? mvpFlagRef : ref(null)),
}))

// Nuxt UI's defineShortcuts is an auto-import the vitest environment does not
// expose; a panel rendered here may still reach for it. Provide a no-op stub.
;(globalThis as unknown as Record<string, unknown>).defineShortcuts = () => {}

// Stub the shared SettingsModal + SettingsModalPage so we can count pages by id.
vi.mock('~/components/pages/settings/SettingsModal.vue', () => ({
  default: {
    name: 'SettingsModalStub',
    props: ['modelValue', 'activeTab'],
    emits: ['update:modelValue', 'update:active-tab', 'close'],
    template: '<div class="settings-modal-stub"><slot /></div>',
  },
}))
vi.mock('~/components/pages/settings/SettingsModalPage.vue', () => ({
  default: {
    name: 'SettingsModalPageStub',
    props: ['id', 'label', 'icon'],
    template: '<div class="settings-modal-page-stub" :data-tab-id="id" />',
  },
}))

// Stub the heavy form-settings panels so they never mount.
vi.mock('~/components/open/forms/components/form-components/FormInformation.vue', () => ({
  default: { template: '<div />' },
}))
vi.mock('~/components/open/forms/components/form-components/FormSubmissionSettings.vue', () => ({
  default: { template: '<div />' },
}))
vi.mock('~/components/open/forms/components/form-components/FormSecurityAccess.vue', () => ({
  default: { template: '<div />' },
}))
vi.mock('~/components/open/forms/components/form-components/FormCustomSeo.vue', () => ({
  default: { template: '<div />' },
}))
vi.mock('~/components/open/forms/components/form-components/FormCustomCode.vue', () => ({
  default: { template: '<div />' },
}))

// Not part of the tab surface under test, and it is built from Nuxt UI
// components the vitest environment does not register.
vi.mock('~/components/open/forms/components/form-components/FormSettingsGuardDialog.vue', () => ({
  default: { props: ['modelValue', 'issues', 'tabLabel'], template: '<div />' },
}))

// @ts-expect-error — SFC without TS types
import FormSettingsModal from '../../components/open/forms/components/form-components/FormSettingsModal.vue'

const mountModal = (props: Record<string, unknown>) =>
  mount(FormSettingsModal, {
    props,
    global: {
      mocks: { $t: (key: string) => key },
    },
  })

const tabIds = (html: string) => {
  const matches = html.match(/data-tab-id="([^"]+)"/g) ?? []
  return matches.map((m) => m.replace(/data-tab-id="([^"]+)"/, '$1'))
}

beforeEach(() => {
  // The modal reads the working form from the store to run its leave-guard, so
  // it needs a live Pinia even though every tab panel here is stubbed out.
  setActivePinia(createPinia())
  mvpFlagRef.value = true
})

describe('FormSettingsModal strict parity tab surface', () => {
  it('renders all 7 tabs even when mvp_mode=true', () => {
    mvpFlagRef.value = true
    const wrapper = mountModal({ modelValue: true, activeTab: 'general' })
    const ids = tabIds(wrapper.html())
    expect(ids).toEqual(['general', 'submission', 'privacy', 'security', 'seo', 'analytics', 'custom-code'])
  })

  it('renders all 7 tabs when mvp_mode=false', () => {
    mvpFlagRef.value = false
    const wrapper = mountModal({ modelValue: true, activeTab: 'general' })
    const ids = tabIds(wrapper.html())
    expect(ids).toEqual(['general', 'submission', 'privacy', 'security', 'seo', 'analytics', 'custom-code'])
  })

  it('does not rewrite activeTab when opened on security under mvp_mode=true', async () => {
    mvpFlagRef.value = true
    const wrapper = mountModal({ modelValue: true, activeTab: 'security' })
    await nextTick()
    expect(wrapper.emitted('update:activeTab') ?? []).toEqual([])
  })

  it('does not rewrite activeTab when mvp_mode flips while modal is open', async () => {
    mvpFlagRef.value = false
    const wrapper = mountModal({ modelValue: true, activeTab: 'security' })
    await nextTick()
    expect(wrapper.emitted('update:activeTab') ?? []).toEqual([])

    mvpFlagRef.value = true
    await nextTick()
    expect(wrapper.emitted('update:activeTab') ?? []).toEqual([])
  })
})
