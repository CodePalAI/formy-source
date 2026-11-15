import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { defineComponent, h, nextTick, ref } from 'vue'
import SupportContactModal from '~/components/support/SupportContactModal.vue'
import { initialSupportState, SUPPORT_RETRY_WINDOW_MS } from '~/lib/support.js'

const { send, restoreFocus } = vi.hoisted(() => ({ send: vi.fn(), restoreFocus: vi.fn() }))
const state = ref(initialSupportState())
mockNuxtImport('useSupport', () => () => ({ state, restoreFocus }))
vi.mock('~/composables/query/useSupportContact.js', () => ({
  useSupportContact: () => ({ create: () => ({ mutateAsync: send }) }),
}))
enableAutoUnmount(afterEach)
afterEach(() => vi.restoreAllMocks())

const reference = 'ab049659-a8a0-4963-a0e6-694e344d54c4'
const UButton = defineComponent({
  props: { loading: Boolean, type: { type: String, default: 'button' } },
  setup: (props, { slots }) => () => h('button', { type: props.type, disabled: props.loading }, slots.default?.()),
})
const UModal = defineComponent({
  props: { open: Boolean, title: String },
  emits: ['update:open'],
  setup: (props, { slots, emit }) => () => props.open ? h('section', { role: 'dialog', 'aria-label': props.title }, [
    h('button', { 'data-testid': 'close-support', onClick: () => emit('update:open', false) }, 'Close'),
    slots.body?.(),
  ]) : null,
})

function mountContact() {
  return mount(SupportContactModal, {
    attachTo: document.body,
    global: {
      stubs: {
        UModal, UButton, Icon: true, SelectInput: true,
        NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
      },
      mocks: { $t: (key: string) => key },
    },
  })
}

async function fillContact(wrapper: ReturnType<typeof mountContact>) {
  await wrapper.get('#support-email').setValue('person@example.test')
  await wrapper.get('#support-message').setValue('Please help with this form.')
}

beforeEach(() => {
  state.value = { ...initialSupportState(), open: true }
  send.mockReset().mockResolvedValue({ reference })
  restoreFocus.mockReset()
})

describe('in-app contact', () => {
  it('requires only an email and a message, with clear field errors and focus', async () => {
    const wrapper = mountContact()
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(send).not.toHaveBeenCalled()
    expect(wrapper.findAll('[role="alert"]').map(alert => alert.text()).join(' ')).toContain('support.validation_error')
    expect(wrapper.get('#support-email').attributes('aria-invalid')).toBe('true')
    expect(document.activeElement?.id).toBe('support-email')
    expect(wrapper.find('input[name="phone"]').exists()).toBe(false)
    expect(wrapper.find('input[name="name"]').exists()).toBe(false)
  })

  it('accepts a guest message, shows a receipt, and clears content only on confirmation', async () => {
    const wrapper = mountContact()
    await fillContact(wrapper)
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith(expect.objectContaining({
      email: 'person@example.test', message: 'Please help with this form.', topic: 'support',
    }))
    expect(wrapper.get('[data-testid="support-success"]').text()).toContain(reference)
    expect(wrapper.text()).toContain('person@example.test')
    expect(state.value.draft.message).toBe('')
    expect(document.activeElement).toBe(wrapper.get('[data-testid="support-success"]').element)
  })

  it('keeps a draft across closing, navigation unmounts, and reopening', async () => {
    const wrapper = mountContact()
    await fillContact(wrapper)
    await wrapper.get('[data-testid="close-support"]').trigger('click')
    expect(state.value.open).toBe(false)
    wrapper.unmount()
    state.value.open = true

    const reopened = mountContact()
    expect((reopened.get('#support-email').element as HTMLInputElement).value).toBe('person@example.test')
    expect((reopened.get('#support-message').element as HTMLTextAreaElement).value).toBe('Please help with this form.')
    expect(send).not.toHaveBeenCalled()
  })

  it('ignores duplicate submits and reuses the same body on a transport retry', async () => {
    let reject!: (error: Error) => void
    send.mockImplementationOnce(() => new Promise((_resolve, rejectRequest) => { reject = rejectRequest }))
    const wrapper = mountContact()
    await fillContact(wrapper)
    await wrapper.get('form').trigger('submit')
    await wrapper.get('form').trigger('submit')
    expect(send).toHaveBeenCalledTimes(1)
    expect(wrapper.get('#support-message').element.matches(':disabled')).toBe(true)

    reject(new Error('Lost response'))
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toContain('support.uncertain')
    expect(wrapper.find('[data-testid="support-success"]').exists()).toBe(false)
    expect(state.value.draft.message).toBe('Please help with this form.')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(send.mock.calls[1][0]).toEqual(send.mock.calls[0][0])
    expect(wrapper.find('[data-testid="support-success"]').exists()).toBe(true)
  })

  it('treats a success-shaped response without a receipt as uncertain', async () => {
    send.mockResolvedValue({ message: 'OK' })
    const wrapper = mountContact()
    await fillContact(wrapper)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.find('[data-testid="support-success"]').exists()).toBe(false)
    expect(wrapper.get('[role="alert"]').text()).toContain('support.uncertain')
    expect(state.value.draft.message).not.toBe('')
  })

  it('unlocks an initially rejected draft for correction', async () => {
    send.mockRejectedValueOnce({ response: { status: 422, _data: { errors: { email: ['Invalid address'] } } } })
    const wrapper = mountContact()
    await fillContact(wrapper)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('#support-email').element.matches(':disabled')).toBe(false)
    expect(wrapper.text()).toContain('Invalid address')
    await wrapper.get('#support-email').setValue('corrected@example.test')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(send.mock.calls[1][0].email).toBe('corrected@example.test')
    expect(send.mock.calls[1][0].request_id).not.toBe(send.mock.calls[0][0].request_id)
  })

  it('does not unlock an uncertain draft after a later validation rejection', async () => {
    send.mockRejectedValueOnce(new Error('Lost response'))
      .mockRejectedValueOnce({ response: { status: 422, _data: { errors: { email: ['Invalid address'] } } } })
    const wrapper = mountContact()
    await fillContact(wrapper)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.get('#support-email').element.matches(':disabled')).toBe(true)
    expect(wrapper.get('[role="alert"]').text()).toContain('support.uncertain')
    expect(send.mock.calls[1][0]).toEqual(send.mock.calls[0][0])
  })

  it('stops replay after the original retry window and preserves alternative channels', async () => {
    const start = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(start)
    send.mockRejectedValue(new Error('Lost response'))
    const wrapper = mountContact()
    await fillContact(wrapper)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    vi.mocked(Date.now).mockReturnValue(start + SUPPORT_RETRY_WINDOW_MS)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(send).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[role="alert"]').text()).toContain('support.retry_expired')
    const mail = new URL(wrapper.get('a[href^="mailto:"]').attributes('href'))
    expect(mail.searchParams.get('body')).toBe('Please help with this form.')
    expect(wrapper.get('a[href^="https://wa.me/"]').attributes('rel')).toBe('noopener noreferrer')
  })

  it('lets the sender omit screen context without adding URLs or form data', async () => {
    state.value.draft.page = 'forms-slug-edit'
    state.value.draft.includeContext = false
    const wrapper = mountContact()
    await fillContact(wrapper)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(send.mock.calls[0][0].page).toBe('')
    expect(Object.keys(send.mock.calls[0][0]).sort()).toEqual(['email', 'message', 'name', 'page', 'request_id', 'topic', 'website'])
  })

  it('does not leak an old account draft or delayed receipt after state resets', async () => {
    let resolve!: (value: object) => void
    send.mockImplementationOnce(() => new Promise(done => { resolve = done }))
    const wrapper = mountContact()
    await fillContact(wrapper)
    await wrapper.get('form').trigger('submit')
    state.value = { ...initialSupportState(), open: true }
    await nextTick()
    resolve({ reference })
    await flushPromises()
    expect(state.value.receipt).toBeNull()
    expect(state.value.draft.email).toBe('')
    expect(state.value.draft.message).toBe('')
  })

  it('does not dispatch a queued attempt after the account resets before sending', async () => {
    const wrapper = mountContact()
    await fillContact(wrapper)
    const submit = wrapper.get('form').trigger('submit')
    state.value = { ...initialSupportState(), open: true }
    await submit
    await flushPromises()
    expect(send).not.toHaveBeenCalled()
    expect(state.value.draft.email).toBe('')
    expect(state.value.draft.message).toBe('')
    expect(state.value.error).toBe('')
  })
})
