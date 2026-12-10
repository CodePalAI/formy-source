import { apiService } from './base'

// Laravel checks the signature against the raw QUERY_STRING, so the reader's
// query is appended verbatim rather than re-serialized through `query`.
function signedQuery(rawSearch) {
  const search = String(rawSearch || '')

  if (!search) return ''

  return search.startsWith('?') ? search : `?${search}`
}

export const emailConsentApi = {
  // A POST: a GET on the signed address never unsubscribes, because mail
  // scanners fetch the List-Unsubscribe header's address by themselves.
  // eslint-disable-next-line formy/api-path-segment -- signedQuery() is the query string ("" or "?..."), not a segment.
  unsubscribe: (rawSearch) => apiService.post(`/email/unsubscribe${signedQuery(rawSearch)}`, null, { retry: 0 }),
  // eslint-disable-next-line formy/api-path-segment -- signedQuery() is the query string ("" or "?..."), not a segment.
  resubscribe: (rawSearch) => apiService.get(`/email/resubscribe${signedQuery(rawSearch)}`, { retry: 0 }),
}
