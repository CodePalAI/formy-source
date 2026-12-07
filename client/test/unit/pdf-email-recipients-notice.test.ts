import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  getActiveEmailNotifications,
  getEmailRecipientsLabel,
} from '../../lib/integrations/email-recipients.js'
import { isolate, stripBidiControls } from '../../lib/bidi.js'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

/**
 * "Attach the PDF to email notifications" is a form-wide switch, but delivery
 * happens through Email Notification integrations configured on a *different*
 * page — and a form created normally has none. Flipping the switch on such a
 * form saves cleanly, looks enabled, and mails nobody: the exact silent no-op
 * that had a customer reporting buttons that "do nothing in practice".
 *
 * The panel now has to state which of the two situations it is in, so these
 * tests pin the distinction rather than the wording.
 */

const ROOT = resolve(__dirname, '../..')
const COMPONENT = resolve(
  ROOT,
  'components/open/forms/components/form-components/FormSubmissionSettings.vue',
)

const emailNotification = (overrides: Record<string, unknown> = {}) => ({
  id: 1,
  integration_id: 'email',
  status: 'active',
  data: { send_to: 'owner@example.com' },
  ...overrides,
})

describe('getActiveEmailNotifications', () => {
  it('is empty for a form with no integrations at all', () => {
    // The default state of every normally-created form, and the one case the
    // panel previously said nothing about.
    expect(getActiveEmailNotifications([])).toEqual([])
  })

  it('ignores integrations that are not email notifications', () => {
    // A form can have Zapier or Google Sheets wired up and still email nobody.
    const rows = [
      { integration_id: 'zapier', status: 'active' },
      { integration_id: 'google_sheets', status: 'active' },
    ]

    expect(getActiveEmailNotifications(rows)).toEqual([])
  })

  it('ignores a paused email notification', () => {
    // A disabled integration is skipped at send time, so counting it would
    // promise delivery that never happens.
    expect(getActiveEmailNotifications([emailNotification({ status: 'inactive' })]))
      .toEqual([])
  })

  it('keeps the active email notifications', () => {
    const active = emailNotification()
    const rows = [active, emailNotification({ id: 2, status: 'inactive' })]

    expect(getActiveEmailNotifications(rows)).toEqual([active])
  })

  it('survives a query that has not resolved yet', () => {
    // vue-query hands back undefined before the first fetch settles; the panel
    // must not throw while the form is still loading.
    expect(getActiveEmailNotifications(undefined as never)).toEqual([])
    expect(getActiveEmailNotifications(null as never)).toEqual([])
  })
})

describe('getEmailRecipientsLabel', () => {
  it('names a fixed recipient', () => {
    expect(stripBidiControls(getEmailRecipientsLabel([emailNotification()])))
      .toBe('owner@example.com')
  })

  it('lists recipients across several notifications', () => {
    const rows = [
      emailNotification(),
      emailNotification({ id: 2, data: { send_to: 'billing@example.com' } }),
    ]

    expect(stripBidiControls(getEmailRecipientsLabel(rows)))
      .toBe('owner@example.com, billing@example.com')
  })

  it('does not list the same address twice', () => {
    // Two notifications with different subjects legitimately share a recipient.
    const rows = [emailNotification(), emailNotification({ id: 2 })]

    expect(stripBidiControls(getEmailRecipientsLabel(rows))).toBe('owner@example.com')
  })

  it('isolates each recipient so a Hebrew sentence keeps the authored order', () => {
    // `נשלחות אל: a@x.com, b@x.com` puts bidi-neutral commas between Latin
    // runs inside an RTL paragraph. Unisolated, they take the paragraph
    // direction and the addresses render back to front.
    const rows = [
      emailNotification({ data: { send_to: 'first@example.com' } }),
      emailNotification({ id: 2, data: { send_to: 'second@example.com' } }),
    ]

    const label = getEmailRecipientsLabel(rows)

    expect(label).toBe(`${isolate('first@example.com')}, ${isolate('second@example.com')}`)
    expect(label.startsWith('\u2068')).toBe(true)
    expect(label.endsWith('\u2069')).toBe(true)
  })

  it('names the field behind a mention rather than a value it cannot know', () => {
    // A mention resolves per submission to whatever the respondent typed, so
    // the field name is the only honest thing to show while editing.
    const rows = [emailNotification({
      data: {
        send_to: '<span mention="true" mention-field-id="abc" mention-field-name="Email">Email</span>',
      },
    })]

    expect(stripBidiControls(getEmailRecipientsLabel(rows))).toBe('Email')
  })

  it('is empty when the only notification has no parseable recipient', () => {
    // Drives the generic fallback title: still truthful, just less specific.
    expect(getEmailRecipientsLabel([emailNotification({ data: { send_to: '' } })])).toBe('')
  })

  it('ignores paused notifications, matching what actually gets sent', () => {
    const rows = [
      emailNotification({ status: 'inactive', data: { send_to: 'paused@example.com' } }),
      emailNotification({ id: 2, data: { send_to: 'live@example.com' } }),
    ]

    expect(stripBidiControls(getEmailRecipientsLabel(rows))).toBe('live@example.com')
  })
})

describe('the PDF settings panel', () => {
  const source = readFileSync(COMPONENT, 'utf8')

  it('only judges recipients once the integrations are actually known', () => {
    // Without this guard a brand-new or still-loading form flashes "nobody
    // will receive this", which is alarming and wrong.
    expect(source).toContain('pdfAttachToEmails && pdfRecipientsKnown')
    expect(source).toMatch(/pdfRecipientsKnown = computed\(\s*\(\) =>\s*Boolean\(formIdForIntegrations\.value\) && !integrationsPending\.value/)
  })

  it('warns only when the form has no active email notification', () => {
    expect(source).toContain("v-if=\"pdfEmailNotifications.length === 0\"")
    expect(source).toContain('editor.form_settings.pdf.no_notifications_title')
  })

  it('links to the page where the missing notification is created', () => {
    // The whole point: the fix has to be reachable from where the problem is
    // discovered, because the two live on different screens.
    expect(source).toContain("name: 'forms-slug-show-integrations'")
    expect(source).toContain('editor.form_settings.pdf.no_notifications_cta')
  })

  it('falls back to a generic confirmation when no recipient can be named', () => {
    expect(source).toContain('editor.form_settings.pdf.notifications_title_generic')
  })
})

describe('the notice copy', () => {
  const keys = [
    'no_notifications_title',
    'no_notifications_description',
    'no_notifications_cta',
    'notifications_title',
    'notifications_title_generic',
    'notifications_cta',
  ]

  it.each(keys)('is translated in Hebrew and English: %s', (key) => {
    expect((he as any).editor.form_settings.pdf[key]).toBeTruthy()
    expect((en as any).editor.form_settings.pdf[key]).toBeTruthy()
  })

  it('keeps the recipients placeholder in both locales', () => {
    expect((he as any).editor.form_settings.pdf.notifications_title).toContain('{recipients}')
    expect((en as any).editor.form_settings.pdf.notifications_title).toContain('{recipients}')
  })
})
