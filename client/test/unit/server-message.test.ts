import { describe, expect, it } from 'vitest'

import { isConnectionFailure, readableServerMessage } from '../../lib/server-message.js'

/**
 * The bug these tests exist for was found in the AI chat and then found again,
 * unchanged, in about twenty other places: `error?.data?.message || t(...)`
 * relays whatever the server said, and when the server is Laravel answering an
 * unhandled exception, what it said is "Server Error".
 */
describe('readableServerMessage', () => {
  it('relays product copy written in the reader’s language', () => {
    const error = { data: { message: 'לא נותרו בקשות במסלול הנוכחי.' } }

    expect(readableServerMessage(error)).toBe('לא נותרו בקשות במסלול הנוכחי.')
  })

  it('refuses Laravel’s English fault message', () => {
    expect(readableServerMessage({ data: { message: 'Server Error' } })).toBeNull()
  })

  it('refuses the English authorization message', () => {
    const error = { data: { message: 'This action is unauthorized.' } }

    expect(readableServerMessage(error)).toBeNull()
  })

  it('reads a message carried in any of the three shapes this app throws', () => {
    const hebrew = 'הבקשה נדחתה.'

    expect(readableServerMessage({ data: { message: hebrew } })).toBe(hebrew)
    expect(readableServerMessage({ response: { data: { message: hebrew } } })).toBe(hebrew)
    expect(readableServerMessage({ response: { _data: { message: hebrew } } })).toBe(hebrew)
  })

  it('has nothing to say about an error that carries no message', () => {
    expect(readableServerMessage(new Error('boom'))).toBeNull()
    expect(readableServerMessage(undefined)).toBeNull()
    expect(readableServerMessage({ data: { message: '   ' } })).toBeNull()
  })

  it('leaves English readers their English messages', () => {
    const error = { data: { message: 'Server Error' } }

    expect(readableServerMessage(error, { locale: 'en' })).toBe('Server Error')
  })

  it('relays a mixed message that names a product term in Latin script', () => {
    const error = { data: { message: 'לא הצלחנו להתחבר ל-Google Sheets.' } }

    expect(readableServerMessage(error)).toBe('לא הצלחנו להתחבר ל-Google Sheets.')
  })
})

/**
 * The complementary case: the request never reached a server at all.
 *
 * A respondent on a train taps "next", the signal drops, and the form told them
 * "an unexpected validation error occurred" -- blaming answers that are fine,
 * naming nothing they can fix. In the edit-submission modal the same failure
 * produced no message whatsoever: the spinner stopped and the save was gone.
 */
describe('telling a lost connection apart from a rejection', () => {
  const fetchError = (props = {}) => Object.assign(new Error('Load failed'), { name: 'FetchError', ...props })

  it('recognises a fetch that never got an answer', () => {
    expect(isConnectionFailure(fetchError())).toBe(true)
  })

  it('recognises the TypeError a browser throws when the network drops', () => {
    expect(isConnectionFailure(new TypeError('Failed to fetch'))).toBe(true)
  })

  it('does not blame the network for a rejection the server sent', () => {
    // A 422 with per-field errors is the whole point of validation; calling it
    // a connection problem would hide every message the respondent needs.
    expect(isConnectionFailure(fetchError({
      response: { status: 422 },
      data: { errors: { email: ['שדה חובה'] } },
    }))).toBe(false)
  })

  it.each([
    ['a status on the error itself', { status: 500 }],
    ['a status under statusCode', { statusCode: 503 }],
    ['a status on the response', { response: { status: 404 } }],
  ])('treats %s as an answer, however bad', (_label, shape) => {
    expect(isConnectionFailure(fetchError(shape))).toBe(false)
  })

  it('treats a response body as the server having spoken', () => {
    // Some transports lose the status but keep the body; that is still a reply.
    expect(isConnectionFailure(fetchError({ data: { message: 'הטופס נסגר' } }))).toBe(false)
    expect(isConnectionFailure(fetchError({ response: { _data: { message: 'nope' } } }))).toBe(false)
  })

  it('is not fooled by a plain programming error', () => {
    // A ReferenceError in our own code is a bug, not a bad connection, and
    // telling the respondent to check their wifi would send them hunting.
    expect(isConnectionFailure(new ReferenceError('x is not defined'))).toBe(false)
    expect(isConnectionFailure(new Error('boom'))).toBe(false)
  })

  it('says nothing about values that are not errors', () => {
    expect(isConnectionFailure(null)).toBe(false)
    expect(isConnectionFailure(undefined)).toBe(false)
    expect(isConnectionFailure('offline')).toBe(false)
  })
})
