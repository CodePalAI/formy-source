// @vitest-environment nuxt
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { h, nextTick, ref } from 'vue'

vi.mock('~/composables/usePlanLimitUpgrade', () => ({ openPlanLimitUpgrade: vi.fn() }))
vi.mock('~/composables/query/useCurrentWorkspace', () => ({
  useCurrentWorkspace: () => ({ current: ref({ plan_tier: 'free' }) }),
}))
vi.mock('~/composables/useFeatureFlag', () => ({ useFeatureFlag: () => true }))

;(globalThis as unknown as Record<string, unknown>).useI18n = () => ({
  t: (key: string) => key,
  locale: ref('en'),
})
;(globalThis as unknown as Record<string, unknown>).useAppModals = () => ({
  openSubscriptionModal: vi.fn(),
})

// @ts-expect-error — Vue SFC import has no TS types in this harness.
import MentionInput from '../../components/forms/heavy/MentionInput.vue'

const observed: unknown[] = []

class StrictResizeObserver {
  observe(target: unknown) {
    // Chrome's behaviour, which is what produced the production TypeError:
    // anything that is not an Element is rejected outright.
    if (!(target instanceof Element)) {
      throw new TypeError(
        "Failed to execute 'observe' on 'ResizeObserver': parameter 1 is not of type 'Element'.",
      )
    }
    observed.push(target)
  }

  unobserve() {}
  disconnect() {}
}

/**
 * `UButton` renders `ULink` -> `NuxtLink custom`, whose render result is a
 * Fragment. Vue exposes a Fragment's leading Text anchor as the component's
 * `$el`, so the real button is only reachable through `nextElementSibling`.
 * Stubbing `UButton` as a bare `<button>` — as the other MentionInput specs do
 * — hides exactly the shape that crashed in production, so this stub keeps the
 * fragment root.
 */
const stubs = {
  InputWrapper: {
    template: '<div><slot name="label" /><slot /><slot name="help" /><slot name="error" /></div>',
  },
  MentionDropdown: { template: '<div><slot /></div>' },
  UButton: {
    inheritAttrs: false,
    setup(_props: unknown, { slots }: { slots: Record<string, () => unknown> }) {
      // Returning an array is what makes Vue wrap the render result in a
      // Fragment; a single-root `v-if` template gets compiled back down to the
      // element itself and would not reproduce the bug.
      return () => [h('button', { type: 'button' }, slots.default?.())]
    },
  },
  UTooltip: { template: '<span><slot /></span>' },
  ProTag: true,
  Icon: true,
}

let originalResizeObserver: unknown
let errors: unknown[]
let onError: (event: ErrorEvent) => void

beforeEach(() => {
  observed.length = 0
  errors = []
  originalResizeObserver = (globalThis as Record<string, unknown>).ResizeObserver
  ;(globalThis as Record<string, unknown>).ResizeObserver = StrictResizeObserver
  onError = event => errors.push(event.error ?? event.message)
  window.addEventListener('error', onError)
})

afterEach(() => {
  window.removeEventListener('error', onError)
  ;(globalThis as Record<string, unknown>).ResizeObserver = originalResizeObserver
})

const mountInput = (props: Record<string, unknown> = {}) => mount(MentionInput, {
  attachTo: document.body,
  props: { name: 'subject', modelValue: '', ...props },
  global: { stubs },
})

describe('MentionInput measures the mention button without crashing', () => {
  it('the stub really reproduces a fragment root, so this test can still fail', () => {
    const wrapper = mount({ components: { UButton: stubs.UButton }, template: '<UButton ref="b" />' })
    const el = (wrapper.vm.$refs.b as { $el: Node }).$el

    expect(el instanceof Element).toBe(false)
    expect(el.nodeType).toBe(Node.TEXT_NODE)
    wrapper.unmount()
  })

  it.each([
    ['with the mention picker', {}],
    ['with the picker gated behind an upgrade', { disableMention: true, upgradeScenario: 'mentions' }],
    ['with a labelled button', { mentionButtonLabel: 'Add field' }],
  ])('observes the button element %s', async (_label, props) => {
    const wrapper = mountInput(props)
    await nextTick()
    await nextTick()

    expect(errors).toEqual([])
    expect(observed.length).toBeGreaterThan(0)
    for (const target of observed) expect(target).toBeInstanceOf(Element)
    expect((observed[0] as Element).tagName).toBe('BUTTON')

    wrapper.unmount()
  })

  it('observes nothing rather than throwing when the button is absent', async () => {
    const wrapper = mount(MentionInput, {
      attachTo: document.body,
      props: { name: 'subject', modelValue: '', disabled: true, disableMention: true },
      global: { stubs: { ...stubs, UButton: { template: '<span v-if="false" />' } } },
    })
    await nextTick()
    await nextTick()

    expect(errors).toEqual([])
    expect(observed).toEqual([])
    wrapper.unmount()
  })
})
