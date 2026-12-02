import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { viewerRequestUri } from '../utils/cdn-asset-function'
import { workflowJob, workflowStepCommand } from '../utils/workflow'

const workflow = readFileSync(resolve(__dirname, '../../../.github/workflows/deploy-prod.yml'), 'utf8')
const publishAssets = workflowJob(workflow, 'publish-assets')
const uploadCommand = workflowStepCommand(publishAssets, 'Upload to the assets bucket')
const verifyCommand = workflowStepCommand(publishAssets, "Verify this build's assets are readable")
const robotsCommand = workflowStepCommand(publishAssets, "Publish the asset host's robots.txt")
const invalidateCommand = workflowStepCommand(publishAssets, 'Invalidate non-hashed assets at the edge when they change')
const manifestKey = '_meta/published-assets.tsv'
const font = 'fonts/rubik/Rubik-Hebrew-Latin-subset.woff2'
const fixtures: string[] = []

afterEach(() => {
  for (const fixture of fixtures.splice(0)) rmSync(fixture, { recursive: true, force: true })
})

// The client image's /app/public, extracted into ./public-assets, with an
// `aws` stub that records every call and answers head-object. A .br key reads
// back as brotli when Nitro wrote that file, and as unencoded otherwise, which
// is what the upload step publishes; FIXTURE_BR_ENCODING overrides the former.
// A single-object upload is kept in ./objects.json and reads back with the type
// and cache it was given, unless FIXTURE_OBJECT_META says what S3 stored.
// FIXTURE_NO_BUCKET makes head-bucket fail. s3api get-object and put-object
// read and write ./remote/<key>, the bucket's copy of the publish manifest.
// FIXTURE_DISTRIBUTION is the asset host's CloudFront distribution.
function assetFixture(files: string[]) {
  const root = mkdtempSync(join(tmpdir(), 'formy-asset-publish-'))
  fixtures.push(root)
  mkdirSync(join(root, 'public-assets/_nuxt'), { recursive: true })
  for (const file of files) {
    mkdirSync(dirname(join(root, 'public-assets', file)), { recursive: true })
    writeFileSync(join(root, 'public-assets', file), file)
  }
  mkdirSync(join(root, 'bin'))
  writeFileSync(join(root, 'bin/aws'), `#!${process.execPath}
const fs = require('node:fs')
const args = process.argv.slice(2)
fs.appendFileSync(process.env.FIXTURE_TRACE, JSON.stringify(args) + '\\n')
const value = name => args.includes(name) ? args[args.indexOf(name) + 1] : undefined
const objects = () => fs.existsSync('objects.json') ? JSON.parse(fs.readFileSync('objects.json', 'utf8')) : {}
if (args[1] === 'head-bucket' && process.env.FIXTURE_NO_BUCKET) process.exit(254)
if (args[0] === 's3' && args[1] === 'cp' && !args.includes('--recursive') && String(args[3]).startsWith('s3://')) {
  fs.writeFileSync('objects.json', JSON.stringify({ ...objects(), [args[3]]: { type: value('--content-type'), cache: value('--cache-control') } }))
}
if (args[1] === 'get-object') {
  const stored = 'remote/' + value('--key')
  if (!fs.existsSync(stored)) { console.error('An error occurred (NoSuchKey)'); process.exit(254) }
  fs.copyFileSync(stored, args[args.length - 1])
  console.log('{}')
}
if (args[1] === 'put-object') {
  const stored = 'remote/' + value('--key')
  fs.mkdirSync(require('node:path').dirname(stored), { recursive: true })
  fs.copyFileSync(value('--body'), stored)
  console.log('{}')
}
if (args[1] === 'list-distributions') console.log(process.env.FIXTURE_DISTRIBUTION || 'None')
if (args[1] === 'create-invalidation') console.log('I1')
if (args[1] === 'head-object' && value('--query') === 'ContentType') console.log(process.env.FIXTURE_CONTENT_TYPE)
if (args[1] === 'head-object' && value('--query') === '[ContentType, ContentEncoding]') {
  const key = value('--key')
  const type = key.endsWith('.css.br') ? 'text/css' : 'text/javascript'
  const encoding = fs.existsSync('public-assets/' + key) ? process.env.FIXTURE_BR_ENCODING || 'br' : 'None'
  console.log(type + '\\t' + encoding)
}
if (args[1] === 'head-object' && value('--query') === '[ContentType, CacheControl]') {
  const stored = objects()['s3://' + value('--bucket') + '/' + value('--key')]
  console.log(process.env.FIXTURE_OBJECT_META || (stored ? stored.type + '\\t' + stored.cache : 'None\\tNone'))
}
`, { mode: 0o755 })
  return root
}

function runStep(command: string, root: string, overrides: Record<string, string> = {}) {
  const trace = join(root, 'trace.jsonl')
  writeFileSync(trace, '')
  const env = { ...process.env }
  delete env.NODE_OPTIONS
  const result = spawnSync('bash', ['-c', command], {
    cwd: root,
    env: {
      ...env,
      PATH: `${join(root, 'bin')}:${process.env.PATH}`,
      ASSETS_BUCKET: 'formy-assets-test',
      TF_VAR_client_cdn_enabled: 'true',
      FIXTURE_TRACE: trace,
      FIXTURE_CONTENT_TYPE: 'text/javascript',
      ...overrides,
    },
    encoding: 'utf8',
    timeout: 20_000,
  })
  const calls = readFileSync(trace, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line) as string[])
  return { ...result, calls }
}

const option = (args: string[], name: string) => args[args.indexOf(name) + 1]

// awscli tests each --exclude/--include, in order, against the path below the
// source directory with fnmatch (so `*` also crosses `/`); the last match wins.
function selected(files: string[], args: string[]) {
  const filters = args.flatMap((arg, index) => arg === '--exclude' || arg === '--include'
    ? [{ include: arg === '--include', pattern: fnmatch(args[index + 1]) }]
    : [])
  return files.filter(file => filters.reduce(
    (keep, { include, pattern }) => pattern.test(file) ? include : keep,
    true,
  ))
}

function fnmatch(glob: string) {
  const source = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')
  return new RegExp(`^${source}$`)
}

function walk(dir: string, base = dir): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
    ? walk(join(dir, entry.name), base)
    : [relative(base, join(dir, entry.name))])
}

// Every key the step's `aws s3 cp` passes would write, from whatever is on
// disk in the fixture once the step has run, with the type and encoding each
// pass gives it.
function publishedObjects(root: string, calls: string[][]) {
  const published: Record<string, string[]> = {}
  for (const args of calls.filter(args => args[0] === 's3' && args[1] === 'cp')) {
    expect(args).toContain('--recursive')
    expect(option(args, '--cache-control')).toBe('public, max-age=31536000, immutable')
    const [source, destination] = args.slice(2, 4)
    expect(destination).toMatch(/^s3:\/\/formy-assets-test\//)
    const prefix = destination.slice('s3://formy-assets-test/'.length)
    const type = args.includes('--content-type') ? option(args, '--content-type') : 'guessed'
    const stored = args.includes('--content-encoding') ? `${type}, ${option(args, '--content-encoding')}` : type
    for (const file of selected(walk(join(root, source)), args)) {
      (published[prefix + file] ??= []).push(stored)
    }
  }
  return published
}

describe('deploy-prod publish-assets', () => {
  it('checks a chunk from a build too large to list through one pipe write', () => {
    const chunks = Array.from({ length: 4000 }, (_, index) => `_nuxt/${String(index).padStart(48, 'C')}.js`)
    const root = assetFixture([...chunks, `${chunks[0]}.br`, '_nuxt/entry.css', '_nuxt/entry.css.br', font])

    // The fixture is only a regression test while it is big enough to break
    // the `| head -1` form this step used to have.
    const piped = spawnSync('bash', ['-c',
      'set -euo pipefail; key=$(find ./public-assets/_nuxt -maxdepth 1 -name "*.js" -type f | head -1)'],
    { cwd: root, encoding: 'utf8', timeout: 20_000 })
    expect(piped.status).not.toBe(0)

    const result = runStep(verifyCommand, root)

    expect(result.stderr).not.toMatch(/Broken pipe|write error/)
    expect(result.status).toBe(0)
    const checked = result.calls.find(args => args[1] === 'head-object' && args.includes('ContentType'))
    expect(checked).toBeDefined()
    const key = option(checked!, '--key')
    expect(chunks).toContain(key)
    expect(result.stdout).toContain(`${key} -> text/javascript`)
    expect(result.calls).toContainEqual(['s3api', 'head-object', '--bucket', 'formy-assets-test', '--key', font])
    expect(result.stdout).toContain(`${font} present`)
  }, 60_000)

  it('refuses a chunk the bucket would serve without a JavaScript type', () => {
    const root = assetFixture(['_nuxt/Bx1.js', '_nuxt/Bx2.js', font])

    const result = runStep(verifyCommand, root, { FIXTURE_CONTENT_TYPE: 'binary/octet-stream' })

    expect(result.status).toBe(1)
    expect(result.stdout).toMatch(/::error::_nuxt\/Bx[12]\.js was published as 'binary\/octet-stream'/)
  }, 30_000)

  it('refuses an image whose build has no chunk to check', () => {
    const root = assetFixture([font])

    const result = runStep(verifyCommand, root)

    expect(result.status).toBe(1)
    expect(result.stdout).toContain('::error::No .js chunk found')
    expect(result.calls.filter(args => args[1] === 'head-object')).toEqual([])
  }, 30_000)

  it('publishes each public file once with its type, and leaves out what nothing requests', () => {
    const files = [
      '_nuxt/Bx1.js', '_nuxt/Bx1.js.br', '_nuxt/Bx1.js.gz', '_nuxt/Bx1.js.map',
      // Under 1 KiB, so Nitro wrote no siblings for these.
      '_nuxt/tiny.js', '_nuxt/tiny.css',
      '_nuxt/pdf.worker.mjs', '_nuxt/pdf.worker.mjs.br', '_nuxt/pdf.worker.mjs.gz',
      '_nuxt/entry.css', '_nuxt/entry.css.br', '_nuxt/entry.css.gz',
      '_nuxt/builds/latest.json', '_nuxt/builds/meta/0d1e2f.json',
      font, 'fonts/heebo/Heebo.ttf', 'fonts/heebo/Heebo.ttf.br', 'fonts/heebo/Heebo.ttf.gz',
      'img/hero.png', 'files/work-log-blank.pdf', 'files/work-log-blank.pdf.br',
      'widgets/iframeResizer.min.js', 'widgets/iframeResizer.min.js.br', 'widgets/embed.mjs',
      'llms.txt', 'llms.txt.br', 'llms.txt.gz', 'site.webmanifest', '.well-known/security.txt',
    ]
    const root = assetFixture(files)

    const result = runStep(uploadCommand, root)

    expect(result.status).toBe(0)
    expect(result.calls[0]).toEqual(['s3api', 'head-bucket', '--bucket', 'formy-assets-test'])
    expect(publishedObjects(root, result.calls)).toEqual({
      '_nuxt/Bx1.js': ['text/javascript'],
      '_nuxt/Bx1.js.br': ['text/javascript, br'],
      '_nuxt/tiny.js': ['text/javascript'],
      '_nuxt/tiny.js.br': ['text/javascript'],
      '_nuxt/tiny.css': ['text/css'],
      '_nuxt/tiny.css.br': ['text/css'],
      '_nuxt/pdf.worker.mjs': ['text/javascript'],
      '_nuxt/pdf.worker.mjs.br': ['text/javascript, br'],
      '_nuxt/entry.css': ['text/css'],
      '_nuxt/entry.css.br': ['text/css, br'],
      '_nuxt/builds/meta/0d1e2f.json': ['guessed'],
      [font]: ['guessed'],
      'fonts/heebo/Heebo.ttf': ['guessed'],
      'img/hero.png': ['guessed'],
      'files/work-log-blank.pdf': ['guessed'],
      'widgets/iframeResizer.min.js': ['text/javascript'],
      'widgets/embed.mjs': ['text/javascript'],
      'llms.txt': ['guessed'],
      'site.webmanifest': ['guessed'],
      '.well-known/security.txt': ['guessed'],
    })
    // The stand-in is the file itself, not an empty or recompressed copy.
    expect(readFileSync(join(root, 'br-identity/_nuxt/tiny.js.br'), 'utf8')).toBe('_nuxt/tiny.js')
  }, 30_000)

  it('has an object for every key the /br function rewrites a published asset to', () => {
    const files = [
      '_nuxt/Bx1.js', '_nuxt/Bx1.js.br', '_nuxt/tiny.js', '_nuxt/tiny.css',
      '_nuxt/pdf.worker.mjs', '_nuxt/pdf.worker.mjs.br', '_nuxt/entry.css', '_nuxt/entry.css.br',
      '_nuxt/builds/meta/0d1e2f.json', font, 'img/hero.png', 'widgets/embed.mjs', 'llms.txt',
    ]
    const root = assetFixture(files)
    const result = runStep(uploadCommand, root)
    expect(result.status).toBe(0)
    const published = publishedObjects(root, result.calls)
    const assets = Object.keys(published).filter(key => !key.endsWith('.br'))

    for (const acceptEncoding of ['gzip, deflate, br, zstd', 'gzip, deflate', undefined]) {
      const missing = assets
        .map(key => viewerRequestUri(`/br/${key}`, acceptEncoding).slice(1))
        .filter(key => !published[key])
      expect(missing, `Accept-Encoding: ${acceptEncoding}`).toEqual([])
    }
    expect(viewerRequestUri('/br/_nuxt/tiny.js', 'br')).toBe('/_nuxt/tiny.js.br')
  }, 30_000)

  it('checks a precompressed script and stylesheet, and an uncompressed stand-in', () => {
    const root = assetFixture(['_nuxt/Bx1.js', '_nuxt/Bx1.js.br', '_nuxt/entry.css', '_nuxt/entry.css.br', '_nuxt/tiny.js', font])

    const result = runStep(verifyCommand, root)

    expect(result.status).toBe(0)
    expect(result.stdout).toContain('_nuxt/Bx1.js.br -> text/javascript, Content-Encoding br')
    expect(result.stdout).toContain('_nuxt/entry.css.br -> text/css, Content-Encoding br')
    expect(result.stdout).toContain('_nuxt/tiny.js.br -> text/javascript, Content-Encoding None')
  }, 30_000)

  it('refuses a precompressed chunk the bucket would serve without Content-Encoding', () => {
    const root = assetFixture(['_nuxt/Bx1.js', '_nuxt/Bx1.js.br', '_nuxt/entry.css', '_nuxt/entry.css.br', font])

    const result = runStep(verifyCommand, root, { FIXTURE_BR_ENCODING: 'None' })

    expect(result.status).toBe(1)
    expect(result.stdout).toContain('::error::_nuxt/Bx1.js.br was published as text/javascript with Content-Encoding None; the /br behaviours need text/javascript with br.')
  }, 30_000)

  it('refuses an image without precompressed chunks for the /br behaviours to serve', () => {
    const root = assetFixture(['_nuxt/Bx1.js', '_nuxt/entry.css', '_nuxt/entry.css.br', font])

    const result = runStep(verifyCommand, root)

    expect(result.status).toBe(1)
    expect(result.stdout).toContain('::error::The client image has no *.js.br under /app/public/_nuxt.')
  }, 30_000)

  describe('only what changed, and a weekly refresh', () => {
    const build = [
      '_nuxt/Bx1.js', '_nuxt/Bx1.js.br', '_nuxt/Bx1.js.gz', '_nuxt/tiny.js', '_nuxt/entry.css', '_nuxt/entry.css.br',
      '_nuxt/builds/latest.json', '_nuxt/builds/meta/0d1e2f.json',
      font, 'img/hero.png', 'widgets/embed.mjs', 'llms.txt', 'llms.txt.br', '.well-known/security.txt',
    ]
    const env = { FIXTURE_DISTRIBUTION: 'E123', TF_VAR_domain_name: 'formy.example' }

    function deploy(root: string, overrides: Record<string, string> = {}) {
      const upload = runStep(uploadCommand, root, { ...env, ...overrides })
      expect(upload.status, upload.stderr).toBe(0)
      const published = publishedObjects(root, upload.calls)
      const invalidate = runStep(invalidateCommand, root, { ...env, ...overrides })
      expect(invalidate.status, invalidate.stderr).toBe(0)
      const invalidation = invalidate.calls.find(args => args[1] === 'create-invalidation')
      const paths = invalidation ? invalidation.slice(invalidation.indexOf('--paths') + 1, invalidation.indexOf('--query')) : []
      return { upload, invalidate, published, paths }
    }

    const manifest = (root: string) => readFileSync(join(root, 'remote', manifestKey), 'utf8')
    const manifestKeys = (root: string) => manifest(root).split('\n').filter(line => line && !line.startsWith('#')).map(line => line.split('\t')[0])

    function rewrite(root: string, file: string, contents: string) {
      // A new file, not the same inode: the staging tree hardlinks the last one.
      rmSync(join(root, 'public-assets', file))
      writeFileSync(join(root, 'public-assets', file), contents)
    }

    it('uploads everything and invalidates every non-hashed directory without a manifest, then records exactly what it published', () => {
      const root = assetFixture(build)

      const first = deploy(root)

      expect(Object.keys(first.published).sort()).toEqual([
        '.well-known/security.txt', '_nuxt/Bx1.js', '_nuxt/Bx1.js.br', '_nuxt/builds/meta/0d1e2f.json',
        '_nuxt/entry.css', '_nuxt/entry.css.br', '_nuxt/tiny.js', '_nuxt/tiny.js.br',
        font, 'img/hero.png', 'llms.txt', 'widgets/embed.mjs',
      ].sort())
      expect(manifestKeys(root).sort()).toEqual(Object.keys(first.published).sort())
      expect(manifest(root).split('\n')[0]).toMatch(/^#formy-published-assets profile=[0-9a-f]{64}$/)
      expect(first.paths.sort()).toEqual([
        '/fonts/*', '/img/*', '/llms.txt', '/widgets/*', '/br/fonts/*', '/br/img/*', '/br/llms.txt', '/br/widgets/*',
      ].sort())
      const put = first.invalidate.calls.find(args => args[1] === 'put-object')!
      expect(option(put, '--cache-control')).toBe('no-store')
      // The manifest is written only after the invalidation went through.
      expect(first.invalidate.calls.findIndex(args => args[1] === 'put-object'))
        .toBeGreaterThan(first.invalidate.calls.findIndex(args => args[1] === 'create-invalidation'))
    }, 60_000)

    it('uploads nothing and invalidates nothing when the build is unchanged', () => {
      const root = assetFixture(build)
      deploy(root)

      const second = deploy(root)

      expect(second.published).toEqual({})
      expect(second.paths).toEqual([])
      expect(second.invalidate.calls.some(args => args[1] === 'list-distributions')).toBe(false)
      expect(second.upload.stdout).toContain('previous manifest known; uploading 0 of 12 objects')
    }, 60_000)

    it('uploads new and changed objects, and invalidates only the changed non-hashed keys and their /br forms', () => {
      const root = assetFixture(build)
      deploy(root)
      rewrite(root, 'llms.txt', 'regenerated')
      rewrite(root, font, 'resubset')
      rewrite(root, '_nuxt/builds/latest.json', 'never published')
      writeFileSync(join(root, 'public-assets/_nuxt/Cy2.js'), 'new chunk')

      const next = deploy(root)

      expect(Object.keys(next.published).sort()).toEqual(['_nuxt/Cy2.js', '_nuxt/Cy2.js.br', font, 'llms.txt'].sort())
      expect(next.published['_nuxt/Cy2.js']).toEqual(['text/javascript'])
      expect(next.paths.sort()).toEqual([`/${font}`, '/llms.txt', `/br/${font}`, '/br/llms.txt'].sort())
    }, 60_000)

    it('falls back to one wildcard per directory when that is fewer paths', () => {
      const files = [...build, ...Array.from({ length: 8 }, (_, index) => `img/icon-${index}.svg`)]
      const root = assetFixture(files)
      deploy(root)
      for (let index = 0; index < 8; index++) rewrite(root, `img/icon-${index}.svg`, `v2 ${index}`)

      const next = deploy(root)

      expect(Object.keys(next.published)).toHaveLength(8)
      expect(next.paths).toEqual(['/img/*', '/br/img/*'])
    }, 60_000)

    it('invalidates a changed key CloudFront would need encoded by its directory', () => {
      const root = assetFixture([...build, 'files/טופס.pdf'])
      deploy(root)
      rewrite(root, 'files/טופס.pdf', 'v2')
      rewrite(root, '.well-known/security.txt', 'v2')

      const next = deploy(root)

      expect(next.paths.sort()).toEqual(['/.well-known/*', '/files/*', '/br/.well-known/*', '/br/files/*'].sort())
    }, 60_000)

    it('re-uploads an unchanged object a week after its last upload, without invalidating it', () => {
      const root = assetFixture(build)
      deploy(root)
      const weekAgo = Math.floor(Date.now() / 1000) - 7 * 86_400 - 60
      writeFileSync(join(root, 'remote', manifestKey), manifest(root).replace(
        /^(img\/hero\.png|_nuxt\/Bx1\.js\.br)\t([0-9a-f]{64})\t\d+$/gm,
        (_, key, sha) => `${key}\t${sha}\t${weekAgo}`,
      ))

      const next = deploy(root)

      expect(Object.keys(next.published).sort()).toEqual(['_nuxt/Bx1.js.br', 'img/hero.png'])
      expect(next.published['_nuxt/Bx1.js.br']).toEqual(['text/javascript, br'])
      expect(next.paths).toEqual([])
      expect(manifest(root)).not.toContain(`\t${weekAgo}`)
    }, 60_000)

    it('uploads everything again when the manifest came from other upload passes', () => {
      const root = assetFixture(build)
      deploy(root)
      writeFileSync(join(root, 'remote', manifestKey), manifest(root).replace(/profile=[0-9a-f]+/, 'profile=0000'))

      const next = deploy(root)

      expect(Object.keys(next.published)).toHaveLength(12)
      expect(next.paths).toContain('/fonts/*')
    }, 60_000)

    it('leaves the manifest alone when the invalidation fails, so the next deploy retries it', () => {
      const root = assetFixture(build)
      deploy(root)
      const before = manifest(root)
      rewrite(root, 'llms.txt', 'regenerated')
      runStep(uploadCommand, root, env)
      writeFileSync(join(root, 'bin/aws-real'), readFileSync(join(root, 'bin/aws')))
      writeFileSync(join(root, 'bin/aws'), `#!/bin/bash\n[ "$2" = create-invalidation ] && exit 255\nexec "$(dirname "$0")/aws-real" "$@"\n`, { mode: 0o755 })
      spawnSync('chmod', ['+x', join(root, 'bin/aws-real')])

      const failed = runStep(invalidateCommand, root, env)

      expect(failed.status).not.toBe(0)
      expect(manifest(root)).toBe(before)
    }, 60_000)

    it('expires an object only once every build of the last 180 days stopped shipping it', () => {
      const lifecycle = readFileSync(resolve(__dirname, '../../../infra/terraform/cdn_assets.tf'), 'utf8')
      const expiry = Number(lifecycle.match(/expiration\s*\{\s*days\s*=\s*(\d+)/)?.[1])
      const refreshDays = Number(uploadCommand.match(/^refresh_days=(\d+)$/m)?.[1])

      expect(refreshDays).toBeGreaterThan(0)
      expect(expiry).toBeGreaterThanOrEqual(180 + refreshDays)
      expect(uploadCommand).not.toMatch(/^\s*aws s3 sync/m)
    })
  })

  // Search Console listed https://assets.formy.co.il/robots.txt as "Not Fetched -
  // Blocked due to other 4xx issue": with no object there, the private bucket
  // answered 403.
  it('gives the asset host a robots.txt that allows everything, as plain text cached for an hour', () => {
    const root = assetFixture(['_nuxt/Bx1.js', font])

    const result = runStep(robotsCommand, root)

    expect(result.status, result.stderr).toBe(0)
    const uploads = result.calls.filter(args => args[0] === 's3' && args[1] === 'cp')
    expect(uploads).toHaveLength(1)
    const [source, destination] = uploads[0].slice(2, 4)
    expect(destination).toBe('s3://formy-assets-test/robots.txt')
    expect(uploads[0]).not.toContain('--recursive')
    expect(option(uploads[0], '--content-type')).toBe('text/plain; charset=utf-8')
    expect(option(uploads[0], '--cache-control')).toBe('public, max-age=3600')
    expect(readFileSync(join(root, source), 'utf8')).toBe('User-agent: *\nAllow: /\n')
    expect(result.calls).toContainEqual(['s3api', 'head-object', '--bucket', 'formy-assets-test', '--key', 'robots.txt',
      '--query', '[ContentType, CacheControl]', '--output', 'text'])
    expect(result.stdout).toContain('robots.txt -> text/plain; charset=utf-8, Cache-Control public, max-age=3600')
  }, 30_000)

  it.each([
    ['another type', 'binary/octet-stream\tpublic, max-age=3600'],
    ['the immutable year the build assets get', 'text/plain; charset=utf-8\tpublic, max-age=31536000, immutable'],
  ])('refuses a robots.txt the bucket would serve with %s', (_, meta) => {
    const root = assetFixture(['_nuxt/Bx1.js', font])

    const result = runStep(robotsCommand, root, { FIXTURE_OBJECT_META: meta })

    expect(result.status).toBe(1)
    const [type, cache] = meta.split('\t')
    expect(result.stdout).toContain(`::error::robots.txt was published as '${type}' with Cache-Control '${cache}'`)
  }, 30_000)

  it('skips robots.txt with the rest of the upload while the bucket does not exist', () => {
    const root = assetFixture(['_nuxt/Bx1.js', font])

    const result = runStep(robotsCommand, root, { FIXTURE_NO_BUCKET: '1' })

    expect(result.status).toBe(0)
    expect(result.calls).toEqual([['s3api', 'head-bucket', '--bucket', 'formy-assets-test']])
  }, 30_000)

  it("keeps the asset host's robots.txt out of the public tree, where the site's own host would serve it", () => {
    // client/public is the site's tree too: a robots.txt there would answer on
    // formy.co.il ahead of its host-aware route.
    const clientRoot = resolve(__dirname, '../..')
    expect(existsSync(join(clientRoot, 'public/robots.txt'))).toBe(false)
    expect(existsSync(join(clientRoot, 'server/routes/robots.txt.js'))).toBe(true)
  })
})
