// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'

const { fileLink, verifySignature } = vi.hoisted(() => ({
  fileLink: vi.fn(),
  verifySignature: vi.fn(),
}))

vi.mock('~/api/forms', () => ({
  formsApi: {
    submissions: { fileLink },
    signature: { verify: verifySignature },
  },
}))

vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ error: vi.fn(), success: vi.fn() }),
}))

;(globalThis as unknown as Record<string, unknown>).useI18n = () => ({
  t: (key: string) => key,
})
;(globalThis as unknown as Record<string, unknown>).useAlert = () => ({
  error: vi.fn(),
  success: vi.fn(),
})

// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import OpenFile from '../../components/open/tables/components/OpenFile.vue'

const stubs = {
  UBadge: { template: '<span><slot />{{ label }}</span>', props: ['label'] },
  UButton: { template: '<button type="button"><slot />{{ label }}</button>', props: ['label'] },
  UCollapsible: {
    template: '<div><div @click="$emit(\'update:open\', !open)"><slot /></div><div v-if="open"><slot name="content" /></div></div>',
    props: ['open'],
    emits: ['update:open'],
  },
  UIcon: { template: '<i />' },
  UModal: { template: '<section><slot name="header" /><slot name="body" /><slot name="footer" /></section>' },
  USkeleton: { template: '<div />' },
}

const signatureFile = { file_name: 'sign_abc.png', file_url: 'https://api.test/expired-link' }

function mountCell(props = {}) {
  return mount(OpenFile, {
    props: {
      value: [signatureFile],
      property: { id: 'q1', type: 'signature', name: 'חתימה' },
      form: { id: 120 },
      submission: {
        id: 5,
        created_at: '2026-07-29 10:49:00',
        submission_id: 'cc166985-5240-41db-8b6a-852fe63041c1',
      },
      ...props,
    },
    global: { stubs, mocks: { $t: (key: string) => key } },
  })
}

describe('OpenFile submission cell', () => {
  beforeEach(() => {
    fileLink.mockReset()
    verifySignature.mockReset()
    fileLink.mockResolvedValue({ url: 'https://api.test/fresh-link' })
    verifySignature.mockResolvedValue({ verification: { is_signed: false } })
  })

  it('opens an in-app preview instead of navigating to the raw signed URL', async () => {
    const wrapper = mountCell()

    expect(wrapper.find('a').exists()).toBe(false)
    expect(wrapper.findComponent({ name: 'SubmissionFileModal' }).exists()).toBe(false)

    await wrapper.get('button').trigger('click')
    await flushPromises()

    expect(wrapper.findComponent({ name: 'SubmissionFileModal' }).exists()).toBe(true)
  })

  it('re-mints a fresh signed URL when previewing, because listing links expire', async () => {
    const wrapper = mountCell()

    await wrapper.get('button').trigger('click')
    await flushPromises()

    expect(fileLink).toHaveBeenCalledWith(120, 'sign_abc.png')
    expect(wrapper.find('img[src="https://api.test/fresh-link"]').exists()).toBe(true)
  })

  it('shows only the submission time in the immediate metadata', async () => {
    const wrapper = mountCell({
      property: { id: 'q1', type: 'files', name: 'קובץ מצורף' },
      submission: {
        id: 5,
        created_at: '2026-07-29 10:49:00',
        submission_id: 'cc166985-5240-41db-8b6a-852fe63041c1',
        ip_address: '192.0.2.1',
      },
    })

    await wrapper.get('button').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('forms.submissions.file_preview.submitted_at')
    expect(wrapper.text()).not.toContain('forms.submissions.file_preview.file_name')
    expect(wrapper.text()).not.toContain('forms.submissions.file_preview.reference')
    expect(wrapper.text()).not.toContain('forms.submissions.columns.ip_address')
    expect(wrapper.text()).not.toContain('forms.submissions.file_preview.evidence_title')
    expect(verifySignature).not.toHaveBeenCalled()
  })

  it('loads and reveals signature details only after the disclosure is expanded', async () => {
    verifySignature.mockResolvedValue({
      verification: {
        is_signed: true,
        valid: true,
        signed_at: '2026-07-29T10:49:00+00:00',
        document_hash: 'abc123',
        checks: { document_integrity: 'verified', audit_trail: 'verified' },
        identity: { present: true, email: 'g***@gmail.com' },
      },
    })

    const wrapper = mountCell()
    await wrapper.get('button').trigger('click')
    await flushPromises()

    expect(verifySignature).not.toHaveBeenCalled()
    expect(wrapper.text()).not.toContain('forms.submissions.file_preview.evidence_valid')
    expect(wrapper.text()).not.toContain('g***@gmail.com')

    const disclosure = wrapper
      .findAll('button')
      .find((button) => button.text().includes('forms.submissions.file_preview.evidence_title'))

    expect(disclosure).toBeDefined()
    await disclosure!.trigger('click')
    await flushPromises()

    expect(verifySignature).toHaveBeenCalledWith('cc166985-5240-41db-8b6a-852fe63041c1')
    expect(wrapper.text()).toContain('forms.submissions.file_preview.evidence_valid')
    expect(wrapper.text()).toContain('g***@gmail.com')
  })

  it('recovers an expired thumbnail by re-minting the URL once', async () => {
    const wrapper = mountCell()

    await wrapper.get('img').trigger('error')
    await flushPromises()

    expect(fileLink).toHaveBeenCalledWith(120, 'sign_abc.png')
    expect(wrapper.get('img').attributes('src')).toBe('https://api.test/fresh-link')
  })

  it('falls back to the filename badge when the refreshed thumbnail still fails', async () => {
    fileLink.mockRejectedValue(new Error('gone'))
    const wrapper = mountCell()

    await wrapper.get('img').trigger('error')
    await flushPromises()

    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.text()).toContain('sign_abc.png')
  })
})
