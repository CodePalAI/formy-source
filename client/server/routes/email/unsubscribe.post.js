import { defineEventHandler, setResponseStatus } from 'h3'

import { oneClickForwardUrl } from '../../../lib/email/one-click-unsubscribe.js'

/**
 * POST /email/unsubscribe: RFC 8058 one-click for mail whose header still
 * holds the landing page's address (see lib/email/one-click-unsubscribe.js).
 *
 * The POST goes on to the API through its public address, where the signature
 * is checked against the host it was minted for. A GET still renders the page.
 * The mail client only needs a 2xx; nothing it sends is answered with data.
 */
export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const target = oneClickForwardUrl(event.node.req.url, config.public?.apiBase)

  if (!target) {
    setResponseStatus(event, 400)
    return null
  }

  const response = await fetch(target, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'List-Unsubscribe=One-Click',
    redirect: 'manual',
  }).catch(() => null)

  setResponseStatus(event, !response ? 502 : (response.ok ? 204 : response.status))
  return null
})
