#!/usr/bin/env node
// Renders the images of the pages whose sources changed
// (docs/seo/images/README.md). One browser, one page at a time; run it through
// the heavy runner on a shared machine:
//
//   ~/.cache/formy-heavy/heavy-run.sh "page images" -- npm run seo:images:render -- --family templates
//
// --family <name>     the family to render (default: every family)
// --only <paths>      comma-separated paths, e.g. /templates/a,/templates/b
// --force             render even what is up to date
// --live-drift        also re-render pages whose live form no longer matches
//                     what their images show (one HTML request per page)
// --base-url <url>    the site to capture (default https://formy.co.il)
// --limit <n>         stop after n renders
// --dry-run           list what would be rendered, change nothing
//
// Every run also writes the alt text and captions again from each page's
// facts (data/seo/page-image-facts/), which needs no browser, and renders
// again the cards whose drawn words changed.
import { execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { chromium } from '@playwright/test'

import { PAGE_IMAGE_SCHEMA, normalizePageImagePath } from '../../../lib/seo/page-images.js'
import { templateContentInputs, templateRenderHash } from '../../../lib/seo/template-page-images.js'
import { captureTemplateForm, findQueryData, newPhoneContext, readNuxtPayload } from './capture.mjs'
import { cardHtml, renderCard } from './card.mjs'
import { encodeCard, encodeFigure } from './encode.mjs'
import * as templates from './families/templates.mjs'
import {
  CLIENT_ROOT,
  familyImageFiles,
  publicFile,
  readPageImageData,
  readPageImageFacts,
  referencedFiles,
  retainCards,
  sameJson,
  writeImageMap,
  writePageImageData,
  writePageImageFacts,
} from './lib.mjs'

const FAMILIES = { templates }

export function parseArgs(argv) {
  const args = { family: null, only: null, force: false, liveDrift: false, baseUrl: 'https://formy.co.il', limit: Infinity, dryRun: false, today: new Date().toISOString().slice(0, 10) }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    const value = () => {
      const next = argv[index + 1]
      if (next === undefined) throw new Error(`${arg} needs a value`)
      index += 1
      return next
    }
    if (arg === '--family') args.family = value()
    else if (arg === '--only') args.only = new Set(value().split(',').map(path => normalizePageImagePath(path.trim())).filter(Boolean))
    else if (arg === '--force') args.force = true
    else if (arg === '--live-drift') args.liveDrift = true
    else if (arg === '--base-url') args.baseUrl = value().replace(/\/+$/, '')
    else if (arg === '--limit') args.limit = Number(value())
    else if (arg === '--dry-run') args.dryRun = true
    else if (arg === '--today') args.today = value()
    else throw new Error(`unknown argument ${arg}`)
  }
  if (args.family && !FAMILIES[args.family]) throw new Error(`unknown family ${args.family}; known: ${Object.keys(FAMILIES).join(', ')}`)
  return args
}

const git = (...args) => execFileSync('git', args, { cwd: CLIENT_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()

// What the live deployment's content file for `slug` shows in its images
// (templateContentInputs), to compare with this checkout's. Undefined when
// that commit is unknown here; null when the file is absent there.
function liveContentInputs(version, slug) {
  if (!version) return undefined
  try {
    git('cat-file', '-e', `${version}^{commit}`)
  } catch {
    return undefined
  }
  let text
  try {
    text = git('show', `${version}:./data/templates/content/${slug}.json`)
  } catch {
    return null
  }
  try {
    return templateContentInputs(JSON.parse(text))
  } catch {
    return null
  }
}

async function liveHash(baseUrl, page) {
  const response = await fetch(new URL(page.path, baseUrl), { headers: { 'user-agent': 'FormyPageImages/1' } })
  if (!response.ok) return null
  const payload = readNuxtPayload(await response.text())
  const template = payload && findQueryData(payload, ['templates', 'slug', page.slug])
  return template?.structure ? templateRenderHash(template.structure) : null
}

async function renderTemplatePage(browser, context, page, { baseUrl }) {
  const capture = await captureTemplateForm(context, { baseUrl, path: page.path, slug: page.slug })
  const live = liveContentInputs(capture.version, page.slug)
  if (live !== undefined && live !== page.content) {
    return { skipped: `the live site (${capture.version.slice(0, 9)}) shows another version of this template's form; render it after the deploy` }
  }
  const name = String(capture.name || '').trim()
  if (!name) throw new Error(`${page.path}: the template has no name`)
  const withShot = templates.capturedFormIsHebrew(capture)
  const facts = templates.wordFacts({ name, government: page.government, withShot, capture })
  const words = templates.pageWords(facts)
  const warnings = []
  if (live === undefined) warnings.push(`${page.path}: could not compare with the live commit ${capture.version || '(unknown)'}`)

  const figures = []
  if (withShot) {
    const encoded = encodeFigure(capture.png, { path: page.path, figureId: templates.FIGURE_ID, sourceType: 'screenCapture' })
    warnings.push(...encoded.warnings)
    figures.push({
      id: templates.FIGURE_ID,
      ...words.figures[templates.FIGURE_ID],
      width: encoded.width,
      height: encoded.height,
      sourceType: 'screenCapture',
      files: encoded.files,
    })
  } else {
    warnings.push(`${page.path}: the form's first screen is not in Hebrew, so the page gets a card of words and no figure`)
  }

  const text = words.card
  const png = await renderCard(browser, cardHtml({
    kicker: text.kicker,
    headline: text.headline,
    accent: page.government ? 'gov' : 'brand',
    footer: 'formy.co.il/templates',
    shot: withShot ? capture.png : null,
  }))
  const card = encodeCard(png, { path: page.path, sourceType: withShot ? 'composite' : 'digitalCreation' })
  warnings.push(...card.warnings)

  return {
    data: {
      schema: PAGE_IMAGE_SCHEMA,
      path: page.path,
      inputs: { content: page.content, page: capture.hash },
      card: { ...card.card, alt: text.alt },
      figures,
    },
    facts: { facts, drawn: drawnWords(text) },
    warnings,
  }
}

// The words a card image shows; when they change, the card is drawn again.
const drawnWords = ({ kicker, headline }) => ({ kicker, headline })

/**
 * A page's data with its alt text and captions written again from its facts,
 * or null when they are already current. The images stay as they are.
 */
export function rewordedData(data, words) {
  const next = {
    ...data,
    ...(data.card ? { card: { ...data.card, alt: words.card.alt } } : {}),
    figures: (data.figures || []).map(figure => (words.figures[figure.id]
      ? { ...figure, alt: words.figures[figure.id].alt, caption: words.figures[figure.id].caption }
      : figure)),
  }
  return sameJson(next, data) ? null : next
}

function removeUnreferenced(families) {
  const referenced = new Set(readPageImageData().flatMap(({ data }) => referencedFiles(data).map(file => file.src)))
  const removed = []
  for (const src of familyImageFiles()) {
    const family = src.split('/')[3]
    if (!families.includes(family) || referenced.has(src)) continue
    rmSync(publicFile(src))
    removed.push(src)
  }
  return removed
}

export async function run(argv = process.argv.slice(2), { log = console.error } = {}) {
  const args = parseArgs(argv)
  const families = args.family ? [args.family] : Object.keys(FAMILIES)
  const records = new Map(readPageImageData().map(record => [normalizePageImagePath(record.path), record.data]))
  const facts = new Map(readPageImageFacts().map(record => [normalizePageImagePath(record.path), record.data]))

  const queue = []
  for (const family of families) {
    for (const page of FAMILIES[family].templateImagePages()) {
      if (page.excluded) continue
      if (args.only && !args.only.has(normalizePageImagePath(page.path))) continue
      const data = records.get(normalizePageImagePath(page.path))
      const known = facts.get(normalizePageImagePath(page.path))
      const reason = args.force ? 'forced'
        : !data ? 'new'
          : data.pending ? 'pending'
            : data.inputs?.content !== page.content ? 'content changed'
              : !known ? 'no facts'
                : !sameJson(drawnWords(FAMILIES[family].pageWords(known.facts).card), known.drawn) ? 'card words changed'
                  : null
      if (reason) queue.push({ page, reason })
      else if (args.liveDrift) {
        const hash = await liveHash(args.baseUrl, page)
        if (hash && hash !== data.inputs?.page) queue.push({ page, reason: 'live form changed' })
      }
    }
  }
  if (!args.dryRun) {
    for (const [path, data] of records) {
      if (!data.card?.previous) continue
      const pruned = { ...data, card: retainCards({ card: { previous: data.card.previous } }, data.card, args.today) }
      if (!sameJson(pruned, data)) {
        writePageImageData(path, pruned)
        records.set(path, pruned)
      }
    }
    const queued = new Set(queue.map(({ page }) => normalizePageImagePath(page.path)))
    let reworded = 0
    for (const [path, data] of records) {
      const known = facts.get(path)
      const family = FAMILIES[path.split('/')[1]]
      if (!known || !family?.pageWords || queued.has(path) || !families.includes(family.FAMILY)) continue
      const next = rewordedData(data, family.pageWords(known.facts))
      if (!next) continue
      writePageImageData(path, next)
      records.set(path, next)
      reworded += 1
    }
    if (reworded) log(`page images: wrote the alt text and captions of ${reworded} pages again from their facts`)
  }
  const work = queue.slice(0, args.limit)
  log(`page images: ${work.length} to render${queue.length > work.length ? ` (of ${queue.length})` : ''}`)
  for (const { page, reason } of work) log(`  ${page.path} (${reason})`)
  if (args.dryRun) return { rendered: [], skipped: [], failed: [], removed: [] }
  if (!work.length) {
    writeImageMap()
    return { rendered: [], skipped: [], failed: [], removed: removeUnreferenced(families) }
  }

  const browser = await chromium.launch({ headless: true })
  const rendered = []
  const skipped = []
  const failed = []
  try {
    const context = await newPhoneContext(browser, { baseUrl: args.baseUrl })
    try {
      for (const { page } of work) {
        try {
          const result = await renderTemplatePage(browser, context, page, args)
          if (result.skipped) {
            skipped.push({ path: page.path, reason: result.skipped })
            log(`  skip ${page.path}: ${result.skipped}`)
            continue
          }
          const before = records.get(normalizePageImagePath(page.path))
          writePageImageData(page.path, { ...result.data, card: retainCards(before, result.data.card, args.today) })
          writePageImageFacts(page.path, result.facts)
          for (const warning of result.warnings) log(`  warn ${warning}`)
          rendered.push(page.path)
          log(`  ok   ${page.path}`)
        } catch (error) {
          failed.push({ path: page.path, error: error.message })
          log(`  FAIL ${page.path}: ${error.message}`)
        }
      }
    } finally {
      await context.close()
    }
  } finally {
    await browser.close()
  }

  writeImageMap()
  const removed = removeUnreferenced(families)
  log(`page images: ${rendered.length} rendered, ${skipped.length} skipped, ${failed.length} failed, ${removed.length} old files removed`)
  return { rendered, skipped, failed, removed }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  run().then(({ failed }) => { process.exitCode = failed.length ? 1 : 0 }).catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
}
