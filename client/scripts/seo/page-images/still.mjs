// Turns a product still (captures/, a full-viewport PNG taken on a local app
// stack) into a figure inside a blog post (docs/seo/images/README.md,
// "Figures inside blog posts"): checks that the still is the one its entry
// asks for, taken by the scene as it is now from a clean checkout, cuts the
// entry's crop out of it at the still's own pixels and encodes that as AVIF
// and WebP at the crop's CSS width and twice it, never wider than the still's
// pixels, each with Formy's IPTC credit as a screen capture (encode.mjs).
import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join, resolve } from 'node:path'

import { PAGE_BODY_FIGURE_SOURCE_TYPES } from '../../../lib/seo/page-images.js'
import { scenarioSources, stillScenario } from './captures/scenario.mjs'

export const STILLS_ROOT = process.env.FORMY_STILLS_OUT || join(homedir(), '.cache/formy-lanee/captures')

// A capture is a screen of text, mostly flat: at the top of the quality ladder
// (encode.mjs) the busiest still of the first run (the responses table, a
// 1x WebP of 0.115 bytes a pixel) takes about half of these. A busier crop
// comes down the ladder, and one too busy even at its foot (a photo, a
// gradient) fails the check. The 2x file has four times the pixels, but each
// says less, so it gets less per pixel.
export const STILL_DENSITY = Object.freeze({
  webp: Object.freeze({ 1: 0.24, 2: 0.12 }),
  avif: Object.freeze({ 1: 0.14, 2: 0.07 }),
})
const STILL_FLOOR = 6_000

/** A capture file's byte budget, from its format, its size and whether it is the 1x or the 2x file. */
export function stillBudget(format, { width, height }, scale) {
  return STILL_FLOOR + Math.round(width * height * STILL_DENSITY[format][scale])
}

/** The widths a crop is served at: its CSS width and twice it, never more than the still's pixels. */
export function stillWidths(crop, deviceScaleFactor) {
  return [1, 2].map(scale => crop.width * scale).filter(width => width <= crop.width * deviceScaleFactor)
}

/** The size of a PNG, from its header. */
export function pngSize(file) {
  const header = Buffer.alloc(24)
  const fd = openSync(file, 'r')
  try {
    readSync(fd, header, 0, 24, 0)
  } finally {
    closeSync(fd)
  }
  if (header.toString('latin1', 12, 16) !== 'IHDR') throw new Error(`${file} is not a PNG`)
  return { width: header.readUInt32BE(16), height: header.readUInt32BE(20) }
}

/**
 * The folder of a capture run: `latest` is the newest run under STILLS_ROOT
 * (FORMY_STILLS_OUT) that has a manifest.
 */
export function stillsFolder(value, root = STILLS_ROOT) {
  if (value !== 'latest') return resolve(value)
  const runs = existsSync(root)
    ? readdirSync(root).filter(name => existsSync(join(root, name, 'manifest.json'))).sort()
    : []
  if (!runs.length) throw new Error(`--stills latest: no capture run with a manifest.json under ${root}`)
  return join(root, runs.at(-1))
}

/** A run's manifest.json. */
export function readStills(folder) {
  const file = join(folder, 'manifest.json')
  if (!existsSync(file)) throw new Error(`${folder} has no manifest.json; capture the stills with captures/run-blog-stills.sh`)
  return JSON.parse(readFileSync(file, 'utf8'))
}

/**
 * Why a still of a run's manifest cannot become a figure with `crop`, as a
 * list of reasons (empty when it can). `scenario(commit)` is the scene that
 * takes the still at a commit (stillScenario), and `now` the scene now.
 */
export function stillProblems(manifest, id, crop, { folder, scenario, now, size }) {
  const still = (manifest?.stills || []).find(entry => entry.id === id)
  if (!still) return [`${folder} has no still ${id}`]
  const problems = []
  const scale = still.deviceScaleFactor
  const viewport = still.viewport || {}
  if (!(scale >= 1) || !(viewport.width > 0) || !(viewport.height > 0)) problems.push(`the manifest gives ${id} no viewport and device scale factor`)
  else {
    const pixels = size(join(folder, still.file))
    if (pixels.width !== viewport.width * scale || pixels.height !== viewport.height * scale) {
      problems.push(`${still.file} is ${pixels.width}x${pixels.height} pixels, not its viewport ${viewport.width}x${viewport.height} at ${scale}x`)
    }
    if (crop.x + crop.width > viewport.width || crop.y + crop.height > viewport.height) {
      problems.push(`the crop ${JSON.stringify(crop)} leaves the still's ${viewport.width}x${viewport.height} viewport`)
    }
  }
  if (!/^\d{4}-\d{2}-\d{2}T/.test(String(still.capturedAt || ''))) problems.push(`the manifest gives ${id} no capture time`)
  const commit = String(still.product?.commit || '')
  if (!/^[0-9a-f]{40}$/.test(commit)) problems.push(`the manifest gives ${id} no commit of the stack`)
  if (still.product?.worktreeClean !== true || (manifest.product?.commit === commit && manifest.product?.uncommitted?.length)) {
    problems.push(`${id} was taken from a checkout with uncommitted changes, so no commit says what made it`)
  }
  if (!problems.length) {
    const then = scenario(commit)
    if (!then || !now || then.hash !== now.hash) {
      problems.push(`${id} was taken by the scene as it was at ${commit.slice(0, 9)}, and the scene that takes it has changed since; capture it again`)
    }
  }
  return problems
}

/**
 * The figure files of still `id` of the run in `folder`, cut to `crop` (CSS
 * px): `{ files, width, height, warnings, capturedAt, stackCommit,
 * captureRun }`. Throws with every reason when the still cannot be used.
 */
export async function importStill({ folder, id, crop, path, figureId }) {
  // The encoders load only here, so the check can read the budgets above.
  const { encodeFigure, scaledPng } = await import('./encode.mjs')
  const manifest = readStills(folder)
  const scenario = commit => {
    try {
      return stillScenario(id, scenarioSources(commit))
    } catch {
      return null
    }
  }
  const problems = stillProblems(manifest, id, crop, { folder, scenario, now: stillScenario(id), size: pngSize })
  if (problems.length) throw new Error(`${path}#${figureId}: ${problems.join('; ')}`)
  const still = manifest.stills.find(entry => entry.id === id)
  const scale = still.deviceScaleFactor
  const widths = stillWidths(crop, scale)
  const png = scaledPng(join(folder, still.file), {
    crop: [crop.x * scale, crop.y * scale, crop.width * scale, crop.height * scale],
    width: crop.width * scale,
  })
  const budgets = Object.fromEntries(['webp', 'avif'].map(format => [format, Object.fromEntries(widths.map((width, index) => [
    width,
    stillBudget(format, { width, height: crop.height * (index + 1) }, index + 1),
  ]))]))
  const encoded = encodeFigure(png, { path, figureId, sourceType: PAGE_BODY_FIGURE_SOURCE_TYPES.capture, widths, budgets })
  return {
    ...encoded,
    capturedAt: still.capturedAt.slice(0, 10),
    stackCommit: still.product.commit,
    captureRun: basename(folder),
  }
}
