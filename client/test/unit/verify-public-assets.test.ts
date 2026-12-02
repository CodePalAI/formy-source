import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { brotliCompressSync, gzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { nitroEtag, readPublicAssetTable, verifyPublicAssets } from '../../scripts/verify-public-assets.mjs'

const createEtag = (contents: Buffer) => `"${contents.length.toString(16)}-test"`
const script = resolve(__dirname, '../../scripts/verify-public-assets.mjs')

let output: string

function publicFile(name: string, contents: string | Buffer) {
  const path = join(output, 'public', name)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, contents)
  return path
}

// An entry as Nitro writes it for a file it measured.
function measured(name: string, etag: (contents: Buffer) => string = createEtag, encoding?: string) {
  const contents = readFileSync(join(output, 'public', name))
  return {
    type: 'text/javascript; charset=utf-8',
    ...(encoding ? { encoding } : {}),
    etag: etag(contents),
    mtime: '2026-11-20T10:00:00.000Z',
    size: contents.length,
    path: `../public/${name}`,
  }
}

// The server bundle as nitropack's Rollup build leaves it: other code around
// the table, and unstorage's own `assets$1` storage object above it.
function serverBundle(table: Record<string, unknown>, name = 'assets') {
  return [
    'const assets$1 = {',
    '  getKeys() {',
    '    return Promise.resolve(Object.keys(assets));',
    '  }',
    '};',
    '',
    `const ${name} = ${JSON.stringify(table, null, 2)};`,
    '',
    'function readAsset(id) { return assets[id]; }',
    '//# debugId=00000000-0000-0000-0000-000000000000',
    '',
  ].join('\n')
}

function writeServer(text: string, file = 'chunks/nitro/nitro.mjs') {
  const path = join(output, 'server', file)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
  return path
}

function snapshot() {
  const files = [join(output, 'server/chunks/nitro/nitro.mjs')]
  return files.map((file) => [file, readFileSync(file, 'utf8'), statSync(file).mtimeMs])
}

beforeEach(() => {
  output = mkdtempSync(join(tmpdir(), 'formy-verify-assets-'))
})

afterEach(() => {
  rmSync(output, { recursive: true, force: true })
})

describe('verifyPublicAssets', () => {
  it('fails on the table production served on 2026-11-20', () => {
    // sIxrWnFt.js: Nitro listed 129,457 bytes; its debug id made it 129,815
    // afterwards. Its map was listed at 92 bytes, Content-Length 92 and ETag
    // "5c-hEY16Nccmm9B956WLBPzrQb0zc8", and the response stopped inside the
    // debug_id the map got after Nitro measured it.
    const etag = nitroEtag()
    const js = 'x'.repeat(129815)
    const map = '{"version":3,"file":"sIxrWnFt.js","sources":[],"names":[],"mappings":"","debug_id":"844635e8-5d4e-5b40-bc63-0d9c1d4a2f11"}'
    publicFile('_nuxt/sIxrWnFt.js', js)
    publicFile('_nuxt/sIxrWnFt.js.map', map)
    expect(map.slice(0, 92)).toMatch(/"debug_id":"844635e8$/)
    writeServer(serverBundle({
      '/_nuxt/sIxrWnFt.js': { ...measured('_nuxt/sIxrWnFt.js', etag), size: 129457, etag: etag(Buffer.from('x'.repeat(129457))) },
      '/_nuxt/sIxrWnFt.js.map': { ...measured('_nuxt/sIxrWnFt.js.map', etag), size: 92, etag: '"5c-hEY16Nccmm9B956WLBPzrQb0zc8"' },
    }))

    const result = verifyPublicAssets(output, { createEtag: etag })

    expect(result.ok).toBe(false)
    expect(result.checked).toBe(2)
    expect(result.problems).toEqual([
      '/_nuxt/sIxrWnFt.js: listed at 129457 bytes, 129815 on disk',
      expect.stringMatching(/^\/_nuxt\/sIxrWnFt\.js: listed with ETag "1f9b1-[^"]+", the file's is "1fb17-[^"]+"$/),
      '/_nuxt/sIxrWnFt.js.map: listed at 92 bytes, 122 on disk',
      expect.stringMatching(/^\/_nuxt\/sIxrWnFt\.js\.map: listed with ETag "5c-hEY16Nccmm9B956WLBPzrQb0zc8", the file's is "7a-[^"]+"$/),
    ])
    expect(result.lines.at(-1)).toBe('FAILED: 4 mismatches; the server would send these files cut off or stale')
  })

  it('passes a table that describes every file, maps and compressed copies included', () => {
    const js = `console.log(${JSON.stringify('y'.repeat(4096))})\n//# debugId=844635e8-5d4e-5b40-bc63-0d9c1d4a2f11\n`
    publicFile('_nuxt/a.js', js)
    publicFile('_nuxt/a.js.map', '{"version":3,"mappings":"AAAA","debug_id":"844635e8-5d4e-5b40-bc63-0d9c1d4a2f11"}')
    publicFile('_nuxt/a.js.gz', gzipSync(js))
    publicFile('_nuxt/a.js.br', brotliCompressSync(js))
    writeServer(serverBundle({
      '/_nuxt/a.js': measured('_nuxt/a.js'),
      '/_nuxt/a.js.map': measured('_nuxt/a.js.map'),
      '/_nuxt/a.js.gz': measured('_nuxt/a.js.gz', createEtag, 'gzip'),
      '/_nuxt/a.js.br': measured('_nuxt/a.js.br', createEtag, 'br'),
    }))
    const before = snapshot()

    const result = verifyPublicAssets(output, { createEtag })

    expect(result.problems).toEqual([])
    expect(result.ok).toBe(true)
    expect(result.lines).toEqual([
      `table: ${join(output, 'server/chunks/nitro/nitro.mjs')}`,
      'checked 4 entries (1 files, 1 maps, 1 .gz, 1 .br); 0 files in public are not listed',
      'OK: every listed file has the size and ETag the server sends',
    ])
    // Read only.
    expect(snapshot()).toEqual(before)
  })

  it('reports a listed file that is missing, and counts files the table does not list', () => {
    publicFile('_nuxt/kept.js', 'kept')
    publicFile('_nuxt/gone.js', 'gone')
    publicFile('robots-extra.txt', 'not listed')
    const table = { '/_nuxt/kept.js': measured('_nuxt/kept.js'), '/_nuxt/gone.js': measured('_nuxt/gone.js') }
    rmSync(join(output, 'public/_nuxt/gone.js'))
    writeServer(serverBundle(table))

    const result = verifyPublicAssets(output, { createEtag })

    expect(result.ok).toBe(false)
    expect(result.problems).toEqual([`/_nuxt/gone.js: listed, and ${join(output, 'public/_nuxt/gone.js')} is missing`])
    expect(result.unlisted).toBe(1)
  })

  it('fails a compressed copy that no longer matches its file, even with a matching size and ETag', () => {
    const js = 'z'.repeat(4096)
    publicFile('_nuxt/a.js', js)
    publicFile('_nuxt/a.js.gz', gzipSync(js))
    const table = { '/_nuxt/a.js': measured('_nuxt/a.js'), '/_nuxt/a.js.gz': measured('_nuxt/a.js.gz', createEtag, 'gzip') }
    // The plain file changed afterwards, and the table was then measured
    // again, as a rewrite of the table would: the .gz is still the old one.
    publicFile('_nuxt/a.js', `${js.slice(0, -1)}!`)
    table['/_nuxt/a.js'] = measured('_nuxt/a.js')
    writeServer(serverBundle(table))

    const result = verifyPublicAssets(output, { createEtag })

    expect(result.ok).toBe(false)
    expect(result.problems).toEqual(['/_nuxt/a.js.gz: does not decompress to /_nuxt/a.js'])
  })

  it('reports an entry Nitro inlined instead of serving it from a file', () => {
    writeServer(serverBundle({ '/inline.txt': { type: 'text/plain', etag: '"1-test"', size: 1, data: 'eA==' } }))

    expect(verifyPublicAssets(output, { createEtag }).problems).toEqual(['/inline.txt: inlined in the table, not served from a file'])
  })

  it.each([
    ['none', [] as string[]],
    ['two', ['chunks/nitro/nitro.mjs', 'chunks/other.mjs']],
  ])('fails when the server scripts hold %s tables, not exactly one', (_, files) => {
    writeServer('export const x = 1\n', 'index.mjs')
    for (const file of files) writeServer(serverBundle({}), file)

    const result = verifyPublicAssets(output, { createEtag })

    expect(result.ok).toBe(false)
    expect(result.lines).toEqual([
      `FAILED: Nitro's public asset table: expected one in the server scripts under ${join(output, 'server')}, found ${files.length}`,
    ])
  })

  it('finds the table under its renamed binding, and ignores bundled node_modules', () => {
    publicFile('a.txt', 'a')
    writeServer(serverBundle({ '/a.txt': measured('a.txt') }, 'assets$2'))
    writeServer(serverBundle({}), 'node_modules/some-package/index.mjs')

    expect(readPublicAssetTable(join(output, 'server')).assets).toEqual({ '/a.txt': measured('a.txt') })
    expect(verifyPublicAssets(output, { createEtag }).ok).toBe(true)
  })

  it('exits 1 and prints its findings when run on a build', () => {
    publicFile('a.txt', 'abc')
    writeServer(serverBundle({ '/a.txt': { ...measured('a.txt'), size: 2 } }))

    const run = spawnSync(process.execPath, [script, output], { encoding: 'utf8', timeout: 5000 })

    expect(run.status).toBe(1)
    expect(run.stdout).toMatch(/^\[verify-public-assets\] MISMATCH \/a\.txt: listed at 2 bytes, 3 on disk$/m)
    expect(run.stdout).toMatch(/^\[verify-public-assets\] FAILED: \d+ mismatches; the server would send these files cut off or stale$/m)
  })
})
