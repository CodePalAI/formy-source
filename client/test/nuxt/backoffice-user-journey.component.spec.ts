// @vitest-environment nuxt
import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import he from '../../i18n/lang/he.json'
import UserJourney from '~/components/backoffice/emails/UserJourney.vue'

/**
 * The journey panel, mounted against the real Hebrew locale.
 *
 * Every label in this component is looked up dynamically -- the stage, the
 * decision, the reason, the milestone all arrive as strings from the API and
 * are concatenated into a translation path. A value the server can produce but
 * the locale never named does not throw and does not fail a logic test: it
 * renders the path itself, so an operator reading why an email was withheld is
 * shown `admin.backoffice.user_email.reason.send_window` instead of a reason.
 *
 * So the payload below deliberately carries one of each shape, and the
 * assertion is that no translation path survives into the output.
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

const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString()

const message = {
  id: 9001,
  uuid: 'msg-uuid',
  subject: 'הטופס שלך כמעט מוכן',
  template_key: 'lifecycle.recovery-create-form-1',
  category: 'lifecycle',
  status: 'delivered',
  to_email: 'dana@example.test',
  error: null,
  suppression_reason: null,
  open_count: 1,
  click_count: 0,
  queued_at: at(120),
  sent_at: at(119),
  delivered_at: at(118),
  first_opened_at: at(100),
}

/**
 * One entry of every kind the server can send, including the two the timeline
 * treats specially: a collapsed verdict with a span, and the uncertain handoff
 * that is the only row asking for a human.
 */
const journey = {
  user: {
    id: 42,
    name: 'דנה',
    email: 'dana@example.test',
    created_at: at(4000),
    recovery_paused_at: null,
    recovery_paused_reason: null,
  },
  state: { stage: 'published_no_responses', purpose: 'first_response' },
  milestones: {
    registered_at: at(4000),
    verified_at: at(3900),
    first_form_at: at(3000),
    first_form_title: 'סקר שביעות רצון',
    first_published_at: at(2900),
    first_published_title: 'סקר שביעות רצון',
    first_response_at: null,
  },
  next: {
    purpose: 'first_response',
    decision: 'defer',
    reason: 'not_due',
    next_eligible_at: at(-60),
    eligible_at: at(-60),
    remaining_allowance: 1,
    ordinal: 2,
    template_key: 'lifecycle.recovery-first-response-2',
    manual_hold_until: null,
  },
  enrolment: { status: 'eligible', enrolled: true },
  counts: { decisions: 6, messages: 1, decision_history_available: true },
  truncated: false,
  timeline: [
    {
      kind: 'decision',
      id: 'decision:6',
      decision: 'attention',
      reason: 'handoff_uncertain',
      channel: 'automatic',
      purpose: 'first_response',
      stage: 'published_no_responses',
      ordinal: 1,
      actor: null,
      automation: { id: 3, key: 'recovery.first-response', name: 'שחזור: תגובה ראשונה' },
      message,
      next_eligible_at: null,
      occurred_at: at(60),
      last_occurred_at: null,
      repeat_count: 1,
      context: {},
      policy_version: 1,
    },
    {
      kind: 'decision',
      id: 'decision:5',
      decision: 'defer',
      reason: 'user_active',
      channel: 'automatic',
      purpose: 'first_response',
      stage: 'published_no_responses',
      ordinal: 1,
      actor: null,
      automation: null,
      message: null,
      next_eligible_at: at(-30),
      occurred_at: at(200),
      last_occurred_at: at(70),
      repeat_count: 47,
      context: {},
      policy_version: 1,
    },
    {
      kind: 'decision',
      id: 'decision:4',
      decision: 'skip',
      reason: 'send_window',
      channel: 'automatic',
      purpose: 'first_response',
      stage: 'published_no_responses',
      ordinal: 1,
      actor: null,
      automation: null,
      message: null,
      next_eligible_at: null,
      occurred_at: at(300),
      last_occurred_at: null,
      repeat_count: 1,
      context: {},
      policy_version: 1,
    },
    {
      kind: 'decision',
      id: 'decision:3',
      decision: 'send',
      reason: null,
      channel: 'manual',
      purpose: 'first_response',
      stage: 'published_no_responses',
      ordinal: 1,
      actor: { id: 7, name: 'תומר' },
      automation: null,
      message,
      next_eligible_at: null,
      occurred_at: at(400),
      last_occurred_at: null,
      repeat_count: 1,
      context: {},
      policy_version: 1,
    },
    {
      kind: 'decision',
      id: 'decision:2',
      decision: 'exit',
      reason: 'stage_advanced',
      channel: 'automatic',
      purpose: 'create_form',
      stage: 'no_form',
      ordinal: 1,
      actor: null,
      automation: null,
      message: null,
      next_eligible_at: null,
      occurred_at: at(2900),
      last_occurred_at: null,
      repeat_count: 1,
      context: {},
      policy_version: 1,
    },
    { kind: 'message', id: 'message:9001', occurred_at: at(119), message },
    { kind: 'milestone', id: 'milestone:first_published', milestone: 'first_published', subject: 'סקר שביעות רצון', occurred_at: at(2900) },
    { kind: 'milestone', id: 'milestone:registered', milestone: 'registered', subject: null, occurred_at: at(4000) },
  ],
}

const mountJourney = (props: Record<string, unknown> = {}) =>
  mount(UserJourney, {
    props: { journey, ...props },
    global: {
      stubs: {
        BackofficeTimeAgo: { template: '<span>לפני זמן מה</span>' },
        // Rendered as a real button so the waits toggle can actually be
        // clicked; the design-system wrapper does not resolve to one here.
        UButton: { template: '<button><slot /></button>' },
      },
    },
  })

describe('backoffice user journey', () => {
  it('renders every dynamic label from the locale rather than the lookup path', async () => {
    const wrapper = mountJourney()

    // Waits are folded away by default, so reveal them: the reasons hidden
    // behind that toggle are exactly the ones an operator opens this for.
    const toggle = wrapper.findAll('button').find(button => button.text().includes('המתנ'))
    await toggle?.trigger('click')

    expect(wrapper.text()).not.toMatch(/admin\.backoffice\./)
  })

  it('names the stage and the person, and stays quiet about ordinary enrolment', () => {
    const text = mountJourney().text()

    expect(text).toContain('טופס פורסם ללא תגובות')
    expect(text).toContain('dana@example.test')
    // An enrolled account is the normal case and gets no badge; labelling it
    // would put a chip on every row and teach the eye to ignore the one that
    // matters.
    expect(text).not.toContain('משתתף')
  })

  it('badges an account that is not enrolled, and says which kind', () => {
    const text = mountJourney({
      journey: { ...journey, enrolment: { status: 'paused', enrolled: false } },
    }).text()

    expect(text).toContain('מושהה ידנית')
  })

  it('does not crash when the server sends no next action', () => {
    const wrapper = mountJourney({ journey: { ...journey, next: null } })

    expect(wrapper.text()).toContain('טופס פורסם ללא תגובות')
    expect(wrapper.text()).not.toMatch(/admin\.backoffice\./)
  })

  it('shows the uncertain handoff as its own verdict, not as a delivered send', () => {
    const text = mountJourney().text()

    expect(text).toContain('דורש בדיקה')
    expect(text).toContain('לא התקבל אישור מסירה')
  })

  it('collapses a repeated verdict into one row that states how many times', async () => {
    const wrapper = mountJourney()
    const toggle = wrapper.findAll('button').find(button => button.text().includes('המתנ'))
    await toggle?.trigger('click')

    expect(wrapper.text()).toContain('47')
  })

  it('shows a reason the copy has not named yet as itself, not as a lookup path', () => {
    const text = mountJourney({
      journey: {
        ...journey,
        next: { ...journey.next, decision: 'defer', reason: 'some_new_reason' },
      },
    }).text()

    expect(text).toContain('some_new_reason')
    expect(text).not.toMatch(/admin\.backoffice\./)
  })

  it('renders the loading and failure states without a journey', () => {
    expect(mount(UserJourney, { props: { journey: null, isLoading: true } }).html())
      .toContain('animate-spin')

    const failed = mount(UserJourney, { props: { journey: null, error: new Error('nope') } })
    expect(failed.text()).not.toMatch(/admin\.backoffice\./)
  })
})
