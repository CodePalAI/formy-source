// Draws the card of a page from its entry in data/seo/page-image-cards/
// (families/cards.mjs): the visual's sources read from the repository, the
// card rendered in the browser, and a blog post's cover encoded from the same
// picture. Nothing here visits the site.
import { readFileSync } from 'node:fs'
import { extname } from 'node:path'

import { PAGE_CARD_SIZE, PAGE_COVER_FIGURE_ID, PAGE_IMAGE_SCHEMA } from '../../../../lib/seo/page-images.js'
import { VISUAL_LAYOUT, cardHtml, imageDataUrl, renderCard } from '../card.mjs'
import { encodeCard, encodeCover, imageSize, scaledPng } from '../encode.mjs'
import { drawnWords, publicFile, rendererVersion } from '../lib.mjs'
import { pageWords, wordFacts } from './cards.mjs'

const format = src => extname(src).slice(1)

/**
 * The visual of a card, ready for cardHtml: its kind, and each image as a
 * data URL at the size the card shows it. A screenshot is cut to its crop and
 * scaled with Lanczos here, so the browser draws it at its own pixels.
 */
export function cardVisual(page) {
  const visual = page.entry?.visual
  if (!visual) return { visual: null, warnings: [] }
  if (visual.code !== undefined) return { visual: { kind: 'code', code: visual.code }, warnings: [] }
  if (page.sources.problems.length) throw new Error(`${page.path}: ${page.sources.problems.join('; ')}`)
  if (visual.phone !== undefined || visual.phones !== undefined) {
    const images = page.sources.files.map(src => imageDataUrl(readFileSync(publicFile(src)), format(src)))
    return images.length === 1
      ? { visual: { kind: 'tall', images }, warnings: [] }
      : { visual: { kind: 'phones', images }, warnings: [] }
  }
  const file = publicFile(visual.shot)
  const size = imageSize(file)
  const crop = visual.crop || [0, 0, size.width, size.height]
  if (crop[0] + crop[2] > size.width || crop[1] + crop[3] > size.height) {
    throw new Error(`${page.path}: the crop [${crop.join(', ')}] runs outside ${visual.shot} (${size.width}×${size.height})`)
  }
  const wide = crop[2] >= crop[3]
  const width = wide ? VISUAL_LAYOUT.wide.width : 400
  const warnings = crop[2] < width * 0.9 ? [`${page.path}: ${visual.shot} is cut to ${crop[2]} px and shown at ${width}, so it is scaled up`] : []
  const png = scaledPng(file, { crop: visual.crop || null, width })
  const scaled = pngSize(png)
  if (wide && scaled.height > PAGE_CARD_SIZE.height - 2 * VISUAL_LAYOUT.wide.inset) {
    throw new Error(`${page.path}: ${visual.shot} is too tall for the card's panel; crop it wider`)
  }
  return { visual: { kind: wide ? 'wide' : 'tall', images: [imageDataUrl(png, 'png')], height: scaled.height }, warnings }
}

// A PNG's size, from its header.
const pngSize = png => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) })

/** Renders a card page: its record and its facts, as render.mjs writes them. */
export async function renderCardPage(browser, page) {
  if (!page.entry) throw new Error(`${page.path}: ${page.missing || 'no card entry'}`)
  const facts = wordFacts(page)
  const words = pageWords(facts)
  const { visual, warnings } = cardVisual(page)
  const { png, lines } = await renderCard(browser, cardHtml({
    kicker: words.card.kicker,
    headline: words.card.headline,
    sub: words.card.sub,
    footer: page.footer,
    accent: page.accent,
    visual,
    lang: page.entry.lang === 'en' ? 'en' : 'he',
  }))
  const sourceType = visual && visual.kind !== 'code' ? 'composite' : 'digitalCreation'
  const card = encodeCard(png, { path: page.path, sourceType })
  warnings.push(...card.warnings)

  const figures = []
  if (page.cover) {
    const cover = encodeCover(png, { path: page.path, sourceType })
    warnings.push(...cover.warnings)
    figures.push({
      id: PAGE_COVER_FIGURE_ID,
      alt: words.figures[PAGE_COVER_FIGURE_ID].alt,
      width: cover.width,
      height: cover.height,
      sourceType,
      files: cover.files,
    })
  }

  return {
    data: {
      schema: PAGE_IMAGE_SCHEMA,
      path: page.path,
      inputs: { content: page.content, renderer: rendererVersion() },
      card: { ...card.card, alt: words.card.alt },
      figures,
    },
    facts: { facts, drawn: drawnWords(words.card), lines },
    warnings,
  }
}
