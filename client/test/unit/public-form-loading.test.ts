import { describe, expect, it } from 'vitest'
import {
  getPublicFormNotPublished,
  getPublicFormResponseStatus,
  isPublicFormNotFoundError,
  isPublicFormPermanentError,
  publicFormRetryDelay,
  shouldRetryPublicFormRequest,
  validatePublicFormResponse,
  PUBLIC_FORM_RETRY_AFTER_SECONDS,
} from '~/lib/forms/public-form-loading.js'

describe('public form payload validation', () => {
  it.each([null, undefined, '', {}, { slug: 'example' }, { properties: [] }])(
    'does not render malformed success data as a soft 404: %j',
    (payload) => {
      expect(() => validatePublicFormResponse(payload)).toThrow('Invalid public form response')
    },
  )

  it('accepts a password gate or an empty published form', () => {
    const form = { slug: 'example', properties: [], is_password_protected: true }
    expect(validatePublicFormResponse(form)).toBe(form)
  })
})

describe('public form loading classification', () => {
  describe('what counts as gone', () => {
    it.each([
      ['statusCode', { statusCode: 404 }],
      ['status', { status: 404 }],
      ['response.status', { response: { status: 404 } }],
    ])('reads a 404 off %s', (_label, error) => {
      expect(isPublicFormNotFoundError(error)).toBe(true)
      expect(getPublicFormResponseStatus(error)).toBe(404)
    })

    it.each([500, 502, 503, 504, 429, 408, 425])('does not call %i a missing form', (status) => {
      expect(isPublicFormNotFoundError({ statusCode: status })).toBe(false)
    })

    it('does not call a network failure a missing form', () => {
      expect(isPublicFormNotFoundError(new Error('Failed to fetch'))).toBe(false)
      expect(isPublicFormNotFoundError(undefined)).toBe(false)
      expect(isPublicFormNotFoundError(null)).toBe(false)
    })

    it('ignores a status that is not a usable number', () => {
      expect(getPublicFormResponseStatus({ statusCode: 'nope' })).toBe(503)
      expect(getPublicFormResponseStatus({ statusCode: 0 })).toBe(503)
      expect(getPublicFormResponseStatus({ statusCode: NaN })).toBe(503)
    })
  })

  describe('what a retry cannot fix', () => {
    it.each([401, 403, 410, 422, 451])('treats %i as permanent', (status) => {
      expect(isPublicFormPermanentError({ statusCode: status })).toBe(true)
      // Shown as the not-found page rather than a Try again button that is
      // guaranteed to keep failing.
      expect(getPublicFormResponseStatus({ statusCode: status })).toBe(404)
      expect(shouldRetryPublicFormRequest(0, { statusCode: status })).toBe(false)
    })

    it.each([408, 425, 429])('does not treat the transient 4xx %i as permanent', (status) => {
      expect(isPublicFormPermanentError({ statusCode: status })).toBe(false)
    })

    it('does not treat a server error or a network failure as permanent', () => {
      expect(isPublicFormPermanentError({ statusCode: 500 })).toBe(false)
      expect(isPublicFormPermanentError(new Error('boom'))).toBe(false)
    })
  })

  describe('retry policy', () => {
    it.each([500, 502, 503, 504, 408, 425, 429])('retries %i', (status) => {
      expect(shouldRetryPublicFormRequest(0, { statusCode: status })).toBe(true)
      expect(shouldRetryPublicFormRequest(1, { statusCode: status })).toBe(true)
    })

    it('retries a network failure that never produced a status', () => {
      expect(shouldRetryPublicFormRequest(0, new Error('Failed to fetch'))).toBe(true)
      expect(shouldRetryPublicFormRequest(0, undefined)).toBe(true)
    })

    it('never retries a real 404', () => {
      expect(shouldRetryPublicFormRequest(0, { statusCode: 404 })).toBe(false)
    })

    it('leaves planned maintenance to the page, which says so and asks again later', () => {
      const maintenance = { statusCode: 503, data: { code: 'maintenance', retry_after: 30 } }

      expect(shouldRetryPublicFormRequest(0, maintenance)).toBe(false)
      expect(getPublicFormResponseStatus(maintenance)).toBe(503)
      expect(shouldRetryPublicFormRequest(0, { statusCode: 503, data: { code: 'something_else' } })).toBe(true)
    })

    it('gives up after two attempts so nobody watches a blank screen forever', () => {
      expect(shouldRetryPublicFormRequest(2, { statusCode: 500 })).toBe(false)
      expect(shouldRetryPublicFormRequest(9, { statusCode: 500 })).toBe(false)
    })

    it('backs off but stays inside a second', () => {
      expect(publicFormRetryDelay(0)).toBe(250)
      expect(publicFormRetryDelay(1)).toBe(500)
      expect(publicFormRetryDelay(2)).toBe(1000)
      expect(publicFormRetryDelay(10)).toBe(1000)
    })

    it('finishes both retries fast enough to stay under a typical SSR budget', () => {
      const total = publicFormRetryDelay(0) + publicFormRetryDelay(1)
      expect(total).toBeLessThan(1000)
    })
  })

  describe('response status handed to crawlers', () => {
    it.each([500, 502, 503, 504, 408, 425, 429])('answers 503 for %i', (status) => {
      expect(getPublicFormResponseStatus({ statusCode: status })).toBe(503)
    })

    it('answers 503 when the request never reached us', () => {
      expect(getPublicFormResponseStatus(new Error('ECONNREFUSED'))).toBe(503)
    })

    it('publishes a retry window short enough to matter', () => {
      expect(PUBLIC_FORM_RETRY_AFTER_SECONDS).toBeGreaterThan(0)
      expect(PUBLIC_FORM_RETRY_AFTER_SECONDS).toBeLessThanOrEqual(120)
    })
  })
})

describe('a draft link', () => {
  const draftError = (body: unknown, status = 404) => ({ statusCode: status, data: body })

  it('is told apart from a missing form, and stays a 404', () => {
    const error = draftError({ code: 'form_not_published', can_edit: false })
    expect(getPublicFormNotPublished(error)).toEqual({ canEdit: false, slug: null })
    expect(getPublicFormResponseStatus(error)).toBe(404)
  })

  it('reads the body off an ofetch response too', () => {
    const error = { response: { status: 404, _data: { code: 'form_not_published', can_edit: false } } }
    expect(getPublicFormNotPublished(error)).toEqual({ canEdit: false, slug: null })
  })

  it('offers publishing only when the API vouches for an editor and names the form', () => {
    expect(getPublicFormNotPublished(draftError({ code: 'form_not_published', can_edit: true, slug: 'my-form' })))
      .toEqual({ canEdit: true, slug: 'my-form' })
    expect(getPublicFormNotPublished(draftError({ code: 'form_not_published', can_edit: true })))
      .toEqual({ canEdit: false, slug: null })
    expect(getPublicFormNotPublished(draftError({ code: 'form_not_published', can_edit: 'yes', slug: 'my-form' })))
      .toEqual({ canEdit: false, slug: null })
  })

  it.each([
    ['a plain 404', draftError({ message: 'Form not found.' })],
    ['a 404 with no body', { statusCode: 404 }],
    ['the code on another status', draftError({ code: 'form_not_published' }, 403)],
    ['a network failure', new Error('fetch failed')],
    ['nothing', null],
  ])('is not claimed for %s', (_label, error) => {
    expect(getPublicFormNotPublished(error)).toBeNull()
  })
})
