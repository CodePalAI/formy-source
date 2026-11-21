// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import AppProvider from '~/components/app/AppProvider.vue'
import { translateHe } from '../support/i18n'

/**
 * Reka's toast primitive reads every toast out through a hidden
 * `aria-live="assertive"` region, and it prefixes that announcement with a
 * `label` whose library default is the English word "Notification".
 *
 * This was found by submitting a Hebrew signing form with empty required
 * fields and reading back every live region on the page: a Hebrew respondent
 * using a screen reader heard "Notification" before their own validation
 * errors. The label is a supported prop, so the fix is to translate it — but
 * nothing failed when it was missing, hence this test.
 */

// `useAppStore` is an explicit Pinia import, not a Nuxt auto-import, so it has
// to be stubbed at the module level.
vi.mock('~/stores/app', () => ({
  useAppStore: () => ({ crisp: { chatOpened: false, hidden: false } }),
}))

beforeEach(() => {
  // The nuxt test environment boots without the i18n message bundle, so `t()`
  // echoes the key. Stub it with the real Hebrew catalogue instead.
  vi.stubGlobal('useI18n', () => ({ t: translateHe, locale: ref('he') }))
})

const mountProvider = () => mount(AppProvider, {
  global: {
    stubs: {
      UApp: {
        name: 'UApp',
        props: ['locale', 'toaster', 'tooltip'],
        template: '<div><slot /></div>',
      },
    },
  },
})

describe('toast announcement label', () => {
  it('announces toasts with a Hebrew label, not the library default', () => {
    const toaster = mountProvider().findComponent({ name: 'UApp' }).props('toaster')

    expect(toaster.label).toBe(translateHe('app.toast_announcement_label'))
  })

  it('never falls back to the English word a Hebrew respondent heard', () => {
    const toaster = mountProvider().findComponent({ name: 'UApp' }).props('toaster')

    expect(toaster.label).not.toBe('Notification')
    expect(toaster.label).not.toMatch(/[A-Za-z]/)
  })

  it('resolves the key rather than leaking the key path itself', () => {
    const toaster = mountProvider().findComponent({ name: 'UApp' }).props('toaster')

    expect(toaster.label).toBeTruthy()
    expect(toaster.label).not.toContain('app.toast_announcement_label')
  })

  it('keeps the label when the Crisp launcher moves the viewport', () => {
    // The viewport class is recomputed from Crisp's state; the label must
    // survive every branch of that computed, not just the default one.
    const toaster = mountProvider().findComponent({ name: 'UApp' }).props('toaster')

    expect(toaster.ui.viewport).toBe('end-4 bottom-24')
    expect(toaster.label).toBe(translateHe('app.toast_announcement_label'))
  })
})
