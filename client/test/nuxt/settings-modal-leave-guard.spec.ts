// @vitest-environment nuxt
import { describe, it, expect, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick } from 'vue'

/**
 * The leave-guard contract on the shared settings shell.
 *
 * The rules themselves are unit-tested; what can only be checked here is that
 * the shell actually routes user-initiated navigation through the guard — that
 * a tab click and the close button both ask first, and that a veto leaves the
 * user exactly where they were.
 */

vi.mock('~/components/global/NavigationList.vue', () => ({
  default: {
    name: 'NavigationListStub',
    props: ['items'],
    emits: ['item-click'],
    template: `<ul>
      <li v-for="item in items" :key="item.id">
        <button :data-nav-id="item.id" @click="$emit('item-click', item)">{{ item.label }}</button>
      </li>
    </ul>`,
  },
}))

// @ts-expect-error — SFC without TS types
import SettingsModal from '../../components/pages/settings/SettingsModal.vue'
// @ts-expect-error — SFC without TS types
import SettingsModalPage from '../../components/pages/settings/SettingsModalPage.vue'

const Host = {
  components: { SettingsModal, SettingsModalPage },
  props: {
    guard: { type: Function, default: null },
  },
  template: `
    <SettingsModal ref="shell" :model-value="true" :active-tab="activeTab" :guard="guard"
      @update:activeTab="activeTab = $event" @close="closed = true">
      <SettingsModalPage id="general" label="General" icon="i-heroicons-cog" />
      <SettingsModalPage id="seo" label="SEO" icon="i-heroicons-link" />
    </SettingsModal>
  `,
  data() {
    return { activeTab: 'general', closed: false }
  },
}

const mountHost = (guard: unknown = null) =>
  mount(Host, {
    props: { guard },
    global: {
      mocks: { $t: (key: string) => key },
      stubs: {
        UModal: {
          name: 'UModalStub',
          props: ['dismissible', 'content'],
          template: '<div><slot name="content" /></div>',
        },
        UButton: {
          props: ['icon', 'ariaLabel'],
          template: '<button v-bind="$attrs" @click="$emit(\'click\')"><slot /></button>',
        },
        UIcon: true,
        USkeleton: true,
        VTransition: { template: '<div><slot /></div>' },
      },
    },
  })

const clickTab = async (wrapper: ReturnType<typeof mountHost>, id: string) => {
  await wrapper.find(`[data-nav-id="${id}"]`).trigger('click')
  await flushPromises()
  await nextTick()
}

describe('SettingsModal leave guard', () => {
  it('switches tabs freely when no guard is supplied', async () => {
    const wrapper = mountHost(null)
    await nextTick()

    await clickTab(wrapper, 'seo')

    expect(wrapper.vm.activeTab).toBe('seo')
  })

  it('asks the guard before leaving, passing where the user came from and is going', async () => {
    const guard = vi.fn().mockResolvedValue(true)
    const wrapper = mountHost(guard)
    await nextTick()

    await clickTab(wrapper, 'seo')

    expect(guard).toHaveBeenCalledWith('general', 'seo')
    expect(wrapper.vm.activeTab).toBe('seo')
  })

  it('keeps the user on the tab when the guard vetoes', async () => {
    const guard = vi.fn().mockResolvedValue(false)
    const wrapper = mountHost(guard)
    await nextTick()

    await clickTab(wrapper, 'seo')

    expect(wrapper.vm.activeTab).toBe('general')
  })

  it('does not consult the guard for a click on the current tab', async () => {
    const guard = vi.fn().mockResolvedValue(true)
    const wrapper = mountHost(guard)
    await nextTick()

    await clickTab(wrapper, 'general')

    expect(guard).not.toHaveBeenCalled()
  })

  it('asks the guard before closing, with a null destination', async () => {
    const guard = vi.fn().mockResolvedValue(true)
    const wrapper = mountHost(guard)
    await nextTick()

    wrapper.vm.$refs.shell.requestClose()
    await flushPromises()
    await nextTick()

    expect(guard).toHaveBeenCalledWith('general', null)
    expect(wrapper.vm.closed).toBe(true)
  })

  it('keeps the modal open when the guard vetoes a close', async () => {
    const guard = vi.fn().mockResolvedValue(false)
    const wrapper = mountHost(guard)
    await nextTick()

    wrapper.vm.$refs.shell.requestClose()
    await flushPromises()
    await nextTick()

    expect(wrapper.vm.closed).toBe(false)
  })

  // A guard that throws is a bug in the guard, not a reason to trap someone in
  // a dialog they cannot leave.
  it('lets navigation through when the guard itself blows up', async () => {
    const guard = vi.fn().mockRejectedValue(new Error('boom'))
    const wrapper = mountHost(guard)
    await nextTick()

    await clickTab(wrapper, 'seo')

    expect(wrapper.vm.activeTab).toBe('seo')
  })

  // Escape and click-outside are handled natively by the modal, which knows
  // nothing about the guard, so a guarded modal opts out of native dismissal
  // and re-implements the backdrop click on top of the guard.
  it('turns off native dismissal so Escape cannot bypass the guard', async () => {
    const guarded = mountHost(vi.fn().mockResolvedValue(true))
    await nextTick()
    expect(guarded.findComponent({ name: 'UModalStub' }).props('dismissible')).toBe(false)

    const unguarded = mountHost(null)
    await nextTick()
    expect(unguarded.findComponent({ name: 'UModalStub' }).props('dismissible')).toBe(true)
  })

  const pointerDownOutside = (
    wrapper: ReturnType<typeof mountHost>,
    target: EventTarget | null = document.body,
  ) => {
    const handler = wrapper.findComponent({ name: 'UModalStub' }).props('content').onPointerDownOutside
    const event = { target, preventDefault: vi.fn() }
    handler(event)
    return event
  }

  describe('clicking the backdrop', () => {
    it('closes the modal when the guard is happy', async () => {
      const guard = vi.fn().mockResolvedValue(true)
      const wrapper = mountHost(guard)
      await nextTick()

      const event = pointerDownOutside(wrapper)
      await flushPromises()

      // Native dismissal is suppressed and replaced by a guarded close, so the
      // guard is asked about the close (toId === null) before it happens.
      expect(event.preventDefault).toHaveBeenCalled()
      expect(guard).toHaveBeenCalledWith('general', null)
      expect(wrapper.vm.closed).toBe(true)
    })

    it('keeps the modal open and nudges when the guard refuses', async () => {
      const guard = vi.fn().mockResolvedValue(false)
      const wrapper = mountHost(guard)
      await nextTick()

      pointerDownOutside(wrapper)
      await flushPromises()
      await nextTick()

      expect(wrapper.vm.closed).toBe(false)
      expect(wrapper.find('.settings-modal-nudge').exists()).toBe(true)
    })

    it('nudges when a blocked tab switch is refused', async () => {
      const wrapper = mountHost(vi.fn().mockResolvedValue(false))
      await nextTick()

      await clickTab(wrapper, 'seo')

      expect(wrapper.vm.activeTab).toBe('general')
      expect(wrapper.find('.settings-modal-nudge').exists()).toBe(true)
    })

    it('ignores clicks landing on the Crisp widget', async () => {
      const guard = vi.fn().mockResolvedValue(true)
      const wrapper = mountHost(guard)
      await nextTick()

      const crisp = document.createElement('div')
      crisp.className = 'crisp-client'
      document.body.appendChild(crisp)

      const event = pointerDownOutside(wrapper, crisp)
      await flushPromises()

      // Talking to support is not a request to close the settings.
      expect(event.preventDefault).toHaveBeenCalled()
      expect(guard).not.toHaveBeenCalled()
      expect(wrapper.vm.closed).toBe(false)
      crisp.remove()
    })
  })

  // Escape is the settings' own (it runs the guard), but only while they are
  // in front: a question opened over them, such as the one before a signature
  // form is published, takes its own Escape.
  it('knows whether it is the dialog in front', async () => {
    const wrapper = mountHost(null)
    await nextTick()
    const { id } = wrapper.findComponent({ name: 'UModalStub' }).props('content')
    expect(id).toBeTruthy()

    const own = document.createElement('div')
    own.setAttribute('role', 'dialog')
    own.dataset.state = 'open'
    own.id = id
    document.body.appendChild(own)
    const shell = (wrapper.vm.$refs.shell as { isInFront: () => boolean })
    expect(shell.isInFront()).toBe(true)

    const question = document.createElement('div')
    question.setAttribute('role', 'dialog')
    question.dataset.state = 'open'
    document.body.appendChild(question)
    expect(shell.isInFront()).toBe(false)

    question.dataset.state = 'closed'
    expect(shell.isInFront()).toBe(true)
    own.remove()
    question.remove()
  })
})
