#!/usr/bin/env node
// Writes YouTube ids into client/data/templates/videos/<slug>.json once the
// template videos are on the channel. The input is a JSON object of slug → the
// video's id, or any YouTube URL of it (watch, youtu.be, shorts, embed,
// Studio). With an id, the template's page links the video on YouTube
// ("צפייה ביוטיוב"), and its VideoObject and sitemap entry name the YouTube
// player too (client/data/templates/README.md, "YouTube").
//
//   node scripts/template-videos/set-youtube-ids.mjs [--replace] [--dry-run] <ids.json | ->
//
// All or nothing: every entry is checked first (the slug has a data file, the
// id is an 11-character YouTube id that no other template holds, the file
// still validates), and one bad entry writes nothing. Idempotent: an id a
// file already holds is left as it is, byte for byte. Changing an id a file
// already holds needs --replace, and so does null, which takes it off.

import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { TEMPLATE_CONTENT_SLUG, TEMPLATE_VIDEOS_DIR } from '../../client/lib/templates/template-content-files.mjs'
import { YOUTUBE_ID_PATTERN, templateVideoYoutubeId } from '../../client/lib/templates/template-video-data.js'
import { validateTemplateVideo } from '../../client/lib/templates/template-page-validation.js'

const USAGE = `Usage:
  node scripts/template-videos/set-youtube-ids.mjs [options] <ids.json | ->
      Write each slug's YouTube id into client/data/templates/videos/<slug>.json.
      The file (or stdin, for -) holds one JSON object:
        { "form-101": "dQw4w9WgXcQ", "form-116": "https://youtu.be/..." }

Options:
  --replace   Change an id a file already holds, or take it off (null).
  --dry-run   Report what would change; write nothing.
  --help      This text.`

const YOUTUBE_HOSTS = new Set(['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com'])

/** The 11-character id in `value`, an id or a YouTube URL of the video; null when there is none. */
export function youtubeIdFrom(value) {
  if (typeof value !== 'string') return null
  const text = value.trim()
  if (YOUTUBE_ID_PATTERN.test(text)) return text
  let url
  try {
    url = new URL(text)
  }
  catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const host = url.hostname.replace(/^www\./, '')
  let candidate = null
  if (host === 'youtu.be') candidate = url.pathname.split('/')[1]
  else if (host === 'studio.youtube.com') candidate = /^\/video\/([^/]+)/.exec(url.pathname)?.[1]
  else if (YOUTUBE_HOSTS.has(host)) {
    candidate = url.pathname === '/watch'
      ? url.searchParams.get('v')
      : /^\/(?:shorts|embed|live|v)\/([^/]+)/.exec(url.pathname)?.[1]
  }
  return candidate && YOUTUBE_ID_PATTERN.test(candidate) ? candidate : null
}

/**
 * `data` with `youtubeId` set to `id`: where the file had it (or its
 * `youtube_id` spelling, which this folds in), otherwise after `placement`,
 * where the contract's key order puts it.
 */
export function withYoutubeId(data, id) {
  const keys = Object.keys(data)
  const at = keys.includes('youtubeId') ? 'youtubeId' : keys.includes('youtube_id') ? 'youtube_id' : null
  const next = {}
  for (const key of keys) {
    if (key === at) next.youtubeId = id
    else if (key !== 'youtube_id') next[key] = data[key]
    if (!at && key === 'placement') next.youtubeId = id
  }
  if (!Object.hasOwn(next, 'youtubeId')) next.youtubeId = id
  return next
}

export const dataFileText = data => `${JSON.stringify(data, null, 2)}\n`

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'))
}

// The id every other data file holds, so two templates never share a video.
function idsHeldElsewhere(dir, slugs) {
  const held = new Map()
  for (const name of readdirSync(dir)) {
    const slug = name.replace(/\.json$/, '')
    if (!name.endsWith('.json') || slugs.has(slug)) continue
    try {
      const id = templateVideoYoutubeId(readJson(join(dir, name)))
      if (typeof id === 'string') held.set(id, slug)
    }
    catch {
      // A file that does not parse fails its own checks (template-page-files.test.ts).
    }
  }
  return held
}

/**
 * What writing `input` (slug → id, URL or null) into the files in `dir` would
 * change. `errors` lists every entry that stops the run; with any, nothing may
 * be written.
 */
export function planYoutubeIds(input, { dir = TEMPLATE_VIDEOS_DIR, replace = false } = {}) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { changes: [], errors: ['the input must be one JSON object of slug → YouTube id'] }
  }
  const changes = []
  const errors = []
  const slugs = new Set(Object.keys(input))
  const heldElsewhere = idsHeldElsewhere(dir, slugs)
  const claimed = new Map()

  for (const [slug, value] of Object.entries(input)) {
    const file = join(dir, `${slug}.json`)
    if (!TEMPLATE_CONTENT_SLUG.test(slug) || !existsSync(file)) {
      errors.push(`${slug}: no video data file client/data/templates/videos/${slug}.json`)
      continue
    }
    const to = value === null ? null : youtubeIdFrom(value)
    if (value !== null && !to) {
      errors.push(`${slug}: ${JSON.stringify(value)} is not an 11-character YouTube id or a YouTube URL of a video`)
      continue
    }
    if (to && heldElsewhere.has(to)) {
      errors.push(`${slug}: ${to} is already the video of ${heldElsewhere.get(to)}`)
      continue
    }
    if (to && claimed.has(to)) {
      errors.push(`${slug}: ${to} is also given for ${claimed.get(to)}`)
      continue
    }
    if (to) claimed.set(to, slug)

    let text
    let data
    try {
      text = readFileSync(file, 'utf8')
      data = JSON.parse(text)
    }
    catch (error) {
      errors.push(`${slug}: ${error.message}`)
      continue
    }
    const from = templateVideoYoutubeId(data)
    if (from !== null && from !== to && !replace) {
      errors.push(`${slug}: already has youtubeId ${from}; pass --replace to ${to ? `change it to ${to}` : 'take it off'}`)
      continue
    }
    const next = withYoutubeId(data, to)
    const problems = validateTemplateVideo(next, { slug }).errors
    if (problems.length) {
      errors.push(`${slug}: ${problems.join('; ')}`)
      continue
    }
    const nextText = dataFileText(next)
    const action = nextText === text ? 'unchanged' : from === null || from === to ? 'set' : to ? 'replaced' : 'removed'
    changes.push({ slug, file, from, to, action, text: nextText })
  }
  return { changes, errors }
}

export function parseArgs(argv) {
  const options = { replace: false, dryRun: false, help: false, input: null }
  for (const arg of argv) {
    if (arg === '--replace') options.replace = true
    else if (arg === '--dry-run') options.dryRun = true
    else if (arg === '--help' || arg === '-h') options.help = true
    else if (arg.startsWith('--')) throw new Error(`unknown option ${arg}`)
    else if (options.input !== null) throw new Error('give one input file')
    else options.input = arg
  }
  return options
}

export function run(argv, { log = console.log, dir = TEMPLATE_VIDEOS_DIR, readStdin = () => readFileSync(0, 'utf8') } = {}) {
  let options
  try {
    options = parseArgs(argv)
  }
  catch (error) {
    log(`${error.message}\n\n${USAGE}`)
    return 2
  }
  if (options.help) {
    log(USAGE)
    return 0
  }
  if (!options.input) {
    log(USAGE)
    return 2
  }

  let input
  try {
    input = JSON.parse(options.input === '-' ? readStdin() : readFileSync(resolve(options.input), 'utf8'))
  }
  catch (error) {
    log(`${options.input}: ${error.message}`)
    return 1
  }

  const { changes, errors } = planYoutubeIds(input, { dir, replace: options.replace })
  if (errors.length) {
    for (const error of errors) log(`FAILED    ${error}`)
    log(`${errors.length} failed; no file written`)
    return 1
  }

  const totals = { set: 0, replaced: 0, removed: 0, unchanged: 0 }
  for (const change of changes) {
    totals[change.action]++
    if (change.action !== 'unchanged' && !options.dryRun) writeFileSync(change.file, change.text)
    const detail = change.action === 'replaced' ? `${change.from} -> ${change.to}` : change.action === 'removed' ? change.from : change.to
    log(`${change.action.padEnd(9)} ${change.slug} ${detail}`)
  }
  log(`${options.dryRun ? 'dry run: ' : ''}${totals.set} set, ${totals.replaced} replaced, ${totals.removed} removed, ${totals.unchanged} unchanged`)
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = run(process.argv.slice(2))
}
