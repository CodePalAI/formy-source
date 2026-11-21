import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { mountSuspended } from '@nuxt/test-utils/runtime'

// @ts-expect-error SFC import transformed by Nuxt Vitest
import StudioAnswerLine from '~/components/studio/map/StudioAnswerLine.vue'

/**
 * A step that holds for ten seconds gets one quiet line under it, and the
 * next step takes it away again.
 */
const stubs = {
  UIcon: { props: ['name'], template: '<i :data-icon="name" />' },
  UButton: { props: ['label'], template: '<button type="button">{{ label }}</button>' },
  UDropdownMenu: { template: '<div><slot /></div>' },
  UInput: true,
}

function thinking(stepKey: string) {
  return {
    id: 'turn-1',
    phase: 'thinking',
    text: 'אילו טפסים מזכירים פקס?',
    steps: [{ key: stepKey, label: stepKey === 'understand' ? 'מבינים את הבקשה' : 'מחפשים בטפסים', status: 'active' }],
  }
}

describe('StudioAnswerLine, a step that takes long', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('says it is still going after ten seconds on one step, and stops saying it on the next', async () => {
    const wrapper = await mountSuspended(StudioAnswerLine, { props: { turn: thinking('understand') }, global: { stubs } })
    const slow = () => wrapper.find('[data-testid="studio-answer-slow"]')

    await vi.advanceTimersByTimeAsync(9000)
    expect(slow().exists()).toBe(false)

    await vi.advanceTimersByTimeAsync(1500)
    expect(slow().exists()).toBe(true)
    expect(slow().attributes('role')).toBe('status')

    await wrapper.setProps({ turn: thinking('search') })
    await nextTick()
    expect(slow().exists()).toBe(false)

    await vi.advanceTimersByTimeAsync(10500)
    expect(slow().exists()).toBe(true)
  })
})
