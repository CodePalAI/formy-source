// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'

const { replace } = vi.hoisted(() => ({ replace: vi.fn() }))
mockNuxtImport('useRoute', () => () => ({ query: {} }))
mockNuxtImport('useRouter', () => () => ({ replace }))
vi.mock('~/components/open/forms/FormExportModal.vue', () => ({
  default: { name: 'FormExportModal', props: ['submission'], template: '<button>Export</button>' },
}))
vi.mock('~/components/signing/SigningTimeline.vue', () => ({
  default: { name: 'SigningTimeline', props: ['signing', 'canManage'], template: '<aside />' },
}))
vi.stubGlobal('useI18n', () => ({ t: (key: string) => key, locale: { value: 'he' } }))
vi.stubGlobal('defineShortcuts', () => {})

import ViewSubmissionModal from '../../components/open/components/ViewSubmissionModal.vue'

const form = {
  id: 42,
  properties: [
    { id: 'name', name: 'Name', type: 'text' },
    { id: 'details', name: 'Detailed answer', type: 'text' },
    { id: 'quantity', name: 'Quantity', type: 'number' },
  ],
}
const first = { id: 7, name: 'נועה', details: 'A complete answer that stays visible', quantity: 0 }
const second = { id: 8, name: 'אורי', details: 'The second response' }
const stubs = {
  USlideover: {
    props: ['open', 'title'],
    template: '<section v-if="open"><h2>{{ title }}</h2><slot name="description" /><slot name="actions" /><slot name="body" /><slot name="footer" /></section>',
  },
  UButton: {
    name: 'UButton',
    props: ['label', 'disabled', 'to', 'target', 'rel'],
    template: '<button :disabled="disabled">{{ label }}<slot /></button>',
  },
  UFormField: { props: ['label'], template: '<label>{{ label }}<slot /></label>' },
  UInput: {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template: '<div><input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" /><slot name="trailing" /></div>',
  },
}

function mountPanel(overrides = {}) {
  return mount(ViewSubmissionModal, {
    props: { form, data: [first, second], submissionId: 7, show: true, ...overrides },
    global: { stubs, mocks: { $t: (key: string) => key } },
  })
}

describe('submission detail panel', () => {
  it('shows the same local submitted time for legacy UTC and canonical ISO records', () => {
    const localTime = new Date('2026-09-17T07:35:17Z').toLocaleString('he-IL', { dateStyle: 'medium', timeStyle: 'short' })
    for (const created_at of ['2026-09-17 07:35:17', '2026-09-17T07:35:17Z']) {
      const wrapper = mountPanel({ data: [{ ...first, created_at }] })
      expect(wrapper.text()).toContain(localTime)
      wrapper.unmount()
    }
  })

  it('reads all answers, including zero, independently of table visibility', () => {
    const wrapper = mountPanel()
    expect(wrapper.findAll('dt')).toHaveLength(3)
    expect(wrapper.findAll('dd').map(node => node.text())).toEqual([first.name, first.details, '0'])
    expect(wrapper.findComponent({ name: 'FormExportModal' }).props('submission').id).toBe(7)
    wrapper.unmount()
  })

  it('can find a question in a long response', async () => {
    const wrapper = mountPanel()
    await wrapper.find('input').setValue('detailed')
    expect(wrapper.findAll('dt').map(node => node.text())).toEqual(['Detailed answer'])
    expect(wrapper.text()).toContain(first.details)
    wrapper.unmount()
  })

  it('does not switch identities when a refresh inserts new responses', async () => {
    const wrapper = mountPanel()
    await wrapper.setProps({ data: [{ id: 6, name: 'New' }, first, second] })
    expect(wrapper.findAll('dd')[0].text()).toBe(first.name)
    expect(wrapper.findComponent({ name: 'FormExportModal' }).props('submission').id).toBe(7)
    wrapper.unmount()
  })

  it('navigates to the next response and exports that response', async () => {
    const wrapper = mountPanel()
    const next = wrapper.findAll('button').find(button => button.text() === 'forms.buttons.next')!
    await next.trigger('click')
    expect(wrapper.findAll('dd')[0].text()).toBe(second.name)
    expect(wrapper.findComponent({ name: 'FormExportModal' }).props('submission').id).toBe(8)
    wrapper.unmount()
  })

  it('opens the stored-record check from a signed response', () => {
    const signed = {
      ...first,
      is_signed: true,
      submission_id: '4fb2f7ba-22d8-4eb1-8fbe-95a72ab04086',
    }
    const wrapper = mountPanel({ data: [signed, second] })
    const verifyAction = wrapper.findComponent('[data-testid="submission-verify-signature"]')

    expect(verifyAction.exists()).toBe(true)
    expect(verifyAction.props('to')).toEqual({
      path: '/verify',
      query: { ref: signed.submission_id },
    })
    expect(verifyAction.props('target')).toBe('_blank')
    expect(verifyAction.props('rel')).toBe('noopener')
    wrapper.unmount()
  })

  it('does not offer verification for an unsigned response', () => {
    const wrapper = mountPanel()
    expect(wrapper.find('[data-testid="submission-verify-signature"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('keeps signing management disabled for read-only viewers', () => {
    const wrapper = mountPanel({ data: [{ ...first, signing_status: { status: 'in_progress' } }] })
    expect(wrapper.findComponent({ name: 'SigningTimeline' }).props('canManage')).toBe(false)
    expect(wrapper.findAll('button').some(button => button.text() === 'forms.submissions.actions.edit')).toBe(false)
    wrapper.unmount()
  })
})
