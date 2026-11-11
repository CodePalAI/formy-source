// Encodes a captured PNG into the files a page serves: the figure's AVIF and
// WebP at two widths, and the card's JPEG, each with Formy's IPTC credit in
// XMP and named after its own bytes. Uses the encoders of the template covers
// (scripts/template-videos/build-cover.mjs).
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { encodeCommands, fitQuality, runTool } from '../../../../scripts/template-videos/build-cover.mjs'
import { pageImageXmp } from '../../../lib/seo/image-metadata.js'
import { PAGE_CARD_SIZE, PAGE_CARD_TYPE, PAGE_FIGURE_TYPES, pageCardFileName, pageFigureFileName } from '../../../lib/seo/page-images.js'
import { contentHash, publicFile } from './lib.mjs'

// Byte budgets: a figure is a phone screen of mostly white space and text, and
// a card is one small JPEG that every network fetches quickly.
export const FIGURE_WIDTHS = Object.freeze([390, 780])
const BUDGETS = Object.freeze({
  webp: { 390: 45_000, 780: 110_000 },
  avif: { 390: 35_000, 780: 85_000 },
  jpg: 160_000,
})
const LADDERS = Object.freeze({
  webp: [84, 80, 76, 72, 68, 64],
  avif: [64, 60, 56, 52, 48, 44],
  jpg: [86, 82, 78, 74, 70, 66, 62],
})

function must(command, args) {
  const result = runTool(command, args)
  if (result.code !== 0) {
    throw new Error(`${command} failed (exit ${result.code}): ${(result.stderr || result.stdout).trim().split('\n').slice(-3).join(' ')}`)
  }
  return result
}

export function imageSize(path) {
  const [width, height] = must('magick', ['identify', '-format', '%w %h', `${path}[0]`]).stdout.trim().split(' ').map(Number)
  return { width, height }
}

function encodeWithin(format, { input, budget, xmp, scratchDir, name }) {
  const output = join(scratchDir, `${name}.${format}`)
  const scratch = join(scratchDir, `${name}.scratch.${format}`)
  const fit = fitQuality(LADDERS[format], budget, (quality) => {
    for (const [command, args] of encodeCommands(format, { input, output, quality, xmp, scratch })) must(command, args)
    return statSync(output).size
  })
  return { path: output, quality: fit.quality, fits: fit.fits, bytes: fit.size }
}

function withScratch(work) {
  const dir = mkdtempSync(join(tmpdir(), 'formy-page-images-'))
  try {
    return work(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function place(src, path) {
  const target = publicFile(src)
  mkdirSync(join(target, '..'), { recursive: true })
  writeFileSync(target, readFileSync(path))
}

/**
 * The figure files of `png` (a phone capture at 2x): AVIF and WebP at each of
 * FIGURE_WIDTHS, written under public/ and described as the data file lists them.
 */
export function encodeFigure(png, { path, figureId, sourceType }) {
  return withScratch((dir) => {
    const master = join(dir, 'master.png')
    writeFileSync(master, png)
    const xmp = join(dir, 'credit.xmp')
    writeFileSync(xmp, pageImageXmp(sourceType))
    const size = imageSize(master)
    const files = []
    const warnings = []
    for (const width of FIGURE_WIDTHS) {
      const height = Math.round(size.height * width / size.width)
      const resized = join(dir, `w${width}.png`)
      must('magick', [master, '-filter', 'Lanczos', '-resize', `${width}x${height}!`, '-strip', `PNG24:${resized}`])
      for (const format of ['avif', 'webp']) {
        const encoded = encodeWithin(format, { input: resized, budget: BUDGETS[format][width], xmp, scratchDir: dir, name: `w${width}` })
        if (!encoded.fits) warnings.push(`${path} ${figureId} ${format} ${width}w is ${encoded.bytes} bytes, over its ${BUDGETS[format][width]} budget`)
        const bytes = readFileSync(encoded.path)
        const src = pageFigureFileName(path, figureId, width, contentHash(bytes), format)
        place(src, encoded.path)
        files.push({ src, type: PAGE_FIGURE_TYPES[format], width, height, bytes: bytes.length })
      }
    }
    const largest = files.filter(file => file.width === Math.max(...FIGURE_WIDTHS))[0]
    return { files, width: largest.width, height: largest.height, warnings }
  })
}

/** The card JPEG of `png` (1200×630), written under public/. */
export function encodeCard(png, { path, sourceType }) {
  return withScratch((dir) => {
    const input = join(dir, 'card.png')
    writeFileSync(input, png)
    const size = imageSize(input)
    if (size.width !== PAGE_CARD_SIZE.width || size.height !== PAGE_CARD_SIZE.height) {
      throw new Error(`${path}: the card rendered at ${size.width}×${size.height}`)
    }
    const xmp = join(dir, 'credit.xmp')
    writeFileSync(xmp, pageImageXmp(sourceType))
    const encoded = encodeWithin('jpg', { input, budget: BUDGETS.jpg, xmp, scratchDir: dir, name: 'card' })
    const bytes = readFileSync(encoded.path)
    const src = pageCardFileName(path, contentHash(bytes))
    place(src, encoded.path)
    return {
      card: { src, type: PAGE_CARD_TYPE, width: size.width, height: size.height, bytes: bytes.length, sourceType },
      warnings: encoded.fits ? [] : [`${path} card is ${bytes.length} bytes, over its ${BUDGETS.jpg} budget`],
    }
  })
}
