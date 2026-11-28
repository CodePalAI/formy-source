import { describe, expect, it } from 'vitest'
import { isTransientPollError } from '../../lib/forms/ai-poll.js'

const fetchError = (message: string, status?: number) => Object.assign(
  new Error(message),
  { name: 'FetchError' },
  status === undefined ? {} : { status, statusCode: status },
)

/**
 * The AI pollers end a run after three failed reads in a row. Which failures
 * count decides whether an author who glances at another app while their form
 * is built gets the form or an error: the job finishes on the server either
 * way, and is charged either way.
 */
describe('isTransientPollError', () => {
  it.each([
    ['ofetch with no response', fetchError('[GET] "/forms/ai/1": <no response> Failed to fetch')],
    ['a gateway 502', fetchError('[GET] "/forms/ai/1": 502 Bad Gateway', 502)],
    ['a 503 during a deploy', fetchError('[GET] "/forms/ai/1": 503 Service Unavailable', 503)],
    ['a gateway timeout', fetchError('[GET] "/forms/ai/1": 504 Gateway Timeout', 504)],
    ['a request timeout', fetchError('[GET] "/forms/ai/1": 408', 408)],
    ['a throttled read', fetchError('[GET] "/forms/ai/1": 429 Too Many Requests', 429)],
    ['a status on the response only', Object.assign(new Error('Service Unavailable'), { response: { status: 503 } })],
    ['Chrome\'s fetch rejection', new TypeError('Failed to fetch')],
    ['Safari\'s fetch rejection', new TypeError('Load failed')],
    ['Firefox\'s fetch rejection', new TypeError('NetworkError when attempting to fetch resource.')],
    ['a timed-out request', Object.assign(new Error('signal timed out'), { name: 'TimeoutError' })],
    ['an aborted request', Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' })],
  ])('keeps polling after %s', (_label, error) => {
    expect(isTransientPollError(error)).toBe(true)
  })

  it.each([
    ['a missing record', fetchError('[GET] "/forms/ai/1": 404 Not Found', 404)],
    ['an ended session', fetchError('[GET] "/forms/ai/1": 401 Unauthorized', 401)],
    ['a refused read', fetchError('[GET] "/forms/ai/1": 403 Forbidden', 403)],
    ['a server exception', fetchError('[GET] "/forms/ai/1": 500 Server Error', 500)],
    ['a defect in the caller', new TypeError('Cannot read properties of undefined (reading \'status\')')],
    ['a plain error', new Error('chat_invalid_result')],
    ['nothing at all', undefined],
    ['a string', 'Failed to fetch'],
  ])('counts %s towards giving up', (_label, error) => {
    expect(isTransientPollError(error)).toBe(false)
  })
})
