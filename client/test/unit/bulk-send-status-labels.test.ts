import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import en from '../../i18n/lang/en.json'
import he from '../../i18n/lang/he.json'

/**
 * The batch list renders its badge from a runtime key —
 * ``$t(`bulk_send.status.${batch.status}`)`` — so a status the API can return
 * but the catalogue has no word for does not fall back to anything readable.
 * It prints the key itself: an owner opening the page sees a badge reading
 * "bulk_send.status.scheduled".
 *
 * That is exactly what happened when scheduled send landed. The status was
 * added to the PHP model and the two locale files were not, because nothing
 * connected them. This reads the statuses out of the model so the next one
 * cannot ship the same way.
 *
 * `BulkSendRecipient` statuses are covered too: the batch-detail modal renders
 * those the same way, off `bulk_send.detail.status.*`.
 */
const readModel = (name: string) =>
  readFileSync(resolve(__dirname, `../../../api/app/Models/${name}.php`), 'utf8')

const statusesFrom = (source: string): string[] => {
  const found = [...source.matchAll(/const STATUS_[A-Z_]+\s*=\s*'([a-z_]+)'/g)].map((m) => m[1])

  return [...new Set(found)]
}

describe('bulk send status labels', () => {
  const batchStatuses = statusesFrom(readModel('BulkSend'))
  const recipientStatuses = statusesFrom(readModel('BulkSendRecipient'))

  it('finds the statuses the API can return', () => {
    // A guard that silently matches nothing would pass forever.
    expect(batchStatuses.length).toBeGreaterThan(5)
    expect(recipientStatuses.length).toBeGreaterThan(3)
    expect(batchStatuses).toContain('scheduled')
  })

  it.each(['en', 'he'])('names every batch status in %s', (locale) => {
    const catalogue = (locale === 'en' ? en : he) as Record<string, never>
    const labels = (catalogue as never as { bulk_send: { status: Record<string, string> } })
      .bulk_send.status

    for (const status of batchStatuses) {
      expect(labels[status], `bulk_send.status.${status} missing from ${locale}.json`).toBeTruthy()
    }
  })

  it.each(['en', 'he'])('names every recipient status in %s', (locale) => {
    const catalogue = (locale === 'en' ? en : he) as never as {
      bulk_send: { detail: { status: Record<string, string> } }
    }
    const labels = catalogue.bulk_send.detail.status

    for (const status of recipientStatuses) {
      expect(
        labels[status],
        `bulk_send.detail.status.${status} missing from ${locale}.json`,
      ).toBeTruthy()
    }
  })
})

/**
 * `failure_reason` is rendered to the owner as the explanation for why a batch
 * stopped, and it carries two different kinds of value: a sentence lifted off a
 * caught exception, and a machine code for the outcomes the server recognises.
 * Printed raw, the second kind reached the screen as the literal word
 * "plan_limit" — and for `invite_cap`, in a red failure alert over a batch that
 * had merely paused for the hour and would resume on its own.
 */
describe('bulk send failure reasons', () => {
  const codes = [
    // BulkSend::PAUSE_INVITE_CAP
    ...[...readModel('BulkSend').matchAll(/const PAUSE_[A-Z_]+\s*=\s*'([a-z_]+)'/g)].map((m) => m[1]),
    // ReleaseScheduledBulkSends::markFailed()
    ...[...readFileSync(
      resolve(__dirname, '../../../api/app/Console/Commands/ReleaseScheduledBulkSends.php'),
      'utf8',
    ).matchAll(/markFailed\(\$bulk,\s*'([a-z_]+)'/g)].map((m) => m[1]),
  ]

  it('finds the codes the server can write', () => {
    expect(codes).toContain('invite_cap')
    expect(codes).toContain('plan_limit')
    expect(codes).toContain('release_failed')
  })

  it.each(['en', 'he'])('explains every one of them in %s', (locale) => {
    const catalogue = (locale === 'en' ? en : he) as never as {
      bulk_send: { detail: { failure_reason: Record<string, string> } }
    }
    const copy = catalogue.bulk_send.detail.failure_reason

    for (const code of codes) {
      expect(
        copy[code],
        `bulk_send.detail.failure_reason.${code} missing from ${locale}.json`,
      ).toBeTruthy()
    }
  })

  it('is wired into the modal rather than printing the raw column', () => {
    const modal = readFileSync(
      resolve(__dirname, '../../components/bulk-send/BulkSendBatchModal.vue'),
      'utf8',
    )

    expect(modal).toContain(':description="failureMessage"')
    expect(modal).not.toContain(':description="bulkSend.failure_reason"')
    // Every code the server writes has to be in the lookup, or it falls through
    // to the raw-value branch and prints itself.
    for (const code of codes) expect(modal).toContain(`'${code}'`)
  })
})
