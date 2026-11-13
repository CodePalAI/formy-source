// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { mount } from '@vue/test-utils'
import AiAttachmentTray from '~/components/pages/forms/create/AiAttachmentTray.vue'

const wrappers: ReturnType<typeof mount>[] = []

type Row = {
  localId: string
  name: string
  size?: number
  status: 'uploading' | 'ready' | 'error'
  mimeType?: string
  error?: string | null
  errorKey?: string
}

function row(overrides: Partial<Row> = {}): Row {
  return { localId: 'a', name: 'חוזה.pdf', size: 1024, status: 'ready', mimeType: 'application/pdf', ...overrides }
}

function mountTray(props: Record<string, unknown> = {}) {
  const wrapper = mount(AiAttachmentTray, {
    props: { items: [row()], limit: 3, isFull: false, refusal: null, targetPlan: null, ...props },
    global: {
      stubs: {
        UIcon: { template: '<i />' },
        UButton: { props: ['label'], template: '<button type="button">{{ label }}</button>' },
      },
    },
  })
  wrappers.push(wrapper)
  return wrapper
}

beforeEach(() => {
  vi.stubGlobal('useI18n', () => ({
    t: (key: string, params: Record<string, unknown> = {}) => (
      Object.keys(params).length ? `${key}(${JSON.stringify(params)})` : key
    ),
  }))
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.unstubAllGlobals()
})

describe('AiAttachmentTray filenames', () => {
  it('keeps the extension out of the part that truncates', () => {
    const wrapper = mountTray({ items: [row({ name: 'Summer_Camp_Registration_Form_2024_Final_v3_signed.pdf' })] })

    expect(wrapper.find('.ai-attachments__stem').text()).toBe('Summer_Camp_Registration_Form_2024_Final_v3_signed')
    expect(wrapper.find('.ai-attachments__ext').text()).toBe('.pdf')
  })

  it('leaves a name whose last dot is not an extension alone', () => {
    const wrapper = mountTray({ items: [row({ name: 'דוח-רבעוני 2024.3 סופי' })] })

    expect(wrapper.find('.ai-attachments__stem').text()).toBe('דוח-רבעוני 2024.3 סופי')
    expect(wrapper.find('.ai-attachments__ext').exists()).toBe(false)
  })

  it('leaves a dotfile alone rather than reading it as a bare extension', () => {
    const wrapper = mountTray({ items: [row({ name: '.env' })] })

    expect(wrapper.find('.ai-attachments__stem').text()).toBe('.env')
    expect(wrapper.find('.ai-attachments__ext').exists()).toBe(false)
  })

  it('carries the untruncated name on the row for hover and assistive tech', () => {
    const name = 'שם-קובץ-ארוך-מאוד-בעברית-של-טופס-הרשמה-לקייטנה.docx'
    const wrapper = mountTray({ items: [row({ name })] })

    expect(wrapper.find('.ai-attachments__name').attributes('title')).toBe(name)
  })
})

describe('AiAttachmentTray status announcements', () => {
  it('announces that uploads are in flight without counting them', () => {
    const wrapper = mountTray({
      items: [row({ localId: 'a', status: 'uploading' }), row({ localId: 'b', status: 'uploading' })],
    })

    expect(wrapper.find('[data-testid="ai-attachments-live"]').text())
      .toBe('forms.create.ai.attachments.live_uploading')
  })

  it('does not rewrite the in-flight message as each file lands', async () => {
    const items = [row({ localId: 'a', status: 'uploading' }), row({ localId: 'b', status: 'uploading' })]
    const wrapper = mountTray({ items })
    const before = wrapper.find('[data-testid="ai-attachments-live"]').text()

    await wrapper.setProps({ items: [row({ localId: 'a', status: 'ready' }), row({ localId: 'b', status: 'uploading' })] })

    expect(wrapper.find('[data-testid="ai-attachments-live"]').text()).toBe(before)
  })

  it('reports the batch once every upload has settled', async () => {
    const wrapper = mountTray({ items: [row({ localId: 'a', status: 'uploading' })] })

    await wrapper.setProps({ items: [row({ localId: 'a', status: 'ready' })] })
    await nextTick()

    expect(wrapper.find('[data-testid="ai-attachments-live"]').text())
      .toBe('forms.create.ai.attachments.live_ready({"count":1})')
  })

  it('names the files that failed, since a count of successes hides them', () => {
    const wrapper = mountTray({
      items: [row({ localId: 'a', status: 'ready' }), row({ localId: 'b', name: 'סריקה.jpg', status: 'error' })],
    })

    const text = wrapper.find('[data-testid="ai-attachments-live"]').text()
    expect(text).toContain('live_failed')
    expect(text).toContain('סריקה.jpg')
  })

  it('stays silent when nothing is attached', () => {
    const wrapper = mountTray({ items: [], refusal: { key: 'limit', params: { count: 3 } } })

    expect(wrapper.find('[data-testid="ai-attachments-live"]').text()).toBe('')
  })

  it('keeps the announcement out of the visual layout', () => {
    const wrapper = mountTray()

    expect(wrapper.find('[data-testid="ai-attachments-live"]').classes()).toContain('sr-only')
    expect(wrapper.find('[data-testid="ai-attachments-live"]').attributes('aria-live')).toBe('polite')
  })
})

describe('AiAttachmentTray controls', () => {
  it.each([
    { error: null, errorKey: undefined, expected: 'forms.create.ai.attachments.failed' },
    { error: 'הקובץ גדול מדי.', errorKey: undefined, expected: 'הקובץ גדול מדי.' },
    { error: null, errorKey: 'unreadable_image', expected: 'forms.create.ai.attachments.unreadable_image' },
  ])('renders the upload error or its translated fallback: $expected', ({ error, errorKey, expected }) => {
    const wrapper = mountTray({ items: [row({ status: 'error', error, errorKey })] })

    expect(wrapper.get('[data-testid="ai-attachment-error"] .ai-attachments__size').text()).toBe(expected)
    expect(wrapper.find('[data-testid="ai-attachment-retry"]').exists()).toBe(true)
  })

  it('names the file in the remove control rather than repeating "remove"', () => {
    const wrapper = mountTray({ items: [row({ name: 'חוזה.pdf' })] })

    expect(wrapper.find('[data-testid="ai-attachment-remove"]').attributes('aria-label'))
      .toContain('חוזה.pdf')
  })

  it('offers a retry only on the row that failed', () => {
    const wrapper = mountTray({
      items: [row({ localId: 'a', status: 'ready' }), row({ localId: 'b', status: 'error' })],
    })

    expect(wrapper.findAll('[data-testid="ai-attachment-retry"]')).toHaveLength(1)
  })

  it('emits the local id of the row the author acted on', async () => {
    const wrapper = mountTray({
      items: [row({ localId: 'a' }), row({ localId: 'b' })],
    })

    await wrapper.findAll('[data-testid="ai-attachment-remove"]')[1].trigger('click')

    expect(wrapper.emitted('remove')?.[0]).toEqual(['b'])
  })

  it('offers the upgrade only when a plan above this one would help', () => {
    const refusal = { key: 'limit', params: { count: 3 } }
    const without = mountTray({ items: [], refusal })
    const withPlan = mountTray({ items: [], refusal, targetPlan: 'pro' })

    expect(without.find('[data-testid="ai-attachments-upgrade"]').exists()).toBe(false)
    expect(withPlan.find('[data-testid="ai-attachments-upgrade"]').exists()).toBe(true)
  })

  it('states a refusal once, above the files, rather than on each row it rejected', () => {
    const wrapper = mountTray({
      items: [row({ localId: 'a' }), row({ localId: 'b' })],
      refusal: { key: 'limit', params: { count: 3 } },
    })

    const refusal = wrapper.findAll('[data-testid="ai-attachments-refusal"]')
    expect(refusal).toHaveLength(1)
    expect(refusal[0].attributes('role')).toBe('alert')
  })
})
