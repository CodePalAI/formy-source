import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_TEMPLATE_MEDIA_BASE_URL } from '~/lib/templates/template-media.js'
import {
  MEDIA_CACHE_CONTROL,
  MEDIA_KEY_PREFIX,
  collectMediaFiles,
  contentTypeFor,
  coverDataFileMedia,
  dataFileMedia,
  parseArgs,
  run,
} from '../../../scripts/template-videos/upload-media.mjs'
import { templateVideoFixture } from '../fixtures/template-page-files'

// scripts/template-videos/upload-media.mjs against an in-memory bucket: what
// it uploads, what it skips, what it refuses, and the exact AWS CLI calls.

const SCRIPT = resolve(__dirname, '../../../scripts/template-videos/upload-media.mjs')
const BUCKET = 'formy-media-123456789012'
const SLUG = 'synthetic-template-with-video'
const VERSION = 'a1b2c3d4'

type Head = { ContentLength: number, ContentType?: string, CacheControl?: string, ETag?: string }

function fakeAws(objects = new Map<string, Head>()) {
  const calls: string[][] = []
  const aws = async (args: string[]) => {
    calls.push(args)
    const option = (name: string) => args[args.indexOf(name) + 1]
    if (args[0] === 'sts') return { code: 0, stdout: JSON.stringify({ Account: '123456789012' }), stderr: '' }
    const key = `${option('--bucket')}/${option('--key')}`
    if (args[1] === 'head-object') {
      const head = objects.get(key)
      return head
        ? { code: 0, stdout: JSON.stringify(head), stderr: '' }
        : { code: 254, stdout: '', stderr: 'An error occurred (404) when calling the HeadObject operation: Not Found' }
    }
    if (args[1] === 'put-object') {
      const body = readFileSync(option('--body'))
      const digest = createHash('md5').update(body).digest()
      if (digest.toString('base64') !== option('--content-md5')) return { code: 254, stdout: '', stderr: 'BadDigest' }
      objects.set(key, {
        ContentLength: body.length,
        ContentType: option('--content-type'),
        CacheControl: option('--cache-control'),
        ETag: `"${digest.toString('hex')}"`,
      })
      return { code: 0, stdout: JSON.stringify({ ETag: `"${digest.toString('hex')}"` }), stderr: '' }
    }
    return { code: 252, stdout: '', stderr: `unexpected aws ${args.join(' ')}` }
  }
  return { aws, calls, objects, puts: () => calls.filter(call => call[1] === 'put-object') }
}

let dir: string
const lines: string[] = []
const log = (line: string) => {
  lines.push(line)
}

function writeMedia(name: string, content: string | Buffer) {
  const path = join(dir, name)
  writeFileSync(path, content)
  return path
}

function writeCut(slug = SLUG) {
  return {
    mp4: writeMedia(`${slug}.${VERSION}.mp4`, Buffer.alloc(2048, 1)),
    jpg: writeMedia(`${slug}.${VERSION}.jpg`, 'jpg-bytes'),
    webp: writeMedia(`${slug}.${VERSION}.webp`, 'webp-bytes'),
    avif: writeMedia(`${slug}.${VERSION}.avif`, 'avif-bytes'),
    vtt: writeMedia(`${slug}.${VERSION}.he.vtt`, 'WEBVTT\n'),
  }
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'formy-media-upload-'))
  lines.length = 0
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('media naming', () => {
  it('keys files under the path the CDN serves them from', () => {
    expect(MEDIA_KEY_PREFIX).toBe('media/templates/')
    expect(new URL(DEFAULT_TEMPLATE_MEDIA_BASE_URL).pathname).toBe(`/${MEDIA_KEY_PREFIX}`)
    expect(MEDIA_CACHE_CONTROL).toBe('public, max-age=31536000, immutable')
  })

  it('types every uploaded format and nothing else', () => {
    expect(contentTypeFor('x.a1b2c3d4.mp4')).toBe('video/mp4')
    expect(contentTypeFor('x.a1b2c3d4.jpg')).toBe('image/jpeg')
    expect(contentTypeFor('x.a1b2c3d4.webp')).toBe('image/webp')
    expect(contentTypeFor('x.a1b2c3d4.avif')).toBe('image/avif')
    expect(contentTypeFor('x.a1b2c3d4.he.vtt')).toBeNull()
    expect(contentTypeFor('x.a1b2c3d4.mov')).toBeNull()
    expect(contentTypeFor('constructor')).toBeNull()
  })

  it('lists the files a data file names, with their recorded sizes, captions excluded', () => {
    const data = templateVideoFixture(SLUG, {
      portrait: {
        video: `${SLUG}-portrait.0f0f0f0f.mp4`,
        poster: { jpg: `${SLUG}-portrait.0f0f0f0f.jpg`, webp: `${SLUG}-portrait.0f0f0f0f.webp`, avif: `${SLUG}-portrait.0f0f0f0f.avif` },
        captions: `${SLUG}-portrait.0f0f0f0f.he.vtt`,
        bytes: { video: 3000000, jpg: 90000 },
        duration: 40,
        width: 720,
        height: 1280,
      },
    })
    expect(dataFileMedia(data)).toEqual([
      { name: `${SLUG}.${VERSION}.mp4`, size: 5123456 },
      { name: `${SLUG}.${VERSION}.jpg`, size: 123456 },
      { name: `${SLUG}.${VERSION}.webp`, size: 61234 },
      { name: `${SLUG}.${VERSION}.avif`, size: 40123 },
      { name: `${SLUG}-portrait.0f0f0f0f.mp4`, size: 3000000 },
      { name: `${SLUG}-portrait.0f0f0f0f.jpg`, size: 90000 },
      { name: `${SLUG}-portrait.0f0f0f0f.webp`, size: null },
      { name: `${SLUG}-portrait.0f0f0f0f.avif`, size: null },
    ])
  })

  it('lists the seven files a cover data file names, with their recorded sizes', () => {
    const cover = {
      schema: 1,
      slug: SLUG,
      version: 'c0ffee12',
      alt: 'אישה מחייכת מחזיקה טלפון ליד שולחן עבודה מואר בשמש של בוקר',
      bytes: { avif: 81000, webp: 120000, jpg: 180000, avif640: 28000, webp640: 41000, jpg640: 66000 },
    }
    expect(coverDataFileMedia(cover)).toEqual([
      { name: `${SLUG}-cover.c0ffee12.avif`, size: 81000 },
      { name: `${SLUG}-cover.c0ffee12.webp`, size: 120000 },
      { name: `${SLUG}-cover.c0ffee12.jpg`, size: 180000 },
      { name: `${SLUG}-cover-640.c0ffee12.avif`, size: 28000 },
      { name: `${SLUG}-cover-640.c0ffee12.webp`, size: 41000 },
      { name: `${SLUG}-cover-640.c0ffee12.jpg`, size: 66000 },
      { name: `${SLUG}-og.c0ffee12.jpg`, size: null },
    ])
    expect(coverDataFileMedia({ ...cover, version: 'C0FFEE12' })).toEqual([])
    expect(coverDataFileMedia({ ...cover, slug: undefined })).toEqual([])
    expect(coverDataFileMedia(null)).toEqual([])
  })
})

describe('arguments', () => {
  it('reads options and paths', () => {
    expect(parseArgs(['--bucket', 'b', '--profile', 'p', '--region', 'il-central-1', '--dry-run', 'a', 'b.mp4'])).toMatchObject({
      bucket: 'b', profile: 'p', region: 'il-central-1', dryRun: true, checkData: false, cdn: null, paths: ['a', 'b.mp4'],
    })
    expect(parseArgs(['--cdn', 'x.mp4']).cdn).toBe(DEFAULT_TEMPLATE_MEDIA_BASE_URL)
    expect(parseArgs(['--cdn', 'x.mp4']).paths).toEqual(['x.mp4'])
    expect(parseArgs(['--cdn', 'https://cdn.example.test/m']).cdn).toBe('https://cdn.example.test/m/')
    expect(() => parseArgs(['--bucket'])).toThrow('--bucket needs a value')
    expect(() => parseArgs(['--force'])).toThrow('unknown option --force')
  })

  it('refuses to run without anything to do', async () => {
    expect(await run([], { aws: fakeAws().aws, log })).toBe(2)
    expect(await run(['--nope'], { aws: fakeAws().aws, log })).toBe(2)
    expect(await run(['--help'], { aws: fakeAws().aws, log })).toBe(0)
  })
})

describe('collecting files', () => {
  it('takes the media from a directory and leaves the captions and anything else', () => {
    const cut = writeCut()
    writeMedia('notes.txt', 'x')
    writeMedia('render.wav', 'x')
    const { files, captions, problems } = collectMediaFiles([dir])
    expect(files).toEqual([cut.avif, cut.jpg, cut.mp4, cut.webp])
    expect(captions).toEqual([`${SLUG}.${VERSION}.he.vtt`])
    expect(problems).toEqual([])
  })

  it('refuses a named file that is not template media, a missing path and a name given twice', () => {
    const cut = writeCut()
    const other = join(dir, 'other')
    mkdirSync(other)
    writeFileSync(join(other, `${SLUG}.${VERSION}.mp4`), 'x')
    expect(collectMediaFiles([writeMedia('Bad Name.mp4', 'x')]).problems).toHaveLength(1)
    expect(collectMediaFiles([join(dir, 'missing.mp4')]).problems[0]).toContain('no such file')
    expect(collectMediaFiles([cut.mp4, other]).problems[0]).toContain('is given twice')
  })
})

describe('uploading', () => {
  it('puts each file with its type, the immutable cache header and an MD5, then reads it back', async () => {
    writeCut()
    const bucket = fakeAws()
    expect(await run([dir], { aws: bucket.aws, log })).toBe(0)

    expect(bucket.puts()).toHaveLength(4)
    const mp4 = bucket.objects.get(`${BUCKET}/media/templates/${SLUG}.${VERSION}.mp4`)
    expect(mp4).toMatchObject({ ContentLength: 2048, ContentType: 'video/mp4', CacheControl: MEDIA_CACHE_CONTROL })
    expect(bucket.objects.get(`${BUCKET}/media/templates/${SLUG}.${VERSION}.avif`)?.ContentType).toBe('image/avif')
    expect([...bucket.objects.keys()].some(key => key.endsWith('.vtt'))).toBe(false)
    // Each put is followed by the HEAD that verifies it.
    const order = bucket.calls.filter(call => call[0] === 's3api').map(call => call[1])
    expect(order).toEqual(Array(4).fill(['head-object', 'put-object', 'head-object']).flat())
    expect(lines).toContain(`captions  ${SLUG}.${VERSION}.he.vtt (not uploaded: commit it to client/public/video/templates)`)
    expect(lines.at(-1)).toBe('4 uploaded, 0 already there, 0 failed')
  })

  it('skips what is already there on a second run', async () => {
    writeCut()
    const bucket = fakeAws()
    await run([dir], { aws: bucket.aws, log })
    const before = bucket.puts().length
    expect(await run([dir], { aws: bucket.aws, log })).toBe(0)
    expect(bucket.puts()).toHaveLength(before)
    expect(lines.at(-1)).toBe('0 uploaded, 4 already there, 0 failed')
  })

  it('refuses to replace a key that holds another file', async () => {
    const cut = writeCut()
    const key = `${BUCKET}/media/templates/${SLUG}.${VERSION}.mp4`
    const cases: Head[] = [
      { ContentLength: 999, ContentType: 'video/mp4', CacheControl: MEDIA_CACHE_CONTROL },
      { ContentLength: 2048, ContentType: 'video/mp4', CacheControl: MEDIA_CACHE_CONTROL, ETag: `"${'0'.repeat(32)}"` },
      { ContentLength: 2048, ContentType: 'application/octet-stream', CacheControl: MEDIA_CACHE_CONTROL },
      { ContentLength: 2048, ContentType: 'video/mp4' },
    ]
    for (const head of cases) {
      lines.length = 0
      const bucket = fakeAws(new Map([[key, head]]))
      expect(await run([cut.mp4], { aws: bucket.aws, log })).toBe(1)
      expect(bucket.puts()).toHaveLength(0)
      expect(lines.find(line => line.startsWith('FAILED'))).toContain('Names are immutable')
    }
  })

  it('accepts a multipart upload of the same size, whose ETag is not an MD5', async () => {
    const cut = writeCut()
    const key = `${BUCKET}/media/templates/${SLUG}.${VERSION}.mp4`
    const bucket = fakeAws(new Map([[key, { ContentLength: 2048, ContentType: 'video/mp4', CacheControl: MEDIA_CACHE_CONTROL, ETag: '"abc-2"' }]]))
    expect(await run([cut.mp4], { aws: bucket.aws, log })).toBe(0)
    expect(lines).toContain(`skipped   ${SLUG}.${VERSION}.mp4 (already uploaded)`)
  })

  it('uploads nothing on a dry run', async () => {
    writeCut()
    const bucket = fakeAws()
    expect(await run(['--dry-run', dir], { aws: bucket.aws, log })).toBe(0)
    expect(bucket.puts()).toHaveLength(0)
    expect(lines.at(-1)).toBe('4 to upload, 0 already there, 0 failed')
  })

  it('stops at an error it cannot read as a missing key', async () => {
    const cut = writeCut()
    const bucket = fakeAws()
    const denied = async (args: string[]) => args[1] === 'head-object'
      ? { code: 254, stdout: '', stderr: 'An error occurred (403) when calling the HeadObject operation: Forbidden' }
      : bucket.aws(args)
    expect(await run([cut.mp4], { aws: denied, log })).toBe(1)
    expect(bucket.puts()).toHaveLength(0)
    expect(lines.find(line => line.startsWith('FAILED'))).toContain('(403)')
  })

  it('reports a failed put', async () => {
    const cut = writeCut()
    const bucket = fakeAws()
    const failing = async (args: string[]) => args[1] === 'put-object'
      ? { code: 255, stdout: '', stderr: 'Could not connect to the endpoint URL' }
      : bucket.aws(args)
    expect(await run([cut.mp4], { aws: failing, log })).toBe(1)
    expect(lines.find(line => line.startsWith('FAILED'))).toContain('put-object failed: Could not connect')
  })
})

describe('the bucket', () => {
  it('defaults to formy-media-<account>, unless named', async () => {
    const cut = writeCut()
    const bucket = fakeAws()
    await run([cut.jpg], { aws: bucket.aws, log })
    expect(lines).toContain(`uploading to s3://${BUCKET}/media/templates/`)

    lines.length = 0
    await run(['--bucket', 'other-bucket', cut.jpg], { aws: bucket.aws, log })
    expect(lines).toContain('uploading to s3://other-bucket/media/templates/')
    expect(bucket.calls.filter(call => call[0] === 'sts')).toHaveLength(1)
  })
})

describe('through the CDN', () => {
  const served = (status: number, headers: Record<string, string>) => async () => new Response(null, { status, headers })

  it('checks each file where the site will load it', async () => {
    const cut = writeCut()
    const urls: string[] = []
    const fetchImpl = async (url: string) => {
      urls.push(url)
      return served(200, { 'content-type': 'image/jpeg', 'content-length': String(readFileSync(cut.jpg).length) })()
    }
    expect(await run(['--cdn', cut.jpg], { aws: fakeAws().aws, fetchImpl, log })).toBe(0)
    expect(urls).toEqual([`${DEFAULT_TEMPLATE_MEDIA_BASE_URL}${SLUG}.${VERSION}.jpg`])
  })

  it('fails when the CDN does not serve the file', async () => {
    const cut = writeCut()
    expect(await run(['--cdn', cut.jpg], { aws: fakeAws().aws, fetchImpl: served(403, {}), log })).toBe(1)
    expect(lines.find(line => line.startsWith('FAILED'))).toContain('answered 403')
  })
})

describe('checking the data files', () => {
  it('fails for a slug without a data file', async () => {
    expect(await run(['--check-data', 'synthetic-template-without-data'], { aws: fakeAws().aws, log })).toBe(1)
    expect(lines.find(line => line.startsWith('FAILED'))).toContain('no client/data/templates/videos/synthetic-template-without-data.json or client/data/templates/covers/synthetic-template-without-data.json')
  })
})

describe('the command line', () => {
  it('drives the AWS CLI it is pointed at', () => {
    const cut = writeCut()
    const state = join(dir, 'state.json')
    const callsLog = join(dir, 'calls.jsonl')
    writeFileSync(state, '{}')
    const fake = join(dir, 'fake-aws.cjs')
    writeFileSync(fake, `
const fs = require('node:fs')
const crypto = require('node:crypto')
const args = process.argv.slice(2)
fs.appendFileSync(${JSON.stringify(callsLog)}, JSON.stringify(args) + '\\n')
const option = (name) => args[args.indexOf(name) + 1]
const objects = JSON.parse(fs.readFileSync(${JSON.stringify(state)}, 'utf8'))
const key = option('--bucket') + '/' + option('--key')
if (args[1] === 'head-object') {
  if (!objects[key]) { process.stderr.write('An error occurred (404) when calling the HeadObject operation: Not Found'); process.exit(254) }
  process.stdout.write(JSON.stringify(objects[key]))
} else if (args[1] === 'put-object') {
  const body = fs.readFileSync(option('--body'))
  const md5 = crypto.createHash('md5').update(body).digest('hex')
  objects[key] = { ContentLength: body.length, ContentType: option('--content-type'), CacheControl: option('--cache-control'), ETag: '"' + md5 + '"' }
  fs.writeFileSync(${JSON.stringify(state)}, JSON.stringify(objects))
  process.stdout.write('{}')
} else { process.exit(252) }
`)
    const bin = join(dir, 'aws')
    writeFileSync(bin, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(fake)} "$@"\n`)
    chmodSync(bin, 0o755)

    const result = spawnSync(process.execPath, [SCRIPT, '--bucket', 'cli-bucket', '--profile', 'formy', cut.mp4], {
      env: { ...process.env, FORMY_AWS_CLI: bin },
      encoding: 'utf8',
    })
    expect(result.status, result.stdout + result.stderr).toBe(0)
    expect(result.stdout).toContain(`uploaded  ${SLUG}.${VERSION}.mp4`)

    const calls = readFileSync(callsLog, 'utf8').trim().split('\n').map(line => JSON.parse(line))
    expect(calls.map(call => call[1])).toEqual(['head-object', 'put-object', 'head-object'])
    for (const call of calls) expect(call.slice(-4)).toEqual(['--profile', 'formy', '--output', 'json'])
    expect(JSON.parse(readFileSync(state, 'utf8'))[`cli-bucket/media/templates/${SLUG}.${VERSION}.mp4`]).toMatchObject({
      ContentLength: 2048,
      ContentType: 'video/mp4',
      CacheControl: MEDIA_CACHE_CONTROL,
    })
  })
})
