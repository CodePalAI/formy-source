import { describe, expect, it } from 'vitest'
import {
  CONFLICT_DATABASE_FIELDS_UPDATE,
  CONFLICT_EDITABLE_SUBMISSIONS,
  CONFLICT_MESSAGES,
  CONFLICT_MORNING_TAX_INVOICE,
  CONFLICT_SIGNING_ROUND,
  DOCUMENT_CARDCOM,
  DOCUMENT_NONE,
  MAX_INSTALLMENTS,
  PRODUCT_NAME_MAX,
  blockProblems,
  cardcomBlockDefaults,
  choiceQuestionChoices,
  computedFieldChoices,
  connectionIsUsable,
  fieldChoices,
  formulaTokens,
  installmentOptions,
  installmentsLabel,
  missingParts,
  normalizeAmountInput,
  offersPaymentBlock,
  optionPriceRange,
  optionPriceRows,
  paymentConflicts,
  takesProviderPayments,
} from '../../lib/forms/payments/cardcom-block'
import {
  NOTHING,
  OWED,
  REFUSED,
  REASON_BELOW_MINIMUM,
  REASON_CONFIGURATION,
  REASON_HIDDEN,
  REASON_UNRESOLVED,
  REASON_ZERO,
  SOURCE_COMPUTED,
  SOURCE_FIXED,
  SOURCE_OPTION_PRICES,
} from '../../lib/forms/payments/resolvePaymentAmount'
import {
  SUMMARY_AMOUNT,
  SUMMARY_NONE,
  SUMMARY_PENDING,
  SUMMARY_UNSET,
  paymentSummaryView,
} from '../../lib/forms/payments/payment-summary'

const block = (overrides: Record<string, unknown> = {}) => ({
  id: 'pay',
  type: 'payment',
  ...cardcomBlockDefaults(),
  ...overrides,
})

const properties = [
  { id: 'name', type: 'text', name: 'שם מלא' },
  { id: 'mail', type: 'email', name: 'אימייל' },
  { id: 'phone', type: 'phone_number', name: 'טלפון' },
  { id: 'id_number', type: 'number', name: 'ת״ז' },
  { id: 'untitled', type: 'text', name: '  ' },
  { id: 'sign', type: 'signature', name: 'חתימה' },
  { id: 'upload', type: 'files', name: 'קובץ' },
  { id: 'intro', type: 'nf-text', name: 'פתיח' },
  {
    id: 'session', type: 'select', name: 'מועד',
    select: { options: [{ id: 'am', name: 'בוקר' }, { id: 'pm', name: '' }, { id: null, name: 'ללא מזהה' }] },
  },
  { id: 'extras', type: 'multi_select', name: 'תוספות', multi_select: { options: [{ id: 'mug', name: 'ספל' }] } },
  { id: 'total', type: 'computed', name: 'סה״כ', formula: '{session} * 120' },
]

describe('where the payment block is offered', () => {
  it('offers Cardcom wherever the workspace takes payments, or will after upgrading', () => {
    expect(takesProviderPayments({ payments_state: 'available' })).toBe(true)
    expect(takesProviderPayments({ payments_state: 'plan_required' })).toBe(true)
    expect(takesProviderPayments({ payments_state: 'off' })).toBe(false)
    expect(takesProviderPayments(null)).toBe(false)
  })

  it('keeps the dormant Stripe tile where that deployment still runs it', () => {
    expect(offersPaymentBlock({ payments_state: 'off' }, true)).toBe(true)
    expect(offersPaymentBlock({ payments_state: 'off' }, false)).toBe(false)
    expect(offersPaymentBlock({ payments_state: 'plan_required' })).toBe(true)
  })
})

describe('a connection a block may charge through', () => {
  it('takes a live terminal Cardcom accepts payment pages on', () => {
    expect(connectionIsUsable({ accepts_payments: true, is_test: false })).toBe(true)
    expect(connectionIsUsable({ accepts_payments: false, is_test: false })).toBe(false)
    expect(connectionIsUsable(null)).toBe(false)
  })

  it('keeps the shared test terminal for staff', () => {
    const test = { accepts_payments: true, is_test: true }
    expect(connectionIsUsable(test)).toBe(false)
    expect(connectionIsUsable(test, { canUseTestTerminal: true })).toBe(true)
  })
})

describe('a new Cardcom block', () => {
  it('leaves the price and the tax document for the owner to choose', () => {
    expect(cardcomBlockDefaults()).toMatchObject({
      provider: 'cardcom',
      connection_id: null,
      amount_source: SOURCE_FIXED,
      amount: null,
      max_installments: 1,
      document: { mode: null },
    })
  })

  it('never shares nested state between two blocks', () => {
    const first = cardcomBlockDefaults()
    const second = cardcomBlockDefaults()
    first.document.mode = DOCUMENT_CARDCOM
    first.option_prices.am = '120'
    expect(second.document.mode).toBeNull()
    expect(second.option_prices).toEqual({})
  })
})

describe('questions the block reads', () => {
  it('offers the natural fields for each detail, and never a signature or a file', () => {
    expect(fieldChoices(properties, 'name')).toEqual([
      { name: 'שם מלא', value: 'name' },
      { name: 'שאלה ללא שם', value: 'untitled' },
    ])
    expect(fieldChoices(properties, 'email')).toEqual([{ name: 'אימייל', value: 'mail' }])
    expect(fieldChoices(properties, 'phone').map(choice => choice.value)).toEqual(['name', 'phone', 'untitled'])
    expect(fieldChoices(properties, 'tax_id').map(choice => choice.value)).toEqual(['name', 'id_number', 'untitled'])
  })

  it('keeps the field already chosen on the list, so the select never goes blank', () => {
    expect(fieldChoices(properties, 'email', 'name').map(choice => choice.value)).toEqual(['mail', 'name'])
    expect(fieldChoices(properties, 'email', 'sign').map(choice => choice.value)).toEqual(['mail'])
    expect(fieldChoices(properties, 'email', 'gone').map(choice => choice.value)).toEqual(['mail'])
  })

  it('lists choice questions for prices and calculated fields for amounts', () => {
    expect(choiceQuestionChoices(properties).map(choice => choice.value)).toEqual(['session', 'extras'])
    expect(computedFieldChoices(properties)).toEqual([{ name: 'סה״כ', value: 'total' }])
    expect(choiceQuestionChoices(null)).toEqual([])
  })
})

describe('prices by option', () => {
  const session = properties.find(field => field.id === 'session')

  it('shows one row per option the owner can price, keeping what was typed', () => {
    expect(optionPriceRows(session, { am: '120', pm: 80 })).toEqual([
      { id: 'am', name: 'בוקר', price: '120' },
      { id: 'pm', name: 'pm', price: '80' },
    ])
    expect(optionPriceRows(session, ['120'])).toEqual([
      { id: 'am', name: 'בוקר', price: '' },
      { id: 'pm', name: 'pm', price: '' },
    ])
    expect(optionPriceRows({ type: 'text' }, { am: '1' })).toEqual([])
  })

  it('reads the cheapest and dearest valid price, in agorot', () => {
    expect(optionPriceRange([
      { price: '120' }, { price: '80.5' }, { price: '' }, { price: 'abc' }, { price: '0.5' }, { price: '50000.01' },
    ])).toEqual({ min: 8050, max: 12000 })
    expect(optionPriceRange([{ price: '' }, { price: '0.99' }])).toBeNull()
    expect(optionPriceRange(null)).toBeNull()
  })
})

describe('a typed price', () => {
  it.each([
    [' 1,200 ₪', '1200'],
    ['\u200e₪180.50', '180.50'],
    ['\u200f 99 \u200f', '99'],
    [0, '0'],
    ['abc', 'abc'],
    ['', null],
    ['  ', null],
    [null, null],
    [undefined, null],
  ])('stores %j as %j, without rounding', (typed, stored) => {
    expect(normalizeAmountInput(typed)).toBe(stored)
  })
})

describe('a calculation as the owner reads it', () => {
  it('names each field and spells the operators out', () => {
    expect(formulaTokens('{session}*120/{gone}', properties)).toEqual([
      { kind: 'field', text: 'מועד' },
      { kind: 'text', text: ' × 120 ÷ ' },
      { kind: 'field', text: 'שדה שנמחק' },
    ])
  })

  it('drops the gaps between fields and reads nothing from an empty formula', () => {
    expect(formulaTokens('{session} {total}', properties)).toEqual([
      { kind: 'field', text: 'מועד' },
      { kind: 'field', text: 'סה״כ' },
    ])
    expect(formulaTokens('  ', properties)).toEqual([])
    expect(formulaTokens(null, properties)).toEqual([])
  })
})

describe('settings a payment cannot live with', () => {
  const morning = (documentType: number, status = 'active') => ({
    integration_id: 'morning', status, data: { document_type: documentType },
  })

  it('names each conflict with the server\'s sentence', () => {
    const form = {
      signing_flow_enabled: true,
      signing_flow_steps: [{ id: 'step' }],
      editable_submissions: true,
      database_fields_update: ['mail'],
    }
    const conflicts = paymentConflicts(form, block({ document: { mode: DOCUMENT_CARDCOM } }), [morning(305)])
    expect(conflicts).toEqual([
      CONFLICT_SIGNING_ROUND,
      CONFLICT_EDITABLE_SUBMISSIONS,
      CONFLICT_DATABASE_FIELDS_UPDATE,
      CONFLICT_MORNING_TAX_INVOICE,
    ])
    for (const conflict of conflicts) expect(CONFLICT_MESSAGES[conflict]).toMatch(/\S/)
  })

  it('lets a form without those settings be', () => {
    const form = { signing_flow_enabled: true, signing_flow_steps: [], editable_submissions: false, database_fields_update: [] }
    expect(paymentConflicts(form, block({ document: { mode: DOCUMENT_CARDCOM } }), [morning(320), morning(305, 'inactive')])).toEqual([])
    expect(paymentConflicts(form, block({ document: { mode: DOCUMENT_NONE } }), [morning(305)])).toEqual([])
  })

  it('leaves the Stripe block to its own rules', () => {
    expect(paymentConflicts({ editable_submissions: true }, { id: 'stripe', type: 'payment' })).toEqual([])
  })
})

describe('what a block still needs', () => {
  it('asks a new block for its price and its document', () => {
    expect(Object.keys(blockProblems(block(), properties))).toEqual(['amount', 'document.mode'])
  })

  it('takes a complete fixed-price block', () => {
    expect(blockProblems(block({ amount: '180', max_installments: 3, document: { mode: DOCUMENT_NONE } }), properties)).toEqual({})
    expect(blockProblems(block({ amount: '50000', max_installments: '12', document: { mode: DOCUMENT_NONE } }), properties)).toEqual({})
  })

  it.each(['0.99', '50000.01', '1.234', 'abc', ''])('refuses a fixed price of %j', (amount) => {
    expect(blockProblems(block({ amount, document: { mode: DOCUMENT_NONE } }), properties)).toHaveProperty('amount')
  })

  it('asks a by-option block for its question and at least one valid price', () => {
    const byOption = (overrides: Record<string, unknown>) => blockProblems(block({
      amount_source: SOURCE_OPTION_PRICES, document: { mode: DOCUMENT_NONE }, ...overrides,
    }), properties)

    expect(byOption({ amount_field_id: 'name' })).toHaveProperty('amount_field_id')
    expect(byOption({ amount_field_id: 'session', option_prices: {} }).option_prices).toBe('הזינו מחיר לפחות לאפשרות אחת.')
    expect(byOption({ amount_field_id: 'session', option_prices: { am: '120', pm: '0.5' } }).option_prices)
      .toContain('"pm"')
    expect(byOption({ amount_field_id: 'session', option_prices: { am: '120', pm: '' } })).toEqual({})
  })

  it('asks a calculated amount for a calculated field that is on', () => {
    const computed = (overrides: Record<string, unknown>, options = {}) => blockProblems(block({
      amount_source: SOURCE_COMPUTED, document: { mode: DOCUMENT_NONE }, ...overrides,
    }), properties, options)

    expect(computed({ amount_field_id: 'name' })).toHaveProperty('amount_field_id')
    expect(computed({ amount_field_id: 'total' })).toEqual({})
    expect(computed({ amount_field_id: 'total' }, { computedFieldsEnabled: false }).amount_field_id)
      .toContain('שדות מחושבים לא זמינים')
    expect(blockProblems(block({ amount_source: 'guess', document: { mode: DOCUMENT_NONE } }), properties))
      .toHaveProperty('amount_source')
  })

  it('holds installments and the product name to Cardcom\'s limits', () => {
    const base = { amount: '180', document: { mode: DOCUMENT_NONE } }
    expect(blockProblems(block({ ...base, max_installments: MAX_INSTALLMENTS + 1 }), properties)).toHaveProperty('max_installments')
    expect(blockProblems(block({ ...base, max_installments: 0 }), properties)).toHaveProperty('max_installments')
    expect(blockProblems(block({ ...base, product_name: 'א'.repeat(PRODUCT_NAME_MAX + 1) }), properties)).toHaveProperty('product_name')
    expect(blockProblems(block({ ...base, product_name: ` ${'א'.repeat(PRODUCT_NAME_MAX)} ` }), properties)).toEqual({})
  })

  it('needs a name for a Cardcom document, and an email field for its email', () => {
    const withDocument = (document: Record<string, unknown>) => blockProblems(block({
      amount: '180', document: { mode: DOCUMENT_CARDCOM, ...document },
    }), properties)

    expect(withDocument({})).toHaveProperty('document.name_field_id')
    expect(withDocument({ name_field_id: 'gone' })['document.name_field_id']).toContain('כבר לא קיים')
    expect(withDocument({ name_field_id: 'name', email_field_id: 'name' })['document.email_field_id']).toBe('בחרו שדה אימייל.')
    expect(withDocument({ name_field_id: 'name', tax_id_field_id: 'sign' })).toHaveProperty('document.tax_id_field_id')
    expect(withDocument({ name_field_id: 'name', email_field_id: 'mail', tax_id_field_id: 'id_number' })).toEqual({})
  })

  it('checks the details copied to Cardcom\'s page', () => {
    const prefill = (fields: Record<string, unknown>) => blockProblems(block({
      amount: '180', document: { mode: DOCUMENT_NONE }, prefill: fields,
    }), properties)

    expect(prefill({ email_field_id: 'name' })['prefill.email_field_id']).toBe('בחרו שדה אימייל.')
    expect(prefill({ phone_field_id: 'gone' })['prefill.phone_field_id']).toContain('כבר לא קיים')
    expect(prefill({ name_field_id: 'name', email_field_id: 'mail', phone_field_id: 'phone' })).toEqual({})
  })

  it('has nothing to say about a Stripe block', () => {
    expect(blockProblems({ id: 'stripe', type: 'payment' }, properties)).toEqual({})
  })

  it('lists what is missing in the panel\'s order', () => {
    const problems = { 'prefill.email_field_id': 'x', 'document.mode': 'x', option_prices: 'x', max_installments: 'x', product_name: 'x' }
    expect(missingParts(problems, { connection: true })).toEqual([
      'חיבור לקארדקום', 'סכום', 'מספר תשלומים', 'תיאור החיוב', 'מסמך לתשלום', 'פרטים לדף התשלום',
    ])
    expect(missingParts({})).toEqual([])
    expect(missingParts(null, { connection: true })).toEqual(['חיבור לקארדקום'])
  })
})

describe('installments', () => {
  it('reads one payment up to Cardcom\'s maximum', () => {
    const options = installmentOptions()
    expect(options).toHaveLength(MAX_INSTALLMENTS)
    expect(options[0]).toEqual({ name: 'תשלום אחד', value: 1 })
    expect(options.at(-1)).toEqual({ name: `עד ${MAX_INSTALLMENTS} תשלומים`, value: MAX_INSTALLMENTS })
  })

  it('says nothing about a single payment', () => {
    expect(installmentsLabel(1)).toBe('')
    expect(installmentsLabel('3')).toBe('עד 3 תשלומים')
    expect(installmentsLabel('many')).toBe('')
  })
})

describe('what the respondent sees of the amount', () => {
  const byOption = block({ amount_source: SOURCE_OPTION_PRICES, amount_field_id: 'session' })
  const resolution = (outcome: string, amountMinor: number | null, reason: string | null, source: string | null) => ({
    outcome, amountMinor, reason, source,
  })

  it('shows what is owed, even outside the bounds the submit will explain', () => {
    expect(paymentSummaryView(resolution(OWED, 18000, null, SOURCE_FIXED), block(), {})).toBe(SUMMARY_AMOUNT)
    expect(paymentSummaryView(resolution(REFUSED, 50, REASON_BELOW_MINIMUM, SOURCE_FIXED), block(), {})).toBe(SUMMARY_AMOUNT)
  })

  it('waits for the answers an amount depends on', () => {
    expect(paymentSummaryView(resolution(REFUSED, null, REASON_UNRESOLVED, SOURCE_COMPUTED), block(), {})).toBe(SUMMARY_PENDING)
    expect(paymentSummaryView(resolution(NOTHING, null, REASON_ZERO, SOURCE_OPTION_PRICES), byOption, {})).toBe(SUMMARY_PENDING)
    expect(paymentSummaryView(resolution(NOTHING, null, REASON_ZERO, SOURCE_OPTION_PRICES), byOption, { session: [] })).toBe(SUMMARY_PENDING)
  })

  it('shows nothing when nothing is owed or the block is hidden', () => {
    expect(paymentSummaryView(resolution(NOTHING, null, REASON_ZERO, SOURCE_OPTION_PRICES), byOption, { session: 'am' })).toBe(SUMMARY_NONE)
    expect(paymentSummaryView(resolution(NOTHING, null, REASON_HIDDEN, SOURCE_OPTION_PRICES), byOption, {})).toBe(SUMMARY_NONE)
    expect(paymentSummaryView(resolution(NOTHING, null, REASON_ZERO, SOURCE_FIXED), block(), {})).toBe(SUMMARY_NONE)
  })

  it('tells only the owner that the price is not set yet', () => {
    const unset = resolution(REFUSED, null, REASON_CONFIGURATION, SOURCE_FIXED)
    expect(paymentSummaryView(unset, block(), {}, { isAdminPreview: true })).toBe(SUMMARY_UNSET)
    expect(paymentSummaryView(unset, block(), {})).toBe(SUMMARY_NONE)
  })
})
