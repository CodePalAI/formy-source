import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { EDGE_SECRET_HEADER, stripEdgeSecret } from '../../lib/sentry/edgeSecret.js'

/**
 * The CloudFront site distribution sends its origin secret on every request
 * (infra/terraform/site_cdn.tf), Nitro included. Whoever holds it can make the
 * API trust a forged X-Forwarded-For, so it must never ride along in the
 * request headers of an SSR error or transaction.
 */
describe('stripEdgeSecret', () => {
  it('removes the header whatever its case and keeps every other header', () => {
    const event = {
      request: {
        headers: {
          'X-Formy-Edge-Secret': 'secret-1',
          [EDGE_SECRET_HEADER]: 'secret-2',
          'user-agent': 'Mozilla/5.0',
          'x-forwarded-for': '203.0.113.7, 64.252.68.77',
        },
      },
    }

    expect(stripEdgeSecret(event)).toBe(event)
    expect(event.request.headers).toEqual({
      'user-agent': 'Mozilla/5.0',
      'x-forwarded-for': '203.0.113.7, 64.252.68.77',
    })
  })

  it('leaves events without request headers alone', () => {
    expect(stripEdgeSecret({})).toEqual({})
    expect(stripEdgeSecret({ request: {} })).toEqual({ request: {} })
    expect(stripEdgeSecret(null)).toBeNull()
  })
})

describe('sentry.server.config.ts wiring', () => {
  it('strips the secret from SSR errors and transactions', () => {
    const config = readFileSync(resolve(__dirname, '../../sentry.server.config.ts'), 'utf8')

    expect(config).toMatch(/from ["']\.\/lib\/sentry\/edgeSecret(\.js)?["']/)
    expect(config).toMatch(/beforeSend \(event\) \{[\s\S]*?stripEdgeSecret\(event\)[\s\S]*?return trimOversizedEvent\(event\)/)
    expect(config).toMatch(/beforeSendTransaction \(event\) \{\s*return scrubServerEvent\(stripEdgeSecret\(event\)\)/)
  })
})
