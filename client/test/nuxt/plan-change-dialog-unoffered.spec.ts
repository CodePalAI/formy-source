// @vitest-environment nuxt
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import PlanChangeDialog from '~/components/users/settings/billing/PlanChangeDialog.vue'
import { normalizeTier } from '~/lib/billing/plan-matrix'

/*
 * `fireberry_integration` is a plan feature from Basic up, but Formy for
 * Fireberry is not offered yet: the plan-change dialog every customer sees
 * when moving between Lite and Basic must not name it, and must never fall
 * back to a raw feature key.
 */
const stubs = {
  // The real UModal teleports and only renders its body when open.
  UModal: { props: ['open', 'title'], template: '<div v-if="open" class="modal-stub"><slot name="body" /></div>' },
  UIcon: { props: ['name'], template: '<span class="icon-stub" />' },
  UButton: {
    props: ['label', 'loading', 'disabled'],
    emits: ['click'],
    template: '<button :disabled="disabled" @click="$emit(\'click\', $event)">{{ label }}<slot /></button>',
  },
}

describe('the plan-change dialog and a capability not offered yet', () => {
  it.each([
    ['upgrade', 'lite', 'basic', 'billing-upgrade-gains'],
    ['downgrade', 'basic', 'lite', 'billing-downgrade-impact'],
  ])('a %s from %s to %s says what changes without Fireberry or a raw key', (direction, from, to, testid) => {
    const fromTier = normalizeTier(from)
    const toTier = normalizeTier(to)
    expect(fromTier.features.fireberry_integration).not.toBe(toTier.features.fireberry_integration)

    const wrapper = mount(PlanChangeDialog, {
      props: { open: true, fromTier, toTier, direction, priceLabel: '₪89' },
      global: { stubs },
    })

    const changes = wrapper.get(`[data-testid="${testid}"]`).text()
    expect(changes.trim().length).toBeGreaterThan(0)
    expect(wrapper.text()).not.toMatch(/fireberry|פיירברי/i)
    expect(wrapper.text()).not.toMatch(/\b[a-z]+_[a-z_]+\b/)
  })
})
