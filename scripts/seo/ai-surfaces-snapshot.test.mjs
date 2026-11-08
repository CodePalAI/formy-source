// node --test scripts/seo/ai-surfaces-snapshot.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  CAPABILITY_CLUSTERS, aiShare, answerShare, clusterBaseline, compare, monthlyShare, pagesByPath, parseCsv, pathOf, readGenAiExport, totals, windowName,
} from './ai-surfaces-snapshot.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SCRIPT = path.join(HERE, 'ai-surfaces-snapshot.mjs')
const GEO = JSON.parse(readFileSync(path.join(HERE, '..', '..', 'docs', 'seo', 'growth-2026-10', 'geo', 'prompts.json'), 'utf8'))

function exportDir(files) {
  const dir = mkdtempSync(path.join(tmpdir(), 'gsc-ai-'))
  for (const [name, body] of Object.entries(files)) writeFileSync(path.join(dir, name), body)
  return dir
}

const EXPORT = {
  'Chart.csv': '\uFEFFDate,Impressions\r\n2026-10-02,10\r\n2026-10-01,5\r\n2026-10-03,"1,005"\r\n',
  'Pages.csv': 'Top pages,Impressions\nhttps://formy.co.il/,700\n"https://formy.co.il/blog/a,b",300\nhttps://formy.co.il/templates/x,20\n',
  'Countries.csv': 'Country,Impressions\nIsrael,1000\nUnited States,20\n',
  'Devices.csv': 'Device,Impressions\nMobile,600\nDesktop,420',
  'Filters.csv': 'Filter,Value\nSearch type,Web (text-based)\nDate,Last 28 days',
}

test('parses the Search Console CSV export: BOM, CRLF, quoted commas and thousands separators', () => {
  assert.deepEqual(parseCsv('a,b\r\n"x, y","1,005"\n'), [['a', 'b'], ['x, y', '1,005']])
  const e = readGenAiExport(exportDir(EXPORT))
  assert.deepEqual(e.window, { start: '2026-10-01', end: '2026-10-03', days: 3 })
  assert.equal(e.impressions, 1020)
  assert.equal(e.search_type, 'Web (text-based)')
  assert.equal(e.pages[1].url, 'https://formy.co.il/blog/a,b')
  assert.deepEqual(e.devices.map((d) => d.device), ['Mobile', 'Desktop'])
  assert.equal(windowName(e), 'last_28d')
  assert.equal(windowName({ ...e, date_label: 'Last 16 months' }), 'last_16m')
  assert.equal(windowName({ ...e, date_label: 'Custom' }), '2026-10-01_2026-10-03')
  assert.throws(() => readGenAiExport(exportDir({ 'Pages.csv': 'x' })), /no Chart\.csv/)
})

test('AI share is AI impressions over web impressions on the same days, and mismatched pages are not shares', () => {
  const ai = readGenAiExport(exportDir(EXPORT))
  const search = {
    daily: [{ date: '2026-10-01', impressions: 100 }, { date: '2026-10-02', impressions: 100 }, { date: '2026-10-03', impressions: 8000 }, { date: '2026-10-04', impressions: 999 }],
    pages: [
      { path: '/', impressions: 7000, clicks: 70, position: 9.04 },
      // One page arrives as several rows when Google credits jump links to `page#fragment`.
      { path: '/blog/a,b', impressions: 200, clicks: 2, position: 4 },
      { path: '/blog/a,b', impressions: 400, clicks: 1, position: 7 },
      { path: '/templates/x', impressions: 10, clicks: 0, position: 30 },
    ],
  }
  const s = aiShare(ai, search)
  assert.equal(s.web_impressions, 8200, 'only the days the AI export covers')
  assert.equal(s.ai_share_pct, 12.4)
  assert.equal(s.ai_impressions_per_day, 340)
  assert.deepEqual(s.pages[0], { path: '/', ai_impressions: 700, web_impressions: 7000, ai_share_pct: 10, web_clicks: 70, web_position: 9 })
  assert.deepEqual(s.pages[1], { path: '/blog/a,b', ai_impressions: 300, web_impressions: 600, ai_share_pct: 50, web_clicks: 3, web_position: 6 }, 'fragment rows are summed per page')
  assert.equal(s.pages[2].attribution_mismatch, true, 'more AI than web impressions is flagged, not divided')
  assert.equal(s.pages[2].ai_share_pct, null)
  assert.deepEqual(pagesByPath(search.pages).map((p) => [p.path, p.impressions, p.rows]), [['/', 7000, 1], ['/blog/a,b', 600, 2], ['/templates/x', 10, 1]])
  assert.deepEqual(s.sections.map((x) => [x.section, x.ai_impressions, x.pages]), [['/', 700, 1], ['/blog', 300, 1], ['/templates', 20, 1]])
  assert.equal(s.sections[0].share_pct, 68.6)
  assert.deepEqual(monthlyShare(ai, search), [{ month: '2026-10', days: 3, ai_impressions: 1020, web_impressions: 8200, ai_share_pct: 12.4 }])
  assert.deepEqual(totals([{ clicks: 1, impressions: 100, position: 10 }, { clicks: 0, impressions: 300, position: 30 }]), { clicks: 1, impressions: 400, ctr_pct: 0.25, position: 25 })
  assert.equal(pathOf('https://formy.co.il/features/x/'), '/features/x')
  assert.equal(pathOf('https://example.com/x'), 'https://example.com/x')
})

test('capability clusters match capability searches and not their look-alikes', () => {
  const hit = (id, q) => CAPABILITY_CLUSTERS[id].re.test(q)
  assert.ok(hit('calculated-fields', 'טופס עם חישוב אוטומטי'))
  assert.ok(hit('calculated-fields', 'calculated field google forms'))
  assert.ok(!hit('calculated-fields', 'מחשבון נטו'), 'salary calculators belong to the tools')
  assert.ok(hit('prefill', 'קישור אישי לטופס'))
  assert.ok(hit('access-control', 'טופס עם סיסמה'))
  assert.ok(!hit('access-control', 'חידוש מרשם קבוע ללא סיסמה'))
  assert.ok(hit('barcode', 'סריקת ברקוד לטופס'))
  assert.ok(!hit('barcode', 'הדפסת ברקודים'))
  assert.ok(hit('pdf-signing', 'איך חותמים על מסמך pdf'))
  assert.ok(!hit('pdf-signing', 'כתב ערבות לשכירות pdf'), 'a template download is not PDF signing')
  assert.ok(hit('ai-assistants', 'chatgpt טפסים'))
  assert.ok(hit('signing-reminders', 'תזכורת לחתימה על מסמך'))
  assert.ok(!hit('signing-reminders', 'הודעות תזכורת לתור'))
  const clusterIds = new Set(GEO.prompts.filter((p) => p.panel === 'capability').map((p) => p.cluster))
  for (const id of clusterIds) assert.ok(CAPABILITY_CLUSTERS[id], `prompts.json cluster ${id} has a Search cluster`)

  const rows = clusterBaseline(
    [{ query: 'חתימה על pdf', clicks: 2, impressions: 100, position: 20 }, { query: 'טופס 101 pdf', clicks: 9, impressions: 900, position: 5 }],
    [{ query: 'חתימה על pdf', path: '/blog/how-to-sign-a-pdf', impressions: 80 }, { query: 'חתימה על pdf', path: '/', impressions: 20 }],
  )
  const pdf = rows.find((r) => r.id === 'pdf-signing')
  assert.deepEqual([pdf.queries, pdf.impressions, pdf.clicks, pdf.top_pages[0].path], [1, 100, 2, '/blog/how-to-sign-a-pdf'])
  assert.equal(rows.find((r) => r.id === 'prefill').impressions, 0)
})

test('answer share is summarised per panel, with knowledge grades', () => {
  const rec = (provider, panel, mentioned, grade) => ({ provider, panel, prompt_id: `${panel}-1`, prompt: 'x', cluster: 'c', ok: true, grade, extract: { brands: mentioned ? [{ id: 'formy', rank: 1 }] : [], cited_hosts: [], formy: { mentioned, rank: mentioned ? 1 : null, cited: false, cited_urls: [], retrieved: false, brands_named: mentioned ? 1 : 0 } } })
  const a = answerShare({ date: '2026-10-16', prompts_version: 2, runs: [rec('openai', undefined, true), rec('openai', 'knowledge', true, 'correct'), rec('openai', 'knowledge', true, 'wrong')] })
  assert.equal(a.panels.core.surfaces.openai.names_formy, 1)
  assert.deepEqual(a.panels.knowledge.surfaces.openai.grades, { correct: 1, partial: 0, wrong: 1, 'no-answer': 0 })
  const now = { google: { generative_ai: { share: { last_28d: { window: { days: 28 }, ai_impressions_per_day: 300, ai_share_pct: 18 } } } }, bing: { ai_performance: { total_citations: 4 } }, answer_share: { '2026-11-05': a } }
  const before = { google: { generative_ai: { share: { last_28d: { window: { days: 28 }, ai_impressions_per_day: 234.9, ai_share_pct: 15.3 } } } }, bing: { ai_performance: { total_citations: 0 } }, answer_share: { '2026-10-16': a } }
  const lines = compare(now, before).join('\n')
  assert.match(lines, /last_28d AI impressions\/day\s+234\.9 ->\s+300\s+\(\+65\.1\)/)
  assert.match(lines, /Bing AI Performance citations\s+0 ->\s+4\s+\(\+4\)/)
  assert.match(lines, /knowledge openai correct\s+50% ->\s+50%/)
})

test('CLI builds a snapshot offline from saved rows and an export', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ai-surfaces-'))
  const exp = exportDir(EXPORT)
  const raw = {
    windows: { last_28d: { start: '2026-10-01', end: '2026-10-03', days: 3, daily: [{ date: '2026-10-01', clicks: 1, impressions: 100, position: 10 }, { date: '2026-10-02', clicks: 1, impressions: 100, position: 10 }, { date: '2026-10-03', clicks: 1, impressions: 8000, position: 10 }], israel: { clicks: 3, impressions: 8000, ctr_pct: 0.04, position: 10 }, pages: [{ path: '/', clicks: 70, impressions: 7000, position: 9 }], devices: [] } },
    clusters_window: { start: '2026-10-01', end: '2026-10-03', days: 3 },
    queries: [{ query: 'טופס עם סיסמה', clicks: 0, impressions: 12, position: 40 }],
    query_pages: [{ query: 'טופס עם סיסמה', path: '/', clicks: 0, impressions: 12 }],
  }
  writeFileSync(path.join(dir, 'raw.json'), JSON.stringify(raw))
  mkdirSync(path.join(dir, 'out'))
  const out = path.join(dir, 'out', 'snap.json')
  const r = spawnSync(process.execPath, [SCRIPT, '--gsc-ai', exp, '--control', 'include', '--raw-in', path.join(dir, 'raw.json'), '--out', out], { encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stdout, /last_28d 2026-10-01\.\.2026-10-03: AI 1020 of 8200 web impressions \(12\.4%\)/)
  const snap = JSON.parse(readFileSync(out, 'utf8'))
  assert.equal(snap.schema, 'formy-ai-surfaces/v1')
  assert.equal(snap.google.generative_ai.control, 'include')
  assert.equal(snap.google.capability_clusters.clusters.find((c) => c.id === 'access-control').impressions, 12)
  assert.equal(snap.google.search_raw, undefined, 'raw rows stay out of the snapshot')
  const none = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8' })
  assert.equal(none.status, 1)
  assert.match(none.stderr, /--gsc-ai/)
})
