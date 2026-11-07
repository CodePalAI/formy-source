import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import SigningTimeline from '../../components/signing/SigningTimeline.vue'

const spies = vi.hoisted(() => ({
  remind: vi.fn(), cancel: vi.fn(), resume: vi.fn(), reassign: vi.fn(), archive: vi.fn(),
  success: vi.fn(), error: vi.fn(),
}))
vi.mock('~/api/signing', () => ({ signingApi: { flow: spies } }))
mockNuxtImport('useAlert', () => () => ({ success: spies.success, error: spies.error }))

const translate = (key: string) => key
vi.mock('vue-i18n', async (original) => ({
  ...await original<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: translate, locale: { value: 'en' } }),
}))
vi.stubGlobal('useI18n', () => ({ t: translate, locale: { value: 'en' } }))

const base = { formId: 42, formRevision: 3, submissionId: 7, revision: 5, etag: '"submission-42-7-v5"' }
const saved = (revision = 6) => ({
  type: 'success',
  data: { id: 7, form_id: 42, form_revision: 3, submission_revision: revision, etag: `"submission-42-7-v${revision}"` },
})
const payload = { expected_form_revision: 3, expected_submission_revision: 5 }
const wrappers: VueWrapper[] = []

function render(version: typeof base | null = base) {
  const wrapper = mount(SigningTimeline, {
    props: {
      formId: 42, submissionId: 7, submissionVersion: version, canManage: true,
      signing: { status: 'in_progress', participants: [{ id: 9, email: 'old@example.test', status: 'notified', action: 'sign' }] },
    },
    global: {
      mocks: { $t: translate },
      stubs: {
        UButton: { props: ['disabled'], template: '<button :disabled="disabled"><slot /></button>' },
        UAlert: { props: ['title'], template: '<div role="alert">{{ title }}</div>' },
        UInput: { props: ['modelValue'], emits: ['update:modelValue'], template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />' },
        UModal: { props: ['open'], template: '<div v-if="open" role="dialog"><slot name="content" /></div>' },
        UIcon: true, UFormField: { template: '<div><slot /></div>' }, SigningStatusBadge: true,
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

function button(wrapper: VueWrapper, action: string) {
  const found = wrapper.findAll('button').find(node => node.text() === `signing.timeline.${action}`)
  if (!found) throw new Error(`Missing ${action} button`)
  return found
}

function deferred() {
  let resolve!: (value: unknown) => void
  let reject!: (error: unknown) => void
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

describe('reviewed signing management actions', () => {
  beforeEach(() => { Object.values(spies).forEach(mock => mock.mockReset()) })
  afterEach(() => {
    wrappers.splice(0).forEach(wrapper => wrapper.unmount())
    vi.restoreAllMocks()
  })

  it('offers no mutation controls without reviewed response metadata', () => {
    const wrapper = render(null)
    expect(wrapper.findAll('button').map(node => node.text())).toEqual(['signing.timeline.download_all'])
  })

  it('sends frozen versions and accepts only a genuine matching receipt', async () => {
    spies.remind.mockResolvedValue(saved())
    const wrapper = render()
    await button(wrapper, 'remind').trigger('click')
    await flushPromises()
    expect(spies.remind).toHaveBeenCalledWith(42, 7, payload)
    expect(spies.success).toHaveBeenCalledOnce()
    expect(wrapper.emitted('changed')).toHaveLength(1)
  })

  it('keeps an unknown save blocked rather than allowing an automatic repeat', async () => {
    spies.remind.mockResolvedValue({ type: 'success' })
    const wrapper = render()
    await button(wrapper, 'remind').trigger('click')
    await flushPromises()
    expect(spies.success).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('forms.submission_revision.unconfirmed')
    expect(button(wrapper, 'remind').attributes('disabled')).toBeDefined()
    await button(wrapper, 'remind').trigger('click')
    expect(spies.remind).toHaveBeenCalledOnce()
  })

  it('ignores a late failure after navigating away and back to the same response', async () => {
    const request = deferred()
    spies.remind.mockReturnValue(request.promise)
    const wrapper = render()
    await button(wrapper, 'remind').trigger('click')
    await wrapper.setProps({ submissionId: 8 })
    await wrapper.setProps({ submissionId: 7, submissionVersion: { ...base } })
    request.reject({ status: 412 })
    await flushPromises()
    expect(spies.error).not.toHaveBeenCalled()
    expect(wrapper.emitted('changed')).toBeUndefined()
    expect(button(wrapper, 'remind').attributes('disabled')).toBeUndefined()
  })

  it('retains recipient edits and the originally reviewed revision while the dialog is open', async () => {
    spies.reassign.mockRejectedValue({ status: 412 })
    const wrapper = render()
    await button(wrapper, 'reassign').trigger('click')
    await wrapper.find('input').setValue('replacement@example.test')
    await wrapper.setProps({ submissionVersion: { ...base, revision: 6, etag: '"submission-42-7-v6"' } })
    await button(wrapper, 'reassign_confirm').trigger('click')
    await flushPromises()
    expect(spies.reassign).toHaveBeenCalledWith(42, 7, 9, { ...payload, email: 'replacement@example.test' })
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true)
    expect((wrapper.find('input').element as HTMLInputElement).value).toBe('replacement@example.test')
    expect(button(wrapper, 'reassign_confirm').attributes('disabled')).toBeDefined()
    expect(spies.success).not.toHaveBeenCalled()
  })

  it('does not leave the recipient dialog attached to a different response', async () => {
    const wrapper = render()
    await button(wrapper, 'reassign').trigger('click')
    await wrapper.setProps({ submissionId: 8 })
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(spies.reassign).not.toHaveBeenCalled()
  })

  it('honours a fresh displayed read even when it arrived before the failed action settled', async () => {
    const request = deferred()
    spies.remind.mockReturnValue(request.promise)
    const wrapper = render()
    await button(wrapper, 'remind').trigger('click')
    await wrapper.setProps({ submissionVersion: { ...base, revision: 6, etag: '"submission-42-7-v6"' } })
    request.reject({ status: 412 })
    await flushPromises()
    expect(button(wrapper, 'remind').attributes('disabled')).toBeUndefined()
    spies.remind.mockResolvedValue(saved(6))
    await button(wrapper, 'remind').trigger('click')
    await flushPromises()
    expect(spies.remind).toHaveBeenLastCalledWith(42, 7, { ...payload, expected_submission_revision: 6 })
  })
})
