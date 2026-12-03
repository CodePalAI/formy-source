/*
  The bundler split that took a production deploy down.

  Vite and Nitro disagree about how to say "give me this file as a string".
  Vite uses a `?raw` query suffix. Nitro's Rollup uses a `raw:` prefix plus an
  extension allowlist that does not include `.js`, so it never claims
  `./measuredPagination.js?raw` — and Rollup's default loader then tries to open
  a file whose name ends in `?raw`.

  Nothing in the test suite could see it. Vitest *is* Vite, so the import
  resolved in every unit test, every browser test and the lint. `nuxt build`
  builds the browser bundle with Vite too, so even that leg passed. Only the
  Nitro leg failed, inside the Docker image build, which runs after merge — the
  suite was green on `main` while every deploy was broken.

  `lib/forms/pdf/buildPdfHtml.js` is the module that crosses the line: the
  editor imports it, and so does `server/routes/__pdf/render.post.ts`. Shared
  `lib/` code is exactly where this class of bug lives, because it is the only
  code that both bundlers have to agree on.

  These tests pin the fix from both ends: the plugin does what Vite does, and
  the config still hands it to Nitro.
*/
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

import { nitroRawQueryPlugin } from '../../scripts/nitro-raw-query-plugin.mjs'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const nuxtConfig = readFileSync(resolve(clientRoot, 'nuxt.config.ts'), 'utf8')
const buildPdfHtml = readFileSync(
  resolve(clientRoot, 'lib/forms/pdf/buildPdfHtml.js'),
  'utf8',
)

const plugin = nitroRawQueryPlugin()

// A minimal stand-in for the Rollup plugin context. `this.resolve` is the only
// thing the plugin asks of it beyond `addWatchFile`.
const contextFor = (resolveResult: unknown) => ({
  resolve: async () => resolveResult,
  addWatchFile: () => {},
})

const resolveId = (id: string, ctx: unknown) =>
  plugin.resolveId.handler.call(ctx, id, '/importer.js', {})

const load = (id: string) => plugin.load.handler.call(contextFor(null), id)

// Evaluate the emitted module the way a bundler would, so the assertions are
// about the value that reaches the server rather than the text we happened to
// write.
const evaluateModule = (code: string) =>
  new Function(`${code.replace(/^export default /m, 'return ')}`)() as string

describe('the ?raw convention inside Nitro', () => {
  it('is still what buildPdfHtml uses, so this test is guarding something real', () => {
    expect(buildPdfHtml).toMatch(/from '\.\/measuredPagination\.js\?raw'/)
  })

  it('is still registered on the Nitro rollup config', () => {
    const nitroBlock = nuxtConfig.slice(nuxtConfig.indexOf('nitro: {'))
    const rollupBlock = nitroBlock.slice(nitroBlock.indexOf('rollupConfig: {'))

    expect(nuxtConfig).toMatch(/import\s*\{\s*nitroRawQueryPlugin\s*\}/)
    expect(rollupBlock.slice(0, 500)).toContain('nitroRawQueryPlugin()')
  })

  it('declares itself ahead of the plugins Nitro pushes on after it', () => {
    expect(plugin.resolveId.order).toBe('pre')
    expect(plugin.load.order).toBe('pre')
  })
})

describe('resolving a ?raw specifier', () => {
  it('claims the id and strips the query before delegating', async () => {
    let asked: string | undefined
    const ctx = {
      resolve: async (id: string) => {
        asked = id
        return { id: '/abs/measuredPagination.js', external: false }
      },
      addWatchFile: () => {},
    }

    const resolved = await resolveId('./measuredPagination.js?raw', ctx)

    expect(asked).toBe('./measuredPagination.js')
    expect(resolved).toBe('\0formy-raw:/abs/measuredPagination.js')
  })

  it('leaves ordinary imports alone', async () => {
    const ctx = contextFor({ id: '/abs/x.js', external: false })

    expect(await resolveId('./measuredPagination.js', ctx)).toBeNull()
    expect(await resolveId('vue', ctx)).toBeNull()
  })

  it('does not claim ids that merely contain the word raw', async () => {
    const ctx = contextFor({ id: '/abs/x.js', external: false })

    expect(await resolveId('./raw-utils.js', ctx)).toBeNull()
    expect(await resolveId('./x.js?raw=1', ctx)).toBeNull()
  })

  it('declines rather than inventing a virtual id it cannot load', async () => {
    expect(await resolveId('./missing.js?raw', contextFor(null))).toBeNull()
    expect(
      await resolveId('./ext.js?raw', contextFor({ id: 'ext', external: true })),
    ).toBeNull()
  })
})

describe('loading a resolved ?raw id', () => {
  const file = resolve(clientRoot, 'lib/forms/pdf/measuredPagination.js')

  it('round-trips the file exactly', async () => {
    const code = (await load(`\0formy-raw:${file}`)) as string

    expect(evaluateModule(code)).toBe(readFileSync(file, 'utf8'))
  })

  /*
    The bug that made a green build ship a broken server.

    Nitro runs @rollup/plugin-replace over every module with
    `{'typeof window': '"undefined"'}`. It is textual, so it rewrote the
    contents of the string literal this plugin emits — injecting bare quotes
    into the middle of it and truncating the packer at the exact byte where
    `measuredPagination.js` writes `typeof window !== 'undefined'`.

    `nuxt build` still exited 0. `node --check` on the emitted chunk did not.
  */
  it('emits nothing Nitro will text-replace', async () => {
    const source = readFileSync(file, 'utf8')
    const code = (await load(`\0formy-raw:${file}`)) as string

    expect(source, 'fixture no longer covers the token that broke').toContain('typeof window')
    expect(code).not.toContain('typeof window')

    for (const token of ['import.meta.', 'globalThis.process.', '_import_meta_url_']) {
      expect(code).not.toContain(token)
    }
  })

  it('survives the replacement that used to corrupt it', async () => {
    const code = (await load(`\0formy-raw:${file}`)) as string

    // Nitro's exact configuration, applied to what we emit.
    const replaced = code.replace(/\btypeof window\b(?![.$])/g, '"undefined"')

    expect(replaced).toBe(code)
    expect(evaluateModule(replaced)).toBe(readFileSync(file, 'utf8'))
  })

  it('produces a string the emitted document can actually evaluate', async () => {
    const code = (await load(`\0formy-raw:${file}`)) as string
    const inlined = evaluateModule(code)

    // The point of inlining is that the print iframe and Browsershot run this
    // source. If the escaping were wrong the document would carry a syntax
    // error and silently keep the estimate.
    expect(inlined).toContain('export function packRowsIntoPages')
    expect(() => new Function(inlined.replace(/^export /gm, ''))).not.toThrow()
  })

  it('leaves ids belonging to other plugins alone', async () => {
    expect(await load('\0other:thing')).toBeNull()
    expect(await load('/abs/plain.js')).toBeNull()
  })
})
