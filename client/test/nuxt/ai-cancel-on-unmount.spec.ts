// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { mount } from '@vue/test-utils'

/**
 * Both AI composables cancel whatever is in flight when their component goes
 * away, and cancelling rejects the promise the run was waiting on. That is
 * right when a person presses stop — the caller is there to catch it. On
 * unmount there is no caller left, so the rejection escaped to the runtime.
 *
 * Nothing failed as a result, which is what made it expensive: every test
 * passed and the suite still exited non-zero, because Vitest will not call a
 * run clean while errors escaped it. A green-looking local run and a red
 * pipeline disagreed for four commits.
 *
 * Each test starts a run that never settles and unmounts underneath it. A
 * rejection nobody catches fails the file, the same way it failed the build.
 */

const chatMock = vi.fn()
const generateMock = vi.fn()
const getMock = vi.fn()
const usage = vi.fn()

vi.mock('~/api/forms', () => ({
  formsApi: {
    ai: {
      chat: (...args: unknown[]) => chatMock(...args),
      generate: (...args: unknown[]) => generateMock(...args),
      get: (...args: unknown[]) => getMock(...args),
      usage: (...args: unknown[]) => usage(...args),
    },
  },
}))

vi.mock('~/composables/forms/useAiQuota', () => ({
  useAiQuota: () => ({ apply: vi.fn(), refresh: vi.fn() }),
}))

import { useAiFormChat } from '~/composables/forms/useAiFormChat'
import { useAiGenerationJob } from '~/composables/forms/useAiGenerationJob'

/** Never settles, so the run is still in flight when the component goes. */
const pending = () => new Promise(() => {})

function mountWith(setup: () => unknown) {
  return mount(defineComponent({ setup, render: () => h('div') }))
}

/** Anything the runtime failed to deliver arrives here. */
function captureUnhandled() {
  const seen: unknown[] = []
  const onRejection = (reason: unknown) => seen.push(reason)

  process.on('unhandledRejection', onRejection)

  return { seen, stop: () => process.off('unhandledRejection', onRejection) }
}

beforeEach(() => {
  chatMock.mockReset()
  generateMock.mockReset()
  getMock.mockReset()
  usage.mockReset()
  usage.mockResolvedValue({})
})

describe('a turn cancelled by unmount', () => {
  it('leaves no rejection for the runtime to find', async () => {
    // The POST has to land: `cancel()` can only reject a turn that reached
    // polling, because that is where the reject handle is stored. A pending
    // POST cancels silently and would test nothing.
    chatMock.mockResolvedValue({ ai_form_completion_id: 7 })
    getMock.mockImplementation(pending)
    const watcher = captureUnhandled()

    // Deliberately unhandled: a component that fires a turn and is then torn
    // down is the entire case, and a `.catch` here would test the opposite.
    const wrapper = mountWith(() => {
      const chat = useAiFormChat()
      chat.send({ prompt: 'הוסיפו שדה טלפון', formStructure: { title: 'ט', properties: [] } })

      return chat
    })

    // Let the POST settle and the poll start before pulling the rug.
    await new Promise((resolve) => setTimeout(resolve, 10))
    wrapper.unmount()
    await new Promise((resolve) => setTimeout(resolve, 20))
    watcher.stop()

    expect(watcher.seen).toEqual([])
  })
})

describe('a generation cancelled by unmount', () => {
  it('leaves no rejection for the runtime to find', async () => {
    generateMock.mockResolvedValue({ ai_form_completion_id: 9 })
    getMock.mockImplementation(pending)
    const watcher = captureUnhandled()

    const wrapper = mountWith(() => {
      const job = useAiGenerationJob()
      job.start({ prompt: 'טופס יצירת קשר' })

      return job
    })

    // Let the POST settle and the poll start before pulling the rug.
    await new Promise((resolve) => setTimeout(resolve, 10))
    wrapper.unmount()
    await new Promise((resolve) => setTimeout(resolve, 20))
    watcher.stop()

    expect(watcher.seen).toEqual([])
  })
})
