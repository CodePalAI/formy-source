import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { flushPromises } from '@vue/test-utils'

const state = vi.hoisted(() => ({
  evidenceApi: { copies: { get: vi.fn(), package: vi.fn(), certificate: vi.fn(), email: vi.fn() } },
}))

vi.mock('~/api/evidence.js', () => ({ evidenceApi: state.evidenceApi }))
vi.mock('~/api/evidence', () => ({ evidenceApi: state.evidenceApi }))

// @ts-expect-error SFC import transformed by Nuxt Vitest
import EvidenceCopyPanel from '~/components/evidence/EvidenceCopyPanel.vue'

const stubs = {
  UAlert: { props: ['title'], template: '<div role="alert">{{ title }}</div>' },
  UButton: { props: ['label', 'disabled', 'loading'], emits: ['click'], template: '<button type="button" :disabled="disabled" @click="$emit(\'click\')">{{ label }}</button>' },
  UBadge: { template: '<span><slot /></span>' },
  USkeleton: true,
  // Stand-in for vue-i18n's <i18n-t>: keeps the key visible and renders the named slot.
  'i18n-t': { props: ['keypath', 'tag'], template: '<p :data-keypath="keypath"><slot name="recipient" /></p>' },
}

const copy = (emailCopy: Record<string, unknown>) => ({
  status: 'completed',
  profile: 'protected',
  form_title: 'Waiver',
  expires_at: '2026-09-30T05:53:23.940000Z',
  files: { package: true, certificate: true },
  email_copy: { available: true, ...emailCopy },
})

afterEach(() => {
  vi.clearAllMocks()
})

describe('EvidenceCopyPanel sent status and expiry', () => {
  it('shows where the copy went on its own live line and keeps the button label', async () => {
    const initial = copy({ sent_at: '2026-09-23T06:01:02.000000Z', recipient_masked: 'a***@example.org.il' })
    state.evidenceApi.copies.get.mockResolvedValue(initial)
    const wrapper = await mountSuspended(EvidenceCopyPanel, { props: { token: 'copy-token', initialCopy: initial }, global: { stubs } })
    await flushPromises()

    const status = wrapper.get('[role="status"]')
    expect(status.attributes('aria-live')).toBe('polite')
    expect(status.get('[data-keypath]').attributes('data-keypath')).toBe('evidence.copy.email_sent_to')
    const recipient = status.get('bdi')
    expect(recipient.text()).toBe('a***@example.org.il')
    expect(recipient.attributes('dir')).toBe('ltr')

    const emailButton = wrapper.findAll('button').at(-1)!
    expect(emailButton.text()).toBe('evidence.copy.email_button')
    wrapper.unmount()
  })

  it('announces the recipient after sending without changing the action', async () => {
    const initial = copy({ sent_at: null, recipient_masked: null })
    state.evidenceApi.copies.get.mockResolvedValue(initial)
    state.evidenceApi.copies.email.mockResolvedValue({ sent: true, recipient_masked: 'b***@example.com' })
    const wrapper = await mountSuspended(EvidenceCopyPanel, { props: { token: 'copy-token', initialCopy: initial }, global: { stubs } })
    await flushPromises()

    // The live region exists before anything is announced, so the later text is read out.
    const status = wrapper.get('[role="status"]')
    expect(status.text()).toBe('')

    const emailButton = wrapper.findAll('button').at(-1)!
    await emailButton.trigger('click')
    await flushPromises()

    expect(state.evidenceApi.copies.email).toHaveBeenCalledWith('copy-token')
    expect(wrapper.get('[role="status"] bdi').text()).toBe('b***@example.com')
    expect(wrapper.findAll('button').at(-1)!.text()).toBe('evidence.copy.email_button')
    wrapper.unmount()
  })

  it('shows the expiry as a date and time rather than a raw timestamp', async () => {
    const initial = copy({ sent_at: null, recipient_masked: null })
    state.evidenceApi.copies.get.mockResolvedValue(initial)
    const wrapper = await mountSuspended(EvidenceCopyPanel, { props: { token: 'copy-token', initialCopy: initial }, global: { stubs } })
    await flushPromises()

    const expiry = wrapper.findAll('dd').at(1)!.get('span[dir="ltr"]')
    expect(expiry.text()).toMatch(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/)
    expect(expiry.text()).not.toContain('T05:53')
    wrapper.unmount()
  })

  it('shows our Hebrew server copy but replaces framework English with the fallback', async () => {
    const initial = copy({ sent_at: null, recipient_masked: null })
    state.evidenceApi.copies.get.mockResolvedValue(initial)
    state.evidenceApi.copies.email
      .mockRejectedValueOnce({ data: { message: 'Server Error' } })
      .mockRejectedValueOnce({ response: { data: { message: 'אפשר לשלוח עותק פעם בדקה' } } })
    const wrapper = await mountSuspended(EvidenceCopyPanel, { props: { token: 'copy-token', initialCopy: initial }, global: { stubs } })
    await flushPromises()

    const emailButton = wrapper.findAll('button').at(-1)!
    await emailButton.trigger('click')
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toBe('evidence.copy.email_failed')

    await emailButton.trigger('click')
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toBe('אפשר לשלוח עותק פעם בדקה')
    wrapper.unmount()
  })
})
