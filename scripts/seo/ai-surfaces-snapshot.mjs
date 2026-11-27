#!/usr/bin/env node
/**
 * AI-surfaces snapshot: how often Formy is shown in AI search features, next to
 * how often it is shown in Search at all, in one dated, comparable JSON file.
 *
 * Zero dependencies (Node >= 20). Read-only. Google's Generative AI performance
 * report has no API (the Search Console API rejects every AI search type), so its
 * numbers come from the report's own CSV export; everything else is pulled live
 * through scripts/seo/gsc-query.mjs with the same read-only key. How to take a
 * snapshot and read it: docs/seo/baseline-2026-10-ai-surfaces.md.
 *
 *   node scripts/seo/ai-surfaces-snapshot.mjs \
 *     --gsc-ai ~/Downloads/ai-28d --gsc-ai ~/Downloads/ai-3m [--gsc-ai ~/Downloads/ai-16m] \
 *     --control include --bing bing.json \
 *     --geo docs/seo/growth-2026-10/geo/2026-10-10.json --geo docs/seo/growth-2026-10/geo/2026-10-16.json \
 *     --out docs/seo/ai-surfaces/YYYY-MM-DD.json [--compare docs/seo/baseline-2026-10-ai-surfaces.json]
 *
 * Options
 *   --gsc-ai DIR       an unzipped "Performance on Search generative AI features" CSV export
 *                      (Chart.csv, Pages.csv, Countries.csv, Devices.csv, Filters.csv). Repeat for
 *                      each window; the window is read from Chart.csv's first and last date.
 *   --control VALUE    the Search generative AI control as read in Search Console
 *                      (include | exclude | inherit); recorded, never changed
 *   --bing FILE        Bing Webmaster Tools readings (JSON, entered by hand: no API key is used)
 *   --geo FILE         an answer-share reading (docs/seo/growth-2026-10/geo/YYYY-MM-DD.json); repeatable
 *   --clusters-window  start..end for the capability query clusters (default: the longest
 *                      --gsc-ai window that is at most 3 months)
 *   --out FILE         write the snapshot JSON (otherwise it is printed)
 *   --compare FILE     print the headline changes against an earlier snapshot
 *   --raw-out FILE     also save the raw Search Console rows (keep it outside the repository)
 *   --raw-in FILE      reuse saved raw rows instead of calling the API
 */
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { summarize, panelOf, PANELS, GRADES } from './geo-answer-share.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const GSC_QUERY = path.join(ROOT, 'scripts', 'seo', 'gsc-query.mjs')
export const SCHEMA = 'formy-ai-surfaces/v1'
const ORIGIN = 'https://formy.co.il'

// Query families for the capabilities the 2026-10 plan exposes. They measure
// demand that reaches Formy in Search; they assign no ownership
// (client/data/seo/keyword-map.json does). Keys match the clusters in
// docs/seo/growth-2026-10/geo/prompts.json, so Search and answer share line up.
export const CAPABILITY_CLUSTERS = {
  'calculated-fields': { page: '/features/calculated-fields', re: /שד(ה|ות) מחושב|שדה חישוב|חישוב (אוטומטי|סכום|מחיר)[^\n]*טופס|טופס[^\n]*(שמחשב|מחשב סכום|עם חישוב)|calculat(ed|ion) field|form calculat|computed field/iu },
  'item-lists': { page: '/features/repeatable-items', re: /רשימת פריטים|פריטים מרובים|שורות מרובות|הוספת (שורה|שורות|משתתף)|כמה משתתפים|repeat(able|er) (field|group|section)|line items|multiple (rows|items|participants)/iu },
  prefill: { page: '/features/prefilled-links', re: /מילוי מראש|(מולא|ממולא)[^ ]* מראש|prefill|pre-?fill|קישור אישי|לינק אישי|קישור ייחודי|personal (form )?link/iu },
  'access-control': { page: '/features/form-access-controls', re: /טופס[^\n]*סיסמ|סיסמ[^\n]*טופס|password[^\n]*form|form[^\n]*password|סגירת טופס|לסגור טופס|נעילת טופס|הגבלת (מספר )?(נרשמים|משתתפים|תשובות|מילויים)|close (a )?form|limit (responses|submissions)/iu },
  barcode: { page: '/features/barcode-scanner-field', re: /(סריקת|לסרוק|סורק|קורא) (ברקוד|qr)|ברקוד[^\n]*טופס|טופס[^\n]*ברקוד|barcode[^\n]*(form|scan)|scan[^\n]*(barcode|qr)/iu },
  'conversion-tracking': { page: '/features/conversion-tracking', re: /פיקסל|pixel|אנליטיקס|analytics|tag manager|\bgtm\b|מעקב המרות|conversion/iu },
  exports: { page: '/features/responses-and-exports', re: /(ייצוא|יצוא|לייצא|להוריד|הורדת) (את )?(ה)?(תשובות|תגובות|נתונים)|תשובות (ל|ב)אקסל|(טופס|טפסים) (ל|ב)אקסל|export (responses|to excel|to csv)|pdf (של|לכל) תשובה/iu },
  'ai-editor': { page: '/features/ai-form-assistant', re: /עוזר (ai|בינה)|ai assistant|צ['׳]?אט (ל|ב)?(עריכת )?טופס|עריכת טופס (עם |ב)(ai|בינה)/iu },
  'ai-assistants': { page: '/features/ai-assistants', re: /chat ?gpt|צ['׳]?אט ?ג['׳]?י ?פי ?טי|claude|קלוד|\bmcp\b|model context protocol/iu },
  'google-drive': { page: '/features/google-drive-integration', re: /דרייב|google drive|gdrive/iu },
  'signing-evidence': { page: '/features/digital-signature', re: /audit trail|אודיט|יומן ביקורת|תיעוד (ה)?חתימ|תעודת השלמה|אימות חתימה (דיגיטלית|אלקטרונית)|completion certificate|signature verification|verify (a |an )?(e-?)?signature/iu },
  'pdf-signing': { page: '/blog/how-to-sign-a-pdf', re: /(חתימ|לחתום|חותמ|\bsign)[^\n]*pdf|pdf[^\n]*(חתימ|לחתום|חותמ|\bsign)/iu },
  'bulk-send': { page: '/features/send-for-signature', re: /שליחה (מרוכזת|המונית)|שליחה לרבים|(לשלוח|שליחת) (מסמך|מסמכים|טופס|טפסים)( לחתימה)? (לכמה|להרבה|לרבים|לקבוצה)|bulk send|mass send|send to multiple/iu },
  'signing-reminders': { page: '/features/digital-signature', re: /תזכור[^\n]*(חתימ|לחתום|חותמ)|(חתימ|לחתום)[^\n]*תזכור|remind[^\n]*sign|\bsign[^\n]*remind/iu },
  api: { page: '/features/webhooks', re: /\bapi\b|webhook|וובהוק|ווב הוק/iu },
  'document-library': { page: null, re: /החלפת (שם|טקסט) (ב|בכל)|ספריית (טפסים|מסמכים)|find and replace/iu },
}

// ---------------------------------------------------------------- CSV export

export function parseCsv(text) {
  const rows = []
  let row = []
  let cell = ''
  let quoted = false
  const s = String(text).replace(/^\uFEFF/, '')
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (quoted) {
      if (ch === '"' && s[i + 1] === '"') { cell += '"'; i++ }
      else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows.filter((r) => r.some((c) => c !== ''))
}

const num = (v) => {
  const n = Number(String(v ?? '').replace(/[,%\s]/g, ''))
  return Number.isFinite(n) ? n : 0
}

const readCsv = (dir, name) => {
  const file = path.join(dir, name)
  return existsSync(file) ? parseCsv(readFileSync(file, 'utf8')).slice(1) : []
}

export function readGenAiExport(dir) {
  if (!existsSync(path.join(dir, 'Chart.csv'))) throw new Error(`${dir} has no Chart.csv: pass the unzipped Search Console export`)
  const daily = readCsv(dir, 'Chart.csv').map(([date, impressions]) => ({ date, impressions: num(impressions) })).sort((a, b) => a.date.localeCompare(b.date))
  if (!daily.length) throw new Error(`${dir}/Chart.csv has no rows`)
  const filters = Object.fromEntries(readCsv(dir, 'Filters.csv').map(([k, v]) => [k, v]))
  const pairs = (name) => readCsv(dir, name).map(([key, impressions]) => ({ key, impressions: num(impressions) })).sort((a, b) => b.impressions - a.impressions)
  return {
    window: { start: daily[0].date, end: daily[daily.length - 1].date, days: daily.length },
    search_type: filters['Search type'] || null,
    date_label: filters.Date || null,
    impressions: daily.reduce((s, d) => s + d.impressions, 0),
    daily,
    pages: pairs('Pages.csv').map(({ key, impressions }) => ({ url: key, impressions })),
    countries: pairs('Countries.csv').map(({ key, impressions }) => ({ country: key, impressions })),
    devices: pairs('Devices.csv').map(({ key, impressions }) => ({ device: key, impressions })),
  }
}

// ---------------------------------------------------------------- Search Console

export const pathOf = (url) => {
  try {
    const u = new URL(url)
    return u.origin === ORIGIN ? (u.pathname.replace(/\/+$/, '') || '/') : url
  } catch { return url }
}

function gsc(args) {
  const res = spawnSync(process.execPath, [GSC_QUERY, ...args, '--json'], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  if (res.status !== 0) throw new Error(`gsc-query ${args.join(' ')} failed: ${(res.stderr || res.stdout).trim().slice(0, 300)}`)
  return JSON.parse(res.stdout)
}

export function collectSearch({ windows, clustersWindow }) {
  const out = { windows: {}, clusters_window: clustersWindow }
  for (const [name, w] of Object.entries(windows)) {
    const base = ['--start', w.start, '--end', w.end]
    const daily = gsc([...base, '--dims', 'date']).rows.map((r) => ({ date: r.key, clicks: r.clicks, impressions: r.impressions, position: r.position }))
    const israel = gsc([...base, '--dims', 'date', '--country', 'isr']).rows
    const pages = gsc([...base, '--dims', 'page']).rows.map((r) => ({ path: pathOf(r.key), clicks: r.clicks, impressions: r.impressions, position: r.position }))
    const devices = gsc([...base, '--dims', 'device']).rows.map((r) => ({ device: r.key, clicks: r.clicks, impressions: r.impressions, position: r.position }))
    out.windows[name] = { ...w, daily, israel: totals(israel), pages, devices }
  }
  if (clustersWindow) {
    const base = ['--start', clustersWindow.start, '--end', clustersWindow.end]
    out.queries = gsc([...base, '--dims', 'query']).rows.map((r) => ({ query: r.key, clicks: r.clicks, impressions: r.impressions, position: r.position }))
    out.query_pages = gsc([...base, '--dims', 'query,page']).rows.map((r) => {
      const cut = r.key.lastIndexOf(' | ')
      return { query: r.key.slice(0, cut), path: pathOf(r.key.slice(cut + 3)), clicks: r.clicks, impressions: r.impressions }
    })
  }
  return out
}

const round = (n, d = 2) => Math.round(n * 10 ** d) / 10 ** d

export function totals(rows) {
  const impressions = rows.reduce((s, r) => s + r.impressions, 0)
  const clicks = rows.reduce((s, r) => s + r.clicks, 0)
  const weighted = rows.reduce((s, r) => s + r.position * r.impressions, 0)
  return { clicks, impressions, ctr_pct: impressions ? round((100 * clicks) / impressions) : 0, position: impressions ? round(weighted / impressions, 1) : null }
}

// ---------------------------------------------------------------- derive

// The Performance report credits jump-link visits to `page#fragment` URLs, so one page can
// arrive as several rows. Sum them per path before comparing with the AI report, which
// counts the page itself.
export function pagesByPath(rows) {
  const by = new Map()
  for (const r of rows) {
    const p = by.get(r.path) || { path: r.path, clicks: 0, impressions: 0, weighted: 0, rows: 0 }
    p.clicks += r.clicks
    p.impressions += r.impressions
    p.weighted += r.position * r.impressions
    p.rows++
    by.set(r.path, p)
  }
  return [...by.values()].map(({ weighted, ...p }) => ({ ...p, position: p.impressions ? round(weighted / p.impressions, 1) : null }))
}

export function aiShare(ai, search) {
  const web = new Map(search.daily.map((d) => [d.date, d.impressions]))
  const aiDays = ai.daily.filter((d) => web.has(d.date))
  const webImpressions = aiDays.reduce((s, d) => s + web.get(d.date), 0)
  const aiImpressions = aiDays.reduce((s, d) => s + d.impressions, 0)
  const pages = new Map(pagesByPath(search.pages).map((p) => [p.path, p]))
  return {
    window: ai.window,
    ai_impressions: ai.impressions,
    web_impressions: webImpressions,
    ai_share_pct: webImpressions ? round((100 * aiImpressions) / webImpressions, 1) : null,
    ai_impressions_per_day: round(ai.impressions / ai.window.days, 1),
    pages: ai.pages.slice(0, 30).map((p) => {
      const w = pages.get(pathOf(p.url))
      // The two reports credit pages differently (an AI link can point at a URL the Performance
      // report credits elsewhere), so a page can show more AI than web impressions. That is not a share.
      const mismatch = Boolean(w?.impressions) && p.impressions > w.impressions
      return {
        path: pathOf(p.url), ai_impressions: p.impressions, web_impressions: w?.impressions ?? null,
        ai_share_pct: w?.impressions && !mismatch ? round((100 * p.impressions) / w.impressions, 1) : null,
        ...(mismatch ? { attribution_mismatch: true } : {}),
        web_clicks: w?.clicks ?? null, web_position: w?.position ?? null,
      }
    }),
    ai_pages: ai.pages.length,
    sections: sectionsOf(ai.pages),
  }
}

// AI impressions by first path segment, over every page in the export: where the plan's new
// sections (/features, /help, /developers, /changelog) start to show is the point of tracking it.
export function sectionsOf(pages) {
  const total = pages.reduce((s, p) => s + p.impressions, 0)
  const by = {}
  for (const p of pages) {
    const path = pathOf(p.url)
    const key = path === '/' ? '/' : path.startsWith('/') ? `/${path.split('/')[1]}` : 'other'
    const s = (by[key] ||= { section: key, pages: 0, ai_impressions: 0 })
    s.pages++
    s.ai_impressions += p.impressions
  }
  return Object.values(by).sort((a, b) => b.ai_impressions - a.ai_impressions)
    .map((s) => ({ ...s, share_pct: total ? round((100 * s.ai_impressions) / total, 1) : 0 }))
}

export function monthlyShare(ai, search) {
  const web = new Map(search.daily.map((d) => [d.date, d.impressions]))
  const months = {}
  for (const d of ai.daily) {
    if (!web.has(d.date)) continue
    const m = (months[d.date.slice(0, 7)] ||= { month: d.date.slice(0, 7), days: 0, ai_impressions: 0, web_impressions: 0 })
    m.days++
    m.ai_impressions += d.impressions
    m.web_impressions += web.get(d.date)
  }
  return Object.values(months).map((m) => ({ ...m, ai_share_pct: m.web_impressions ? round((100 * m.ai_impressions) / m.web_impressions, 1) : null }))
}

export function clusterBaseline(queries, queryPages, clusters = CAPABILITY_CLUSTERS) {
  return Object.entries(clusters).map(([id, c]) => {
    const hits = queries.filter((q) => c.re.test(q.query)).sort((a, b) => b.impressions - a.impressions)
    const pages = {}
    for (const qp of queryPages.filter((q) => c.re.test(q.query))) pages[qp.path] = (pages[qp.path] || 0) + qp.impressions
    return {
      id,
      planned_page: c.page,
      pattern: c.re.source,
      queries: hits.length,
      ...totals(hits),
      top_queries: hits.slice(0, 5).map((q) => ({ query: q.query, impressions: q.impressions, clicks: q.clicks, position: round(q.position, 1) })),
      top_pages: Object.entries(pages).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([p, impressions]) => ({ path: p, impressions })),
    }
  })
}

export function answerShare(doc) {
  const out = { date: doc.date, prompts_version: doc.prompts_version, panels: {} }
  for (const panel of PANELS) {
    const runs = doc.runs.filter((r) => panelOf(r) === panel)
    if (!runs.length) continue
    const s = summarize({ ...doc, runs })
    const surfaces = {}
    for (const [p, v] of Object.entries(s.byProvider)) {
      surfaces[p] = { answers: v.answers, names_formy: v.mentioned, named_first: v.first, cites_formy: v.cited, retrieved: v.retrieved }
      if (panel === 'knowledge') {
        const ok = runs.filter((r) => r.ok && r.provider === p)
        surfaces[p].grades = Object.fromEntries(GRADES.map((g) => [g, ok.filter((r) => r.grade === g).length]))
      }
    }
    out.panels[panel] = { answers: s.answers, prompts: Object.keys(s.byPrompt).length, surfaces }
  }
  return out
}

// ---------------------------------------------------------------- compare

export function compare(now, before) {
  const lines = []
  const delta = (label, a, b, unit = '') => {
    if (a == null || b == null) return
    const d = round(a - b, 1)
    lines.push(`${label.padEnd(44)} ${String(b).padStart(9)}${unit} -> ${String(a).padStart(9)}${unit}  (${d > 0 ? '+' : ''}${d}${unit})`)
  }
  for (const name of Object.keys(now.google?.generative_ai?.share || {})) {
    const a = now.google.generative_ai.share[name]
    const b = before.google?.generative_ai?.share?.[name]
    if (!b) continue
    if (a.window.days !== b.window.days) lines.push(`(${name}: windows differ, ${b.window.days}d vs ${a.window.days}d; per-day figures only)`)
    delta(`${name} AI impressions/day`, a.ai_impressions_per_day, b.ai_impressions_per_day)
    delta(`${name} AI share of web impressions`, a.ai_share_pct, b.ai_share_pct, '%')
  }
  const bc = (x) => x?.bing?.ai_performance?.total_citations
  delta('Bing AI Performance citations', bc(now), bc(before))
  for (const [date, rd] of Object.entries(now.answer_share || {})) {
    const prev = Object.values(before.answer_share || {})
    for (const [panel, p] of Object.entries(rd.panels)) {
      const old = prev.map((x) => x.panels?.[panel]).find(Boolean)
      if (!old) continue
      for (const [s, v] of Object.entries(p.surfaces)) {
        const o = old.surfaces[s]
        if (!o) continue
        const pct = (x) => (x.answers ? round((100 * (panel === 'knowledge' ? (x.grades?.correct ?? 0) : x.names_formy)) / x.answers, 0) : null)
        delta(`${date} ${panel} ${s} ${panel === 'knowledge' ? 'correct' : 'names Formy'}`, pct(v), pct(o), '%')
      }
    }
  }
  return lines
}

// ---------------------------------------------------------------- main

function parseArgs(argv) {
  const out = { 'gsc-ai': [], geo: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) continue
    const k = a.slice(2)
    const v = argv[i + 1] === undefined || argv[i + 1].startsWith('--') ? true : argv[++i]
    if (Array.isArray(out[k])) out[k].push(v)
    else out[k] = v
  }
  return out
}

// --raw-in/--raw-out only cache Search Console rows; they are not part of how a snapshot is defined.
export const reproduceArgs = (argv) => argv.filter((a, i) => !/^--raw-(in|out)$/.test(a) && !/^--raw-(in|out)$/.test(argv[i - 1] || ''))

// Named after the report's own date filter ("Last 28 days" -> last_28d), so months line up.
export const windowName = (e) => {
  const m = /^Last (\d+) (day|month)s?$/i.exec(e.date_label || '')
  return m ? `last_${m[1]}${m[2].toLowerCase() === 'day' ? 'd' : 'm'}` : `${e.window.start}_${e.window.end}`
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) { console.log(readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0]); return }
  if (!args['gsc-ai'].length) throw new Error('Pass at least one --gsc-ai export folder (see --help).')
  const exports = args['gsc-ai'].map((d) => readGenAiExport(path.resolve(String(d))))
  const windows = Object.fromEntries(exports.map((e) => [windowName(e), e.window]))
  const cw = args['clusters-window']
    ? Object.fromEntries(['start', 'end'].map((k, i) => [k, String(args['clusters-window']).split('..')[i]]))
    : [...exports].filter((e) => e.window.days <= 95).sort((a, b) => b.window.days - a.window.days)[0]?.window
  const search = args['raw-in'] ? JSON.parse(readFileSync(path.resolve(String(args['raw-in'])), 'utf8')) : collectSearch({ windows, clustersWindow: cw })
  if (args['raw-out']) writeFileSync(path.resolve(String(args['raw-out'])), JSON.stringify(search))

  const share = {}
  const monthly = []
  for (const e of exports) {
    const name = windowName(e)
    share[name] = aiShare(e, search.windows[name])
    if (e.window.days > 95) monthly.push(...monthlyShare(e, search.windows[name]))
  }
  const longest = [...exports].sort((a, b) => b.window.days - a.window.days)[0]
  const snapshot = {
    schema: SCHEMA,
    generated_at: new Date().toISOString(),
    reproduce: `node scripts/seo/ai-surfaces-snapshot.mjs ${reproduceArgs(process.argv.slice(2)).join(' ')}`,
    property: process.env.GSC_PROPERTY || 'sc-domain:formy.co.il',
    google: {
      generative_ai: {
        control: args.control ? String(args.control) : null,
        report: exports.map((e) => ({ window: e.window, search_type: e.search_type, date_label: e.date_label, impressions: e.impressions, pages: e.pages.length })),
        share,
        monthly,
        countries: longest.countries.slice(0, 10),
        devices: longest.devices,
        daily: longest.daily,
      },
      search: Object.fromEntries(Object.entries(search.windows).map(([name, w]) => [name, {
        window: { start: w.start, end: w.end, days: w.days }, all_countries: totals(w.daily), israel: w.israel, devices: w.devices,
        top_pages: pagesByPath(w.pages).sort((a, b) => b.impressions - a.impressions).slice(0, 25),
      }])),
      capability_clusters: search.queries ? { window: search.clusters_window, clusters: clusterBaseline(search.queries, search.query_pages) } : null,
    },
    bing: args.bing ? JSON.parse(readFileSync(path.resolve(String(args.bing)), 'utf8')) : null,
    answer_share: Object.fromEntries(args.geo.map((f) => {
      const doc = JSON.parse(readFileSync(path.resolve(String(f)), 'utf8'))
      return [doc.date, answerShare(doc)]
    })),
  }
  if (args.out) {
    const file = path.resolve(String(args.out))
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, `${JSON.stringify(snapshot, null, 2)}\n`)
    console.log(`wrote ${path.relative(process.cwd(), file)}`)
  } else if (!args.compare) console.log(JSON.stringify(snapshot, null, 2))
  for (const [name, s] of Object.entries(share)) {
    console.log(`${name} ${s.window.start}..${s.window.end}: AI ${s.ai_impressions} of ${s.web_impressions} web impressions (${s.ai_share_pct}%), ${s.ai_impressions_per_day}/day`)
  }
  if (args.compare) {
    const before = JSON.parse(readFileSync(path.resolve(String(args.compare)), 'utf8'))
    console.log(`\nvs ${path.basename(String(args.compare))}`)
    for (const l of compare(snapshot, before)) console.log(`  ${l}`)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main().catch((err) => { console.error(err.message || err); process.exit(1) })
}
