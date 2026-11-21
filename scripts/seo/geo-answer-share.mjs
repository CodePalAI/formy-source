#!/usr/bin/env node
/**
 * AI answer-share check: do ChatGPT, Perplexity, Gemini and Claude name Formy
 * when a buyer asks them a real Hebrew (or English) question?
 *
 * Zero dependencies (Node >= 20). Asks the fixed prompt set in
 * docs/seo/growth-2026-10/geo/prompts.json through each assistant's official
 * API with web search on, from an approximate Israeli location, and records the
 * raw answer, its citations, which brands it names and in what order. Answers
 * vary from run to run, so read the results as distributions (share of answers),
 * never as a rank. How to run and read it: docs/seo/growth-2026-10/geo/README.md.
 *
 *   node scripts/seo/geo-answer-share.mjs --dry-run
 *   node scripts/seo/geo-answer-share.mjs --run [--providers openai,perplexity] [--repeats 3] [--prompts he-sig-01,en-02] [--panel core]
 *   node scripts/seo/geo-answer-share.mjs --manual-template --providers chatgpt-web,perplexity-web > capture.json
 *   node scripts/seo/geo-answer-share.mjs --import capture.json
 *   node scripts/seo/geo-answer-share.mjs --grade-template docs/seo/growth-2026-10/geo/YYYY-MM-DD.json > grades.json
 *   node scripts/seo/geo-answer-share.mjs --grade grades.json
 *   node scripts/seo/geo-answer-share.mjs --rescore docs/seo/growth-2026-10/geo/2026-10-10.json
 *   node scripts/seo/geo-answer-share.mjs --compare docs/seo/growth-2026-10/geo/2026-10-10.json --to docs/seo/growth-2026-10/geo/YYYY-MM-DD.json
 *
 * Options
 *   --dry-run            print the plan, key availability and a cost estimate; call nothing
 *   --run                ask every selected prompt × provider × repeat; appends to the dated file
 *   --providers a,b      API providers: openai, perplexity, gemini, anthropic (default: every one with a key).
 *                        Manual surfaces for --manual-template/--import: chatgpt-web, perplexity-web,
 *                        gemini-web, copilot-web, google-ai-mode, claude-web
 *   --prompts a,b        prompt ids (default: every prompt that is not retired)
 *   --panel a,b          core, capability, knowledge, intent (default: all). Prompts without a panel field are core.
 *   --repeats N          answers per prompt and provider (default 1; 3 for a monthly reading)
 *   --date YYYY-MM-DD    dated file to write (default: today, Asia/Jerusalem)
 *   --out-dir DIR        default docs/seo/growth-2026-10/geo
 *   --concurrency N      parallel requests per provider (default 2)
 *   --max-usd N          refuse a run whose estimate exceeds N (default 10)
 *   --allow-unpriced     run models that have no list price in PRICES (their cost is not capped)
 *   Re-running --run for a date only asks what that file does not have yet (an interrupted or
 *   failed answer is asked again), so a run can be resumed with the same command.
 *   --manual-template    print an empty capture file for the browser protocol
 *   --import FILE        score a filled capture file and append it to the dated file
 *   --grade-template [F] print the knowledge-panel answers of a reading (default: --date's file) for grading
 *   --grade FILE         store filled grades (correct | partial | wrong | no-answer, plus a note) in the reading
 *   --rescore FILE       re-run extraction with the current brands.json and rewrite FILE and its summary
 *   --compare FILE       print what moved between reading FILE and the --to reading (default: --date's file):
 *                        Formy's share per surface, brands that moved, prompts lost and gained, new citation gaps
 *   --to FILE            the later reading for --compare
 *
 * Keys (first match wins; values are never printed or written):
 *   environment: OPENAI_API_KEY, PERPLEXITY_API_KEY, GEMINI_API_KEY, ANTHROPIC_API_KEY
 *   file: $GEO_KEYS_FILE or ~/.config/formy/geo-keys.env (KEY=value lines; refused inside a git checkout)
 *   Gemini through Vertex AI instead of a key: GEO_GEMINI_VERTEX_PROJECT=<project> (uses `gcloud auth print-access-token`)
 * Models (override with env): GEO_OPENAI_MODEL, GEO_PERPLEXITY_MODEL, GEO_GEMINI_MODEL, GEO_ANTHROPIC_MODEL;
 *   GEO_OPENAI_REASONING (low | none to omit).
 */
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const DEFAULT_OUT = path.join(ROOT, 'docs', 'seo', 'growth-2026-10', 'geo')
export const SCHEMA = 'formy-geo-answer-share/v1'
const LOCATION = { country: 'IL', city: 'Tel Aviv', region: 'Tel Aviv District', timezone: 'Asia/Jerusalem' }
const HEBREW_PREFIX = '[והבלמשכ]{1,3}-?'

// ---------------------------------------------------------------- extraction

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function aliasRegex(alias, caseSensitive) {
  const body = escapeRe(alias.trim()).replace(/\s+/g, '[\\s\\u00a0]+')
  return new RegExp(`(?<![\\p{L}\\p{N}])(?:${HEBREW_PREFIX})?${body}(?![\\p{L}\\p{N}])`, caseSensitive ? 'gu' : 'giu')
}

export function compileBrands(doc) {
  return doc.brands.map((b) => ({
    id: b.id,
    name: b.name,
    kind: b.kind,
    domains: (b.domains || []).map((d) => d.toLowerCase()),
    regexes: [
      ...(b.aliases || []).map((a) => aliasRegex(a, false)),
      ...(b.aliasesCaseSensitive || []).map((a) => aliasRegex(a, true)),
    ],
  }))
}

export function normalizeUrl(raw, title) {
  if (!raw || typeof raw !== 'string') return null
  let url
  try { url = new URL(raw.trim()) } catch { return null }
  url.hash = ''
  for (const key of [...url.searchParams.keys()]) {
    if (/^utm_/i.test(key)) url.searchParams.delete(key)
  }
  let host = url.hostname.toLowerCase().replace(/^www\./, '')
  // Gemini cites through an opaque redirect; its title carries the real host.
  if (host.endsWith('vertexaisearch.cloud.google.com') && typeof title === 'string' && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(title.trim())) {
    host = title.trim().toLowerCase().replace(/^www\./, '')
  }
  let decoded = url.pathname
  try { decoded = decodeURIComponent(url.pathname) } catch { /* keep the encoded path */ }
  return { url: url.toString(), host, path: decoded, title: typeof title === 'string' ? title : null }
}

export function brandForUrl(brands, citation) {
  if (!citation) return null
  const hostPath = `${citation.host}${citation.path || ''}`.toLowerCase()
  for (const b of brands) {
    for (const d of b.domains) {
      if (d.includes('/')) {
        if (hostPath.startsWith(d) || hostPath.startsWith(`www.${d}`)) return b.id
      } else if (citation.host === d || citation.host.endsWith(`.${d}`)) {
        return b.id
      }
    }
  }
  return null
}

// Citation links are scored as citations, not as the answer naming a brand:
// drop link targets, links whose label is only a domain, and bare URLs.
export function stripLinks(text) {
  return String(text || '')
    .replace(/\[([^\]]*)\]\((?:[^()\s]|\([^()\s]*\))+\)/g, (_, label) => (/^\s*(?:https?:\/\/)?(?:www\.)?[\w-]+(?:\.[\w-]+)+\/?\S*\s*$/i.test(label) ? '' : label))
    .replace(/https?:\/\/[^\s)\]>"']+/g, '')
}

export function findMentions(brands, rawText) {
  const found = []
  const text = stripLinks(rawText)
  if (!text) return found
  for (const b of brands) {
    let first = Infinity
    let count = 0
    for (const re of b.regexes) {
      re.lastIndex = 0
      for (const m of text.matchAll(re)) {
        count++
        if (m.index < first) first = m.index
      }
    }
    if (count > 0) found.push({ id: b.id, first_index: first, count })
  }
  found.sort((a, b) => a.first_index - b.first_index)
  return found.map((m, i) => ({ ...m, rank: i + 1 }))
}

const uniq = (xs) => [...new Set(xs)]

export function normalizeCitations(list) {
  const out = []
  const seen = new Set()
  for (const item of list || []) {
    const c = typeof item === 'string' ? normalizeUrl(item, null) : normalizeUrl(item?.url, item?.title)
    if (!c || seen.has(c.url)) continue
    seen.add(c.url)
    out.push(c)
  }
  return out
}

export function extract(brands, record, selfId = 'formy') {
  const mentions = findMentions(brands, record.answer_text || '')
  const citations = normalizeCitations(record.citations)
  const sources = normalizeCitations(record.sources)
  const citedBrands = uniq(citations.map((c) => brandForUrl(brands, c)).filter(Boolean))
  const retrievedBrands = uniq(sources.map((c) => brandForUrl(brands, c)).filter(Boolean))
  const self = mentions.find((m) => m.id === selfId)
  const selfCited = citations.filter((c) => brandForUrl(brands, c) === selfId)
  const citedBrandUrls = {}
  for (const c of citations) {
    const id = brandForUrl(brands, c)
    if (!id) continue
    const urls = (citedBrandUrls[id] ||= [])
    if (!urls.includes(c.url)) urls.push(c.url)
  }
  return {
    brands: mentions,
    cited_hosts: uniq(citations.map((c) => c.host)),
    cited_brands: citedBrands,
    cited_brand_urls: citedBrandUrls,
    retrieved_brands: retrievedBrands,
    formy: {
      mentioned: Boolean(self),
      rank: self ? self.rank : null,
      brands_named: mentions.length,
      cited: selfCited.length > 0,
      cited_urls: uniq(selfCited.map((c) => c.url)),
      retrieved: retrievedBrands.includes(selfId) || citedBrands.includes(selfId),
    },
  }
}

// ---------------------------------------------------------------- providers

const PRICES = {
  // USD, list prices read on 2026-10-10; per 1M tokens and per search/request.
  'gpt-5.5': { in: 5, out: 30, search: 0.01 },
  'gpt-5-mini': { in: 0.25, out: 2, search: 0.01 },
  sonar: { in: 1, out: 1, request: 0.005 },
  'sonar-pro': { in: 3, out: 15, request: 0.006 },
  'gemini-3.8-flash': { in: 0.75, out: 3.75, search: 0.014 },
  'claude-sonnet-5-5': { in: 2, out: 10, search: 0.01 },
  'claude-haiku-5-5': { in: 0.1, out: 0.5, search: 0.01 },
}

// Typical per-answer usage seen in vendor docs and test calls; only used for --dry-run and --max-usd.
const TYPICAL = { openai: { in: 12000, out: 1200, searches: 2 }, perplexity: { in: 1500, out: 900, searches: 1 }, gemini: { in: 3000, out: 1200, searches: 2 }, anthropic: { in: 20000, out: 1200, searches: 3 } }

export function costUsd(model, usage) {
  const p = PRICES[model]
  if (!p || !usage) return null
  const tokens = ((usage.input_tokens || 0) * p.in + (usage.output_tokens || 0) * p.out) / 1e6
  const calls = (usage.searches || 0) * (p.search || 0) + (p.request || 0)
  return Math.round((tokens + calls) * 10000) / 10000
}

async function postJson(url, headers, body, timeoutMs = 180000) {
  let lastError
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) })
      const text = await res.text()
      if (res.ok) return JSON.parse(text)
      lastError = new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`)
      if (res.status !== 429 && res.status < 500) throw lastError
    } catch (err) {
      lastError = err
      if (/HTTP 4(?!29)/.test(String(err.message))) throw err
    }
    await new Promise((r) => setTimeout(r, 5000 * (attempt + 1) ** 2))
  }
  throw lastError
}

export function parseOpenAI(data) {
  const texts = []
  const citations = []
  const sources = []
  const queries = []
  let searches = 0
  for (const item of data.output || []) {
    if (item.type === 'web_search_call') {
      const a = item.action || {}
      if (a.type === 'search' || a.query || a.queries) searches++
      if (a.query) queries.push(a.query)
      for (const q of a.queries || []) queries.push(q)
      for (const s of a.sources || []) sources.push({ url: s.url, title: s.title })
    }
    if (item.type === 'message') {
      for (const part of item.content || []) {
        if (part.type !== 'output_text') continue
        texts.push(part.text)
        for (const ann of part.annotations || []) {
          if (ann.type === 'url_citation') citations.push({ url: ann.url, title: ann.title })
        }
      }
    }
  }
  return {
    answer_text: texts.join('\n\n'),
    finish: data.status === 'incomplete' ? `incomplete:${data.incomplete_details?.reason || 'unknown'}` : 'complete',
    citations,
    sources,
    search_queries: uniq(queries),
    model: data.model,
    usage: { input_tokens: data.usage?.input_tokens, output_tokens: data.usage?.output_tokens, searches },
  }
}

export function parsePerplexity(data) {
  const results = (data.search_results || []).map((r) => ({ url: r.url, title: r.title }))
  const cited = (data.citations || []).map((u) => (typeof u === 'string' ? { url: u } : u))
  return {
    answer_text: data.choices?.[0]?.message?.content || '',
    finish: ['length', 'max_tokens'].includes(data.choices?.[0]?.finish_reason) ? `incomplete:${data.choices[0].finish_reason}` : 'complete',
    citations: cited.length ? cited : results,
    sources: results,
    search_queries: [],
    model: data.model,
    usage: { input_tokens: data.usage?.prompt_tokens, output_tokens: data.usage?.completion_tokens, searches: data.usage?.num_search_queries ?? 1 },
  }
}

export function parseGemini(data) {
  const cand = data.candidates?.[0] || {}
  const gm = cand.groundingMetadata || {}
  const chunks = (gm.groundingChunks || []).map((c) => ({ url: c.web?.uri, title: c.web?.title })).filter((c) => c.url)
  const queries = gm.webSearchQueries || []
  return {
    answer_text: (cand.content?.parts || []).map((p) => p.text || '').join(''),
    finish: !cand.finishReason || cand.finishReason === 'STOP' ? 'complete' : `incomplete:${cand.finishReason}`,
    citations: chunks,
    sources: chunks,
    search_queries: queries,
    model: data.modelVersion,
    usage: { input_tokens: data.usageMetadata?.promptTokenCount, output_tokens: (data.usageMetadata?.candidatesTokenCount || 0) + (data.usageMetadata?.thoughtsTokenCount || 0), searches: queries.length },
  }
}

export function parseAnthropic(data) {
  const texts = []
  const citations = []
  const sources = []
  const queries = []
  for (const block of data.content || []) {
    if (block.type === 'text') {
      texts.push(block.text)
      for (const c of block.citations || []) if (c.url) citations.push({ url: c.url, title: c.title })
    }
    if (block.type === 'server_tool_use' && block.input?.query) queries.push(block.input.query)
    if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
      for (const r of block.content) if (r.url) sources.push({ url: r.url, title: r.title })
    }
  }
  return {
    answer_text: texts.join(''),
    finish: !data.stop_reason || data.stop_reason === 'end_turn' ? 'complete' : `incomplete:${data.stop_reason}`,
    citations,
    sources,
    search_queries: queries,
    model: data.model,
    usage: { input_tokens: data.usage?.input_tokens, output_tokens: data.usage?.output_tokens, searches: data.usage?.server_tool_use?.web_search_requests ?? queries.length },
  }
}

// Gemini's grounding links are redirects; resolve them so the real URL is stored.
async function resolveRedirects(citations) {
  return Promise.all(citations.map(async (c) => {
    if (!/vertexaisearch\.cloud\.google\.com/.test(c.url || '')) return c
    try {
      const res = await fetch(c.url, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(15000) })
      const loc = res.headers.get('location')
      return loc ? { ...c, url: loc } : c
    } catch {
      return c
    }
  }))
}

export const PROVIDERS = {
  openai: {
    product: 'ChatGPT',
    keyEnv: 'OPENAI_API_KEY',
    model: () => process.env.GEO_OPENAI_MODEL || 'gpt-5.5',
    async ask(prompt, key, model) {
      const effort = process.env.GEO_OPENAI_REASONING || 'low'
      const body = {
        model,
        input: prompt,
        tools: [{ type: 'web_search', user_location: { type: 'approximate', ...LOCATION } }],
        tool_choice: 'auto',
        include: ['web_search_call.action.sources'],
        store: false,
      }
      if (effort !== 'none') body.reasoning = { effort }
      return parseOpenAI(await postJson('https://api.openai.com/v1/responses', { authorization: `Bearer ${key}` }, body))
    },
  },
  perplexity: {
    product: 'Perplexity',
    keyEnv: 'PERPLEXITY_API_KEY',
    model: () => process.env.GEO_PERPLEXITY_MODEL || 'sonar',
    async ask(prompt, key, model) {
      const body = {
        model,
        messages: [{ role: 'user', content: prompt }],
        web_search_options: { search_context_size: 'low', user_location: { country: LOCATION.country } },
      }
      const url = process.env.GEO_PERPLEXITY_URL || 'https://api.perplexity.ai/v1/sonar'
      return parsePerplexity(await postJson(url, { authorization: `Bearer ${key}` }, body))
    },
  },
  gemini: {
    product: 'Gemini',
    keyEnv: 'GEMINI_API_KEY',
    altAuth: () => process.env.GEO_GEMINI_VERTEX_PROJECT ? 'vertex' : null,
    model: () => process.env.GEO_GEMINI_MODEL || 'gemini-3.8-flash',
    async ask(prompt, key, model) {
      const body = { contents: [{ role: 'user', parts: [{ text: prompt }] }], tools: [{ google_search: {} }] }
      let data
      if (key === 'vertex') {
        const project = process.env.GEO_GEMINI_VERTEX_PROJECT
        const token = spawnSync('gcloud', ['auth', 'print-access-token'], { encoding: 'utf8' }).stdout.trim()
        if (!token) throw new Error('gcloud auth print-access-token returned nothing')
        const url = `https://aiplatform.googleapis.com/v1/projects/${project}/locations/global/publishers/google/models/${model}:generateContent`
        data = await postJson(url, { authorization: `Bearer ${token}` }, body)
      } else {
        data = await postJson(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { 'x-goog-api-key': key }, body)
      }
      const parsed = parseGemini(data)
      parsed.citations = await resolveRedirects(parsed.citations)
      parsed.sources = parsed.citations
      return parsed
    },
  },
  anthropic: {
    product: 'Claude',
    keyEnv: 'ANTHROPIC_API_KEY',
    model: () => process.env.GEO_ANTHROPIC_MODEL || 'claude-sonnet-5-5',
    async ask(prompt, key, model) {
      const body = {
        model,
        max_tokens: 8192,
        messages: [{ role: 'user', content: prompt }],
        // Anthropic rejects country IL (2026-10-10), so only the timezone hints at Israel.
        tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3, user_location: { type: 'approximate', timezone: LOCATION.timezone } }],
      }
      return parseAnthropic(await postJson('https://api.anthropic.com/v1/messages', { 'x-api-key': key, 'anthropic-version': '2023-06-01' }, body))
    },
  },
}

export const MANUAL_SURFACES = {
  'chatgpt-web': 'ChatGPT (chatgpt.com, logged out, search on)',
  'perplexity-web': 'Perplexity (perplexity.ai, logged out)',
  'gemini-web': 'Gemini (gemini.google.com)',
  'copilot-web': 'Microsoft Copilot (copilot.microsoft.com)',
  'google-ai-mode': 'Google AI Mode / AI Overview (google.co.il, Hebrew)',
  'claude-web': 'Claude (claude.ai, web search on)',
}

// ---------------------------------------------------------------- keys

function insideGitCheckout(file) {
  const dir = path.dirname(realpathSync(file))
  return spawnSync('git', ['-C', dir, 'rev-parse', '--is-inside-work-tree'], { encoding: 'utf8' }).stdout.trim() === 'true'
}

export function loadKeys(env = process.env) {
  const keys = {}
  const file = env.GEO_KEYS_FILE || path.join(homedir(), '.config', 'formy', 'geo-keys.env')
  if (existsSync(file)) {
    if (insideGitCheckout(file)) throw new Error(`Refusing a keys file inside a git checkout: ${file}`)
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*['"]?([^'"\s#]+)['"]?/)
      if (m) keys[m[1]] = m[2]
    }
  }
  const out = {}
  for (const [id, p] of Object.entries(PROVIDERS)) {
    const value = env[p.keyEnv] || keys[p.keyEnv]
    if (value) out[id] = value
    else if (p.altAuth?.()) out[id] = p.altAuth()
  }
  return out
}

// ---------------------------------------------------------------- files

export function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'))
}

function today() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date())
}

function loadDated(file, date, promptsDoc, brandsDoc) {
  if (existsSync(file)) return readJson(file)
  return {
    schema: SCHEMA,
    date,
    location: LOCATION,
    prompts_version: promptsDoc.version,
    brands_version: brandsDoc.version,
    method: 'Each prompt asked verbatim, no system prompt, web search on, approximate location Israel. API answers approximate but do not equal the consumer apps (different defaults, no personalisation or memory). The Claude API rejects country IL, so its location is the Asia/Jerusalem timezone only. Manual records (surface "manual") are captured in a logged-out browser.',
    runs: [],
  }
}

function writeAtomic(file, content) {
  writeFileSync(`${file}.tmp`, content)
  renameSync(`${file}.tmp`, file)
}

function save(file, doc, brands, promptsDoc) {
  mkdirSync(path.dirname(file), { recursive: true })
  writeAtomic(file, `${JSON.stringify(doc, null, 2)}\n`)
  writeAtomic(file.replace(/\.json$/, '.md'), renderSummary(doc, brands, promptsDoc))
}

const jobKey = (provider, promptId, runIndex) => `${provider}|${promptId}|${runIndex}`

// ---------------------------------------------------------------- summary

const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : '—')

export function summarize(doc) {
  const ok = doc.runs.filter((r) => r.ok)
  const byProvider = {}
  for (const r of ok) {
    const s = (byProvider[r.provider] ||= { answers: 0, mentioned: 0, first: 0, cited: 0, retrieved: 0, brandsNamed: 0, cost: 0, costKnown: true })
    s.answers++
    if (r.extract.formy.mentioned) s.mentioned++
    if (r.extract.formy.rank === 1) s.first++
    if (r.extract.formy.cited) s.cited++
    if (r.extract.formy.retrieved) s.retrieved++
    s.brandsNamed += r.extract.formy.brands_named
    if (typeof r.cost_usd_est === 'number') s.cost += r.cost_usd_est
    else if (r.surface === 'api') s.costKnown = false
  }
  const brandShare = {}
  const citedHosts = {}
  const formyUrls = {}
  for (const r of ok) {
    for (const m of r.extract.brands) brandShare[m.id] = (brandShare[m.id] || 0) + 1
    for (const h of r.extract.cited_hosts) citedHosts[h] = (citedHosts[h] || 0) + 1
    for (const u of r.extract.formy.cited_urls) formyUrls[u] = (formyUrls[u] || 0) + 1
  }
  const byPrompt = {}
  for (const r of ok) {
    const p = (byPrompt[r.prompt_id] ||= { prompt: r.prompt, cluster: r.cluster, lang: r.lang, providers: {}, rivals: {} })
    const cell = (p.providers[r.provider] ||= { answers: 0, mentioned: 0, cited: 0, ranks: [] })
    cell.answers++
    if (r.extract.formy.mentioned) { cell.mentioned++; cell.ranks.push(r.extract.formy.rank) }
    if (r.extract.formy.cited) cell.cited++
    for (const m of r.extract.brands) if (m.id !== 'formy') p.rivals[m.id] = (p.rivals[m.id] || 0) + 1
  }
  const byCluster = {}
  for (const r of ok) {
    const c = (byCluster[r.cluster] ||= { answers: 0, mentioned: 0 })
    c.answers++
    if (r.extract.formy.mentioned) c.mentioned++
  }
  // Citation share: answers that link each brand's own site. Answer engines send
  // clicks through these links, so this is the share to grow, beside naming.
  const citationShare = {}
  let answersWithCitations = 0
  for (const r of ok) {
    if (r.extract.cited_hosts.length) answersWithCitations++
    for (const id of r.extract.cited_brands || []) citationShare[id] = (citationShare[id] || 0) + 1
  }
  // Citation gaps: prompts where a rival's own pages were cited and formy.co.il
  // was not. The cited rival URLs are the pages Formy's answer has to beat.
  const citationGaps = {}
  // Sites that are no brand's own, cited in answers that do not name Formy:
  // listicles, directories and forums where Formy is missing.
  const thirdPartyHosts = {}
  for (const r of ok) {
    const rivals = (r.extract.cited_brands || []).filter((id) => id !== 'formy')
    if (!r.extract.formy.cited && rivals.length) {
      const g = (citationGaps[r.prompt_id] ||= { prompt: r.prompt, cluster: r.cluster, answers: 0, rivals: {}, urls: {} })
      g.answers++
      for (const id of rivals) g.rivals[id] = (g.rivals[id] || 0) + 1
      for (const [id, urls] of Object.entries(r.extract.cited_brand_urls || {})) {
        if (id === 'formy') continue
        for (const u of urls) g.urls[u] = (g.urls[u] || 0) + 1
      }
    }
    if (!r.extract.formy.mentioned) {
      const owned = new Set()
      for (const urls of Object.values(r.extract.cited_brand_urls || {})) for (const u of urls) owned.add(normalizeUrl(u)?.host)
      for (const h of r.extract.cited_hosts) if (!owned.has(h)) thirdPartyHosts[h] = (thirdPartyHosts[h] || 0) + 1
    }
  }
  return { answers: ok.length, errors: doc.runs.length - ok.length, byProvider, brandShare, citedHosts, formyUrls, byPrompt, byCluster, citationShare, answersWithCitations, citationGaps, thirdPartyHosts }
}

// Hebrew paths read as Hebrew in the summaries; the JSON keeps the encoded URL.
const readableUrl = (u) => {
  try { return decodeURI(u) } catch { return u }
}
const top = (obj, n) => Object.entries(obj).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n)
const surfaceLabel = (p) => (PROVIDERS[p] ? `${PROVIDERS[p].product} (API)` : MANUAL_SURFACES[p] || p)

// Prompts without a `panel` field are the v1 buyer questions, so old readings stay one "core" panel.
export const PANELS = ['core', 'capability', 'knowledge', 'intent']
export const GRADES = ['correct', 'partial', 'wrong', 'no-answer']
export const panelOf = (r) => r?.panel || 'core'
const PANEL_TITLES = {
  core: 'Core panel: buyer questions',
  capability: 'Capability panel: unbranded questions about one shipped capability',
  knowledge: 'Knowledge panel: questions that name Formy, graded by hand',
  intent: 'Intent panel: the head queries the AEO pages answer (added 2026-11-19)',
}

export function renderSummary(doc, brands, promptsDoc) {
  const s = summarize(doc)
  const providers = Object.keys(s.byProvider).sort()
  const L = []
  L.push(`# AI answer share — ${doc.date}`)
  L.push('')
  L.push(`Generated by \`scripts/seo/geo-answer-share.mjs\` from \`${doc.date}.json\` (raw answers, citations and extraction). How to read it: [README.md](README.md).`)
  L.push('')
  L.push(`- Answers scored: **${s.answers}**${s.errors ? ` (${s.errors} failed calls kept in the JSON)` : ''}; prompts: ${Object.keys(s.byPrompt).length}; surfaces: ${providers.map(surfaceLabel).join(', ') || 'none'}.`)
  L.push(`- Location: ${doc.location?.country || 'IL'}; prompts v${doc.prompts_version}, brands v${doc.brands_version}.`)
  L.push(`- ${doc.method}`)
  if (doc.notes?.length) for (const n of doc.notes) L.push(`- ${n}`)
  L.push('')
  const panels = PANELS.filter((p) => doc.runs.some((r) => panelOf(r) === p))
  if (!panels.some((p) => p !== 'core')) return [...L, ...renderPanel(doc, brands, promptsDoc, '##')].join('\n')
  L.push(`Panels in this reading: ${panels.join(', ')}. Only the core panel compares with readings before prompts v2; each panel is summarised on its own so that the knowledge prompts, which name Formy, do not inflate its share.`)
  L.push('')
  for (const panel of panels) {
    const sub = { ...doc, runs: doc.runs.filter((r) => panelOf(r) === panel) }
    L.push(`## ${PANEL_TITLES[panel]}`)
    L.push('')
    L.push(...(panel === 'knowledge' ? renderKnowledge(sub, promptsDoc) : renderPanel(sub, brands, promptsDoc, '###')))
  }
  return L.join('\n')
}

function renderPanel(doc, brands, promptsDoc, h) {
  const s = summarize(doc)
  const name = Object.fromEntries(brands.map((b) => [b.id, b.name]))
  const label = surfaceLabel
  const providers = Object.keys(s.byProvider).sort()
  const L = []
  L.push(`${h} Formy by surface`)
  L.push('')
  L.push('| Surface | Answers | Names Formy | Formy named first | Cites formy.co.il | formy.co.il retrieved | Brands named per answer | Cost (est.) |')
  L.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |')
  for (const p of providers) {
    const v = s.byProvider[p]
    const cost = v.cost > 0 ? `$${v.cost.toFixed(2)}${v.costKnown ? '' : '+'}` : (doc.runs.some((r) => r.provider === p && r.surface === 'manual') ? 'manual' : '—')
    L.push(`| ${label(p)} | ${v.answers} | ${v.mentioned} (${pct(v.mentioned, v.answers)}) | ${v.first} | ${v.cited} (${pct(v.cited, v.answers)}) | ${v.retrieved} | ${(v.brandsNamed / v.answers).toFixed(1)} | ${cost} |`)
  }
  L.push('')
  L.push('"Retrieved" counts answers whose search results or citations included formy.co.il; only some APIs expose uncited results, so it is a lower bound.')
  L.push('')
  L.push(`${h} Formy by cluster (all surfaces)`)
  L.push('')
  L.push('| Cluster | Answers | Names Formy |')
  L.push('| --- | ---: | ---: |')
  for (const [c, v] of Object.entries(s.byCluster).sort((a, b) => b[1].answers - a[1].answers || a[0].localeCompare(b[0]))) {
    L.push(`| ${c} | ${v.answers} | ${v.mentioned} (${pct(v.mentioned, v.answers)}) |`)
  }
  L.push('')
  L.push(`${h} Share of answers naming each brand (top 20, all surfaces)`)
  L.push('')
  L.push('| Brand | Answers | Share |')
  L.push('| --- | ---: | ---: |')
  for (const [id, n] of top(s.brandShare, 20)) L.push(`| ${id === 'formy' ? '**Formy**' : name[id] || id} | ${n} | ${pct(n, s.answers)} |`)
  if (!s.brandShare.formy) L.push(`| **Formy** | 0 | 0% |`)
  L.push('')
  L.push(`${h} Most-cited sites (top 20)`)
  L.push('')
  L.push('| Host | Answers citing it |')
  L.push('| --- | ---: |')
  for (const [h, n] of top(s.citedHosts, 20)) L.push(`| ${h} | ${n} |`)
  L.push('')
  L.push(`${h} Citation share: answers linking each brand's own site (top 15)`)
  L.push('')
  L.push(`Of ${s.answers} answers, ${s.answersWithCitations} cite any source. A brand's share is the answers that link its own domains (\`brands.json\`).`)
  L.push('')
  L.push('| Brand | Answers citing it | Share of answers | Share of answers with sources |')
  L.push('| --- | ---: | ---: | ---: |')
  const citedTop = top(s.citationShare, 15)
  if (!s.citationShare.formy) citedTop.push(['formy', 0])
  for (const [id, n] of citedTop) L.push(`| ${id === 'formy' ? '**Formy**' : name[id] || id} | ${n} | ${pct(n, s.answers)} | ${pct(n, s.answersWithCitations)} |`)
  L.push('')
  const gapIds = Object.keys(s.citationGaps).sort((a, b) => s.citationGaps[b].answers - s.citationGaps[a].answers || a.localeCompare(b))
  L.push(`${h} Citation gaps: rivals' pages cited where formy.co.il was not (${gapIds.length} prompts)`)
  L.push('')
  L.push('Each row is a brief: the rival pages an answer engine preferred for that question. Compare them with the Formy page that should answer it (`page` in `prompts.json`), and close the gap in that page: a direct answer first, steps, a table, concrete numbers, a visible date.')
  L.push('')
  if (!gapIds.length) L.push('None.')
  for (const id of gapIds.slice(0, 25)) {
    const g = s.citationGaps[id]
    const page = (promptsDoc?.prompts || []).find((p) => p.id === id)?.page
    L.push(`- \`${id}\` (${g.cluster}, ${g.answers} answers)${page ? `, Formy page: ${page}` : ''} — ${top(g.rivals, 4).map(([r, n]) => `${name[r] || r} ${n}`).join(', ')}`)
    for (const [u, n] of top(g.urls, 3)) L.push(`  - ${readableUrl(u)} — ${n}`)
  }
  L.push('')
  L.push(`${h} Third-party sites cited in answers that do not name Formy (top 15)`)
  L.push('')
  L.push('Listicles, directories, review sites and forums that answer engines trust for these questions. Each is a listing or outreach target: docs/seo/aeo-external-listings.md.')
  L.push('')
  L.push('| Host | Answers citing it |')
  L.push('| --- | ---: |')
  const third = top(s.thirdPartyHosts, 15)
  if (!third.length) L.push('| — | 0 |')
  for (const [host, n] of third) L.push(`| ${host} | ${n} |`)
  L.push('')
  L.push(`${h} Formy URLs cited`)
  L.push('')
  const urls = top(s.formyUrls, 50)
  if (!urls.length) L.push('None.')
  for (const [u, n] of urls) L.push(`- ${u} — ${n}`)
  L.push('')
  L.push(`${h} Prompt by prompt`)
  L.push('')
  L.push(`Cells: answers naming Formy / answers (best rank among brands named; "c" = formy.co.il cited). Rivals: the brands named most often for that prompt.`)
  L.push('')
  L.push(`| Prompt | Cluster | ${providers.map(label).join(' | ')} | Rivals named most |`)
  L.push(`| --- | --- | ${providers.map(() => '---').join(' | ')} | --- |`)
  const order = (promptsDoc?.prompts || []).map((p) => p.id)
  const ids = Object.keys(s.byPrompt).sort((a, b) => (order.indexOf(a) - order.indexOf(b)) || a.localeCompare(b))
  for (const id of ids) {
    const p = s.byPrompt[id]
    const cells = providers.map((prov) => {
      const c = p.providers[prov]
      if (!c) return '—'
      const best = c.ranks.length ? ` #${Math.min(...c.ranks)}` : ''
      return `${c.mentioned}/${c.answers}${best}${c.cited ? ' c' : ''}`
    })
    const rivals = top(p.rivals, 4).map(([r]) => name[r] || r).join(', ') || '—'
    L.push(`| \`${id}\` ${p.prompt.replace(/\|/g, '\\|')} | ${p.cluster} | ${cells.join(' | ')} | ${rivals} |`)
  }
  L.push('')
  const gaps = ids.filter((id) => Object.values(s.byPrompt[id].providers).every((c) => c.mentioned === 0))
  L.push(`${h} Gaps: prompts where no surface named Formy (${gaps.length} of ${ids.length})`)
  L.push('')
  if (!gaps.length) L.push('None.')
  for (const id of gaps) L.push(`- \`${id}\` (${s.byPrompt[id].cluster}) — ${top(s.byPrompt[id].rivals, 5).map(([r, n]) => `${name[r] || r} ${n}`).join(', ') || 'no brand named'}`)
  L.push('')
  return L
}

// ---------------------------------------------------------------- compare

const points = (n, d) => (d ? (100 * n) / d : null)
const fmtPts = (v) => (v === null ? '—' : `${Math.round(v)}%`)
const fmtDelta = (a, b) => {
  if (a === null || b === null) return '—'
  const d = Math.round(b - a)
  return `${d > 0 ? '+' : ''}${d}`
}
// Answers move a lot between runs (README, "Read it"): under 10 points on one
// surface is noise unless it holds for two months or across surfaces.
export const NOISE_POINTS = 10

/**
 * Month over month: what moved between two readings, panel by panel, for the
 * surfaces both readings have. The output is the agenda of the refresh loop
 * (README, "Act on it"): prompts Formy lost, rivals that gained, and citation
 * gaps that are new.
 */
export function compareReadings(before, after, brands, promptsDoc) {
  const name = Object.fromEntries(brands.map((b) => [b.id, b.name]))
  const L = []
  L.push(`# AI answer share — ${after.date} compared with ${before.date}`)
  L.push('')
  L.push(`Generated by \`scripts/seo/geo-answer-share.mjs --compare\`. Points are percentage points of answers. A change under ${NOISE_POINTS} points on one surface is marked "noise": act on it only if it holds next month or on several surfaces.`)
  L.push('')
  if (before.prompts_version !== after.prompts_version || before.brands_version !== after.brands_version) {
    L.push(`- Versions differ (prompts v${before.prompts_version} → v${after.prompts_version}, brands v${before.brands_version} → v${after.brands_version}). Re-score the older reading with \`--rescore\` before reading brand shares; prompts present in only one reading are left out below.`)
    L.push('')
  }
  const panels = PANELS.filter((p) => before.runs.some((r) => panelOf(r) === p) && after.runs.some((r) => panelOf(r) === p))
  if (!panels.length) L.push('The two readings share no panel.')
  for (const panel of panels) {
    const shared = new Set(before.runs.filter((r) => panelOf(r) === panel).map((r) => r.prompt_id))
    const pick = (doc) => ({ ...doc, runs: doc.runs.filter((r) => panelOf(r) === panel && shared.has(r.prompt_id)) })
    const a = summarize(pick(before))
    const b = summarize(pick(after))
    L.push(`## ${PANEL_TITLES[panel]}`)
    L.push('')
    L.push('| Surface | Answers | Names Formy | Δ | Cites formy.co.il | Δ |')
    L.push('| --- | ---: | ---: | ---: | ---: | ---: |')
    const providers = Object.keys(b.byProvider).filter((p) => a.byProvider[p]).sort()
    for (const prov of providers) {
      const x = a.byProvider[prov]
      const y = b.byProvider[prov]
      const named = [points(x.mentioned, x.answers), points(y.mentioned, y.answers)]
      const cited = [points(x.cited, x.answers), points(y.cited, y.answers)]
      const tag = (pair) => (Math.abs(pair[1] - pair[0]) < NOISE_POINTS ? ' (noise)' : '')
      L.push(`| ${surfaceLabel(prov)} | ${x.answers} → ${y.answers} | ${fmtPts(named[0])} → ${fmtPts(named[1])} | ${fmtDelta(...named)}${tag(named)} | ${fmtPts(cited[0])} → ${fmtPts(cited[1])} | ${fmtDelta(...cited)}${tag(cited)} |`)
    }
    if (!providers.length) L.push('| no surface in both readings | | | | | |')
    L.push('')
    L.push('### Brands whose share of answers moved most')
    L.push('')
    L.push('| Brand | Named | Δ | Cited | Δ |')
    L.push('| --- | ---: | ---: | ---: | ---: |')
    const ids = [...new Set([...Object.keys(a.brandShare), ...Object.keys(b.brandShare), 'formy'])]
    const moved = ids
      .map((id) => ({
        id,
        named: [points(a.brandShare[id] || 0, a.answers), points(b.brandShare[id] || 0, b.answers)],
        cited: [points(a.citationShare[id] || 0, a.answers), points(b.citationShare[id] || 0, b.answers)],
      }))
      .sort((p, q) => (q.id === 'formy') - (p.id === 'formy') || Math.abs(q.named[1] - q.named[0]) - Math.abs(p.named[1] - p.named[0]) || p.id.localeCompare(q.id))
      .slice(0, 11)
    for (const m of moved) L.push(`| ${m.id === 'formy' ? '**Formy**' : name[m.id] || m.id} | ${fmtPts(m.named[0])} → ${fmtPts(m.named[1])} | ${fmtDelta(...m.named)} | ${fmtPts(m.cited[0])} → ${fmtPts(m.cited[1])} | ${fmtDelta(...m.cited)} |`)
    L.push('')
    const namedOn = (sum, id) => Object.values(sum.byPrompt[id]?.providers || {}).some((c) => c.mentioned > 0)
    const promptIds = Object.keys(b.byPrompt).filter((id) => a.byPrompt[id]).sort()
    const lost = promptIds.filter((id) => namedOn(a, id) && !namedOn(b, id))
    const gained = promptIds.filter((id) => !namedOn(a, id) && namedOn(b, id))
    const newGaps = Object.keys(b.citationGaps).filter((id) => a.byPrompt[id] && !a.citationGaps[id]).sort()
    const pageOf = (id) => (promptsDoc?.prompts || []).find((p) => p.id === id)?.page
    const line = (id, sum) => `- \`${id}\` (${sum.byPrompt[id]?.cluster || sum.citationGaps[id]?.cluster})${pageOf(id) ? `, Formy page: ${pageOf(id)}` : ''} — rivals named: ${top(sum.byPrompt[id]?.rivals || {}, 4).map(([r]) => name[r] || r).join(', ') || 'none'}`
    L.push(`### Prompts where no surface names Formy any more (${lost.length})`)
    L.push('')
    L.push(lost.length ? lost.map((id) => line(id, b)).join('\n') : 'None.')
    L.push('')
    L.push(`### Prompts where a surface now names Formy (${gained.length})`)
    L.push('')
    L.push(gained.length ? gained.map((id) => line(id, b)).join('\n') : 'None.')
    L.push('')
    L.push(`### New citation gaps: rivals' pages cited where they were not before (${newGaps.length})`)
    L.push('')
    if (!newGaps.length) L.push('None.')
    for (const id of newGaps) {
      L.push(line(id, b))
      for (const [u, n] of top(b.citationGaps[id].urls, 3)) L.push(`  - ${readableUrl(u)} — ${n}`)
    }
    L.push('')
  }
  return L.join('\n')
}

// "Same as he-kb-01." points a translated prompt at its twin's truth.
export function truthOf(promptsDoc, id, seen = new Set()) {
  const p = (promptsDoc?.prompts || []).find((x) => x.id === id)
  const same = /^Same as ([\w-]+)\.$/.exec(p?.truth || '')
  if (same && !seen.has(same[1])) return truthOf(promptsDoc, same[1], seen.add(id))
  return p?.truth || null
}

function renderKnowledge(doc, promptsDoc) {
  const ok = doc.runs.filter((r) => r.ok)
  const providers = [...new Set(ok.map((r) => r.provider))].sort()
  const L = []
  const tally = (runs) => {
    const t = { answers: runs.length, graded: 0, cited: 0, retrieved: 0, ...Object.fromEntries(GRADES.map((g) => [g, 0])) }
    for (const r of runs) {
      if (GRADES.includes(r.grade)) { t.graded++; t[r.grade]++ }
      if (r.extract.formy.cited) t.cited++
      if (r.extract.formy.retrieved) t.retrieved++
    }
    return t
  }
  L.push('### Formy by surface')
  L.push('')
  L.push('Every prompt here names Formy, so "names Formy" is meaningless. What counts is whether the answer is right about Formy, graded by hand against each prompt\'s `truth`, and whether it cites formy.co.il.')
  L.push('')
  L.push('| Surface | Answers | Graded | Correct | Partial | Wrong | No answer | Cites formy.co.il | formy.co.il retrieved |')
  L.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |')
  for (const p of providers) {
    const t = tally(ok.filter((r) => r.provider === p))
    L.push(`| ${surfaceLabel(p)} | ${t.answers} | ${t.graded} | ${t.correct} | ${t.partial} | ${t.wrong} | ${t['no-answer']} | ${t.cited} (${pct(t.cited, t.answers)}) | ${t.retrieved} |`)
  }
  L.push('')
  L.push('### Prompt by prompt')
  L.push('')
  L.push('Cells: correct / graded, then "c" when at least one answer cited formy.co.il; "?" means not graded yet.')
  L.push('')
  L.push(`| Prompt | Page | ${providers.map(surfaceLabel).join(' | ')} |`)
  L.push(`| --- | --- | ${providers.map(() => '---').join(' | ')} |`)
  const prompts = new Map((promptsDoc?.prompts || []).map((p) => [p.id, p]))
  const order = [...prompts.keys()]
  const ids = [...new Set(ok.map((r) => r.prompt_id))].sort((a, b) => (order.indexOf(a) - order.indexOf(b)) || a.localeCompare(b))
  for (const id of ids) {
    const runs = ok.filter((r) => r.prompt_id === id)
    const cells = providers.map((prov) => {
      const t = tally(runs.filter((r) => r.provider === prov))
      if (!t.answers) return '—'
      return `${t.graded ? `${t.correct}/${t.graded}` : '?'}${t.graded < t.answers && t.graded ? '+?' : ''}${t.cited ? ' c' : ''}`
    })
    L.push(`| \`${id}\` ${runs[0].prompt.replace(/\|/g, '\\|')} | ${prompts.get(id)?.page || '—'} | ${cells.join(' | ')} |`)
  }
  L.push('')
  const formyUrls = {}
  for (const r of ok) for (const u of r.extract.formy.cited_urls) formyUrls[u] = (formyUrls[u] || 0) + 1
  L.push('### Formy URLs cited')
  L.push('')
  const urls = top(formyUrls, 50)
  if (!urls.length) L.push('None.')
  for (const [u, n] of urls) L.push(`- ${u} — ${n}`)
  L.push('')
  const misses = ok.filter((r) => ['wrong', 'partial', 'no-answer'].includes(r.grade) && r.grade_note)
  L.push(`### What the assistants got wrong or left out (${misses.length} graded notes)`)
  L.push('')
  if (!misses.length) L.push('None recorded.')
  for (const r of misses.sort((a, b) => a.prompt_id.localeCompare(b.prompt_id) || a.provider.localeCompare(b.provider) || (a.run_index - b.run_index))) {
    L.push(`- \`${r.prompt_id}\` ${surfaceLabel(r.provider)} #${r.run_index} — **${r.grade}**: ${r.grade_note.replace(/\s+/g, ' ')}`)
  }
  L.push('')
  L.push('### What a correct answer says')
  L.push('')
  for (const id of ids) L.push(`- \`${id}\`: ${truthOf(promptsDoc, id) || 'no truth recorded'}`)
  L.push('')
  return L
}

export function gradeTemplate(doc, promptsDoc) {
  return {
    schema: `${SCHEMA}#grades`,
    date: doc.date,
    instructions: 'Grade each answer against `truth`: correct, partial, wrong or no-answer (README, "Grading the knowledge panel"). Put what the answer got wrong or left out in `note`. Leave `grade` empty to skip. Import with --grade FILE.',
    grades: doc.runs.filter((r) => r.ok && panelOf(r) === 'knowledge').map((r) => ({
      provider: r.provider, prompt_id: r.prompt_id, run_index: r.run_index, prompt: r.prompt, truth: truthOf(promptsDoc, r.prompt_id),
      answer_text: r.answer_text, cited_urls: r.extract?.formy?.cited_urls || [], grade: r.grade || '', note: r.grade_note || '',
    })),
  }
}

export function applyGrades(doc, grades) {
  const runs = new Map(doc.runs.filter((r) => r.ok).map((r) => [jobKey(r.provider, r.prompt_id, r.run_index), r]))
  const missing = []
  let applied = 0
  for (const g of grades || []) {
    if (!g.grade) continue
    if (!GRADES.includes(g.grade)) throw new Error(`Unknown grade "${g.grade}" for ${g.provider} ${g.prompt_id}#${g.run_index}; use ${GRADES.join(', ')}`)
    const r = runs.get(jobKey(g.provider, g.prompt_id, g.run_index || 1))
    if (!r) { missing.push(`${g.provider} ${g.prompt_id}#${g.run_index || 1}`); continue }
    r.grade = g.grade
    if (g.note && String(g.note).trim()) r.grade_note = String(g.note).trim()
    else delete r.grade_note
    applied++
  }
  return { applied, missing }
}

// ---------------------------------------------------------------- run

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!arg.startsWith('--')) continue
    const key = arg.slice(2)
    const next = argv[i + 1]
    if (next === undefined || next.startsWith('--')) out[key] = true
    else { out[key] = next; i++ }
  }
  return out
}

export function selectPrompts(promptsDoc, filter, panelFilter) {
  let active = promptsDoc.prompts.filter((p) => !p.retired)
  if (panelFilter) {
    const panels = String(panelFilter).split(',').map((s) => s.trim())
    const unknownPanels = panels.filter((p) => !PANELS.includes(p))
    if (unknownPanels.length) throw new Error(`Unknown panels: ${unknownPanels.join(', ')} (known: ${PANELS.join(', ')})`)
    active = active.filter((p) => panels.includes(panelOf(p)))
  }
  if (!filter) return active
  const ids = String(filter).split(',').map((s) => s.trim())
  const unknown = ids.filter((id) => !active.some((p) => p.id === id))
  if (unknown.length) throw new Error(`Unknown or retired prompt ids${panelFilter ? ' (or outside --panel)' : ''}: ${unknown.join(', ')}`)
  return active.filter((p) => ids.includes(p.id))
}

export function estimate(providerIds, promptCount, repeats, pending = null) {
  const rows = providerIds.map((id) => {
    const model = PROVIDERS[id].model()
    const t = TYPICAL[id]
    const per = costUsd(model, { input_tokens: t.in, output_tokens: t.out, searches: t.searches })
    const calls = pending && pending.some((j) => j.id === id) ? pending.filter((j) => j.id === id).length : (pending ? 0 : promptCount * repeats)
    return { id, model, calls, perAnswer: per, total: per === null ? null : per * calls }
  })
  return { rows, total: rows.reduce((a, r) => a + (r.total || 0), 0), unknown: rows.some((r) => r.total === null) }
}

async function pool(items, size, fn) {
  let next = 0
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (next < items.length) {
      const i = next++
      await fn(items[i])
    }
  }))
}

export function redact(message, secrets) {
  let out = message
  for (const s of secrets) if (s && s.length > 8) out = out.split(s).join('…')
  return out.replace(/\b(sk-[A-Za-z0-9_-]{6})[A-Za-z0-9_*-]+/g, '$1…').replace(/\b(AIza[A-Za-z0-9_-]{4})[A-Za-z0-9_-]+/g, '$1…').replace(/\b(pplx-[A-Za-z0-9]{4})[A-Za-z0-9]+/g, '$1…')
}

function makeRecord(base, brands) {
  return { ...base, extract: base.ok ? extract(brands, base) : null }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const outDir = path.resolve(args['out-dir'] || DEFAULT_OUT)
  const promptsDoc = readJson(path.join(outDir, 'prompts.json'))
  const brandsDoc = readJson(path.join(outDir, 'brands.json'))
  const brands = compileBrands(brandsDoc)
  const date = args.date || today()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('--date must be YYYY-MM-DD')
  const datedFile = path.join(outDir, `${date}.json`)

  if (args.rescore) {
    const file = path.resolve(String(args.rescore))
    const doc = readJson(file)
    doc.brands_version = brandsDoc.version
    doc.runs = doc.runs.map((r) => makeRecord(r, brands))
    save(file, doc, brands, promptsDoc)
    console.log(`rescored ${doc.runs.length} records → ${path.relative(process.cwd(), file)} (+ .md)`)
    return
  }

  if (args.compare) {
    const beforeFile = path.resolve(String(args.compare))
    const afterFile = typeof args.to === 'string' ? path.resolve(args.to) : datedFile
    for (const f of [beforeFile, afterFile]) if (!existsSync(f)) throw new Error(`No reading at ${f}`)
    console.log(compareReadings(readJson(beforeFile), readJson(afterFile), brands, promptsDoc))
    return
  }

  if (args['grade-template']) {
    const file = typeof args['grade-template'] === 'string' ? path.resolve(args['grade-template']) : datedFile
    if (!existsSync(file)) throw new Error(`No reading at ${file}`)
    console.log(JSON.stringify(gradeTemplate(readJson(file), promptsDoc), null, 2))
    return
  }

  if (args.grade) {
    const graded = readJson(path.resolve(String(args.grade)))
    const file = path.join(outDir, `${args.date || graded.date || date}.json`)
    if (!existsSync(file)) throw new Error(`No reading at ${file}`)
    const doc = readJson(file)
    const { applied, missing } = applyGrades(doc, graded.grades)
    if (missing.length) throw new Error(`No answer in ${path.basename(file)} for: ${missing.join(', ')}`)
    save(file, doc, brands, promptsDoc)
    console.log(`graded ${applied} answers → ${path.relative(process.cwd(), file)} (+ .md)`)
    return
  }

  if (args['manual-template']) {
    const surfaces = String(args.providers || 'chatgpt-web,perplexity-web').split(',').map((s) => s.trim())
    const bad = surfaces.filter((s) => !MANUAL_SURFACES[s])
    if (bad.length) throw new Error(`Unknown manual surfaces: ${bad.join(', ')} (known: ${Object.keys(MANUAL_SURFACES).join(', ')})`)
    const records = []
    const repeats = Number(args.repeats || 1)
    for (const s of surfaces) for (const p of selectPrompts(promptsDoc, args.prompts, args.panel)) for (let i = 1; i <= repeats; i++) {
      records.push({ provider: s, prompt_id: p.id, run_index: i, prompt: p.text, captured_at: '', answer_text: '', citations: [], notes: '' })
    }
    console.log(JSON.stringify({ schema: `${SCHEMA}#manual-capture`, date, instructions: 'See docs/seo/growth-2026-10/geo/README.md, "Manual protocol". Paste each answer verbatim into answer_text and every source link into citations. Leave answer_text empty for prompts you did not ask.', records }, null, 2))
    return
  }

  if (args.import) {
    const capture = readJson(path.resolve(String(args.import)))
    const doc = loadDated(path.join(outDir, `${args.date || capture.date || date}.json`), args.date || capture.date || date, promptsDoc, brandsDoc)
    const file = path.join(outDir, `${doc.date}.json`)
    const byId = Object.fromEntries(promptsDoc.prompts.map((p) => [p.id, p]))
    let added = 0
    for (const rec of capture.records || []) {
      if (!rec.answer_text || !rec.answer_text.trim()) continue
      const p = byId[rec.prompt_id]
      if (!p) throw new Error(`Unknown prompt id in capture: ${rec.prompt_id}`)
      if (!MANUAL_SURFACES[rec.provider]) throw new Error(`Unknown manual surface: ${rec.provider}`)
      doc.runs.push(makeRecord({
        provider: rec.provider, surface: 'manual', model: null, prompt_id: p.id, lang: p.lang, panel: panelOf(p), cluster: p.cluster, intent: p.intent, prompt: p.text,
        run_index: rec.run_index || 1, asked_at: rec.captured_at || null, ok: true, answer_text: rec.answer_text,
        citations: rec.citations || [], sources: [], search_queries: [], usage: null, cost_usd_est: null, notes: rec.notes || undefined,
      }, brands))
      added++
    }
    save(file, doc, brands, promptsDoc)
    console.log(`imported ${added} manual answers → ${path.relative(process.cwd(), file)} (+ .md)`)
    return
  }

  const keys = loadKeys()
  const requested = args.providers ? String(args.providers).split(',').map((s) => s.trim()) : Object.keys(PROVIDERS)
  const unknown = requested.filter((p) => !PROVIDERS[p])
  if (unknown.length) throw new Error(`Unknown API providers: ${unknown.join(', ')} (known: ${Object.keys(PROVIDERS).join(', ')})`)
  const prompts = selectPrompts(promptsDoc, args.prompts, args.panel)
  const repeats = Math.max(1, Number(args.repeats || 1))
  const active = requested.filter((p) => keys[p])
  const existing = existsSync(datedFile) ? readJson(datedFile) : null
  const answered = new Set((existing?.runs || []).filter((r) => r.ok).map((r) => jobKey(r.provider, r.prompt_id, r.run_index)))
  const jobs = []
  for (const id of active) for (const p of prompts) for (let i = 1; i <= repeats; i++) if (!answered.has(jobKey(id, p.id, i))) jobs.push({ id, p, i })
  const est = estimate(active.length ? active : requested, prompts.length, repeats, active.length ? jobs : null)

  if (args['dry-run'] || !args.run) {
    console.log(`plan: ${prompts.length} prompts × ${repeats} repeat(s), location ${LOCATION.country}, output ${datedFile} (+ .md)`)
    if (answered.size) console.log(`  ${answered.size} answers already in that file are kept; ${jobs.length} still to ask`)
    for (const id of requested) {
      const auth = keys[id] === 'vertex' ? 'Vertex AI via gcloud' : keys[id] ? `${PROVIDERS[id].keyEnv} found` : `no ${PROVIDERS[id].keyEnv} — skipped`
      const row = est.rows.find((r) => r.id === id)
      console.log(`  ${id.padEnd(10)} ${PROVIDERS[id].model().padEnd(20)} ${auth}${row?.perAnswer != null ? `; ~$${row.perAnswer.toFixed(3)}/answer` : ''}`)
    }
    console.log(`estimated cost for providers with keys${active.length ? '' : ' (none found; showing all)'}: ~$${est.total.toFixed(2)}${est.unknown ? ' + unknown' : ''} (list prices 2026-10-10; typical usage)`)
    for (const p of prompts.slice(0, 5)) console.log(`  ${p.id}: ${p.text}`)
    if (prompts.length > 5) console.log(`  … ${prompts.length - 5} more`)
    if (!args.run) console.log('dry run only: add --run to call the APIs')
    return
  }

  if (!active.length) {
    console.error('No provider has a key. Add keys (see --help header) or use the manual protocol: --manual-template, then --import.')
    process.exit(2)
  }
  const maxUsd = Number(args['max-usd'] || 10)
  if (est.unknown && !args['allow-unpriced']) throw new Error(`No list price for ${est.rows.filter((r) => r.total === null).map((r) => r.model).join(', ')}: add it to PRICES or pass --allow-unpriced`)
  if (est.total > maxUsd) throw new Error(`Estimated $${est.total.toFixed(2)} exceeds --max-usd ${maxUsd}`)
  if (!jobs.length) {
    console.log(`nothing to ask: every selected answer is already in ${datedFile}`)
    return
  }

  const doc = loadDated(datedFile, date, promptsDoc, brandsDoc)
  const concurrency = Math.max(1, Number(args.concurrency || 2))
  let done = 0
  await Promise.all(active.map((id) => pool(jobs.filter((j) => j.id === id), concurrency, async ({ p, i }) => {
    const model = PROVIDERS[id].model()
    const base = { provider: id, surface: 'api', model, prompt_id: p.id, lang: p.lang, panel: panelOf(p), cluster: p.cluster, intent: p.intent, prompt: p.text, run_index: i, asked_at: new Date().toISOString() }
    let rec
    try {
      const r = await PROVIDERS[id].ask(p.text, keys[id], model)
      const cost = costUsd(model, r.usage)
      // A cut-off answer loses its closing recommendations, so it is kept for the record but not scored.
      rec = r.finish === 'complete'
        ? makeRecord({ ...base, ok: true, ...r, model: r.model || model, cost_usd_est: cost }, brands)
        : { ...base, ok: false, ...r, model: r.model || model, cost_usd_est: cost, error: `truncated answer (${r.finish})`, extract: null }
    } catch (err) {
      rec = { ...base, ok: false, error: redact(String(err.message || err), Object.values(keys)).slice(0, 400), extract: null }
    }
    if (rec.ok) doc.runs = doc.runs.filter((x) => x.ok || jobKey(x.provider, x.prompt_id, x.run_index) !== jobKey(id, p.id, i))
    doc.runs.push(rec)
    save(datedFile, doc, brands, promptsDoc)
    done++
    const f = rec.extract?.formy
    console.log(`[${done}/${jobs.length}] ${id} ${p.id}#${i} ${rec.ok ? `formy=${f.mentioned ? `#${f.rank}` : 'no'}${f.cited ? ' cited' : ''} brands=${f.brands_named}` : `ERROR ${rec.error.slice(0, 120)}`}`)
  })))
  const s = summarize(doc)
  console.log(`saved ${path.relative(process.cwd(), datedFile)}: ${s.answers} answers, ${s.errors} errors`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main().catch((err) => {
    console.error(err.message || err)
    process.exit(1)
  })
}
