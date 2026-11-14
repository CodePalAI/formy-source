import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  resolveEmailFieldSubmissionCopyUi,
  saveThenConfigureSubmissionCopy,
} from '../../lib/forms/email-field-submission-copy.js'

describe('email-field submission-copy state', () => {
  const panelOf = (status: Record<string, unknown>) =>
    resolveEmailFieldSubmissionCopyUi(status).panel

  it.each([
    ['off', { state: 'off', enabled: false, can_enable: true }, 'off'],
    ['active managed', { state: 'managed', enabled: true, paused: false, pdf_ready: true, can_enable: true }, 'active'],
    ['paused managed', { state: 'managed', enabled: false, paused: true, pdf_ready: true, can_enable: true }, 'paused'],
    ['incomplete managed', { state: 'managed', enabled: false, pdf_ready: false, can_enable: true }, 'needs_pdf'],
    ['active custom', { state: 'custom', enabled: true, pdf_ready: true, can_enable: true }, 'custom_active'],
    ['incomplete custom', { state: 'custom', enabled: false, pdf_ready: false, can_enable: true }, 'custom_needs_pdf'],
    // Regression: a paused custom notification used to be described as needing
    // a PDF, with no button to do anything about it.
    ['paused custom', { state: 'custom', enabled: false, paused: true, pdf_ready: false, can_enable: true }, 'custom_paused'],
    ['plan locked', { state: 'off', enabled: false, can_enable: false }, 'locked'],
    ['plan downgraded', { state: 'managed', enabled: true, can_enable: false }, 'locked'],
  ])('resolves the %s panel', (_name, status, expected) => {
    expect(panelOf(status)).toBe(expected)
  })

  it('reports a plan downgrade as stopped delivery, not as a locked feature', () => {
    const ui = resolveEmailFieldSubmissionCopyUi({
      state: 'managed',
      integration_id: 7,
      enabled: true,
      sending: true,
      pdf_ready: true,
      can_enable: false,
      paused_by_plan: true,
    })

    expect(ui.panel).toBe('paused_by_plan')
    expect(ui.pausedByPlan).toBe(true)
  })

  it('keeps the off switch reachable while mail is still going out', () => {
    // A downgraded plan and a PDF turned off both used to hide every way to
    // stop a notification that was still delivering.
    for (const status of [
      { state: 'managed', integration_id: 7, enabled: true, sending: true, pdf_ready: true, can_enable: false, paused_by_plan: true },
      { state: 'managed', integration_id: 7, enabled: false, sending: true, pdf_ready: false, can_enable: true },
      { state: 'custom', integration_id: 8, enabled: false, sending: true, pdf_ready: false, can_enable: false },
    ]) {
      const ui = resolveEmailFieldSubmissionCopyUi(status)
      expect(ui.showUnlinkAction).toBe(true)
      expect(ui.showPauseAction).toBe(true)
    }
  })

  it('says mail is still going out when only the PDF attachment is missing', () => {
    const ui = resolveEmailFieldSubmissionCopyUi({
      state: 'managed',
      integration_id: 7,
      enabled: false,
      sending: true,
      pdf_ready: false,
      can_enable: true,
    })

    expect(ui.panel).toBe('needs_pdf')
    expect(ui.managedDegraded).toBe(true)
  })

  it('always offers a way out of a paused notification', () => {
    for (const status of [
      { state: 'managed', paused: true, pdf_ready: true, can_enable: true },
      { state: 'custom', paused: true, pdf_ready: false, can_enable: true },
    ]) {
      const ui = resolveEmailFieldSubmissionCopyUi(status)
      expect(ui.showResumeAction).toBe(true)
      expect(ui.showPauseAction).toBe(false)
      expect(ui.showCompleteAction).toBe(false)
    }
  })

  it('offers pause and stop while a notification is running', () => {
    const ui = resolveEmailFieldSubmissionCopyUi({
      state: 'managed', enabled: true, pdf_ready: true, can_enable: true,
    })

    expect(ui.showPauseAction).toBe(true)
    expect(ui.showUnlinkAction).toBe(true)
    expect(ui.showEnableAction).toBe(false)
  })

  it('still lets a downgraded workspace stop a notification it can no longer create', () => {
    const ui = resolveEmailFieldSubmissionCopyUi({
      state: 'managed', enabled: true, pdf_ready: true, can_enable: false,
    })

    expect(ui.locked).toBe(true)
    expect(ui.showEnableAction).toBe(false)
    expect(ui.showUnlinkAction).toBe(true)
  })

  it('lists the real recipients instead of only the linked field', () => {
    const ui = resolveEmailFieldSubmissionCopyUi({
      state: 'managed',
      enabled: true,
      pdf_ready: true,
      can_enable: true,
      send_to: 'office@arbel.example<span mention="true" mention-field-id="a" mention-field-name="Customer email"></span>',
    })

    expect(ui.recipients.addresses).toEqual(['office@arbel.example'])
    expect(ui.recipients.fieldNames).toEqual(['Customer email'])
  })

  it('offers attaching to a notification that already exists instead of forking', () => {
    const ui = resolveEmailFieldSubmissionCopyUi({
      state: 'off',
      can_enable: true,
      other_integrations: [{ id: 7, send_to: 'office@arbel.example', active: true }],
    })

    expect(ui.canAttachToExisting).toBe(true)
    expect(ui.otherIntegrations).toHaveLength(1)
    expect(resolveEmailFieldSubmissionCopyUi({ state: 'off', can_enable: true }).canAttachToExisting)
      .toBe(false)
  })

  it('warns before resuming a notification that serves other recipients', () => {
    const shared = {
      state: 'custom',
      paused: true,
      can_enable: true,
      send_to: 'office@arbel.example<br>ops@arbel.example',
    }

    expect(resolveEmailFieldSubmissionCopyUi(shared).resumeAffectsOthers).toBe(true)
    expect(resolveEmailFieldSubmissionCopyUi({
      ...shared, send_to: 'office@arbel.example',
    }).resumeAffectsOthers).toBe(false)
    expect(resolveEmailFieldSubmissionCopyUi({
      ...shared, state: 'managed',
    }).resumeAffectsOthers).toBe(false)
  })
})

describe('email-field submission-copy activation ordering', () => {
  it('persists the editor before configuring delivery', async () => {
    const calls: string[] = []
    const save = vi.fn(async () => {
      calls.push('save')
      return { form: { id: 42 } }
    })
    const configure = vi.fn(async () => {
      calls.push('configure')
      return { submission_copy: { enabled: true } }
    })

    await expect(saveThenConfigureSubmissionCopy({
      save,
      configure,
      enabled: true,
    })).resolves.toEqual({ submission_copy: { enabled: true } })
    expect(calls).toEqual(['save', 'configure'])
    expect(configure).toHaveBeenCalledWith({ enabled: true })
  })

  it('passes the chosen existing notification through', async () => {
    const configure = vi.fn(async () => ({ submission_copy: {} }))

    await saveThenConfigureSubmissionCopy({
      save: vi.fn().mockResolvedValue({ form: { id: 42 } }),
      configure,
      enabled: true,
      integrationId: 7,
    })

    expect(configure).toHaveBeenCalledWith({ enabled: true, integration_id: 7 })
  })

  it('does not configure delivery after a skipped or failed save', async () => {
    const configure = vi.fn()

    await expect(saveThenConfigureSubmissionCopy({
      save: vi.fn().mockResolvedValue(null),
      configure,
      enabled: true,
    })).resolves.toBeNull()
    expect(configure).not.toHaveBeenCalled()

    await expect(saveThenConfigureSubmissionCopy({
      save: vi.fn().mockRejectedValue(new Error('save failed')),
      configure,
      enabled: true,
    })).rejects.toThrow('save failed')
    expect(configure).not.toHaveBeenCalled()
  })
})

describe('email-field submission-copy UI contract', () => {
  const readClientFile = (path: string) => readFileSync(
    resolve(__dirname, '../..', path),
    'utf8',
  )
  const fieldPanel = readClientFile('components/open/forms/fields/FormFieldEdit.vue')
  const settings = readClientFile(
    'components/open/forms/fields/components/EmailFieldSubmissionCopySettings.vue',
  )
  const emailIntegration = readClientFile('components/open/integrations/EmailIntegration.vue')
  const integrationCard = readClientFile('components/open/integrations/components/IntegrationCard.vue')
  const integrationPage = readClientFile('pages/forms/[slug]/show/integrations/index.vue')

  it('renders the shortcut only for email fields and keeps every explicit state visible', () => {
    expect(fieldPanel).toContain('v-if="field.type === \'email\'"')
    for (const marker of [
      'submission-copy-loading',
      'submission-copy-query-error',
      'submission-copy-locked',
      'submission-copy-recipients',
      'submission-copy-attach',
      'submission-copy-optional-warning',
    ]) {
      expect(settings).toContain(`data-testid="${marker}"`)
    }
  })

  it('tells the owner the field copy is its own notification', () => {
    expect(settings).toContain("t('editor.field_panel.submission_copy.managed_separate')")
  })

  it('makes two email notifications distinguishable in the list', () => {
    // The recipient summary moved into `lib/integrations/destination.js`, so
    // that every integration type answers "where does this send" the same way.
    expect(integrationCard).toContain('getIntegrationDestination')
    expect(integrationCard).toContain("$t('integrations.card.linked_to_field')")
    expect(integrationCard).toContain("'email_field_submission_copy'")
  })

  it('opens the exact existing integration and waits for the integration list', () => {
    expect(settings).toContain("integration: 'email'")
    expect(settings).toContain('const integrationId = status.value.integration_id')
    expect(settings).toContain('edit: integrationId')
    expect(settings).toContain('!isCurrentTarget(target)')
    expect(integrationPage).toContain('if (!isSuccess.value || isFetching.value) return')
    expect(integrationPage).toContain(':form-integration-id="selectedFormIntegrationId"')
  })

  it('keeps the linked field editable so more recipients can be added, and keeps the pause toggle', () => {
    expect(emailIntegration).toContain('isManagedFieldRecipient')
    expect(emailIntegration).toContain('feature="email_advanced_recipients"')
    expect(emailIntegration).toContain(':allowed="canUseAdvancedEmailRecipients"')
    expect(emailIntegration).not.toContain('!canUseAdvancedEmailRecipients || isManagedFieldRecipient')
    expect(emailIntegration).toContain(':mention-button-label="t(\'integrations.email.add_email_field\')"')
    expect(emailIntegration).toContain('#status')
    expect(emailIntegration).toContain('v-model="statusToggle"')
    // The logic slot is no longer blanked: "send the copy only when X" is a
    // legitimate thing to want on a field-linked notification.
    expect(emailIntegration).not.toContain('#logic')
    expect(emailIntegration).toContain('name="data.subject"')
    expect(emailIntegration).toContain('name="data.email_content"')
  })

  /**
   * The panel alert is looked up as `submission_copy.${panel}`, so a panel
   * value with no translation renders the raw dotted key to the owner. That is
   * exactly how `needs_pdf` shipped missing.
   */
  it('has a translated alert for every panel it can produce, in both languages', () => {
    const statuses = [
      { state: 'managed', paused: false, pdf_ready: true, can_enable: true },
      { state: 'managed', paused: true, pdf_ready: true, can_enable: true },
      { state: 'managed', paused: false, pdf_ready: false, can_enable: true },
      { state: 'custom', paused: false, pdf_ready: true, can_enable: true },
      { state: 'custom', paused: true, pdf_ready: true, can_enable: true },
      { state: 'custom', paused: false, pdf_ready: false, can_enable: true },
    ]
    const panels = statuses
      .map(status => resolveEmailFieldSubmissionCopyUi(status))
      .filter(presentation => presentation.linked && !presentation.locked)
      .map(presentation => presentation.panel)

    expect(new Set(panels).size).toBe(6)

    for (const lang of ['en', 'he']) {
      const messages = JSON.parse(
        readFileSync(resolve(__dirname, `../../i18n/lang/${lang}.json`), 'utf8')
      )
      const copy = messages.editor.field_panel.submission_copy
      for (const panel of panels) {
        expect(typeof copy[panel], `${lang}.${panel}`).toBe('string')
        expect(copy[panel].length, `${lang}.${panel}`).toBeGreaterThan(0)
      }
    }
  })

  /**
   * Same trap on the events modal: a skip reason with no translation shows the
   * owner a machine key like `recipients_require_upgrade`.
   */
  it('has a translated reason for every skip the email handler records', () => {
    const handler = readFileSync(
      resolve(__dirname, '../../../api/app/Integrations/Handlers/EmailIntegration.php'),
      'utf8'
    )
    const reasons = [...handler.matchAll(/skipReason = \n?\s*'([a-z_]+)'|\?\s*'([a-z_]+)'\s*\n?\s*:\s*'([a-z_]+)'/g)]
      .flatMap(match => match.slice(1))
      .filter(Boolean) as string[]

    expect(reasons.length).toBeGreaterThan(2)

    for (const lang of ['en', 'he']) {
      const messages = JSON.parse(
        readFileSync(resolve(__dirname, `../../i18n/lang/${lang}.json`), 'utf8')
      )
      for (const reason of new Set(reasons)) {
        expect(typeof messages.integrations.events.reasons[reason], `${lang}.${reason}`).toBe('string')
      }
    }
  })
})
