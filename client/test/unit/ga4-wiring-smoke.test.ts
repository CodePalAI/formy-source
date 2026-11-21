import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { assertSafeGa4Attempt, assertSmokeRuntime, parseGa4Attempts, smokeRequestPolicy } from '../../scripts/check-ga4-wiring.mjs'

const runtime = {
  env: 'production', appVersion: 'reviewed-release',
  gtm: { id: 'GTM-MDCVFD5G', enableRouterSync: false },
  googleAnalytics: { id: 'G-YWJHPS5RTT' },
}
const payload = {
  tid: 'G-YWJHPS5RTT', en: 'page_view', dl: 'https://formy.co.il/',
  dt: 'Formy | index', dr: 'https://www.google.com/', 'ep.measurement_version': 'formy-ga4-v1',
}

describe('credential-free production smoke egress', () => {
  it('binds the deployment observation to the image revision rather than accepting an older healthy app', () => {
    const workflow = readFileSync(new URL('../../../.github/workflows/deploy-prod.yml', import.meta.url), 'utf8')
    expect(workflow).toMatch(/name: Consent-safe analytics wiring\s+uses: \.\/\.github\/actions\/ga4-wiring-smoke\s+env:\s+GA4_EXPECTED_APP_VERSION: \$\{\{ github\.sha \}\}/)
  })

  it.each([
    'https://www.google-analytics.com/g/collect?tid=G-YWJHPS5RTT',
    'https://region1.google-analytics.com/g/collect',
    'https://analytics.google.com/g/collect',
    'https://new.example.com/collect',
    'https://formy.co.il/g/collect',
    'https://www.google.com/pagead/1p-conversion/123',
  ])('intercepts collection before any method reaches %s', url => {
    expect(smokeRequestPolicy(url, 'POST')).toBe('collection')
    expect(smokeRequestPolicy(url, 'GET')).toBe('collection')
  })

  it.each([
    'https://www.facebook.com/tr?id=123',
    'https://unknown-vendor.example/ingest',
    'https://us.i.posthog.com/i/v0/e/',
    'https://www.googletagmanager.com/a?id=123',
    'https://c.clarity.ms/collect-data',
    'http://formy.co.il/',
    'https://formy.co.il.evil.example/',
  ])('default-denies nonessential destinations: %s', url => {
    expect(smokeRequestPolicy(url)).toBe('block')
  })

  it('allows SDK loading and first-party reads but never a signup or other write', () => {
    expect(smokeRequestPolicy('https://www.googletagmanager.com/gtm.js?id=GTM-MDCVFD5G')).toBe('script')
    expect(smokeRequestPolicy('https://www.googletagmanager.com/gtag/js?id=G-YWJHPS5RTT')).toBe('script')
    expect(smokeRequestPolicy('https://assets.formy.co.il/_nuxt/build.js')).toBe('read')
    expect(smokeRequestPolicy('https://formy.co.il/pricing')).toBe('read')
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      expect(smokeRequestPolicy('https://formy.co.il/api/register', method)).toBe('block')
    }
  })
})

describe('production smoke contract and private-data checks', () => {
  it('accepts the actual reviewed destination, not a supplied arbitrary container', () => {
    expect(() => assertSmokeRuntime(runtime, 'reviewed-release')).not.toThrow()
    expect(() => assertSmokeRuntime({ ...runtime, googleAnalytics: { id: 'G-WRONG' } })).toThrow('destination')
    expect(() => assertSmokeRuntime({ ...runtime, gtm: { ...runtime.gtm, id: 'GTM-OLD' } })).toThrow('container')
    expect(() => assertSmokeRuntime({ ...runtime, gtm: { ...runtime.gtm, enableRouterSync: true } })).toThrow('router sync')
    expect(() => assertSmokeRuntime({ ...runtime, env: 'local' })).toThrow('environment')
    expect(() => assertSmokeRuntime(runtime, 'not-yet-deployed')).toThrow('version')
  })

  it('parses both GET collection and batched POST events without repeating base values', () => {
    const url = `https://www.google-analytics.com/g/collect?${new URLSearchParams(payload)}`
    expect(parseGa4Attempts(url)).toHaveLength(1)
    const rows = parseGa4Attempts(url, 'en=page_view&dl=https%3A%2F%2Fformy.co.il%2Fpricing\nen=user_engagement')
    expect(rows.map(row => row.get('en'))).toEqual(['page_view', 'user_engagement'])
    expect(rows[0].get('dl')).toBe('https://formy.co.il/pricing')
    expect(rows[0].getAll('en')).toEqual(['page_view'])
    expect(parseGa4Attempts('https://www.google.com/pagead/ccm?tid=AW-123')).toEqual([])
  })

  it.each(['\n', '\r\n'])('preserves final journey parameters in batches separated by %j', separator => {
    const url = `https://www.google-analytics.com/g/collect?${new URLSearchParams(payload)}`
    const body = [
      '',
      'en=tool_result_ready&ep.output_format=png',
      'en=tool_download_requested&ep.output_format=png',
      '',
    ].join(separator)
    const rows = parseGa4Attempts(url, body)
    expect(rows.map(row => row.get('en'))).toEqual(['tool_result_ready', 'tool_download_requested'])
    expect(rows.map(row => row.get('ep.output_format'))).toEqual(['png', 'png'])
  })

  it('does not trim encoded parameter content when removing transport line endings', () => {
    const url = `https://www.google-analytics.com/g/collect?${new URLSearchParams(payload)}`
    const [row] = parseGa4Attempts(url, 'en=page_view&ep.measurement_version=formy-ga4-v1%0D\r\n')
    expect(row.get('ep.measurement_version')).toBe('formy-ga4-v1\r')
    expect(() => assertSafeGa4Attempt(row)).toThrow('contract')
  })

  it('accepts sanitized explicit views and native engagement, never automatic form/download events', () => {
    expect(() => assertSafeGa4Attempt(new URLSearchParams(payload))).not.toThrow()
    const engagement = new URLSearchParams({ ...payload, en: 'user_engagement' })
    engagement.delete('ep.measurement_version')
    expect(() => assertSafeGa4Attempt(engagement)).not.toThrow()
    for (const en of ['form_submit', 'file_download', 'sign_up', 'form_published']) {
      expect(() => assertSafeGa4Attempt(new URLSearchParams({ ...payload, en }))).toThrow('event')
    }
  })

  it.each([
    { tid: 'G-WRONG' },
    { dl: 'https://formy.co.il/?email=private' },
    { dt: 'Private contract title' },
    { dr: 'https://www.google.com/search?q=private' },
    { uid: 'private' },
    { cs: '' },
    { 'ep.measurement_version': 'wrong' },
    { 'ep.form_id': '123' },
    { 'epn.form_id': '123' },
    { 'up.email': 'private' },
    { 'ep.something_new': 'formy-ga4-synthetic-query-must-not-be-collected' },
  ])('detects unsafe or drifted payloads without needing Google access: %j', change => {
    expect(() => assertSafeGa4Attempt(new URLSearchParams({ ...payload, ...change }))).toThrow()
  })
})
