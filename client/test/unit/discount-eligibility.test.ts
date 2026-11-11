import { describe, expect, it } from 'vitest'
import {
  PROOF_ACCEPT,
  buildDiscountRequestFormData,
  discountStatusView,
  discountedAmount,
  isValidRegistrationNumber,
  normalizeRegistrationNumber,
  proofFileProblem,
} from '../../lib/billing/discount-eligibility'

/*
 * The nonprofit / student discount as the buyer sees it. The server decides
 * eligibility; these only decide what a screen says and what a form sends.
 */

const eligibility = (overrides = {}) => ({
  offered: true,
  percent: 50,
  request: null,
  can_submit: true,
  subscription: { state: 'none', discounted: false },
  limits: { max_proof_kb: 10240 },
  ...overrides,
})

describe('registration number', () => {
  it('keeps the digits however the number was typed', () => {
    expect(normalizeRegistrationNumber('58-0123456')).toBe('580123456')
    expect(normalizeRegistrationNumber(' 580 123 456 ')).toBe('580123456')
    expect(normalizeRegistrationNumber('58\u05BE0123456')).toBe('580123456')
    expect(normalizeRegistrationNumber('58\u20130123456')).toBe('580123456')
    expect(normalizeRegistrationNumber(null)).toBe('')
  })

  it('takes nine digits and nothing else', () => {
    expect(isValidRegistrationNumber('58-0123456')).toBe(true)
    expect(isValidRegistrationNumber('58012345')).toBe(false)
    expect(isValidRegistrationNumber('5801234567')).toBe(false)
    expect(isValidRegistrationNumber('58O123456')).toBe(false)
    expect(isValidRegistrationNumber('')).toBe(false)
  })
})

describe('proof file', () => {
  const file = (name: string, type: string, size = 1024) => ({ name, type, size })

  it('accepts a PDF or a photo within the limit', () => {
    expect(proofFileProblem(file('confirmation.pdf', 'application/pdf'))).toBeNull()
    expect(proofFileProblem(file('card.jpg', 'image/jpeg'))).toBeNull()
    expect(proofFileProblem(file('IMG_0001.HEIC', 'image/heic'))).toBeNull()
    // Phones often report a HEIC photo with no type at all.
    expect(proofFileProblem(file('IMG_0002.heic', ''))).toBeNull()
  })

  it('names what is wrong with anything else', () => {
    expect(proofFileProblem(null)).toBe('missing')
    expect(proofFileProblem(file('letter.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'))).toBe('type')
    expect(proofFileProblem(file('page.html', 'text/html'))).toBe('type')
    expect(proofFileProblem(file('scan.pdf', 'application/pdf', 11 * 1024 * 1024))).toBe('size')
    expect(proofFileProblem(file('scan.pdf', 'application/pdf', 300 * 1024), { maxKb: 200 })).toBe('size')
  })

  it('offers the same types the server accepts', () => {
    expect(PROOF_ACCEPT).toContain('application/pdf')
    expect(PROOF_ACCEPT).toContain('.heic')
    expect(PROOF_ACCEPT).not.toContain('svg')
  })
})

describe('discountStatusView', () => {
  it('shows nothing where the discount is not offered', () => {
    expect(discountStatusView(null).state).toBe('hidden')
    expect(discountStatusView(eligibility({ offered: false })).state).toBe('hidden')
  })

  it('offers the request to someone who has not asked', () => {
    expect(discountStatusView(eligibility())).toMatchObject({ state: 'none', canSubmit: true, percent: 50 })
  })

  it('reads a withdrawn request as no request', () => {
    expect(discountStatusView(eligibility({ request: { status: 'withdrawn', type: 'student' } })).state).toBe('none')
  })

  it('carries the reason only for a rejection', () => {
    const rejected = discountStatusView(eligibility({ request: { status: 'rejected', type: 'nonprofit', reason: 'המסמך אינו קריא' } }))
    expect(rejected).toMatchObject({ state: 'rejected', reason: 'המסמך אינו קריא', type: 'nonprofit' })
    const approved = discountStatusView(eligibility({ can_submit: false, request: { status: 'approved', type: 'nonprofit', reason: 'x' } }))
    expect(approved).toMatchObject({ state: 'approved', reason: null, canSubmit: false })
  })

  it('knows whether the discount already sits on the subscription', () => {
    const view = discountStatusView(eligibility({
      request: { status: 'approved', type: 'student' },
      subscription: { state: 'trialing', discounted: true },
    }))
    expect(view).toMatchObject({ subscriptionState: 'trialing', subscriptionDiscounted: true })
  })
})

describe('discountedAmount', () => {
  it('halves to the agora', () => {
    expect(discountedAmount(35, 50)).toBe(17.5)
    expect(discountedAmount(29, 50)).toBe(14.5)
    expect(discountedAmount(89, 50)).toBe(44.5)
  })

  it('leaves the price alone without a real discount', () => {
    expect(discountedAmount(35, null)).toBe(35)
    expect(discountedAmount(35, 0)).toBe(35)
    expect(discountedAmount('x', 50)).toBeNull()
  })
})

describe('buildDiscountRequestFormData', () => {
  class FakeFormData {
    entries: Array<[string, unknown, string?]> = []
    append(key: string, value: unknown, name?: string) { this.entries.push([key, value, name]) }
  }

  it('sends a nonprofit request with its normalised number and the file', () => {
    const proof = { name: 'אישור.pdf' }
    const body = buildDiscountRequestFormData({
      type: 'nonprofit',
      organization_name: '  עמותת אור  ',
      registration_number: '58-0123456',
      note: '',
      plan_family: 'lite',
      plan_interval: 'monthly',
      source_surface: 'checkout',
    }, proof, FakeFormData) as unknown as FakeFormData

    expect(body.entries).toEqual([
      ['type', 'nonprofit', undefined],
      ['organization_name', 'עמותת אור', undefined],
      ['registration_number', '580123456', undefined],
      ['plan_family', 'lite', undefined],
      ['plan_interval', 'monthly', undefined],
      ['source_surface', 'checkout', undefined],
      ['proof', proof, 'אישור.pdf'],
    ])
  })

  it('never sends a registration number with a student request', () => {
    const body = buildDiscountRequestFormData({
      type: 'student',
      organization_name: 'הטכניון',
      registration_number: '580123456',
      note: 'סטודנטית לתואר שני',
    }, null, FakeFormData) as unknown as FakeFormData

    expect(body.entries.map(([key]) => key)).toEqual(['type', 'organization_name', 'note'])
  })
})
