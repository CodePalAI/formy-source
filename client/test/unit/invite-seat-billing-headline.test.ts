import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

const ROOT = resolve(__dirname, '../..')
const COMPONENT = resolve(ROOT, 'components/workspaces/settings/InviteUser.vue')
const source = readFileSync(COMPONENT, 'utf8')

describe('the invite dialog wiring', () => {
  it('distinguishes known account usage from an unknown billing status', () => {
    expect(source).toContain('nextSeatIsBilled')
    expect(source).toContain('workspaces.invite_user.billing_notice_title_included')
    expect(source).toContain('workspaces.invite_user.billing_notice_title')
    expect(source).toContain('workspaces.invite_user.billing_notice_title_unknown')
  })

  it('still shows the notice only for tiers that bill seats at all', () => {
    // An unlimited bundle bills nothing, so neither headline belongs there.
    expect(source).toContain('canInviteTeamMembers && seatsAreBilled')
  })

  it('uses authoritative account usage rather than local or pending memberships', () => {
    expect(source).toContain('account_seat_usage')
    expect(source).not.toContain('seatMembers')
    expect(source).not.toContain('seatInvites')
    expect(source).toContain('workspaces.invite_user.pending_seats_notice')
  })
})

describe('the included-seat headline copy', () => {
  it('exists in Hebrew and English', () => {
    expect(he.workspaces.invite_user.billing_notice_title_included).toBeTruthy()
    expect(en.workspaces.invite_user.billing_notice_title_included).toBeTruthy()
  })

  it('keeps the remaining-seats placeholder in both locales', () => {
    expect(he.workspaces.invite_user.billing_notice_title_included).toContain('{remaining}')
    expect(en.workspaces.invite_user.billing_notice_title_included).toContain('{remaining}')
  })

  it('describes current availability without promising to reserve an invitation', () => {
    expect(en.workspaces.invite_user.billing_notice_title_included).toContain('available now')
    expect(en.workspaces.invite_user.pending_seats_notice).toContain('do not reserve seats')
  })
})
