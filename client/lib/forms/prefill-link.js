/**
 * The share page's "send with details filled in" link: the owner fills what
 * they already know, and the person they send it to completes the rest.
 *
 * Some answers belong to that person alone: a signature, a file, a payment.
 * Whoever writes a link could put a value for them into the address, but it
 * would arrive as if the recipient had signed, attached or paid. So the
 * prefill tool shows these fields as left for the recipient, the link it
 * builds leaves them out even if a value somehow got into the data, and the
 * public form never applies one that arrives in an address
 * (`applyUrlParameters` in composables/useFormInitialization.js).
 */

/** Why a field is left for the recipient, or null when a link can carry it. */
export function recipientOnlyKind(field) {
  if (!field || typeof field !== 'object') return null
  if (field.type === 'signature') return 'signature'
  if (field.type === 'files' || (field.type === 'url' && field.file_upload)) return 'files'
  if (field.type === 'payment') return 'payment'
  return null
}

export function formCollectsSignature(form) {
  return (form?.properties || []).some(field => field?.type === 'signature')
}

/**
 * One parameter per field in form order, a multiple answer repeated under
 * `<id>[]`, an object as JSON. `api/app/Service/Forms/PrefillUrl.php` writes
 * the same link on the server and must stay character for character equal.
 */
export function buildPrefillUrl(form, formData, extraQueryParam = '') {
  const url = form?.share_url || ''
  const data = formData || {}
  const params = new URLSearchParams()
  ;(form?.properties || [])
    .filter(property => property?.id
      && !recipientOnlyKind(property)
      && Object.prototype.hasOwnProperty.call(data, property.id)
      && data[property.id] !== null
      && data[property.id] !== undefined)
    .forEach((property) => {
      const value = data[property.id]
      if (Array.isArray(value)) {
        value.forEach(item => params.append(property.id + '[]', item))
      } else if (typeof value === 'object') {
        params.append(property.id, JSON.stringify(value))
      } else {
        params.append(property.id, value)
      }
    })

  const query = [params.toString(), extraQueryParam].filter(Boolean).join('&')
  return query ? `${url}?${query}` : url
}
