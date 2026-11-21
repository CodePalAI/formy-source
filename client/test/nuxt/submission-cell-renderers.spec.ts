// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'

;(globalThis as unknown as Record<string, unknown>).useI18n = () => ({
  t: (key: string) => key,
})

// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import OpenPayment from '../../components/open/tables/components/OpenPayment.vue'
// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import OpenSubmissionStatus from '../../components/open/tables/components/OpenSubmissionStatus.vue'
import OpenDate from '../../components/open/tables/components/OpenDate.vue'
import { format } from 'date-fns'

const stubs = {
  UBadge: { template: '<span :data-color="color">{{ label }}</span>', props: ['label', 'color'] },
  UButton: { template: '<a :href="to">{{ label }}</a>', props: ['label', 'to'] },
}

/**
 * Both of these are registered in `submissionFieldComponents.js`, so the table
 * hands them a column definition as `:property` alongside the answer. A cell
 * that does not declare that prop lets it fall through onto its root element,
 * where an object stringifies to `[object Object]` in the DOM.
 */
describe('submission cell renderers', () => {
  it('renders legacy UTC submission timestamps as the same local time as ISO timestamps', () => {
    for (const value of ['2026-09-17 07:35:00', '2026-09-17T07:35:00Z']) {
      const wrapper = mount(OpenDate, {
        props: { value, property: { id: 'created_at', type: 'date', with_time: true } },
      })
      expect(wrapper.text()).toBe(format(new Date('2026-09-17T07:35:00Z'), 'dd/MM/yyyy HH:mm'))
      expect(wrapper.get('[dir="ltr"]').exists()).toBe(true)
      wrapper.unmount()
    }
  })

  it('does not reinterpret a respondent’s local date/time answer as UTC', () => {
    const wrapper = mount(OpenDate, {
      props: { value: '2026-09-17T07:35:00', property: { id: 'appointment', type: 'date', with_time: true } },
    })
    expect(wrapper.text()).toBe('17/09/2026 07:35')
    wrapper.unmount()
  })

  it('links a payment answer by its Stripe intent id', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const wrapper = mount(OpenPayment, {
      props: { value: 'pi_3AbCdEf' },
      global: { stubs },
    })

    expect(wrapper.get('a').attributes('href')).toContain('/payments/pi_3AbCdEf')
    expect(wrapper.get('a').attributes('href')).not.toContain('object Object')
    // The answer is a string; declaring the prop as an object failed the check
    // on every row that carried a payment.
    expect(warn.mock.calls.flat().join(' ')).not.toContain('Invalid prop')

    warn.mockRestore()
  })

  it('translates the submission status instead of hardcoding one language', () => {
    const partial = mount(OpenSubmissionStatus, {
      props: { value: 'partial', property: { id: 'status', name: 'Status' } },
      global: { stubs },
    })
    const done = mount(OpenSubmissionStatus, {
      props: { value: 'completed', property: { id: 'status', name: 'Status' } },
      global: { stubs },
    })

    expect(partial.text()).toBe('forms.submissions.status.partial')
    expect(done.text()).toBe('forms.submissions.status.completed')
    expect(partial.get('span').attributes('data-color')).toBe('warning')
    expect(done.get('span').attributes('data-color')).toBe('success')
  })

  it('keeps the column definition off the rendered element', () => {
    const wrapper = mount(OpenSubmissionStatus, {
      props: { value: 'completed', property: { id: 'status', name: 'Status' } },
      global: { stubs },
    })

    expect(wrapper.html()).not.toContain('object Object')
  })
})
