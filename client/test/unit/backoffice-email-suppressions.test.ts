import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  emailSuppressionReasonColor,
  emailSuppressionReasonIcon,
} from '../../lib/backoffice/emails.js'

const page = readFileSync(
  resolve(__dirname, '../../pages/admin/emails/suppressions.vue'),
  'utf8',
)

describe('suppression reason presentation', () => {
  it('paints an unsubscribe as normal and a hard bounce as a fault', () => {
    // An unsubscribe is the system working. Colouring it red trains operators
    // to ignore the colour, which is the only signal the hard bounces have.
    expect(emailSuppressionReasonColor('unsubscribe')).toBe('neutral')
    expect(emailSuppressionReasonColor('hard_bounce')).toBe('error')
    expect(emailSuppressionReasonColor('complaint')).toBe('warning')
  })

  it('falls back rather than rendering an empty badge for an unknown reason', () => {
    expect(emailSuppressionReasonColor('something_new')).toBe('neutral')
    expect(emailSuppressionReasonIcon('something_new')).toContain('i-heroicons-')
  })
})

describe('the suppressions screen', () => {
  it('defaults a manual suppression to the scope that cannot lock somebody out', () => {
    // The dangerous default is `all`, which would stop password resets for an
    // address that receives mail perfectly well.
    expect(page).toContain("scope: 'optional'")
    expect(page).toMatch(/draft\.scope = 'optional'/)
  })

  it('offers the safer scope first in the picker', () => {
    expect(page).toContain("['optional', 'all'].map")
  })

  it('warns what a full block costs before an operator picks it', () => {
    expect(page).toContain('email_suppressions.scope_hint')
  })

  it('says what a row blocks in words rather than leaving the operator to decode a scope', () => {
    expect(page).toContain('blocks_everything')
    expect(page).toContain('blocks_optional')
    // Derived from the API's resolved list, not from a duplicated client-side
    // mapping that could drift away from the gate.
    expect(page).toContain("row.blocks.includes('transactional')")
  })

  it('is admin-gated and rendered inside the dashboard shell', () => {
    expect(page).toContain("middleware: 'admin'")
    expect(page).toContain("layout: 'dashboard'")
  })

  it('uses promise chaining for its writes, as the rest of the admin does', () => {
    expect(page).toMatch(/\.mutateAsync\([^)]*\)\s*[\s\S]{0,80}\.then\(/)
  })
})
