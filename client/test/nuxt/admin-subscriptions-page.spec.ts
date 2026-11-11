// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'

/**
 * The subscriptions tab is the revenue screen: a wrong number here costs money
 * or credibility, and it is the screen an operator opens when a customer
 * disputes a charge.
 *
 * These assert the two things that are silently expensive to get wrong — the
 * state a row is presented as, and the money — plus the rows most likely to be
 * dropped by an implementation that only ever saw healthy data: a subscription
 * whose owner was deleted, and one with no catalog price at all.
 */
const { listState, refetch, routeQuery, routerReplace, listParams } = vi.hoisted(() => {
  const makeRef = <T>(value: T) => ({ __v_isRef: true, value })
  return {
    listState: {
      data: makeRef<unknown>(null),
      error: makeRef<unknown>(null),
      isFetching: makeRef(false),
      isLoading: makeRef(false),
    },
    refetch: vi.fn(() => Promise.resolve({})),
    routeQuery: {} as Record<string, string>,
    routerReplace: vi.fn(() => Promise.resolve()),
    listParams: { current: null as unknown },
  }
})

vi.mock('~/composables/query/useBackoffice.js', () => ({
  useBackofficeSubscriptions: (params: unknown) => {
    listParams.current = params
    return { ...listState, refetch }
  },
}))

vi.mock('~/api/backoffice', () => ({
  backofficeApi: { subscriptions: vi.fn() },
}))

mockNuxtImport('useRoute', () => () => ({ query: routeQuery }))
mockNuxtImport('useRouter', () => () => ({ replace: routerReplace }))
mockNuxtImport('useAlert', () => () => ({
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
}))

/**
 * Keys are echoed back so an assertion can name the key a cell used. The
 * helpers under test resolve their own labels through this same `t`, so an
 * echoed key in the output is itself the signal that a translation is missing.
 */
function i18nStub() {
  return {
    locale: { __v_isRef: true, value: 'he' },
    t: (key: string, params?: Record<string, unknown>) => {
      const short = key.replace('admin.backoffice.subscriptions.', '')
      const labels: Record<string, string> = {
        state_active: 'פעיל',
        state_trialing: 'בתקופת ניסיון',
        state_trial_expired: 'הניסיון פג',
        state_past_due: 'התשלום נכשל',
        state_canceling: 'מסתיים בסוף התקופה',
        state_ended: 'הסתיים',
        state_paused: 'מושהה',
        state_pause_scheduled: 'השהיה מתוכננת',
        status_active: 'פעיל',
        attention_payment_failed: 'התשלום נכשל',
        attention_trial_ending: 'הניסיון מסתיים בקרוב',
        attention_ending_soon: 'מסתיים בקרוב',
        interval_month: 'לחודש',
        interval_year: 'לשנה',
        no_price: 'ללא מחיר קטלוגי',
        user_deleted: 'המשתמש נמחק',
        stale: 'לא מסונכרן',
        date_trial_ends: 'הניסיון מסתיים',
        date_ends: 'מסתיים',
        date_ended: 'הסתיים',
        date_none: 'אין מועד קרוב',
        family_pro: 'פרו',
        plan_custom: 'מותאם אישית',
      }

      if (labels[short]) return labels[short]
      if (params && Object.keys(params).length) {
        return `${key}(${Object.entries(params).map(([name, value]) => `${name}=${value}`).join(',')})`
      }
      return key
    },
  }
}

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => i18nStub(),
}))
vi.stubGlobal('useI18n', i18nStub)

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import SubscriptionsPage from '../../pages/admin/subscriptions.vue'

type Row = Record<string, unknown>

const globalStubs = {
  // `UTable` builds a TanStack instance that renders nothing under jsdom, so
  // the repo convention is to stub it and forward the cell slots under test.
  UTable: {
    props: ['data', 'columns', 'columnVisibility', 'meta'],
    template: `
      <table><tbody>
        <tr v-for="row in data" :key="row.id" class="sub-row" :class="meta?.class?.tr?.({ original: row })">
          <td class="cell-user"><slot name="user-cell" :row="{ original: row }" /></td>
          <td class="cell-status"><slot name="status-cell" :row="{ original: row }" /></td>
          <td class="cell-amount"><slot name="amount-cell" :row="{ original: row }" /></td>
          <td class="cell-plan"><slot name="plan-cell" :row="{ original: row }" /></td>
          <td class="cell-next"><slot name="next-cell" :row="{ original: row }" /></td>
          <td class="cell-workspace"><slot name="workspace-cell" :row="{ original: row }" /></td>
          <td class="cell-paddle"><slot name="paddle_id-cell" :row="{ original: row }" /></td>
          <td class="cell-created"><slot name="created_at-cell" :row="{ original: row }" /></td>
        </tr>
      </tbody></table>
    `,
  },
  NuxtLink: { props: ['to'], template: '<a :href="to" v-bind="$attrs"><slot /></a>' },
  UBadge: { props: ['color', 'icon'], template: '<span class="badge" :data-color="color"><slot /></span>' },
  UButton: { template: '<button type="button" v-bind="$attrs"><slot /></button>' },
  UIcon: { props: ['name'], template: '<i :data-icon="name" />' },
  UTooltip: { template: '<div><slot /></div>' },
  USkeleton: { template: '<div class="skeleton" />' },
  UInput: { props: ['modelValue'], template: '<input v-bind="$attrs">' },
  USelect: { props: ['modelValue', 'items'], template: '<select v-bind="$attrs" />' },
}

function row(overrides: Row = {}): Row {
  return {
    id: 1,
    paddle_id: 'sub_abc123',
    type: 'default',
    plan_family: 'pro',
    status: 'active',
    state: 'active',
    attention: null,
    is_stale: false,
    price: { currency: 'ILS', amount: 9900, monthly_amount: 9900, interval: 'month', quantity: 1, tier: 'pro' },
    created_at: '2026-01-01T09:00:00+02:00',
    trial_ends_at: null,
    paused_at: null,
    ends_at: null,
    billable_id: 7,
    user: { id: 7, name: 'שרון הינץ', email: 'sharon@example.test' },
    workspaces: { primary: { id: 3, name: 'מרחב ראשי' }, total: 2 },
    ...overrides,
  }
}

async function mountPage(rows: Row[]) {
  listState.data.value = {
    data: rows,
    meta: { current_page: 1, last_page: 1, per_page: 25, total: rows.length },
  }
  const wrapper = mount(SubscriptionsPage, { global: { stubs: globalStubs } })
  await flushPromises()
  return wrapper
}

beforeEach(() => {
  listState.data.value = null
  listState.error.value = null
  listState.isLoading.value = false
  listState.isFetching.value = false
  for (const key of Object.keys(routeQuery)) delete routeQuery[key]
})

describe('subscriptions tab rendering', () => {
  it('shows the customer, the money and the plan on one row', async () => {
    const wrapper = await mountPage([row()])

    const text = wrapper.find('.sub-row').text()
    expect(text).toContain('שרון הינץ')
    expect(text).toContain('99')
    expect(text).toContain('לחודש')
    expect(text).toContain('פרו')

    // The row links through to the person, not just names them.
    expect(wrapper.find('.cell-user a').attributes('href')).toBe('/admin/lookup?user=7')
  })

  it('renders 9900 agorot as ninety-nine shekels', async () => {
    const wrapper = await mountPage([row()])
    const amount = wrapper.find('.cell-amount').text()

    // The 100x bug: minor units rendered as whole units.
    expect(amount).toContain('99')
    expect(amount).not.toContain('9,900')
    expect(amount).toContain('₪')
  })

  it('shows a yearly plan at both what is charged and what it is worth monthly', async () => {
    const wrapper = await mountPage([row({
      price: { currency: 'ILS', amount: 94800, monthly_amount: 7900, interval: 'year', quantity: 1, tier: 'pro' },
    })])

    const amount = wrapper.find('.cell-amount').text()
    expect(amount).toContain('948')
    expect(amount).toContain('לשנה')
    expect(amount).toContain('79')
  })

  it('says a row has no catalog price instead of showing zero', async () => {
    const wrapper = await mountPage([row({ price: null, plan_family: null, type: 'enterprise' })])
    const amount = wrapper.find('.cell-amount').text()

    expect(amount).toContain('ללא מחיר קטלוגי')
    expect(amount).not.toContain('0')
  })

  it('never presents a lapsed subscription as active', async () => {
    // Paddle still says `active`; the period ended forty days ago. The badge
    // has to follow the dates, and the disagreement is worth surfacing.
    const wrapper = await mountPage([row({
      status: 'active',
      state: 'ended',
      is_stale: true,
      ends_at: '2026-01-20T00:00:00+02:00',
    })])

    const status = wrapper.find('.cell-status').text()
    expect(status).toContain('הסתיים')
    expect(status).not.toContain('פעיל')
    expect(status).toContain('לא מסונכרן')
  })

  it('pairs every badge colour with words', async () => {
    const wrapper = await mountPage([
      row({ id: 1, state: 'past_due', status: 'past_due', attention: 'payment_failed' }),
      row({ id: 2, state: 'active' }),
    ])

    const badges = wrapper.findAll('.cell-status .badge')
    expect(badges).toHaveLength(2)
    for (const badge of badges) {
      // Colour alone is not a status: the text is always there.
      expect(badge.text().trim().length).toBeGreaterThan(0)
    }
    expect(badges[0].attributes('data-color')).toBe('error')
    expect(badges[1].attributes('data-color')).toBe('success')
  })

  it('marks the rows that need an operator and leaves the healthy ones calm', async () => {
    const wrapper = await mountPage([
      row({ id: 1, state: 'past_due', status: 'past_due', attention: 'payment_failed' }),
      row({ id: 2, state: 'active', attention: null }),
    ])

    const rows = wrapper.findAll('.sub-row')
    expect(rows[0].classes().join(' ')).toContain('amber')
    expect(rows[1].classes().join(' ')).not.toContain('amber')
    expect(rows[0].text()).toContain('התשלום נכשל')
  })

  it('names each date for what it is', async () => {
    const trial = await mountPage([row({
      state: 'trialing',
      status: 'trialing',
      trial_ends_at: '2026-08-01T00:00:00+03:00',
    })])
    expect(trial.find('.cell-next').text()).toContain('הניסיון מסתיים')

    const ending = await mountPage([row({
      state: 'canceling',
      status: 'active',
      ends_at: '2026-08-01T00:00:00+03:00',
    })])
    expect(ending.find('.cell-next').text()).toContain('מסתיים')

    // Both keep the exact instant one hover away.
    expect(ending.find('.cell-next div').attributes('title')).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
  })

  it('says nothing rather than guessing a renewal date', async () => {
    const wrapper = await mountPage([row({ state: 'active', ends_at: null, trial_ends_at: null })])

    expect(wrapper.find('.cell-next').text()).toContain('אין מועד קרוב')
  })

  it('keeps a subscription whose owner was deleted', async () => {
    const wrapper = await mountPage([row({ user: null, billable_id: 512, workspaces: null })])
    const cell = wrapper.find('.cell-user')

    // The charge still exists in Paddle, so the row still exists here — and it
    // says why it has no name rather than rendering an empty cell.
    expect(cell.text()).toContain('המשתמש נמחק')
    expect(cell.text()).toContain('#512')
    expect(cell.find('a').exists()).toBe(false)
  })

  it('links out to the subscription in Paddle', async () => {
    const wrapper = await mountPage([row()])
    const link = wrapper.find('.cell-paddle a')

    expect(link.attributes('href')).toBe('https://vendors.paddle.com/subscriptions-v2/sub_abc123')
    expect(link.attributes('target')).toBe('_blank')
    expect(link.attributes('rel')).toContain('noopener')
  })

  it('leads with the workspace the money is for', async () => {
    const wrapper = await mountPage([row()])
    const cell = wrapper.find('.cell-workspace')

    expect(cell.text()).toContain('מרחב ראשי')
    // Two workspaces on the account, one shown: the count says so.
    expect(cell.text()).toContain('count=1')
  })

  it('asks the API for the most urgent rows first', async () => {
    await mountPage([row()])

    expect((listParams.current as { value: Record<string, unknown> }).value).toMatchObject({
      sort: 'urgency',
      status: 'all',
      plan: 'all',
      source: 'all',
    })
  })

  it('reads its filters from the URL so a link to a filtered list works', async () => {
    routeQuery.status = 'past_due'
    routeQuery.plan = 'pro'
    routeQuery.sort = 'amount_high'

    await mountPage([row()])

    expect((listParams.current as { value: Record<string, unknown> }).value).toMatchObject({
      status: 'past_due',
      plan: 'pro',
      sort: 'amount_high',
    })
  })
})

describe('subscriptions tab plan source', () => {
  const appTrialRow = (overrides: Row = {}): Row => row({
    paddle_id: 'manual_8c1f',
    plan_family: 'basic',
    status: 'active',
    state: 'trialing',
    source: 'app_trial',
    price: null,
    ends_at: '2026-08-01T00:00:00+03:00',
    trial: {
      kind: 'app_trial',
      started_at: '2026-07-18T00:00:00+03:00',
      ends_at: '2026-08-01T00:00:00+03:00',
      reminder_sent_at: null,
      ended_email_sent_at: null,
    },
    ...overrides,
  })

  it('shows a signature-form trial as a trial, not as a cancellation', async () => {
    const wrapper = await mountPage([appTrialRow()])

    const status = wrapper.get('.cell-status')
    expect(status.text()).toContain('בתקופת ניסיון')
    expect(status.text()).not.toContain('מסתיים בסוף התקופה')
    expect(status.get('[data-testid="subscriptions-source"]').attributes('data-source')).toBe('app_trial')
    // Unlabelled by the stub, so humanised from the source token.
    expect(status.get('[data-testid="subscriptions-source"]').text()).toContain('App trial')

    // Its trial ends on the grant's end date, not on a `trial_ends_at` it never had.
    const next = wrapper.get('.cell-next')
    expect(next.text()).toContain('הניסיון מסתיים')
    expect(next.get('[data-testid="subscriptions-trial-reminder"]').text()).toContain('trial_reminder_pending')
    expect(next.find('[data-testid="subscriptions-trial-ended-email"]').exists()).toBe(false)
  })

  it('says a trial or a grant is not charged rather than missing a price', async () => {
    const wrapper = await mountPage([
      appTrialRow({ id: 1 }),
      row({ id: 2, paddle_id: 'manual_9d2e', source: 'staff_grant', state: 'canceling', price: null, ends_at: '2026-09-01T00:00:00+03:00' }),
    ])

    const amounts = wrapper.findAll('.cell-amount')
    expect(amounts[0].text()).toContain('amount_none_trial')
    expect(amounts[1].text()).toContain('amount_none_grant')
    for (const amount of amounts) expect(amount.text()).not.toContain('ללא מחיר קטלוגי')

    // A local grant has no Paddle page to open.
    const paddle = wrapper.findAll('.cell-paddle')
    expect(paddle[0].find('a').exists()).toBe(false)
    expect(paddle[0].text()).toContain('manual_8c1f')
    expect(wrapper.findAll('[data-testid="subscriptions-source"]')[1].attributes('data-source')).toBe('staff_grant')
  })

  it('reports which trial emails went out once the trial is over', async () => {
    const wrapper = await mountPage([appTrialRow({
      state: 'ended',
      status: 'canceled',
      trial: {
        kind: 'app_trial',
        started_at: '2026-07-18T00:00:00+03:00',
        ends_at: '2026-08-01T00:00:00+03:00',
        reminder_sent_at: '2026-07-29T09:00:00+03:00',
        ended_email_sent_at: '2026-08-01T01:00:00+03:00',
      },
    })])

    const next = wrapper.get('.cell-next')
    expect(next.text()).toContain('Trial ended')
    expect(next.get('[data-testid="subscriptions-trial-reminder"]').text()).toContain('trial_reminder_sent')
    expect(next.get('[data-testid="subscriptions-trial-ended-email"]').text()).toContain('trial_ended_email_sent')
  })

  it('leaves a paid subscription unmarked', async () => {
    const wrapper = await mountPage([row({ source: 'paid' })])

    expect(wrapper.find('[data-testid="subscriptions-source"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="subscriptions-trial-reminder"]').exists()).toBe(false)
  })

  it('filters by source, and reads it from the link the overview card uses', async () => {
    routeQuery.status = 'active'
    routeQuery.source = 'paid'

    const wrapper = await mountPage([row({ source: 'paid' })])

    expect(wrapper.find('[data-testid="subscriptions-source-filter"]').exists()).toBe(true)
    expect((listParams.current as { value: Record<string, unknown> }).value).toMatchObject({
      status: 'active',
      source: 'paid',
    })
  })
})
