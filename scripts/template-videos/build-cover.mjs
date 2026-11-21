#!/usr/bin/env node
// Builds a template's cover from its master still: the seven files
// client/lib/templates/template-cover.js names (AVIF, WebP and JPG at
// 1280x720 and 640x360, and the 1200x630 og:image), each at the highest
// quality on its ladder that fits its byte budget; their version; and the data
// file client/data/templates/covers/<slug>.json. Every file carries the IPTC
// field that says a trained algorithm made it, and no other metadata.
// Workflow and fields: client/data/templates/README.md, "The cover".
//
//   node scripts/template-videos/build-cover.mjs <slug> --master <png> --alt <text> --out <dir>
//
// Deterministic: the same master and alt through the same encoders give the
// same bytes, version and data file, so a rerun changes nothing. It never
// uploads; upload-media.mjs does, when the template ships.
//
// Needs ImageMagick 7 (magick), libwebp (cwebp, webpmux) and libavif
// (avifenc): brew install imagemagick webp libavif.

import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { TEMPLATE_COVER_SCHEMA, TEMPLATE_COVER_VARIANTS, templateCoverBasenames } from '../../client/lib/templates/template-cover.js'
import { validateTemplateCover } from '../../client/lib/templates/template-page-validation.js'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
export const COVER_DATA_DIR = join(repoRoot, 'client/data/templates/covers')
const CONTENT_DIR = join(repoRoot, 'client/data/templates/content')

export const DIGITAL_SOURCE_TYPE = 'http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia'

// The whole metadata of every file: one XMP packet with the IPTC digital
// source type. The begin attribute holds a byte order mark, as XMP requires.
export const COVER_XMP = [
  '<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>',
  '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
  + '<rdf:Description rdf:about="" xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/"'
  + ` Iptc4xmpExt:DigitalSourceType="${DIGITAL_SOURCE_TYPE}"/></rdf:RDF></x:xmpmeta>`,
  '<?xpacket end="r"?>',
  '',
].join('\n')

// Qualities tried from the left until a file fits its budget. A file that
// fits at none keeps the last; past the og:image limit that is an error.
export const QUALITY_LADDERS = Object.freeze({
  avif: Object.freeze([62, 58, 54, 50, 46, 42]),
  webp: Object.freeze([80, 75, 70, 65, 60, 55]),
  jpg: Object.freeze([82, 78, 74, 70, 66, 62]),
  og: Object.freeze([84, 80, 76, 72, 68, 64, 60]),
})

export const ladderFor = variant => QUALITY_LADDERS[variant.key === 'og' ? 'og' : variant.format]

export const MASTER = Object.freeze({ width: 2560, height: 1440, minWidth: 2048, minHeight: 1152, ratioTolerance: 0.005 })

const TOOLS = Object.freeze([
  { name: 'magick', versionArgs: ['-version'], install: 'brew install imagemagick' },
  { name: 'cwebp', versionArgs: ['-version'], install: 'brew install webp' },
  { name: 'webpmux', versionArgs: ['-version'], install: 'brew install webp' },
  { name: 'avifenc', versionArgs: ['--version'], install: 'brew install libavif' },
])

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

const USAGE = `Usage:
  node scripts/template-videos/build-cover.mjs <slug> --master <png> --alt <text> --out <dir> [options]

  Encodes the seven cover files of <slug> from its master into <dir> and
  writes client/data/templates/covers/<slug>.json. Upload the files with
  upload-media.mjs when the template ships.

Options:
  --master <png>     The master still: a 16:9 sRGB PNG, 2560x1440 (2048x1152
                     at least).
  --alt <text>       What the cover visibly shows, in Hebrew, 30-120
                     characters. Default: the alt of the existing data file.
  --alt-file <path>  Read the alt from a UTF-8 text file instead.
  --out <dir>        Where the seven files go.
  --data-dir <dir>   Where the data file goes. Default:
                     client/data/templates/covers.
  --dry-run          Encode and report; write nothing.
  --json             Print one JSON summary on stdout; messages go to stderr.
  --help             This text.

Exit codes: 0 built (warnings may be printed), 1 failed, 2 usage error.`

class UsageError extends Error {}

export function parseArgs(argv) {
  const options = { slug: null, master: null, alt: null, altFile: null, out: null, dataDir: COVER_DATA_DIR, dryRun: false, json: false, help: false }
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]
    const value = () => {
      const next = argv[++index]
      if (next === undefined || next.startsWith('--')) throw new UsageError(`${arg} needs a value`)
      return next
    }
    if (arg === '--master') options.master = value()
    else if (arg === '--alt') options.alt = value()
    else if (arg === '--alt-file') options.altFile = value()
    else if (arg === '--out') options.out = value()
    else if (arg === '--data-dir') options.dataDir = value()
    else if (arg === '--dry-run') options.dryRun = true
    else if (arg === '--json') options.json = true
    else if (arg === '--help' || arg === '-h') options.help = true
    else if (arg.startsWith('--')) throw new UsageError(`unknown option ${arg}`)
    else if (options.slug === null) options.slug = arg
    else throw new UsageError(`one slug at a time; got "${options.slug}" and "${arg}"`)
  }
  if (options.help) return options
  if (!options.slug) throw new UsageError('give the template slug')
  if (!SLUG.test(options.slug)) throw new UsageError(`"${options.slug}" is not a template slug`)
  if (!options.master) throw new UsageError('--master is required')
  if (options.alt !== null && options.altFile !== null) throw new UsageError('give --alt or --alt-file, not both')
  if (!options.out && !options.dryRun) throw new UsageError('--out is required')
  return options
}

// What the master must be, from `magick identify` and its ICC description.
export function masterProblems({ format, width, height, colorspace, opaque, icc = '' }) {
  const errors = []
  const warnings = []
  if (format !== 'PNG') errors.push(`the master is ${format || 'not an image'}, not a PNG`)
  if (!(width > 0 && height > 0)) {
    errors.push('the master has no readable size')
    return { errors, warnings }
  }
  if (Math.abs(width / height / (16 / 9) - 1) > MASTER.ratioTolerance) {
    errors.push(`the master is ${width}x${height}, not 16:9`)
  }
  if (width < MASTER.minWidth || height < MASTER.minHeight) {
    errors.push(`the master is ${width}x${height}, under the ${MASTER.minWidth}x${MASTER.minHeight} minimum`)
  }
  else if (width < MASTER.width || height < MASTER.height) {
    warnings.push(`the master is ${width}x${height}, under ${MASTER.width}x${MASTER.height}: record any upscale in the provenance`)
  }
  if (!['sRGB', 'Gray'].includes(colorspace)) errors.push(`the master is in ${colorspace || 'an unknown colour space'}; export it as sRGB`)
  if (icc && !/\bsRGB\b/i.test(icc)) errors.push(`the master carries the ICC profile "${icc}"; export it as sRGB`)
  if (opaque !== 'True') errors.push('the master has transparent pixels; flatten it onto its background')
  return { errors, warnings }
}

// The first eight hex characters of SHA-256 over the seven files in the
// order TEMPLATE_COVER_VARIANTS lists them.
export function coverVersion(buffers) {
  const hash = createHash('sha256')
  for (const buffer of buffers) hash.update(buffer)
  return hash.digest('hex').slice(0, 8)
}

export function coverDataFile({ slug, version, alt, bytes }) {
  const ordered = Object.fromEntries(TEMPLATE_COVER_VARIANTS.map(variant => [variant.key, bytes[variant.key]]))
  return `${JSON.stringify({ schema: TEMPLATE_COVER_SCHEMA, slug, version, alt, bytes: ordered }, null, 2)}\n`
}

/**
 * Encodes at each quality of `ladder` until `encode(quality)` returns a size
 * within `budget`. Returns that quality and size, or the last tried and
 * `fits: false`.
 */
export function fitQuality(ladder, budget, encode) {
  let last = null
  for (const quality of ladder) {
    last = { quality, size: encode(quality) }
    if (last.size <= budget) return { ...last, fits: true }
  }
  return { ...last, fits: false }
}

// The commands that write `output` from the PNG `input` at `quality`.
export function encodeCommands(format, { input, output, quality, xmp, scratch }) {
  if (format === 'jpg') {
    return [['magick', [input, '-strip', '-sampling-factor', '4:2:0', '-interlace', 'JPEG', '-quality', String(quality), '-define', 'jpeg:optimize-coding=true', '-profile', xmp, output]]]
  }
  if (format === 'webp') {
    return [
      ['cwebp', ['-quiet', '-q', String(quality), '-m', '6', '-sharp_yuv', '-metadata', 'none', input, '-o', scratch]],
      ['webpmux', ['-set', 'xmp', xmp, scratch, '-o', output]],
    ]
  }
  if (format === 'avif') {
    return [['avifenc', ['-q', String(quality), '-s', '4', '-y', '420', '-j', 'all', '--ignore-icc', '--ignore-exif', '--xmp', xmp, input, output]]]
  }
  throw new Error(`no encoder for ${format}`)
}

// Scales the master to cover width x height and crops the centre.
export function resizeCommand(master, output, { width, height }) {
  return ['magick', [`${master}[0]`, '-filter', 'Lanczos', '-resize', `${width}x${height}^`, '-gravity', 'center', '-extent', `${width}x${height}`, '-strip', `PNG24:${output}`]]
}

export function runTool(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  if (result.error?.code === 'ENOENT') return { code: 127, stdout: '', stderr: `${command}: not found` }
  if (result.error) return { code: 1, stdout: '', stderr: result.error.message }
  return { code: result.status ?? 1, stdout: result.stdout || '', stderr: result.stderr || '' }
}

function must(exec, command, args) {
  const result = exec(command, args)
  if (result.code !== 0) {
    throw new Error(`${command} failed (exit ${result.code}): ${(result.stderr || result.stdout).trim().split('\n').slice(-3).join(' ')}`)
  }
  return result
}

export function missingTools(exec) {
  return TOOLS.filter(tool => exec(tool.name, tool.versionArgs).code === 127)
}

export function readMaster(path, exec) {
  const identify = must(exec, 'magick', ['identify', '-format', '%m|%w|%h|%[colorspace]|%[opaque]', `${path}[0]`]).stdout.trim()
  const [format, width, height, colorspace, opaque] = identify.split('|')
  // Prints nothing (and a warning) for a master without an ICC profile.
  const icc = exec('magick', [`${path}[0]`, '-format', '%[icc:description]', 'info:']).stdout.trim()
  return { format, width: Number(width), height: Number(height), colorspace, opaque, icc }
}

function resolveAlt(options, dataPath) {
  if (options.altFile !== null) return readFileSync(options.altFile, 'utf8').trim()
  if (options.alt !== null) return options.alt.trim()
  if (existsSync(dataPath)) {
    const alt = JSON.parse(readFileSync(dataPath, 'utf8'))?.alt
    if (typeof alt === 'string') return alt.trim()
  }
  throw new UsageError(`--alt is required: ${relative(repoRoot, dataPath)} has no alt to reuse`)
}

const kb = size => `${(size / 1000).toFixed(1)} KB`

/**
 * The whole build. Returns { code, summary }: `summary` is what --json prints.
 * `exec(command, args)` runs a tool ({ code, stdout, stderr }); tests stub it,
 * and may point `options.contentDir` somewhere other than the catalog.
 */
export function buildCover(options, { exec = runTool, log = console.error } = {}) {
  const summary = { ok: false, slug: options.slug, version: null, alt: null, dryRun: options.dryRun, master: null, files: [], dataFile: null, errors: [], warnings: [], upload: null }
  const fail = (messages) => {
    summary.errors.push(...messages)
    for (const message of messages) log(`error: ${message}`)
    return { code: 1, summary }
  }
  const warn = (message) => {
    summary.warnings.push(message)
    log(`warning: ${message}`)
  }

  const dataPath = join(options.dataDir, `${options.slug}.json`)
  summary.dataFile = relative(repoRoot, dataPath)
  let alt
  try {
    alt = resolveAlt(options, dataPath)
  }
  catch (error) {
    const result = fail([error.message])
    return error instanceof UsageError ? { ...result, code: 2 } : result
  }
  summary.alt = alt

  // Every complaint the file would get except about bytes, before encoding.
  const placeholderBytes = Object.fromEntries(TEMPLATE_COVER_VARIANTS.map(variant => [variant.key, 1]))
  const early = validateTemplateCover({ schema: TEMPLATE_COVER_SCHEMA, slug: options.slug, version: '00000000', alt, bytes: placeholderBytes }, { slug: options.slug })
  if (early.errors.length) return fail(early.errors)
  for (const warning of early.warnings) warn(warning)
  const contentDir = options.contentDir ?? CONTENT_DIR
  if (existsSync(contentDir) && !existsSync(join(contentDir, `${options.slug}.json`))) {
    warn(`${relative(repoRoot, contentDir)} has no ${options.slug}.json: is the slug right?`)
  }

  const missing = missingTools(exec)
  if (missing.length) {
    return fail(missing.map(tool => `${tool.name} is not installed (${tool.install})`))
  }

  if (!existsSync(options.master) || !statSync(options.master).isFile()) return fail([`${options.master}: no such file`])
  const masterBytes = readFileSync(options.master)
  let master
  try {
    master = readMaster(options.master, exec)
  }
  catch (error) {
    return fail([error.message])
  }
  summary.master = { path: options.master, sha256: createHash('sha256').update(masterBytes).digest('hex'), bytes: masterBytes.length, width: master.width, height: master.height }
  const checked = masterProblems(master)
  if (checked.errors.length) return fail(checked.errors)
  for (const warning of checked.warnings) warn(warning)

  const work = mkdtempSync(join(tmpdir(), 'formy-cover-'))
  try {
    const xmp = join(work, 'cover.xmp')
    writeFileSync(xmp, COVER_XMP)

    const scaled = new Map()
    for (const variant of TEMPLATE_COVER_VARIANTS) {
      const size = `${variant.width}x${variant.height}`
      if (scaled.has(size)) continue
      const output = join(work, `${size}.png`)
      must(exec, ...resizeCommand(options.master, output, variant))
      scaled.set(size, output)
    }

    const chosen = []
    for (const variant of TEMPLATE_COVER_VARIANTS) {
      const input = scaled.get(`${variant.width}x${variant.height}`)
      const outputOf = quality => join(work, `${variant.key}-q${quality}.${variant.format}`)
      const fit = fitQuality(ladderFor(variant), variant.budget, (quality) => {
        const output = outputOf(quality)
        for (const [command, args] of encodeCommands(variant.format, { input, output, quality, xmp, scratch: join(work, `${variant.key}-q${quality}.raw.${variant.format}`) })) {
          must(exec, command, args)
        }
        return statSync(output).size
      })
      if (!fit.fits) {
        const message = `${variant.key} is ${kb(fit.size)} at quality ${fit.quality}, over its ${kb(variant.budget)} budget`
        if (variant.limit && fit.size > variant.limit) return fail([`${message} and the ${kb(variant.limit)} limit: simplify the master`])
        warn(message)
      }
      chosen.push({ variant, path: outputOf(fit.quality), quality: fit.quality, size: fit.size, fits: fit.fits })
    }

    const buffers = chosen.map(file => readFileSync(file.path))
    const version = coverVersion(buffers)
    const names = templateCoverBasenames(options.slug, version)
    const bytes = Object.fromEntries(chosen.map(file => [file.variant.key, file.size]))
    const data = { schema: TEMPLATE_COVER_SCHEMA, slug: options.slug, version, alt, bytes }
    const validation = validateTemplateCover(data, { slug: options.slug })
    if (validation.errors.length) return fail(validation.errors)
    summary.version = version

    const out = options.out ? resolve(options.out) : null
    summary.files = chosen.map(({ variant, quality, size, fits }) => ({
      key: variant.key,
      name: names[variant.key],
      path: out ? join(out, names[variant.key]) : null,
      format: variant.format,
      width: variant.width,
      height: variant.height,
      bytes: size,
      budget: variant.budget,
      quality,
      overBudget: !fits,
    }))

    // Names carry the version, so a different file under one is a collision.
    const clashes = out
      ? chosen.filter((file, index) => existsSync(summary.files[index].path) && !readFileSync(summary.files[index].path).equals(buffers[index]))
      : []
    if (clashes.length) return fail(clashes.map(file => `${join(out, names[file.variant.key])} exists with other bytes; not overwriting it`))

    const dataText = coverDataFile(data)
    const dataChanged = !existsSync(dataPath) || readFileSync(dataPath, 'utf8') !== dataText
    if (!options.dryRun) {
      mkdirSync(out, { recursive: true })
      chosen.forEach((file, index) => {
        if (!existsSync(summary.files[index].path)) copyFileSync(file.path, summary.files[index].path)
      })
      mkdirSync(options.dataDir, { recursive: true })
      if (dataChanged) writeFileSync(dataPath, dataText)
    }

    for (const file of summary.files) {
      log(`${file.overBudget ? 'over' : 'ok  '}  ${file.name}  ${file.width}x${file.height}  q${file.quality}  ${kb(file.bytes)} of ${kb(file.budget)}`)
    }
    const dataNote = dataChanged ? `${options.dryRun ? 'would write' : 'wrote'} ${summary.dataFile}` : `${summary.dataFile} unchanged`
    log(`version ${version}; ${dataNote}${options.dryRun ? ' (dry run: nothing written)' : ''}`)
    if (out) {
      summary.upload = `node scripts/template-videos/upload-media.mjs ${summary.files.map(file => relative(process.cwd(), file.path)).join(' ')}`
      if (!options.dryRun) log(`upload when the template ships:\n  ${summary.upload}`)
    }
    summary.ok = true
    return { code: 0, summary }
  }
  catch (error) {
    return fail([error.message])
  }
  finally {
    rmSync(work, { recursive: true, force: true })
  }
}

export function run(argv, { exec = runTool, stdout = text => process.stdout.write(text), log = console.error } = {}) {
  let options
  try {
    options = parseArgs(argv)
  }
  catch (error) {
    if (!(error instanceof UsageError)) throw error
    log(`${error.message}\n\n${USAGE}`)
    return 2
  }
  if (options.help) {
    log(USAGE)
    return 0
  }
  const { code, summary } = buildCover(options, { exec, log })
  if (options.json) stdout(`${JSON.stringify(summary, null, 2)}\n`)
  return code
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = run(process.argv.slice(2))
}
