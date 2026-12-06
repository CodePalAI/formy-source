import { describe, expect, it } from 'vitest'
import {
  CONNECT_CHECK_NOTE,
  WHERE_TO_FIND_STEPS,
  connectionProblem,
  connectionStatus,
  describeConnectFailure,
  disconnectConsequence,
  formsUsingLabel,
  safePartnerUrl,
  validateConnectInput,
} from '~/lib/payments/cardcom-connect.js'

describe('validateConnectInput mirrors the server rules', () => {
  it('accepts a terminal number and an ASCII API name', () => {
    expect(validateConnectInput({ terminal_number: '1000', api_name: 'CardTest1994' })).toEqual({})
    expect(validateConnectInput({ terminal_number: ' 0001000 ', api_name: ' key.name-1 ' })).toEqual({})
  })

  it('asks for both values', () => {
    const errors = validateConnectInput({ terminal_number: '', api_name: '  ' })
    expect(errors.terminal_number).toEqual(['הזינו את מספר המסוף.'])
    expect(errors.api_name).toEqual(['הזינו את שם המשתמש (API Name).'])
  })

  it('rejects a terminal that is not 1 to 9 digits or is zero', () => {
    for (const terminal of ['12a', '1234567890', '0', '-5', '10 00']) {
      expect(validateConnectInput({ terminal_number: terminal, api_name: 'x' }).terminal_number)
        .toEqual(['מספר המסוף מכיל ספרות בלבד, עד 9 ספרות.'])
    }
  })

  it('rejects an API name with spaces, Hebrew or over 100 characters', () => {
    for (const apiName of ['two words', 'שם', 'a'.repeat(101)]) {
      expect(validateConnectInput({ terminal_number: '1000', api_name: apiName }).api_name)
        .toEqual(['שם המשתמש מכיל אותיות באנגלית, ספרות וסימנים, בלי רווחים ובלי עברית.'])
    }
  })

  it('checks only the API name when replacing the key', () => {
    expect(validateConnectInput({ api_name: 'NewKey' }, { apiNameOnly: true })).toEqual({})
    expect(Object.keys(validateConnectInput({}, { apiNameOnly: true }))).toEqual(['api_name'])
  })
})

describe('describeConnectFailure', () => {
  it('puts a refused credential under its field', () => {
    const described = describeConnectFailure({
      statusCode: 422,
      data: {
        message: 'שם המשתמש (API Name) או מספר המסוף לא נכונים.',
        outcome: 'invalid',
        reason: 'wrong_api_name',
        errors: { api_name: ['שם המשתמש (API Name) או מספר המסוף לא נכונים.'] },
      },
    })
    expect(described).toMatchObject({
      tone: 'error',
      message: null,
      reason: 'wrong_api_name',
      fieldErrors: { api_name: ['שם המשתמש (API Name) או מספר המסוף לא נכונים.'] },
    })
  })

  it('shows an inconclusive answer as a retryable note', () => {
    const described = describeConnectFailure({
      statusCode: 422,
      data: { message: 'לא הצלחנו להגיע לקארדקום. נסו שוב בעוד דקה.', outcome: 'inconclusive', reason: 'network' },
    })
    expect(described).toMatchObject({ tone: 'warning', message: 'לא הצלחנו להגיע לקארדקום. נסו שוב בעוד דקה.', fieldErrors: null })
  })

  it('offers the existing connection on a conflict', () => {
    const described = describeConnectFailure({
      statusCode: 422,
      data: {
        message: 'המסוף הזה כבר מחובר בסביבת העבודה.',
        outcome: 'conflict',
        reason: 'already_connected',
        errors: { terminal_number: ['המסוף הזה כבר מחובר בסביבת העבודה.'] },
        connection_id: 'abc-123',
      },
    })
    expect(described.existingConnectionId).toBe('abc-123')
    expect(described.fieldErrors).toHaveProperty('terminal_number')
  })

  it('never shows framework English, and says something useful for throttling', () => {
    expect(describeConnectFailure({ statusCode: 500, data: { message: 'Server Error' } }).message)
      .toBe('לא הצלחנו לאמת את הפרטים מול קארדקום. נסו שוב בעוד דקה.')
    expect(describeConnectFailure({ statusCode: 422, data: { message: 'The given data was invalid.' } }).message)
      .toBe('לא הצלחנו לאמת את הפרטים מול קארדקום. נסו שוב בעוד דקה.')
    expect(describeConnectFailure({ statusCode: 429, data: { message: 'Too Many Attempts.' } }).message)
      .toBe('יותר מדי ניסיונות בזמן קצר. חכו דקה ונסו שוב.')
  })

  it('returns the connection the server sent back with a failed check', () => {
    const connection = { id: 'c1', status: 'invalid', last_error_code: 'wrong_api_name' }
    expect(describeConnectFailure({ statusCode: 422, data: { outcome: 'invalid', reason: 'wrong_api_name', data: connection } }).connection)
      .toEqual(connection)
  })
})

describe('connection status and problems', () => {
  it('names the fix on the badge', () => {
    expect(connectionStatus({ status: 'verified' })).toEqual({ label: 'מחובר', color: 'success' })
    expect(connectionStatus({ status: 'pending' }).label).toBe('בבדיקה')
    expect(connectionStatus({ status: 'invalid', last_error_code: 'wrong_api_name' }))
      .toEqual({ label: 'צריך לעדכן פרטים', color: 'error' })
    expect(connectionStatus({ status: 'invalid', last_error_code: 'create_rejected' }))
      .toEqual({ label: 'צריך טיפול בקארדקום', color: 'error' })
  })

  it('explains an invalid connection and points at one action', () => {
    expect(connectionProblem({ status: 'verified' })).toBeNull()
    expect(connectionProblem({ status: 'invalid', last_error_code: 'wrong_api_name' })?.action).toBe('update')
    expect(connectionProblem({ status: 'invalid', last_error_code: 'create_rejected' })?.action).toBe('check')
    expect(connectionProblem({ status: 'invalid', last_error_code: 'something_new' })?.action).toBe('update')
  })

  it('counts forms in Hebrew', () => {
    expect(formsUsingLabel(undefined)).toBeNull()
    expect(formsUsingLabel(0)).toBe('עדיין אף טופס לא גובה תשלום דרך החיבור הזה.')
    expect(formsUsingLabel(1)).toBe('טופס אחד גובה תשלום דרך החיבור הזה.')
    expect(formsUsingLabel(3)).toBe('3 טפסים גובים תשלום דרך החיבור הזה.')
    expect(disconnectConsequence(0)).toBe('אף טופס לא גובה תשלום דרך החיבור הזה.')
    expect(disconnectConsequence(1)).toContain('הוא לא יקבל תגובות חדשות')
    expect(disconnectConsequence(4)).toContain('4 טפסים')
  })
})

describe('copy', () => {
  it('never asks for the API password and explains the ₪1 check', () => {
    expect(WHERE_TO_FIND_STEPS.join(' ')).toContain('את הסיסמה של המפתח לא צריך')
    expect(CONNECT_CHECK_NOTE).toContain('₪1')
    expect(CONNECT_CHECK_NOTE).toContain('לא גובה כסף')
  })
})

describe('safePartnerUrl', () => {
  it('keeps an https link exactly as configured', () => {
    const url = 'https://secure.cardcom.solutions/partners/signup?ref=Formy'
    expect(safePartnerUrl(url)).toBe(url)
    expect(safePartnerUrl(`  ${url}  `)).toBe(url)
  })

  it('drops anything that is not an https URL', () => {
    for (const value of [null, undefined, '', '   ', 'http://cardcom.example/signup', 'javascript:alert(1)', 'not a url', 42]) {
      expect(safePartnerUrl(value)).toBeNull()
    }
  })
})
