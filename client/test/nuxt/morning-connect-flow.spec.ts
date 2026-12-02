// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import MorningConnectFlow from '~/components/morning/MorningConnectFlow.vue'
import { POLL_DELAYS_MS } from '~/composables/morning/useMorningConnect.js'
import { OUTCOME_COPY } from '~/lib/morning/connect-copy.js'

enableAutoUnmount(afterEach)

const alert = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn(), confirm: vi.fn() }))
const connectApi = vi.hoisted(() => ({
  options: vi.fn(), request: vi.fn(), status: vi.fn(), cancel: vi.fn(), resend: vi.fn(),
}))
const connectionsApi = vi.hoisted(() => ({ test: vi.fn(), requestSetup: vi.fn() }))

vi.mock('~/api/morning', () => ({ morningApi: { connect: connectApi, connections: connectionsApi } }))
vi.mock('~/composables/useAlert', () => ({ useAlert: () => alert }))

const stubs = {
  UButton: {
    props: ['disabled', 'loading', 'type'],
    template: '<button :type="type || \'button\'" :disabled="disabled || loading"><slot /></button>',
  },
  UIcon: true,
  USkeleton: { template: '<div data-skeleton />' },
  TextInput: {
    props: ['modelValue', 'name', 'label', 'disabled', 'nativeType', 'dir'],
    emits: ['update:modelValue', 'input-filled'],
    template: '<label>{{ label }}<input :name="name" :type="nativeType" :dir="dir" :value="modelValue" :disabled="disabled" @input="$emit(\'update:modelValue\', $event.target.value)" @keydown.enter.prevent="$emit(\'input-filled\')" /></label>',
  },
}

const NOW = new Date('2026-10-12T15:00:00Z')

function attempt(overrides: Record<string, unknown> = {}) {
  return {
    id: 7,
    status: 'pending',
    email: 'owner@example.com',
    environment: 'production',
    requested_at: NOW.toISOString(),
    expires_at: new Date(NOW.getTime() + 72 * 3600 * 1000).toISOString(),
    outcome: null,
    reconnect_connection_id: null,
    connection: null,
    ...overrides,
  }
}

function connection(overrides: Record<string, unknown> = {}) {
  return {
    id: 31, name: 'owner@example.com', morning_email: 'owner@example.com', environment: 'production',
    status: 'pending', is_usable: false, last_error_code: null, business: null, ...overrides,
  }
}

function options(overrides: Record<string, unknown> = {}) {
  return { data: { mode: 'approval', environments: ['production'], staff: false, default_email: 'me@example.com', attempt: null, ...overrides } }
}

async function mountFlow(props: Record<string, unknown> = {}) {
  const wrapper = mount(MorningConnectFlow, { props: { workspaceId: 1, ...props }, global: { stubs } })
  await flushPromises()

  return wrapper
}

function button(wrapper: Awaited<ReturnType<typeof mountFlow>>, text: string) {
  return wrapper.findAll('button').find(candidate => candidate.text().trim() === text)
}

function liveRegion(wrapper: Awaited<ReturnType<typeof mountFlow>>) {
  return wrapper.get('[role="status"][aria-live="polite"]').text()
}

let visibility: DocumentVisibilityState = 'visible'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  vi.setSystemTime(NOW)
  visibility = 'visible'
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility })
  Object.values(alert).forEach(fn => fn.mockReset())
  Object.values(connectApi).forEach(fn => fn.mockReset())
  Object.values(connectionsApi).forEach(fn => fn.mockReset())
  connectApi.options.mockResolvedValue(options())
  connectApi.cancel.mockResolvedValue({ data: attempt({ status: 'cancelled' }) })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('connecting Morning by approval', () => {
  it('starts on the email step, prefilled and editable, and says what is needed', async () => {
    const wrapper = await mountFlow()

    const input = wrapper.get('input[name="morning_connect_email"]')
    expect((input.element as HTMLInputElement).value).toBe('me@example.com')
    expect(input.attributes('type')).toBe('email')
    expect(input.attributes('dir')).toBe('ltr')
    expect(wrapper.text()).toContain('המייל שלכם במורנינג')
    expect(wrapper.text()).toContain('אישור במייל ממורנינג')
    expect(wrapper.text()).toContain('Basic ומעלה')
    expect(wrapper.get('a[target="_blank"]').attributes('href')).toBe('https://www.greeninvoice.co.il/pricing/')
    expect(wrapper.find('[data-state="current"]').text()).toContain('המייל שלכם במורנינג')
  })

  it('sends the request and waits on the second step, naming the email and when the link expires', async () => {
    connectApi.request.mockResolvedValue({ outcome: 'sent', data: attempt() })
    const wrapper = await mountFlow()

    await wrapper.get('input[name="morning_connect_email"]').setValue('  owner@example.com ')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(connectApi.request).toHaveBeenCalledWith(1, expect.objectContaining({ email: 'owner@example.com', environment: 'production' }))
    expect(wrapper.text()).toContain('שלחנו בקשת אישור אל')
    expect(wrapper.text()).toContain('owner@example.com')
    expect(wrapper.text()).toContain('notify@morning.co')
    expect(wrapper.text()).toContain('בקשה לחיבור בין morning ל-Formy')
    expect(wrapper.text()).toMatch(/הקישור במייל בתוקף עד .+ בשעה \d{2}:\d{2}/)
    expect(wrapper.text()).toContain('המסך מתעדכן לבד')
    expect(button(wrapper, 'אישרתי, לבדוק עכשיו')).toBeDefined()
    expect(liveRegion(wrapper)).toBe('שלחנו בקשת אישור אל owner@example.com. בדקו את תיבת המייל.')
    expect(button(wrapper, 'שליחה מחדש')).toBeDefined()
    expect(button(wrapper, 'שינוי מייל')).toBeDefined()
    expect(button(wrapper, 'ביטול הבקשה')).toBeDefined()
  })

  it('sends on Enter from the email field', async () => {
    connectApi.request.mockResolvedValue({ outcome: 'sent', data: attempt() })
    const wrapper = await mountFlow()

    await wrapper.get('input[name="morning_connect_email"]').trigger('keydown', { key: 'Enter' })
    await flushPromises()

    expect(connectApi.request).toHaveBeenCalledOnce()
  })

  it('checks for the approval while visible, backing off, and moves on by itself', async () => {
    connectApi.options.mockResolvedValue(options({ attempt: attempt() }))
    connectApi.status
      .mockResolvedValueOnce({ data: attempt() })
      .mockResolvedValueOnce({ data: attempt() })
      .mockResolvedValueOnce({ data: attempt({ status: 'consumed', connection: connection() }) })
      .mockResolvedValue({ data: attempt({ status: 'consumed', connection: connection({ status: 'verified', is_usable: true }) }) })
    const wrapper = await mountFlow()

    await vi.advanceTimersByTimeAsync(POLL_DELAYS_MS[0] - 1)
    expect(connectApi.status).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(connectApi.status).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(POLL_DELAYS_MS[1])
    expect(connectApi.status).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(POLL_DELAYS_MS[2])
    expect(connectApi.status).toHaveBeenCalledTimes(3)
    expect(wrapper.text()).toContain('האישור התקבל. בודקים את החיבור מול מורנינג')
    expect(liveRegion(wrapper)).toBe('האישור התקבל. בודקים את החיבור למורנינג.')

    await vi.advanceTimersByTimeAsync(POLL_DELAYS_MS[3])
    expect(wrapper.text()).toContain('מחוברים למורנינג')
    expect(liveRegion(wrapper)).toBe('מחוברים למורנינג.')
    expect(wrapper.emitted('connected')).toHaveLength(1)
    expect(wrapper.emitted('connected')![0][0]).toMatchObject({ id: 31, status: 'verified' })

    // Connected is final: no more checks.
    await vi.advanceTimersByTimeAsync(120000)
    expect(connectApi.status).toHaveBeenCalledTimes(4)
  })

  it('stops checking while the page is hidden and checks at once when it is back', async () => {
    connectApi.options.mockResolvedValue(options({ attempt: attempt() }))
    connectApi.status.mockResolvedValue({ data: attempt() })
    await mountFlow()

    visibility = 'hidden'
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(5 * 60 * 1000)
    expect(connectApi.status).not.toHaveBeenCalled()

    visibility = 'visible'
    document.dispatchEvent(new Event('visibilitychange'))
    await flushPromises()
    expect(connectApi.status).toHaveBeenCalledTimes(1)

    // And the backoff starts over.
    await vi.advanceTimersByTimeAsync(POLL_DELAYS_MS[0])
    expect(connectApi.status).toHaveBeenCalledTimes(2)
  })

  it('checks at once when the window regains focus, and when asked to', async () => {
    connectApi.options.mockResolvedValue(options({ attempt: attempt() }))
    connectApi.status.mockResolvedValue({ data: attempt() })
    const wrapper = await mountFlow()

    window.dispatchEvent(new Event('blur'))
    window.dispatchEvent(new Event('focus'))
    await flushPromises()
    expect(connectApi.status).toHaveBeenCalledTimes(1)

    await button(wrapper, 'אישרתי, לבדוק עכשיו')!.trigger('click')
    await flushPromises()
    expect(connectApi.status).toHaveBeenCalledTimes(2)
    expect(wrapper.text()).toContain('אין צורך לשלוח שוב')
  })

  it('calmly explains long approvals after three minutes without hiding resend', async () => {
    connectApi.options.mockResolvedValue(options({ attempt: attempt() }))
    connectApi.status.mockResolvedValue({ data: attempt() })
    const wrapper = await mountFlow()

    expect(wrapper.text()).not.toContain('עד חצי שעה')
    await vi.advanceTimersByTimeAsync(3 * 60 * 1000)

    expect(wrapper.text()).toContain('לפעמים לוקח עד חצי שעה')
    expect(wrapper.text()).toContain('אישרתם במייל? בדרך כלל זה מתעדכן תוך שניות')
    expect(button(wrapper, 'שליחה מחדש')).toBeDefined()
  })

  it('shows callback-overdue help with the support reason', async () => {
    connectApi.options.mockResolvedValue(options({ attempt: attempt({ callback_overdue: true }) }))
    connectApi.status.mockResolvedValue({ data: attempt({ callback_overdue: true }) })
    connectionsApi.requestSetup.mockResolvedValue({ message: 'ok' })
    const wrapper = await mountFlow()

    expect(wrapper.text()).toContain('אישרתם במייל ממורנינג והחיבור עדיין לא הופיע כאן')
    await button(wrapper, 'כתבו לנו ונעזור')!.trigger('click')
    await flushPromises()

    expect(connectionsApi.requestSetup).toHaveBeenCalledWith(1, {
      form_id: null,
      reason: 'callback_overdue',
    })
  })

  it.each([
    'not_a_morning_user',
    'account_not_active',
    'daily_quota',
    'subscription_renewal',
    'plan_too_low',
    'partner_unavailable',
    'disconnect_in_progress',
    'requested_elsewhere',
    'already_pending',
  ])('explains %s with its own next step, on the email step', async (outcome) => {
    connectApi.request.mockRejectedValue({ statusCode: 422, data: { outcome, message: 'x', data: attempt({ status: 'failed', outcome }) } })
    const wrapper = await mountFlow()

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    const problem = wrapper.get('[role="alert"]')
    expect(problem.text()).toContain(OUTCOME_COPY[outcome].title)
    expect(problem.text()).toContain(OUTCOME_COPY[outcome].body)
    expect(wrapper.find('input[name="morning_connect_email"]').exists()).toBe(true)
    expect(liveRegion(wrapper)).toBe(OUTCOME_COPY[outcome].title)
    expect(connectApi.status).not.toHaveBeenCalled()
  })

  it('points someone without Morning to sign up there', async () => {
    connectApi.request.mockRejectedValue({ statusCode: 422, data: { outcome: 'not_a_morning_user' } })
    const wrapper = await mountFlow()

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    const links = wrapper.get('[role="alert"]').findAll('a')
    expect(links.map(link => link.attributes('href'))).toContain('https://www.greeninvoice.co.il/pricing/')
  })

  it('shows Morning\'s own words when it refuses for an unmapped reason', async () => {
    connectApi.request.mockRejectedValue({ statusCode: 422, data: { outcome: 'rejected', message: 'מורנינג לא אישרה את הבקשה: סיבה חדשה' } })
    const wrapper = await mountFlow()

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toContain('סיבה חדשה')
  })

  it('asks an account that never verified its email to verify it, with a one-tap resend', async () => {
    const message = 'כדי לחבר את מורנינג לסביבת העבודה צריך קודם לאמת את כתובת המייל.'
    connectApi.request.mockRejectedValue({
      statusCode: 403,
      data: { type: 'email_verification_required', code: 'connect_morning', feature: 'morning', message },
    })
    const wrapper = await mountFlow()

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toContain(message)
    expect(alert.warning).toHaveBeenCalledWith(message, 12000, expect.objectContaining({ title: expect.any(String) }))
    expect(alert.warning.mock.calls[0][2].title).not.toBe('account_verification.publish_forms.title')
  })

  it('reports a request that never reached the server as a connection problem', async () => {
    connectApi.request.mockRejectedValue(new TypeError('fetch failed'))
    const wrapper = await mountFlow()

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toContain(OUTCOME_COPY.network.title)
  })

  it('waits on the request already in the inbox when Morning will not send another', async () => {
    connectApi.request.mockResolvedValue({ outcome: 'already_pending', data: attempt({ id: 3 }) })
    const wrapper = await mountFlow()

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.text()).toContain('בקשת האישור כבר מחכה בתיבת המייל של')
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    // Morning refused a second request (1010); Formy's ten-minute window is
    // not the reason, so it is not given.
    expect(wrapper.text()).not.toContain('לפני פחות מעשר דקות')
  })

  it('resends, changes the email and cancels from the waiting step', async () => {
    connectApi.options.mockResolvedValue(options({ attempt: attempt() }))
    connectApi.resend.mockResolvedValue({ outcome: 'sent', data: attempt({ id: 8 }) })
    const wrapper = await mountFlow()

    await button(wrapper, 'שליחה מחדש')!.trigger('click')
    await flushPromises()
    expect(connectApi.resend).toHaveBeenCalledWith(1, 7)
    expect(wrapper.text()).toContain('שלחנו שוב. פתחו את המייל האחרון שהגיע ממורנינג.')

    await button(wrapper, 'שינוי מייל')!.trigger('click')
    expect(wrapper.find('input[name="morning_connect_email"]').exists()).toBe(true)
    await button(wrapper, 'חזרה לבקשה ששלחנו')!.trigger('click')
    expect(wrapper.text()).toContain('המסך מתעדכן לבד')

    await button(wrapper, 'ביטול הבקשה')!.trigger('click')
    await flushPromises()
    expect(connectApi.cancel).toHaveBeenCalledWith(1, 8)
    expect(wrapper.find('input[name="morning_connect_email"]').exists()).toBe(true)
    expect(liveRegion(wrapper)).toBe('בקשת החיבור בוטלה.')
  })

  it('offers a new request once the link has expired', async () => {
    connectApi.options.mockResolvedValue(options({ attempt: attempt({ status: 'expired' }) }))
    connectApi.resend.mockResolvedValue({ outcome: 'sent', data: attempt({ id: 9 }) })
    const wrapper = await mountFlow()

    expect(wrapper.get('[role="alert"]').text()).toContain('פג התוקף של הקישור במייל')
    await button(wrapper, 'שליחת בקשה חדשה')!.trigger('click')
    await flushPromises()

    expect(connectApi.resend).toHaveBeenCalledWith(1, 7)
    expect(wrapper.text()).toContain('המסך מתעדכן לבד')
  })

  it('explains a connection that failed its first check, and offers the fix that matches', async () => {
    connectApi.options.mockResolvedValue(options({
      attempt: attempt({ status: 'consumed', connection: connection({ status: 'invalid', last_error_code: 'partner_cancelled' }) }),
    }))
    const wrapper = await mountFlow()

    expect(wrapper.get('[role="alert"]').text()).toContain('החיבור בוטל במורנינג')
    await button(wrapper, 'חיבור מחדש')!.trigger('click')

    const input = wrapper.get('input[name="morning_connect_email"]').element as HTMLInputElement
    expect(input.value).toBe('owner@example.com')
  })

  it('checks a connection again after the subscription is renewed', async () => {
    connectApi.options.mockResolvedValue(options({
      attempt: attempt({ status: 'consumed', connection: connection({ status: 'invalid', last_error_code: 'subscription_inactive' }) }),
    }))
    connectionsApi.test.mockResolvedValue({})
    connectApi.status.mockResolvedValue({ data: attempt({ status: 'consumed', connection: connection({ status: 'verified', is_usable: true }) }) })
    const wrapper = await mountFlow()

    expect(wrapper.text()).toContain('אין מנוי פעיל במורנינג')
    await button(wrapper, 'בדיקה מחדש')!.trigger('click')
    await flushPromises()

    expect(connectionsApi.test).toHaveBeenCalledWith(1, 31)
    expect(wrapper.text()).toContain('מחוברים למורנינג')
  })

  it('offers a calm request for help while connecting is not open yet', async () => {
    connectApi.options.mockResolvedValue({ data: { mode: 'help', environments: [], staff: false, default_email: 'me@example.com', attempt: null } })
    connectionsApi.requestSetup.mockResolvedValue({ message: 'ok' })
    const wrapper = await mountFlow({ formId: 44 })

    expect(wrapper.text()).toContain('החיבור למורנינג עוד לא זמין כאן')
    expect(wrapper.find('input').exists()).toBe(false)
    await button(wrapper, 'שליחת בקשה לתמיכה')!.trigger('click')
    await flushPromises()

    expect(connectionsApi.requestSetup).toHaveBeenCalledWith(1, { form_id: 44 })
    expect(wrapper.text()).toContain('קיבלנו את הבקשה. נחזור אליכם במייל.')
    expect(connectApi.request).not.toHaveBeenCalled()
  })

  it('asks for a verified email before sending the help request, without a generic error', async () => {
    // A minute on, so the notice is not taken for the previous test's.
    vi.setSystemTime(new Date(NOW.getTime() + 60_000))
    const message = 'כדי לחבר את מורנינג לסביבת העבודה צריך קודם לאמת את כתובת המייל.'
    connectApi.options.mockResolvedValue({ data: { mode: 'help', environments: [], staff: false, default_email: 'me@example.com', attempt: null } })
    connectionsApi.requestSetup.mockRejectedValue({
      statusCode: 403,
      data: { type: 'email_verification_required', code: 'connect_morning', feature: 'morning', message },
    })
    const wrapper = await mountFlow({ formId: 44 })

    await button(wrapper, 'שליחת בקשה לתמיכה')!.trigger('click')
    await flushPromises()

    expect(alert.warning).toHaveBeenCalledWith(message, 12000, expect.objectContaining({ title: expect.any(String) }))
    expect(alert.error).not.toHaveBeenCalled()
    expect(wrapper.text()).not.toContain('קיבלנו את הבקשה')
  })

  it('sends everyone who is not an admin to the admin', async () => {
    connectApi.options.mockResolvedValue({ data: { mode: 'admin_required' } })
    const wrapper = await mountFlow()

    expect(wrapper.text()).toContain('רק מנהל של סביבת העבודה יכול לחבר את מורנינג')
    expect(wrapper.find('input').exists()).toBe(false)
  })

  it('shows staff the environment choice, and customers neither the staff box nor sandbox wording', async () => {
    connectApi.options.mockResolvedValue(options({ staff: true, environments: ['sandbox', 'production'] }))
    connectApi.request.mockResolvedValue({ outcome: 'sent', data: attempt({ environment: 'sandbox' }) })
    const staff = await mountFlow()

    expect(staff.text()).toContain('לצוות Formy בלבד')
    await staff.get('form').trigger('submit')
    await flushPromises()
    expect(staff.find('input[name="morning_connect_simulate"]').exists()).toBe(false)
    expect(staff.find('input[name="morning_connect_probe_query"]').exists()).toBe(false)
    expect(connectApi.request).toHaveBeenCalledWith(1, expect.objectContaining({ environment: 'sandbox' }))

    connectApi.options.mockResolvedValue(options())
    const customer = await mountFlow()
    expect(customer.find('fieldset').exists()).toBe(false)
    expect(customer.text()).not.toMatch(/sandbox|סביבת בדיקות/)
  })

  it('keeps waiting on a request Morning never answered, and says it may not have gone out', async () => {
    connectApi.request.mockResolvedValue({ outcome: 'morning_unavailable', data: attempt({ delivery_uncertain: true }) })
    const wrapper = await mountFlow()

    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.text()).toContain('ייתכן ששלחנו בקשת אישור אל')
    expect(wrapper.text()).toContain('ייתכן שהמייל לא נשלח')
    expect(button(wrapper, 'שליחה מחדש')).toBeDefined()

    // And it still notices the approval if one comes.
    connectApi.status.mockResolvedValue({ data: attempt({ status: 'consumed', connection: connection({ status: 'verified', is_usable: true }) }) })
    await vi.advanceTimersByTimeAsync(POLL_DELAYS_MS[0])
    expect(wrapper.text()).toContain('מחוברים למורנינג')
  })

  it('keeps the waiting card in place while sending again, and shows why a resend failed', async () => {
    connectApi.options.mockResolvedValue(options({ attempt: attempt() }))
    let answer: (value: unknown) => void = () => {}
    connectApi.resend.mockReturnValue(new Promise((resolve, reject) => { answer = reject }))
    const wrapper = await mountFlow()

    await button(wrapper, 'שליחה מחדש')!.trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain('שלחנו בקשת אישור אל')
    expect(wrapper.find('input[name="morning_connect_email"]').exists()).toBe(false)

    answer({ statusCode: 422, data: { outcome: 'rate_limited' } })
    await flushPromises()
    expect(wrapper.get('[role="alert"]').text()).toContain(OUTCOME_COPY.rate_limited.title)
    expect(wrapper.text()).toContain('שלחנו בקשת אישור אל')
  })

  it('does not claim a second email went out when the same request came back', async () => {
    connectApi.options.mockResolvedValue(options({ attempt: attempt() }))
    connectApi.resend.mockResolvedValue({ outcome: 'sent', data: attempt() })
    const wrapper = await mountFlow()

    await button(wrapper, 'שליחה מחדש')!.trigger('click')
    await flushPromises()

    expect(wrapper.text()).not.toContain('שלחנו שוב')
    expect(wrapper.text()).toContain('בקשת האישור כבר מחכה בתיבת המייל של')
    // The server returns the request it sent when asked again within ten
    // minutes, so the owner learns why no new email arrives, and when one can.
    expect(wrapper.text()).toContain('לא שלחנו מייל נוסף, כי הבקשה נשלחה לפני פחות מעשר דקות')
  })

  it('follows a request that another approval email completed', async () => {
    connectApi.options
      .mockResolvedValueOnce(options({ attempt: attempt({ id: 8 }) }))
      .mockResolvedValue(options({ attempt: attempt({ id: 7, status: 'consumed', connection: connection({ status: 'verified', is_usable: true }) }) }))
    connectApi.status.mockResolvedValue({ data: attempt({ id: 8, status: 'superseded' }) })
    const wrapper = await mountFlow()

    await vi.advanceTimersByTimeAsync(POLL_DELAYS_MS[0])
    await flushPromises()

    expect(wrapper.text()).toContain('מחוברים למורנינג')
    expect(wrapper.emitted('connected')).toHaveLength(1)
  })

  it('explains an approval that came from a different Morning account', async () => {
    connectApi.options.mockResolvedValue(options({ attempt: attempt() }))
    connectApi.status.mockResolvedValue({ data: attempt({ status: 'failed', outcome: 'email_mismatch' }) })
    const wrapper = await mountFlow()

    await vi.advanceTimersByTimeAsync(POLL_DELAYS_MS[0])

    expect(wrapper.text()).toContain('האישור הגיע מחשבון מורנינג אחר')
    expect(liveRegion(wrapper)).toBe('האישור הגיע מחשבון מורנינג אחר')
    expect(button(wrapper, 'שליחת בקשה חדשה')).toBeDefined()
  })

  it('says so when the request was cancelled somewhere else', async () => {
    connectApi.options.mockResolvedValue(options({ attempt: attempt() }))
    connectApi.status.mockResolvedValue({ data: attempt({ status: 'cancelled' }) })
    const wrapper = await mountFlow()

    await vi.advanceTimersByTimeAsync(POLL_DELAYS_MS[0])

    expect(wrapper.text()).toContain('בקשת האישור בוטלה. אפשר לשלוח בקשה חדשה.')
    expect(wrapper.find('input[name="morning_connect_email"]').exists()).toBe(true)
  })

  it('never brings a cancelled request back from a status answer that was already on its way', async () => {
    connectApi.options.mockResolvedValue(options({ attempt: attempt() }))
    let late: (value: unknown) => void = () => {}
    connectApi.status.mockReturnValue(new Promise((resolve) => { late = resolve }))
    const wrapper = await mountFlow()

    await vi.advanceTimersByTimeAsync(POLL_DELAYS_MS[0])
    await button(wrapper, 'ביטול הבקשה')!.trigger('click')
    await flushPromises()
    late({ data: attempt() })
    await flushPromises()

    expect(wrapper.find('input[name="morning_connect_email"]').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('המסך מתעדכן לבד')
  })

  it('shows the connection instead of "cancelled" when the approval won the race', async () => {
    connectApi.options.mockResolvedValue(options({ attempt: attempt() }))
    connectApi.cancel.mockResolvedValue({ data: attempt({ status: 'consumed', connection: connection({ status: 'verified', is_usable: true }) }) })
    const wrapper = await mountFlow()

    await button(wrapper, 'ביטול הבקשה')!.trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('מחוברים למורנינג')
    expect(liveRegion(wrapper)).toBe('האישור כבר התקבל, ולכן הבקשה לא בוטלה.')
  })

  it('keeps the request on screen when the cancel never arrived', async () => {
    connectApi.options.mockResolvedValue(options({ attempt: attempt() }))
    connectApi.cancel.mockRejectedValue(new TypeError('fetch failed'))
    const wrapper = await mountFlow()

    await button(wrapper, 'ביטול הבקשה')!.trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('המסך מתעדכן לבד')
    expect(wrapper.get('[role="alert"]').text()).toContain(OUTCOME_COPY.cancel_failed.title)
  })

  it('withdraws the request to the old address once a new address is sent', async () => {
    connectApi.options.mockResolvedValue(options({ attempt: attempt() }))
    connectApi.request.mockResolvedValue({ outcome: 'sent', data: attempt({ id: 12, email: 'right@example.com' }) })
    const wrapper = await mountFlow()

    await button(wrapper, 'שינוי מייל')!.trigger('click')
    await wrapper.get('input[name="morning_connect_email"]').setValue('right@example.com')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(connectApi.cancel).toHaveBeenCalledWith(1, 7)
    expect(wrapper.text()).toContain('right@example.com')
  })

  it('offers to ask for help where Morning would not connect the account', async () => {
    connectApi.request.mockRejectedValue({ statusCode: 422, data: { outcome: 'cannot_activate' } })
    connectionsApi.requestSetup.mockResolvedValue({ message: 'ok' })
    const wrapper = await mountFlow({ formId: 5 })

    await wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(wrapper.text()).toContain('למסלולים של מורנינג')
    await button(wrapper, 'כתבו לנו ונעזור')!.trigger('click')
    await flushPromises()

    expect(connectionsApi.requestSetup).toHaveBeenCalledWith(1, { form_id: 5, reason: 'cannot_activate' })
  })

  it.each([
    ['already_connected_here', 'החשבון הזה כבר מחובר כאן'],
    ['already_connected_elsewhere', 'החשבון הזה כבר מחובר ל-Formy במקום אחר'],
  ])('keeps %s on the email step and uses the server message body when present', async (outcome, title) => {
    connectApi.request.mockRejectedValue({
      statusCode: 422,
      data: { outcome, message: 'הודעה מהשרת על החיבור הקיים.' },
    })
    const wrapper = await mountFlow()

    await wrapper.get('input[name="morning_connect_email"]').setValue('owner@example.com')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.get('[role="alert"]').text()).toContain(title)
    expect(wrapper.get('[role="alert"]').text()).toContain('הודעה מהשרת על החיבור הקיים.')
    expect((wrapper.get('input[name="morning_connect_email"]').element as HTMLInputElement).value).toBe('owner@example.com')
    expect(wrapper.find('[role="alert"]').text()).not.toContain('שליחת בקשה חדשה')
  })

  it('offers the request for help when Morning is not available to the workspace at all', async () => {
    connectApi.options.mockResolvedValue({ data: { mode: 'unavailable' } })
    const wrapper = await mountFlow()

    expect(wrapper.text()).toContain('רוצים שהטופס יפיק מסמכים במורנינג?')
    expect(button(wrapper, 'שליחת בקשה לתמיכה')).toBeDefined()
  })

  it('shows the staff sandbox box without test switches when sandbox is all they can reach', async () => {
    connectApi.options.mockResolvedValue(options({ staff: true, environments: ['sandbox'] }))
    connectApi.request.mockResolvedValue({ outcome: 'sent', data: attempt({ environment: 'sandbox' }) })
    const wrapper = await mountFlow()

    expect(wrapper.text()).toContain('לצוות Formy בלבד')
    expect(wrapper.find('input[name="morning_connect_environment"]').exists()).toBe(false)
    expect(wrapper.find('input[name="morning_connect_probe_query"]').exists()).toBe(false)
    expect(wrapper.find('input[name="morning_connect_simulate"]').exists()).toBe(false)
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(connectApi.request).toHaveBeenCalledWith(1, expect.objectContaining({ environment: 'sandbox' }))
  })

  it('proves an address that is not the login\'s own with a code before asking Morning', async () => {
    connectApi.request
      .mockResolvedValueOnce({ outcome: 'email_code_sent', email: 'books@example.com', expires_in: 600, resend_in: 30, data: null })
      .mockResolvedValueOnce({ outcome: 'sent', data: attempt({ email: 'books@example.com' }) })
    const wrapper = await mountFlow()

    await wrapper.get('input[name="morning_connect_email"]').setValue('books@example.com')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.text()).toContain('שלחנו קוד בן 6 ספרות אל')
    expect(wrapper.text()).toContain('books@example.com')
    expect(wrapper.find('input[name="morning_connect_email"]').exists()).toBe(false)
    expect(liveRegion(wrapper)).toBe('שלחנו קוד אל books@example.com. הזינו אותו כדי להמשיך.')
    expect(wrapper.find('[data-state="current"]').text()).toContain('המייל שלכם במורנינג')

    await wrapper.get('input[name="morning_connect_code"]').setValue('123456')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(connectApi.request).toHaveBeenLastCalledWith(1, expect.objectContaining({ email: 'books@example.com', email_code: '123456' }))
    expect(wrapper.text()).toContain('שלחנו בקשת אישור אל')
    expect(wrapper.find('input[name="morning_connect_code"]').exists()).toBe(false)
  })

  it('keeps the code step open on a wrong code and says how many tries are left', async () => {
    connectApi.request
      .mockResolvedValueOnce({ outcome: 'email_code_sent', email: 'books@example.com', expires_in: 600, resend_in: 30, data: null })
      .mockRejectedValueOnce({ statusCode: 422, data: { outcome: 'email_code_invalid', attempts_left: 3 } })
    const wrapper = await mountFlow()

    await wrapper.get('input[name="morning_connect_email"]').setValue('books@example.com')
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    await wrapper.get('input[name="morning_connect_code"]').setValue('999999')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    const problem = wrapper.get('[role="alert"]')
    expect(problem.text()).toContain(OUTCOME_COPY.email_code_invalid.title)
    expect(problem.text()).toContain('נשארו עוד 3 ניסיונות.')
    expect(wrapper.find('input[name="morning_connect_code"]').exists()).toBe(true)
  })

  it('sends a new code, or goes back to change the address, from the code step', async () => {
    connectApi.request
      .mockResolvedValueOnce({ outcome: 'email_code_sent', email: 'books@example.com', expires_in: 600, resend_in: 30, data: null })
      .mockResolvedValueOnce({ outcome: 'email_code_sent', email: 'books@example.com', expires_in: 600, resend_in: 30, data: null })
    const wrapper = await mountFlow()

    await wrapper.get('input[name="morning_connect_email"]').setValue('books@example.com')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    await button(wrapper, 'שליחת קוד חדש')!.trigger('click')
    await flushPromises()
    expect(connectApi.request).toHaveBeenLastCalledWith(1, expect.not.objectContaining({ email_code: expect.anything() }))
    expect(wrapper.text()).toContain('שלחנו קוד חדש. השתמשו בקוד מהמייל האחרון.')

    await button(wrapper, 'שינוי מייל')!.trigger('click')
    expect(wrapper.find('input[name="morning_connect_email"]').exists()).toBe(true)
    expect(wrapper.find('input[name="morning_connect_code"]').exists()).toBe(false)
  })

  it.each(['email_code_expired', 'email_code_locked', 'email_code_cooldown', 'email_code_throttled'])(
    'explains %s on the code step', async (outcome) => {
      connectApi.request
        .mockResolvedValueOnce({ outcome: 'email_code_sent', email: 'books@example.com', expires_in: 600, resend_in: 30, data: null })
        .mockRejectedValueOnce({ statusCode: outcome.endsWith('cooldown') || outcome.endsWith('throttled') ? 429 : 422, data: { outcome } })
      const wrapper = await mountFlow()

      await wrapper.get('input[name="morning_connect_email"]').setValue('books@example.com')
      await wrapper.get('form').trigger('submit')
      await flushPromises()
      await wrapper.get('input[name="morning_connect_code"]').setValue('123456')
      await wrapper.get('form').trigger('submit')
      await flushPromises()

      expect(wrapper.get('[role="alert"]').text()).toContain(OUTCOME_COPY[outcome].title)
      expect(wrapper.find('input[name="morning_connect_code"]').exists()).toBe(true)
    },
  )

  it('comes back to the code step after a reload, and to it when a code went out moments ago', async () => {
    connectApi.options.mockResolvedValue(options({ email_code: { email: 'books@example.com', expires_in: 420 } }))
    const reloaded = await mountFlow()
    expect(reloaded.find('input[name="morning_connect_code"]').exists()).toBe(true)
    expect(reloaded.text()).toContain('books@example.com')

    connectApi.options.mockResolvedValue(options())
    connectApi.request.mockRejectedValueOnce({ statusCode: 429, data: { outcome: 'email_code_cooldown', email: 'books@example.com', retry_after: 30 } })
    const again = await mountFlow()
    await again.get('input[name="morning_connect_email"]').setValue('books@example.com')
    await again.get('form').trigger('submit')
    await flushPromises()

    expect(again.find('input[name="morning_connect_code"]').exists()).toBe(true)
    expect(again.get('[role="alert"]').text()).toContain(OUTCOME_COPY.email_code_cooldown.title)
  })

  it('reads out a new code being sent', async () => {
    connectApi.request
      .mockResolvedValueOnce({ outcome: 'email_code_sent', email: 'books@example.com', expires_in: 600, resend_in: 30, data: null })
      .mockResolvedValueOnce({ outcome: 'email_code_sent', email: 'books@example.com', expires_in: 600, resend_in: 30, data: null })
    const wrapper = await mountFlow()
    await wrapper.get('input[name="morning_connect_email"]').setValue('books@example.com')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    await button(wrapper, 'שליחת קוד חדש')!.trigger('click')
    await flushPromises()

    expect(liveRegion(wrapper)).toBe('שלחנו קוד חדש אל books@example.com.')
  })

  it('asks for a code when sending a request again needs one, and keeps it a reconnect', async () => {
    connectApi.options.mockResolvedValue(options({ attempt: attempt({ reconnect_connection_id: 5 }) }))
    connectApi.resend.mockResolvedValue({ outcome: 'email_code_sent', email: 'owner@example.com', expires_in: 600, resend_in: 30, reconnect_connection_id: 5, data: null })
    connectApi.request.mockResolvedValue({ outcome: 'sent', data: attempt({ id: 9, reconnect_connection_id: 5 }) })
    const wrapper = await mountFlow()

    await button(wrapper, 'שליחה מחדש')!.trigger('click')
    await flushPromises()
    expect(wrapper.find('input[name="morning_connect_code"]').exists()).toBe(true)

    await wrapper.get('input[name="morning_connect_code"]').setValue('654321')
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(connectApi.request).toHaveBeenCalledWith(1, expect.objectContaining({ email: 'owner@example.com', email_code: '654321', reconnect_connection_id: 5 }))
    expect(wrapper.text()).toContain('המסך מתעדכן לבד')
  })
})
