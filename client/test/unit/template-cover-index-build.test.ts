import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import VueI18nPlugin from '@intlify/unplugin-vue-i18n/vite'
import vue from '@vitejs/plugin-vue'
import { build } from 'vite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// The card cover index (lib/templates/template-cover-index.js) is the one
// place cover data is imported with a query, and only a production build
// shows whether that still compiles: @nuxtjs/i18n wraps vite:json and skips
// any id that does not end in `.json`, and vitest never loads that wrapper.
// With no cover committed, the app's own build never reaches the index's
// imports either, so the first template to ship a cover would be the first to
// find out. This builds the real index file through the same plugin, with
// @nuxtjs/i18n's options, over two fixture covers, beside a lazy reader of the
// same files like the page registry's.

const client = fileURLToPath(new URL('../../', import.meta.url))
const INDEX = join(client, 'lib/templates/template-cover-index.js')
const COVERS = {
  'fixture-cover-a': { version: 'a1b2c3d4', alt: 'ALT-SENTINEL-A: עמדת רישום ותגי שם על שולחן' },
  'fixture-cover-b': { version: '0f9e8d7c', alt: 'ALT-SENTINEL-B: טלפון מציג טופס הרשמה לאירוע' },
}

let root: string
let entry: Record<string, any>
let chunks: Record<string, string>

beforeAll(async () => {
  // Real path: Rollup reports importers resolved, and macOS's tmpdir is a symlink.
  root = realpathSync(mkdtempSync(join(tmpdir(), 'template-cover-index-')))
  mkdirSync(join(root, 'lib/templates'), { recursive: true })
  mkdirSync(join(root, 'data/templates/covers'), { recursive: true })
  mkdirSync(join(root, 'locales'), { recursive: true })
  writeFileSync(join(root, 'lib/templates/template-cover-index.js'), readFileSync(INDEX, 'utf8'))
  for (const [slug, { version, alt }] of Object.entries(COVERS)) {
    const bytes = { avif: 1, webp: 1, jpg: 1, avif640: 1, webp640: 1, jpg640: 1, og: 1 }
    writeFileSync(join(root, 'data/templates/covers', `${slug}.json`), `${JSON.stringify({ schema: 1, slug, version, alt, bytes }, null, 2)}\n`)
  }
  writeFileSync(join(root, 'locales/he.json'), '{ "greeting": "שלום" }\n')
  writeFileSync(join(root, 'entry.js'), [
    "import { templateCoverVersion } from './lib/templates/template-cover-index.js'",
    "const covers = import.meta.glob('./data/templates/covers/*.json', { import: 'default' })",
    'export const versionOf = slug => templateCoverVersion(slug)',
    'export const loadCover = slug => covers[`./data/templates/covers/${slug}.json`]()',
    '',
  ].join('\n'))

  await build({
    root,
    configFile: false,
    logLevel: 'silent',
    plugins: [
      // The copied index imports its sibling; resolve it to the real one.
      {
        name: 'real-template-cover',
        resolveId(source, importer) {
          if (source === './template-cover.js' && importer?.startsWith(root)) return join(client, 'lib/templates/template-cover.js')
          return null
        },
      },
      vue(),
      VueI18nPlugin({ allowDynamic: true, include: [join(root, 'locales/he.json')] }),
    ],
    build: {
      outDir: join(root, 'dist'),
      emptyOutDir: true,
      minify: false,
      lib: { entry: join(root, 'entry.js'), formats: ['es'], fileName: () => 'entry.js' },
    },
  })

  const dist = join(root, 'dist')
  chunks = Object.fromEntries(readdirSync(dist, { recursive: true, encoding: 'utf8' })
    .filter(file => /\.m?js$/.test(file))
    .map(file => [file, readFileSync(join(dist, file), 'utf8')]))
  entry = await import(pathToFileURL(join(dist, 'entry.js')).href)
}, 60_000)

afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true })
})

describe('template cover index in a production build', () => {
  it('compiles through @nuxtjs/i18n\'s vite:json wrapper and maps each slug to its version', () => {
    for (const [slug, { version }] of Object.entries(COVERS)) expect(entry.versionOf(slug)).toBe(version)
    expect(entry.versionOf('no-such-template')).toBeNull()
  })

  it('bundles the versions with the cards and leaves alt text to the lazy per-template chunks', async () => {
    const entryChunk = chunks['entry.js']
    for (const { version, alt } of Object.values(COVERS)) {
      expect(entryChunk).toContain(version)
      expect(entryChunk).not.toContain(alt.slice(0, 14))
    }
    const lazyChunks = Object.entries(chunks).filter(([file]) => file !== 'entry.js')
    expect(lazyChunks).toHaveLength(Object.keys(COVERS).length)
    for (const [slug, { alt }] of Object.entries(COVERS)) {
      expect(lazyChunks.filter(([, code]) => code.includes(alt.slice(0, 14)))).toHaveLength(1)
      expect(await entry.loadCover(slug)).toMatchObject({ slug, alt })
    }
  })
})
