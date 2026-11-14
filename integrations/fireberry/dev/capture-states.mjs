#!/usr/bin/env node
/*
 * Captures, from the gallery (npm run dev:gallery): the side panel's states
 * at Fireberry's real 450×844 (2x) with one sheet that reads right to left
 * (first open, ready to send, waiting, the return); the record component at
 * 960×640; and the Formy page at 1280×800. Fails on any page error.
 *
 *   node dev/capture-states.mjs [--sheets-only]
 */
import { execFileSync } from 'node:child_process'
import { mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const out = resolve(root, '../../.impeccable/review/fireberry/states')
const STATES = {
  '01': '01-first-open-signed-out',
  '03': '03-ready-to-send',
  '07': '07-deal',
  '08': '08-not-on-card',
  '09': '09-no-contact',
  '10': '10-sent-waiting',
  '13': '13-return',
}

const sheetsOnly = process.argv.includes('--sheets-only')

if (!sheetsOnly) {
  const browser = await chromium.launch()
  const context = await browser.newContext({
    viewport: { width: 450, height: 844 }, deviceScaleFactor: 2, locale: 'he-IL', timezoneId: 'Asia/Jerusalem',
  })
  const page = await context.newPage()
  const problems = []
  page.on('pageerror', (error) => problems.push(`${page.url()}: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`${page.url()}: ${message.text()}`)
  })

  await mkdir(out, { recursive: true })
  const shoot = async (url, selector, file) => {
    await page.goto(url)
    await page.waitForSelector(selector, { timeout: 20000 })
    await page.evaluate(() => document.fonts.ready)
    await page.waitForTimeout(1200)
    await page.screenshot({ path: `${out}/${file}.png` })
    console.log(`captured ${file}`)
  }

  // The side panel at Fireberry's real size.
  for (const [state, name] of Object.entries(STATES)) {
    await shoot(`http://localhost:5184/?s=${state}`, '.panel', name)
  }

  // The record component on a card (height L, the card's main column).
  await page.setViewportSize({ width: 960, height: 640 })
  for (const state of ['03', '13']) {
    await shoot(`http://localhost:5184/?surface=record&s=${state}`, '.panel', `record-${STATES[state]}`)
  }

  // The Formy page in Fireberry's top menu.
  await page.setViewportSize({ width: 1280, height: 800 })
  for (const section of ['start', 'forms', 'sync', 'plan']) {
    await shoot(`http://localhost:5184/?surface=page&section=${section}`, '.gp', `page-${section}`)
  }
  await shoot('http://localhost:5184/?surface=page&section=plan&plan=active', '.gp', 'page-plan-active')
  await browser.close()

  if (problems.length > 0) {
    console.error(`capture: ${problems.length} page error(s):\n${problems.join('\n')}`)
    process.exit(1)
  }
}

// Plain appends (no labels, so no font lookup): a gray margin around each frame.
const strip = (frames, target) => execFileSync('magick', [
  ...frames, '-bordercolor', '#f1f2f4', '-border', '24', '+append', target,
], { stdio: 'inherit' })

// One sheet, read right to left like the panel.
strip(['13', '10', '03', '01'].map((s) => `${out}/${STATES[s]}.png`), `${out}/sheet.png`)

console.log(`captures in ${out}`)
