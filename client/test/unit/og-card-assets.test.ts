import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fingerprintOgCards } from '../../scripts/seo/fingerprint-og-cards.mjs'
import { OG_CARD_ASSET_HASHES } from '../../data/seo/og-card-assets.generated.js'
import { GOV_FORM_OG_CARD_BY_SLUG, OG_CARDS, OG_CARD_DIR, OG_CARD_HEIGHT, OG_CARD_IDS, OG_CARD_WIDTH, ogCardForTemplateSlug, ogCardPath } from '../../data/seo/og-cards.js'

const clientRoot = fileURLToPath(new URL('../../', import.meta.url))
const publisher = join(clientRoot, 'scripts/seo/fingerprint-og-cards.mjs')
const sampleJpg = readFileSync(join(clientRoot, 'public/img/og/digital-signature.jpg'))
const temporaryRoots: string[] = []
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'formy-og-assets-'))
  temporaryRoots.push(root)
  const directory = join(root, 'client/public/img/og')
  const manifestPath = join(root, 'client/data/seo/og-card-assets.generated.js')
  const cardIds = ['second', 'first']
  mkdirSync(directory, { recursive: true })
  mkdirSync(dirname(manifestPath), { recursive: true })
  for (const id of cardIds) writeFileSync(join(directory, `${id}.jpg`), sampleJpg)
  return { root, directory, manifestPath, cardIds }
}

function cliFixture(decoderSource?: string) {
  const files = fixture()
  const script = join(files.root, 'client/scripts/seo/fingerprint-og-cards.mjs')
  mkdirSync(dirname(script), { recursive: true })
  copyFileSync(publisher, script)
  writeFileSync(join(files.root, 'client/package.json'), '{"type":"module"}\n')
  writeFileSync(join(dirname(files.manifestPath), 'og-card-definitions.js'),
    `export const OG_CARD_IDS = ${JSON.stringify(files.cardIds)}\nexport const OG_CARD_WIDTH = ${OG_CARD_WIDTH}\nexport const OG_CARD_HEIGHT = ${OG_CARD_HEIGHT}\n`)
  const modules = join(files.root, 'client/node_modules')
  mkdirSync(modules)
  const decoder = join(modules, 'pdfjs-dist')
  if (decoderSource === undefined) {
    symlinkSync(join(clientRoot, 'node_modules/pdfjs-dist'), decoder, 'dir')
  } else {
    mkdirSync(join(decoder, 'image_decoders'), { recursive: true })
    writeFileSync(join(decoder, 'package.json'), '{"type":"module"}\n')
    writeFileSync(join(decoder, 'image_decoders/pdf.image_decoders.mjs'), decoderSource)
  }
  return { ...files, script }
}

function fileState(root: string): Record<string, string> {
  const walk = (directory: string): [string, string][] => readdirSync(directory, { withFileTypes: true })
    .flatMap(entry => {
      const path = join(directory, entry.name)
      if (entry.isDirectory()) return walk(path)
      if (entry.isSymbolicLink()) return [[relative(root, path), `symlink:${readlinkSync(path)}`]]
      const stat = statSync(path)
      return [[relative(root, path), `${hash(readFileSync(path))}:${stat.mtimeMs}:${stat.ino}`]]
    })
  return Object.fromEntries(walk(root))
}

function changedJpg() {
  // A JPEG comment changes the bytes without requiring a graphics tool.
  return Buffer.concat([sampleJpg.subarray(0, -2), Buffer.from([0xff, 0xfe, 0, 3, 65]), sampleJpg.subarray(-2)])
}

afterEach(() => {
  vi.doUnmock('../../data/seo/og-card-assets.generated.js')
  vi.doUnmock('node:fs')
  vi.doUnmock('node:child_process')
  vi.resetModules()
  for (const root of temporaryRoots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('committed byte-addressed OG cards', () => {
  it('covers exactly the catalog and resolves actual byte-identical public files', () => {
    expect(Object.keys(OG_CARD_ASSET_HASHES).sort()).toEqual([...OG_CARD_IDS].sort())
    expect(OG_CARD_IDS).toEqual(OG_CARDS.map(card => card.id))
    expect([OG_CARD_DIR, OG_CARD_WIDTH, OG_CARD_HEIGHT]).toEqual(['/img/og', 1200, 630])
    for (const id of OG_CARD_IDS) {
      const legacy = readFileSync(join(clientRoot, `public/img/og/${id}.jpg`))
      const expected = `/img/og/${id}.${hash(legacy)}.jpg`
      expect(ogCardPath(id)).toBe(expected)
      expect(readFileSync(join(clientRoot, 'public', expected)).equals(legacy)).toBe(true)
    }
    expect(fingerprintOgCards({ check: true })).toEqual(OG_CARD_ASSET_HASHES)
  })

  it('preserves unknown-id and template fallbacks without changing the government mapping', () => {
    for (const id of ['unknown', '', '../form-101', '__proto__', 'constructor']) {
      expect(ogCardPath(id)).toBeNull()
      expect(ogCardForTemplateSlug(id)).toBeNull()
    }
    expect(ogCardForTemplateSlug('work-completion-confirmation-form-template')).toBeNull()
    for (const [slug, id] of Object.entries(GOV_FORM_OG_CARD_BY_SLUG)) {
      const bytes = readFileSync(join(clientRoot, `public/img/og/${id}.jpg`))
      expect(ogCardForTemplateSlug(slug)).toBe(`/img/og/${id}.${hash(bytes)}.jpg`)
    }
  })

  it.each([undefined, '', 'not-a-digest'])('rejects a missing or invalid known-card hash: %s', async (value) => {
    vi.doMock('../../data/seo/og-card-assets.generated.js', () => ({
      OG_CARD_ASSET_HASHES: { 'digital-signature': value },
    }))
    const module = await import('../../data/seo/og-cards.js')
    expect(() => module.ogCardPath('digital-signature')).toThrow('Missing or invalid OG asset hash')
    expect(module.ogCardPath('unknown')).toBeNull()
  })

  it('checks before building without silently regenerating committed data or losing prior guards', () => {
    const { scripts } = JSON.parse(readFileSync(join(clientRoot, 'package.json'), 'utf8'))
    const steps = scripts.prebuild.split(' && ')
    expect(steps[0]).toBe('npm run seo:og:check')
    expect(steps.slice(1)).toEqual(expect.arrayContaining(['npm run guard:generated', 'npm run sitemap:lastmod']))
    expect(scripts.prebuild).not.toContain('seo:og:fingerprint')
    expect(scripts['seo:og:check']).toBe('node ./scripts/seo/fingerprint-og-cards.mjs --check')
  })
})

describe('byte-only OG publishing', () => {
  it.each(['markers only', 'frame without scans', 'truncated entropy', 'oversized dimensions'])(
    'rejects marker-preserving %s in publish AND check without replacing the old map',
    (problem) => {
      const files = fixture()
      fingerprintOgCards(files)
      const scan = sampleJpg.indexOf(Buffer.from([0xff, 0xda]))
      expect(scan).toBeGreaterThan(0)
      let broken: Buffer
      if (problem === 'markers only') {
        broken = Buffer.from([0xff, 0xd8, 0xff, 0xff, 0xd9])
      } else if (problem === 'frame without scans') {
        broken = Buffer.concat([sampleJpg.subarray(0, scan), Buffer.from([0xff, 0xd9])])
      } else if (problem === 'truncated entropy') {
        const scanEnd = scan + 2 + sampleJpg.readUInt16BE(scan + 2)
        broken = Buffer.concat([sampleJpg.subarray(0, scanEnd + 1), Buffer.from([0xff, 0xd9])])
      } else {
        broken = Buffer.from(sampleJpg)
        const frame = broken.indexOf(Buffer.from([0xff, 0xc2]))
        expect(frame).toBeGreaterThan(0)
        broken.writeUInt16BE(65535, frame + 7)
      }
      writeFileSync(join(files.directory, 'first.jpg'), broken)
      const before = fileState(files.root)
      for (const check of [false, true]) {
        expect(() => fingerprintOgCards({ ...files, check })).toThrow(
          problem === 'truncated entropy' ? /JPEG pixel decoding failed/ : /JPEG/,
        )
        expect(fileState(files.root)).toEqual(before)
      }
    },
    // Real JPEG decoding, twice per case: on a loaded machine the oversized
    // case outran the default timeout in preflight.
    30_000,
  )

  it('rejects oversized encoded inputs before reading or publishing their contents', () => {
    const files = fixture()
    fingerprintOgCards(files)
    truncateSync(join(files.directory, 'first.jpg'), 4 * 1024 * 1024 + 1)
    const before = fileState(files.root)
    for (const check of [false, true]) {
      expect(() => fingerprintOgCards({ ...files, check })).toThrow('input limit')
      expect(fileState(files.root)).toEqual(before)
    }
  })

  it('rejects oversized SOF before starting any decoder that could allocate planes', async () => {
    const files = fixture()
    fingerprintOgCards(files)
    const broken = Buffer.from(sampleJpg)
    const frame = broken.indexOf(Buffer.from([0xff, 0xc2]))
    expect(frame).toBeGreaterThan(0)
    broken.writeUInt16BE(65535, frame + 5)
    broken.writeUInt16BE(65535, frame + 7)
    writeFileSync(join(files.directory, 'first.jpg'), broken)
    const before = fileState(files.root)
    const spawn = vi.fn(() => { throw new Error('Decoder must not start') })
    vi.doMock('node:child_process', () => ({ spawnSync: spawn }))
    const { fingerprintOgCards: boundedPublisher } = await import('../../scripts/seo/fingerprint-og-cards.mjs')
    for (const check of [false, true]) {
      expect(() => boundedPublisher({ ...files, check })).toThrow('JPEG decoded dimensions/precision exceed')
      expect(fileState(files.root)).toEqual(before)
    }
    expect(spawn).not.toHaveBeenCalled()
  })

  it.each([
    { status: null, stdout: '', stderr: '', error: new Error('ETIMEDOUT') },
    { status: 1, stdout: '', stderr: 'decoder rejected data' },
    { status: 0, stdout: 'Warning: recovered partial image\nJPEG pixels decoded\n', stderr: '' },
  ])('fails closed on bounded decoder failure/recovery $status', async (result) => {
    const files = fixture()
    fingerprintOgCards(files)
    const before = fileState(files.root)
    const spawn = vi.fn(() => result)
    vi.doMock('node:child_process', () => ({ spawnSync: spawn }))
    const { fingerprintOgCards: failingPublisher } = await import('../../scripts/seo/fingerprint-og-cards.mjs')
    for (const check of [false, true]) {
      expect(() => failingPublisher({ ...files, check })).toThrow('JPEG pixel decoding failed')
      expect(fileState(files.root)).toEqual(before)
    }
    expect(spawn.mock.calls[0]).toEqual([
      process.execPath,
      ['--max-old-space-size=128', publisher, '--decode-jpegs'],
      expect.objectContaining({ timeout: 10000, killSignal: 'SIGKILL', maxBuffer: 4096 }),
    ])
  })

  it('aborts decoder recovery synchronously before repaired metadata can allocate planes', () => {
    const files = cliFixture(`
      export const VerbosityLevel = { WARNINGS: 1 }
      export function setVerbosityLevel() {}
      export class JpegImage {
        parse() {
          console.log('Warning: repair would change frame allocation')
          throw new Error('ALLOCATION_BOUNDARY_REACHED')
        }
      }
    `)
    const before = fileState(files.root)
    const result = spawnSync(process.execPath, [files.script, '--decode-jpegs'], {
      input: JSON.stringify([{ data: sampleJpg.toString('base64'), width: OG_CARD_WIDTH, height: OG_CARD_HEIGHT }]),
      encoding: 'utf8', timeout: 5000, maxBuffer: 16384,
    })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('JPEG decoder attempted damaged-image recovery')
    expect(result.stderr).not.toContain('ALLOCATION_BOUNDARY_REACHED')
    expect(result.stdout).toBe('')
    expect(fileState(files.root)).toEqual(before)
  })

  it('bootstraps a missing map, preserves legacy bytes and reaches a write-free fixed point', () => {
    const files = fixture()
    const legacyBefore = fileState(files.directory)
    const hashes = fingerprintOgCards(files)
    expect(Object.keys(hashes)).toEqual(['first', 'second'])
    expect(hashes).toEqual({ first: hash(sampleJpg), second: hash(sampleJpg) })
    for (const id of files.cardIds) {
      expect(readFileSync(join(files.directory, `${id}.${hashes[id]}.jpg`)).equals(sampleJpg)).toBe(true)
    }
    expect(fileState(files.directory)).toMatchObject(legacyBefore)
    const published = fileState(files.root)
    expect(fingerprintOgCards(files)).toEqual(hashes)
    expect(fingerprintOgCards({ ...files, check: true })).toEqual(hashes)
    expect(fileState(files.root)).toEqual(published)
    expect(readdirSync(dirname(files.manifestPath))).toEqual(['og-card-assets.generated.js'])
  })

  it('changes only the changed card key and retains earlier fingerprinted bytes', () => {
    const files = fixture()
    const before = fingerprintOgCards(files)
    const previousPath = join(files.directory, `first.${before.first}.jpg`)
    const originalState = fileState(files.directory)
    const changed = changedJpg()
    writeFileSync(join(files.directory, 'first.jpg'), changed)
    const after = fingerprintOgCards(files)
    expect(after.first).toBe(hash(changed))
    expect(after.first).not.toBe(before.first)
    expect(after.second).toBe(before.second)
    expect(readFileSync(previousPath).equals(sampleJpg)).toBe(true)
    expect(readFileSync(join(files.directory, `first.${after.first}.jpg`)).equals(changed)).toBe(true)
    const currentState = fileState(files.directory)
    for (const [path, state] of Object.entries(originalState)) {
      if (path !== 'first.jpg') expect(currentState[path]).toBe(state)
    }
    expect(() => fingerprintOgCards({ ...files, check: true })).not.toThrow()
  })

  it.each(['missing map', 'stale map', 'missing fingerprint'])('fails --check without changing files for %s', (problem) => {
    const files = fixture()
    const hashes = fingerprintOgCards(files)
    if (problem === 'missing map') rmSync(files.manifestPath)
    if (problem === 'stale map') writeFileSync(files.manifestPath, 'export const OG_CARD_ASSET_HASHES = {}\n')
    if (problem === 'missing fingerprint') rmSync(join(files.directory, `first.${hashes.first}.jpg`))
    const before = fileState(files.root)
    expect(() => fingerprintOgCards({ ...files, check: true })).toThrow(/Missing|stale/)
    expect(fileState(files.root)).toEqual(before)
  })

  it('refuses a corrupted earlier fingerprint before creating new copies or replacing the map', () => {
    const files = fixture()
    const hashes = fingerprintOgCards(files)
    const path = join(files.directory, `first.${hashes.first}.jpg`)
    writeFileSync(path, changedJpg())
    writeFileSync(join(files.directory, 'first.jpg'), changedJpg())
    const before = fileState(files.root)
    expect(() => fingerprintOgCards(files)).toThrow('Corrupt immutable OG asset')
    expect(fileState(files.root)).toEqual(before)
  })

  it('keeps the previous complete map and cleans staging when atomic replacement fails', async () => {
    const files = fixture()
    const hashes = fingerprintOgCards(files)
    const before = readFileSync(files.manifestPath)
    writeFileSync(join(files.directory, 'first.jpg'), changedJpg())
    vi.doMock('node:fs', async (importOriginal) => ({
      ...await importOriginal<typeof import('node:fs')>(),
      renameSync: () => { throw new Error('synthetic map replacement failure') },
    }))
    const { fingerprintOgCards: failingPublisher } = await import('../../scripts/seo/fingerprint-og-cards.mjs')
    expect(() => failingPublisher(files)).toThrow('synthetic map replacement failure')
    expect(readFileSync(files.manifestPath).equals(before)).toBe(true)
    expect(readFileSync(join(files.directory, `first.${hashes.first}.jpg`)).equals(sampleJpg)).toBe(true)
    expect(readdirSync(dirname(files.manifestPath))).toEqual(['og-card-assets.generated.js'])
  })

  it.each(['missing', 'invalid JPEG', 'extra legacy', 'symlink'])('rejects %s inputs before publishing', (problem) => {
    const files = fixture()
    const path = join(files.directory, 'first.jpg')
    if (problem === 'missing') rmSync(path)
    if (problem === 'invalid JPEG') writeFileSync(path, 'not a JPEG')
    if (problem === 'extra legacy') writeFileSync(join(files.directory, 'unknown.jpg'), sampleJpg)
    if (problem === 'symlink') {
      rmSync(path)
      symlinkSync(join(files.directory, 'second.jpg'), path)
    }
    const before = fileState(files.root)
    expect(() => fingerprintOgCards(files)).toThrow(/Missing OG asset|Invalid JPEG|Unexpected OG asset|regular file/)
    expect(fileState(files.root)).toEqual(before)
  })

  it('leaves the directories of page cards to the page image check', () => {
    const files = fixture()
    mkdirSync(join(files.directory, 'templates'))
    writeFileSync(join(files.directory, 'templates', 'a-form.0123456789ab.jpg'), 'checked by scripts/seo/page-images/check.mjs')
    expect(() => fingerprintOgCards(files)).not.toThrow()
    expect(() => fingerprintOgCards({ ...files, check: true })).not.toThrow()
  })

  it.each([
    { cardIds: [] },
    { cardIds: ['first', 'first'] },
    { cardIds: ['../escape'] },
    { cardIds: [''] },
  ])('rejects invalid catalog ids $cardIds without writes', ({ cardIds }) => {
    const files = fixture()
    const before = fileState(files.root)
    expect(() => fingerprintOgCards({ ...files, cardIds })).toThrow('unique, nonempty, filename-safe')
    expect(fileState(files.root)).toEqual(before)
  })

  it('runs the real CLI without graphics tools or a generated-map import, with nonzero read-only failures', () => {
    const files = cliFixture()
    const { script } = files
    const alias = join(files.root, 'publisher.mjs')
    symlinkSync(script, alias)
    const run = (entry: string, ...args: string[]) => spawnSync(process.execPath, [entry, ...args], {
      encoding: 'utf8', timeout: 5000, maxBuffer: 16384, env: { ...process.env, PATH: '' },
    })
    const before = fileState(files.root)
    const missing = run(script, '--check')
    expect(missing.status, missing.stderr).toBe(1)
    expect(missing.stderr).toContain('Missing fingerprinted OG asset')
    expect(fileState(files.root)).toEqual(before)

    const published = run(script)
    expect(published.status, published.stderr).toBe(0)
    expect(published.stdout).toContain('Fingerprinted 2 OG cards without rendering')
    const state = fileState(files.root)
    const checked = run(alias, '--check')
    expect(checked.status, checked.stderr).toBe(0)
    expect(checked.stdout).toContain('Checked 2 OG cards without rendering')
    expect(run(script, '--unexpected').status).toBe(1)
    expect(fileState(files.root)).toEqual(state)
  })
})
