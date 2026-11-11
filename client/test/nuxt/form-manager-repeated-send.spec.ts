// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { FormMode } from '../../lib/forms/FormModeStrategy'
import { useFormManager } from '../../lib/forms/composables/useFormManager'

const sends: Array<Record<string, any>> = []
const replies: Array<() => Promise<unknown>> = []
const hash = '4859e121-1b52-46fb-a4db-41a979b29d74'

vi.mock('~/api/base', () => ({
  apiService: {
    mutate: vi.fn((_url: string, config: Record<string, any>) => {
      if (config?.headers?.Precognition) return Promise.resolve(null)
      sends.push(config.body)
      return (replies.shift() ?? (() => Promise.reject(new Error('no reply scripted'))))()
    }),
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  },
}))

vi.mock('~/composables/components/stripe/useStripeElements', () => ({
  createStripeElements: () => ({}),
}))

vi.stubGlobal('useI18n', () => ({ t: (key: string) => key, locale: { value: 'he' } }))
vi.stubGlobal('useAlert', () => ({ error: vi.fn(), formValidationError: vi.fn() }))
vi.stubGlobal('useWorkingFormStore', () => ({ setStructureService: vi.fn() }))
vi.stubGlobal('useFeatureFlag', () => () => false)
vi.stubGlobal('useAmplitude', () => ({ logEvent: vi.fn() }))
vi.stubGlobal('useConfetti', () => ({ play: vi.fn() }))
vi.stubGlobal('useIsIframe', () => false)

const wrappers: VueWrapper[] = []

const form = {
  id: 512,
  slug: 'repeated-send',
  definition_revision: 3,
  form_pending_submission_key: 'openform-512-pending-submission-test',
  auto_save: true,
  enable_partial_submissions: false,
  presentation_style: 'classic',
  workspace_id: 304,
  use_captcha: false,
  properties: [
    { id: 'name', type: 'text', name: 'שם מלא', required: true, hidden: false },
  ],
}

const saved = (body: Record<string, any>) => () => Promise.resolve({
  type: 'success',
  processing_status: 'saved',
  submission_target: 'explicit',
  submission_status: 'completed',
  form_revision: body.expected_form_revision,
  submission_id: hash,
  submission_hash: hash,
  submission_revision: 2,
  etag: `"response-${hash}-v2"`,
  send_kept: true,
})

async function mountManager() {
  let manager: ReturnType<typeof useFormManager> | undefined
  const wrapper = mount(defineComponent({
    setup() {
      manager = useFormManager(form, FormMode.LIVE)
      return () => h('div')
    },
  }))
  wrappers.push(wrapper)
  if (!manager) throw new Error('Expected form manager to initialize')
  await manager.initialize({ eagerStructure: true, skipUrlParams: true })
  await flushPromises()
  return manager
}

describe('a public send whose reply was lost', () => {
  beforeEach(() => {
    window.localStorage.clear()
    window.history.replaceState({}, '', `/forms/${form.slug}`)
    sends.length = 0
    replies.length = 0
  })

  afterEach(() => {
    wrappers.splice(0).forEach(wrapper => wrapper.unmount())
    window.localStorage.clear()
    vi.restoreAllMocks()
  })

  it('is sent again under the same key, with the answers as they are now', async () => {
    const manager = await mountManager()
    manager.form.name = 'דנה'
    replies.push(() => Promise.reject(new TypeError('Failed to fetch')))
    await expect(manager.submit()).rejects.toThrow('Failed to fetch')

    expect(manager.pendingSubmission.responseIssue.value).toBe('unconfirmed')
    expect(manager.pendingSubmission.retriesBySendKey.value).toBe(true)
    // No "send it as a new response?" question: the server cannot store it twice.
    expect(manager.canReviewAsNewResponse.value).toBe(false)

    manager.form.name = 'דנה כהן'
    replies.push(() => saved(sends[1])())
    await expect(manager.submit()).resolves.toMatchObject({ send_kept: true })

    expect(sends).toHaveLength(2)
    expect(sends[0]).toMatchObject({ name: 'דנה', send_attempt: 1, submission_hash: null })
    expect(sends[1]).toMatchObject({ name: 'דנה כהן', send_key: sends[0].send_key, send_attempt: 2, submission_hash: null })
    expect(sends[0].send_key).toMatch(/^[0-9a-f-]{36}$/)
    expect(manager.state.isSubmitted).toBe(true)
  })

  it('is repeated under its key after the page is reopened', async () => {
    const first = await mountManager()
    first.form.name = 'דנה'
    replies.push(() => Promise.reject(new TypeError('Load failed')))
    await expect(first.submit()).rejects.toThrow('Load failed')
    wrappers.splice(0).forEach(wrapper => wrapper.unmount())

    const reopened = await mountManager()
    expect(reopened.pendingSubmission.responseIssue.value).toBe('unconfirmed')
    reopened.form.name = 'דנה'
    replies.push(() => saved(sends[1])())
    await expect(reopened.submit()).resolves.toMatchObject({ type: 'success' })
    expect(sends[1]).toMatchObject({ send_key: sends[0].send_key, send_attempt: 2 })
  })
})
