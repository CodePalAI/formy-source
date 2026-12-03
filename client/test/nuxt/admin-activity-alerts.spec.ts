// @vitest-environment nuxt
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'

/**
 * The live alerts on the users console are the one feature where being wrong is
 * loud: a duplicate event is a duplicate chime, a mute that does not persist is
 * a mute an operator has to re-apply after every reload, and a poll that keeps
 * firing after auto-refresh is switched off is a console that pings at a table
 * the operator deliberately froze.
 */

const pulse = vi.hoisted(() => ({
  calls: [] as Array<Record<string, unknown> | undefined>,
  responses: [] as Array<Record<string, unknown>>,
}))

vi.mock('~/api/backoffice', () => ({
  backofficeApi: {
    activityPulse: (params: Record<string, unknown> | undefined) => {
      pulse.calls.push(params)
      const next = pulse.responses.shift()
      return Promise.resolve(next ?? { generated_at: '2026-01-01T00:00:00+00:00', events: [] })
    },
  },
}))

const cues = vi.hoisted(() => ({ played: [] as string[] }))

vi.mock('~/lib/backoffice/activity-sounds.js', () => ({
  SOUND_EVENT_TYPES: ['user_registered', 'form_created', 'email_verified'],
  playActivityCue: (type: string) => {
    cues.played.push(type)
    return true
  },
}))

import { useBackofficeActivityAlerts, ALERT_SOUND_TYPES } from '../../composables/useBackofficeActivityAlerts.js'
import { useBackofficeActivityFeed } from '../../composables/useBackofficeActivityFeed.js'
import {
  activityAccountName,
  activityBatchDescription,
  activityDescription,
  activityFormName,
} from '../../lib/backoffice/activity-events.js'

beforeEach(() => {
  window.localStorage.clear()
  pulse.calls.length = 0
  pulse.responses.length = 0
  cues.played.length = 0
})

describe('activity alert sound preferences', () => {
  it('plays every cue by default', () => {
    const alerts = useBackofficeActivityAlerts()

    expect(ALERT_SOUND_TYPES).toContain('user_registered')
    for (const type of ALERT_SOUND_TYPES) {
      expect(alerts.play(type)).toBe(true)
    }
    expect(cues.played).toEqual([...ALERT_SOUND_TYPES])
  })

  it('has no cue for responses, which are toast-only', () => {
    const alerts = useBackofficeActivityAlerts()

    expect(ALERT_SOUND_TYPES).not.toContain('submission_received')
    expect(alerts.play('submission_received')).toBe(false)
    expect(cues.played).toEqual([])
  })

  it('silences a single event without touching the others', () => {
    const alerts = useBackofficeActivityAlerts()
    alerts.load()

    alerts.toggleSound('form_created')

    expect(alerts.play('form_created')).toBe(false)
    expect(alerts.play('user_registered')).toBe(true)
    expect(alerts.isFullyMuted.value).toBe(false)
    expect(alerts.activeSoundCount.value).toBe(ALERT_SOUND_TYPES.length - 1)
  })

  it('mutes everything at once and reports it', () => {
    const alerts = useBackofficeActivityAlerts()
    alerts.load()

    alerts.setMuted(true)

    for (const type of ALERT_SOUND_TYPES) expect(alerts.play(type)).toBe(false)
    expect(alerts.isFullyMuted.value).toBe(true)
    // The per-event choice survives the master mute, so unmuting restores the
    // operator's own selection rather than turning everything back on.
    expect(alerts.isSoundEnabledRaw('user_registered')).toBe(true)
  })

  it('remembers the choice across reloads', () => {
    const first = useBackofficeActivityAlerts()
    first.load()
    first.toggleSound('email_verified')
    first.setMuted(false)

    const second = useBackofficeActivityAlerts()
    second.load()

    expect(second.isSoundEnabledRaw('email_verified')).toBe(false)
    expect(second.isSoundEnabledRaw('user_registered')).toBe(true)
  })

  it('remembers a master mute across reloads', () => {
    const first = useBackofficeActivityAlerts()
    first.load()
    first.setMuted(true)

    const second = useBackofficeActivityAlerts()
    second.load()

    expect(second.muted.value).toBe(true)
    expect(second.play('user_registered')).toBe(false)
  })

  it('falls back to audible defaults when the stored value is corrupt', () => {
    window.localStorage.setItem('formy:backoffice:activity-alerts', '{not json')

    const alerts = useBackofficeActivityAlerts()
    alerts.load()

    expect(alerts.muted.value).toBe(false)
    expect(alerts.play('user_registered')).toBe(true)
  })
})

describe('activity feed polling', () => {
  function runInScope(fn: () => void) {
    const scope = effectScope()
    scope.run(fn)
    return scope
  }

  /** Lets the in-flight baseline poll settle before the test drives the next one. */
  function flush() {
    return new Promise((resolve) => setTimeout(resolve, 0))
  }

  it('establishes a baseline without a cursor and then polls with one', async () => {
    pulse.responses.push({ generated_at: '2026-05-01T10:00:00+00:00', events: [] })
    pulse.responses.push({ generated_at: '2026-05-01T10:00:30+00:00', events: [] })

    const enabled = ref(true)
    let feed: ReturnType<typeof useBackofficeActivityFeed> | null = null
    const scope = runInScope(() => {
      feed = useBackofficeActivityFeed(enabled, {})
    })

    await nextTick()
    await flush()

    expect(pulse.calls[0]).toEqual({})

    await feed!.poll()
    expect(pulse.calls[1]).toEqual({ since: '2026-05-01T10:00:00+00:00' })

    scope.stop()
  })

  it('reports each event exactly once even if the window overlaps', async () => {
    const event = { type: 'user_registered', key: 'user_registered:7', at: '2026-05-01T10:00:10+00:00' }

    pulse.responses.push({ generated_at: '2026-05-01T10:00:00+00:00', events: [] })
    pulse.responses.push({ generated_at: '2026-05-01T10:00:30+00:00', events: [event] })
    pulse.responses.push({ generated_at: '2026-05-01T10:01:00+00:00', events: [event] })

    const seen: unknown[][] = []
    const enabled = ref(true)
    let feed: ReturnType<typeof useBackofficeActivityFeed> | null = null
    const scope = runInScope(() => {
      feed = useBackofficeActivityFeed(enabled, { onEvents: (events: unknown[]) => seen.push(events) })
    })

    await nextTick()
    await flush()

    await feed!.poll()
    await feed!.poll()

    expect(seen).toHaveLength(1)
    expect(seen[0]).toHaveLength(1)

    scope.stop()
  })

  it('does not poll while alerts are disabled', async () => {
    const enabled = ref(false)
    const scope = runInScope(() => {
      useBackofficeActivityFeed(enabled, {})
    })

    await nextTick()
    await flush()

    expect(pulse.calls).toHaveLength(0)

    scope.stop()
  })

  it('swallows a failed poll rather than surfacing an error', async () => {
    const enabled = ref(true)
    let feed: ReturnType<typeof useBackofficeActivityFeed> | null = null
    const scope = runInScope(() => {
      feed = useBackofficeActivityFeed(enabled, {})
    })

    await nextTick()
    await flush()

    pulse.responses.push({ get generated_at(): string { throw new Error('boom') } } as never)

    await expect(feed!.poll()).resolves.toEqual([])

    scope.stop()
  })
})

/**
 * What an alert actually says. An operator acts on an event by opening the
 * form or the account behind it, so a line that names neither ("New response
 * received", "3 events") costs them a lookup before they can do anything.
 */
describe('activity alert wording', () => {
  const MESSAGES: Record<string, string> = {
    'admin.backoffice.alerts.subject_form': 'Form: {form}',
    'admin.backoffice.alerts.subject_account': 'Account: {user}',
    'admin.backoffice.alerts.subjects_more': '{subjects} and 1 more | {subjects} and {count} more',
    'admin.backoffice.alerts.batch_count': 'One event | {count} events',
    'admin.backoffice.alerts.unknown_subject': 'Unnamed',
  }

  /** Stands in for vue-i18n: pipe-separated plurals plus `{named}` slots. */
  function t(key: string, named: Record<string, unknown> = {}, plural?: number) {
    const message = MESSAGES[key] ?? key
    const forms = message.split(' | ')
    const chosen = forms.length > 1 ? (plural === 1 ? forms[0] : forms[1]) : forms[0]

    return chosen.replace(/\{(\w+)\}/g, (_match, name) => String(named[name] ?? ''))
  }

  const submission = {
    type: 'submission_received',
    key: 'submission_received:1',
    label: 'Expense report',
    actor: 'Dana Cohen',
  }

  it('names the form and the account on a response', () => {
    expect(activityDescription(t, submission)).toBe('Form: Expense report · Account: Dana Cohen')
  })

  it('names the form and the account on a new form', () => {
    expect(activityDescription(t, {
      type: 'form_created',
      label: 'Lead capture',
      actor: 'Noa Levi',
    })).toBe('Form: Lead capture · Account: Noa Levi')
  })

  it('reads a sign-up as an account, with no form half', () => {
    expect(activityDescription(t, { type: 'user_registered', label: 'Dana Cohen' }))
      .toBe('Account: Dana Cohen')
    expect(activityFormName({ type: 'user_registered', label: 'Dana Cohen' })).toBeNull()
    expect(activityAccountName({ type: 'user_registered', label: 'Dana Cohen' })).toBe('Dana Cohen')
  })

  it('still names an untitled form, and drops an account it cannot name', () => {
    expect(activityDescription(t, { type: 'submission_received', label: null, actor: null }))
      .toBe('Form: Unnamed')
  })

  it('keeps the detail when a batch shares one form and account', () => {
    expect(activityBatchDescription(t, [submission, { ...submission, key: 'submission_received:2' }]))
      .toBe('2 events · Form: Expense report · Account: Dana Cohen')
  })

  it('lists the distinct forms when a batch spans several', () => {
    expect(activityBatchDescription(t, [
      submission,
      { ...submission, key: 'submission_received:2', label: 'Contact us', actor: 'Noa Levi' },
    ])).toBe('2 events · Expense report, Contact us')
  })

  it('caps a long list rather than turning the toast into a paragraph', () => {
    const events = ['A', 'B', 'C', 'D', 'E'].map((title, index) => ({
      ...submission,
      key: `submission_received:${index}`,
      label: title,
    }))

    expect(activityBatchDescription(t, events)).toBe('5 events · A, B, C and 2 more')
  })

  it('drops the count for a single event', () => {
    expect(activityBatchDescription(t, [submission])).toBe('Form: Expense report · Account: Dana Cohen')
  })
})
