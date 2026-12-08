import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  emailAutomationStatusColor,
  emailAutomationStatusIcon,
  emailAutomationStepIcon,
  emailAutomationRunReasonLabel,
  emailWaitLabel,
  emailFunnelShare,
} from '../../lib/backoffice/emails.js'

const list = readFileSync(
  resolve(__dirname, '../../pages/admin/emails/automations/index.vue'),
  'utf8',
)

const builder = readFileSync(
  resolve(__dirname, '../../pages/admin/emails/automations/[uuid].vue'),
  'utf8',
)

const he = JSON.parse(readFileSync(resolve(__dirname, '../../i18n/lang/he.json'), 'utf8'))
const en = JSON.parse(readFileSync(resolve(__dirname, '../../i18n/lang/en.json'), 'utf8'))

describe('automation status presentation', () => {
  it('does not let shadow share a colour with paused', () => {
    // The two are opposites in the only way that matters: paused is doing
    // nothing, shadow is enrolling people and deciding what it would have sent.
    expect(emailAutomationStatusColor('shadow')).not.toBe(
      emailAutomationStatusColor('paused'),
    )
    expect(emailAutomationStatusColor('active')).toBe('success')
  })

  it('falls back rather than rendering an empty badge for an unknown status', () => {
    expect(emailAutomationStatusColor('something_new')).toBe('neutral')
    expect(emailAutomationStatusIcon('something_new')).toContain('i-heroicons-')
    expect(emailAutomationStepIcon('something_new')).toContain('i-heroicons-')
  })
})

describe('wait labels', () => {
  const t = (key: string, args: Record<string, number>) => `${key}:${args.count}`

  it('picks the largest unit that divides evenly', () => {
    // 4320 minutes is unreadable, and misreading three days as three hours is
    // a mistake with a customer on the other end.
    expect(emailWaitLabel(4320, t)).toContain('wait_days:3')
    expect(emailWaitLabel(180, t)).toContain('wait_hours:3')
    expect(emailWaitLabel(45, t)).toContain('wait_minutes:45')
  })

  describe('run explanations', () => {
    it.each([
      'activation_form_unavailable', 'verification_recipient_ineligible', 'template_unavailable:lifecycle.welcome',
      'condition:2', 'event:user.subscribed', 'step', 'automation_deleted', 'activation_without_replay',
    ])('localizes %s while preserving its detail', (reason) => {
      for (const locale of [he, en]) {
        const messages: Record<string, string> = locale.admin.backoffice.email_automations.run_reasons
        const getMessage = (key: string) => messages[key.slice(key.lastIndexOf('.') + 1)]
        const value = emailAutomationRunReasonLabel(reason,
          (key: string, args: { detail: string }) => getMessage(key).replace('{detail}', args.detail),
          (key: string) => Boolean(getMessage(key)),
        )
        expect(value).toBeTruthy()
        expect(value).not.toBe(reason)
        if (reason.includes(':')) expect(value).toContain(reason.slice(reason.indexOf(':') + 1))
      }
    })

    it('keeps unrecognized failure text available to the operator', () => {
      expect(emailAutomationRunReasonLabel('Provider error: timeout', () => '', () => false))
        .toBe('Provider error: timeout')
      expect(emailAutomationRunReasonLabel(null, () => '', () => false)).toBe('')
    })
  })

  it('treats a day boundary as days rather than 24 hours', () => {
    expect(emailWaitLabel(1440, t)).toContain('wait_days:1')
  })
})

describe('funnel share', () => {
  it('returns null for an empty journey instead of drawing a bar at zero', () => {
    // A zero-width bar reads as failure; "no runs yet" reads as no runs yet.
    expect(emailFunnelShare(0, 0)).toBeNull()
    expect(emailFunnelShare(5, 10)).toBe(50)
  })
})

describe('the automations list', () => {
  it('surfaces work in flight, not just the journeys themselves', () => {
    // A list of journeys cannot tell an operator whether the scheduler is
    // running. An overdue count can.
    expect(list).toContain('active_runs')
    expect(list).toContain('due_now')
  })

  it('tints the overdue count only when it is non-zero', () => {
    expect(list).toMatch(/due_now \?\? 0\) > 0\s*\n?\s*\?\s*'text-amber-600 dark:text-amber-400'/)
  })

  it('refuses to offer delete on a shipped journey', () => {
    // The next import would recreate it, so the delete would read as data loss
    // when it was really a no-op.
    expect(list).toContain('row.is_system')
    expect(list).toMatch(/row\.is_system\s*\n?\s*\?\s*\[\]/)
  })

  it('shows the journey as a sequence rather than a name alone', () => {
    expect(list).toContain('step.summary')
    expect(list).toContain('emailAutomationStepIcon(step.type)')
  })
})

describe('the automation builder', () => {
  it('converts waits to minutes on the way out and back on the way in', () => {
    expect(builder).toContain('const splitWait')
    expect(builder).toContain('const toMinutes')
    expect(builder).toContain("step.wait_unit === 'days'")
  })

  it('sends null rather than an empty array when a step has no conditions', () => {
    // An empty array and "no conditions" mean the same thing to the engine, but
    // only one of them round-trips cleanly through the export.
    expect(builder).toContain('step.conditions?.length ? step.conditions : null')
  })

  it('offers conditions on send steps, not only on condition steps', () => {
    // Attaching the check to the send is what makes "still true at delivery"
    // the default rather than an extra step somebody has to remember.
    expect(builder).toContain("step.type !== 'exit'")
    expect(builder).toContain('conditions_hint')
  })

  it('explains what shadow means where an operator would promote out of it', () => {
    expect(builder).toContain('shadow_notice')
    expect(builder).toContain('automation-promote')
  })

  it('blocks saving a journey with no steps', () => {
    expect(builder).toContain('draft.steps.length')
    expect(builder).toContain(':disabled="!canSave"')
  })

  it('locks the key of a shipped journey', () => {
    // Renaming it would make the next import create a second copy rather than
    // update this one.
    expect(builder).toContain(':disabled="Boolean(automation?.is_system)"')
  })

  it('shows the trigger\'s variables so an author is not guessing', () => {
    expect(builder).toContain('selectedTrigger')
    expect(builder).toContain('variable.key')
  })
})

describe('automation translations', () => {
  const keys = [
    'title',
    'shadow_notice',
    'conditions_hint',
    'exit_hint',
    'funnel_sent',
    'funnel_not_sent',
    'funnel_stopped',
    'funnel_opened',
    'funnel_clicked',
    'funnel_converted',
    'goal_label',
    'goal_hint',
    'goal_none',
    'goal_window_label',
    'goal_window_hint',
    'section_conversion',
    'conversion_enrolled',
    'conversion_converted',
    'conversion_rate',
    'conversion_goal_note',
    'wait_days',
    'in_flight',
    'due_now',
  ]

  it.each(keys)('has %s in both locales', (key) => {
    expect(he.admin.backoffice.email_automations[key]).toBeTruthy()
    expect(en.admin.backoffice.email_automations[key]).toBeTruthy()
  })

  it.each(['draft', 'shadow', 'active', 'paused'])(
    'names the %s status in both locales',
    (status) => {
      expect(he.admin.backoffice.email_automations.status[status]).toBeTruthy()
      expect(en.admin.backoffice.email_automations.status[status]).toBeTruthy()
    },
  )

  it.each(['wait', 'send', 'condition', 'exit'])(
    'names the %s step type in both locales',
    (type) => {
      expect(he.admin.backoffice.email_automations.step_type[type]).toBeTruthy()
      expect(en.admin.backoffice.email_automations.step_type[type]).toBeTruthy()
    },
  )

  it('keeps the count placeholder in the pluralised labels', () => {
    for (const locale of [he, en]) {
      for (const key of ['wait_days', 'wait_hours', 'wait_minutes', 'funnel_sent']) {
        expect(locale.admin.backoffice.email_automations[key]).toContain('{count}')
      }
    }
  })
})

describe('the goal a journey is measured against', () => {
  it('offers a goal and a window in the builder', () => {
    expect(builder).toContain('data-testid="automation-goal"')
    expect(builder).toContain('data-testid="automation-goal-window"')
  })

  /**
   * Blank means "use the default", and the API fills it in. Sending 0 would be
   * a real window of zero hours, which converts nothing and looks like the
   * feature is broken.
   */
  it('sends no window rather than a zero one', () => {
    expect(builder).toContain('goal_window_hours: draft.goal_event ? draft.goal_window_hours || null : null')
  })

  it('clears the window when the goal is removed', () => {
    expect(builder).toContain("goal_event: draft.goal_event || null")
  })

  it('only shows the conversion card once a goal exists', () => {
    expect(builder).toContain('v-if="!isNew && conversion.goal_event"')
  })

  it('names the window the rate was measured over', () => {
    for (const locale of [he, en]) {
      const note = locale.admin.backoffice.email_automations.conversion_goal_note
      expect(note).toContain('{event}')
      expect(note).toContain('{hours}')
    }
  })

  it('surfaces the reached-but-not-emailed gap, which nothing else shows', () => {
    expect(builder).toContain('row.not_sent')
    for (const locale of [he, en]) {
      expect(locale.admin.backoffice.email_automations.funnel_not_sent).toContain('{count}')
    }
  })

  /**
   * A rate of null means "nothing was sent", which must not render as 0%.
   * Testing for an explicit null check rather than truthiness stops a future
   * edit from collapsing the two.
   */
  it('distinguishes a missing rate from a zero one', () => {
    expect(builder).toContain('row.open_rate !== null')
    expect(builder).toContain('row.click_rate !== null')
  })
})

describe('detail page data plumbing', () => {
  const broadcastDetail = readFileSync(
    resolve(__dirname, '../../pages/admin/emails/broadcasts/[uuid].vue'),
    'utf8',
  )

  // Both `show` routes call `->additional(...)`, which makes Laravel wrap the
  // resource in `data` even though the app calls `JsonResource::withoutWrapping()`.
  // Reading the envelope as if it were the record loads a blank editor over a
  // real automation, and every field reads `undefined` without erroring.
  it('unwraps the data envelope on the automation editor', () => {
    expect(builder).toContain('record.value?.data ?? record.value')
  })

  it('unwraps the data envelope on the broadcast editor', () => {
    expect(broadcastDetail).toContain('record.value?.data ?? record.value')
  })

  // `meta` and `engagement` are siblings of `data`, not children, so these must
  // keep reading the envelope.
  it('still reads meta and engagement off the envelope', () => {
    expect(builder).toContain('record.value?.meta?.funnel')
    expect(broadcastDetail).toContain('record.value?.engagement')
  })
})

describe('quiet hours editor', () => {
  it('offers the three states the API accepts', () => {
    for (const mode of ['inherit', 'off', 'custom']) {
      expect(he.admin.backoffice.email_automations.quiet_mode[mode]).toBeTruthy()
      expect(en.admin.backoffice.email_automations.quiet_mode[mode]).toBeTruthy()
    }
  })

  // A half-filled window is rejected by the API, so the editor must always send
  // both hours or neither.
  it('sends both hours together or neither', () => {
    expect(builder).toContain("if (draft.quiet_mode === 'off') return { enabled: false }")
    expect(builder).toContain('start: draft.quiet_start, end: draft.quiet_end')
  })

  it('names the inherited window instead of hardcoding hours', () => {
    expect(builder).toContain('default_quiet_hours')
    expect(he.admin.backoffice.email_automations.quiet_hint_inherit).toContain('{start}')
  })
})
