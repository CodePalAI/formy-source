// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import he from '../../i18n/lang/he.json'

/**
 * The form detail page carries the console's only destructive-adjacent write
 * (clone) and its only two-level flow. These cover the states that turn a
 * support call into an outage: a slug that does not exist spinning forever, a
 * clone fired twice, a clone failure reported as a generic error, and a
 * 200-field form locking the tab on open.
 */
const {
  refs,
  cloneCalls,
  cloneOutcome,
  routeParams,
  routerPush,
  routerReplace,
  alerts,
  attachmentLink,
} = vi.hoisted(() => ({
  // Populated with real Vue refs by the mock factory below: the page derives
  // `isCloning` through a computed, so an inert `{ value }` stand-in would make
  // the double-submit guard untestable.
  refs: {} as Record<string, { value: unknown }>,
  cloneCalls: [] as unknown[],
  cloneOutcome: { resolve: null as ((value: unknown) => void) | null, reject: null as ((reason: unknown) => void) | null },
  routeParams: { slug: 'customer-form' } as Record<string, string>,
  routerPush: vi.fn(() => Promise.resolve()),
  routerReplace: vi.fn(() => Promise.resolve()),
  alerts: { success: [] as string[], error: [] as string[] },
  attachmentLink: vi.fn(),
}))

vi.mock('~/api/backoffice', async (importOriginal) => {
  const original = await importOriginal<typeof import('~/api/backoffice')>()

  return {
    ...original,
    backofficeApi: { ...original.backofficeApi, aiAttachmentLink: attachmentLink },
  }
})

vi.mock('~/composables/query/useBackoffice.js', async () => {
  const { ref } = await import('vue')
  Object.assign(refs, {
    data: ref(null),
    error: ref(null),
    isLoading: ref(false),
    isPending: ref(false),
  })

  return {
    useBackofficeForm: () => ({
      data: refs.data,
      error: refs.error,
      isLoading: refs.isLoading,
      refetch: vi.fn(),
    }),
    useBackofficeCloneForm: () => ({
      isPending: refs.isPending,
      mutateAsync: (payload: unknown) => {
        cloneCalls.push(payload)
        refs.isPending.value = true
        return new Promise((resolve, reject) => {
          cloneOutcome.resolve = (value) => {
            refs.isPending.value = false
            resolve(value)
          }
          cloneOutcome.reject = (reason) => {
            refs.isPending.value = false
            reject(reason)
          }
        })
      },
    }),
  }
})

vi.mock('~/components/open/forms/OpenCompleteForm.vue', () => ({
  default: {
    name: 'OpenCompleteForm',
    props: ['form', 'mode', 'showHiddenFields'],
    template: '<div class="open-complete-form" />',
  },
}))
vi.mock('~/components/backoffice/charts/BackofficeLineChart.vue', () => ({
  default: { name: 'BackofficeLineChart', props: ['labels', 'series', 'ariaLabel'], template: '<div class="line-chart" />' },
}))

mockNuxtImport('useRoute', () => () => ({ params: routeParams, query: {} }))
mockNuxtImport('useRouter', () => () => ({ push: routerPush, replace: routerReplace }))

// Only the keys these tests assert on; anything else falls through as the raw
// key, which is also what `translateEnum` treats as "unknown" and humanizes.
const HE: Record<string, string> = {
  'admin.backoffice.forms.status_public': 'מקבל תגובות',
  'admin.backoffice.forms.status_limit_reached': 'מכסת התגובות מלאה',
  'admin.backoffice.forms.visibility_public': 'ציבורי',
  'admin.backoffice.form_view.usage_never': 'אין תגובות',
  'admin.backoffice.form_view.ai_prompts_title': 'היסטוריית הנחיות AI',
  'admin.backoffice.form_view.ai_prompts_status_completed': he.admin.backoffice.form_view.ai_prompts_status_completed,
  'admin.backoffice.form_view.ai_prompts_execution_counts': he.admin.backoffice.form_view.ai_prompts_execution_counts,
  // The provenance vocabulary is asserted against the shipped bundle rather
  // than a copy, so a reworded verdict cannot drift past these tests.
  ...Object.fromEntries((
    [
      'origin_none', 'origin_unproven', 'origin_confirmed', 'origin_assisted',
      'ai_verdict_none', 'ai_verdict_unproven', 'ai_verdict_confirmed', 'ai_verdict_assisted',
      'ai_grade_linked', 'ai_grade_matched', 'ai_grade_possible', 'ai_grade_targeted',
      'fields_flag_hidden', 'fields_flag_logic', 'fields_flag_required',
      'ai_attachment_open_label', 'ai_attachment_open_failed', 'ai_attachment_not_retained',
      'ai_import_questions', 'ai_import_pages', 'ai_import_over_limit',
    ] as const
  ).map((key) => [`admin.backoffice.form_view.${key}`, he.admin.backoffice.form_view[key]])),
}

function i18nStub() {
  return {
    locale: { __v_isRef: true, value: 'he' },
    t: (key: string, params?: Record<string, unknown>) => {
      if (key === 'admin.backoffice.form_view.not_found_body') return `אין טופס עם המזהה ${params?.slug}.`
      if (key === 'admin.backoffice.form_view.preview_large_body') return `בטופס הזה ${params?.count} בלוקים.`
      if (key === 'admin.backoffice.forms.status_hint_limit') return `${params?.count} מתוך ${params?.max} תגובות`
      return HE[key]?.replace(/\{(\w+)\}/g, (_match, name) => String(params?.[name] ?? '')) ?? key
    },
  }
}

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))
vi.stubGlobal('useI18n', i18nStub)

mockNuxtImport('useCurrentWorkspace', () => () => ({ currentId: { __v_isRef: true, value: 9 } }))
mockNuxtImport('useAlert', () => () => ({
  success: (message: string) => alerts.success.push(message),
  error: (message: string) => alerts.error.push(message),
  warning: () => {},
  // A toast cannot trap focus or close on Escape, so the page must not use one
  // to gate a write.
  confirm: () => {
    throw new Error('the clone confirmation must be a focus-trapping dialog, not a toast')
  },
}))

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import FormDetailPage from '../../pages/admin/forms/[slug].vue'

const globalStubs = {
  NuxtLink: { props: ['to'], template: '<a :href="to" v-bind="$attrs"><slot /></a>' },
  UBadge: { template: '<span class="badge" v-bind="$attrs"><slot /></span>' },
  UButton: {
    props: ['disabled', 'loading'],
    emits: ['click'],
    template: '<button type="button" :disabled="disabled || loading" v-bind="$attrs" @click="$emit(\'click\')"><slot /></button>',
  },
  UCard: { template: '<div class="card" v-bind="$attrs"><slot name="header" /><slot /></div>' },
  UAlert: { props: ['title', 'description', 'actions'], template: '<div class="alert" v-bind="$attrs">{{ title }} {{ description }}</div>' },
  USkeleton: { template: '<div class="skeleton" />' },
  UIcon: { template: '<i />' },
  UInput: {
    // `size`/`icon` are consumed as props so the stub does not forward them to
    // the bare <input>, where `size="sm"` is an invalid DOM value.
    props: ['modelValue', 'size', 'icon', 'placeholder'],
    emits: ['update:modelValue'],
    template: '<input v-bind="$attrs" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)">',
  },
  UDropdownMenu: { props: ['items'], template: '<div class="dropdown"><slot /></div>' },
  ClientOnly: { template: '<div><slot /></div>' },
  BackofficeStatCard: {
    props: ['label', 'value', 'hint'],
    template: '<div class="stat-card"><span class="stat-label">{{ label }}</span><span class="stat-value">{{ value }}</span><span class="stat-hint">{{ hint }}</span></div>',
  },
  // Renders its slots so the dialog contents are assertable (the real modal
  // teleports out of the wrapper) and emits `after:leave` on close, which is
  // where the page restores focus.
  UModal: {
    props: ['open', 'dismissible', 'title'],
    emits: ['after:leave'],
    // A real dialog moves focus into itself on open, so closing it leaves the
    // document focus on <body> unless the page restores it.
    updated() {
      if (this.open) (this.$el?.querySelector?.('button') as HTMLElement | null)?.focus()
    },
    watch: {
      open(next: boolean, previous: boolean) {
        if (previous && !next) this.$nextTick(() => this.$emit('after:leave'))
      },
    },
    template: '<div v-if="open" class="modal" role="dialog"><slot name="body" /><slot name="footer" /></div>',
  },
}

function payload(overrides: Record<string, unknown> = {}) {
  return {
    id: 5,
    slug: 'customer-form',
    title: 'טופס לקוח',
    visibility: 'public',
    deleted_at: null,
    created_at: '2026-06-01T09:00:00+03:00',
    updated_at: '2026-07-01T09:00:00+03:00',
    properties: [{ id: 'a', name: 'Name', type: 'text' }],
    admin: {
      usage: {
        views: 0,
        submissions: 0,
        completion_rate: 0,
        last_submission_at: null,
        window_days: 30,
        window: { views: 0, submissions: 0 },
        series: [{ date: '2026-07-01', views: 0, submissions: 0 }],
      },
      state: {
        effective: 'public',
        visibility: 'public',
        deleted_at: null,
        closes_at: null,
        closed_by_date: false,
        max_submissions_count: null,
        limit_reached: false,
        has_password: false,
        use_captcha: false,
        captcha_provider: null,
        can_be_indexed: true,
        editable_submissions: false,
        custom_domain: null,
      },
      ownership: {
        workspace: { id: 1, name: 'Acme' },
        creator: { id: 2, name: 'דנה', email: 'dana@example.test' },
      },
      structure: { blocks: 1, fields: 1, required_fields: 0, pages: 1 },
      fields: [{ index: 0, id: 'a', name: 'Name', type: 'text', input: true, required: false, hidden: false, disabled: false, has_logic: false }],
      ai: { total: 0, items: [], candidates: [], counts: { linked: 0, matched: 0, possible: 0 }, lead_window_hours: 1, verdict: 'none' },
      lineage: { copied_from: null, copies: [], copies_total: 0 },
      edits: { total: 0, items: [] },
    },
    ...overrides,
  }
}

async function mountPage(attachTo?: HTMLElement) {
  const wrapper = mount(FormDetailPage, { attachTo, global: { stubs: globalStubs } })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  refs.data.value = null
  refs.error.value = null
  refs.isLoading.value = false
  refs.isPending.value = false
  cloneCalls.length = 0
  cloneOutcome.resolve = null
  cloneOutcome.reject = null
  alerts.success.length = 0
  alerts.error.length = 0
  routerPush.mockClear()
  routerReplace.mockClear()
  routeParams.slug = 'customer-form'
})

describe('form detail error states', () => {
  it('ends the search with a real not-found state instead of a spinner', async () => {
    routeParams.slug = 'no-such-form'
    refs.error.value = { status: 404, data: { reason: 'form_missing', message: 'הטופס לא נמצא.' } }

    const wrapper = await mountPage()

    expect(wrapper.find('[data-testid="form-not-found"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('אין טופס עם המזהה no-such-form.')
    expect(wrapper.find('.skeleton').exists()).toBe(false)
    // There is nothing to clone, so the action must not be offered.
    expect(wrapper.find('[data-testid="clone-open"]').exists()).toBe(false)
  })

  it('distinguishes a form whose workspace was deleted from a missing form', async () => {
    refs.error.value = {
      status: 404,
      data: {
        reason: 'workspace_missing',
        message: 'הטופס לא נמצא.',
        admin: { id: 8, slug: 'orphan-form', title: 'יתום', workspace_id: 44, creator_id: 3 },
      },
    }

    const wrapper = await mountPage()

    expect(wrapper.find('[data-testid="form-orphaned"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="form-not-found"]').exists()).toBe(false)
    // The identifiers survive, so the operator can still chase the record.
    expect(wrapper.text()).toContain('orphan-form')
    expect(wrapper.text()).toContain('#44')
  })

  it('offers a retry on a server error rather than a dead end', async () => {
    refs.error.value = { status: 500, data: { message: 'שגיאת שרת' } }

    const wrapper = await mountPage()

    const alert = wrapper.get('.alert')
    expect(alert.text()).toContain('שגיאת שרת')
    expect(wrapper.find('[data-testid="form-not-found"]').exists()).toBe(false)
  })
})

describe('form detail operator summary', () => {
  it('reads zero usage as a real zero, not an empty panel', async () => {
    refs.data.value = payload()

    const wrapper = await mountPage()

    expect(wrapper.get('[data-testid="usage-metric-views"]').text()).toBe('0')
    expect(wrapper.get('[data-testid="usage-metric-submissions"]').text()).toBe('0')
    expect(wrapper.get('[data-testid="usage-metric-completion"]').text()).toBe('0%')
    expect(wrapper.get('[data-testid="usage-metric-last"]').text()).toBe('אין תגובות')
  })

  it('states the effective lifecycle state and the setting that caused it', async () => {
    const data = payload()
    Object.assign((data.admin as Record<string, Record<string, unknown>>).state, {
      effective: 'limit_reached',
      max_submissions_count: 2,
      limit_reached: true,
    })
    ;(data.admin as Record<string, Record<string, unknown>>).usage.submissions = 2
    refs.data.value = data

    const wrapper = await mountPage()

    expect(wrapper.get('[data-testid="detail-status"]').text()).toBe('מכסת התגובות מלאה')
    expect(wrapper.text()).toContain('2 מתוך 2 תגובות')
  })

  it('keeps the preview out of the way for a form with hundreds of blocks', async () => {
    const data = payload()
    ;(data.admin as Record<string, Record<string, unknown>>).structure = {
      blocks: 220, fields: 210, required_fields: 40, pages: 9,
    }
    refs.data.value = data

    const wrapper = await mountPage()

    expect(wrapper.find('.open-complete-form').exists()).toBe(false)
    expect(wrapper.text()).toContain('בטופס הזה 220 בלוקים.')

    await wrapper.get('[data-testid="preview-load"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('.open-complete-form').exists()).toBe(true)
  })

  it('renders the preview immediately for a small form', async () => {
    refs.data.value = payload()

    const wrapper = await mountPage()

    expect(wrapper.find('[data-testid="preview-load"]').exists()).toBe(false)
    expect(wrapper.find('.open-complete-form').exists()).toBe(true)
    expect(wrapper.getComponent({ name: 'OpenCompleteForm' }).props()).toMatchObject({
      mode: 'read_only',
      showHiddenFields: false,
    })
  })

  it('shows the prompts used to create and change the form', async () => {
    const data = payload()
    ;(data.admin as Record<string, unknown>).ai = {
      total: 2,
      counts: { linked: 1, matched: 1, possible: 0 },
      candidates: [],
      lead_window_hours: 1,
      verdict: 'confirmed',
      items: [
        {
          id: 22,
          grade: 'linked',
          shared_block_ids: 0,
          prompt: `הוסיפו שדה טלפון חובה ${'עם הסבר ברור '.repeat(30)}`,
          type: 'form_chat',
          status: 'completed',
          assistant: {
            summary: 'הוספתי שדה טלפון חובה.',
            answer: 'השדה כולל הסבר קצר למילוי.',
            limitations: [],
          },
          execution: { contract_version: 1, status: 'partial', counts: { applied: 1, no_change: 0, rejected: 1 }, reason_codes: ['invalid_form'], persistence: 'not_observed' },
          created_at: '2026-07-02T09:00:00+03:00',
          actor: { id: 2, name: 'דנה', email: 'dana@example.test' },
        },
        {
          id: 11,
          grade: 'matched',
          shared_block_ids: 4,
          prompt: 'צרו טופס יצירת קשר',
          type: 'form',
          status: 'completed',
          created_at: '2026-06-01T09:00:00+03:00',
          actor: { id: 2, name: 'דנה', email: 'dana@example.test' },
        },
      ],
    }
    refs.data.value = data

    const wrapper = await mountPage()

    const history = wrapper.get('[data-testid="ai-prompt-history"]')
    expect(history.text()).toContain('הוסיפו שדה טלפון חובה')
    expect(history.text()).toContain('צרו טופס יצירת קשר')
    expect(history.text()).toContain('dana@example.test')
    expect(history.text()).toContain('הוספתי שדה טלפון חובה.')
    expect(history.text()).toContain('השדה כולל הסבר קצר למילוי.')
    expect(history.findAll('[data-testid="ai-prompt-text"]')).toHaveLength(2)
    expect(wrapper.get('[data-testid="ai-prompt-execution-22"]').text()).toContain('פעולות שהוכנו: 1')
    expect(wrapper.get('[data-testid="ai-prompt-execution-22"]').text()).toContain('לא אישור החלה או שמירה')
    expect(wrapper.find('[data-testid="ai-prompt-execution-11"]').exists()).toBe(false)

    expect(wrapper.find('[data-testid="ai-prompt-toggle-22"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="ai-prompt-22"] [data-testid="ai-prompt-text"]').classes()).not.toContain('line-clamp-4')
  })

  it('downloads the file the owner sent, through a link rather than a popup a blocker would stop', async () => {
    const data = payload()
    ;(data.admin as Record<string, unknown>).ai = {
      total: 1,
      counts: { linked: 1, matched: 0, possible: 0 },
      candidates: [],
      lead_window_hours: 1,
      verdict: 'confirmed',
      items: [
        {
          id: 41,
          grade: 'linked',
          shared_block_ids: 0,
          prompt: 'תבנה את הטופס מהקובץ',
          type: 'form_chat',
          status: 'completed',
          attachments: [
            { id: 'a1', name: 'intake.pdf', mime_type: 'application/pdf', size: 2048, available: true, expires_at: '2026-08-01T09:00:00+03:00' },
            { id: 'a2', name: 'old.pdf', mime_type: 'application/pdf', size: 10, available: false, expires_at: null },
          ],
          created_at: '2026-07-02T09:00:00+03:00',
          actor: { id: 2, name: 'דנה', email: 'dana@example.test' },
        },
      ],
    }
    refs.data.value = data
    attachmentLink.mockResolvedValue({ url: 'https://formy.test/signed/intake.pdf', name: 'intake.pdf' })
    const clicked: string[] = []
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push(this.href)
    })
    const popup = vi.spyOn(window, 'open')

    const wrapper = await mountPage()
    const history = wrapper.get('[data-testid="ai-prompt-history"]')
    expect(history.text()).toContain('intake.pdf')
    expect(history.text()).toContain('הקובץ לא נשמר')

    await history.get('button[aria-label="הורדת intake.pdf"]').trigger('click')
    await flushPromises()

    expect(attachmentLink).toHaveBeenCalledWith(41, 'a1')
    expect(clicked).toEqual(['https://formy.test/signed/intake.pdf'])
    expect(popup).not.toHaveBeenCalled()

    attachmentLink.mockRejectedValue(new Error('gone'))
    await history.get('button[aria-label="הורדת intake.pdf"]').trigger('click')
    await flushPromises()
    expect(alerts.error).toContain('לא הצלחנו להוריד את הקובץ.')

    click.mockRestore()
    popup.mockRestore()
  })

  /** "It only gave me the first page" is checked against what the reader covered. */
  it('shows what a document import read and how many questions it added', async () => {
    const data = payload()
    ;(data.admin as Record<string, unknown>).ai = {
      total: 1,
      counts: { linked: 1, matched: 0, possible: 0 },
      candidates: [],
      lead_window_hours: 1,
      verdict: 'confirmed',
      items: [
        {
          id: 31,
          grade: 'linked',
          shared_block_ids: 0,
          prompt: 'תבנה את הטופס מהקובץ',
          type: 'form_chat',
          status: 'completed',
          assistant: { summary: 'העתקתי את הטופס.', answer: null, limitations: [] },
          import: { questions: 42, fields: 42, limit: 30, over_limit: true, pages_read: 5, pages_total: 6 },
          created_at: '2026-07-02T09:00:00+03:00',
          actor: { id: 2, name: 'דנה', email: 'dana@example.test' },
        },
      ],
    }
    refs.data.value = data

    const wrapper = await mountPage()

    expect(wrapper.get('[data-testid="ai-import-questions-31"]').text()).toBe('יובאו 42 שאלות מהקובץ')
    expect(wrapper.get('[data-testid="ai-import-pages-31"]').text()).toBe('נקראו 5 מתוך 6 עמודים')
    expect(wrapper.get('[data-testid="ai-import-over-limit-31"]').text()).toBe('42 שדות, מעל תקרת המסלול (30)')
  })

  /**
   * The reason this page was rebuilt: an empty history used to read as "built
   * by hand", when it only ever meant "no link was recorded".
   */
  it('separates a form with no AI on record from one whose origin is merely unproven', async () => {
    refs.data.value = payload()

    const none = await mountPage()

    expect(none.get('[data-testid="detail-origin"]').text()).toContain(he.admin.backoffice.form_view.origin_none)
    expect(none.get('[data-testid="ai-verdict"]').text()).toContain(he.admin.backoffice.form_view.ai_verdict_none)
    expect(none.find('[data-testid="ai-candidates"]').exists()).toBe(false)

    const data = payload()
    ;(data.admin as Record<string, unknown>).ai = {
      total: 0,
      counts: { linked: 0, matched: 0, possible: 1 },
      lead_window_hours: 1,
      verdict: 'unproven',
      items: [],
      candidates: [{
        id: 91,
        grade: 'possible',
        shared_block_ids: 0,
        prompt: 'בנו טופס הזמנת רכש',
        type: 'form',
        status: 'completed',
        created_at: '2026-06-01T08:30:00+03:00',
        actor: { id: 2, name: 'דנה', email: 'dana@example.test' },
      }],
    }
    refs.data.value = data

    const unproven = await mountPage()

    expect(unproven.get('[data-testid="detail-origin"]').text()).toContain(he.admin.backoffice.form_view.origin_unproven)
    expect(unproven.get('[data-testid="ai-verdict"]').text()).toContain(he.admin.backoffice.form_view.ai_verdict_unproven)
    expect(unproven.get('[data-testid="form-section-link-ai"]').text()).toContain('0')
    expect(unproven.get('[data-testid="form-section-link-ai"]').text()).toContain('admin.backoffice.form_view.ai_leads_count')

    // A lead must not be readable as history, so it starts collapsed and
    // carries its own grade once opened.
    expect(unproven.find('[data-testid="ai-prompt-91"]').exists()).toBe(false)
    await unproven.get('[data-testid="ai-candidates-toggle"]').trigger('click')

    expect(unproven.get('[data-testid="ai-prompt-91"]').text()).toContain('בנו טופס הזמנת רכש')
    expect(unproven.get('[data-testid="ai-grade-91"]').text()).toContain(he.admin.backoffice.form_view.ai_grade_possible)
  })

  /**
   * A request proven to have run against this form, none of whose output is
   * here: a failed generation, a chat turn that changed nothing, or work since
   * deleted. It is neither "built with AI" nor "cannot be determined", and
   * reporting it as either would be the specific inaccuracy this page exists to
   * remove — so it gets its own chip, its own verdict and its own grade.
   */
  it('separates a request aimed at this form from one whose output is still in it', async () => {
    const data = payload()
    ;(data.admin as Record<string, unknown>).ai = {
      total: 1,
      counts: { linked: 0, matched: 0, targeted: 1, possible: 0 },
      lead_window_hours: 1,
      verdict: 'assisted',
      items: [{
        id: 77,
        grade: 'targeted',
        shared_block_ids: 3,
        prompt: 'הוסיפו שדה תקציב',
        type: 'fields',
        status: 'failed',
        created_at: '2026-06-01T08:30:00+03:00',
        actor: { id: 2, name: 'דנה', email: 'dana@example.test' },
      }],
      candidates: [],
    }
    refs.data.value = data

    const assisted = await mountPage()

    expect(assisted.get('[data-testid="detail-origin"]').text()).toContain(he.admin.backoffice.form_view.origin_assisted)
    expect(assisted.get('[data-testid="detail-origin"]').text()).not.toContain(he.admin.backoffice.form_view.origin_confirmed)

    const verdict = assisted.get('[data-testid="ai-verdict"]').text()
    expect(verdict).toContain(he.admin.backoffice.form_view.ai_verdict_assisted)
    expect(verdict).not.toContain(he.admin.backoffice.form_view.ai_verdict_confirmed)

    expect(assisted.get('[data-testid="ai-grade-77"]').text()).toContain(he.admin.backoffice.form_view.ai_grade_targeted)
    expect(assisted.get('[data-testid="ai-grade-77"]').text()).not.toContain(he.admin.backoffice.form_view.ai_grade_matched)
  })

  it('names the form a copy came from, so inherited wording is not read as original', async () => {
    const data = payload()
    ;(data.admin as Record<string, unknown>).lineage = {
      copied_from: { id: 3, slug: 'source-form', title: 'טופס מקור', deleted: false, ai_completions: 2 },
      copies: [],
      copies_total: 0,
    }
    refs.data.value = data

    const wrapper = await mountPage()

    const parent = wrapper.get('[data-testid="ai-lineage-parent"]')
    expect(parent.text()).toContain('טופס מקור')
    expect(parent.get('a').attributes('href')).toBe('/admin/forms/source-form')
  })

  it('lets an operator find one field by name without reading the preview', async () => {
    const data = payload()
    ;(data.admin as Record<string, unknown>).fields = [
      { index: 0, id: 'a1', name: 'שם מלא', type: 'text', input: true, required: true, hidden: false, disabled: false, has_logic: false },
      { index: 1, id: 'b2', name: 'email_2', type: 'email', input: true, required: false, hidden: true, disabled: false, has_logic: true },
      { index: 2, id: 'c3', name: 'כותרת', type: 'nf-text', input: false, required: false, hidden: false, disabled: false, has_logic: false },
    ]
    refs.data.value = data

    const wrapper = await mountPage()

    expect(wrapper.findAll('[data-testid^="field-row-"]')).toHaveLength(3)

    await wrapper.get('[data-testid="field-inventory-search"]').setValue('email_2')

    const rows = wrapper.findAll('[data-testid^="field-row-"]')
    expect(rows).toHaveLength(1)
    // The two flags that answer "why is this column empty in the export".
    expect(rows[0].text()).toContain(he.admin.backoffice.form_view.fields_flag_hidden)
    expect(rows[0].text()).toContain(he.admin.backoffice.form_view.fields_flag_logic)

    await wrapper.get('[data-testid="field-filter-required"]').trigger('click')

    expect(wrapper.find('[data-testid="field-inventory-empty"]').exists()).toBe(true)
  })

  it('keeps every investigation section mounted and preserves deep links', async () => {
    refs.data.value = payload()

    const wrapper = await mountPage()
    await wrapper.get('[data-testid="form-section-link-ai"]').trigger('click')
    await flushPromises()

    expect(routerReplace).toHaveBeenCalledWith({ query: { tab: 'ai' } })
    expect(wrapper.get('[data-testid="form-section-link-ai"]').attributes('aria-current')).toBe('location')
    expect(['overview', 'ai', 'structure', 'integrations', 'preview'].every(id =>
      wrapper.find(`[data-testid="form-section-${id}"]`).exists(),
    )).toBe(true)
    expect(wrapper.find('[data-testid="field-inventory-search"]').exists()).toBe(true)
    expect(wrapper.find('.open-complete-form').exists()).toBe(true)

    await wrapper.get('[data-testid="form-section-link-overview"]').trigger('click')
    await flushPromises()
    expect(routerReplace).toHaveBeenLastCalledWith({ query: { tab: undefined } })
  })
})

describe('form detail clone', () => {
  it('confirms in a dialog that names the form before writing anything', async () => {
    refs.data.value = payload()

    const wrapper = await mountPage()

    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    await wrapper.get('[data-testid="clone-open"]').trigger('click')

    const dialog = wrapper.get('[role="dialog"]')
    expect(dialog.text()).toContain('טופס לקוח')
    expect(dialog.text()).toContain('customer-form')
    // What the copy will not inherit is stated up front, not discovered later.
    expect(dialog.text()).toContain('admin.backoffice.form_view.clone_modal_drops_submissions')
    expect(dialog.text()).toContain('admin.backoffice.form_view.clone_modal_drops_secrets')
    expect(cloneCalls).toHaveLength(0)
  })

  it('cannot be fired twice by an impatient double click', async () => {
    refs.data.value = payload()

    const wrapper = await mountPage()
    await wrapper.get('[data-testid="clone-open"]').trigger('click')

    const confirm = wrapper.get('[data-testid="clone-confirm"]')
    await confirm.trigger('click')
    await flushPromises()
    await confirm.trigger('click')
    await confirm.trigger('click')

    expect(cloneCalls).toHaveLength(1)
    expect(confirm.attributes('disabled')).toBeDefined()
  })

  it('reports the reason a clone was refused inside the dialog', async () => {
    refs.data.value = payload()

    const wrapper = await mountPage()
    await wrapper.get('[data-testid="clone-open"]').trigger('click')
    await wrapper.get('[data-testid="clone-confirm"]').trigger('click')

    cloneOutcome.reject?.({ data: { message: 'אפשר לשכפל טופס רק לסביבת עבודה שיש לכם בה הרשאת כתיבה.' } })
    await flushPromises()

    // Still open, still showing the reason: a toast would have vanished before
    // the operator worked out what to do next.
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="clone-error"]').text()).toContain('הרשאת כתיבה')
    expect(wrapper.get('[data-testid="clone-confirm"]').attributes('disabled')).toBeUndefined()
  })

  it('puts focus back on the trigger when the dialog closes', async () => {
    // Nuxt UI's Modal cancels Reka's own close-auto-focus, so without an
    // explicit restore a keyboard user is dropped on <body>.
    refs.data.value = payload()

    const host = document.createElement('div')
    document.body.appendChild(host)
    const wrapper = await mountPage(host)

    const trigger = wrapper.get('[data-testid="clone-open"]').element as HTMLButtonElement
    trigger.focus()
    await wrapper.get('[data-testid="clone-open"]').trigger('click')
    expect(wrapper.find('[role="dialog"]').exists()).toBe(true)

    // Escape / cancel both land here: the page closes the modal itself.
    await wrapper.get('[data-testid="clone-cancel"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(document.activeElement).toBe(trigger)

    wrapper.unmount()
    host.remove()
  })

  it('makes the new copy reachable after a successful clone', async () => {
    refs.data.value = payload()

    const wrapper = await mountPage()
    await wrapper.get('[data-testid="clone-open"]').trigger('click')
    await wrapper.get('[data-testid="clone-confirm"]').trigger('click')

    expect(cloneCalls[0]).toEqual({ slug: 'customer-form', workspaceId: 9 })

    cloneOutcome.resolve?.({
      message: 'נוצר עותק',
      new_form: { id: 99, slug: 'copy-of-customer-form', title: '[עותק אדמין] טופס לקוח' },
    })
    await flushPromises()

    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
    expect(alerts.success).toContain('נוצר עותק')
    // The copy does not vanish with the toast: it stays linked on the page.
    expect(wrapper.get('[data-testid="clone-result"]').text()).toContain('[עותק אדמין] טופס לקוח')
  })
})
