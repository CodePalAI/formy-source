import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import PlanStrippedFeaturesNotice from '../../components/open/forms/components/PlanStrippedFeaturesNotice.vue'

/**
 * The toast on an explicit save covers the author who keeps working. This
 * covers the one who edited, let the two-second autosave run — which is the
 * save that actually deletes the value — and closed the tab. For them the
 * response carrying `plan_strip_warnings` was discarded unread, and the next
 * save has nothing left to strip and so reports nothing.
 */
const openSubscriptionModal = vi.fn()
const dismiss = vi.fn()

vi.mock('~/composables/query/forms/useForms', () => ({
  useForms: () => ({ dismissStrippedFeatures: () => ({ mutate: dismiss }) }),
}))

// The real ranking and the real scenario map; only the modal is intercepted.
vi.mock('~/composables/usePlanLimitUpgrade', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  openPlanLimitUpgrade: (payload: Record<string, unknown>, options: Record<string, unknown>) =>
    openSubscriptionModal({
      plan: payload.target_plan,
      scenario: payload.code,
      ...options,
    }),
}))

/**
 * The real markup, not a stubbed alert. It floats clear of the page flow so it
 * cannot shove the editor down when the form's response finally lands, and the
 * placement is as much a requirement as the wording — so the test reads it off
 * the element rather than trusting a stub to have kept it.
 */
const UButton = defineComponent({
  props: ['label', 'icon', 'ariaLabel'],
  template: '<button v-bind="$attrs" @click="$emit(\'click\')">{{ label }}</button>',
})

const UIcon = defineComponent({ props: ['name'], template: '<i />' })

function mountNotice(features: string[]) {
  return mount(PlanStrippedFeaturesNotice, {
    props: { features, formId: 7 },
    global: { stubs: { UButton, UIcon, Transition: false } },
  })
}

describe('PlanStrippedFeaturesNotice', () => {
  beforeEach(() => {
    openSubscriptionModal.mockReset()
    dismiss.mockReset()

  })

  it('renders nothing when the form lost nothing', () => {
    expect(mountNotice([]).find('[data-testid="plan-stripped-features"]').exists()).toBe(false)
  })

  it('asks for the sentence that names what was removed', () => {
    const wrapper = mountNotice(['custom_css', 'file_upload'])
    const text = wrapper.find('[data-testid="plan-stripped-description"]').text()

    expect(text).toBe('plan_limits.strip_warnings_banner.description')
  })

  it('renders once the form lost something', () => {
    expect(mountNotice(['custom_css']).find('[data-testid="plan-stripped-features"]').exists()).toBe(true)
  })

  /**
   * The server records them in the order its coercion tables declare, which
   * runs cheapest-first — so offering the first would sell a plan that brings
   * back only the cheapest of what was taken.
   */
  it('offers the plan that restores the dearest thing it lost', async () => {
    const wrapper = mountNotice(['remove_branding', 'custom_css'])

    await wrapper.find('[data-testid="plan-stripped-cta"]').trigger('click')

    expect(openSubscriptionModal).toHaveBeenCalledWith(
      expect.objectContaining({ plan: 'pro', scenario: 'custom_css' }),
    )
  })

  it('carries the deletion wording into the modal rather than a one-feature advert', async () => {
    const wrapper = mountNotice(['custom_css'])
    const description = wrapper.find('[data-testid="plan-stripped-description"]').text()

    await wrapper.find('[data-testid="plan-stripped-cta"]').trigger('click')

    expect(openSubscriptionModal.mock.calls[0][0].modal_description).toBe(description)
  })

  it('hides at once and clears the record behind it', async () => {
    const wrapper = mountNotice(['custom_css'])

    await wrapper.find('[data-testid="plan-stripped-dismiss"]').trigger('click')

    // Nobody should watch a spinner to close an alert; a failed clear just
    // means it is still waiting on the next load.
    expect(wrapper.find('[data-testid="plan-stripped-features"]').exists()).toBe(false)
    expect(dismiss).toHaveBeenCalledWith(7)
  })

  /**
   * The form this describes is fetched, so the notice arrives after the editor
   * has painted — once in the middle of a conversation with the assistant. In
   * the page flow that shoved the whole editor down under the author's cursor
   * and read as though the request they had just sent had broken something.
   * Floating is what stops that, so it is asserted rather than assumed.
   */
  it('floats clear of the page so a late arrival cannot move the editor', () => {
    const classes = mountNotice(['custom_css']).find('[data-testid="plan-stripped-features"]').classes()

    expect(classes).toContain('fixed')
    expect(classes.some((name) => name.startsWith('z-'))).toBe(true)
  })

  /**
   * A value dropped on some earlier save is news, not an emergency. `alert`
   * interrupts a screen reader mid-sentence to say so; `status` waits its turn.
   */
  it('is announced politely rather than asserted', () => {
    const card = mountNotice(['custom_css']).get('[role="status"]')

    expect(card.attributes('aria-live')).toBe('polite')
  })
})
