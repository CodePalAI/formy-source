// @vitest-environment nuxt
import { describe, expect, it, vi, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref, nextTick } from 'vue'
import { createI18n } from 'vue-i18n'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

/**
 * Mounting tests for the bulk send wizard's parts.
 *
 * The pure parsing core is covered by unit tests, but the bugs that actually
 * shipped in this feature were not parsing bugs — they were a step label bound
 * to the wrong shape, a filter that survived into the next batch, and a
 * disabled attribute that trapped a selection. None of those are visible to a
 * logic test; all of them are obvious the moment the component renders.
 */

vi.mock('~/composables/useAppDirection', () => ({
  useAppDirection: () => ({ isRtl: ref(true) }),
}))

// The real one reaches into the Nuxt app for its translator, which does not
// exist under a bare mount.
const { alerts } = vi.hoisted(() => ({ alerts: [] as Array<{ level: string; message: string }> }))

vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({
    error: (message: string) => alerts.push({ level: 'error', message }),
    success: (message: string) => alerts.push({ level: 'success', message }),
  }),
}))

;(globalThis as unknown as Record<string, unknown>).useI18n = () => ({
  locale: ref('he'),
  t: (key: string, params?: Record<string, unknown>) =>
    params && Object.keys(params).length ? `${key}:${JSON.stringify(params)}` : key,
})
;(globalThis as unknown as Record<string, unknown>).useAppDirection = () => ({
  isRtl: ref(true),
})

// The preview modal lazily fetches the full form for its question list. The
// real query needs a Vue Query client and an API; what the tests care about is
// what the modal renders once the blocks arrive.
const { formDetail } = vi.hoisted(() => ({
  formDetail: { value: null as unknown },
}))

vi.mock('~/composables/query/forms/useForms.js', () => ({
  useForms: () => ({
    detail: () => ({
      data: formDetail,
      isLoading: ref(false),
      error: ref(null),
    }),
  }),
}))



const stubs = {
  UIcon: { template: '<i />' },
  USkeleton: { template: '<div class="skeleton" />' },
  UBadge: { props: ['label'], template: '<span class="badge">{{ label }}</span>' },
  UAlert: {
    props: ['title', 'description'],
    template: '<div class="alert">{{ title }}{{ description }}<slot name="actions" /></div>',
  },
  UButton: {
    props: ['label', 'disabled', 'loading', 'to'],
    emits: ['click'],
    template: '<button class="ubutton" :disabled="disabled" @click="$emit(\'click\', $event)">{{ label }}<slot /></button>',
  },
  ProTag: {
    props: ['feature', 'plan', 'interactive'],
    template: '<span class="plan-tag">{{ plan || "Lite" }}</span>',
  },
  UInput: {
    props: ['modelValue', 'size', 'icon', 'placeholder'],
    template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  },
  UTextarea: {
    props: ['modelValue', 'rows', 'placeholder'],
    template: '<textarea :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  },
  UCheckbox: {
    props: ['modelValue'],
    template: '<input type="checkbox" :checked="modelValue" @change="$emit(\'update:modelValue\', !modelValue)" />',
  },
  UFormField: { template: '<div><slot /></div>' },
  UPagination: { props: ['page'], template: '<nav class="pagination" />' },
  UModal: { template: '<div class="modal"><slot name="body" /><slot name="footer" /></div>' },
  UPopover: { template: '<div class="popover"><slot /><slot name="content" /></div>' },
  ULink: { props: ['to'], template: '<a><slot /></a>' },
}

const translate = (key: string, params?: Record<string, unknown>) =>
  params && Object.keys(params).length ? `${key}:${JSON.stringify(params)}` : key

const mountWith = (component: unknown, props: Record<string, unknown>) =>
  // @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
  mount(component, { props, global: { stubs, mocks: { $t: translate } } })

// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import BulkSendStepper from '../../components/bulk-send/BulkSendStepper.vue'
// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import BulkSendGroupPicker from '../../components/bulk-send/BulkSendGroupPicker.vue'
// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import BulkSendBatchModal from '../../components/bulk-send/BulkSendBatchModal.vue'
// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import BulkSendHistory from '../../components/bulk-send/BulkSendHistory.vue'
// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import BulkSendSummary from '../../components/bulk-send/BulkSendSummary.vue'
// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import BulkSendImportPanel from '../../components/bulk-send/BulkSendImportPanel.vue'
// eslint-disable-next-line import/first
import BulkSendReviewStep from '../../components/bulk-send/BulkSendReviewStep.vue'
// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import BulkSendRecipientsStep from '../../components/bulk-send/BulkSendRecipientsStep.vue'
// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import BulkSendFormStep from '../../components/bulk-send/BulkSendFormStep.vue'
// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import BulkSendFormPreviewModal from '../../components/bulk-send/BulkSendFormPreviewModal.vue'
// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import BulkSendActionBar from '../../components/bulk-send/BulkSendActionBar.vue'
// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import BulkSendModeSwitch from '../../components/bulk-send/BulkSendModeSwitch.vue'
// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import BulkSendRowCheck from '../../components/bulk-send/BulkSendRowCheck.vue'
import { readImport } from '../../lib/bulk-send/recipients.js'

const steps = [
  { key: 'form', label: 'Form', hint: 'Pick one' },
  { key: 'recipients', label: 'Recipients', hint: 'Build a list' },
  { key: 'review', label: 'Review', hint: 'Check it' },
]

describe('the stepper', () => {
  it('renders the label of every step', () => {
    // The step objects were once passed as bare strings, so `step.label` was
    // undefined and all three labels rendered empty.
    const wrapper = mountWith(BulkSendStepper, { steps, current: 0, maxReached: 0 })

    expect(wrapper.text()).toContain('Form')
    expect(wrapper.text()).toContain('Recipients')
    expect(wrapper.text()).toContain('Review')
  })

  it('offers no way into a step the user has not reached', async () => {
    const wrapper = mountWith(BulkSendStepper, { steps, current: 0, maxReached: 0 })

    expect(wrapper.findAll('button')).toHaveLength(0)
  })

  it('lets the user go back to a step they have already completed', async () => {
    const wrapper = mountWith(BulkSendStepper, { steps, current: 2, maxReached: 2 })
    const buttons = wrapper.findAll('button')

    expect(buttons.length).toBeGreaterThan(0)

    await buttons[0].trigger('click')
    expect(wrapper.emitted('select')?.[0]).toEqual([0])
  })

  it('never marks a plain div as disabled', () => {
    // `disabled` is not a valid attribute on a div, and it was being bound to
    // every unreachable step.
    const wrapper = mountWith(BulkSendStepper, { steps, current: 0, maxReached: 0 })

    expect(wrapper.html()).not.toContain('disabled')
  })
})

describe('the group picker', () => {
  const groups = [
    { id: 1, name: 'HR', contacts_count: 4 },
    { id: 2, name: 'Empty', contacts_count: 0 },
  ]

  it('explains what a group is instead of showing an empty control', () => {
    // The original page rendered an empty select here, which is the complaint
    // this whole revamp started from.
    const wrapper = mountWith(BulkSendGroupPicker, { modelValue: [], groups: [], loading: false })

    expect(wrapper.find('[data-testid="bulk-groups-empty"]').exists()).toBe(true)
  })

  it('toggles a group on and back off', async () => {
    const wrapper = mountWith(BulkSendGroupPicker, { modelValue: [], groups, loading: false })

    await wrapper.find('[data-testid="bulk-group-1"]').trigger('click')
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual([[1]])

    await wrapper.setProps({ modelValue: [1] })
    await wrapper.find('[data-testid="bulk-group-1"]').trigger('click')
    expect(wrapper.emitted('update:modelValue')?.[1]).toEqual([[]])
  })

  it('does not offer an empty group as something to send to', () => {
    const wrapper = mountWith(BulkSendGroupPicker, { modelValue: [], groups, loading: false })

    expect(wrapper.find('[data-testid="bulk-group-2"]').attributes('disabled')).toBeDefined()
  })

  it('still lets go of a group that was emptied after it was picked', () => {
    // Otherwise the selection is stuck: the button is disabled, and the only
    // way out is to clear the whole list.
    const wrapper = mountWith(BulkSendGroupPicker, { modelValue: [2], groups, loading: false })

    expect(wrapper.find('[data-testid="bulk-group-2"]').attributes('disabled')).toBeUndefined()
  })
})

describe('the batch detail', () => {
  const recipients = [
    { id: 1, email: 'a@b.co', name: 'Dana', status: 'sent', error: null },
    { id: 2, email: 'c@d.co', name: 'Yossi', status: 'failed', error: 'mailbox does not exist' },
  ]

  const batch = { id: 7, name: 'Q3', status: 'completed', total_recipients: 2, sent_count: 1, failed_count: 1 }

  it('shows the provider error for the recipient it belongs to', () => {
    const wrapper = mountWith(BulkSendBatchModal, {
      modelValue: true,
      bulkSend: batch,
      recipients,
      loading: false,
    })

    expect(wrapper.text()).toContain('mailbox does not exist')
  })

  it('narrows the list to the failures', async () => {
    const wrapper = mountWith(BulkSendBatchModal, {
      modelValue: true,
      bulkSend: batch,
      recipients,
      loading: false,
    })

    const failedTab = wrapper.findAll('button').find((b) => b.text().includes('filter.failed'))
    await failedTab?.trigger('click')

    expect(wrapper.text()).toContain('c@d.co')
    expect(wrapper.text()).not.toContain('a@b.co')
  })

  it('forgets that filter when a different batch is opened', async () => {
    // A filter carried across said "no matches" on a batch where every single
    // recipient had been delivered to.
    const wrapper = mountWith(BulkSendBatchModal, {
      modelValue: true,
      bulkSend: batch,
      recipients,
      loading: false,
    })

    const failedTab = wrapper.findAll('button').find((b) => b.text().includes('filter.failed'))
    await failedTab?.trigger('click')
    expect(wrapper.text()).not.toContain('a@b.co')

    await wrapper.setProps({
      bulkSend: { id: 8, name: 'Q4', status: 'completed', total_recipients: 1, sent_count: 1, failed_count: 0 },
      recipients: [{ id: 3, email: 'e@f.co', name: 'Noa', status: 'sent', error: null }],
    })
    await nextTick()

    expect(wrapper.text()).toContain('e@f.co')
    expect(wrapper.text()).not.toContain('detail.no_matches')
  })

  it('does not claim a tab role without a panel to control', () => {
    const wrapper = mountWith(BulkSendBatchModal, {
      modelValue: true,
      bulkSend: batch,
      recipients,
      loading: false,
    })

    expect(wrapper.html()).not.toContain('role="tablist"')
  })
})

describe('the history', () => {
  it('does not print the form title twice for an unnamed batch', () => {
    const wrapper = mountWith(BulkSendHistory, {
      batches: [{
        id: 1,
        name: null,
        form: { title: 'NDA' },
        status: 'completed',
        total_recipients: 3,
        sent_count: 3,
        failed_count: 0,
        created_at: '2026-01-01T10:00:00Z',
      }],
      loading: false,
    })

    expect(wrapper.text().match(/NDA/g)).toHaveLength(1)
  })

  it('offers to chase a batch that finished with failures', () => {
    const wrapper = mountWith(BulkSendHistory, {
      batches: [{
        id: 1,
        name: 'Q3',
        form: { title: 'NDA' },
        status: 'completed',
        total_recipients: 3,
        sent_count: 2,
        failed_count: 1,
      }],
      loading: false,
    })

    expect(wrapper.find('[data-testid="bulk-retry-1"]').exists()).toBe(true)
  })

  it('offers nothing to chase when everyone was reached', () => {
    const wrapper = mountWith(BulkSendHistory, {
      batches: [{
        id: 1,
        name: 'Q3',
        form: { title: 'NDA' },
        status: 'completed',
        total_recipients: 3,
        sent_count: 3,
        failed_count: 0,
      }],
      loading: false,
    })

    expect(wrapper.find('[data-testid="bulk-retry-1"]').exists()).toBe(false)
  })
})

describe('the cost rail', () => {
  it('names an untitled form rather than leaving the row blank', () => {
    const wrapper = mountWith(BulkSendSummary, {
      form: { id: 1, title: '' },
      estimate: null,
      estimating: false,
    })

    expect(wrapper.text()).toContain('step_form.untitled')
  })

  it('says the quota is unlimited rather than printing null', () => {
    const wrapper = mountWith(BulkSendSummary, {
      form: { id: 1, title: 'NDA' },
      estimate: { recipients: 5, total: 5, remaining: null, fits: true, has_signing_flow: true },
      estimating: false,
    })

    expect(wrapper.text()).toContain('unlimited')
    expect(wrapper.text()).not.toContain('null')
  })

  it('refuses a batch that does not fit, and says where to go', () => {
    const wrapper = mountWith(BulkSendSummary, {
      form: { id: 1, title: 'NDA' },
      estimate: { recipients: 50, total: 50, remaining: 10, fits: false, has_signing_flow: true },
      estimating: false,
      blockedReason: 'blocked.hint',
    })

    expect(wrapper.text()).toContain('does_not_fit_title')
    expect(wrapper.find('[data-testid="bulk-blocked-reason"]').exists()).toBe(true)
  })
})

describe('the import panel', () => {
  it('counts what a pasted To: field really contains', async () => {
    const wrapper = mountWith(BulkSendImportPanel, {
      modelValue: 'Dana <dana@x.co>, Yossi <yossi@x.co>',
    })
    await nextTick()

    expect(wrapper.find('[data-testid="bulk-import-summary"]').text()).toContain('"count":2')
  })

  it('accounts for a line it cannot use instead of dropping it', async () => {
    const wrapper = mountWith(BulkSendImportPanel, { modelValue: 'dana@x.co\nnot-an-address' })
    await nextTick()

    expect(wrapper.text()).toContain('invalid_count')
  })

  it('keeps the good address when the bad one beside it is removed', async () => {
    const wrapper = mountWith(BulkSendImportPanel, {
      modelValue: 'Dana <dana@x.co>, Yossi <yossi@@broken>',
    })
    await nextTick()

    const remove = wrapper.findAll('button').find((b) => b.text().includes('remove_invalid'))
    await remove?.trigger('click')

    const emitted = wrapper.emitted('update:modelValue')?.at(-1)?.[0] as string

    expect(emitted).toContain('dana@x.co')
    expect(emitted).not.toContain('broken')
  })
})

describe('BulkSendRecipientsStep', () => {
  const sources = (props: Record<string, unknown> = {}) =>
    mountWith(BulkSendRecipientsStep, {
      groupIds: [],
      contacts: [],
      importText: '',
      importCount: 0,
      groups: [{ id: 1, name: 'HR', contacts_count: 4 }],
      ...props,
    })

  it('opens on the address book when the workspace has no groups', () => {
    const wrapper = sources({ groups: [] })

    expect(wrapper.get('[data-testid="bulk-tab-contacts"]').attributes('aria-selected')).toBe('true')
    expect(wrapper.get('[data-testid="bulk-tab-groups"]').attributes('aria-selected')).toBe('false')
  })

  it('opens on groups when the workspace has them', () => {
    expect(sources().get('[data-testid="bulk-tab-groups"]').attributes('aria-selected')).toBe('true')
  })

  // Under RTL "next" is the key pointing the other way, so an unmirrored
  // handler walks the tablist backwards from every arrow press.
  it('moves the selection right-to-left with the arrow keys', async () => {
    const wrapper = sources()

    await wrapper.get('[role="tablist"]').trigger('keydown', { key: 'ArrowLeft' })
    expect(wrapper.get('[data-testid="bulk-tab-contacts"]').attributes('aria-selected')).toBe('true')

    await wrapper.get('[role="tablist"]').trigger('keydown', { key: 'ArrowRight' })
    expect(wrapper.get('[data-testid="bulk-tab-groups"]').attributes('aria-selected')).toBe('true')

    await wrapper.get('[role="tablist"]').trigger('keydown', { key: 'End' })
    expect(wrapper.get('[data-testid="bulk-tab-import"]').attributes('aria-selected')).toBe('true')
  })

  // Only the selected tab is reachable by Tab; the others are reached by
  // arrow keys alone, so a roving tabindex that never moves is a trap.
  it('keeps exactly one tab in the tab order', async () => {
    const wrapper = sources()
    const reachable = () =>
      wrapper.findAll('[role="tab"]').filter((tab) => tab.attributes('tabindex') === '0')

    expect(reachable()).toHaveLength(1)

    await wrapper.get('[data-testid="bulk-tab-import"]').trigger('click')

    expect(reachable()).toHaveLength(1)
    expect(reachable()[0].attributes('data-testid')).toBe('bulk-tab-import')
  })

  // A deliberate choice must survive the groups arriving from the server,
  // which would otherwise re-run the opening guess under the user.
  it('does not move a tab the user chose when groups load in', async () => {
    const wrapper = sources({ groups: [], groupsLoading: true })

    await wrapper.get('[data-testid="bulk-tab-import"]').trigger('click')
    await wrapper.setProps({ groupsLoading: false, groups: [] })

    expect(wrapper.get('[data-testid="bulk-tab-import"]').attributes('aria-selected')).toBe('true')
  })

  it('renders an address without a name left-to-right inside an RTL chip', () => {
    const wrapper = sources({ contacts: [{ id: 7, email: 'dana@x.co', name: '' }] })
    const chip = wrapper.get('[data-testid="bulk-selection-summary"]')

    expect(chip.html()).toContain('dir="ltr"')
  })

  it('offers to save a group only once real contacts are picked', async () => {
    const wrapper = sources({ importText: 'a@b.co', importCount: 1 })
    const labels = () => wrapper.findAll('.ubutton').map((button) => button.text())

    expect(labels()).not.toContain('bulk_send.step_recipients.save_group')

    await wrapper.setProps({ contacts: [{ id: 1, email: 'dana@x.co', name: 'Dana' }] })

    expect(labels()).toContain('bulk_send.step_recipients.save_group')
  })
})

describe('BulkSendImportPanel file handling', () => {
  // A spreadsheet is the likeliest thing to be dragged onto this zone, and
  // reading one as text pastes a screenful of mojibake over the user's list.
  it('refuses a file it cannot read as text, by name', async () => {
    alerts.length = 0

    const wrapper = mountWith(BulkSendImportPanel, { modelValue: '' })
    const file = new File(['PK\u0003\u0004'], 'contacts.xlsx')

    await wrapper.get('.border-dashed').trigger('drop', { dataTransfer: { files: [file] } })
    await nextTick()

    expect(alerts).toHaveLength(1)
    expect(alerts[0].message).toContain('contacts.xlsx')
    expect(wrapper.emitted('update:modelValue')).toBeFalsy()
  })

  it('does not warn about a csv', async () => {
    alerts.length = 0

    const wrapper = mountWith(BulkSendImportPanel, { modelValue: '' })
    const file = new File(['dana@x.co'], 'people.csv', { type: 'text/csv' })

    await wrapper.get('.border-dashed').trigger('drop', { dataTransfer: { files: [file] } })

    expect(alerts).toHaveLength(0)
  })
})

const readyForm = (overrides = {}) => ({
  id: 1,
  slug: 'nda',
  title: 'NDA',
  has_signing_flow: true,
  signing_flow_enabled: true,
  signing_steps_count: 2,
  document_cost: 1,
  fields_count: 4,
  updated_at: '2024-05-01T10:00:00Z',
  visibility: 'public',
  is_closed: false,
  signing_steps: [],
  ...overrides,
})

const blockedForm = (overrides = {}) => readyForm({
  id: 2,
  slug: 'contact',
  title: 'Contact form',
  has_signing_flow: false,
  signing_flow_enabled: false,
  signing_steps_count: 0,
  document_cost: 0,
  ...overrides,
})

describe('the form picker', () => {
  // The bug the whole rewrite is about: every card carried a badge saying "no
  // signing round" and a line saying "cannot be bulk sent" — the same fact,
  // twice, with no cause and no remedy.
  it('explains the blocked group once rather than badging each card', () => {
    const wrapper = mountWith(BulkSendFormStep, {
      modelValue: null,
      forms: [readyForm(), blockedForm(), blockedForm({ id: 3, slug: 'nda-2' })],
    })

    expect(wrapper.findAll('[data-testid="bulk-form-blocked-explainer"]')).toHaveLength(1)
    expect(wrapper.text()).toContain('bulk_send.step_form.blocked_explainer')
  })

  // Selecting one used to be allowed, which let a whole recipient list be
  // built on a form that could never go out.
  it('offers no way to select a form that cannot be sent', async () => {
    const wrapper = mountWith(BulkSendFormStep, {
      modelValue: null,
      forms: [readyForm(), blockedForm()],
    })

    const card = wrapper.get('[data-testid="bulk-form-blocked-2"]')
    await card.trigger('click')

    expect(wrapper.find('[data-testid="bulk-form-2"]').exists()).toBe(false)
    expect(wrapper.emitted('update:modelValue')).toBeFalsy()
    expect(card.find('[data-testid="bulk-form-configure-2"]').exists()).toBe(true)
  })

  it('distinguishes a signing round left off from one left empty', () => {
    const wrapper = mountWith(BulkSendFormStep, {
      modelValue: null,
      forms: [blockedForm({ id: 4, signing_flow_enabled: true })],
    })

    expect(wrapper.text()).toContain('bulk_send.step_form.blocked_empty_chain')
    expect(wrapper.text()).not.toContain('bulk_send.step_form.blocked_disabled')
  })

  it('says so up front when nothing in the workspace can be sent', () => {
    const wrapper = mountWith(BulkSendFormStep, {
      modelValue: null,
      forms: [blockedForm(), blockedForm({ id: 3 })],
    })

    expect(wrapper.find('[data-testid="bulk-form-none-ready"]').exists()).toBe(true)
    // The banner already carries the explanation; repeating it underneath
    // would be the same paragraph twice on one screen.
    expect(wrapper.find('[data-testid="bulk-form-blocked-explainer"]').exists()).toBe(false)
  })

  // Looking inside a form is not the same act as picking it, and a peek that
  // silently selects is how the wrong document goes out to four hundred people.
  it('peeks at a form without choosing it', async () => {
    const wrapper = mountWith(BulkSendFormStep, {
      modelValue: null,
      forms: [readyForm()],
    })

    await wrapper.get('[data-testid="bulk-form-preview-1"]').trigger('click')

    expect(wrapper.emitted('preview')?.[0]?.[0]).toMatchObject({ id: 1 })
    expect(wrapper.emitted('update:modelValue')).toBeFalsy()
  })

  // Blocked forms outnumbered ready ones four to one and sat between the user
  // and the thing they came to click.
  it('keeps the forms that cannot be sent folded away until asked', async () => {
    const forms = [
      readyForm(),
      blockedForm(),
      blockedForm({ id: 3, slug: 'x' }),
      blockedForm({ id: 5, slug: 'y' }),
    ]
    const wrapper = mountWith(BulkSendFormStep, { modelValue: null, forms })

    const toggle = wrapper.get('[data-testid="bulk-form-blocked-toggle"]')
    expect(toggle.attributes('aria-expanded')).toBe('false')

    await toggle.trigger('click')

    expect(wrapper.get('[data-testid="bulk-form-blocked-toggle"]').attributes('aria-expanded'))
      .toBe('true')
    expect(wrapper.find('[data-testid="bulk-form-blocked-2"]').exists()).toBe(true)
  })

  // In a workspace where nothing is ready, folding the only forms there are
  // behind a toggle leaves a screen that says nothing at all.
  it('opens the blocked group when there is nothing else to show', () => {
    const wrapper = mountWith(BulkSendFormStep, {
      modelValue: null,
      forms: [blockedForm(), blockedForm({ id: 3 }), blockedForm({ id: 5 }), blockedForm({ id: 6 })],
    })

    expect(wrapper.get('[data-testid="bulk-form-blocked-toggle"]').attributes('aria-expanded'))
      .toBe('true')
    // And the reason nothing is ready is stated above them.
    expect(wrapper.find('[data-testid="bulk-form-none-ready"]').exists()).toBe(true)
  })

  // A workspace sends the same two documents over and over; the picker used
  // to order by last edited, which is a fact about authoring, not sending.
  it('puts the form sent last time first, and says why it is first', () => {
    const wrapper = mountWith(BulkSendFormStep, {
      modelValue: null,
      lastSentFormId: 9,
      forms: [readyForm(), readyForm({ id: 9, slug: 'msa', title: 'MSA' })],
    })

    const cards = wrapper.findAll('[data-testid^="bulk-form-"][aria-pressed]')

    expect(cards[0].text()).toContain('MSA')
    expect(wrapper.find('[data-testid="bulk-form-last-sent-9"]').exists()).toBe(true)
  })

  it('tells four identically named forms apart by what they ask', () => {
    const wrapper = mountWith(BulkSendFormStep, {
      modelValue: null,
      forms: [readyForm({ title: 'Contact form', fields_count: 7 })],
    })

    expect(wrapper.text()).toContain('bulk_send.step_form.fields_count:{"count":7}')
  })
})

describe('the form preview', () => {
  it('names the cause and the fix for a form that cannot be sent', () => {
    formDetail.value = null

    const wrapper = mountWith(BulkSendFormPreviewModal, {
      modelValue: true,
      form: blockedForm(),
    })

    expect(wrapper.get('[data-testid="bulk-preview-verdict"]').text())
      .toContain('bulk_send.preview.blocked_disabled')
    expect(wrapper.find('[data-testid="bulk-preview-choose"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="bulk-preview-configure"]').exists()).toBe(true)
  })

  it('lists the questions a recipient will be asked, not the layout blocks', () => {
    formDetail.value = {
      properties: [
        { id: 'a', type: 'text', name: 'Full name', required: true },
        { id: 'b', type: 'nf-text', name: 'Some heading' },
        { id: 'c', type: 'email', name: 'Email' },
      ],
    }

    const wrapper = mountWith(BulkSendFormPreviewModal, {
      modelValue: true,
      form: readyForm(),
    })

    const rows = wrapper.findAll('[data-testid="bulk-preview-questions"] li')

    expect(rows).toHaveLength(2)
    expect(rows[0].text()).toContain('Full name')
    expect(wrapper.text()).not.toContain('Some heading')
  })

  it('shows who is asked to do what, in order', () => {
    formDetail.value = null

    const wrapper = mountWith(BulkSendFormPreviewModal, {
      modelValue: true,
      form: readyForm({
        signing_steps: [
          { id: 1, routing_order: 1, action: 'sign', assignee: 'Dana', assignment_mode: 'fixed', delivery_channel: 'email' },
          { id: 2, routing_order: 2, action: 'approve', assignee: null, assignment_mode: 'from_field', delivery_channel: 'sms' },
        ],
      }),
    })

    const steps = wrapper.findAll('[data-testid="bulk-preview-chain"] li')

    expect(steps).toHaveLength(2)
    expect(steps[0].text()).toContain('Dana')
    expect(steps[1].text()).toContain('bulk_send.preview.assignee.from_field')
    expect(steps[1].text()).toContain('bulk_send.preview.channel.sms')
  })

  it('hands the chosen form back and closes', async () => {
    formDetail.value = null

    const wrapper = mountWith(BulkSendFormPreviewModal, {
      modelValue: true,
      form: readyForm(),
    })

    await wrapper.get('[data-testid="bulk-preview-choose"]').trigger('click')

    expect(wrapper.emitted('choose')?.[0]?.[0]).toMatchObject({ id: 1 })
    expect(wrapper.emitted('update:modelValue')?.[0]).toEqual([false])
  })
})

// Fill mode changes what "usable" means. Every test above mounts these
// components without a `mode`, so they all describe sign behaviour — which is
// exactly why the prop defaults to sign. These pin the other branch, so the
// two cannot be swapped again without something going red.
describe('the form picker, sending a form out to be filled in', () => {
  it('accepts a form with no signing round at all', () => {
    // The whole point of the mode. A contact form routes nowhere and is a
    // perfectly good thing to send two hundred people a link to.
    const wrapper = mountWith(BulkSendFormStep, {
      modelValue: null,
      mode: 'fill',
      forms: [blockedForm()],
    })

    expect(wrapper.find('[data-testid="bulk-form-2"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="bulk-form-blocked-2"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="bulk-form-none-ready"]').exists()).toBe(false)
  })

  it('refuses a form the recipients could not open', () => {
    // A link is only worth sending if it lands on something answerable, so
    // here the blocker is publication rather than routing.
    const wrapper = mountWith(BulkSendFormStep, {
      modelValue: null,
      mode: 'fill',
      forms: [blockedForm({ id: 5, visibility: 'draft' })],
    })

    expect(wrapper.get('[data-testid="bulk-form-blocked-5"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('bulk_send.step_form.blocked_not_public')
  })

  it('tells a closed form apart from an unpublished one', () => {
    // Different causes with different fixes: one is published and finished,
    // the other was never published. "Cannot be sent" covers both and helps
    // with neither.
    const wrapper = mountWith(BulkSendFormStep, {
      modelValue: null,
      mode: 'fill',
      forms: [blockedForm({ id: 6, visibility: 'public', is_closed: true })],
    })

    expect(wrapper.text()).toContain('bulk_send.step_form.blocked_closed')
    expect(wrapper.text()).not.toContain('bulk_send.step_form.blocked_not_public')
  })

  it('does not offer to add a signing step to a form being sent for filling', () => {
    // The one-click fix answers "why do I need a signing round?". Offering it
    // in the mode that exists precisely because you do not is nonsense.
    const wrapper = mountWith(BulkSendFormStep, {
      modelValue: null,
      mode: 'fill',
      forms: [blockedForm({ id: 7, visibility: 'draft' })],
    })

    expect(wrapper.find('[data-testid="bulk-form-add-step-7"]').exists()).toBe(false)
  })

  it('offers that fix when the batch really is a signing batch', () => {
    const wrapper = mountWith(BulkSendFormStep, {
      modelValue: null,
      mode: 'sign',
      forms: [blockedForm({ id: 8 })],
    })

    expect(wrapper.find('[data-testid="bulk-form-add-step-8"]').exists()).toBe(true)
  })

  it('explains the blocked group in the terms of the job being done', () => {
    const fill = mountWith(BulkSendFormStep, {
      modelValue: null,
      mode: 'fill',
      forms: [readyForm(), blockedForm({ id: 9, visibility: 'draft' })],
    })

    const sign = mountWith(BulkSendFormStep, {
      modelValue: null,
      mode: 'sign',
      forms: [readyForm(), blockedForm({ id: 9 })],
    })

    // The sign key is a prefix of the fill one, so the fill mount is checked
    // by what it does *not* say rather than the other way round.
    expect(fill.text()).toContain('bulk_send.step_form.blocked_explainer_fill')
    expect(sign.text()).toContain('bulk_send.step_form.blocked_explainer')
    expect(sign.text()).not.toContain('bulk_send.step_form.blocked_explainer_fill')
  })
})

describe('the cost rail, sending a form out to be filled in', () => {
  it('does not refuse a fill batch for exceeding the quota', () => {
    // A fill batch reserves nothing — the quota is spent one answer at a time,
    // by whoever actually replies. Blocking the send would charge the owner
    // for responses they may never receive.
    const wrapper = mountWith(BulkSendSummary, {
      form: { id: 1, title: 'Health declaration' },
      mode: 'fill',
      estimate: {
        recipients: 50,
        total: 50,
        remaining: 10,
        fits: true,
        forecast_exceeds_quota: true,
        has_signing_flow: false,
      },
      estimating: false,
    })

    expect(wrapper.text()).not.toContain('does_not_fit_title')
    expect(wrapper.text()).toContain('forecast_exceeds_title')
  })

  it('warns in people when the list is longer than the hour allows', () => {
    // The number quoted has to be recipients, not invitations: a sign batch
    // needing a countersignature spends two of the latter per one of the
    // former, and "6 of 4 go out now" is worse than saying nothing.
    const wrapper = mountWith(BulkSendSummary, {
      form: { id: 1, title: 'Health declaration' },
      mode: 'fill',
      estimate: {
        recipients: 50,
        total: 0,
        remaining: null,
        fits: true,
        will_pause: true,
        invite_cap_remaining: 20,
        invite_slots_per_recipient: 1,
        recipients_before_pause: 20,
        has_signing_flow: false,
      },
      estimating: false,
    })

    expect(wrapper.text()).toContain('will_pause_title')
  })

  it('says nothing about pausing for a list that fits the hour', () => {
    const wrapper = mountWith(BulkSendSummary, {
      form: { id: 1, title: 'Health declaration' },
      mode: 'fill',
      estimate: {
        recipients: 5,
        total: 0,
        remaining: null,
        fits: true,
        will_pause: false,
        recipients_before_pause: 200,
        has_signing_flow: false,
      },
      estimating: false,
    })

    expect(wrapper.text()).not.toContain('will_pause_title')
  })
})

describe('the action bar', () => {
  /**
   * The one control surface the wizard has left.
   *
   * It replaced a Next button under the step, a sticky cost rail, and a second
   * fixed bar on mobile, which means every one of their jobs now depends on
   * this component picking the right thing to show. The failure mode is not a
   * crash: it is a bar that repeats the form title the summary is already
   * showing, or that counts recipients at the moment the user needs to be told
   * why the button is dead.
   */
  const bar = (props: Record<string, unknown> = {}) =>
    mountWith(BulkSendActionBar, {
      step: 0,
      isLastStep: false,
      mode: 'fill',
      formTitle: '',
      estimate: null,
      estimating: false,
      canAdvance: false,
      canSend: false,
      sending: false,
      hint: '',
      ...props,
    })

  it('says why the action is refused instead of counting', () => {
    // A disabled button can only say no. When there is a reason, it takes the
    // place the numbers would have had rather than adding a second line.
    const wrapper = bar({
      step: 1,
      hint: 'bulk_send.blocked.no_recipients',
      canAdvance: false,
      estimate: { recipients: 0, total: 0, fits: true },
    })

    expect(wrapper.find('[data-testid="bulk-bar-hint"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="bulk-bar-recipients"]').exists()).toBe(false)
  })

  it('binds the reason to the button it disabled', () => {
    // Somebody who tabs onto the dead button after the live region has already
    // spoken still has to be able to hear why it will not move.
    const wrapper = bar({ step: 1, hint: 'bulk_send.blocked.no_recipients' })

    expect(wrapper.get('[data-testid="bulk-next"]').attributes('aria-describedby'))
      .toBe('bulk-bar-hint')
  })

  it('counts once the action is allowed', () => {
    const wrapper = bar({
      step: 1,
      canAdvance: true,
      hint: '',
      estimate: { recipients: 12, total: 12, fits: true },
    })

    expect(wrapper.get('[data-testid="bulk-bar-recipients"]').text()).toBe('12')
    expect(wrapper.find('[data-testid="bulk-bar-hint"]').exists()).toBe(false)
  })

  it('names the chosen form while it is the only thing chosen', () => {
    const wrapper = bar({ formTitle: 'הצהרת בריאות', canAdvance: true })

    expect(wrapper.text()).toContain('הצהרת בריאות')
  })

  it('leaves the form title to the summary on the last step', () => {
    // The review step carries the title directly above, with a preview button
    // attached to it. Repeating it here reads as two different facts.
    const wrapper = bar({
      step: 2,
      isLastStep: true,
      formTitle: 'הצהרת בריאות',
      canSend: true,
      estimate: { recipients: 12, total: 12, fits: true },
    })

    expect(wrapper.text()).not.toContain('הצהרת בריאות')
    expect(wrapper.get('[data-testid="bulk-bar-recipients"]').text()).toBe('12')
  })

  it('does not quote a cost for a fill batch that forecasts nothing', () => {
    // Fill reserves no quota when it goes out. A zero beside "cost" reads as a
    // promise rather than as "not yet spent".
    const wrapper = bar({
      step: 1,
      mode: 'fill',
      canAdvance: true,
      estimate: { recipients: 12, total: 0, fits: true },
    })

    expect(wrapper.find('[data-testid="bulk-bar-cost"]').exists()).toBe(false)
  })

  it('quotes the cost of a sign batch even when it is nothing', () => {
    // Sign mode charges at dispatch, so zero is a fact about this batch rather
    // than a gap in what is known about it.
    const wrapper = bar({
      step: 1,
      mode: 'sign',
      canAdvance: true,
      estimate: { recipients: 12, total: 0, fits: true },
    })

    expect(wrapper.get('[data-testid="bulk-bar-cost"]').text()).toBe('0')
  })

  it('offers no way back from the first step', () => {
    expect(bar({ step: 0 }).find('[data-testid="bulk-back"]').exists()).toBe(false)
    expect(bar({ step: 1 }).find('[data-testid="bulk-back"]').exists()).toBe(true)
  })

  it('sends only from the last step', async () => {
    const wrapper = bar({ step: 2, isLastStep: true, canSend: true })

    expect(wrapper.find('[data-testid="bulk-next"]').exists()).toBe(false)

    await wrapper.get('[data-testid="bulk-send-btn"]').trigger('click')

    // Truthy rather than counted: the stubbed button re-emits the native click
    // alongside the fallthrough listener, so the count is an artifact of the
    // stub rather than of the component.
    expect(wrapper.emitted('send')).toBeTruthy()
  })

  it('offers an accessible upgrade action instead of a dead send button on a locked plan', async () => {
    const wrapper = bar({ step: 2, isLastStep: true, planLocked: true, canSend: false })
    const button = wrapper.get('[data-testid="bulk-send-btn"]')
    expect(button.attributes('disabled')).toBeUndefined()
    expect(button.text()).toContain('Lite')
    await button.trigger('click')
    expect(wrapper.emitted('upgrade')).toHaveLength(1)
    expect(wrapper.emitted('send')).toBeUndefined()
  })

  it('names the qualifying higher plan when a paid batch exceeds its allowance', async () => {
    const wrapper = bar({ step: 2, isLastStep: true, upgradePlan: 'basic', canSend: false })
    const button = wrapper.get('[data-testid="bulk-send-btn"]')
    expect(button.attributes('disabled')).toBeUndefined()
    expect(button.text()).toContain('basic')
    await button.trigger('click')
    expect(wrapper.emitted('upgrade')).toHaveLength(1)
    expect(wrapper.emitted('send')).toBeUndefined()
  })

  describe('and the browser scrolling around it', () => {
    /**
     * Sticky rather than fixed, so the document flow reserves room under the
     * last row of the step. That covers the last row and nothing else.
     *
     * Focusing a field, following an anchor, and the mobile keyboard pushing
     * the caret into view all measure against the scrollport, which a sticky
     * element does not shrink. Without scroll padding the box somebody just
     * tapped can settle underneath the bar — on the step whose whole job is
     * typing a list of recipients into a box.
     */
    const withMeasuredHeight = (height: number) =>
      vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({
        height,
        width: 0,
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      } as DOMRect)

    afterEach(() => {
      vi.restoreAllMocks()
      document.documentElement.style.scrollPaddingBottom = ''
    })

    it('reserves the bar height so a focused field cannot land underneath it', () => {
      withMeasuredHeight(85)

      bar({ step: 1 })

      expect(document.documentElement.style.scrollPaddingBottom).toBe('109px')
    })

    it('measures the bar rather than assuming a single row', () => {
      // It wraps to two rows on a phone, and grows a hint line whenever the
      // step is incomplete. A hard-coded height would be wrong in exactly the
      // states where somebody is still typing.
      withMeasuredHeight(140)

      bar({ step: 1, hint: 'bulk_send.blocked.no_recipients' })

      expect(document.documentElement.style.scrollPaddingBottom).toBe('164px')
    })

    it('gives the padding back when the wizard is left', () => {
      // It is set on the document, so leaving it behind would silently change
      // scrolling on every other page in the app.
      withMeasuredHeight(85)

      const wrapper = bar({ step: 1 })
      expect(document.documentElement.style.scrollPaddingBottom).toBe('109px')

      wrapper.unmount()

      expect(document.documentElement.style.scrollPaddingBottom).toBe('')
    })
  })
})

describe('the mode switch', () => {
  /**
   * Fill or sign, as a two-position switch.
   *
   * It used to be two paragraph-sized cards that together outweighed the form
   * picker underneath them. Shrinking it to a segmented control is only an
   * improvement if the control still answers to a keyboard: it claims to be a
   * radio group, and a radio group is one tab stop with arrow keys inside it.
   */
  const modeSwitch = (modelValue = 'fill') =>
    mountWith(BulkSendModeSwitch, { modelValue })

  it('offers one tab stop, not one per option', () => {
    const wrapper = modeSwitch('fill')

    expect(wrapper.get('[data-testid="bulk-mode-fill"]').attributes('tabindex')).toBe('0')
    expect(wrapper.get('[data-testid="bulk-mode-sign"]').attributes('tabindex')).toBe('-1')
  })

  it('marks the chosen option as the checked one', () => {
    const wrapper = modeSwitch('sign')

    expect(wrapper.get('[data-testid="bulk-mode-sign"]').attributes('aria-checked')).toBe('true')
    expect(wrapper.get('[data-testid="bulk-mode-fill"]').attributes('aria-checked')).toBe('false')
  })

  it('moves with the arrow keys, the way the group says it does', async () => {
    // Mounted RTL, so the leading edge is the right one and ArrowLeft is
    // forward. Without this the control announces "use the arrow keys" and
    // then ignores them.
    const wrapper = modeSwitch('fill')

    await wrapper.get('[data-testid="bulk-mode-fill"]').trigger('keydown.left')

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['sign'])
  })

  it('wraps rather than dead-ending at the last option', async () => {
    const wrapper = modeSwitch('sign')

    await wrapper.get('[data-testid="bulk-mode-sign"]').trigger('keydown.down')

    expect(wrapper.emitted('update:modelValue')?.at(-1)).toEqual(['fill'])
  })

  it('explains the chosen job only', () => {
    // Both explanations at once was what the two cards did, and it asked the
    // reader to hold two definitions in mind to choose between them.
    const wrapper = modeSwitch('fill')

    expect(wrapper.text()).toContain('bulk_send.mode.fill_help')
    expect(wrapper.text()).not.toContain('bulk_send.mode.sign_help')
  })
})

describe('what each recipient will actually receive', () => {
  /**
   * The values on a person's copy are the terms of the agreement they are
   * about to sign. A spreadsheet column that shifted by one is invisible until
   * the amount can be read back against the name beside it — and until this,
   * nothing anywhere in the product showed it before the send.
   */
  const reviewWithValues = (overrides: Record<string, unknown> = {}) =>
    mountWith(BulkSendReviewStep, {
      mode: 'sign',
      estimate: {
        recipients: 2,
        documents: 2,
        preview: [
          { email: 'a@co.il', name: 'לקוח א', prefill: { pkg_1: 'חבילה 1', fee_1: '8000' } },
          { email: 'b@co.il', name: 'לקוח ב', prefill: { pkg_1: 'חבילה 2', fee_1: '13000' } },
        ],
      },
      valueColumns: [
        { id: 'pkg_1', name: 'חבילת השירות שנרכשה' },
        { id: 'fee_1', name: 'תמורה חודשית' },
      ],
      ...overrides,
    })

  it('shows every value against the person who will get it', () => {
    const rows = reviewWithValues().findAll('[data-testid="bulk-review-recipient-values"]')

    expect(rows).toHaveLength(2)
    expect(rows[0].text()).toContain('חבילה 1')
    expect(rows[0].text()).toContain('8000')
    expect(rows[1].text()).toContain('13000')
  })

  it('names a value with the question the owner wrote, not its field id', () => {
    expect(reviewWithValues().text()).toContain('חבילת השירות שנרכשה')
  })

  it('still shows a value whose field has since left the form', () => {
    // Hiding it would suppress the one row worth investigating.
    const step = reviewWithValues({ valueColumns: [] })

    expect(step.find('[data-testid="bulk-review-recipient-values"]').text()).toContain('pkg_1')
  })

  it('says nothing at all about values when a batch carries none', () => {
    const step = reviewWithValues({
      estimate: {
        recipients: 1,
        documents: 1,
        preview: [{ email: 'a@co.il', name: 'לקוח א', prefill: {} }],
      },
    })

    expect(step.find('[data-testid="bulk-review-recipient-values"]').exists()).toBe(false)
  })
})

describe('the batch name example', () => {
  /**
   * The placeholder is the one batch the wizard names unprompted, so it reads
   * as a suggestion. It used to be "הצהרות שנתיות 2026", an annual Form 101
   * run — and Formy is not on the Tax Authority's 2026 list of approved
   * electronic Form 101 systems (circular 2026-000058). Mounted with the real
   * messages, so what is asserted is what the owner sees in the field.
   */
  const reviewIn = (locale: 'he' | 'en') =>
    mount(BulkSendReviewStep, {
      props: { mode: 'fill', estimate: { recipients: 0, documents: 0, preview: [] } },
      global: {
        plugins: [createI18n({ legacy: false, locale, messages: { he, en } })],
        stubs: {
          ...stubs,
          UInput: {
            props: ['modelValue', 'size', 'placeholder'],
            template: '<input :value="modelValue" :placeholder="placeholder" />',
          },
        },
      },
    })

  it.each([
    ['he', 'למשל: הצהרות בריאות לסדנת יולי'],
    ['en', 'e.g. July workshop health declarations'],
  ] as const)('offers a neutral example in %s', (locale, expected) => {
    const placeholder = reviewIn(locale).get('[data-testid="bulk-name"]').attributes('placeholder')

    expect(placeholder).toBe(expected)
    expect(placeholder).not.toMatch(/101|שנתי|annual/i)
  })
})

// One row per signer, the owners of an apartment one under the other, and two
// of them sharing a mailbox.
const APARTMENT_SHEET = [
  'דירה,שם,מייל',
  '1,דנה,levi@x.co',
  '1,יוסי,levi@x.co',
  '2,רון,ron@x.co',
  '3,מיכל,m@x.co',
  '3,אבי,a@x.co',
  '3,נועה,n@x.co',
].join('\n')

describe('grouping sheet rows into documents', () => {
  const panel = (grouping: Record<string, unknown> = {}, column: string | null = null) => {
    const read = readImport(APARTMENT_SHEET, [], { groupColumn: column })

    return mountWith(BulkSendImportPanel, {
      modelValue: APARTMENT_SHEET,
      rows: read.rows,
      sheet: read.sheet,
      grouping: { available: true, reason: null, column: read.groupColumn, slots: 2, formSlug: 'lease', ...grouping },
    })
  }

  it('suggests the apartment column, and applies it only when asked', async () => {
    const wrapper = panel()

    expect(wrapper.get('[data-testid="bulk-grouping-suggestion"]').text()).toContain('דירה')
    expect(wrapper.emitted('update:groupColumn')).toBeUndefined()

    await wrapper.get('[data-testid="bulk-grouping-accept"]').trigger('click')

    expect(wrapper.emitted('update:groupColumn')?.[0]).toEqual(['דירה'])
  })

  it('stops suggesting a column the sender turned down', async () => {
    const wrapper = panel()

    await wrapper.get('[data-testid="bulk-grouping-dismiss"]').trigger('click')

    expect(wrapper.find('[data-testid="bulk-grouping-suggestion"]').exists()).toBe(false)
  })

  it('explains, rather than offers, grouping for a form with no signer to fill in', () => {
    const wrapper = panel({ available: false, reason: 'no_slots', slots: 0 })

    expect(wrapper.get('[data-testid="bulk-grouping-select"]').attributes('disabled')).toBeDefined()
    expect(wrapper.text()).toContain('bulk_send.import.grouping.no_slots')
    expect(wrapper.find('[data-testid="bulk-grouping-suggestion"]').exists()).toBe(false)
  })

  it('counts documents and signers once grouped', () => {
    const preview = panel({}, 'דירה').get('[data-testid="bulk-grouping-preview"]').text()

    expect(preview).toContain('preview_documents:{"count":3}')
    expect(preview).toContain('preview_signers:{"count":6}')
  })

  it('names the documents with more signers than the form takes, and where to add a step', () => {
    const overfull = panel({}, 'דירה').get('[data-testid="bulk-grouping-overfull"]').text()

    expect(overfull).toContain('bulk_send.import.grouping.overfull')
    expect(overfull).toContain('"max":2')
    expect(overfull).toContain('bulk_send.step_form.configure_chain')
  })

  it('keeps two signers who share a mailbox as two people', () => {
    const wrapper = panel({}, 'דירה')

    // @ts-expect-error The exposed parse is not typed here.
    expect(wrapper.vm.parsed.recipients).toHaveLength(6)
    expect(wrapper.text()).not.toContain('bulk_send.import.duplicate')
  })

  it('stays out of the way of a batch that fills rather than signs', () => {
    expect(panel({ available: false, reason: 'fill' }).find('[data-testid="bulk-grouping"]').exists()).toBe(false)
  })
})

/**
 * What the server's row check found, document by document.
 *
 * A grouped batch of three apartments: one whose two owners share a mailbox
 * (goes out, with a note), one with a single owner on a two-step form (goes
 * out, the second step skipped), and one with more owners than the form has
 * signing steps (kept back).
 */
const signer = (overrides: Record<string, unknown> = {}) => ({
  order: 1,
  label: null,
  name: null,
  email: null,
  phone: null,
  channel: 'email',
  status: 'will_send',
  action: 'sign',
  mode: 'from_field',
  optional: false,
  fixed: false,
  row: null,
  ...overrides,
})

const rowCheckPreflight = (overrides: Record<string, unknown> = {}) => ({
  grouping: { enabled: true, column_label: 'דירה' },
  summary: { documents: 3, sendable: 2, signers: 6, ready: 1, warning: 1, error: 1, skipped_signers: 1 },
  documents: [
    {
      key: 'd1',
      kind: 'group',
      title: '1',
      group: '1',
      rows: [2, 3],
      status: 'warning',
      error: null,
      dispatched: true,
      prefill: { price: '100' },
      signers: [
        signer({ label: 'בעלים', name: 'דנה', email: 'levi@x.co', row: 2 }),
        signer({ order: 2, label: 'בעלים נוספים', name: 'יוסי', email: 'levi@x.co', optional: true, row: 3 }),
      ],
      issues: [{ code: 'shared_email', severity: 'warning', rows: [2, 3], group: '1', document: 'd1', params: {}, message: 'server words' }],
    },
    {
      key: 'd2',
      kind: 'group',
      title: '2',
      group: '2',
      rows: [4],
      status: 'ready',
      error: null,
      dispatched: true,
      prefill: {},
      signers: [
        signer({ label: 'בעלים', name: 'רון', email: 'ron@x.co', row: 4 }),
        signer({ order: 2, label: 'בעלים נוספים', status: 'skipped', optional: true }),
      ],
      issues: [{ code: 'optional_signer_skipped', severity: 'info', rows: [4], group: '2', document: 'd2', params: { step: 'בעלים נוספים' }, message: '' }],
    },
    {
      key: 'd3',
      kind: 'group',
      title: '3',
      group: '3',
      rows: [5, 6, 7],
      status: 'error',
      error: 'too_many_signers',
      dispatched: false,
      prefill: {},
      signers: [
        signer({ name: 'מיכל', email: 'm@x.co', row: 5 }),
        signer({ order: 2, name: 'אבי', email: 'a@x.co', row: 6 }),
        signer({ order: 3, name: 'נועה', email: 'n@x.co', row: 7 }),
      ],
      issues: [{ code: 'too_many_signers', severity: 'error', rows: [5, 6, 7], group: '3', document: 'd3', params: { count: 3, max: 2, steps: 2, plan_max: 5 }, message: '' }],
    },
  ],
  documents_truncated: false,
  issues: [],
  issue_count: 3,
  issues_truncated: false,
  row_problems: [
    { row: 2, severity: 'warning', issues: [{ code: 'shared_email', params: {} }] },
    { row: 5, severity: 'error', issues: [{ code: 'too_many_signers', params: { count: 3, max: 2, steps: 2, plan_max: 5 } }] },
  ],
  duplicates: [],
  duplicates_truncated: false,
  merged_count: 0,
  invalid_contact_count: 0,
  ...overrides,
})

describe('the row check', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  const check = (props: Record<string, unknown> = {}) =>
    mountWith(BulkSendRowCheck, {
      preflight: rowCheckPreflight(),
      valueColumns: [{ id: 'price', name: 'מחיר' }],
      sourceText: APARTMENT_SHEET,
      formSlug: 'lease',
      ...props,
    })

  const statuses = (wrapper: ReturnType<typeof check>) =>
    wrapper.findAll('[data-status]').map((item) => item.attributes('data-status'))

  it('counts each verdict in words and numbers, not by colour alone', () => {
    const wrapper = check()

    for (const key of ['ready', 'warning', 'error']) {
      const chip = wrapper.get(`[data-testid="bulk-row-check-chip-${key}"]`)

      expect(chip.text()).toContain(`bulk_send.row_check.chip.${key}`)
      expect(chip.text()).toContain('1')
      expect(chip.attributes('aria-pressed')).toBe('false')
    }
  })

  it('narrows to the documents that will not go out, and back again', async () => {
    const wrapper = check()
    const chip = wrapper.get('[data-testid="bulk-row-check-chip-error"]')

    await chip.trigger('click')

    expect(chip.attributes('aria-pressed')).toBe('true')
    expect(statuses(wrapper)).toEqual(['error'])

    await chip.trigger('click')

    expect(statuses(wrapper)).toEqual(['warning', 'ready', 'error'])
  })

  it('names each document by its group, and the rows it was built from', () => {
    const first = check().get('[data-testid="bulk-row-check-document-d1"]').text()

    expect(first).toContain('bulk_send.detail.group_value:{"column":"דירה","value":"1"}')
    expect(first).toContain('bulk_send.row_check.rows_range:{"from":2,"to":3}')
  })

  it('shows the round in order, each person isolated from the text around them', () => {
    const first = check().get('[data-testid="bulk-row-check-document-d1"]')
    const isolated = first.findAll('bdi').map((node) => node.text())

    expect(isolated).toEqual(expect.arrayContaining(['דנה', 'levi@x.co', 'יוסי']))
    expect(first.get('bdi[dir="ltr"]').text()).toBe('levi@x.co')
    // Vue drops a template's leading whitespace, so the suffix carries its own.
    expect(first.text()).toContain('בעלים נוספים\u00a0editor.signing.optional_suffix:')
  })

  it('marks a step nobody was named for as skipped', () => {
    expect(check().get('[data-testid="bulk-row-check-document-d2"]').text())
      .toContain('signing.timeline.detail.skipped')
  })

  it('says what is wrong and where the fix is, for more signers than the form takes', () => {
    const kept = check().get('[data-testid="bulk-row-check-document-d3"]').text()

    expect(kept).toContain('bulk_send.row_check.issue.too_many_signers:')
    expect(kept).toContain('bulk_send.row_check.issue.too_many_signers_hint:{"plan_max":5}')
    expect(kept).toContain('bulk_send.step_form.configure_chain')
  })

  it('names the severity of a note for a screen reader, not only by its icon', () => {
    const note = check().get('[data-testid="bulk-row-check-issue-shared_email"]')

    expect(note.get('.sr-only').text()).toContain('bulk_send.row_check.severity.warning')
  })

  it('uses the server\'s own words for a note it has none for', () => {
    const preflight = rowCheckPreflight()
    preflight.documents[0].issues = [{ code: 'brand_new', severity: 'warning', rows: [2], group: '1', document: 'd1', params: {}, message: 'Server sentence' }]

    expect(check({ preflight }).text()).toContain('Server sentence')
  })

  it('shows the values a document will carry, named by their question', () => {
    const values = check().get('[data-testid="bulk-review-recipient-values"]').text()

    expect(values).toContain('מחיר')
    expect(values).toContain('100')
  })

  it('says so plainly when every document is ready', () => {
    const wrapper = check({
      preflight: rowCheckPreflight({
        summary: { documents: 1, sendable: 1, signers: 1, ready: 1, warning: 0, error: 0, skipped_signers: 0 },
        documents: [rowCheckPreflight().documents[1]],
        row_problems: [],
      }),
    })

    expect(wrapper.find('[data-testid="bulk-row-check-all-ready"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="bulk-row-check-first"]').exists()).toBe(false)
  })

  it('points out once a note about the whole batch, rather than against every document', () => {
    const wrapper = check({
      preflight: rowCheckPreflight({
        issues: [{ code: 'same_address_all_steps', severity: 'info', rows: [], group: null, document: null, params: { slots: 2 }, message: '' }],
      }),
    })

    expect(wrapper.findAll('[data-testid="bulk-row-check-batch-same_address_all_steps"]')).toHaveLength(1)
  })

  it('pages a long batch instead of laying out every document', async () => {
    const documents = Array.from({ length: 30 }, (_, index) => ({
      key: `d${index + 1}`,
      kind: 'row',
      title: `p${index}@x.co`,
      group: null,
      rows: [index + 2],
      status: 'ready',
      error: null,
      dispatched: true,
      prefill: {},
      signers: [signer({ email: `p${index}@x.co`, row: index + 2 })],
      issues: [],
    }))
    const wrapper = check({
      preflight: rowCheckPreflight({
        grouping: { enabled: false, column_label: null },
        summary: { documents: 30, sendable: 30, signers: 30, ready: 30, warning: 0, error: 0, skipped_signers: 0 },
        documents,
        row_problems: [],
      }),
    })

    expect(statuses(wrapper)).toHaveLength(25)

    await wrapper.get('[data-testid="bulk-row-check-more"]').trigger('click')

    expect(statuses(wrapper)).toHaveLength(30)
  })

  it('offers the rows to fix as a file only when there are rows to fix and the import is at hand', () => {
    expect(check().find('[data-testid="bulk-row-check-download"]').exists()).toBe(true)
    expect(check({ sourceText: '' }).find('[data-testid="bulk-row-check-download"]').exists()).toBe(false)
    expect(check({ preflight: rowCheckPreflight({ row_problems: [] }) })
      .find('[data-testid="bulk-row-check-download"]').exists()).toBe(false)
  })

  it('writes those rows, with what is wrong with each, into a file Excel opens as Hebrew', async () => {
    const blobs: Blob[] = []
    const createObjectURL = vi.fn((blob: Blob) => {
      blobs.push(blob)

      return 'blob:rows'
    })
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    await check().get('[data-testid="bulk-row-check-download"]').trigger('click')

    expect(blobs).toHaveLength(1)

    const bytes = await new Promise<Uint8Array>((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer))
      reader.readAsArrayBuffer(blobs[0])
    })

    // The byte-order mark is what makes Excel read the file as UTF-8.
    expect([...bytes.slice(0, 3)]).toEqual([0xEF, 0xBB, 0xBF])

    const lines = new TextDecoder('utf-8').decode(bytes.slice(3)).split('\n')

    expect(lines[0]).toBe('bulk_send.row_check.column_row,bulk_send.row_check.column_problem,דירה,שם,מייל')
    expect(lines[1]).toContain('2,bulk_send.row_check.issue.shared_email,1,דנה,levi@x.co')
    expect(lines[2].startsWith('5,')).toBe(true)
    expect(lines).toHaveLength(3)
  })

  it('takes a keyboard user straight to the first document that will not go out', async () => {
    const wrapper = check()
    document.body.appendChild(wrapper.element)

    await wrapper.get('[data-testid="bulk-row-check-first"]').trigger('click')
    await nextTick()

    expect(document.activeElement?.getAttribute('data-testid')).toBe('bulk-row-check-document-d3')
    wrapper.unmount()
  })
})

describe('the review step, once the rows are checked', () => {
  it('shows the row check in place of the plain list', () => {
    const wrapper = mountWith(BulkSendReviewStep, {
      mode: 'sign',
      estimate: { recipients: 2, preview: [], preflight: rowCheckPreflight() },
      sourceText: APARTMENT_SHEET,
      formSlug: 'lease',
    })

    expect(wrapper.find('[data-testid="bulk-row-check"]').exists()).toBe(true)
    expect(wrapper.find('[data-tour="bulk-review"]').exists()).toBe(true)
  })

  it('counts beside it only what the row check does not list', () => {
    const wrapper = mountWith(BulkSendReviewStep, {
      mode: 'sign',
      estimate: {
        recipients: 2,
        preview: [],
        duplicates_removed: 3,
        invalid_removed: 2,
        preflight: rowCheckPreflight({ merged_count: 1, invalid_contact_count: 0 }),
      },
    })
    const badges = wrapper.findAll('.badge').map((badge) => badge.text())

    expect(badges).toContain('bulk_send.step_review.duplicates_removed:{"count":1}')
    expect(badges.some((badge) => badge.includes('invalid_removed'))).toBe(false)
  })

  it('lets the action bar take the sender to the first document that will not go out', async () => {
    const wrapper = mountWith(BulkSendReviewStep, {
      mode: 'sign',
      estimate: { recipients: 2, preview: [], preflight: rowCheckPreflight() },
      sourceText: APARTMENT_SHEET,
      formSlug: 'lease',
    })
    document.body.appendChild(wrapper.element)

    await (wrapper.vm as unknown as { focusFirstError: () => Promise<void> }).focusFirstError()

    expect(document.activeElement?.getAttribute('data-testid')).toBe('bulk-row-check-document-d3')
    wrapper.unmount()
  })
})

describe('the send button, once the rows are checked', () => {
  const lastStep = (estimate: Record<string, unknown>) =>
    mountWith(BulkSendActionBar, {
      step: 2,
      isLastStep: true,
      mode: 'sign',
      formTitle: '',
      estimate,
      estimating: false,
      canAdvance: true,
      canSend: true,
      sending: false,
      hint: '',
    })

  it('counts documents, and says how many will not go out', () => {
    const wrapper = lastStep({
      recipients: 25,
      total: 25,
      fits: true,
      preflight: { grouping: { enabled: true, column_label: 'דירה' }, summary: { error: 2 } },
    })
    const label = wrapper.get('[data-testid="bulk-send-btn"]').text()

    expect(label).toContain('bulk_send.send_documents:{"count":25}')
    expect(label).toContain('bulk_send.send_rejected:{"count":2}')
    expect(wrapper.text()).toContain('bulk_send.documents_stat')
  })

  it('says nothing about rejections when there are none', () => {
    const label = lastStep({
      recipients: 3,
      total: 3,
      fits: true,
      preflight: { grouping: { enabled: false }, summary: { error: 0 } },
    }).get('[data-testid="bulk-send-btn"]').text()

    expect(label).toContain('bulk_send.send_documents:{"count":3}')
    expect(label).not.toContain('send_rejected')
  })

  const refused = (hintAction: string) =>
    mountWith(BulkSendActionBar, {
      step: 2,
      isLastStep: true,
      mode: 'sign',
      formTitle: '',
      estimate: {
        recipients: 0,
        total: 0,
        fits: true,
        preflight: { grouping: { enabled: true, column_label: 'דירה' }, summary: { error: 2 } },
      },
      estimating: false,
      canAdvance: true,
      canSend: false,
      sending: false,
      hint: 'bulk_send.blocked.none_sendable',
      hintAction,
    })

  it('offers the way to the first problem when the check holds every document back', async () => {
    const wrapper = refused('bulk_send.row_check.first_problem')
    const action = wrapper.get('[data-testid="bulk-bar-hint-action"]')

    expect(wrapper.get('[data-testid="bulk-bar-hint"]').text()).toBe('bulk_send.blocked.none_sendable')
    expect(action.text()).toContain('bulk_send.row_check.first_problem')
    expect(wrapper.get('[data-testid="bulk-send-btn"]').attributes('aria-describedby')).toBe('bulk-bar-hint')

    await action.trigger('click')

    expect(wrapper.emitted('hint-action')).toHaveLength(1)
  })

  it('offers nothing beside a hint with nowhere to go', () => {
    const wrapper = refused('')

    expect(wrapper.find('[data-testid="bulk-bar-hint"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="bulk-bar-hint-action"]').exists()).toBe(false)
  })
})

describe('a grouped batch, after it went out', () => {
  const grouped = {
    id: 9,
    name: 'חתימות בעלים',
    status: 'completed',
    group_by_label: 'דירה',
    total_recipients: 2,
    sent_count: 1,
    failed_count: 0,
    skipped_count: 1,
  }

  const recipients = [
    {
      id: 1,
      email: 'levi@x.co',
      name: 'דנה',
      status: 'sent',
      error: null,
      error_code: null,
      group_key: '1',
      source_rows: [2, 3],
      signers: [{ email: 'levi@x.co', name: 'דנה' }, { email: 'levi@x.co', name: 'יוסי' }],
      chain: [
        { order: 1, label: 'בעלים', name: 'דנה', email: 'levi@x.co', action: 'sign', status: 'done', shared_email: true },
        { order: 2, label: 'בעלים נוספים', name: 'יוסי', email: 'levi@x.co', action: 'sign', status: 'next', shared_email: true },
        { order: 3, label: 'שוכר', name: null, email: null, action: 'sign', status: 'skipped', shared_email: false },
      ],
    },
    {
      id: 2,
      email: 'm@x.co',
      name: 'מיכל',
      status: 'skipped',
      error: 'יש 3 חותמים, והטופס מוגדר לעד 2',
      error_code: 'too_many_signers',
      group_key: '3',
      source_rows: [5, 6, 7],
      signers: [{ email: 'm@x.co', name: 'מיכל' }, { email: 'a@x.co', name: 'אבי' }, { email: 'n@x.co', name: 'נועה' }],
      chain: null,
    },
  ]

  const modal = () => mountWith(BulkSendBatchModal, { modelValue: true, bulkSend: grouped, recipients, loading: false })

  it('shows where each document\'s round stands, signer by signer', () => {
    const chain = modal().findAll('[data-testid="bulk-detail-chain"]')[0].text()

    expect(chain).toContain('bulk_send.detail.chain_status.done')
    expect(chain).toContain('bulk_send.detail.chain_status.next')
    expect(chain).toContain('signing.timeline.detail.skipped')
  })

  it('says when signers share a mailbox', () => {
    expect(modal().findAll('[data-testid="bulk-detail-shared-email"]')).toHaveLength(2)
  })

  it('lists a document the row check kept back as not sent, with its reason', () => {
    const wrapper = modal()

    expect(wrapper.get('[data-testid="bulk-detail-not-sent"]').text())
      .toBe('bulk_send.detail.not_sent:{"reason":"יש 3 חותמים, והטופס מוגדר לעד 2"}')
    expect(wrapper.text()).toContain('bulk_send.detail.group_value:{"column":"דירה","value":"3"}')
    expect(wrapper.text()).toContain('bulk_send.row_check.rows_range:{"from":5,"to":7}')
  })

  it('counts documents rather than people, and the ones not sent apart from failures', () => {
    const text = modal().text()

    expect(text).toContain('bulk_send.documents_stat')
    expect(text).toContain('bulk_send.detail.filter.skipped')
  })

  it('offers nothing to retry for a document that was never sent', () => {
    expect(modal().find('[data-testid="bulk-detail-retry"]').exists()).toBe(false)
  })

  it('says in the history how many documents were not sent', () => {
    const wrapper = mountWith(BulkSendHistory, {
      batches: [{ ...grouped, form: { title: 'הסכם' } }],
      loading: false,
    })

    expect(wrapper.get('[data-testid="bulk-history-not-sent"]').text())
      .toContain('bulk_send.history_not_sent:{"count":1}')
    expect(wrapper.find('[data-testid="bulk-retry-9"]').exists()).toBe(false)
  })
})
