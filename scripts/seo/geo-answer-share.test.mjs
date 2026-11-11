// node --test scripts/seo/geo-answer-share.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, copyFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  applyGrades, brandForUrl, compileBrands, costUsd, estimate, extract, findMentions, gradeTemplate, normalizeUrl, panelOf, parseAnthropic, parseGemini,
  parseOpenAI, parsePerplexity, redact, renderSummary, selectPrompts, stripLinks, summarize, truthOf,
} from './geo-answer-share.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const GEO = path.join(HERE, '..', '..', 'docs', 'seo', 'growth-2026-10', 'geo')
const SCRIPT = path.join(HERE, 'geo-answer-share.mjs')
const brandsDoc = JSON.parse(readFileSync(path.join(GEO, 'brands.json'), 'utf8'))
const promptsDoc = JSON.parse(readFileSync(path.join(GEO, 'prompts.json'), 'utf8'))
const brands = compileBrands(brandsDoc)
const ids = (text) => findMentions(brands, text).map((m) => m.id)

test('prompt and brand files are well formed', () => {
  const pids = promptsDoc.prompts.map((p) => p.id)
  assert.equal(new Set(pids).size, pids.length, 'prompt ids are unique')
  assert.ok(pids.length >= 30)
  assert.ok(promptsDoc.prompts.filter((p) => p.lang === 'en').length >= 5)
  for (const p of promptsDoc.prompts) assert.ok(p.text && p.cluster && p.intent && ['he', 'en'].includes(p.lang), p.id)
  const bids = brandsDoc.brands.map((b) => b.id)
  assert.equal(new Set(bids).size, bids.length, 'brand ids are unique')
  assert.equal(brandsDoc.brands.filter((b) => b.kind === 'self').map((b) => b.id).join(), 'formy')
})

test('panels: v1 prompts stay core, new panels are complete and knowledge prompts carry a truth', () => {
  for (const p of promptsDoc.prompts) assert.ok(['core', 'capability', 'knowledge'].includes(panelOf(p)), p.id)
  assert.equal(selectPrompts(promptsDoc, null, 'core').length, 31, 'the 31 v1 buyer prompts are the core panel')
  for (const p of selectPrompts(promptsDoc, null, 'capability,knowledge')) {
    assert.ok(Array.isArray(p.capabilities), `${p.id} lists manifest ids`)
    if (!p.capabilities.length) assert.ok(p.evidence, `${p.id} says where the capability was verified`)
  }
  for (const p of selectPrompts(promptsDoc, null, 'knowledge')) {
    assert.match(p.text, /Formy/, `${p.id} names Formy`)
    assert.ok(truthOf(promptsDoc, p.id)?.length > 40, `${p.id} has a truth to grade against`)
  }
  assert.throws(() => selectPrompts(promptsDoc, null, 'nope'), /Unknown panels/)
  assert.throws(() => selectPrompts(promptsDoc, 'he-sig-01', 'knowledge'), /outside --panel/)
})

test('manifest ids named by prompts exist in the capability manifest', async () => {
  const mod = await import('../../client/data/capabilities.js')
  const known = new Set((mod.default || mod.capabilities || Object.values(mod).find(Array.isArray)).map((c) => c.id))
  for (const p of promptsDoc.prompts) for (const id of p.capabilities || []) assert.ok(known.has(id), `${p.id}: ${id}`)
})

test('finds Formy in Hebrew and Latin script, with Hebrew prefixes', () => {
  assert.deepEqual(ids('מומלץ לנסות את Formy, שהיא מערכת ישראלית'), ['formy'])
  assert.deepEqual(ids('אפשר להשתמש בפורמי לטפסים'), ['formy'])
  assert.deepEqual(ids('ב-Formy יש חתימה'), ['formy'])
  assert.deepEqual(ids('האתר formy.co.il מציע תבניות'), ['formy'])
  assert.deepEqual(ids('FORMY works in Hebrew'), ['formy'])
})

test('does not invent Formy mentions inside other words', () => {
  assert.deepEqual(ids('טפסים פורמליים ופורמים של קהילה'), [])
  assert.deepEqual(ids('Formycon and informy are unrelated'), [])
  assert.deepEqual(ids('formally speaking, keep a tally of forms'), [])
  assert.deepEqual(ids('שמרו את הקובץ ומלאו את טופסי ההרשמה'), [])
})

test('ranks brands by first appearance and counts repeats', () => {
  const m = findMentions(brands, 'הכי מוכרים הם 2SIGN ו-DocuSign. גם Formy מתאימה, ו-2SIGN זולה.')
  assert.deepEqual(m.map((x) => [x.id, x.rank]), [['2sign', 1], ['docusign', 2], ['formy', 3]])
  assert.equal(m.find((x) => x.id === '2sign').count, 2)
  assert.deepEqual(ids('גוגל פורמס או Google Forms, וגם ג\'וטפורם'), ['google-forms', 'jotform'])
  assert.deepEqual(ids('Tally and Formally are options'), ['tally', 'formally'])
})

test('citation links are not counted as the answer naming a brand', () => {
  assert.deepEqual(ids('Use GoMixApp. ([formy.co.il](https://formy.co.il/blog/x?utm_source=openai))'), ['gomixapp'])
  assert.deepEqual(ids('See https://www.formy.co.il/pricing for details'), [])
  assert.deepEqual(ids('**[Formy](https://formy.co.il/)** is Hebrew-first'), ['formy'])
  assert.deepEqual(ids('Formy (formy.co.il) and [Jotform](https://www.jotform.com/(x))'), ['formy', 'jotform'])
  assert.equal(stripLinks('a [b.co.il](https://b.co.il/) c'), 'a  c')
})

test('normalizes citation URLs and maps them to brands', () => {
  const c = normalizeUrl('https://www.formy.co.il/features/digital-signature?utm_source=chatgpt.com#x', 'Formy')
  assert.equal(c.url, 'https://www.formy.co.il/features/digital-signature')
  assert.equal(c.host, 'formy.co.il')
  assert.equal(brandForUrl(brands, c), 'formy')
  assert.equal(brandForUrl(brands, normalizeUrl('https://docs.google.com/forms/d/abc')), 'google-forms')
  assert.equal(brandForUrl(brands, normalizeUrl('https://docs.google.com/document/d/abc')), null)
  assert.equal(brandForUrl(brands, normalizeUrl('https://app.2sign.co.il/x')), '2sign')
  const g = normalizeUrl('https://vertexaisearch.cloud.google.com/grounding-api-redirect/AbC', 'formy.co.il')
  assert.equal(g.host, 'formy.co.il')
  assert.equal(normalizeUrl('not a url'), null)
  assert.equal(normalizeUrl('https://x.co.il/%E0%A4%A').host, 'x.co.il')
})

test('extract reports mention, rank, citation and retrieval separately', () => {
  const e = extract(brands, {
    answer_text: 'אפשרויות: Easydo, PowerDoc ו-Formy.',
    citations: [{ url: 'https://easydo.co.il/a' }, 'https://formy.co.il/pricing?utm_source=chatgpt.com', 'https://formy.co.il/pricing'],
    sources: [{ url: 'https://www.formy.co.il/' }, { url: 'https://expert.co.il/x' }],
  })
  assert.equal(e.formy.mentioned, true)
  assert.equal(e.formy.rank, 3)
  assert.equal(e.formy.brands_named, 3)
  assert.equal(e.formy.cited, true)
  assert.deepEqual(e.formy.cited_urls, ['https://formy.co.il/pricing'])
  assert.equal(e.formy.retrieved, true)
  assert.deepEqual(e.cited_brands.sort(), ['easydo', 'formy'])
  const none = extract(brands, { answer_text: 'Use DocuSign.', citations: [], sources: [] })
  assert.deepEqual([none.formy.mentioned, none.formy.rank, none.formy.cited, none.formy.retrieved], [false, null, false, false])
})

test('parses each provider response shape', () => {
  const o = parseOpenAI({
    model: 'gpt-5.5',
    usage: { input_tokens: 1000, output_tokens: 200 },
    output: [
      { type: 'web_search_call', action: { type: 'search', query: 'טפסים דיגיטליים', sources: [{ url: 'https://formy.co.il/' }] } },
      { type: 'message', content: [{ type: 'output_text', text: 'Formy', annotations: [{ type: 'url_citation', url: 'https://formy.co.il/', title: 'Formy' }] }] },
    ],
  })
  assert.equal(o.answer_text, 'Formy')
  assert.deepEqual(o.citations, [{ url: 'https://formy.co.il/', title: 'Formy' }])
  assert.deepEqual(o.search_queries, ['טפסים דיגיטליים'])
  assert.equal(o.usage.searches, 1)

  const p = parsePerplexity({ model: 'sonar', choices: [{ message: { content: 'x [1]' } }], citations: ['https://a.co.il/'], search_results: [{ url: 'https://a.co.il/', title: 'A' }, { url: 'https://b.co.il/' }], usage: { prompt_tokens: 10, completion_tokens: 20 } })
  assert.equal(p.citations.length, 1)
  assert.equal(p.sources.length, 2)

  const g = parseGemini({ modelVersion: 'gemini-3.8-flash', candidates: [{ content: { parts: [{ text: 'a' }, { text: 'b' }] }, groundingMetadata: { webSearchQueries: ['q1', 'q2'], groundingChunks: [{ web: { uri: 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/x', title: 'formy.co.il' } }] } }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 6, thoughtsTokenCount: 4 } })
  assert.equal(g.answer_text, 'ab')
  assert.equal(g.usage.searches, 2)
  assert.equal(g.usage.output_tokens, 10)

  const a = parseAnthropic({ model: 'claude-sonnet-5-5', content: [
    { type: 'server_tool_use', name: 'web_search', input: { query: 'q' } },
    { type: 'web_search_tool_result', content: [{ type: 'web_search_result', url: 'https://x.co.il/', title: 'X' }] },
    { type: 'text', text: 'Formy ', citations: [{ type: 'web_search_result_location', url: 'https://formy.co.il/', title: 'F' }] },
    { type: 'text', text: 'works.' },
  ], usage: { input_tokens: 1, output_tokens: 2, server_tool_use: { web_search_requests: 1 } } })
  assert.equal(a.answer_text, 'Formy works.')
  assert.equal(a.citations[0].url, 'https://formy.co.il/')
  assert.equal(a.sources[0].url, 'https://x.co.il/')
})

test('flags cut-off answers', () => {
  assert.equal(parseAnthropic({ content: [{ type: 'text', text: 'x' }], stop_reason: 'max_tokens' }).finish, 'incomplete:max_tokens')
  assert.equal(parseAnthropic({ content: [{ type: 'text', text: 'x' }], stop_reason: 'end_turn' }).finish, 'complete')
  assert.equal(parseOpenAI({ status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [] }).finish, 'incomplete:max_output_tokens')
  assert.equal(parseOpenAI({ status: 'completed', output: [] }).finish, 'complete')
  assert.equal(parseGemini({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [] } }] }).finish, 'incomplete:MAX_TOKENS')
  assert.equal(parsePerplexity({ choices: [{ finish_reason: 'length', message: { content: 'x' } }] }).finish, 'incomplete:length')
})

test('estimate counts only pending answers and exposes unpriced models', () => {
  const e = estimate(['perplexity'], 31, 3, [{ id: 'perplexity' }, { id: 'perplexity' }])
  assert.equal(e.rows[0].calls, 2)
  assert.equal(estimate(['perplexity'], 31, 3).rows[0].calls, 93)
  process.env.GEO_PERPLEXITY_MODEL = 'sonar-unpriced-test'
  try { assert.equal(estimate(['perplexity'], 1, 1).unknown, true) } finally { delete process.env.GEO_PERPLEXITY_MODEL }
})

test('cost estimate and secret redaction', () => {
  assert.equal(costUsd('sonar', { input_tokens: 1e6, output_tokens: 0, searches: 1 }), 1.005)
  assert.equal(costUsd('unknown-model', { input_tokens: 1 }), null)
  const msg = redact('Incorrect API key provided: sk-proj-abcdefghijklmnop and mysecretvalue123', ['mysecretvalue123'])
  assert.ok(!msg.includes('mysecretvalue123'))
  assert.ok(!msg.includes('ghijklmnop'))
})

test('summary counts shares and lists gaps', () => {
  const rec = (provider, prompt_id, text) => ({ provider, surface: 'manual', prompt_id, prompt: prompt_id, cluster: 'signature', lang: 'he', ok: true, extract: extract(brands, { answer_text: text, citations: [] }) })
  const doc = { date: '2026-10-10', prompts_version: 1, brands_version: 1, method: 'test', runs: [
    rec('chatgpt-web', 'he-sig-01', 'Formy, 2SIGN'),
    rec('perplexity-web', 'he-sig-01', '2SIGN'),
    rec('chatgpt-web', 'he-sig-02', 'Easydo'),
    { provider: 'chatgpt-web', prompt_id: 'he-sig-02', ok: false, error: 'x' },
  ] }
  const s = summarize(doc)
  assert.equal(s.answers, 3)
  assert.equal(s.errors, 1)
  assert.equal(s.byProvider['chatgpt-web'].mentioned, 1)
  assert.equal(s.brandShare['2sign'], 2)
  const md = renderSummary(doc, brands, promptsDoc)
  assert.match(md, /Gaps: prompts where no surface named Formy \(1 of 2\)/)
  assert.match(md, /`he-sig-02` \(signature\) — Easydo 1/)
  assert.doesNotMatch(md, /Core panel/, 'a reading with only v1 prompts renders exactly as before')
})

test('a reading with several panels is summarised per panel, and knowledge answers by grade', () => {
  const rec = (provider, prompt_id, panel, text, extra = {}) => ({
    provider, surface: 'api', prompt_id, prompt: prompt_id, cluster: 'x', lang: 'he', panel, run_index: 1, ok: true,
    answer_text: text, ...extra, extract: extract(brands, { answer_text: text, citations: extra.citations || [] }),
  })
  const doc = { date: '2026-10-16', prompts_version: 2, brands_version: 1, method: 'test', runs: [
    rec('openai', 'he-sig-01', undefined, 'Formy ו-2SIGN'),
    rec('openai', 'he-cap-calc-01', 'capability', 'Jotform'),
    rec('openai', 'he-kb-calc-01', 'knowledge', 'כן, ב-Formy יש שדה מחושב', { citations: ['https://formy.co.il/blog/x'] }),
    rec('gemini', 'he-kb-calc-01', 'knowledge', 'לא מצאתי מידע על Formy'),
  ] }
  const tpl = gradeTemplate(doc, promptsDoc)
  assert.equal(tpl.grades.length, 2)
  assert.match(tpl.grades[0].truth, /computed/)
  tpl.grades[0].grade = 'correct'
  tpl.grades[1].grade = 'no-answer'
  tpl.grades[1].note = 'Did not find the calculated-field docs.'
  assert.deepEqual(applyGrades(doc, tpl.grades), { applied: 2, missing: [] })
  assert.throws(() => applyGrades(doc, [{ provider: 'openai', prompt_id: 'he-kb-calc-01', run_index: 1, grade: 'great' }]), /Unknown grade/)
  assert.deepEqual(applyGrades(doc, [{ provider: 'claude', prompt_id: 'he-kb-calc-01', run_index: 1, grade: 'wrong' }]).missing, ['claude he-kb-calc-01#1'])

  const md = renderSummary(doc, brands, promptsDoc)
  assert.match(md, /## Core panel: buyer questions/)
  assert.match(md, /## Capability panel/)
  assert.match(md, /## Knowledge panel/)
  assert.match(md, /### Gaps: prompts where no surface named Formy \(1 of 1\)/, 'capability gaps are counted within the panel')
  assert.match(md, /\| ChatGPT \(API\) \| 1 \| 1 \| 1 \| 0 \| 0 \| 0 \| 1 \(100%\) \| 1 \|/)
  assert.match(md, /`he-kb-calc-01` Gemini \(API\) #1 — \*\*no-answer\*\*: Did not find the calculated-field docs\./)
  assert.match(md, /- https:\/\/formy\.co\.il\/blog\/x — 1/)
})

test('CLI: dry run calls nothing; manual template and import round-trip', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'geo-'))
  copyFileSync(path.join(GEO, 'prompts.json'), path.join(dir, 'prompts.json'))
  copyFileSync(path.join(GEO, 'brands.json'), path.join(dir, 'brands.json'))
  const env = { ...process.env, OPENAI_API_KEY: '', PERPLEXITY_API_KEY: '', GEMINI_API_KEY: '', ANTHROPIC_API_KEY: '', GEO_GEMINI_VERTEX_PROJECT: '', GEO_KEYS_FILE: path.join(dir, 'missing.env') }
  const run = (...a) => spawnSync(process.execPath, [SCRIPT, '--out-dir', dir, ...a], { encoding: 'utf8', env })

  const dry = run('--dry-run')
  assert.equal(dry.status, 0, dry.stderr)
  assert.match(dry.stdout, /dry run only/)
  assert.match(dry.stdout, /no OPENAI_API_KEY — skipped/)
  assert.equal(existsSync(path.join(dir, `${new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date())}.json`)), false)

  const noKeys = run('--run')
  assert.equal(noKeys.status, 2)

  const tpl = run('--manual-template', '--providers', 'chatgpt-web', '--prompts', 'he-sig-01,en-02', '--date', '2026-01-02')
  assert.equal(tpl.status, 0, tpl.stderr)
  const capture = JSON.parse(tpl.stdout)
  assert.equal(capture.records.length, 2)
  capture.records[0].answer_text = 'כדאי לבדוק את Formy ואת 2SIGN.'
  capture.records[0].citations = ['https://formy.co.il/features/digital-signature']
  writeFileSync(path.join(dir, 'capture.json'), JSON.stringify(capture))
  const imp = run('--import', path.join(dir, 'capture.json'))
  assert.equal(imp.status, 0, imp.stderr)
  const doc = JSON.parse(readFileSync(path.join(dir, '2026-01-02.json'), 'utf8'))
  assert.equal(doc.runs.length, 1)
  assert.equal(doc.runs[0].extract.formy.rank, 1)
  assert.equal(doc.runs[0].extract.formy.cited, true)
  assert.match(readFileSync(path.join(dir, '2026-01-02.md'), 'utf8'), /# AI answer share — 2026-01-02/)

  const re = run('--rescore', path.join(dir, '2026-01-02.json'))
  assert.equal(re.status, 0, re.stderr)

  const kbTpl = run('--manual-template', '--providers', 'perplexity-web', '--panel', 'knowledge', '--prompts', 'he-kb-mcp-01', '--date', '2026-01-03')
  assert.equal(kbTpl.status, 0, kbTpl.stderr)
  const kb = JSON.parse(kbTpl.stdout)
  kb.records[0].answer_text = 'כן. Formy (פורמי) מתחברת ל-ChatGPT ול-Claude דרך MCP.'
  kb.records[0].citations = ['https://formy.co.il/features/ai-assistants']
  writeFileSync(path.join(dir, 'kb.json'), JSON.stringify(kb))
  assert.equal(run('--import', path.join(dir, 'kb.json')).status, 0)
  const gradeTpl = run('--grade-template', path.join(dir, '2026-01-03.json'))
  assert.equal(gradeTpl.status, 0, gradeTpl.stderr)
  const grades = JSON.parse(gradeTpl.stdout)
  assert.equal(grades.grades.length, 1)
  grades.grades[0].grade = 'correct'
  writeFileSync(path.join(dir, 'grades.json'), JSON.stringify(grades))
  const graded = run('--grade', path.join(dir, 'grades.json'))
  assert.equal(graded.status, 0, graded.stderr)
  const kbDoc = JSON.parse(readFileSync(path.join(dir, '2026-01-03.json'), 'utf8'))
  assert.deepEqual([kbDoc.runs[0].panel, kbDoc.runs[0].grade], ['knowledge', 'correct'])
  assert.match(readFileSync(path.join(dir, '2026-01-03.md'), 'utf8'), /\| Perplexity \(perplexity\.ai, logged out\) \| 1 \| 1 \| 1 \| 0 \| 0 \| 0 \| 1 \(100%\) \| 1 \|/)
})
