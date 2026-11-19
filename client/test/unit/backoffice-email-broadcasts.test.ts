import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  emailBroadcastActions,
  emailBroadcastEtaMinutes,
  emailBroadcastProgress,
  emailBroadcastReasonLabel,
  emailBroadcastStatusColor,
  emailBroadcastStatusIcon,
  emailFilterLabel,
  emailRecipientStatusColor,
} from '../../lib/backoffice/emails.js'

const list = readFileSync(
  resolve(__dirname, '../../pages/admin/emails/broadcasts/index.vue'),
  'utf8',
)

const composer = readFileSync(
  resolve(__dirname, '../../pages/admin/emails/broadcasts/[uuid].vue'),
  'utf8',
)
const review = readFileSync(resolve(__dirname, '../../components/backoffice/emails/BroadcastReview.vue'), 'utf8')
const inspection = readFileSync(resolve(__dirname, '../../components/backoffice/emails/AudienceInspection.vue'), 'utf8')

// The clause editor is shared with the saved-audience screen, so the rules
// about how a filter is edited are asserted against the component rather than
// against whichever page happens to mount it.
const audienceBuilder = readFileSync(
  resolve(__dirname, '../../components/backoffice/emails/AudienceBuilder.vue'),
  'utf8',
)

const api = readFileSync(resolve(__dirname, '../../api/backoffice.js'), 'utf8')

const he = JSON.parse(readFileSync(resolve(__dirname, '../../i18n/lang/he.json'), 'utf8'))
const en = JSON.parse(readFileSync(resolve(__dirname, '../../i18n/lang/en.json'), 'utf8'))

describe('broadcast status presentation', () => {
  it('gives the one status that is actively mailing people its own accent', () => {
    // A screen with a live campaign on it should not look like one without.
    expect(emailBroadcastStatusColor('sending')).toBe('primary')
    expect(emailBroadcastStatusColor('sending')).not.toBe(emailBroadcastStatusColor('sent'))
    expect(emailBroadcastStatusColor('sending')).not.toBe(emailBroadcastStatusColor('draft'))
  })

  it('does not let a finished campaign share a colour with a cancelled one', () => {
    expect(emailBroadcastStatusColor('sent')).not.toBe(emailBroadcastStatusColor('cancelled'))
  })

  it('falls back rather than rendering an empty badge for an unknown status', () => {
    expect(emailBroadcastStatusColor('something_new')).toBe('neutral')
    expect(emailBroadcastStatusIcon('something_new')).toContain('i-heroicons-')
    expect(emailRecipientStatusColor('something_new')).toBe('neutral')
  })

  it('distinguishes a skipped recipient from a failed one', () => {
    // Skipped is a decision the system made on purpose; failed is a problem.
    expect(emailRecipientStatusColor('skipped')).not.toBe(emailRecipientStatusColor('failed'))
  })
  it('makes uncertain acceptance an investigation state, not a successful send', () => {
    expect(emailRecipientStatusColor('uncertain')).toBe('warning')
    expect(emailRecipientStatusColor('uncertain')).not.toBe(emailRecipientStatusColor('sent'))
  })
})

describe('available actions', () => {
  it('offers no transitions on a campaign that has finished', () => {
    // A menu that offers "send" on a sent campaign is a menu that 422s.
    expect(emailBroadcastActions('sent')).toEqual([])
    expect(emailBroadcastActions('cancelled')).toEqual([])
  })

  describe('recipient and stop reasons', () => {
    it.each(['suppressed', 'cancelled', 'stopped_by_admin', 'template_unavailable', 'user_unavailable', 'user_blocked', 'user_email_changed'])(
      'translates %s in both supported locales',
      (reason) => {
        for (const locale of [he, en]) {
          const messages = locale.admin.backoffice.email_broadcasts.reasons
          const lookup = (key: string) => messages[key.slice(key.lastIndexOf('.') + 1)]
          expect(emailBroadcastReasonLabel(reason, lookup, (key: string) => Boolean(lookup(key))))
            .toBe(messages[reason])
          expect(messages[reason]).toBeTruthy()
          expect(messages[reason]).not.toBe(reason)
        }
      },
    )

    it('preserves a custom operator reason without displaying an untranslated key', () => {
      expect(emailBroadcastReasonLabel('Paused for a copy review', () => '', () => false))
        .toBe('Paused for a copy review')
      expect(emailBroadcastReasonLabel(null, () => '', () => false)).toBe('')
    })
  })

  it('never offers send on a campaign that is already sending', () => {
    expect(emailBroadcastActions('sending')).not.toContain('send')
    expect(emailBroadcastActions('sending')).toContain('pause')
    expect(emailBroadcastActions('sending')).toContain('stop')
  })

  it('lets a paused campaign resume or stop, but not restart from scratch', () => {
    expect(emailBroadcastActions('paused')).toEqual(['resume', 'stop'])
  })

  it('offers an escape from a schedule that was set by mistake', () => {
    expect(emailBroadcastActions('scheduled')).toContain('unschedule')
  })

  it('returns an array for a status it has never heard of', () => {
    expect(emailBroadcastActions('something_new')).toEqual([])
  })
})

describe('progress', () => {
  it('returns null before the audience is locked instead of a bar at zero', () => {
    // 0% on a campaign that has not started reads as one that has stalled.
    expect(emailBroadcastProgress({ total_recipients: 0 })).toBeNull()
    expect(emailBroadcastProgress(null)).toBeNull()
  })

  it('counts skipped and failed as resolved, not as outstanding work', () => {
    // Otherwise a campaign where everybody was suppressed sits at 0% forever
    // and looks stuck when it is actually finished.
    expect(
      emailBroadcastProgress({
        total_recipients: 100,
        sent_count: 40,
        skipped_count: 30,
        failed_count: 30,
      }),
    ).toBe(100)
  })

  it('reads a half-finished send as half finished', () => {
    expect(emailBroadcastProgress({ total_recipients: 200, sent_count: 100 })).toBe(50)
  })
  it('does not leave indeterminate recipients in the automatically retryable backlog', () => {
    expect(emailBroadcastProgress({ total_recipients: 4, sent_count: 1, failed_count: 1, skipped_count: 1, uncertain_count: 1 })).toBe(100)
  })
})

describe('eta', () => {
  it('counts the minimum scheduler batches for runnable work', () => {
    expect(emailBroadcastEtaMinutes({ throttle_per_minute: 60, remaining: 300 })).toBe(5)
  })

  it('rounds up, so the estimate is never optimistic', () => {
    expect(emailBroadcastEtaMinutes({ throttle_per_minute: 60, remaining: 61 })).toBe(2)
  })

  it('has nothing to say when there is nothing left or no rate', () => {
    expect(emailBroadcastEtaMinutes({ throttle_per_minute: 60, remaining: 0 })).toBeNull()
    expect(emailBroadcastEtaMinutes({ throttle_per_minute: 0, remaining: 10 })).toBeNull()
    expect(emailBroadcastEtaMinutes({ throttle_per_minute: 60, remaining: -1 })).toBeNull()
    expect(emailBroadcastEtaMinutes({ throttle_per_minute: -1, remaining: 60 })).toBeNull()
    expect(emailBroadcastEtaMinutes(null)).toBeNull()
  })

  it('keeps eight accepted plus two uncertain recipients fully processed without an automatic-retry estimate', () => {
    const campaign = { total_recipients: 10, sent_count: 8, uncertain_count: 2, remaining: 0, throttle_per_minute: 1 }
    expect(emailBroadcastProgress(campaign)).toBe(100)
    expect(emailBroadcastEtaMinutes(campaign)).toBeNull()
    expect(emailBroadcastEtaMinutes({ ...campaign, total_recipients: 11, remaining: 1 })).toBe(1)
  })
})

describe('filter labels', () => {
  const t = (key: string, args: Record<string, string>) => `${key}:${args.filter}`
  const catalog = {
    plan: { label: 'Subscription plan' },
    forms_count: { label: 'Number of forms' },
    has_submissions: { label: 'Has received a submission' },
  }

  it('reads a false clause as a negation rather than as the plain label', () => {
    // "Has received a submission" and "has NOT received a submission" select
    // opposite halves of the user base.
    expect(emailFilterLabel({ key: 'has_submissions', value: false }, catalog, t)).toContain(
      'filter_not',
    )
    expect(emailFilterLabel({ key: 'has_submissions', value: true }, catalog, t)).toBe(
      'Has received a submission',
    )
  })

  it('spells out both ends of a range', () => {
    const label = emailFilterLabel(
      { key: 'forms_count', value: { min: 1, max: 5 } },
      catalog,
      t,
    )
    expect(label).toContain('1')
    expect(label).toContain('5')
  })

  it('handles a range with only one end set', () => {
    expect(emailFilterLabel({ key: 'forms_count', value: { min: 3 } }, catalog, t)).toContain('3')
    expect(emailFilterLabel({ key: 'forms_count', value: {} }, catalog, t)).toBe('Number of forms')
  })

  it('lists the selected values of a multi-select', () => {
    expect(emailFilterLabel({ key: 'plan', value: ['pro', 'enterprise'] }, catalog, t)).toContain(
      'pro, enterprise',
    )
  })

  it('falls back to the raw key for a filter the catalogue does not describe', () => {
    expect(emailFilterLabel({ key: 'invented', value: true }, {}, t)).toBe('invented')
  })
})

describe('the broadcasts list', () => {
  it('surfaces what is moving now, not just the campaigns themselves', () => {
    // A list of names cannot tell an operator whether a send is in flight.
    expect(list).toContain('in_flight')
    expect(list).toContain('pending_recipients')
  })

  it('tints the overdue count only when it is non-zero', () => {
    // Non-zero for more than a minute means the scheduler is not running, and
    // nothing else on the screen would show that.
    expect(list).toMatch(/overdue \?\? 0\) > 0\s*\n?\s*\?\s*'text-amber-600 dark:text-amber-400'/)
  })

  it('polls while a campaign may be in flight', () => {
    expect(list).toContain('refetchInterval')
  })

  it('hides the progress bar until there is a denominator', () => {
    expect(list).toContain('row.progress !== null')
    expect(list).toContain('not_started')
  })

  it('drives the row menu from the status rather than a fixed list', () => {
    expect(list).toContain('emailBroadcastActions(row.status)')
  })

  it('refuses to offer delete on a campaign that is mid-send', () => {
    // Deleting the row would strand the recipients and lose the record of who
    // had already been mailed.
    expect(list).toMatch(/row\.status === 'sending'\s*\n?\s*\?\s*\[\]/)
  })

  it('keeps scheduling out of the row menu, because it needs a time', () => {
    expect(list).toContain("action !== 'schedule'")
  })
})

describe('the broadcast composer', () => {
  it('says plainly that saving does not send', () => {
    expect(composer).toContain('composer_hint')
  })

  it('routes launch actions through saved review and stopping through protected confirmation', () => {
    expect(composer).toContain("['send', 'schedule', 'resume'].includes(action)")
    expect(composer).toContain('BackofficeEmailsBroadcastReview')
    expect(composer).toContain('broadcast-confirm-stop')
  })

  it('puts the server-reviewed audience in the approval rather than the editable preview count', () => {
    expect(review).toContain(':preview="review.audience"')
    expect(review).toContain('reviewFingerprint: review.value.fingerprint')
  })

  it('never offers a native unknown-size send confirmation or bypasses review from the list', () => {
    expect(composer).not.toContain('confirm.send_unknown')
    expect(list).not.toContain('confirm.send_unknown')
    expect(list).toContain("if (!['pause', 'unschedule'].includes(action)")
    expect(review).toContain(':disabled="!canConfirm"')
  })

  it('locks the form once the campaign has started', () => {
    // Editing halfway through means two different emails under one name with
    // no record of who got which.
    expect(composer).toContain('is_editable')
    expect(composer).toContain(':disabled="!isEditable"')
  })

  it('treats a brand new campaign as editable', () => {
    expect(composer).toContain('isNew.value || Boolean(broadcast.value?.is_editable)')
  })

  it('hides the ad-hoc builder when a saved segment is chosen', () => {
    // Two visible answers to "who is this going to" is one too many, and the
    // API drops one of them on save.
    expect(composer).toContain('v-if="draft.segment_uuid"')
    expect(composer).toContain('BackofficeEmailsAudienceBuilder v-else')
    expect(composer).toContain('audience_filter: draft.segment_uuid ? null :')
  })

  it('renders filter inputs from the catalogue rather than a hard-coded list', () => {
    // An audience dimension added on the server should render here without a
    // matching change in this file.
    expect(audienceBuilder).toContain("specFor(clause.key)?.type === 'select_multiple'")
    expect(audienceBuilder).toContain("specFor(clause.key)?.type === 'range'")
    expect(audienceBuilder).toContain("specFor(clause.key)?.type === 'boolean'")
    expect(audienceBuilder).toContain("specFor(clause.key)?.type === 'ids'")
  })

  it('drops the old value when the clause field changes', () => {
    // A range value left on a boolean filter would be sent and rejected.
    expect(audienceBuilder).toContain('const resetClause')
    expect(audienceBuilder).toContain('@update:model-value="resetClause(clause, $event)"')
    expect(audienceBuilder).toContain('if (clause.key === key) return')
  })

  it('keeps a raw string for id lists so a half-typed number survives', () => {
    expect(audienceBuilder).toContain('clause.raw')
    expect(audienceBuilder).toContain('editableClauseValue')
  })

  it('re-derives the rows when the filter catalogue arrives after the value', () => {
    // The catalogue is fetched, so a saved filter is routinely hydrated before
    // the types are known. Rows built without them hold the wire value
    // verbatim, which shows an empty text field for an id list -- and the next
    // keystroke would then send an empty audience.
    expect(audienceBuilder).toContain("filter.key}:${filter.type}")
    expect(audienceBuilder).toContain('uid: clause.uid')
  })

  it('mounts the shared clause editor rather than its own copy', () => {
    // Two copies of this drift the moment the server grows a filter type.
    expect(composer).toContain('BackofficeEmailsAudienceBuilder')
    expect(composer).toContain('v-model="draft.filter"')
  })

  it('shows a sample of the audience, not only a count', () => {
    // A count alone does not catch a filter that is valid and entirely wrong.
    expect(composer).toContain('BackofficeEmailsAudienceInspection')
    expect(inspection).toContain('person.name')
    expect(inspection).toContain('`${testidPrefix}-preview-count`')
  })

  it('reports a suppressed test send as suppressed rather than as success', () => {
    // Otherwise the tester goes looking for an email that was deliberately
    // never sent.
    expect(composer).toContain('test_refused')
    expect(composer).toContain('test_uncertain')
    expect(composer).toContain('readEmailTestResult')
    expect(composer).toContain("result.outcome === 'accepted'")
  })

  it('reads engagement from the ledger payload rather than recomputing it', () => {
    expect(composer).toContain('record.value?.engagement')
    expect(composer).toContain('observed_opens')
    expect(composer).toContain('observed_clicks')
    expect(composer).toContain('confirmed_deliveries')
  })

  it('keeps an unavailable count distinct from a measured zero', () => {
    expect(composer).toContain("value === null || value === undefined ? '—'")
  })

  it('polls while the campaign detail may be moving', () => {
    expect(composer).toContain('refetchInterval')
  })

  it('blocks saving without a name and a template', () => {
    expect(composer).toContain('draft.name.trim() && draft.template_key')
    expect(composer).toContain(':disabled="!canSave"')
  })

  it('sends the schedule time as an absolute instant', () => {
    // A datetime-local value is wall-clock text; the server stores an instant.
    expect(composer).toContain('emailScheduleInstant(scheduledAt.value)')
    expect(review).toContain('scheduledAt: props.scheduledAt')
  })
})

describe('the broadcast api surface', () => {
  it('previews an audience over POST, because a filter is nested', () => {
    // A nested filter does not survive a query string intact.
    expect(api).toMatch(/previewEmailAudience:[^\n]*\n?[^\n]*apiService\.post/)
  })

  it('routes every transition through one endpoint', () => {
    expect(api).toContain('transitionEmailBroadcast')
    expect(api).not.toContain('pauseEmailBroadcast')
    expect(api).not.toContain('startEmailBroadcast')
  })

  it('exposes segments as well as campaigns', () => {
    expect(api).toContain('emailSegments')
    expect(api).toContain('createEmailSegment')
  })
})

describe('broadcast translations', () => {
  const keys = [
    'title',
    'composer_hint',
    'throttle_help',
    'segment_help',
    'filter_empty',
    'preview_people',
    'test_suppressed',
    'recipient_filter',
    'recipients_empty',
    'not_started',
    'in_flight',
    'overdue',
    'open_rate',
    'complaint_rate',
  ]

  it.each(keys)('has %s in both locales', (key) => {
    expect(he.admin.backoffice.email_broadcasts[key]).toBeTruthy()
    expect(en.admin.backoffice.email_broadcasts[key]).toBeTruthy()
  })

  it.each(['draft', 'scheduled', 'sending', 'paused', 'sent', 'cancelled'])(
    'names the %s status in both locales',
    (status) => {
      expect(he.admin.backoffice.email_broadcasts.status[status]).toBeTruthy()
      expect(en.admin.backoffice.email_broadcasts.status[status]).toBeTruthy()
    },
  )

  it.each(['pending', 'claimed', 'sent', 'skipped', 'failed'])(
    'names the %s recipient status in both locales',
    (status) => {
      expect(he.admin.backoffice.email_broadcasts.recipient_status[status]).toBeTruthy()
      expect(en.admin.backoffice.email_broadcasts.recipient_status[status]).toBeTruthy()
    },
  )

  it.each(['schedule', 'unschedule', 'send', 'pause', 'resume', 'stop'])(
    'labels and confirms the %s transition in both locales',
    (action) => {
      expect(he.admin.backoffice.email_broadcasts.action[action]).toBeTruthy()
      expect(en.admin.backoffice.email_broadcasts.action[action]).toBeTruthy()
      expect(he.admin.backoffice.email_broadcasts.transitioned[action]).toBeTruthy()
      expect(en.admin.backoffice.email_broadcasts.transitioned[action]).toBeTruthy()
    },
  )

  it('keeps every action the helper can return translatable', () => {
    // A status whose action has no label renders an empty button.
    const statuses = ['draft', 'scheduled', 'sending', 'paused', 'sent', 'cancelled']
    for (const status of statuses) {
      for (const action of emailBroadcastActions(status)) {
        expect(en.admin.backoffice.email_broadcasts.action[action]).toBeTruthy()
        expect(he.admin.backoffice.email_broadcasts.action[action]).toBeTruthy()
      }
    }
  })

  it('keeps the count placeholder in the send confirmation', () => {
    // Losing it turns "send to 5,200 people?" into "send to people?".
    for (const locale of [he, en]) {
      expect(locale.admin.backoffice.email_broadcasts.confirm.send).toContain('{count}')
      expect(locale.admin.backoffice.email_broadcasts.of_delivered).toContain('{count}')
    }
  })

  it('keeps the placeholders the composer interpolates', () => {
    for (const locale of [he, en]) {
      const block = locale.admin.backoffice.email_broadcasts
      expect(block.eta).toContain('{minutes}')
      expect(block.filter_not).toContain('{filter}')
      expect(block.stopped_reason).toContain('{reason}')
      expect(block.segment_with_size).toContain('{name}')
      expect(block.segment_with_size).toContain('{count}')
    }
  })
})
