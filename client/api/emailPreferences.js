import { apiService } from './base'

// Laravel checks the signature against the raw QUERY_STRING, so the reader's
// query is appended verbatim rather than re-serialized through `query`.
function signedQuery(rawSearch) {
  const search = String(rawSearch || '')

  if (!search) return ''

  return search.startsWith('?') ? search : `?${search}`
}

/**
 * Notification settings.
 *
 * Two endpoints for one screen, and the split is about proof rather than
 * convenience. A reader arriving from an email footer has a signed link and no
 * session, so their request has to carry the signature. Somebody already inside
 * the product has a session, which proves more — minting a signed link for
 * their own address would leave a URL in their browser history that grants
 * access to whoever finds it.
 *
 * The page picks by whether it was handed a signature, so both readers get the
 * same screen.
 */
export const emailPreferencesApi = {
  /** Signed, unauthenticated: the reader is in a mail client with no session. */
  signed: {
    // eslint-disable-next-line formy/api-path-segment -- signedQuery() is the query string ("" or "?..."), not a segment.
    get: (rawSearch) => apiService.get(`/email/preferences${signedQuery(rawSearch)}`),
    update: (rawSearch, data) =>
      // eslint-disable-next-line formy/api-path-segment -- signedQuery() is the query string ("" or "?..."), not a segment.
      apiService.post(`/email/preferences${signedQuery(rawSearch)}`, data, { retry: 0 }),
  },

  /** Session-backed, for the same page reached from inside the product. */
  mine: {
    get: () => apiService.get('/email/my-preferences'),
    update: (data) => apiService.post('/email/my-preferences', data, { retry: 0 }),
  },
}
