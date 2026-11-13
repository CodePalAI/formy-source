import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { apiRedirectTarget } from '../../lib/api-redirect.js'

const clientRoot = resolve(__dirname, '../..')
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')

// infra/terraform/service_client.tf: the API is this site's own /api.
const production = { apiBase: 'https://formy.co.il/api', appUrl: 'https://formy.co.il' }
// docker-compose.dev.yml: the API has an origin of its own.
const development = { apiBase: 'http://localhost:8082', appUrl: 'http://localhost:3300' }

const target = (path: string, config: { apiBase?: string, appUrl?: string }) =>
  apiRedirectTarget(path, config.apiBase, config.appUrl)

describe('the /api route middleware', () => {
  it('never answers a production request with a redirect to the same URL', () => {
    // It used to: every path starting with the text "/api" lost those four
    // characters and was sent to apiBase, which on formy.co.il is
    // https://formy.co.il/api, so /api-reference/openapi.yaml answered a 301
    // to itself, forever.
    for (const path of ['/api', '/api/', '/api/forms', '/api?page=2', '/api-reference/openapi.yaml', '/api-reference', '/apidocs']) {
      expect(target(path, production), path).toBeNull()
    }
  })

  it('leaves paths that only start with the letters "api" to the site', () => {
    for (const path of ['/api-reference/openapi.yaml', '/api-reference', '/apidocs', '/api-something', '/apiary?x=1']) {
      expect(target(path, development), path).toBeNull()
    }
  })

  it('still sends a development /api request to the API origin', () => {
    expect(target('/api/forms/7', development)).toBe('http://localhost:8082/forms/7')
    expect(target('/api?page=2', development)).toBe('http://localhost:8082?page=2')
    expect(target('/api', development)).toBe('http://localhost:8082')
  })

  it('keeps redirecting when appUrl is missing or malformed, as before', () => {
    expect(target('/api/forms', { apiBase: development.apiBase })).toBe('http://localhost:8082/forms')
    expect(target('/api/forms', { apiBase: development.apiBase, appUrl: 'not a url' })).toBe('http://localhost:8082/forms')
  })

  it('has nothing to redirect to without an apiBase and a path', () => {
    expect(target('/api', {})).toBeNull()
    expect(target('/api/forms', {})).toBe('/forms')
  })

  it('is what the global middleware asks', () => {
    const middleware = read('middleware/api-redirect.global.js')
    expect(middleware).toContain("import { apiRedirectTarget } from '~/lib/api-redirect.js'")
    expect(middleware).toContain('apiRedirectTarget(to.fullPath, config.public.apiBase, config.public.appUrl)')
    expect(middleware).not.toContain('startsWith("/api")')
  })
})
