#!/usr/bin/env node
/*
 * Accessibility checks on every state the gallery draws (npm run dev:gallery):
 *
 * - axe (WCAG 2.0/2.1 A and AA rules, plus best practices reported apart) on
 *   the side panel at 450×844, the record component at 960×640 and the Formy
 *   page at 1280×800;
 * - reflow (1.4.10): the panel at 225 CSS px wide, which is what Fireberry's
 *   450 px panel becomes at 200% zoom, and the record component and the
 *   Formy page at WCAG's 320 CSS px, must neither scroll sideways nor push
 *   anything past the edge (data tables excepted);
 * - text spacing (1.4.12): the panel with WCAG's spacing overrides must not
 *   clip text in a box that hides overflow.
 *
 * Writes a report and the reflow/spacing frames to
 * .impeccable/review/fireberry/a11y/ (git-ignored) and exits 1 on any WCAG
 * violation, sideways scroll or clipped text. Not a conformity certificate:
 * keyboard, screen-reader and zoom checks in the real Fireberry are separate.
 *
 *   node dev/a11y-states.mjs
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const out = resolve(root, '../../.impeccable/review/fireberry/a11y')
const axePath = createRequire(import.meta.url).resolve('axe-core/axe.min.js')
const base = 'http://localhost:5184/'

const PANEL = ['01', '03', '07', '08', '09', '10', '13']
const TARGETS = [
  ...PANEL.map((s) => ({ name: `panel-${s}`, url: `?s=${s}`, selector: '.panel', width: 450, height: 844 })),
  ...['03', '13'].map((s) => ({ name: `record-${s}`, url: `?surface=record&s=${s}`, selector: '.panel', width: 960, height: 640 })),
  ...['start', 'forms', 'sync', 'plan'].map((section) => ({ name: `page-${section}`, url: `?surface=page&section=${section}`, selector: '.gp', width: 1280, height: 800 })),
  { name: 'page-plan-active', url: '?surface=page&section=plan&plan=active', selector: '.gp', width: 1280, height: 800 },
]
const WCAG = new Set(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])

// WCAG 2.1 1.4.12's test values.
const SPACING_CSS = `* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; }
p, li, dd, dt, h1, h2, h3, h4, label, legend { margin-block-end: 2em !important; }`

const browser = await chromium.launch()
const context = await browser.newContext({ locale: 'he-IL', timezoneId: 'Asia/Jerusalem', reducedMotion: 'reduce' })
const page = await context.newPage()
const pageErrors = []
page.on('pageerror', (error) => pageErrors.push(`${page.url()}: ${error.message}`))

await mkdir(out, { recursive: true })

const open = async (target, width, height) => {
  await page.setViewportSize({ width, height })
  await page.goto(base + target.url)
  await page.waitForSelector(target.selector, { timeout: 20000 })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(400)
}

const summarize = (results) => results.map((r) => ({
  id: r.id, impact: r.impact, help: r.help, tags: r.tags.filter((t) => t.startsWith('wcag')),
  nodes: r.nodes.slice(0, 6).map((n) => ({ target: n.target.join(' '), summary: n.failureSummary ?? '' })),
}))

const report = { when: new Date().toISOString(), axe: {}, reflow: {}, spacing: {}, pageErrors }
let failures = 0

for (const target of TARGETS) {
  await open(target, target.width, target.height)
  await page.addScriptTag({ path: axePath })
  const results = await page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const r = await axe.run(document, { resultTypes: ['violations', 'incomplete'] })
    return { violations: r.violations, incomplete: r.incomplete }
  })
  // axe only "reviews" an ARIA reference to an id that is not on the page; here it is always a defect.
  const wcag = [
    ...results.violations.filter((v) => v.tags.some((t) => WCAG.has(t))),
    ...results.incomplete.filter((v) => v.id === 'aria-valid-attr-value'),
  ]
  const practice = results.violations.filter((v) => !v.tags.some((t) => WCAG.has(t)))
  const review = results.incomplete.filter((v) => v.id !== 'aria-valid-attr-value')
  report.axe[target.name] = { wcag: summarize(wcag), bestPractice: summarize(practice), incomplete: summarize(review) }
  failures += wcag.length
  console.log(`axe ${target.name}: ${wcag.length} WCAG problem(s), ${practice.length} best-practice, ${review.length} to review`)
  for (const v of wcag) console.log(`    ${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`)
}

// What sticks out past the viewport's edges (clipped or scrolled), data tables excepted.
const measureReflow = () => page.evaluate(() => {
  const width = document.documentElement.clientWidth
  const offenders = []
  for (const el of document.querySelectorAll('body *')) {
    if (!(el instanceof HTMLElement) || el.closest('[aria-hidden="true"], table, .table-scroll')) continue
    const box = el.getBoundingClientRect()
    if (box.width <= 1 || box.height <= 1 || getComputedStyle(el).visibility === 'hidden') continue
    if (box.right > width + 1 || box.left < -1) {
      offenders.push(`${el.tagName.toLowerCase()}${el.className && typeof el.className === 'string' ? `.${el.className.trim().split(/\s+/).join('.')}` : ''} [${Math.round(box.left)}..${Math.round(box.right)}] ${(el.textContent ?? '').trim().slice(0, 40)}`)
    }
  }
  return { scrollWidth: document.documentElement.scrollWidth, clientWidth: width, offenders: offenders.slice(0, 8), offenderCount: offenders.length }
})

const REFLOW = [
  ...PANEL.map((s) => ({ key: s, target: TARGETS.find((t) => t.name === `panel-${s}`), width: 225, height: 422 })),
  ...TARGETS.filter((t) => !t.name.startsWith('panel-')).map((t) => ({ key: t.name, target: t, width: 320, height: 640 })),
]

for (const { key, target, width, height } of REFLOW) {
  await open(target, width, height)
  const reflow = await measureReflow()
  await page.screenshot({ path: `${out}/reflow-${key}.png`, fullPage: true })
  const sideways = reflow.scrollWidth > reflow.clientWidth + 1 || reflow.offenderCount > 0
  report.reflow[key] = { ...reflow, sideways }
  failures += sideways ? 1 : 0
  console.log(`reflow ${key} at ${width}px: ${sideways ? `PROBLEM (${reflow.scrollWidth}/${reflow.clientWidth}, ${reflow.offenderCount} past the edge)` : 'ok'}`)
  for (const line of reflow.offenders) console.log(`    ${line}`)
}

for (const s of PANEL) {
  const target = TARGETS.find((t) => t.name === `panel-${s}`)

  await open(target, 450, 844)
  await page.addStyleTag({ content: SPACING_CSS })
  await page.waitForTimeout(200)
  const clipped = await page.evaluate(() => {
    const found = []
    for (const el of document.querySelectorAll('.panel *')) {
      if (!(el instanceof HTMLElement) || el.closest('[aria-hidden="true"]') || !el.textContent?.trim()) continue
      // Visually hidden text (a 1px box) is meant for screen readers only.
      const box = el.getBoundingClientRect()
      if (box.width <= 1 || box.height <= 1) continue
      const style = getComputedStyle(el)
      const hides = (v) => v === 'hidden' || v === 'clip'
      // Ellipsis truncation is deliberate and carries the full text in a title.
      if (style.textOverflow === 'ellipsis' && el.title) continue
      const overX = hides(style.overflowX) && el.scrollWidth > el.clientWidth + 1
      const overY = hides(style.overflowY) && el.scrollHeight > el.clientHeight + 1
      if (overX || overY) found.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')}: ${el.textContent.trim().slice(0, 50)}`)
    }
    return found
  })
  await page.screenshot({ path: `${out}/spacing-${s}.png`, fullPage: true })
  report.spacing[s] = clipped
  failures += clipped.length
  console.log(`spacing panel ${s}: ${clipped.length ? `${clipped.length} clipped` : 'ok'}`)
  for (const line of clipped.slice(0, 6)) console.log(`    ${line}`)
}

await browser.close()
await writeFile(`${out}/report.json`, JSON.stringify(report, null, 2))
failures += pageErrors.length
console.log(`a11y: ${failures} problem(s); report in ${out}/report.json`)
process.exit(failures > 0 ? 1 : 0)
