import { describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'

// @ts-expect-error SFC import transformed by Nuxt Vitest
import StudioRequestBar from '~/components/studio/map/StudioRequestBar.vue'

/**
 * "ניקוי" clears the whole view in one click, whatever is typed; Esc closes
 * only the topmost layer (a question being typed first, then the page's).
 */
const stubs = {
  UIcon: true,
  UButton: { props: ['label'], template: '<button type="button" v-bind="$attrs">{{ label }}<slot /></button>' },
}

function mount(props = {}) {
  return mountSuspended(StudioRequestBar, {
    props: { asked: 'אילו טפסים מזכירים פקס?', answered: true, ...props },
    global: { stubs },
  })
}

describe('StudioRequestBar, the way back', () => {
  it('clears everything in one click, even with a new question half-typed', async () => {
    const wrapper = await mount()
    const input = wrapper.find('[data-testid="studio-request-input"]')
    await input.setValue('אילו טפסים מזכירים וואטסאפ')

    await wrapper.find('[data-testid="studio-request-clear"]').trigger('click')

    expect(wrapper.emitted('reset')).toHaveLength(1)
    expect((input.element as HTMLTextAreaElement).value).toBe('')
  })

  it('shows "ניקוי" for a selection or a change running, with nothing typed', async () => {
    const wrapper = await mount({ asked: '', answered: true })
    expect(wrapper.find('[data-testid="studio-request-clear"]').exists()).toBe(true)
    const idle = await mount({ asked: '', answered: false })
    expect(idle.find('[data-testid="studio-request-clear"]').exists()).toBe(false)
  })

  it('on Esc, takes back a question being typed first, then hands the next layer to the page', async () => {
    const wrapper = await mount()
    const input = wrapper.find('[data-testid="studio-request-input"]')
    await input.setValue('אילו טפסים מזכירים וואטסאפ')

    await input.trigger('keydown', { key: 'Escape' })
    expect((input.element as HTMLTextAreaElement).value).toBe('אילו טפסים מזכירים פקס?')
    expect(wrapper.emitted('escape')).toBeUndefined()
    expect(wrapper.emitted('reset')).toBeUndefined()

    await input.trigger('keydown', { key: 'Escape' })
    expect(wrapper.emitted('escape')).toHaveLength(1)
    expect(wrapper.emitted('reset')).toBeUndefined()
  })
})
