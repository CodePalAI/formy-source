#!/usr/bin/env node
// Uploads template media (the MP4s and posters named in
// client/data/templates/videos/<slug>.json, and the cover files named by
// client/data/templates/covers/<slug>.json) to the media bucket that
// https://assets.formy.co.il/media/templates/ serves (infra/terraform/cdn_media.tf).
// Workflow and fields: client/data/templates/README.md.
//
//   node scripts/template-videos/upload-media.mjs <file|directory>...
//   node scripts/template-videos/upload-media.mjs --check-data [slug...]
//
// Idempotent. A key that already holds a file of the same size is skipped, so
// a rerun after a failure uploads only what is missing. A key that holds a
// different file is refused: names carry the cut's version and are cached as
// immutable for a year, so new bytes need a new name, never an overwrite.
// Every upload is read back with a HEAD request before it counts.
//
// Captions (*.he.vtt) are never uploaded. They are committed under
// client/public/video/templates and load from the page origin.
//
// Uses the AWS CLI v2 with whatever credentials it is configured with
// (AWS_PROFILE, --profile). FORMY_AWS_CLI points it at another binary.

import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { TEMPLATE_COVER_KEYS, isTemplateCoverVersion, templateCoverBasenames } from '../../client/lib/templates/template-cover.js'
import { DEFAULT_TEMPLATE_MEDIA_BASE_URL, isTemplateMediaBasename } from '../../client/lib/templates/template-media.js'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
export const VIDEO_DATA_DIR = join(repoRoot, 'client/data/templates/videos')
export const COVER_DATA_DIR = join(repoRoot, 'client/data/templates/covers')

// The bucket key mirrors the URL path, so CloudFront needs no rewrite.
export const MEDIA_KEY_PREFIX = new URL(DEFAULT_TEMPLATE_MEDIA_BASE_URL).pathname.replace(/^\/+/, '')
export const MEDIA_CACHE_CONTROL = 'public, max-age=31536000, immutable'
export const MEDIA_CONTENT_TYPES = Object.freeze({
  mp4: 'video/mp4',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  avif: 'image/avif',
})
const CAPTIONS = /\.he\.vtt$/

const USAGE = `Usage:
  node scripts/template-videos/upload-media.mjs [options] <file|directory>...
      Upload the MP4s and posters given, or found in each directory.
  node scripts/template-videos/upload-media.mjs [options] --check-data [slug...]
      Upload nothing. Check that every file named by
      client/data/templates/videos/<slug>.json and covers/<slug>.json (all of
      them by default) is in the bucket with its recorded size, its type and
      the cache header.

Options:
  --bucket <name>   Media bucket. Default: $FORMY_TEMPLATE_MEDIA_BUCKET, else
                    formy-media-<AWS account id> (terraform output media_bucket).
  --profile <name>  AWS CLI profile.
  --region <name>   AWS region for the CLI.
  --cdn [base-url]  Also HEAD each file through the CDN, at base-url (default
                    ${DEFAULT_TEMPLATE_MEDIA_BASE_URL}).
  --dry-run         Report what would be uploaded; upload nothing.
  --help            This text.`

export function contentTypeFor(fileName) {
  const extension = /\.([a-z0-9]+)$/.exec(String(fileName))?.[1]
  return extension && Object.hasOwn(MEDIA_CONTENT_TYPES, extension) ? MEDIA_CONTENT_TYPES[extension] : null
}

export function parseArgs(argv) {
  const options = { bucket: null, profile: null, region: null, cdn: null, dryRun: false, checkData: false, help: false, paths: [] }
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]
    const value = () => {
      const next = argv[++index]
      if (next === undefined || next.startsWith('--')) throw new Error(`${arg} needs a value`)
      return next
    }
    if (arg === '--bucket') options.bucket = value()
    else if (arg === '--profile') options.profile = value()
    else if (arg === '--region') options.region = value()
    else if (arg === '--cdn') {
      const next = argv[index + 1]
      options.cdn = next && /^https?:\/\//.test(next) ? argv[++index] : DEFAULT_TEMPLATE_MEDIA_BASE_URL
    }
    else if (arg === '--dry-run') options.dryRun = true
    else if (arg === '--check-data') options.checkData = true
    else if (arg === '--help' || arg === '-h') options.help = true
    else if (arg.startsWith('--')) throw new Error(`unknown option ${arg}`)
    else options.paths.push(arg)
  }
  if (options.cdn && !options.cdn.endsWith('/')) options.cdn = `${options.cdn}/`
  return options
}

// The media files to upload from the paths given. A file named explicitly
// must be template media; a directory contributes only what is.
export function collectMediaFiles(paths) {
  const files = []
  const captions = []
  const problems = []
  const add = (path, { explicit }) => {
    const name = basename(path)
    if (CAPTIONS.test(name)) {
      captions.push(name)
      return
    }
    if (!isTemplateMediaBasename(name) || !contentTypeFor(name)) {
      if (explicit) problems.push(`${path}: not a template media file (<slug>.<version>.mp4|jpg|webp|avif)`)
      return
    }
    files.push(resolve(path))
  }
  for (const path of paths) {
    if (!existsSync(path)) {
      problems.push(`${path}: no such file or directory`)
      continue
    }
    if (statSync(path).isDirectory()) {
      for (const name of readdirSync(path).sort()) {
        const child = join(path, name)
        if (statSync(child).isFile()) add(child, { explicit: false })
      }
    }
    else add(path, { explicit: true })
  }
  const unique = [...new Set(files)]
  const seen = new Map()
  for (const file of unique) {
    const name = basename(file)
    if (seen.has(name)) problems.push(`${name} is given twice: ${seen.get(name)} and ${file}`)
    seen.set(name, file)
  }
  return { files: unique, captions, problems }
}

// Every uploaded file a video data file names, with the size it recorded: the
// landscape and portrait cuts and their posters, never the captions.
export function dataFileMedia(data) {
  const entries = []
  for (const media of [data?.media, data?.portrait]) {
    if (!media || typeof media !== 'object') continue
    const bytes = media.bytes && typeof media.bytes === 'object' ? media.bytes : {}
    entries.push({ name: media.video, size: bytes.video })
    for (const [format, name] of Object.entries(media.poster || {})) entries.push({ name, size: bytes[format] })
  }
  return entries
    .filter(entry => isTemplateMediaBasename(entry.name) && contentTypeFor(entry.name))
    .map(entry => ({ name: entry.name, size: Number.isInteger(entry.size) ? entry.size : null }))
}

// The seven files a cover data file names, with the sizes it recorded.
export function coverDataFileMedia(data) {
  if (typeof data?.slug !== 'string' || !isTemplateCoverVersion(data.version)) return []
  const names = templateCoverBasenames(data.slug, data.version)
  const bytes = data.bytes && typeof data.bytes === 'object' ? data.bytes : {}
  return TEMPLATE_COVER_KEYS
    .map(key => ({ name: names[key], size: Number.isInteger(bytes[key]) ? bytes[key] : null }))
    .filter(entry => isTemplateMediaBasename(entry.name) && contentTypeFor(entry.name))
}

const DATA_FAMILIES = Object.freeze([
  { dir: VIDEO_DATA_DIR, path: 'client/data/templates/videos', media: dataFileMedia },
  { dir: COVER_DATA_DIR, path: 'client/data/templates/covers', media: coverDataFileMedia },
])

const slugsIn = dir => (existsSync(dir) ? readdirSync(dir).filter(name => name.endsWith('.json')).map(name => name.slice(0, -'.json'.length)) : [])

function fingerprint(file) {
  const bytes = readFileSync(file)
  const digest = createHash('md5').update(bytes).digest()
  return { size: bytes.length, md5: digest.toString('hex'), contentMd5: digest.toString('base64') }
}

// Runs the AWS CLI; resolves with its exit code and output, never rejects.
export function cliAws({ profile, region } = {}) {
  const bin = process.env.FORMY_AWS_CLI || 'aws'
  const scope = [...(profile ? ['--profile', profile] : []), ...(region ? ['--region', region] : [])]
  return args => new Promise((done) => {
    execFile(bin, [...args, ...scope, '--output', 'json'], { maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      done({
        code: error ? (typeof error.code === 'number' ? error.code : 1) : 0,
        stdout: String(stdout || ''),
        stderr: String(stderr || error?.message || ''),
      })
    })
  })
}

async function headObject(aws, bucket, key) {
  const result = await aws(['s3api', 'head-object', '--bucket', bucket, '--key', key])
  if (result.code === 0) return JSON.parse(result.stdout)
  if (/\(404\)|Not Found|NoSuchKey/i.test(result.stderr)) return null
  throw new Error(`head-object ${key} failed: ${result.stderr.trim() || `exit ${result.code}`}`)
}

// What is wrong with the object under a key, measured against what it should
// hold. A single-part upload's ETag is its MD5, so equal sizes with different
// bytes are caught too.
function objectProblems(head, { size, md5, contentType }) {
  const problems = []
  if (Number.isInteger(size) && Number(head.ContentLength) !== size) problems.push(`holds ${head.ContentLength} bytes, not ${size}`)
  const etag = String(head.ETag || '').replace(/"/g, '')
  if (md5 && /^[0-9a-f]{32}$/.test(etag) && etag !== md5) problems.push('holds different bytes of the same size')
  if (head.ContentType !== contentType) problems.push(`has Content-Type ${head.ContentType || '(none)'}, not ${contentType}`)
  if (head.CacheControl !== MEDIA_CACHE_CONTROL) problems.push(`has Cache-Control ${head.CacheControl || '(none)'}, not ${MEDIA_CACHE_CONTROL}`)
  return problems
}

async function cdnProblems(fetchImpl, url, { size, contentType }) {
  let response
  try {
    response = await fetchImpl(url, { method: 'HEAD' })
  }
  catch (error) {
    return [`${url}: ${error.message}`]
  }
  if (response.status !== 200) return [`${url} answered ${response.status}`]
  const problems = []
  const length = Number(response.headers.get('content-length'))
  if (Number.isInteger(size) && length !== size) problems.push(`${url} serves ${length} bytes, not ${size}`)
  if (response.headers.get('content-type') !== contentType) problems.push(`${url} serves Content-Type ${response.headers.get('content-type')}`)
  return problems
}

async function resolveBucket(options, aws) {
  if (options.bucket) return options.bucket
  if (process.env.FORMY_TEMPLATE_MEDIA_BUCKET) return process.env.FORMY_TEMPLATE_MEDIA_BUCKET
  const identity = await aws(['sts', 'get-caller-identity'])
  if (identity.code !== 0) throw new Error(`cannot tell the AWS account (aws sts get-caller-identity): ${identity.stderr.trim()}`)
  const account = String(JSON.parse(identity.stdout).Account || '')
  if (!/^\d{12}$/.test(account)) throw new Error('cannot tell the AWS account id')
  return `formy-media-${account}`
}

const megabytes = bytes => `${(bytes / 1024 / 1024).toFixed(1)} MB`

async function uploadFiles(files, { aws, bucket, dryRun, cdn, fetchImpl, log }) {
  const totals = { uploaded: 0, skipped: 0, failed: 0 }
  for (const file of files) {
    const name = basename(file)
    const key = `${MEDIA_KEY_PREFIX}${name}`
    try {
      const local = { ...fingerprint(file), contentType: contentTypeFor(name) }
      const existing = await headObject(aws, bucket, key)
      if (existing) {
        const problems = objectProblems(existing, local)
        if (problems.length) {
          throw new Error(`s3://${bucket}/${key} already exists and ${problems.join('; ')}. Names are immutable: a new cut needs a new version, not an overwrite.`)
        }
        log(`skipped   ${name} (already uploaded)`)
        totals.skipped++
      }
      else if (dryRun) {
        log(`would put ${name} ${megabytes(local.size)} ${local.contentType}`)
        totals.uploaded++
        continue
      }
      else {
        const put = await aws([
          's3api', 'put-object',
          '--bucket', bucket,
          '--key', key,
          '--body', file,
          '--content-type', local.contentType,
          '--cache-control', MEDIA_CACHE_CONTROL,
          '--content-md5', local.contentMd5,
        ])
        if (put.code !== 0) throw new Error(`put-object failed: ${put.stderr.trim() || `exit ${put.code}`}`)
        const head = await headObject(aws, bucket, key)
        const problems = head ? objectProblems(head, local) : ['is missing right after the upload']
        if (problems.length) throw new Error(`s3://${bucket}/${key} ${problems.join('; ')}`)
        log(`uploaded  ${name} ${megabytes(local.size)} ${local.contentType}`)
        totals.uploaded++
      }
      if (cdn && !dryRun) {
        const problems = await cdnProblems(fetchImpl, `${cdn}${name}`, local)
        if (problems.length) throw new Error(problems.join('; '))
      }
    }
    catch (error) {
      log(`FAILED    ${name}: ${error.message}`)
      totals.failed++
    }
  }
  return totals
}

async function checkDataFiles(slugs, { aws, bucket, cdn, fetchImpl, log }) {
  const available = [...new Set(DATA_FAMILIES.flatMap(family => slugsIn(family.dir)))].sort()
  const totals = { ok: 0, failed: 0 }
  for (const slug of slugs.length ? slugs : available) {
    const entries = []
    const families = DATA_FAMILIES.filter(family => existsSync(join(family.dir, `${slug}.json`)))
    if (!families.length) {
      log(`FAILED    ${slug}: no ${DATA_FAMILIES.map(family => `${family.path}/${slug}.json`).join(' or ')}`)
      totals.failed++
      continue
    }
    for (const family of families) {
      try {
        entries.push(...family.media(JSON.parse(readFileSync(join(family.dir, `${slug}.json`), 'utf8'))))
      }
      catch (error) {
        log(`FAILED    ${slug}: cannot read ${family.path}/${slug}.json (${error.message})`)
        totals.failed++
      }
    }
    for (const { name, size } of entries) {
      const key = `${MEDIA_KEY_PREFIX}${name}`
      const contentType = contentTypeFor(name)
      try {
        const head = await headObject(aws, bucket, key)
        if (!head) throw new Error(`s3://${bucket}/${key} is missing`)
        const problems = objectProblems(head, { size, md5: null, contentType })
        if (problems.length) throw new Error(`s3://${bucket}/${key} ${problems.join('; ')}`)
        if (cdn) {
          const served = await cdnProblems(fetchImpl, `${cdn}${name}`, { size: Number(head.ContentLength), contentType })
          if (served.length) throw new Error(served.join('; '))
        }
        log(`ok        ${name}`)
        totals.ok++
      }
      catch (error) {
        log(`FAILED    ${name}: ${error.message}`)
        totals.failed++
      }
    }
  }
  return totals
}

export async function run(argv, { aws: awsOverride, fetchImpl = globalThis.fetch, log = console.log } = {}) {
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
  if (!options.checkData && !options.paths.length) {
    log(USAGE)
    return 2
  }
  const aws = awsOverride || cliAws(options)

  let bucket
  try {
    bucket = await resolveBucket(options, aws)
  }
  catch (error) {
    log(error.message)
    return 1
  }

  if (options.checkData) {
    log(`checking s3://${bucket}/${MEDIA_KEY_PREFIX}${options.cdn ? ` and ${options.cdn}` : ''}`)
    const totals = await checkDataFiles(options.paths, { aws, bucket, cdn: options.cdn, fetchImpl, log })
    log(`${totals.ok} ok, ${totals.failed} failed`)
    return totals.failed ? 1 : 0
  }

  const { files, captions, problems } = collectMediaFiles(options.paths)
  for (const problem of problems) log(`FAILED    ${problem}`)
  for (const name of captions) log(`captions  ${name} (not uploaded: commit it to client/public/video/templates)`)
  if (problems.length) return 1
  if (!files.length) {
    log('no template media files to upload')
    return 1
  }
  log(`${options.dryRun ? 'dry run against' : 'uploading to'} s3://${bucket}/${MEDIA_KEY_PREFIX}`)
  const totals = await uploadFiles(files, { aws, bucket, dryRun: options.dryRun, cdn: options.cdn, fetchImpl, log })
  log(`${totals.uploaded} ${options.dryRun ? 'to upload' : 'uploaded'}, ${totals.skipped} already there, ${totals.failed} failed`)
  return totals.failed ? 1 : 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  run(process.argv.slice(2)).then((code) => {
    process.exitCode = code
  })
}
