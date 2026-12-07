import { describe, expect, it } from 'vitest'
import { BROWSER_CHANGED_CODE, authorizationSent, bootstrapEndsSession, resendableBody, resendableWithoutToken, signedInAgain, unauthorizedOutcome, unauthorizedReason } from '~/lib/auth/browser-changed.js'

/**
 * A 401 for a changed browser view (the API's `invalid_origin_user_agent`)
 * keeps the session; any other 401 ends it.
 */
describe('why a 401 refused a request', () => {
  it('names a changed browser view by the API\'s code', () => {
    expect(BROWSER_CHANGED_CODE).toBe('invalid_origin_user_agent')
    expect(unauthorizedReason({ message: 'פרטי הדפדפן של הבקשה אינם תואמים.', code: 'invalid_origin_user_agent' })).toBe('browser_changed')
  })

  it('takes anything else for a session that ended, the message alone included', () => {
    expect(unauthorizedReason({ message: 'Unauthenticated.' })).toBe('expired')
    expect(unauthorizedReason({ message: 'פרטי הדפדפן של הבקשה אינם תואמים.' })).toBe('expired')
    expect(unauthorizedReason({ code: 'token_expired' })).toBe('expired')
    for (const body of [null, undefined, '', 'invalid_origin_user_agent', 401]) expect(unauthorizedReason(body)).toBe('expired')
  })
})

const coded = { message: 'פרטי הדפדפן של הבקשה אינם תואמים.', code: 'invalid_origin_user_agent' }
const plain = { message: 'Unauthenticated.' }

describe('what a 401 means for a tab that refuses the token for its view', () => {
  it('stops sending a token the API refused for this view, the session kept', () => {
    expect(unauthorizedOutcome({ body: coded, sentFor: 'T', current: 'T' })).toBe('refuse')
  })

  it('shows the notice again for a request that left without the token, while the tab still refuses it', () => {
    expect(unauthorizedOutcome({ body: plain, sentFor: 'T', withheld: true, current: 'T', refused: true })).toBe('browser_changed')
  })

  it('takes nothing from a 401 for a token since replaced, or for a request sent without a token no longer refused', () => {
    expect(unauthorizedOutcome({ body: coded, sentFor: 'T', current: 'T2' })).toBe('stale')
    expect(unauthorizedOutcome({ body: plain, sentFor: 'T', withheld: true, current: 'T2' })).toBe('stale')
    expect(unauthorizedOutcome({ body: plain, sentFor: 'T', current: null })).toBe('stale')
    expect(unauthorizedOutcome({ body: plain, sentFor: 'T', withheld: true, current: 'T', refused: false })).toBe('stale')
  })

  it('ends the session for a 401 to the token itself, or with no token at all', () => {
    expect(unauthorizedOutcome({ body: plain, sentFor: 'T', current: 'T' })).toBe('expired')
    expect(unauthorizedOutcome({ body: plain, sentFor: 'T', current: 'T', refused: true })).toBe('expired')
    expect(unauthorizedOutcome({ body: plain })).toBe('expired')
  })
})

describe('whether a request carried a token', () => {
  it('reads the API layer\'s plain headers and ofetch\'s Headers alike', () => {
    expect(authorizationSent({ Authorization: 'Bearer T', accept: 'application/json' })).toBe(true)
    expect(authorizationSent({ authorization: 'Bearer T' })).toBe(true)
    expect(authorizationSent(new Headers({ Authorization: 'Bearer T' }))).toBe(true)
    expect(authorizationSent({ accept: 'application/json' })).toBe(false)
    expect(authorizationSent(new Headers())).toBe(false)
    for (const headers of [null, undefined, 'Bearer T']) expect(authorizationSent(headers)).toBe(false)
  })
})

describe('whether the client bootstrap\'s 401 ends the session', () => {
  it('ends it for the token itself, refused for no other reason', () => {
    expect(bootstrapEndsSession({ body: plain, sent: true, tokenAtStart: 'T', current: 'T' })).toBe(true)
  })

  it('keeps it for a changed view, a request sent without the token, or a token since replaced', () => {
    expect(bootstrapEndsSession({ body: coded, sent: true, tokenAtStart: 'T', current: 'T' })).toBe(false)
    expect(bootstrapEndsSession({ body: plain, sent: false, tokenAtStart: 'T', current: 'T' })).toBe(false)
    expect(bootstrapEndsSession({ body: plain, sent: true, tokenAtStart: 'T', current: 'T2' })).toBe(false)
  })
})

describe('when a save held by a 401 is replayed', () => {
  it('replays on signing in after the session ended, as before', () => {
    expect(signedInAgain([true, 'T2'], [false, null])).toBe(true)
  })

  it('replays on a new token, or the token usable again, while signed in all along (a kept session)', () => {
    expect(signedInAgain([true, 'T2'], [true, null])).toBe(true)
    expect(signedInAgain([true, 'T2'], [true, 'T'])).toBe(true)
    expect(signedInAgain([true, 'T'], [true, null])).toBe(true)
  })

  it('does not replay when the tab starts refusing its token, nor with nothing changed, nor signed out', () => {
    expect(signedInAgain([true, null], [true, 'T'])).toBe(false)
    expect(signedInAgain([true, 'T'], [true, 'T'])).toBe(false)
    expect(signedInAgain([false, null], [true, 'T'])).toBe(false)
  })
})

describe('what a tab may send once more without its token', () => {
  it('sends again the public respondent\'s requests: a form\'s answer, its uploads, verification and payment', () => {
    expect(resendableWithoutToken('/forms/contact/answer?draft=1', 'POST')).toBe(true)
    for (const tail of ['answer', 'upload-file', 'signed-storage-url', 'uploads/complete', 'signer-verification/request', 'signer-verification/confirm']) {
      expect(resendableWithoutToken(`/forms/contact/${tail}`, 'post')).toBe(true)
    }
    expect(resendableWithoutToken('/forms/contact/payments/abcdefghijklmnop', 'GET')).toBe(true)
    expect(resendableWithoutToken('/forms/contact/payments/abcdefghijklmnop/checkout', 'POST')).toBe(true)
    expect(resendableWithoutToken('/forms/contact/payments/abcdefghijklmnop/verify', 'POST')).toBe(true)
  })

  it('never the form itself, its view, the audit trail, an owner\'s upload, nor anything that needs the session', () => {
    // The form is not the same with its owner's session (owner-only fields, no password prompt)
    expect(resendableWithoutToken('/forms/contact', 'GET')).toBe(false)
    expect(resendableWithoutToken('/forms/contact/view', 'GET')).toBe(false)
    expect(resendableWithoutToken('/audit/events', 'POST')).toBe(false)
    expect(resendableWithoutToken('/upload-file', 'POST')).toBe(false)
    expect(resendableWithoutToken('/open/forms/contact/submissions/9/upload-file', 'POST')).toBe(false)
    expect(resendableWithoutToken('/forms/contact/submissions/9', 'GET')).toBe(false)
    expect(resendableWithoutToken('/user', 'GET')).toBe(false)
    expect(resendableWithoutToken('/open/forms/7', 'GET')).toBe(false)
    // The right path with the wrong verb
    expect(resendableWithoutToken('/forms/contact/answer', 'GET')).toBe(false)
    expect(resendableWithoutToken('/forms/contact', 'DELETE')).toBe(false)
  })

  it('sends again only a body that can go twice: none, JSON, FormData or a Blob, never a stream', () => {
    for (const body of [undefined, null, '{"a":1}', { a: 1 }, [1], Object.create(null), new FormData(), new Blob(['x'])]) {
      expect(resendableBody(body)).toBe(true)
    }
    for (const body of [new ReadableStream(), new Map(), 7]) expect(resendableBody(body)).toBe(false)
  })
})
