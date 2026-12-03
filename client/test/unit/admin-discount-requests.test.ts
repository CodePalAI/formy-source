import { describe, expect, it } from 'vitest'
import {
  discountRequestApprovalEffectKey,
  discountRequestReviewLink,
  discountRequestStatusColor,
  discountRequestStatusKey,
  discountRequestSubscriptionStateKey,
  discountRequestTypeKey,
  duplicateWarnings,
  formatProofSize,
  isDecidable,
  parseRequestQueryParam,
} from '../../lib/backoffice/discount-requests.js'

describe('admin discount request helpers', () => {
  it('maps statuses to badge colours and i18n keys', () => {
    expect(discountRequestStatusColor('pending')).toBe('warning')
    expect(discountRequestStatusColor('approved')).toBe('success')
    expect(discountRequestStatusColor('rejected')).toBe('error')
    expect(discountRequestStatusColor('future')).toBe('neutral')
    expect(discountRequestStatusKey('pending')).toBe('admin.backoffice.discount_requests.status_pending')
  })

  it('builds enum i18n keys with normalized tokens', () => {
    expect(discountRequestTypeKey('nonprofit')).toBe('admin.backoffice.discount_requests.type_nonprofit')
    expect(discountRequestSubscriptionStateKey('past_due')).toBe('admin.backoffice.discount_requests.subscription_past_due')
  })

  it('describes what approval does for each subscription state', () => {
    expect(discountRequestApprovalEffectKey('none')).toContain('none')
    expect(discountRequestApprovalEffectKey('active')).toContain('active')
    expect(discountRequestApprovalEffectKey('trialing')).toContain('trialing')
    expect(discountRequestApprovalEffectKey('unknown')).toContain('none')
  })

  it('formats proof sizes without inventing data for missing values', () => {
    expect(formatProofSize(null)).toBe('')
    expect(formatProofSize(999, 'en-US')).toBe('999 B')
    expect(formatProofSize(1536, 'en-US')).toBe('2 KB')
    expect(formatProofSize(1_500_000, 'en-US')).toBe('1.5 MB')
  })

  it('only treats pending requests as decidable', () => {
    expect(isDecidable({ status: 'pending' })).toBe(true)
    expect(isDecidable({ status: 'approved' })).toBe(false)
    expect(isDecidable(null)).toBe(false)
  })

  it('parses review deep-link identifiers safely', () => {
    expect(parseRequestQueryParam('42')).toBe('42')
    expect(parseRequestQueryParam(['7', '8'])).toBe('7')
    expect(parseRequestQueryParam(' 9 ')).toBe('9')
    expect(parseRequestQueryParam('abc')).toBe('')
    expect(discountRequestReviewLink(42)).toBe('/admin/discount-requests?request=42')
    expect(discountRequestReviewLink('bad')).toBe('/admin/discount-requests')
  })

  it('summarises duplicate warnings by kind', () => {
    const warnings = duplicateWarnings({
      duplicates: {
        registration_number: [{ user_id: 1, email: 'first@example.test', status: 'approved' }],
        proof: [
          { user_id: 2, email: 'second@example.test', status: 'pending' },
          { user_id: 3, email: 'third@example.test', status: 'rejected' },
        ],
      },
    })

    expect(warnings).toEqual([
      {
        kind: 'registration_number',
        count: 1,
        entries: [{ user_id: 1, email: 'first@example.test', status: 'approved' }],
        emails: ['first@example.test'],
        statuses: ['approved'],
      },
      {
        kind: 'proof',
        count: 2,
        entries: [
          { user_id: 2, email: 'second@example.test', status: 'pending' },
          { user_id: 3, email: 'third@example.test', status: 'rejected' },
        ],
        emails: ['second@example.test', 'third@example.test'],
        statuses: ['pending', 'rejected'],
      },
    ])
  })
})
