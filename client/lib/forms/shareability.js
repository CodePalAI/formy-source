const SHAREABLE_VISIBILITIES = new Set(['public', 'closed'])

export function isFormShareable(form) {
  return SHAREABLE_VISIBILITIES.has(form?.visibility)
    && typeof form?.share_url === 'string'
    && form.share_url.length > 0
}