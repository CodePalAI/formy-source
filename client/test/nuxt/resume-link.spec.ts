import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref } from 'vue'
import { useResumeLink } from '../../lib/forms/composables/useResumeLink'
import { SubmissionVersionError } from '../../lib/forms/submission-revision'

/**
 * The page opened from an emailed "continue later" link: what it asks the
 * server, and what it tells the respondent for every answer it can get.
 * Restoring the answers themselves is the form manager's (stood in here).
 */

const mocks = vi.hoisted(() => ({ open: vi.fn() }))
vi.mock('~/api/forms', () => ({ formsApi: { resume: { open: mocks.open } } }))

const TOKEN = 'Ab3'.repeat(13) + 'x'
const wrappers: VueWrapper[] = []

function setup({ token = TOKEN, enabled = true, form = { slug: 'intake', definition_revision: 3, properties: [{ id: 'name', type: 'text' }] } } = {}) {
  const answers = ref<Record<string, unknown>>({})
  const config = ref<Record<string, unknown>>(form)
  const onFormStale = vi.fn()
  const formManager = {
    form: { data: () => answers.value },
    saveForLater: {
      resume: vi.fn(async () => ({ use: 'link', same: false, other: null })),
      switchDraft: vi.fn(() => true),
    },
  }
  let link!: ReturnType<typeof useResumeLink>
  const wrapper = mount(defineComponent({
    setup() {
      link = useResumeLink({ token: () => token, form: () => config.value, enabled: () => enabled, formManager, onFormStale })
      return () => h('div')
    },
  }))
  wrappers.push(wrapper)
  return { link, formManager, answers, config, onFormStale }
}

describe('opening an emailed resume link', () => {
  // A block body: a hook that returns a function gets it called as teardown,
  // and the returned mock would then reject with the case's error.
  beforeEach(() => {
    mocks.open.mockReset()
  })
  afterEach(() => wrappers.splice(0).forEach(wrapper => wrapper.unmount()))

  it('opens the draft and says until when the link works', async () => {
    mocks.open.mockResolvedValue({
      status: 'open', data: { name: 'Dana' }, saved_at: '2026-11-10T10:00:00Z', expires_at: '2026-12-10T10:00:00Z',
      form_changed: false, has_signature: true, position: { page: 2, history: [0, 1] },
    })
    const { link, formManager } = setup()
    const opening = link.open()
    expect(link.notice.value).toEqual({ status: 'loading' })
    await opening
    expect(mocks.open).toHaveBeenCalledWith('intake', TOKEN)
    expect(formManager.saveForLater.resume).toHaveBeenCalledWith(expect.objectContaining({ status: 'open' }), { typed: null })
    expect(link.notice.value).toMatchObject({
      status: 'open', use: 'link', expiresAt: '2026-12-10T10:00:00Z', hasSignature: true, formChanged: false,
    })
  })

  it('keeps what was typed while the draft was loading, as the newest answers', async () => {
    const { link, formManager, answers } = setup()
    mocks.open.mockImplementation(async () => {
      answers.value = { name: 'Typed meanwhile' }
      return { status: 'open', data: { name: 'Saved' }, saved_at: '2026-11-10T10:00:00Z' }
    })
    await link.open()
    expect(formManager.saveForLater.resume).toHaveBeenCalledWith(expect.anything(), { typed: { name: 'Typed meanwhile' } })
  })

  it('does not take a field filling in its own default for typing', async () => {
    const { link, formManager, answers } = setup({
      form: { slug: 'intake', definition_revision: 3, properties: [{ id: 'name', type: 'text' }, { id: 'consent', type: 'checkbox' }, { id: 'stars', type: 'rating' }] },
    })
    mocks.open.mockImplementation(async () => {
      // The page's fields mount while the draft is on its way.
      answers.value = { consent: false, stars: 0 }
      return { status: 'open', data: { name: 'Saved' }, saved_at: '2026-11-10T10:00:00Z' }
    })
    await link.open()
    expect(formManager.saveForLater.resume).toHaveBeenCalledWith(expect.anything(), { typed: null })
  })

  it.each(['expired', 'replaced', 'revoked', 'completed', 'unavailable'])('says the link is %s', async (status) => {
    mocks.open.mockResolvedValue({ status, message: 'x', expired_at: status === 'expired' ? '2026-11-01T00:00:00Z' : null })
    const { link, formManager } = setup()
    await link.open()
    expect(link.notice.value).toMatchObject({ status })
    expect(formManager.saveForLater.resume).not.toHaveBeenCalled()
  })

  it.each([
    [{ status: 404 }, 'not_found'],
    [{ response: { status: 429 } }, 'rate_limited'],
    [{ statusCode: 500 }, 'error'],
    [new Error('offline'), 'error'],
  ])('turns a failure into a notice the respondent can act on', async (error, status) => {
    mocks.open.mockRejectedValue(error)
    const { link } = setup()
    await link.open()
    expect(link.notice.value).toEqual({ status })
  })

  it('reloads a form older than the draft, once, and opens the draft against the new copy', async () => {
    const { link, config, onFormStale, formManager } = setup()
    mocks.open.mockResolvedValue({ status: 'open', data: { name: 'Saved' }, saved_at: '2026-11-10T10:00:00Z' })
    formManager.saveForLater.resume.mockRejectedValueOnce(new SubmissionVersionError('submission_version_conflict'))
    await link.open()
    expect(onFormStale).toHaveBeenCalledTimes(1)
    expect(link.notice.value).toEqual({ status: 'loading' })
    config.value = { ...config.value, definition_revision: 4 }
    await nextTick()
    await flushPromises()
    expect(mocks.open).toHaveBeenCalledTimes(2)
    expect(link.notice.value).toMatchObject({ status: 'open' })
  })

  it('waits for the form password before opening the draft', async () => {
    mocks.open.mockResolvedValue({ status: 'open', data: {}, saved_at: null })
    const { link, config } = setup({ form: { slug: 'locked', is_password_protected: true, properties: [] } })
    await link.open()
    expect(mocks.open).not.toHaveBeenCalled()
    config.value = { ...config.value, is_password_protected: false }
    await nextTick()
    await flushPromises()
    expect(mocks.open).toHaveBeenCalledTimes(1)
  })

  it('switches to the other draft and keeps the one it left', async () => {
    mocks.open.mockResolvedValue({ status: 'open', data: { name: 'Saved' }, saved_at: '2026-11-10T10:00:00Z' })
    const { link, formManager, answers } = setup()
    const other = { source: 'device', answers: { name: 'On this device' }, savedAt: '2026-11-09T10:00:00Z' }
    formManager.saveForLater.resume.mockResolvedValueOnce({ use: 'link', same: false, other })
    await link.open()
    answers.value = { name: 'Saved' }
    expect(link.switchDraft()).toBe(true)
    expect(formManager.saveForLater.switchDraft).toHaveBeenCalledWith(other)
    expect(link.notice.value).toMatchObject({
      use: 'device', switched: 'device', other: { source: 'link', answers: { name: 'Saved' } },
    })
  })
})
