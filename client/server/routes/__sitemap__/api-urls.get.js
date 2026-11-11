import { createError, getRequestURL, setHeader } from 'h3'

export default defineEventHandler((event) => {
  setHeader(event, 'X-Robots-Tag', 'noindex, nofollow')
  setHeader(event, 'Cache-Control', 'private, no-store')

  const config = useRuntimeConfig(event)
  const apiBase = String(config.privateApiBase || config.public?.apiBase || '').trim()
  if (!apiBase) return []

  const endpoint = new URL(
    `${apiBase.replace(/\/+$/, '')}/sitemap-urls`,
    config.public?.appUrl || getRequestURL(event).origin,
  )

  return $fetch(endpoint.toString(), { timeout: 5000, retry: 1 }).then((entries) => {
    if (!Array.isArray(entries)) {
      throw createError({ statusCode: 502, statusMessage: 'Invalid sitemap source response' })
    }
    return entries
  })
})
