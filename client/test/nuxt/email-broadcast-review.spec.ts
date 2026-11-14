import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import { translateHe } from '../support/i18n'
import BroadcastReview from '../../components/backoffice/emails/BroadcastReview.vue'
import AudienceInspection from '../../components/backoffice/emails/AudienceInspection.vue'
import AudienceRules from '../../components/backoffice/emails/AudienceRules.vue'
import AudienceBuilder from '../../components/backoffice/emails/AudienceBuilder.vue'

const calls = vi.hoisted(() => ({ review: vi.fn(), transition: vi.fn() }))
vi.stubGlobal('useI18n', () => ({ t: translateHe, locale: ref('he') }))
vi.mock('vue-i18n', async original => ({
  ...await original<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: translateHe, locale: ref('he') }),
}))
vi.mock('~/composables/query/useBackoffice.js', () => ({
  useBackofficeEmailBroadcastMutations: () => ({
    review: { mutateAsync: calls.review },
    transition: { mutateAsync: calls.transition },
  }),
}))

function audience() {
  return {
    count: 3, sample: [], matched_count: 4, eligible_count: 2, excluded_count: 2, category: 'marketing',
    excluded_by_reason: { blocked: 1, preference: 1 }, read_at: '2026-07-01T08:00:00Z',
    recipients: {
      current_page: 1, last_page: 2, per_page: 2, total: 4,
      data: [
        { id: 1, name: 'דנה', email: 'dana@example.test', eligible: true, exclusion_reason: null },
        { id: 2, name: 'נעמי', email: 'noami@example.test', eligible: false, exclusion_reason: 'preference' },
      ],
    },
  }
}
function approved(uuid = 'campaign-1') {
  return {
    fingerprint: 'a'.repeat(64), can_proceed: true, blockers: [],
    reviewed_at: '2026-07-01T08:00:00Z',
    broadcast: { uuid, name: 'הטופס הראשון', throttle_per_minute: 60, effective_audience_filter: { all: [{ key: 'forms_count', value: { max: 0 } }] } },
    sender: { from: { address: 'local@example.test', name: 'Formy' }, reply_to: [{ address: 'reply@example.test' }] },
    template: { uuid: 'template-1', name: 'התחלה טובה', version: 3, category: 'marketing' },
    preview: { subject: 'שלום דנה', html: '<p>שלום דנה</p>', recipient: { id: 1, name: 'דנה', email: 'dana@example.test' } },
    audience: audience(), delivery: { held: false, broadcasts_enabled: true, membership: 'current_snapshot' },
  }

}

describe('reviewed audience rules', () => {
  it.each([{}, { all: {} }, { all: [null] }, { all: [{}] }])('explains a malformed definition without treating it as all users: %j', (filter) => {
    const wrapper = mount(AudienceRules, { props: { filter } })
    expect(wrapper.text()).toContain(translateHe('admin.backoffice.email_workbench.rules_unavailable'))
    expect(wrapper.find('ul').exists()).toBe(false)
    wrapper.unmount()
  })

  const billingSource = { key: 'billing_source', label: 'Plan source', type: 'select_multiple', options: ['paid', 'app_trial'] }

  it('names plan sources in the reviewed rules rather than showing their wire values', () => {
    const wrapper = mount(AudienceRules, {
      props: { filter: { all: [{ key: 'billing_source', value: ['paid', 'app_trial'] }] }, filters: [billingSource] },
    })
    const rule = wrapper.get('ul').text()
    expect(rule).toContain(translateHe('admin.backoffice.email_broadcasts.audience_fields.billing_source'))
    expect(rule).toContain(translateHe('admin.backoffice.billing.source_paid'))
    expect(rule).toContain(translateHe('admin.backoffice.billing.source_app_trial'))
    expect(rule).not.toContain('app_trial')
    wrapper.unmount()
  })

  it('offers plan sources by name in the audience builder', () => {
    const wrapper = mount(AudienceBuilder, {
      props: { modelValue: { all: [{ key: 'billing_source', value: ['paid'] }] }, filters: [billingSource] },
      global: {
        stubs: {
          UInput: true, USelect: true, UFormField: { template: '<div><slot /></div>' }, UButton: true,
          USelectMenu: defineComponent({ props: ['modelValue', 'items'], setup: () => () => h('button') }),
        },
      },
    })
    const items = wrapper.getComponent('[data-testid="broadcast-clause-value-0"]').props('items')
    expect(items).toEqual([
      { label: translateHe('admin.backoffice.billing.source_paid'), value: 'paid' },
      { label: translateHe('admin.backoffice.billing.source_app_trial'), value: 'app_trial' },
    ])
    wrapper.unmount()
  })
})

const Button = defineComponent({
  props: ['disabled', 'loading'],
  setup: (props, { slots }) => () => h('button', { disabled: props.disabled || props.loading }, slots.default?.()),
})
const Checkbox = defineComponent({
  props: ['modelValue', 'label', 'disabled'],
  emits: ['update:modelValue'],
  setup: (props, { emit }) => () => h('input', {
    type: 'checkbox', checked: props.modelValue, disabled: props.disabled, 'aria-label': props.label,
    onChange: (event: Event) => emit('update:modelValue', (event.target as HTMLInputElement).checked),
  }),
})
const Input = defineComponent({
  props: ['modelValue'],
  emits: ['update:modelValue'],
  setup: (props, { emit }) => () => h('input', {
    value: props.modelValue ?? '',
    onInput: (event: Event) => emit('update:modelValue', (event.target as HTMLInputElement).value),
  }),
})
const Select = defineComponent({ props: ['modelValue', 'items', 'disabled'], emits: ['update:modelValue'], setup: () => () => h('button') })
const Modal = defineComponent({
  props: ['open', 'title', 'description', 'dismissible'],
  emits: ['update:open'],
  setup: (props, { slots }) => () => props.open
    ? h('section', { role: 'dialog' }, [h('h2', props.title), h('p', props.description), slots.body?.(), slots.footer?.()])
    : null,
})
const TemplatePreview = defineComponent({ props: ['html', 'subject'], setup: props => () => h('p', props.subject) })
const stubs = {
  UButton: Button, UCheckbox: Checkbox, UInput: Input, USelect: Select, UModal: Modal,
  UAlert: { props: ['title', 'description'], template: '<div role="alert">{{ title }} {{ description }}</div>' },
  UBadge: { template: '<span><slot /></span>' }, USkeleton: true, UPagination: true,
  BackofficeTimeAgo: true, BackofficeEmailsDeliveryState: true,
  BackofficeEmailsAudienceInspection: AudienceInspection, BackofficeEmailsAudienceRules: AudienceRules, EmailTemplatePreview: TemplatePreview,
}
const cleanups: (() => void)[] = []
function reviewPanel(props: Record<string, unknown> = {}) {
  const wrapper = mount(BroadcastReview, { props: { open: true, uuid: 'campaign-1', ready: true, ...props }, global: { stubs } })
  cleanups.push(() => wrapper.unmount())
  return wrapper
}
function audiencePanel(preview = audience()) {
  const wrapper = mount(AudienceInspection, { props: { preview }, global: { stubs } })
  cleanups.push(() => wrapper.unmount())
  return wrapper
}
beforeEach(() => {
  vi.clearAllMocks()
  calls.review.mockResolvedValue(approved())
  calls.transition.mockResolvedValue({ uuid: 'campaign-1', status: 'sending' })
})
afterEach(() => { for (const cleanup of cleanups.splice(0)) cleanup() })

describe('protected saved-campaign review', () => {
  it('shows named targets and saved content without sending, and requires an explicit acknowledgement', async () => {
    const wrapper = reviewPanel()
    await flushPromises()
    expect(wrapper.text()).not.toMatch(/admin\.backoffice\.|\{\w+\}/)
    expect(wrapper.text()).toContain('dana@example.test')
    expect(wrapper.get('[data-testid="broadcast-review-envelope"]').text()).toContain('local@example.test')
    expect(wrapper.get('[data-testid="broadcast-review-envelope"]').text()).toContain('reply@example.test')
    expect(wrapper.get('[data-testid="broadcast-reviewed-rules"]').text()).toContain('≤ 0')
    expect(wrapper.getComponent(TemplatePreview).props('html')).toBe('<p>שלום דנה</p>')
    expect(calls.transition).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="broadcast-review-confirm"]').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-testid="broadcast-review-acknowledge"]').setValue(true)
    await wrapper.get('[data-testid="broadcast-review-confirm"]').trigger('click')
    await flushPromises()
    expect(calls.transition).toHaveBeenCalledExactlyOnceWith({
      uuid: 'campaign-1', action: 'send', scheduledAt: null, reviewFingerprint: 'a'.repeat(64),
    })
    expect(wrapper.emitted('confirmed')).toEqual([[{ action: 'send', broadcast: { uuid: 'campaign-1', status: 'sending' } }]])
  })

  it('does not request or authorize a review for an unsaved or unreadable campaign', async () => {
    const wrapper = reviewPanel({ ready: false })
    await flushPromises()
    expect(calls.review).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="broadcast-review-confirm"]').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain(translateHe('admin.backoffice.email_workbench.approval_invalidated'))
  })

  it('makes a known-zero audience a visible blocker, not a click-through confirmation', async () => {
    calls.review.mockResolvedValue({
      ...approved(), can_proceed: false, fingerprint: null, blockers: ['empty_audience'],
      audience: { ...audience(), eligible_count: 0, excluded_count: 4 }, preview: null,
    })
    const wrapper = reviewPanel()
    await flushPromises()
    expect(wrapper.text()).toContain(translateHe('admin.backoffice.email_workbench.blocker.empty_audience'))
    expect(wrapper.get('[data-testid="review-eligible-count"]').text()).toBe('0')
    expect(wrapper.find('[data-testid="broadcast-review-acknowledge"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="broadcast-review-confirm"]').attributes('disabled')).toBeDefined()
  })

  it('drops an old review when the campaign changes and ignores the superseded response', async () => {
    let resolveFirst!: (value: unknown) => void
    calls.review.mockReturnValueOnce(new Promise(resolve => { resolveFirst = resolve }))
    calls.review.mockResolvedValueOnce({ ...approved('campaign-2'), fingerprint: 'b'.repeat(64) })
    const wrapper = reviewPanel()
    const firstSignal = calls.review.mock.calls[0][0].signal as AbortSignal
    await wrapper.setProps({ uuid: 'campaign-2' })
    await flushPromises()
    expect(firstSignal.aborted).toBe(true)
    resolveFirst(approved())
    await flushPromises()
    await wrapper.get('[data-testid="broadcast-review-acknowledge"]').setValue(true)
    await wrapper.get('[data-testid="broadcast-review-confirm"]').trigger('click')
    await flushPromises()
    expect(calls.transition.mock.calls[0][0]).toMatchObject({ uuid: 'campaign-2', reviewFingerprint: 'b'.repeat(64) })
  })

  it('invalidates acknowledgement on refresh and when saved readiness is lost', async () => {
    const wrapper = reviewPanel()
    await flushPromises()
    await wrapper.get('[data-testid="broadcast-review-acknowledge"]').setValue(true)
    await wrapper.get('[data-testid="broadcast-review-refresh"]').trigger('click')
    await flushPromises()
    expect(wrapper.get<HTMLInputElement>('[data-testid="broadcast-review-acknowledge"]').element.checked).toBe(false)
    await wrapper.setProps({ ready: false })
    expect(wrapper.find('[data-testid="broadcast-review-ready"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="broadcast-review-confirm"]').attributes('disabled')).toBeDefined()
  })

  it('requires a fresh review after a stale-fingerprint rejection and never retries the send automatically', async () => {
    calls.transition.mockRejectedValueOnce({ data: { code: 'review_stale' } })
    const wrapper = reviewPanel()
    await flushPromises()
    await wrapper.get('[data-testid="broadcast-review-acknowledge"]').setValue(true)
    await wrapper.get('[data-testid="broadcast-review-confirm"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="broadcast-review-error"]').text()).toContain(translateHe('admin.backoffice.email_workbench.review_stale'))
    expect(calls.transition).toHaveBeenCalledOnce()
    expect(calls.review).toHaveBeenCalledOnce()
    expect(wrapper.get('[data-testid="broadcast-review-confirm"]').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-testid="broadcast-review-refresh"]').trigger('click')
    await flushPromises()
    expect(calls.review).toHaveBeenCalledTimes(2)
    expect(wrapper.get<HTMLInputElement>('[data-testid="broadcast-review-acknowledge"]').element.checked).toBe(false)
  })

  it('prevents repeat submission and dismissing the dialog while approval is in flight', async () => {
    let finish!: (value: unknown) => void
    calls.transition.mockReturnValue(new Promise(resolve => { finish = resolve }))
    const wrapper = reviewPanel()
    await flushPromises()
    await wrapper.get('[data-testid="broadcast-review-acknowledge"]').setValue(true)
    await wrapper.get('[data-testid="broadcast-review-confirm"]').trigger('click')
    await wrapper.get('[data-testid="broadcast-review-confirm"]').trigger('click')
    expect(calls.transition).toHaveBeenCalledOnce()
    expect(wrapper.getComponent(Modal).props('dismissible')).toBe(false)
    finish({ uuid: 'campaign-1', status: 'sending' })
    await flushPromises()
  })

  it('binds a scheduled review and approval to the same absolute instant', async () => {
    calls.review.mockResolvedValue({ ...approved(), delivery: { membership: 'at_start' } })
    const instant = '2099-05-01T08:30:00.000Z'
    const wrapper = reviewPanel({ action: 'schedule', scheduledAt: instant })
    await flushPromises()
    expect(calls.review.mock.calls[0][0]).toMatchObject({ action: 'schedule', scheduledAt: instant })
    expect(wrapper.get('[data-testid="broadcast-review-membership"]').text()).toBe(translateHe('admin.backoffice.email_workbench.membership.at_start'))
    await wrapper.get('[data-testid="broadcast-review-acknowledge"]').setValue(true)
    await wrapper.get('[data-testid="broadcast-review-confirm"]').trigger('click')
    expect(calls.transition.mock.calls[0][0]).toMatchObject({ action: 'schedule', scheduledAt: instant })
  })

  it('recovers from a failed read without using any previous approval', async () => {
    calls.review.mockRejectedValueOnce(new Error('Offline'))
    const wrapper = reviewPanel()
    await flushPromises()
    expect(wrapper.find('[data-testid="broadcast-review-ready"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="broadcast-review-confirm"]').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-testid="broadcast-review-refresh"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="broadcast-review-error"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="broadcast-review-confirm"]').attributes('disabled')).toBeDefined()
  })
})

describe('audience inspection', () => {
  it('shows unknown eligibility as unknown, not zero, while keeping the matching-account count', async () => {
    const wrapper = audiencePanel()
    await wrapper.setProps({ preview: { ...audience(), eligible_count: null, excluded_count: null, category: null } })
    expect(wrapper.get('[data-testid="broadcast-preview-count"]').text()).toBe('4')
    expect(wrapper.get('[data-testid="broadcast-eligible-count"]').text()).toBe('—')
    expect(wrapper.getComponent(Select).props('disabled')).toBe(true)
    expect(wrapper.text()).toContain(translateHe('admin.backoffice.email_workbench.eligibility_unknown'))
  })

  it('renders real names, exclusion reasons, and an inspectable eligible-address count', () => {
    const wrapper = audiencePanel()
    expect(wrapper.get('[data-testid="broadcast-eligible-count"]').text()).toBe('2')
    expect(wrapper.get('[data-testid="broadcast-preview-sample"]').text()).toContain('דנה')
    expect(wrapper.text()).toContain(translateHe('admin.backoffice.email_workbench.exclusion.preference'))
    expect(wrapper.text()).not.toMatch(/admin\.backoffice\./)
  })

  it('keeps inspection search and pagination separate from changing the audience criteria', async () => {
    const wrapper = audiencePanel()
    await wrapper.get('[data-testid="broadcast-audience-search"]').setValue('  dana  ')
    await wrapper.get('form').trigger('submit')
    expect(wrapper.emitted('refresh')?.[0]).toEqual([{ page: 1, per_page: 10, q: 'dana', eligibility: 'all' }])
    wrapper.getComponent('[data-testid="broadcast-audience-pagination"]').vm.$emit('update:page', 2)
    expect(wrapper.emitted('refresh')?.[1]).toEqual([{ page: 2, per_page: 10, q: 'dana', eligibility: 'all' }])
  })

  it('clears inspection-only filters when the parent invalidates the audience', async () => {
    const wrapper = audiencePanel()
    await wrapper.get('[data-testid="broadcast-audience-search"]').setValue('dana')
    await wrapper.setProps({ preview: { count: null, sample: [], read_at: null } })
    await wrapper.setProps({ preview: audience() })
    expect(wrapper.get<HTMLInputElement>('[data-testid="broadcast-audience-search"]').element.value).toBe('')
  })
})
