// @vitest-environment nuxt
//
// A page that fails its check shows one validation toast, and the next try
// replaces it. The step check used to call the alert directly, so every failed
// "next" added another 10-second toast: on a phone three of them covered the
// inline errors and the navigation buttons (DISC revamp, phone-err-3-share).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { FormMode } from '../../lib/forms/FormModeStrategy'
import { useFormManager } from '../../lib/forms/composables/useFormManager'
import { useFormValidationToast } from '../../composables/forms/useFormValidationToast'

const precognition = vi.hoisted(() => ({ outcome: 'invalid' as 'invalid' | 'offline' | 'valid' }))
const toasts = vi.hoisted(() => new Map<string, string>())

// useFormManager pulls in Stripe's composable, which imports useI18n from
// #imports; the nuxt test environment cannot resolve that. No payment here.
vi.mock('~/composables/components/stripe/useStripeElements', () => ({
  createStripeElements: () => ({}),
}))

vi.mock('~/api/base', () => ({
  apiService: {
    mutate: vi.fn((_url: string, config: Record<string, any>) => {
      if (!config?.headers?.Precognition) return Promise.resolve({ type: 'success' })
      if (precognition.outcome === 'valid') return Promise.resolve(null)
      if (precognition.outcome === 'offline') return Promise.reject(new TypeError('Failed to fetch'))
      return Promise.reject(Object.assign(new Error('Unprocessable Content'), {
        response: { status: 422 },
        data: { message: 'invalid', errors: { name: ['השדה שם הוא שדה חובה.'] } },
      }))
    }),
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}))

vi.mock('~/composables/useAlert', () => {
  let next = 0
  const add = (kind: string) => () => {
    const id = `${kind}-${++next}`
    toasts.set(id, kind)
    return { id }
  }
  return {
    useAlert: () => ({
      formValidationError: add('validation'),
      error: add('connection'),
      success: vi.fn(),
      warning: vi.fn(),
      remove: (id: string) => toasts.delete(id),
    }),
  }
})

vi.stubGlobal('useI18n', () => ({ t: (key: string) => key, locale: { value: 'he' } }))
vi.stubGlobal('useWorkingFormStore', () => ({ setStructureService: vi.fn() }))
vi.stubGlobal('useFeatureFlag', () => () => false)
vi.stubGlobal('useAmplitude', () => ({ logEvent: vi.fn() }))
vi.stubGlobal('useConfetti', () => ({ play: vi.fn() }))
vi.stubGlobal('useIsIframe', () => false)

const form = {
  id: 912,
  slug: 'step-validation-toast',
  definition_revision: 1,
  form_pending_submission_key: 'openform-912-pending-submission-test',
  auto_save: false,
  enable_partial_submissions: false,
  presentation_style: 'classic',
  workspace_id: 1,
  use_captcha: false,
  properties: [
    { id: 'name', type: 'text', name: 'שם', required: true, hidden: false },
    {
      id: 'page-1',
      type: 'nf-page-break',
      name: 'המשך',
      hidden: false,
      next_btn_text: 'להמשך',
      previous_btn_text: 'חזרה',
    },
    { id: 'share', type: 'text', name: 'שיתוף', required: true, hidden: false },
  ],
}

const wrappers: VueWrapper[] = []

async function mountManager({ withPageSlot = false } = {}) {
  let manager: ReturnType<typeof useFormManager> | undefined
  let pageSlot: ReturnType<typeof useFormValidationToast> | undefined
  const wrapper = mount(defineComponent({
    setup() {
      pageSlot = withPageSlot ? useFormValidationToast() : undefined
      manager = useFormManager(form, FormMode.LIVE, { validationToast: pageSlot })
      return () => h('div')
    },
  }))
  wrappers.push(wrapper)
  if (!manager) throw new Error('Expected form manager to initialize')
  await manager.initialize({ eagerStructure: true, skipUrlParams: true })
  await flushPromises()
  return { manager, pageSlot, wrapper }
}

const shownKinds = () => [...toasts.values()]

describe('step validation toasts', () => {
  beforeEach(() => {
    // The app's i18n instance is not installed in this environment, and the
    // step check words its lost-connection toast through it.
    const nuxtApp = useNuxtApp() as unknown as { $i18n?: unknown, provide: (name: string, value: unknown) => void }
    if (!nuxtApp.$i18n) nuxtApp.provide('i18n', { t: (key: string) => key })
    window.localStorage.clear()
    window.history.replaceState({}, '', `/forms/${form.slug}`)
    precognition.outcome = 'invalid'
    toasts.clear()
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    wrappers.splice(0).forEach(wrapper => wrapper.unmount())
    window.localStorage.clear()
    vi.restoreAllMocks()
  })

  it('replaces the toast on every failed "next" instead of stacking them', async () => {
    const { manager } = await mountManager()

    for (let tap = 0; tap < 3; tap++) {
      await expect(manager.nextPage()).resolves.toBe(false)
    }

    expect(shownKinds()).toEqual(['validation'])
    expect(manager.state.currentPage).toBe(0)
  })

  it('takes the stale toast down once the page passes', async () => {
    const { manager } = await mountManager()
    await expect(manager.nextPage()).resolves.toBe(false)
    expect(shownKinds()).toEqual(['validation'])

    precognition.outcome = 'valid'
    await expect(manager.nextPage()).resolves.toBe(true)

    expect(shownKinds()).toEqual([])
    expect(manager.state.currentPage).toBe(1)
  })

  it('replaces it with one connection toast when the check never comes back', async () => {
    const { manager } = await mountManager()
    await manager.nextPage()

    precognition.outcome = 'offline'
    await manager.nextPage()
    await manager.nextPage()

    expect(shownKinds()).toEqual(['connection'])
  })

  it('shares the page slot, so a refused submit and a failed step show one toast', async () => {
    const { manager, pageSlot, wrapper } = await mountManager({ withPageSlot: true })
    pageSlot!.show({ errors: { share: ['השדה שיתוף הוא שדה חובה.'] } })

    await manager.nextPage()
    expect(shownKinds()).toEqual(['validation'])

    wrappers.splice(wrappers.indexOf(wrapper), 1)
    wrapper.unmount()
    expect(shownKinds()).toEqual([])
  })
})
