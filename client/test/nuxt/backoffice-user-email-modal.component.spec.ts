// @vitest-environment nuxt
import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { ref } from 'vue'
import he from '../../i18n/lang/he.json'
import UserEmailSendModal from '~/components/backoffice/UserEmailSendModal.vue'

/**
 * The send dialog, mounted for real against the Hebrew locale.
 *
 * This is the one screen in the console that reaches a customer, and almost
 * everything on it is a label chosen at runtime from a server string -- the
 * stage, the scheduler's verdict, every blocker and every warning. A value the
 * copy never named renders as a dotted path, and the operator is asked to
 * approve a real email while reading `...reason.contact_limit`.
 *
 * The payload below carries a blocked template, a warned template and a held
 * schedule so each of those paths is actually rendered.
 */
function translate(key: string, params?: Record<string, unknown>) {
  const resolved = key.split('.').reduce<unknown>((node, segment) => {
    if (node && typeof node === 'object' && segment in (node as Record<string, unknown>)) {
      return (node as Record<string, unknown>)[segment]
    }
    return undefined
  }, he as unknown)

  if (typeof resolved !== 'string') return key

  return resolved.replace(/\{(\w+)\}/g, (_match, name: string) => String(params?.[name] ?? ''))
}

function i18nStub() {
  return { locale: { __v_isRef: true, value: 'he' }, t: translate }
}

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))
vi.stubGlobal('useI18n', i18nStub)

vi.mock('~/composables/query/useBackoffice', () => ({
  useBackofficeUserEmailMutations: () => ({
    preview: { mutateAsync: vi.fn() },
    send: { mutateAsync: vi.fn() },
    setRecoveryPaused: { mutateAsync: vi.fn() },
  }),
}))

vi.mock('@tanstack/vue-query', () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: (options: Record<string, unknown>) => ({ ...options, mutate: vi.fn(), mutateAsync: vi.fn() }),
  useQuery: () => ({ data: ref(null), isPending: ref(false), isFetching: ref(false) }),
}))

const user = { id: 42, name: 'דנה', email: 'dana@example.test' }

const options = {
  user: {
    ...user,
    email_verified_at: null,
    created_at: new Date(Date.now() - 86_400_000).toISOString(),
    last_seen_at: new Date(Date.now() - 3_600_000).toISOString(),
    recovery_paused: false,
    recovery_paused_at: null,
    recovery_paused_reason: null,
  },
  state: {
    stage: 'published_no_responses',
    stage_since: new Date(Date.now() - 172_800_000).toISOString(),
    purpose: 'first_response',
  },
  policy: { enabled: true, owned: true, in_cohort: true, in_window: true, manual_hold_hours: 24 },
  slot: {
    purpose: 'first_response',
    purpose_label: 'קבלת תגובה ראשונה',
    stage: 'published_no_responses',
    stage_label: 'טופס פורסם ללא תגובות',
    ordinal: 2,
    allowance: 2,
    remaining: 1,
    replaces_automatic: true,
    holds_until: new Date(Date.now() + 86_400_000).toISOString(),
  },
  schedule: {
    decision: 'defer',
    reason: 'not_due',
    next_eligible_at: new Date(Date.now() + 3_600_000).toISOString(),
  },
  forms: [{ id: 7, title: 'סקר שביעות רצון' }],
  recommended_template_key: 'lifecycle.recovery-first-response-2',
  templates: [
    {
      key: 'lifecycle.recovery-first-response-2',
      uuid: 'tpl-2',
      name: 'שחזור: טופס בלי תגובות — תזכורת אחרונה',
      subject: 'עדיין אין תגובות',
      category: 'lifecycle',
      trigger_key: 'form.no_responses',
      version: 3,
      requires_form: true,
      group: 'recovery',
      recommended: true,
      blockers: [],
      warnings: ['contact_limit'],
    },
    {
      key: 'transactional.recovery-verify-email-1',
      uuid: 'tpl-v',
      name: 'שחזור: אימות דוא״ל',
      subject: 'אימות הכתובת',
      category: 'transactional',
      trigger_key: 'user.registered',
      version: 1,
      requires_form: false,
      group: 'recovery',
      recommended: false,
      // Cannot be rendered for this person, and the dialog has to say why
      // before the operator picks it rather than after.
      blockers: ['account_ineligible'],
      warnings: [],
    },
  ],
}

const mountModal = (props: Record<string, unknown> = {}) =>
  mount(UserEmailSendModal, {
    props: { open: true, user, options, ...props },
    global: {
      stubs: {
        // UModal teleports its body out of the wrapper's reach; rendering the
        // slots inline keeps the assertions about the real dialog.
        UModal: { template: '<div><slot name="description" /><slot name="body" /><slot name="footer" /></div>' },
        BackofficeTimeAgo: { template: '<span>לפני זמן מה</span>' },
      },
    },
  })

describe('backoffice user email send modal', () => {
  it('renders every runtime label from the locale rather than the lookup path', () => {
    expect(mountModal().text()).not.toMatch(/admin\.backoffice\./)
  })

  it('states the stage and what the scheduler would do without us', () => {
    const text = mountModal().text()

    expect(text).toContain('טופס פורסם ללא תגובות')
    expect(text).toContain('dana@example.test')
    // The held verdict is named, so a manual send is a decision to override
    // something specific rather than to fill a silence.
    expect(text).toContain('עוד לא הגיע הזמן להודעה הבאה')
  })

  it('renders the loading and failure states without leaking a lookup path', () => {
    const loading = mountModal({ options: null, isLoading: true })
    expect(loading.findAll('uskeleton, .h-48').length).toBeGreaterThan(0)
    expect(loading.text()).not.toMatch(/admin\.backoffice\./)

    const failed = mountModal({ options: null, loadError: new Error('nope') })
    expect(failed.find('[data-testid="user-email-load-error"]').exists()).toBe(true)
    expect(failed.text()).not.toMatch(/admin\.backoffice\./)
  })

  it('survives a payload with no templates, forms or schedule', () => {
    const bare = mountModal({
      options: { user: options.user, state: { stage: 'no_form' }, templates: [], forms: [] },
    })

    expect(bare.text()).toContain('טרם יצר טופס')
    expect(bare.text()).not.toMatch(/admin\.backoffice\./)
  })
})
