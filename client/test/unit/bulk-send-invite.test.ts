import { describe, it, expect } from 'vitest'
import { ref } from 'vue'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { useFormSubmission } from '../../lib/forms/composables/useFormSubmission.js'
import { newPublicSubmissionVersion } from '../../lib/forms/submission-revision.js'

/**
 * Bulk send, from the recipient's side.
 *
 * Two things are easy to get wrong here and expensive to notice late.
 *
 * The invite token is *not* an answer. It arrives as `?invite=…` on the same
 * query string that prefills form fields, and the prefill code treats every
 * query key as a field id — so left alone it becomes a phantom answer called
 * `invite`, visible in exports and in the response view. It has to ride with
 * the submission metadata instead, where the server strips it before storing.
 *
 * And the page speaks two languages. Every key the two-mode screen renders
 * must exist in both, because a missing one does not fail loudly — it prints
 * the raw key at someone who is trying to mail two hundred people.
 */

const lang = (code: string) =>
  JSON.parse(
    readFileSync(
      fileURLToPath(new URL(`../../i18n/lang/${code}.json`, import.meta.url)),
      'utf-8',
    ),
  )

describe('bulk fill invite in the submission payload', () => {
  const metadata = (options: Record<string, unknown>) => {
    let captured: Record<string, unknown> = {}

    const form = {
      post: async (_url: string, payload: { data: Record<string, unknown> }) => {
        captured = payload.data

        return { type: 'success', processing_status: 'accepted', form_revision: 1 }
      },
      data: () => ({}),
    }

    const config = { id: 42, definition_revision: 1, slug: 'a-form' }
    const { submit } = useFormSubmission(ref(config), ref(form))

    return submit({ ...options, submissionVersion: newPublicSubmissionVersion(config) }).then(() => captured)
  }

  it('sends the invite token alongside the answers', async () => {
    expect(await metadata({ bulkInviteToken: 'tok.sig' })).toMatchObject({
      bulk_invite_token: 'tok.sig',
    })
  })

  it('sends nothing when the visitor arrived on their own', async () => {
    // The overwhelming majority of submissions. An empty key would have the
    // server verifying a token on every public response for no reason.
    expect(await metadata({})).not.toHaveProperty('bulk_invite_token')
  })
})

describe('bulk send translations', () => {
  const he = lang('he').bulk_send
  const en = lang('en').bulk_send

  // Every key the two-mode rework added. Listed explicitly rather than
  // scraped from the templates, because the point is to catch a key that was
  // added to one language and forgotten in the other.
  const required = [
    'add_recipient_step',
    'recipient_step_added',
    'recipient_step_failed',
    'cost_forecast',
    'free_fill_batch',
    'forecast_exceeds_title',
    'forecast_exceeds_body',
    'send_fill_now',
    'confirm_fill_title',
    'confirm_fill_body',
    'answered_count',
    'remind',
    'reminded',
    'remind_none',
    'remind_failed',
  ]

  it.each(required)('has %s in both languages', (key) => {
    expect(he[key], `he.bulk_send.${key}`).toBeTruthy()
    expect(en[key], `en.bulk_send.${key}`).toBeTruthy()
  })

  const modeKeys = ['legend', 'fill', 'fill_help', 'sign', 'sign_help']

  it.each(modeKeys)('describes the %s half of the mode switch in both languages', (key) => {
    expect(he.mode?.[key], `he.bulk_send.mode.${key}`).toBeTruthy()
    expect(en.mode?.[key], `en.bulk_send.mode.${key}`).toBeTruthy()
  })

  // The per-form refusals the picker shows once readiness became mode-aware.
  const stepFormKeys = ['blocked_explainer_fill', 'blocked_not_public', 'blocked_closed']

  it.each(stepFormKeys)('explains %s on a blocked form card in both languages', (key) => {
    expect(he.step_form?.[key], `he.bulk_send.step_form.${key}`).toBeTruthy()
    expect(en.step_form?.[key], `en.bulk_send.step_form.${key}`).toBeTruthy()
  })

  it('rewords the review step for a fill batch in both languages', () => {
    expect(he.step_review?.subtitle_fill).toBeTruthy()
    expect(en.step_review?.subtitle_fill).toBeTruthy()
  })

  // Every blocker code the server can return. These are built dynamically as
  // `bulk_send.blocker.${code}.title`, so a missing one renders the raw key as
  // the alert heading, at the exact moment the user is stuck.
  const blockers = ['no_recipients', 'no_recipient_step', 'form_not_public', 'form_closed', 'chain_unroutable']

  it.each(blockers)('explains the %s blocker in both languages', (code) => {
    for (const [name, dict] of [['he', he], ['en', en]] as const) {
      expect(dict.blocker?.[code]?.title, `${name}.bulk_send.blocker.${code}.title`).toBeTruthy()
      expect(dict.blocker?.[code]?.body, `${name}.bulk_send.blocker.${code}.body`).toBeTruthy()
    }
  })

  it('keeps the pluralised strings pluralised', () => {
    // vue-i18n picks a branch by count. A translation that dropped the pipe
    // silently reports "1 answered" for two hundred people.
    for (const dict of [he, en]) {
      expect(dict.answered_count).toContain('|')
      expect(dict.reminded).toContain('|')
      expect(dict.confirm_fill_body).toContain('|')
      expect(dict.forecast_exceeds_body).toContain('|')
      expect(dict.will_pause_body).toContain('|')
    }
  })

  // The hourly outbound cap. A batch longer than the allowance stops partway
  // and comes back as `paused`, which is a status the owner has never seen and
  // cannot act on without being told what it means.
  it('names the paused status in both languages', () => {
    expect(he.status?.paused, 'he.bulk_send.status.paused').toBeTruthy()
    expect(en.status?.paused, 'en.bulk_send.status.paused').toBeTruthy()
  })

  const pauseKeys = ['resume', 'paused_hint', 'will_pause_title', 'will_pause_body']

  it.each(pauseKeys)('explains %s in both languages', (key) => {
    expect(he[key], `he.bulk_send.${key}`).toBeTruthy()
    expect(en[key], `en.bulk_send.${key}`).toBeTruthy()
  })

  it('interpolates the pause forecast with the counts the component passes', () => {
    // BulkSendSummary passes { now, total }. A translation naming different
    // placeholders renders them literally, so the owner is told the list is
    // too long and shown "{now} of {total}".
    for (const [name, dict] of [['he', he], ['en', en]] as const) {
      expect(dict.will_pause_body, `${name}.bulk_send.will_pause_body`).toContain('{now}')
      expect(dict.will_pause_body, `${name}.bulk_send.will_pause_body`).toContain('{total}')
    }
  })

  // BulkSendBatchModal interpolates the recipient status into the key path, so
  // a missing entry does not fail loudly — vue-i18n renders the literal string
  // `bulk_send.detail.status.completed` in the badge. `opened` and `completed`
  // are exactly the two the modal exists to show, and both were absent.
  const recipientStatuses = ['pending', 'sent', 'opened', 'completed', 'failed', 'skipped']

  it.each(recipientStatuses)('labels the %s recipient status in both languages', (status) => {
    expect(he.detail?.status?.[status], `he.bulk_send.detail.status.${status}`).toBeTruthy()
    expect(en.detail?.status?.[status], `en.bulk_send.detail.status.${status}`).toBeTruthy()
  })
})
