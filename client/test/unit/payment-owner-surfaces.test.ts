import { describe, expect, it } from 'vitest'
import {
  PAYMENT_FILTERS,
  PAYMENT_ROW_KEY,
  PAYMENT_STATUSES,
  formCollectsPayments,
  paymentOf,
  paymentPresentation,
  paymentStatusPresentation,
} from '../../lib/forms/payments/owner-payment.js'
import { toSubmissionRow } from '../../lib/forms/submission-row.js'
import { submissionCellValue } from '../../lib/forms/submissionPresentation.js'
import { buildExportPayload, createExportContext, hasExportFilter } from '../../lib/forms/submissionExport.js'
import { buildPdfBlocks, providerPaymentDetails } from '../../lib/forms/pdf/PdfDocumentModel.js'

/**
 * Where the owner meets a response's payment: the table, the card list, the
 * response itself, the export and the PDF. Every one of them reads the
 * server's record, and none may make a payment look settled that is not.
 */

const block = {
  id: 'pay',
  name: 'תשלום',
  type: 'payment',
  provider: 'cardcom',
  amount_source: 'fixed',
  amount: '180',
}

const paid = {
  id: 'fp_1',
  provider: 'cardcom',
  status: 'paid',
  amount_minor: 18000,
  currency: 'ILS',
  test_mode: false,
  paid: { transaction_id: '180000001', amount_minor: 18000, installments: 3, card_last4: '0008' },
  issues: [],
}

const owing = { ...paid, status: 'awaiting_payment', amount_minor: 25000, paid: null }

describe('owner payment presentation', () => {
  it('gives every status its own icon as well as its colour', () => {
    const icons = PAYMENT_STATUSES.map(status => paymentStatusPresentation(status).icon)

    expect(new Set(icons).size).toBe(PAYMENT_STATUSES.length)
    expect(paymentStatusPresentation('paid')).toMatchObject({ status: 'paid', tone: 'success' })
  })

  it('shows a status it does not know as one to look at, never as paid', () => {
    expect(paymentStatusPresentation('refunded').status).toBe('needs_review')
    expect(paymentStatusPresentation(undefined).status).toBe('needs_review')
  })

  it('reads what was charged once paid, and what is owed until then', () => {
    expect(paymentPresentation({ ...paid, paid: { ...paid.paid, amount_minor: 17950 } }))
      .toMatchObject({ status: 'paid', amountMinor: 17950, amountText: '₪179.50', installments: 3, needsAttention: false })
    expect(paymentPresentation(owing))
      .toMatchObject({ status: 'awaiting_payment', amountMinor: 25000, amountText: '₪250', installments: null })
  })

  it('keeps a paid response with a second charge reading "paid", with a mark to look at', () => {
    const view = paymentPresentation({ ...paid, issues: [{ type: 'duplicate_charge', transaction_id: '2' }] })

    expect(view).toMatchObject({ status: 'paid', needsAttention: true })
    expect(paymentPresentation({ ...paid, status: 'needs_review' })?.needsAttention).toBe(true)
  })

  it('says when a payment was taken on a test terminal', () => {
    expect(paymentPresentation({ ...paid, test_mode: true })?.testMode).toBe(true)
    expect(paymentPresentation(paid)?.testMode).toBe(false)
  })

  it('has nothing to show for a response that owes nothing', () => {
    expect(paymentPresentation(null)).toBeNull()
    expect(paymentPresentation('paid')).toBeNull()
    expect(paymentPresentation([paid])).toBeNull()
  })

  it('offers the same filters the server applies', () => {
    expect(PAYMENT_FILTERS).toEqual(['all', 'paid', 'awaiting_payment', 'not_paid', 'needs_review'])
  })
})

describe('which forms take payments', () => {
  it('finds a provider block among the fields, or among the removed ones', () => {
    expect(formCollectsPayments({ properties: [{ id: 'name', type: 'text' }, block] })).toBe(true)
    expect(formCollectsPayments({ properties: [], removed_properties: [block] })).toBe(true)
    expect(formCollectsPayments({ properties: { pay: block } })).toBe(true)
  })

  it('leaves out the dormant Stripe block and forms without a block', () => {
    expect(formCollectsPayments({ properties: [{ id: 'stripe', type: 'payment' }] })).toBe(false)
    expect(formCollectsPayments({ properties: [{ id: 'name', type: 'text' }] })).toBe(false)
    expect(formCollectsPayments(null)).toBe(false)
  })
})

describe('a response\'s payment in the table', () => {
  it('keeps the server record beside the answers, under a key no field takes', () => {
    const row = toSubmissionRow({ id: 7, data: { name: 'דנה' }, payment: paid })

    expect(row[PAYMENT_ROW_KEY]).toEqual(paid)
    expect(paymentOf(row)).toEqual(paid)
    expect(row.name).toBe('דנה')
  })

  it('adds nothing to a response that owes nothing', () => {
    const row = toSubmissionRow({ id: 8, data: { name: 'דנה' } })

    expect(row).not.toHaveProperty(PAYMENT_ROW_KEY)
    expect(paymentOf(row)).toBeNull()
  })

  it('cannot be faked by an answer that is not a record', () => {
    expect(paymentOf({ [PAYMENT_ROW_KEY]: 'paid' })).toBeNull()
  })

  it('shows the payment record in the block\'s column, and the answer in every other', () => {
    const row = toSubmissionRow({ id: 7, data: { name: 'דנה' }, payment: paid })

    expect(submissionCellValue(row, block)).toEqual(paid)
    expect(submissionCellValue(row, { id: 'name', type: 'text' })).toBe('דנה')
    expect(submissionCellValue({ name: 'דנה' }, block)).toBeNull()
  })
})

describe('the export', () => {
  const props = { form: { id: 1 }, filteredCount: 4, totalCount: 9, search: '', status: 'all' }

  it('carries the payment filter into a filtered export', () => {
    const context = createExportContext({ ...props, paymentStatus: 'paid' })

    expect(hasExportFilter(context)).toBe(true)
    expect(buildExportPayload(context, { scope: 'filtered', format: 'csv' })).toMatchObject({ payment_status: 'paid' })
  })

  it('leaves it out of an export of everything', () => {
    const context = createExportContext({ ...props, paymentStatus: 'paid' })

    expect(buildExportPayload(context, { scope: 'all', format: 'csv' })).not.toHaveProperty('payment_status')
  })

  it('sends nothing when the table is not filtered by payment', () => {
    const context = createExportContext({ ...props, search: 'דנה' })

    expect(hasExportFilter(context)).toBe(true)
    expect(buildExportPayload(context, { scope: 'filtered', format: 'csv' })).not.toHaveProperty('payment_status')
  })

  it('offers no filtered export while nothing filters the table', () => {
    const context = createExportContext(props)

    expect(hasExportFilter(context)).toBe(false)
    expect(buildExportPayload(context, { scope: 'all', format: 'csv' })).not.toHaveProperty('payment_status')
  })
})

describe('the PDF', () => {
  it('prints what the payer already knows: amount, deal number and where it stands', () => {
    expect(providerPaymentDetails(paid)).toEqual({
      reference: '180000001',
      status: 'paid',
      amount: 18000,
      currency: 'ILS',
    })
  })

  it('prints a payment under review as being checked, without card digits', () => {
    const details = providerPaymentDetails({ ...paid, status: 'needs_review' })

    expect(details.status).toBe('in_review')
    expect(JSON.stringify(details)).not.toContain('0008')
  })

  it('prints the owed amount until the payment is verified', () => {
    expect(providerPaymentDetails(owing)).toMatchObject({ reference: '', status: 'awaiting_payment', amount: 25000 })
    expect(providerPaymentDetails(null)).toEqual({ reference: '', status: '', amount: null, currency: '' })
  })

  const form = { properties: [{ id: 'name', name: 'שם', type: 'text' }, block] }
  const paymentBlock = (blocks: Array<Record<string, unknown>>) => blocks.find(item => item.id === 'pay')

  it('adds the verified payment to a response\'s copy, from the server envelope or a table row', () => {
    const fromEnvelope = paymentBlock(buildPdfBlocks(form, { submission: { data: { name: 'דנה' }, payment: paid } }))
    const fromRow = paymentBlock(buildPdfBlocks(form, { submission: toSubmissionRow({ data: { name: 'דנה' }, payment: paid }) }))

    expect(JSON.stringify(fromEnvelope)).toContain('180000001')
    expect(JSON.stringify(fromRow)).toContain('180000001')
  })

  it('leaves the block off a blank form and off a response that owes nothing', () => {
    expect(paymentBlock(buildPdfBlocks(form, {}))).toBeUndefined()
    expect(paymentBlock(buildPdfBlocks(form, { submission: { data: { name: 'דנה' } } }))).toBeUndefined()
  })
})
