import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  hostnameFromUrl,
  isLocalHostname,
  isLocalSentryEvent,
} from '../../lib/sentry/localEnvironment'

/**
 * The production Sentry project collected four issues that no code change could
 * ever fix, because they were raised by a developer's own machine:
 *
 *   - `Cannot find module .../.output/server/chunks/routes/renderer.mjs`
 *     (server_name `Tomer-Personal-Mac.local`)
 *   - `מפתח החתימה ל-PDF אינו מוגדר בצד Nuxt.` on `http://127.0.0.1:3999/__pdf/render`
 *   - two Vue/vue-query boot errors from an Electron preview on `localhost:3421`
 *
 * `runtimeConfig.js` gates the baked-in DSN on `NUXT_PUBLIC_ENV === 'production'`,
 * but that gate is deliberately bypassed by an explicit `SENTRY_DSN_PUBLIC` and by
 * local production-mode previews. Host filtering is the layer that survives both.
 *
 * Over-tightening here would silently blind production reporting, so the negative
 * cases below are as important as the positive ones.
 */
describe('isLocalHostname', () => {
  it.each([
    'localhost',
    'LOCALHOST',
    '127.0.0.1',
    '127.0.0.53',
    '0.0.0.0',
    '::1',
    '[::1]',
    'Tomer-Personal-Mac.local',
    'formy.localhost',
    'localhost.', // fully-qualified form emitted by some resolvers
  ])('treats %s as a developer machine', (hostname) => {
    expect(isLocalHostname(hostname)).toBe(true)
  })

  it.each([
    'formy.co.il',
    'www.formy.co.il',
    'api.formy.co.il',
    'ip-10-40-11-177.ec2.internal',
    'localhost.attacker.com',
    'notlocalhost',
    '127001.example.com',
    '',
    null,
    undefined,
  ])('keeps reporting for %s', (hostname) => {
    expect(isLocalHostname(hostname)).toBe(false)
  })
})

describe('hostnameFromUrl', () => {
  it('reads the host out of an absolute url', () => {
    expect(hostnameFromUrl('http://127.0.0.1:3999/__pdf/render')).toBe('127.0.0.1')
    expect(hostnameFromUrl('https://formy.co.il/templates')).toBe('formy.co.il')
  })

  it('returns null instead of throwing on unusable input', () => {
    expect(hostnameFromUrl('/relative/path')).toBeNull()
    expect(hostnameFromUrl('')).toBeNull()
    expect(hostnameFromUrl(undefined)).toBeNull()
  })
})

describe('isLocalSentryEvent', () => {
  it('drops a Nitro route error served from loopback', () => {
    expect(isLocalSentryEvent({
      request: { url: 'http://127.0.0.1:3999/__pdf/render' },
      server_name: 'Tomer-Personal-Mac.local',
    })).toBe(true)
  })

  it('drops a boot crash that carries no request context', () => {
    expect(isLocalSentryEvent({ server_name: 'Tomer-Personal-Mac.local' })).toBe(true)
  })

  it('keeps a real production SSR error', () => {
    expect(isLocalSentryEvent({
      request: { url: 'https://formy.co.il/forms/create/guest' },
      server_name: 'ip-10-40-11-55.ec2.internal',
    })).toBe(false)
  })

  it('keeps an event with no host information at all', () => {
    expect(isLocalSentryEvent({})).toBe(false)
    expect(isLocalSentryEvent(null)).toBe(false)
  })
})

describe('sentry configs apply the local-host filter', () => {
  const clientConfig = readFileSync(
    resolve(__dirname, '../../sentry.client.config.ts'),
    'utf8',
  )
  const serverConfig = readFileSync(
    resolve(__dirname, '../../sentry.server.config.ts'),
    'utf8',
  )

  it('drops browser events raised on a loopback host', () => {
    expect(clientConfig).toMatch(/from ["'][.~][./]*lib\/sentry\/localEnvironment["']/)
    expect(clientConfig).toMatch(
      /beforeSend \(event(?:, hint)?\) \{[\s\S]*?isLocalHostname\(window\.location\?\.hostname\)[\s\S]*?return null/,
    )
  })

  it('drops Nitro events raised on a loopback host', () => {
    expect(serverConfig).toMatch(/from ["'][.~][./]*lib\/sentry\/localEnvironment["']/)
    expect(serverConfig).toMatch(
      /beforeSend \(event(?:, hint)?\) \{[\s\S]*?isLocalSentryEvent\(event\)[\s\S]*?return null/,
    )
  })
})
