import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * The submissions listing flattens each record to `record.data` and re-attaches
 * the routing summary under `signing_status`, because a question whose id is
 * literally "signing" would otherwise overwrite it:
 *
 *   record.signing ? { ...record.data, signing_status: record.signing } : record.data
 *
 * `ViewSubmissionModal` read `submission.signing`, which that row never carries,
 * so the timeline the modal exists to lead with silently never rendered — and
 * its `signing-changed` emit had no listener on the table either, so a resend or
 * cancel left the open modal showing pre-action state.
 */

const CLIENT_ROOT = resolve(__dirname, '../..')
const read = (path: string) => readFileSync(resolve(CLIENT_ROOT, path), 'utf8')

describe('submission viewer — signing timeline wiring', () => {
  const modal = read('components/open/components/ViewSubmissionModal.vue')
  const listing = read('composables/query/forms/useFormSubmissions.js')
  const row = read('lib/forms/submission-row.js')
  const table = read('components/open/tables/OpenTable.vue')

  it('the listing is still the producer of the signing_status row key', () => {
    expect(row).toContain('signing_status: record.signing')
    expect(listing).toContain('toSubmissionRow')
  })

  it('reads the routing summary off the key the listing actually writes', () => {
    expect(modal).toContain("submission.value?.signing_status")
    expect(modal).not.toMatch(/:signing="submission\.signing"/)
  })

  it('gates the timeline controls on the caller instead of hardcoding true', () => {
    expect(modal).toContain(':can-manage="canManage"')
    expect(modal).not.toContain(':can-manage="true"')
    expect(table).toContain(':can-manage="canModify"')
  })

  it('refetches the listing when a signing action changes the chain', () => {
    expect(table).toContain('@signing-changed="$emit(\'refresh\')"')
  })

  it('keeps the opened submission identity when the page is refreshed', () => {
    expect(modal).toContain('watch(() => submission.value?.id')
    expect(modal).toContain('row.id === activeId.value')
    expect(modal).not.toMatch(/watch\(currentPage,/)
  })
})

describe('submission viewer — header timestamp direction', () => {
  const modal = read('components/open/components/ViewSubmissionModal.vue')
  const cards = read('components/open/tables/SubmissionCards.vue')

  /**
   * `he-IL` + `dateStyle: 'medium'` yields "23 באוג׳ 2026, 22:04": a strong-RTL
   * month name between numeric runs. Forcing `dir="ltr"` puts the whole thing
   * after the leading day number into one RTL run, so it reaches the screen as
   * "23 22:04 ,2026 באוג׳" (confirmed in Chromium). `dir="auto"` resolves from
   * the label's own first strong character and is correct for `en-GB` too.
   */
  it('lets the locale-formatted timestamp pick its own direction', () => {
    expect(modal).toMatch(/<span[^>]*dir="auto"[^>]*>\{\{ submittedAtLabel \}\}<\/span>/)
    expect(cards).toContain('<span dir="auto">{{ submittedAtLabel(submission) }}</span>')
  })

  it('still formats through toLocaleString rather than a bare date literal', () => {
    expect(modal).toContain("dateStyle: 'medium', timeStyle: 'short'")
  })
})

describe('submissions table — fullscreen escape', () => {
  const table = read('components/open/tables/OpenTable.vue')

  /**
   * `defineShortcuts` binds a bare `keydown` listener on `window` with no modal
   * awareness, and Reka dismisses a dialog from `document` — which fires first.
   * Unguarded, one Escape closed the submission modal *and* dropped the table
   * out of fullscreen behind it.
   */
  it('does not collapse fullscreen while a submission modal is dismissing', () => {
    expect(table).toContain('if (isViewModalOpen.value || isEditModalOpen.value) return')
    expect(table).toContain('}, { capture: true })')
  })
})
