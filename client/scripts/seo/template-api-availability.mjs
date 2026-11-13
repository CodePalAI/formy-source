#!/usr/bin/env node
/**
 * Every template page that renders from the API must still be served by it.
 *
 * A content file with `he` and no `fallback` (and not owned) localizes a
 * template the API serves: a row of its templates table, or a template of the
 * upstream catalog it proxies. The sitemap lists that page all the same, so
 * when the API stops serving the slug, the sitemap advertises a 404 and every
 * page linking to it links to one. The upstream catalog changes outside this
 * repository (by October 2026 it no longer listed mbti-assessment-form-template),
 * so no test of the repository can see it: this asks the live API.
 *
 * It reads the template index once, then asks for each template missing from
 * it by slug, as the page does, because the index can leave out upstream
 * templates that the page still gets. No page is crawled, so it puts no load
 * on the client's render cache (the sitemap smoke samples pages for that
 * reason).
 *
 * Usage: node client/scripts/seo/template-api-availability.mjs [--api https://formy.co.il/api]
 * Exit codes: 0 = the API serves every API-backed template; 1 = it does not,
 * or it could not be read.
 */
import { argv, env, exit } from 'node:process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { REDIRECTED_MARKETING_PATHS } from '../../lib/seo/indexability-contract.js'
import { isFormyOwned } from '../../lib/templates/formy-owned.js'
import { readTemplateContentFiles } from '../../lib/templates/template-content-files.mjs'

const DEFAULT_API = 'https://formy.co.il/api'
const TIMEOUT_MS = 60000
const REDIRECTED = new Set(REDIRECTED_MARKETING_PATHS)

// The template pages that need the API's record: a Hebrew overlay without a
// local record of its own to fall back on. A page that redirects never
// renders, so its file needs nothing from the API.
export function apiBackedTemplateSlugs(files) {
  return [...files]
    .filter(([slug, entry]) => entry.he && !entry.fallback && !isFormyOwned(entry) && !REDIRECTED.has(`/templates/${slug}`))
    .map(([slug]) => slug)
    .sort()
}

export function templatesMissingFromIndex(files, index) {
  const listed = new Set(index.map(template => template?.slug))
  return apiBackedTemplateSlugs(files).filter(slug => !listed.has(slug))
}

// What the page needs from the API's answer: the template, with fields. It
// has answered 200 with an empty body for a template it did not have.
export function servesTemplate(slug, record) {
  const template = record?.data ?? record
  return template?.slug === slug
    && Array.isArray(template?.structure?.properties)
    && template.structure.properties.length > 0
}

const request = (url, fetchImpl) => fetchImpl(url, {
  headers: { Accept: 'application/json', 'User-Agent': 'formy-template-api-availability' },
  signal: AbortSignal.timeout(TIMEOUT_MS),
})

export function unservedTemplateSlugs(files, { api = DEFAULT_API, fetch: fetchImpl = globalThis.fetch } = {}) {
  const base = api.replace(/\/+$/, '')
  return request(`${base}/templates?summary=1`, fetchImpl)
    .then((response) => {
      if (!response.ok) throw new Error(`GET ${base}/templates answered ${response.status}`)
      return response.json()
    })
    .then((index) => {
      if (!Array.isArray(index)) throw new Error(`GET ${base}/templates did not answer a list`)
      return Promise.all(templatesMissingFromIndex(files, index).map(slug => (
        request(`${base}/templates/${encodeURIComponent(slug)}`, fetchImpl).then((response) => {
          if (response.status === 404) return slug
          if (!response.ok) throw new Error(`GET ${base}/templates/${slug} answered ${response.status}`)
          return response.text().then((body) => {
            let record = null
            try { record = JSON.parse(body) }
            catch { record = null }
            return servesTemplate(slug, record) ? null : slug
          })
        })
      )))
    })
    .then(slugs => slugs.filter(Boolean))
}

const isMain = argv[1] && resolve(argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const flag = argv.indexOf('--api')
  const api = (flag > -1 && argv[flag + 1]) || env.TEMPLATE_API_BASE || DEFAULT_API
  const files = readTemplateContentFiles()
  unservedTemplateSlugs(files, { api })
    .then((unserved) => {
      const checked = apiBackedTemplateSlugs(files).length
      if (unserved.length === 0) {
        console.log(`[template-api-availability] ${api} serves all ${checked} API-backed templates.`)
        return
      }
      console.error(`[template-api-availability] ${api} no longer serves ${unserved.length} of ${checked} API-backed templates, which the sitemap still lists:`)
      for (const slug of unserved) console.error(`  /templates/${slug}  (client/data/templates/content/${slug}.json)`)
      console.error('Give each a local record (an owned file, client/data/templates/README.md), or remove its page.')
      exit(1)
    })
    .catch((error) => {
      console.error(`[template-api-availability] ${error.message}`)
      exit(1)
    })
}
