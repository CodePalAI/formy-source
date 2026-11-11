import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const read = (path: string) => readFileSync(resolve(__dirname, '../..', path), 'utf8')

const ledger = read('pages/admin/emails/index.vue')
const inspector = read('components/backoffice/emails/MessageInspector.vue')
const automation = read('pages/admin/emails/automations/[uuid].vue')
const segmentsList = read('pages/admin/emails/segments/index.vue')
const segmentEditor = read('pages/admin/emails/segments/[uuid].vue')
const sectionNav = read('components/backoffice/emails/SectionNav.vue')
const sharedTabs = read('components/backoffice/BackofficeTabs.vue')
const api = read('api/backoffice.js')
const queries = read('composables/query/useBackoffice.js')

const he = JSON.parse(read('i18n/lang/he.json'))
const en = JSON.parse(read('i18n/lang/en.json'))

const key = (bundle: Record<string, any>, path: string) =>
  path.split('.').reduce<any>((node, part) => (node == null ? node : node[part]), bundle)

describe('the reputation breaker on the ledger', () => {
  it('shows the pause above the delivery numbers', () => {
    // While sending is held, the rates below are a record of what stopped,
    // not a live reading. Reading them as current is the actual failure mode.
    const banner = ledger.indexOf('breaker_paused_title')
    const cards = ledger.indexOf('rate_delivered')
    expect(banner).toBeGreaterThan(-1)
    expect(banner).toBeLessThan(cards)
  })

  it('names why it stopped rather than only that it stopped', () => {
    expect(ledger).toContain('breaker_reason_')
    expect(ledger).toContain('state.paused_at')
  })

  it('says which mail is still going out', () => {
    // An operator who thinks a password reset is being held will go and do
    // something drastic about it.
    expect(ledger).toContain('breaker_still_sending')
    expect(ledger).toContain('protected_categories')
  })

  it('offers resume as the only way back, since the trip is deliberate', () => {
    expect(ledger).toContain('deliverability.resume')
    expect(api).toContain('resumeEmailDeliverability')
  })

  it('refetches the breaker on a manual refresh', () => {
    expect(ledger).toContain('refetchBreaker()')
  })
})

describe('resending a logged message', () => {
  it('disables the button with the reason instead of hiding it', () => {
    // "Why is there no button" is a worse question than "here is why not".
    expect(inspector).toContain(':disabled="!canResend"')
    expect(inspector).toContain('message.value?.resend?.can')
    expect(inspector).toContain('resend_blocked_')
  })

  it('shows how many resends are left', () => {
    expect(inspector).toContain('resend_count')
    expect(inspector).toContain('message.resend.limit')
  })

  it('follows the copy rather than staying on the original', () => {
    // The delivery you now care about is the new one.
    expect(inspector).toContain("emit('update:modelValue', result.uuid)")
  })

  it('has a Hebrew sentence for every refusal the service can return', () => {
    const reasons = [
      'not_templated',
      'no_template',
      'template_inactive',
      'blocked',
      'limit_reached',
      'never_sent',
      'context_lost',
    ]

    for (const reason of reasons) {
      const path = `admin.backoffice.emails.resend_blocked_${reason}`
      expect(key(he, path), path).toBeTruthy()
      expect(key(en, path), path).toBeTruthy()
    }
  })
})

describe('the ledger cross-links', () => {
  it('links a message back to whatever produced it', () => {
    // The ledger used to be a dead end: a row said it came from a journey
    // without saying which.
    expect(inspector).toContain("path: 'automations'")
    expect(inspector).toContain("path: 'broadcasts'")
    expect(inspector).toContain("path: 'templates'")
    expect(inspector).toContain('/admin/emails/${item.path}/${item.value.uuid}')
  })

  it('reads them from the resource rather than guessing from the key', () => {
    expect(inspector).toContain('message.value?.related')
  })
})

describe('automation health and provenance', () => {
  it('warns about a broken send step before anybody is enrolled', () => {
    expect(automation).toContain('automation-health')
    expect(automation).toContain('automation.value?.health')
  })

  it('has a sentence for every issue code the resource emits', () => {
    for (const code of ['template_missing', 'template_draft', 'template_archived', 'no_send_steps']) {
      const path = `admin.backoffice.email_automations.health_${code}`
      expect(key(he, path), path).toBeTruthy()
      expect(key(en, path), path).toBeTruthy()
    }
  })

  it('counts steps from one for a human, not from zero', () => {
    expect(automation).toContain('(issue.step_position ?? 0) + 1')
  })

  it('flags a shipped journey that has been edited', () => {
    // Otherwise the next import silently reverts it.
    expect(automation).toContain('automation?.is_customized')
    expect(automation).toContain('automation-customized')
  })

  it('offers restore only on an edited journey, and confirms first', () => {
    expect(automation).toContain('v-if="automation?.is_customized"')
    expect(automation).toContain('restore_confirm')
    expect(api).toContain('restoreShippedEmailAutomation')
  })

  it('offers retry only on a failed run', () => {
    // A completed run retried would mail the earlier steps a second time.
    expect(automation).toContain(`v-if="run.status === 'failed'"`)
    expect(api).toContain('retryEmailAutomationRun')
  })
})

describe('saved audiences', () => {
  it('stamps a cached size with when it was taken', () => {
    // A week-old audience size read as current is how a campaign goes out to
    // the wrong number of people.
    expect(segmentsList).toContain('cached_size_at')
    expect(segmentsList).toContain('size_measured')
    expect(segmentsList).toContain('size_never')
  })

  it('previews the draft filter, not the saved one', () => {
    // The point is to check a change before committing to it.
    expect(segmentEditor).toContain('filter: { all: draft.filter?.all || [] }')
  })

  it('shows real names alongside the count', () => {
    expect(segmentEditor).toContain('BackofficeEmailsAudienceInspection')
    expect(segmentEditor).toContain('testid-prefix="segment"')
    expect(read('components/backoffice/emails/AudienceInspection.vue')).toContain('person.name')
  })

  it('freezes the key of a built-in audience', () => {
    // Renaming it makes the next import create a second copy.
    expect(segmentEditor).toContain(':disabled="Boolean(segment?.is_system)"')
  })

  it('hides delete on a built-in audience', () => {
    expect(segmentEditor).toContain('v-if="!isNew && segment && !segment.is_system"')
  })

  it('enforces the same key shape the API validates', () => {
    expect(segmentEditor).toContain('/^[a-z0-9._-]+$/')
  })

  it('reuses the shared clause editor', () => {
    expect(segmentEditor).toContain('BackofficeEmailsAudienceBuilder')
  })

  it('has both locales for the whole screen', () => {
    for (const bundle of [he, en]) {
      const strings = key(bundle, 'admin.backoffice.email_segments')
      expect(strings).toBeTruthy()
      for (const k of ['title', 'add', 'save', 'delete_confirm', 'preview_people', 'key_locked']) {
        expect(strings[k], k).toBeTruthy()
      }
    }
  })
})

describe('the email section navigation', () => {
  it('reaches every email screen from every email screen', () => {
    for (const path of [
      '/admin/emails',
      '/admin/emails/templates',
      '/admin/emails/automations',
      '/admin/emails/broadcasts',
      '/admin/emails/segments',
      '/admin/emails/suppressions',
    ]) {
      expect(sectionNav).toContain(`'${path}'`)
    }
  })

  it('only matches the ledger exactly', () => {
    // `/admin/emails` prefixes every other entry, so a prefix match would
    // light up the ledger tab on all six screens.
    expect(sectionNav).toContain('exact: true')
    expect(sectionNav).toContain('BackofficeTabs')
    expect(sharedTabs).toContain('path === to')
  })

  it('keeps a detail page inside its section', () => {
    expect(sharedTabs).toContain('path.startsWith(`${to}/`)')
  })

  it('is mounted on every email screen', () => {
    for (const page of [
      'pages/admin/emails/index.vue',
      'pages/admin/emails/templates/index.vue',
      'pages/admin/emails/automations/index.vue',
      'pages/admin/emails/broadcasts/index.vue',
      'pages/admin/emails/segments/index.vue',
      'pages/admin/emails/suppressions.vue',
    ]) {
      expect(read(page), page).toContain('BackofficeEmailsSectionNav')
    }
  })
})

describe('the query layer for the new actions', () => {
  it('invalidates the ledger after a resend, because it gained a row', () => {
    const hook = queries.slice(queries.indexOf('export function useBackofficeEmailResend'))
    expect(hook).toContain(`queryKey: ['backoffice', 'emails']`)
  })

  it('invalidates the dashboard summary when the breaker moves', () => {
    const hook = queries.slice(
      queries.indexOf('export function useBackofficeEmailDeliverabilityMutations'),
    )
    expect(hook.slice(0, 900)).toContain('emails-summary')
  })

  it('keeps the breaker fresher than the rest of the console', () => {
    // A stale "paused" invites a second resume; a stale "healthy" invites a
    // support ticket about mail nobody sent.
    const hook = queries.slice(queries.indexOf('export function useBackofficeEmailDeliverability('))
    expect(hook.slice(0, 400)).toContain('staleTime: 30 * 1000')
  })

  it('refreshes the run list after a retry, not only the automation', () => {
    expect(queries).toContain(`queryKey: ['backoffice', 'email-automation-runs', variables?.uuid]`)
  })
})
