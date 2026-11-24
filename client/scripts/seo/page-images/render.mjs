#!/usr/bin/env node
// Renders the images of the pages whose sources changed
// (docs/seo/images/README.md). One browser, one page at a time; run it through
// the heavy runner on a shared machine:
//
//   ~/.cache/formy-heavy/heavy-run.sh "page images" -- npm run seo:images:render -- --family templates
//
// Template pages are captured from the site first; then the cards of the
// other pages are drawn from their entries in data/seo/page-image-cards/,
// since a card may show a template's freshly captured form; and last the
// figures inside blog posts (families/blog-figures.mjs), since one may show a
// template's phone.
//
// --family <name>     the family to render, by first path segment
//                     (default: every family)
// --only <paths>      comma-separated paths, e.g. /templates/a,/templates/b
// --force             render even what is up to date
// --live-drift        also re-render pages whose live form no longer matches
//                     what their images show (one HTML request per page)
// --base-url <url>    the site to capture (default https://formy.co.il)
// --site-version <commit>
//                     the commit the captured site's pages come from, when its
//                     payload reports another: a local client in front of the
//                     production API reports the API's commit. Default: what
//                     the payload says.
// --rows <file>       a template refresh file (api/resources/data/forms/
//                     templates/content-refresh-*.json): render the template
//                     pages as they will be once its rows are written, from a
//                     build of this checkout in front of the rows stand-in
//                     (rows-api.mjs). Lists first, with no browser, the pages
//                     that would hide their images, and queues them; every
//                     template capture must then show the form forecast for
//                     its page (rows.mjs), or that page fails.
//                     A render needs --site-version: the commit the site was
//                     built from
// --api <url>         the API the forecast reads (default
//                     https://formy.co.il/api)
// --limit <n>         stop after n renders
// --stills <folder>   a capture run's folder (captures/run-blog-stills.sh), or
//                     `latest` for the newest under ~/.cache/formy-lanee/captures
//                     (FORMY_STILLS_OUT): the captures inside blog posts whose
//                     scene, crop or importer changed are cut from its stills
//                     again (still.mjs); without it they wait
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

import { PAGE_BODY_FIGURE_SOURCE_TYPES, PAGE_HERO_FIGURE_ID, PAGE_IMAGE_FAMILIES, PAGE_IMAGE_SCHEMA, isPageBodyFigure, normalizePageImagePath, pageImageFamily } from '../../../lib/seo/page-images.js'
import { templateContentInputs, templateRenderHash } from '../../../lib/seo/template-page-images.js'
import { readTemplateContentFiles } from '../../../lib/templates/template-content-files.mjs'
import { captureTemplateForm, findQueryData, newPhoneContext, readNuxtPayload } from './capture.mjs'
import { cardHtml, renderCard } from './card.mjs'
import { renderDiagram } from './diagram.mjs'
import { encodeCard, encodeFigure } from './encode.mjs'
import { DIAGRAM_BUDGETS, DIAGRAM_WIDTHS, bodyFigureContext, bodyFigureRecord, figureSource, madeWithoutBrowser, planBodyFigures, withBodyFigures } from './families/blog-figures.mjs'
import { stillFormProblem } from './families/figure-text.mjs'
import { renderCardPage } from './families/cards-render.mjs'
import { KINDS, imagePages } from './families/index.mjs'
import * as templates from './families/templates.mjs'
import { renderHeroFigure } from './hero.mjs'
import { PRODUCTION_API, ROW_CLASSES, classifyRows, forecastTemplateForms, readRows, templateAnswers } from './rows.mjs'
import { importStill, readStills, stillsFolder } from './still.mjs'
import {
  CLIENT_ROOT,
  diagramRendererVersion,
  drawnWords,
  familyImageFiles,
  fanRendererVersion,
  heroRendererVersion,
  publicFile,
  readPageImageData,
  readPageImageFacts,
  referencedFiles,
  rendererVersion,
  retainCards,
  sameJson,
  showsFan,
  writeImageMap,
  writePageImageData,
  writePageImageFacts,
} from './lib.mjs'

export function parseArgs(argv) {
  const args = { family: null, only: null, force: false, liveDrift: false, baseUrl: 'https://formy.co.il', siteVersion: null, rows: null, api: PRODUCTION_API, limit: Infinity, dryRun: false, stills: null, today: new Date().toISOString().slice(0, 10), renderer: rendererVersion(), heroRenderer: heroRendererVersion(), diagramRenderer: diagramRendererVersion(), fanRenderer: fanRendererVersion() }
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
    else if (arg === '--site-version') args.siteVersion = value()
    else if (arg === '--rows') args.rows = resolve(value())
    else if (arg === '--api') args.api = value().replace(/\/+$/, '')
    else if (arg === '--limit') args.limit = Number(value())
    else if (arg === '--dry-run') args.dryRun = true
    else if (arg === '--stills') args.stills = stillsFolder(value())
    else if (arg === '--today') args.today = value()
    else throw new Error(`unknown argument ${arg}`)
  }
  if (args.family && !PAGE_IMAGE_FAMILIES.includes(args.family)) throw new Error(`unknown family ${args.family}; known: ${PAGE_IMAGE_FAMILIES.join(', ')}`)
  if (args.rows && !args.dryRun && !args.siteVersion) throw new Error('--rows renders from a build of this checkout: give --site-version <the commit it was built from>')
  return args
}

const git = (...args) => execFileSync('git', args, { cwd: CLIENT_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()

// Whether a card has shipped: it is on origin/main, so links may share it.
// Without origin/main here, every card counts as shipped and is kept.
function publishedCards() {
  try {
    git('rev-parse', '--verify', '--quiet', 'origin/main^{commit}')
  } catch {
    return () => true
  }
  return (src) => {
    try {
      git('cat-file', '-e', `origin/main:./public${src}`)
      return true
    } catch {
      return false
    }
  }
}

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

/**
 * With --rows, a template page's capture must show the form its page will
 * render once the rows are written (rowsForecast): throws when it shows
 * another form, or when the forecast has no form for the page. Without
 * --rows there is no forecast, and nothing to check.
 */
export function checkRowsCapture(page, hash, forecast) {
  if (!forecast) return
  const expected = forecast.get(page.slug)
  if (!expected) throw new Error(`${page.path}: the --rows forecast has no form for this page, so its capture cannot be checked`)
  if (hash === expected.hash) return
  throw new Error(expected.row
    ? `the site shows the form ${hash}, and its row in --rows gives ${expected.hash}: start the site with its API bases on the rows stand-in (npm run seo:images:rows-api -- --rows <file>)`
    : `the site shows the form ${hash}, and the API with this checkout's content file gives ${expected.hash}: is the site a build of this checkout, in front of the rows stand-in?`)
}

async function renderTemplatePage(browser, context, page, { baseUrl, siteVersion, forecast }) {
  const capture = await captureTemplateForm(context, { baseUrl, path: page.path, slug: page.slug })
  const version = siteVersion || capture.version
  const live = liveContentInputs(version, page.slug)
  if (live !== undefined && live !== page.content) {
    return { skipped: `the live site (${version.slice(0, 9)}) shows another version of this template's form; render it after the deploy` }
  }
  checkRowsCapture(page, capture.hash, forecast)
  const name = String(capture.name || '').trim()
  if (!name) throw new Error(`${page.path}: the template has no name`)
  const withShot = templates.capturedFormIsHebrew(capture)
  const facts = templates.wordFacts({ name, government: page.government, withShot, capture })
  const words = templates.pageWords(facts)
  const warnings = []
  if (live === undefined) warnings.push(`${page.path}: could not compare with the live commit ${version || '(unknown)'}`)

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
  const { png, lines } = await renderCard(browser, cardHtml({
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
      inputs: { content: page.content, page: capture.hash, renderer: rendererVersion() },
      card: { ...card.card, alt: text.alt },
      figures,
    },
    facts: { facts, drawn: drawnWords(text), lines },
    warnings,
  }
}

/**
 * A card page's images: its card, and its hero when its entry has one
 * (hero.mjs), which keeps its own renderer version (inputs.hero).
 */
async function renderCardPageImages(browser, page, args) {
  const result = await renderCardPage(browser, page)
  if (!page.entry?.hero) return result
  const words = KINDS.card.pageWords(result.facts.facts).figures[PAGE_HERO_FIGURE_ID]
  const hero = await renderHeroFigure(browser, page, words)
  return {
    ...result,
    data: {
      ...result.data,
      inputs: { ...result.data.inputs, hero: args.heroRenderer },
      figures: [...result.data.figures, hero.figure],
    },
    warnings: [...result.warnings, ...hero.warnings],
  }
}

/**
 * A page's data with its alt text and captions written again from its facts,
 * or null when they are already current. The images stay as they are.
 */
export function rewordedData(data, words) {
  const next = {
    ...data,
    ...(data.card ? { card: { ...data.card, alt: words.card.alt } } : {}),
    // A figure inside a post's text takes its words from its own entry.
    figures: (data.figures || []).map(figure => (words.figures[figure.id] && !isPageBodyFigure(figure)
      ? { ...figure, alt: words.figures[figure.id].alt, caption: words.figures[figure.id].caption }
      : figure)),
  }
  return sameJson(next, data) ? null : next
}

// Why a page's images are drawn again, or null when they are current.
function renderReason(page, data, known, args) {
  if (args.force) return 'forced'
  if (!data) return 'new'
  if (data.pending) return 'pending'
  if (data.inputs?.content !== page.content) return 'content changed'
  if (data.inputs?.renderer !== args.renderer) return 'drawn by an older renderer'
  if (page.entry?.hero && data.inputs?.hero !== args.heroRenderer) return 'hero drawn by an older renderer'
  if (showsFan(page) && data.inputs?.fan !== args.fanRenderer) return 'phones drawn by an older renderer'
  if (!known) return 'no facts'
  if (!sameJson(drawnWords(KINDS[page.kind].pageWords(known.facts).card), known.drawn)) return 'card words changed'
  return null
}

// The pages of `kind` to draw, each with its reason. A card page without an
// entry, or whose visual cannot be read, waits for check.mjs to say why. With
// --rows, a template page whose forecast form (rowsForecast) differs from its
// capture's is drawn again.
async function queueFor(kind, list, { records, facts, args, log, forecast = null }) {
  const queue = []
  for (const page of list) {
    if (page.kind !== kind || page.excluded) continue
    if (args.family && page.family !== args.family) continue
    if (args.only && !args.only.has(normalizePageImagePath(page.path))) continue
    if (page.missing) continue
    const problems = [...(page.sources?.problems || []), ...(page.heroSources?.problems || [])]
    if (problems.length) {
      log(`  skip ${page.path}: ${problems.join('; ')}`)
      continue
    }
    const path = normalizePageImagePath(page.path)
    const data = records.get(path)
    const reason = renderReason(page, data, facts.get(path), args)
    if (reason) queue.push({ page, reason })
    else if (kind === 'template' && forecast?.has(page.slug)) {
      const { hash, row } = forecast.get(page.slug)
      if (hash !== data.inputs?.page) queue.push({ page, reason: row ? 'its row changes its form' : 'its form changes' })
    }
    else if (args.liveDrift && kind === 'template') {
      const hash = await liveHash(args.baseUrl, page)
      if (hash && hash !== data.inputs?.page) queue.push({ page, reason: 'live form changed' })
    }
  }
  return queue
}

/**
 * With --rows: the form each template page will render once the file's rows
 * are written (rows.mjs), read from the API with no browser, for every
 * template page this run may draw, so that each capture is checked
 * (checkRowsCapture). Logs the class of each row, and every page that would
 * then hide its images until they are drawn again; apart from those, the
 * pages that wait for a render already and the pages with no images yet. A
 * Map from slug to `{ hash, row }`. `files` and `answer` are this checkout's
 * content files and the API's answers (rows.mjs, templateAnswers).
 */
export async function rowsForecast(pages, records, args, log, { files = readTemplateContentFiles(), answer = templateAnswers(args.api) } = {}) {
  const { rows, sha256 } = readRows(args.rows)
  const classes = await classifyRows(rows, { files, answer })
  log(`page images: ${rows.size} template rows in ${args.rows} (sha256 ${sha256.slice(0, 12)}), against ${args.api}`)
  for (const [slug, kind] of classes) log(`  ${kind.padEnd(8)} /templates/${slug}: ${kind === 'row' ? Object.keys(rows.get(slug)).join(', ') : ROW_CLASSES[kind]}`)
  // The same pages queueFor may queue.
  const drawable = pages.filter((page) => {
    const path = normalizePageImagePath(page.path)
    return page.kind === 'template' && !page.excluded && !page.missing
      && (!args.family || page.family === args.family) && (!args.only || args.only.has(path))
  })
  const forecast = await forecastTemplateForms(drawable.map(page => page.slug), { rows, classes, files, answer })
  const lines = { hides: [], waits: [], none: [] }
  for (const page of drawable) {
    const data = records.get(normalizePageImagePath(page.path))
    const { hash, row } = forecast.get(page.slug)
    if (!data) lines.none.push(`  new    ${page.path}: no images yet; they will show the form ${hash ?? '(no form)'}`)
    else if (data.pending) lines.waits.push(`  waits  ${page.path}: its images wait for a render already`)
    else if (hash !== data.inputs?.page) lines.hides.push(`  hides  ${page.path}: drawn from the form ${data.inputs?.page}, will render ${hash ?? 'no form'} (${row ? 'its row' : 'not its row: this checkout or the API'})`)
  }
  const recorded = drawable.length - lines.none.length
  const besides = [
    lines.waits.length ? `${lines.waits.length} ${lines.waits.length === 1 ? 'waits' : 'wait'} for a render already` : '',
    lines.none.length ? `${lines.none.length} ${lines.none.length === 1 ? 'has' : 'have'} no images yet` : '',
  ].filter(Boolean)
  log(`page images: once the rows are written, ${lines.hides.length} of ${recorded} template pages ${lines.hides.length === 1 ? 'hides its' : 'hide their'} images until they are drawn again${besides.length ? `; ${besides.join(', and ')}` : ''}`)
  for (const line of [...lines.hides, ...lines.waits, ...lines.none]) log(line)
  return forecast
}

const recordMaps = () => ({
  records: new Map(readPageImageData().map(record => [normalizePageImagePath(record.path), record.data])),
  facts: new Map(readPageImageFacts().map(record => [normalizePageImagePath(record.path), record.data])),
})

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

// The families whose pages show figures inside their text, and the plans of
// those of them a run works on.
const BODY_FIGURE_FAMILIES = Object.freeze(['blog', 'templates'])
const bodyFigureFamily = path => (path.startsWith('/templates/') ? 'templates' : 'blog')
const bodyPlansFor = (plans, families) => plans.filter(plan => families.includes(bodyFigureFamily(plan.path)))

// What the figures inside pages' text ask for: their plans, with what each
// figure needs listed (keep is left out).
function logBodyPlans(plans, log) {
  const work = plans.flatMap(plan => (plan.wait
    ? (plan.figures.length || plan.drop.length ? [`  wait ${plan.path}: ${plan.wait}`] : [])
    : [
        ...plan.figures.filter(figure => figure.action !== 'keep').map(figure => `  ${figure.action.padEnd(6)} ${plan.path}#${figure.id}: ${figure.reason}`),
        ...plan.drop.map(id => `  drop   ${plan.path}#${id}: no longer in its entry`),
      ]))
  log(`page images: ${work.length} figures inside pages' text to make, wait for or remove`)
  for (const line of work) log(line)
}

/**
 * Makes the figures inside pages' text that their plans ask for: a template's
 * phone and new words need no browser; a diagram is drawn (diagram.mjs) and
 * encoded like a cover; a capture is cut from its still in the run folder
 * (--stills, still.mjs). Each page's record is written once, its own figures
 * first.
 */
async function makeBodyFigures(plans, { context, args, launch, log, done }) {
  for (const plan of plans) {
    if (plan.wait) continue
    const made = new Map()
    for (const planned of plan.figures) {
      const label = `${plan.path}#${planned.id}`
      if (planned.action === 'keep') continue
      if (planned.action === 'skip' || planned.action === 'wait') {
        if (planned.action === 'skip') done.skipped.push({ path: label, reason: planned.reason })
        log(`  ${planned.action} ${label}: ${planned.reason}`)
        continue
      }
      if (planned.action === 'draw' && done.count() >= args.limit) {
        log(`  later ${label}: --limit reached`)
        continue
      }
      try {
        if (planned.action === 'draw') {
          const png = await renderDiagram(await launch(), figureSource(planned.definition).source)
          const encoded = encodeFigure(png, { path: plan.path, figureId: planned.id, sourceType: PAGE_BODY_FIGURE_SOURCE_TYPES.diagram, widths: DIAGRAM_WIDTHS, budgets: DIAGRAM_BUDGETS })
          for (const warning of encoded.warnings) log(`  warn ${warning}`)
          made.set(planned.id, bodyFigureRecord(planned.definition, { inputs: planned.inputs, width: encoded.width, height: encoded.height, files: encoded.files }))
        } else if (planned.action === 'import') {
          const { crop } = planned.definition
          const id = figureSource(planned.definition).source
          // A capture on a template page pictures the template's form, as the
          // content file was where the still was taken.
          const formProblem = bodyFigureFamily(plan.path) === 'templates' ? stillFormProblem(readStills(args.stills), id, plan.path) : null
          if (formProblem) throw new Error(`${label}: ${formProblem}`)
          const still = await importStill({ folder: args.stills, id, crop, path: plan.path, figureId: planned.id })
          for (const warning of still.warnings) log(`  warn ${warning}`)
          const extra = { crop: { ...crop }, capturedAt: still.capturedAt, stackCommit: still.stackCommit, captureRun: still.captureRun }
          made.set(planned.id, bodyFigureRecord(planned.definition, { inputs: planned.inputs, width: still.width, height: still.height, files: still.files, extra }))
        } else {
          made.set(planned.id, madeWithoutBrowser(planned, context))
        }
        done.rendered.push(label)
        log(`  ok   ${label} (${planned.action}: ${planned.reason})`)
      } catch (error) {
        done.failed.push({ path: label, error: error.message })
        log(`  FAIL ${label}: ${error.message}`)
      }
    }
    const data = context.records.get(plan.path)
    const next = withBodyFigures(data, plan, made)
    if (!sameJson(next, data)) writePageImageData(plan.path, next)
    for (const id of plan.drop) log(`  drop ${plan.path}#${id}: no longer in its entry`)
  }
}

export async function run(argv = process.argv.slice(2), { log = console.error } = {}) {
  const args = parseArgs(argv)
  const families = args.family ? [args.family] : [...PAGE_IMAGE_FAMILIES]
  let { records, facts } = recordMaps()
  const pages = imagePages({ records, facts })
  const kindOf = new Map(pages.map(page => [normalizePageImagePath(page.path), page.kind]))
  const forecast = args.rows ? await rowsForecast(pages, records, args, log) : null

  const templateQueue = await queueFor('template', pages, { records, facts, args, log, forecast })
  // The card queue is listed now for --dry-run and the rewording below, and
  // worked out again after the templates are drawn.
  const cardQueue = await queueFor('card', pages, { records, facts, args, log: () => {} })
  if (!args.dryRun) {
    for (const [path, data] of records) {
      if (!data.card?.previous) continue
      const pruned = { ...data, card: retainCards({ card: { previous: data.card.previous } }, data.card, args.today) }
      if (!sameJson(pruned, data)) {
        writePageImageData(path, pruned)
        records.set(path, pruned)
      }
    }
    const queued = new Set([...templateQueue, ...cardQueue].map(({ page }) => normalizePageImagePath(page.path)))
    let reworded = 0
    for (const [path, data] of records) {
      const known = facts.get(path)
      const kind = KINDS[known?.facts?.kind || kindOf.get(path) || 'template']
      if (!known || !kind?.pageWords || queued.has(path) || !families.includes(pageImageFamily(path))) continue
      const next = rewordedData(data, kind.pageWords(known.facts))
      if (!next) continue
      writePageImageData(path, next)
      records.set(path, next)
      reworded += 1
    }
    if (reworded) log(`page images: wrote the alt text and captions of ${reworded} pages again from their facts`)
  }

  const templateWork = templateQueue.slice(0, args.limit)
  log(`page images: ${templateWork.length} template pages to render${templateQueue.length > templateWork.length ? ` (of ${templateQueue.length})` : ''}`)
  for (const { page, reason } of templateWork) log(`  ${page.path} (${reason})`)
  if (args.dryRun) {
    const cardWork = cardQueue.slice(0, Math.max(0, args.limit - templateWork.length))
    log(`page images: ${cardWork.length} cards to render${cardQueue.length > cardWork.length ? ` (of ${cardQueue.length})` : ''}, after the templates`)
    for (const { page, reason } of cardWork) log(`  ${page.path} (${reason})`)
    const bodyFamilies = families.filter(family => BODY_FIGURE_FAMILIES.includes(family))
    if (bodyFamilies.length) {
      const context = bodyFigureContext({ records, pages })
      logBodyPlans(bodyPlansFor(planBodyFigures({ context, only: args.only, force: args.force, diagramRenderer: args.diagramRenderer, stills: args.stills }), bodyFamilies), log)
    }
    return { rendered: [], skipped: [], failed: [], removed: [] }
  }

  const rendered = []
  const skipped = []
  const failed = []
  const published = publishedCards()
  const save = (page, result) => {
    const before = records.get(normalizePageImagePath(page.path))
    // A post's figures inside its text are made by their own step, below.
    const body = (before?.figures || []).filter(isPageBodyFigure)
    writePageImageData(page.path, {
      ...result.data,
      ...(body.length ? { figures: [...(result.data.figures || []), ...body] } : {}),
      card: retainCards(before, result.data.card, args.today, { published }),
    })
    writePageImageFacts(page.path, result.facts)
    for (const warning of result.warnings) log(`  warn ${warning}`)
    rendered.push(page.path)
    log(`  ok   ${page.path}`)
  }
  let browser = null
  const launch = async () => (browser ||= await chromium.launch({ headless: true }))
  try {
    if (templateWork.length) {
      const context = await newPhoneContext(await launch(), { baseUrl: args.baseUrl })
      try {
        for (const { page } of templateWork) {
          try {
            const result = await renderTemplatePage(browser, context, page, { ...args, forecast })
            if (result.skipped) {
              skipped.push({ path: page.path, reason: result.skipped })
              log(`  skip ${page.path}: ${result.skipped}`)
              continue
            }
            save(page, result)
          } catch (error) {
            failed.push({ path: page.path, error: error.message })
            log(`  FAIL ${page.path}: ${error.message}`)
          }
        }
      } finally {
        await context.close()
      }
    }

    if (args.limit > rendered.length + skipped.length + failed.length) {
      if (templateWork.length) ({ records, facts } = recordMaps())
      const fresh = templateWork.length ? imagePages({ records, facts }) : pages
      const queue = await queueFor('card', fresh, { records, facts, args, log })
      const cardWork = queue.slice(0, args.limit - templateWork.length)
      log(`page images: ${cardWork.length} cards to render${queue.length > cardWork.length ? ` (of ${queue.length})` : ''}`)
      for (const { page, reason } of cardWork) {
        try {
          log(`  ${page.path} (${reason})`)
          save(page, await renderCardPageImages(await launch(), page, args))
        } catch (error) {
          failed.push({ path: page.path, error: error.message })
          log(`  FAIL ${page.path}: ${error.message}`)
        }
      }
    }

    const bodyFamilies = families.filter(family => BODY_FIGURE_FAMILIES.includes(family))
    if (bodyFamilies.length) {
      ({ records, facts } = recordMaps())
      const context = bodyFigureContext({ records, pages: imagePages({ records, facts }) })
      const plans = bodyPlansFor(planBodyFigures({ context, only: args.only, force: args.force, diagramRenderer: args.diagramRenderer, stills: args.stills }), bodyFamilies)
      logBodyPlans(plans, log)
      const done = { rendered, skipped, failed, count: () => rendered.length + skipped.length + failed.length }
      await makeBodyFigures(plans, { context, args, launch, log, done })
    }
  } finally {
    if (browser) await browser.close()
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
