// The hero of a page that offers templates (a solution page, the government
// forms hub): the real phone captures of its templates, the very files their
// template pages show, standing in a cascade on Formy's light ground. 1200×900
// (4:3), with no words, logo or mock interface of its own, rendered by
// Playwright like the cards (docs/seo/images/README.md, "Heroes"). The hash of
// this file is the version every hero keeps (heroRendererVersion in lib.mjs).
import { spawnSync } from 'node:child_process'

import { PAGE_HERO_FIGURE_ID, PAGE_HERO_SIZE } from '../../../lib/seo/page-images.js'
import { imageDataUrl } from './card.mjs'
import { encodeFigure, scaledPng } from './encode.mjs'
import { publicFile } from './lib.mjs'

// The hero fills a 4:3 frame at most 501 CSS px wide beside the title, and at
// most 576 under it on a tablet (PageImageFigure.vue), so 800 px serves
// one-density screens and 1200 px dense ones.
export const HERO_WIDTHS = Object.freeze([800, 1200])
const HERO_BUDGETS = Object.freeze({
  webp: Object.freeze({ 800: 90_000, 1200: 160_000 }),
  avif: Object.freeze({ 800: 70_000, 1200: 125_000 }),
})

// The first phone stands in front, at the left and lowest. Each next one
// stands behind it, further right and higher, so every phone shows the top of
// its screen, where its form begins, and the start of its lines, which Hebrew
// puts on the right. All of them run off the bottom edge, like a phone held up
// to the reader. Each capture (390×844 CSS px) reaches that edge, which
// renderHero checks, and so does the form on it, which heroImages checks.
const CASCADE = Object.freeze({
  2: [{ left: 170, top: 214, width: 460 }, { left: 570, top: 76, width: 460 }],
  3: [{ left: 100, top: 292, width: 400 }, { left: 400, top: 184, width: 400 }, { left: 700, top: 76, width: 400 }],
})
const BEZEL = 10
const SCREEN_RADIUS = 44

// A row of a screen is flat when its pixels differ from their mean by no more
// than this, in grey levels of 255: below the end of a form, its page's bare
// ground. The faintest row of a form, an empty stretch of its card between
// the page's margins, differs by about 0.16.
const FLAT_ROW = 0.05
// The most bare ground a phone may show above the hero's bottom edge, in pixels.
const BARE_LIMIT = 32

function slotsOf(count) {
  const slots = CASCADE[count]
  if (!slots) throw new Error(`a hero shows two or three phones, not ${count}`)
  return slots
}

/** How wide each screen of a hero of `count` phones is drawn, in pixels. */
export function heroScreenWidths(count) {
  return slotsOf(count).map(slot => slot.width - 2 * BEZEL)
}

/** How much of each screen of a hero of `count` phones shows, from its top down to the hero's bottom edge, in pixels. */
export function heroScreenHeights(count) {
  return slotsOf(count).map(slot => PAGE_HERO_SIZE.height - slot.top - BEZEL)
}

/**
 * How much each row of a grey image varies: the mean distance of its pixels
 * from the row's mean. `gray` has a byte a pixel, `width` of them a row.
 */
export function rowSpreads(gray, width) {
  const spreads = []
  for (let start = 0; start + width <= gray.length; start += width) {
    let sum = 0
    for (let x = 0; x < width; x++) sum += gray[start + x]
    const mean = sum / width
    let distance = 0
    for (let x = 0; x < width; x++) distance += Math.abs(gray[start + x] - mean)
    spreads.push(distance / width)
  }
  return spreads
}

/** Where the form on a screen ends: the row after its last row that is not flat (`spreads` from rowSpreads), or 0 when none is. */
export function formEnd(spreads) {
  for (let row = spreads.length - 1; row >= 0; row--) {
    if (spreads[row] > FLAT_ROW) return row + 1
  }
  return 0
}

// A capture scaled to `width` as scaledPng scales it, in grey, a byte a pixel.
function grayCapture(file, width) {
  const result = spawnSync('magick', [`${file}[0]`, '-filter', 'Lanczos', '-resize', `${width}x`, '-colorspace', 'Gray', '-depth', '8', 'gray:-'], { maxBuffer: 64 * 1024 * 1024, timeout: 60_000 })
  if (result.error || result.status !== 0) throw new Error(`magick could not read a hero capture: ${result.error?.message || result.stderr}`)
  return result.stdout
}

/**
 * How much bare ground the capture `file` shows on a screen `width` pixels
 * wide and `height` tall, under the end of its form.
 */
export function bareGround(file, { width, height }) {
  return height - formEnd(rowSpreads(grayCapture(file, width), width).slice(0, height))
}

// A capture with the top corners of its screen cut round: drawn here, and not
// clipped by the browser, whose clip edges came out a little different from one
// render to the next.
function roundedTop(png) {
  const r = SCREEN_RADIUS
  const mask = ['(', '+clone', '-alpha', 'extract', '-draw', `fill black polygon 0,0 0,${r} ${r},0 fill white circle ${r},${r} ${r},0`, '(', '+clone', '-flop', ')', '-compose', 'Multiply', '-composite', ')']
  const result = spawnSync('magick', ['png:-', ...mask, '-alpha', 'off', '-compose', 'CopyOpacity', '-composite', '-strip', 'PNG32:-'], { input: png, maxBuffer: 64 * 1024 * 1024 })
  if (result.error || result.status !== 0) throw new Error(`magick could not round a hero capture: ${result.error?.message || result.stderr}`)
  return result.stdout
}

/**
 * The phone captures `files` (public paths, the front one first) as the hero
 * draws them: each scaled with Lanczos to the width of its screen and its top
 * corners cut round, so the browser only places them, pixel for pixel. Scaled
 * and clipped by the browser, they came out a little different on each render.
 * A form that ends on its screen, above the bare ground of its page, fails it.
 */
export function heroImages(files) {
  const widths = heroScreenWidths(files.length)
  const heights = heroScreenHeights(files.length)
  return files.map((src, index) => {
    const file = publicFile(src)
    const bare = bareGround(file, { width: widths[index], height: heights[index] })
    if (bare > BARE_LIMIT) throw new Error(`${src}: its form ends ${bare} px above the hero's bottom edge, and its screen shows bare ground under it; show a template whose form fills the screen`)
    return imageDataUrl(roundedTop(scaledPng(file, { width: widths[index] })), 'png')
  })
}

/** A hero's HTML: `images` are two or three phone captures from heroImages, the front one first. */
export function heroHtml({ images }) {
  const slots = CASCADE[images?.length]
  if (!slots) throw new Error(`a hero shows two or three phones, not ${images?.length}`)
  const { width, height } = PAGE_HERO_SIZE
  const phones = images.map((src, index) => {
    const slot = slots[index]
    const style = `left:${slot.left}px;top:${slot.top}px;width:${slot.width}px;height:${height - slot.top + 60}px;z-index:${slots.length - index};`
    return `<div class="device" style="${style}"><img alt="" src="${src}"></div>`
  })
  return `<!doctype html>
<html lang="he" dir="rtl">
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: ${width}px; height: ${height}px; overflow: hidden; }
  body {
    position: relative;
    background:
      radial-gradient(640px 480px at 74% 14%, rgba(37, 99, 235, 0.16), transparent 70%),
      radial-gradient(560px 420px at 16% 94%, rgba(56, 189, 248, 0.14), transparent 70%),
      linear-gradient(160deg, #f6f8ff 0%, #e8eeff 100%);
  }
  .device {
    position: absolute;
    padding: ${BEZEL}px ${BEZEL}px 0;
    border-radius: ${SCREEN_RADIUS + BEZEL}px ${SCREEN_RADIUS + BEZEL}px 0 0;
    background: #111827;
    box-shadow: 0 1px 2px rgba(15, 23, 42, 0.12), 0 16px 32px -12px rgba(15, 23, 42, 0.32), 0 48px 96px -24px rgba(30, 64, 175, 0.38);
  }
  .device img { display: block; width: 100%; height: auto; }
</style>
</head>
<body>${phones.join('')}</body>
</html>`
}

/** Renders a hero's HTML to a 1200×900 PNG. */
export async function renderHero(browser, html) {
  const page = await browser.newPage({ viewport: { ...PAGE_HERO_SIZE }, deviceScaleFactor: 1 })
  try {
    await page.setContent(html, { waitUntil: 'load' })
    const drawn = await page.evaluate(() => Promise.all([...document.images].map(image => image.decode().then(() => image.naturalWidth > 0, () => false))))
    if (!drawn.length || drawn.includes(false)) throw new Error('a phone capture of the hero did not load')
    const short = await page.evaluate(() => [...document.images].some(image => image.getBoundingClientRect().bottom < window.innerHeight))
    if (short) throw new Error('a phone capture of the hero ends above the bottom edge, so its screen shows a gap')
    return await page.screenshot({ type: 'png', clip: { x: 0, y: 0, ...PAGE_HERO_SIZE } })
  } finally {
    await page.close()
  }
}

/**
 * Draws the hero of a card page (families/cards.mjs, `page.heroSources`) and
 * encodes it as the figure PAGE_HERO_FIGURE_ID, with `words` (its alt text and
 * caption) from the page's facts.
 */
export async function renderHeroFigure(browser, page, words) {
  const sources = page.heroSources
  if (!sources?.files?.length) throw new Error(`${page.path}: no hero to draw`)
  if (sources.problems.length) throw new Error(`${page.path}: ${sources.problems.join('; ')}`)
  if (!words?.alt || !words?.caption) throw new Error(`${page.path}: the hero has no alt text or caption`)
  const png = await renderHero(browser, heroHtml({ images: heroImages(sources.files) }))
  const sourceType = 'composite'
  const encoded = encodeFigure(png, { path: page.path, figureId: PAGE_HERO_FIGURE_ID, sourceType, widths: HERO_WIDTHS, budgets: HERO_BUDGETS })
  return {
    figure: {
      id: PAGE_HERO_FIGURE_ID,
      alt: words.alt,
      caption: words.caption,
      width: encoded.width,
      height: encoded.height,
      sourceType,
      files: encoded.files,
    },
    warnings: encoded.warnings,
  }
}
