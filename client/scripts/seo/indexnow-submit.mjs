#!/usr/bin/env node
/**
 * Announce changed sitemap URLs to IndexNow (Bing, and through it every other
 * participating engine). Bing grounds ChatGPT search and Microsoft Copilot, so a
 * page that changed in a deploy can be cited in its new form within hours
 * instead of after Bing next re-reads the sitemap.
 *
 * What gets announced is decided by the sitemap the site already publishes:
 * its <lastmod> values are git-derived per URL (scripts/generate-sitemap-lastmod.mjs,
 * with Lastmod-Neutral commits filtered out), so a cosmetic deploy re-dates
 * nothing and announces nothing. The deploy workflow captures the live sitemap
 * before the rollout (--snapshot) and diffs it against the live sitemap after
 * (--before), which also catches API- and Notion-backed URLs that changed
 * between deploys. Removed URLs are reported, never announced.
 *
 *   npm run seo:indexnow -- --snapshot before.json            # capture a baseline
 *   npm run seo:indexnow -- --before before.json              # dry run: list what changed
 *   npm run seo:indexnow -- --before before.json --submit     # announce it
 *   npm run seo:indexnow -- --since 2026-10-07 --submit       # sitemap URLs re-dated since a date
 *   npm run seo:indexnow -- --url https://formy.co.il/pricing --submit
 *
 * Options
 *   --before SRC        baseline sitemap: a --snapshot file, a sitemap XML file or a URL
 *   --since DATE        announce sitemap URLs whose lastmod is at or after DATE
 *   --url URL           announce URL (repeatable); it must be in the current sitemap
 *   --after SRC         current sitemap (default: <origin>/sitemap.xml)
 *   --snapshot FILE     write the current sitemap's entries to FILE and exit
 *   --origin ORIGIN     default https://formy.co.il
 *   --endpoint URL      default https://api.indexnow.org/indexnow
 *   --submit            POST to IndexNow. Without it nothing is sent (dry run).
 *   --max-urls N        refuse to announce more than N URLs (default: a quarter of
 *                       the sitemap, at least 50)
 *   --skip-verify       do not re-check the key file and each page before announcing
 *   --log FILE          append the run record as one JSON line
 *   --json | --markdown print the run record as JSON or as a Markdown summary
 *
 * The key comes from $INDEXNOW_KEY, else ~/.config/formy/indexnow.key, and is
 * never printed or logged. It must be the key production serves at /<key>.txt.
 *
 * A sitemap that reports a failed source (`errors=true` on its stylesheet URL)
 * is never used: it carries other dates for the same pages, so nothing is
 * announced from it and no baseline is saved from it.
 *
 * Exit codes: 0 ok (including a dry run or nothing to announce); 1 configuration
 * or protocol error, or a selection over --max-urls; 75 transient (network, HTTP
 * 429 or 5xx, or a sitemap with a failed source): the sitemap still carries the
 * change, so the deploy treats it as a warning.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { normalizeOrigin } from '../../lib/seo/indexability-contract.js'
import {
  INDEXNOW_ENDPOINT,
  INDEXNOW_MAX_URLS_PER_REQUEST,
  assessAnnouncedPage,
  buildIndexNowPayload,
  defaultUrlCap,
  describeIndexNowResponse,
  entriesModifiedSince,
  filterSubmittableUrls,
  indexNowKeyPath,
  isSitemapIndex,
  normalizeIndexNowKey,
  parseSitemapEntries,
  parseSitemapIndex,
  selectChangedUrls,
  sitemapReportsFailedSource,
} from '../../lib/seo/indexnow.js'

export const DEFAULTS = {
  origin: 'https://formy.co.il',
  endpoint: INDEXNOW_ENDPOINT,
  keyFile: path.join(homedir(), '.config', 'formy', 'indexnow.key'),
  timeoutMs: 20000,
  pageConcurrency: 2,
  retryDelayMs: 10000,
}

export const EXIT = Object.freeze({ ok: 0, error: 1, transient: 75 })

const USER_AGENT = 'FormyIndexNow/1.0 (+https://formy.co.il)'

export function parseArgs(argv) {
  const out = { url: [] }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!arg.startsWith('--')) continue
    const name = arg.slice(2)
    const next = argv[i + 1]
    const value = next === undefined || next.startsWith('--') ? true : (i++, next)
    if (name === 'url') {
      if (value !== true) out.url.push(value)
    } else {
      out[name] = value
    }
  }
  return out
}

export class UsageError extends Error {}

export class TransientError extends Error {}

async function fetchWithTimeout(fetchImpl, url, init = {}, timeoutMs = DEFAULTS.timeoutMs) {
  return fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) })
}

async function fetchText(fetchImpl, url) {
  let response
  try {
    response = await fetchWithTimeout(fetchImpl, url, { headers: { 'User-Agent': USER_AGENT } })
  } catch (error) {
    throw new TransientError(`could not fetch ${url}: ${error.message}`)
  }
  if (!response.ok) {
    const Failure = response.status >= 500 || response.status === 429 ? TransientError : UsageError
    throw new Failure(`${url} returned HTTP ${response.status}`)
  }
  return response.text()
}

// Entries from a --snapshot file, a sitemap XML file, or a sitemap URL. A
// sitemap index is followed one level, to children on the same origin only.
// `failedSource` is true when the sitemap (or any child) reports a source that
// failed while it was generated.
export async function loadSitemapEntries(source, { fetchImpl = fetch, origin = DEFAULTS.origin } = {}) {
  const isUrl = /^https?:\/\//i.test(source)
  let text
  if (isUrl) {
    text = await fetchText(fetchImpl, source)
  } else {
    if (!existsSync(source)) throw new UsageError(`${source} does not exist`)
    text = readFileSync(source, 'utf8')
    if (text.trimStart().startsWith('{')) {
      const snapshot = JSON.parse(text)
      if (!Array.isArray(snapshot.entries)) throw new UsageError(`${source} is not a --snapshot file`)
      return { entries: snapshot.entries, capturedAt: snapshot.capturedAt || null, failedSource: snapshot.failedSource === true }
    }
  }
  if (!isSitemapIndex(text)) {
    return { entries: parseSitemapEntries(text), capturedAt: null, failedSource: sitemapReportsFailedSource(text) }
  }

  const base = normalizeOrigin(origin)
  const entries = []
  let failedSource = sitemapReportsFailedSource(text)
  for (const child of parseSitemapIndex(text)) {
    if (normalizeOrigin(child) !== base) throw new UsageError(`sitemap index lists ${child}, outside ${base}`)
    const childText = await fetchText(fetchImpl, child)
    failedSource ||= sitemapReportsFailedSource(childText)
    entries.push(...parseSitemapEntries(childText))
  }
  return { entries, capturedAt: null, failedSource }
}

export function resolveKey({ env = process.env, keyFile = DEFAULTS.keyFile } = {}) {
  const fromEnv = String(env.INDEXNOW_KEY ?? '').trim()
  if (fromEnv) {
    const key = normalizeIndexNowKey(fromEnv)
    if (!key) throw new UsageError('INDEXNOW_KEY is set but is not 8-128 characters of a-z, A-Z, 0-9 or "-"')
    return { key, source: 'INDEXNOW_KEY' }
  }
  if (keyFile && existsSync(keyFile)) {
    const key = normalizeIndexNowKey(readFileSync(keyFile, 'utf8'))
    if (!key) throw new UsageError(`${keyFile} does not hold a valid IndexNow key`)
    return { key, source: keyFile }
  }
  return { key: '', source: null }
}

async function mapLimited(items, limit, task) {
  const results = new Array(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++
      results[index] = await task(items[index])
    }
  })
  await Promise.all(workers)
  return results
}

async function verifyKeyFile(fetchImpl, origin, key) {
  const url = `${origin}${indexNowKeyPath(key)}`
  let response
  try {
    response = await fetchWithTimeout(fetchImpl, url, { redirect: 'manual', headers: { 'User-Agent': USER_AGENT } })
  } catch (error) {
    throw new TransientError(`could not fetch the key file: ${error.message}`)
  }
  const body = response.status === 200 ? (await response.text()).trim() : ''
  if (body !== key) {
    throw new UsageError(`${origin} does not serve this key at /<key>.txt (HTTP ${response.status}). Set the same key in NUXT_INDEXNOW_KEY on the site and INDEXNOW_KEY here.`)
  }
}

async function verifyPages(fetchImpl, urls) {
  const verdicts = await mapLimited(urls, DEFAULTS.pageConcurrency, async (url) => {
    try {
      const response = await fetchWithTimeout(fetchImpl, url, { redirect: 'manual', headers: { 'User-Agent': USER_AGENT } })
      const html = response.status === 200 ? await response.text() : ''
      return { url, reason: assessAnnouncedPage({ url, status: response.status, robotsHeader: response.headers.get('x-robots-tag') || '', html }) }
    } catch (error) {
      return { url, reason: `could not fetch: ${error.message}` }
    }
  })
  return {
    urls: verdicts.filter((verdict) => !verdict.reason).map((verdict) => verdict.url),
    rejected: verdicts.filter((verdict) => verdict.reason),
  }
}

async function submit(fetchImpl, endpoint, payload, sleep) {
  let status = 0
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const response = await fetchWithTimeout(fetchImpl, endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'User-Agent': USER_AGENT },
        body: JSON.stringify(payload),
      }, 30000)
      status = response.status
    } catch {
      status = 0
    }
    if (status && status < 500) break
    if (attempt === 1) await sleep(DEFAULTS.retryDelayMs)
  }
  return describeIndexNowResponse(status)
}

export function formatMarkdown(record) {
  const lines = ['### IndexNow', '']
  const mode = record.mode === 'submit' ? 'submitted' : `dry run${record.note ? ` (${record.note})` : ''}`
  lines.push(`- Mode: ${mode}`)
  const s = record.selection
  if (s.method === 'diff') {
    lines.push(`- Against the pre-deploy sitemap: ${s.added} added, ${s.updated} re-dated, ${s.removed} removed (removed URLs are not announced); ${s.baselineUrls} → ${s.sitemapUrls} URLs`)
  } else if (s.method === 'since') {
    lines.push(`- Sitemap URLs re-dated since ${s.since}: ${s.candidates}`)
  } else {
    lines.push(`- Requested URLs: ${s.candidates}`)
  }
  for (const warning of record.warnings) lines.push(`- ⚠️ ${warning}`)
  if (record.response) lines.push(`- IndexNow: HTTP ${record.response.status ?? 'none'}, ${record.response.outcome} (${record.response.meaning})`)
  lines.push(`- Announced${record.mode === 'submit' ? '' : ' (would announce)'}: ${record.announced.length}`)
  if (record.announced.length) {
    lines.push('', `<details><summary>${record.announced.length} URLs</summary>`, '', ...record.announced.map((url) => `- ${url}`), '', '</details>')
  }
  if (record.rejected.length) {
    lines.push('', `<details><summary>${record.rejected.length} skipped</summary>`, '', ...record.rejected.map(({ url, reason }) => `- ${url}: ${reason}`), '', '</details>')
  }
  if (s.removedUrls?.length) {
    lines.push('', `<details><summary>${s.removedUrls.length} removed from the sitemap (not announced)</summary>`, '', ...s.removedUrls.map((url) => `- ${url}`), '', '</details>')
  }
  return `${lines.join('\n')}\n`
}

function emit(record, args, log) {
  if (args.log && args.log !== true) {
    mkdirSync(path.dirname(path.resolve(String(args.log))), { recursive: true })
    appendFileSync(String(args.log), `${JSON.stringify(record)}\n`)
  }
  if (args.json) process.stdout.write(`${JSON.stringify(record, null, 2)}\n`)
  else if (args.markdown) process.stdout.write(formatMarkdown(record))
  log(`IndexNow ${record.mode}: ${record.announced.length} URL(s)${record.response ? `, HTTP ${record.response.status ?? 'none'} ${record.response.outcome}` : ''}`)
  for (const warning of record.warnings) log(`  warning: ${warning}`)
  for (const url of record.announced) log(`  + ${url}`)
  for (const { url, reason } of record.rejected) log(`  - ${url}: ${reason}`)
}

export async function run(argv, {
  fetchImpl = fetch,
  env = process.env,
  now = () => new Date(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  log = (message) => console.error(message),
} = {}) {
  const args = parseArgs(argv)
  const origin = normalizeOrigin(args.origin === undefined ? DEFAULTS.origin : args.origin)
  if (!origin) throw new UsageError('--origin must be an http(s) origin')
  const endpoint = String(args.endpoint && args.endpoint !== true ? args.endpoint : DEFAULTS.endpoint)
  if (!/^https:\/\//.test(endpoint)) throw new UsageError('--endpoint must be an https URL')
  const explicitMax = args['max-urls'] === undefined ? null : Number(args['max-urls'])
  if (explicitMax !== null && (!Number.isInteger(explicitMax) || explicitMax < 1 || explicitMax > INDEXNOW_MAX_URLS_PER_REQUEST)) {
    throw new UsageError(`--max-urls must be an integer from 1 to ${INDEXNOW_MAX_URLS_PER_REQUEST}`)
  }
  const afterSource = args.after && args.after !== true ? String(args.after) : `${origin}/sitemap.xml`
  const current = await loadSitemapEntries(afterSource, { fetchImpl, origin })

  if (args.snapshot) {
    if (args.snapshot === true) throw new UsageError('--snapshot needs a file')
    if (!current.entries.length) throw new TransientError(`${afterSource} has no URLs; no baseline written`)
    if (current.failedSource) throw new TransientError(`${afterSource} reports a failed source, so its dates are not the site's; no baseline written`)
    writeFileSync(String(args.snapshot), `${JSON.stringify({ capturedAt: now().toISOString(), source: afterSource, entries: current.entries }, null, 2)}\n`)
    log(`Saved ${current.entries.length} sitemap URLs from ${afterSource} to ${args.snapshot}`)
    return EXIT.ok
  }

  const methods = [args.before, args.since, args.url.length ? true : undefined].filter((value) => value !== undefined)
  if (methods.length !== 1) throw new UsageError('Choose exactly one of --before, --since or --url')
  if (!current.entries.length) throw new TransientError(`${afterSource} has no URLs`)
  const maxUrls = explicitMax ?? Math.min(defaultUrlCap(current.entries.length), INDEXNOW_MAX_URLS_PER_REQUEST)

  const record = {
    tool: 'client/scripts/seo/indexnow-submit.mjs',
    at: now().toISOString(),
    origin,
    endpoint,
    mode: args.submit ? 'submit' : 'dry-run',
    selection: { sitemapUrls: current.entries.length, maxUrls },
    warnings: [],
    announced: [],
    rejected: [],
  }

  let candidates
  let untrusted = current.failedSource ? `${afterSource} reports a failed source` : null
  if (args.before !== undefined) {
    if (args.before === true) throw new UsageError('--before needs a file or URL')
    const baseline = await loadSitemapEntries(String(args.before), { fetchImpl, origin })
    if (!untrusted && baseline.failedSource) untrusted = `the baseline ${args.before} reports a failed source`
    const selected = selectChangedUrls({ before: baseline.entries, after: current.entries, origin })
    Object.assign(record.selection, {
      method: 'diff',
      baselineUrls: baseline.entries.length,
      baselineCapturedAt: baseline.capturedAt,
      added: selected.diff.added.length,
      updated: selected.diff.updated.length,
      removed: selected.diff.removed.length,
      removedUrls: selected.diff.removed,
    })
    record.warnings.push(...selected.warnings)
    record.rejected.push(...selected.rejected)
    candidates = selected.urls
  } else if (args.since !== undefined) {
    if (args.since === true) throw new UsageError('--since needs a date')
    const filtered = filterSubmittableUrls(entriesModifiedSince(current.entries, String(args.since)), origin)
    Object.assign(record.selection, { method: 'since', since: String(args.since) })
    record.rejected.push(...filtered.rejected)
    candidates = filtered.urls
  } else {
    const filtered = filterSubmittableUrls(args.url, origin)
    const inSitemap = new Set(current.entries.map(({ loc }) => new URL(loc, origin).href))
    Object.assign(record.selection, { method: 'urls' })
    record.rejected.push(...filtered.rejected, ...filtered.urls.filter((url) => !inSitemap.has(url)).map((url) => ({ url, reason: 'not in the sitemap' })))
    candidates = filtered.urls.filter((url) => inSitemap.has(url))
  }
  record.selection.candidates = candidates.length

  // Its <lastmod> values are not the site's, so whatever the selection says
  // changed cannot be trusted. Announce nothing; the next healthy run will.
  if (untrusted) {
    record.warnings.push(`${untrusted}; nothing was announced. The sitemap still carries every change.`)
    emit(record, args, log)
    return EXIT.transient
  }

  if (candidates.length > maxUrls) {
    throw new UsageError(`${candidates.length} URLs selected, more than the cap of ${maxUrls}. A deploy re-dates tens of URLs; this many usually means a lastmod sweep without Lastmod-Neutral, or a build that lost its git-derived dates. Check the selection with a dry run, then pass --max-urls to announce it anyway.`)
  }

  const { key, source: keySource } = resolveKey({ env, keyFile: args['key-file'] === undefined ? DEFAULTS.keyFile : String(args['key-file']) })
  if (args.submit && !key) throw new UsageError('--submit needs the IndexNow key in INDEXNOW_KEY or ~/.config/formy/indexnow.key')
  if (!key) record.note = 'no IndexNow key configured'
  else log(`Key: ${keySource} (${key.length} characters, not printed)`)

  if (candidates.length && !args['skip-verify']) {
    if (key) {
      try {
        await verifyKeyFile(fetchImpl, origin, key)
      } catch (error) {
        // A dry run may precede the deploy that publishes the key file.
        if (args.submit) throw error
        record.warnings.push(error.message)
      }
    }
    const verified = await verifyPages(fetchImpl, candidates)
    record.rejected.push(...verified.rejected)
    candidates = verified.urls
  }
  record.announced = candidates

  let code = EXIT.ok
  if (args.submit && candidates.length) {
    record.response = await submit(fetchImpl, endpoint, buildIndexNowPayload({ origin, key, urlList: candidates }), sleep)
    if (record.response.outcome === 'rejected') code = EXIT.error
    if (record.response.outcome === 'deferred') code = EXIT.transient
  }
  emit(record, args, log)
  return code
}

const invokedDirectly = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href
if (invokedDirectly) {
  run(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((error) => {
      console.error(`seo:indexnow failed: ${error.message}`)
      process.exit(error instanceof TransientError ? EXIT.transient : EXIT.error)
    })
}
