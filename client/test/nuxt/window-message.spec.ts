import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import { useWindowMessage } from '~/composables/useWindowMessage'

class FakeBroadcastChannel {
  static channels = new Map<string, Set<FakeBroadcastChannel>>()

  name: string
  onmessage: ((event: { data: unknown }) => void) | null = null

  constructor(name: string) {
    this.name = name
    const channels = FakeBroadcastChannel.channels.get(name) ?? new Set()
    channels.add(this)
    FakeBroadcastChannel.channels.set(name, channels)
  }

  postMessage(data: unknown) {
    FakeBroadcastChannel.channels.get(this.name)?.forEach((channel) => {
      if (channel === this) return
      queueMicrotask(() => channel.onmessage?.({ data }))
    })
  }

  close() {
    FakeBroadcastChannel.channels.get(this.name)?.delete(this)
  }

  static reset() {
    FakeBroadcastChannel.channels.clear()
  }
}

function mountHarness() {
  return mount(defineComponent({
    setup() {
      const received = ref<unknown>('unset')
      const receiver = useWindowMessage('auth-complete')
      const sender = useWindowMessage('auth-complete')

      receiver.listen((payload) => {
        received.value = payload
      })

      return {
        received,
        send: (options = {}) => sender.send(null, options),
      }
    },
    render: () => h('div'),
  }))
}

describe('useWindowMessage', () => {
  beforeEach(() => {
    FakeBroadcastChannel.reset()
    vi.stubGlobal('BroadcastChannel', FakeBroadcastChannel)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('continues to deliver legacy string messages', async () => {
    const wrapper = mountHarness()

    await wrapper.vm.send({ waitForAcknowledgment: false })
    await Promise.resolve()

    expect(wrapper.vm.received).toBeUndefined()
    wrapper.unmount()
  })

  it('delivers a structured payload to new listeners', async () => {
    const wrapper = mountHarness()
    const payload = { isNewUser: true, source: 'google' }

    await wrapper.vm.send({ payload, waitForAcknowledgment: false })
    await Promise.resolve()

    expect(wrapper.vm.received).toEqual(payload)
    wrapper.unmount()
  })

  it('preserves acknowledgment behavior for structured messages', async () => {
    const wrapper = mountHarness()

    await expect(wrapper.vm.send({ payload: { isNewUser: false } })).resolves.toBe(true)
    wrapper.unmount()
  })
})