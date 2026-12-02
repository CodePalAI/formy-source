#!/usr/bin/env node
// Renders docs/seo/audits/2026-11-helpful-content/verdicts.md, the per-URL table
// of the helpful content audit, from verdicts.json beside it. verdicts.json is
// the record; never edit verdicts.md by hand (README, "The record").
//
//   node client/scripts/seo/helpful-content-verdicts-md.mjs           rewrite verdicts.md
//   node client/scripts/seo/helpful-content-verdicts-md.mjs --check   exit 1 if verdicts.md is stale
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const auditDir = resolve(here, '../../../docs/seo/audits/2026-11-helpful-content')
export const verdictsJsonPath = resolve(auditDir, 'verdicts.json')
export const verdictsMdPath = resolve(auditDir, 'verdicts.md')

const cell = (text, limit) => {
  let value = String(text || '').split(/\s+/).filter(Boolean).join(' ')
  if (limit && value.length > limit) {
    const cut = value.slice(0, limit)
    const space = cut.lastIndexOf(' ')
    value = `${space === -1 ? cut : cut.slice(0, space)} ...`
  }
  return value.replaceAll('|', '\\|')
}

const target = (page) => {
  if (page.verdict === 'merge') return page.mergeInto
  if (page.verdict === 'retire') return page.retireTo === '410' ? '410' : `301 to ${page.retireTo}`
  return ''
}

const num = n => n.toLocaleString('en-US')
const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)

export function renderVerdictsMarkdown(audit) {
  const families = new Map()
  for (const page of audit.pages) {
    if (!families.has(page.family)) families.set(page.family, [])
    families.get(page.family).push(page)
  }
  const clicks = rows => rows.reduce((sum, page) => sum + page.gsc.clicks90, 0)
  const lines = [
    '# Helpful content audit, 2026-11: every URL\n',
    'One row per URL rated against the helpful content scorecard: every sitemap URL of the first pass '
    + '(2026-11-04), and every page rated since. verdicts.json holds the same records with the fixes, '
    + 'title and H1 proposals, proofreading, official sources, fact checks and the date each page was last '
    + 'rated. This file is generated from it by client/scripts/seo/helpful-content-verdicts-md.mjs.\n',
  ]
  for (const [family, rows] of [...families].sort((a, b) => clicks(b[1]) - clicks(a[1]))) {
    lines.push(`## ${family} (${rows.length} URLs)\n`)
    lines.push('| URL | Verdict | Status | Owner | PQ | Priority | Clicks 90d | Impr. 90d | Failing rows | Why |')
    lines.push('| --- | --- | --- | --- | --- | ---: | ---: | ---: | --- | --- |')
    const sorted = [...rows].sort((a, b) => b.gsc.clicks90 - a.gsc.clicks90 || b.gsc.impr90 - a.gsc.impr90 || byPath(a, b))
    for (const page of sorted) {
      const to = target(page)
      const verdict = page.verdict + (to ? ` (${to})` : '')
      const status = page.status === 'done' && page.doneOn ? `done ${page.doneOn}` : page.status
      const owner = page.lane ? `${page.lane} (${page.owner})` : ''
      lines.push(`| \`${page.path}\` | ${verdict} | ${status} | ${owner} | ${page.pq} | ${page.priority} | ${num(page.gsc.clicks90)} | `
        + `${num(page.gsc.impr90)} | ${page.failing.join(', ')} | ${cell(page.why, 300)} |`)
    }
    lines.push('')
  }
  return `${lines.join('\n')}\n`
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const rendered = renderVerdictsMarkdown(JSON.parse(readFileSync(verdictsJsonPath, 'utf8')))
  if (process.argv.includes('--check')) {
    if (readFileSync(verdictsMdPath, 'utf8') !== rendered) {
      console.error('verdicts.md is stale: run node client/scripts/seo/helpful-content-verdicts-md.mjs')
      process.exit(1)
    }
    console.log('verdicts.md matches verdicts.json')
  }
  else {
    writeFileSync(verdictsMdPath, rendered)
    console.log(`wrote ${verdictsMdPath}`)
  }
}
