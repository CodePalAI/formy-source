import { describe, expect, it } from 'vitest'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { isBuiltin } from 'node:module'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const APP_DIR = fileURLToPath(new URL('../../', import.meta.url))
const nuxtConfig = readFileSync(fileURLToPath(new URL('../../nuxt.config.ts', import.meta.url)), 'utf8')

/**
 * Nitro externalises first-party source instead of bundling it, and for
 * anything under this app's own `lib/` that has never worked in `nuxt dev`:
 *
 *  - the specifier it emits into `.nuxt/dev/index.mjs` is relative with the
 *    wrong depth, so Node resolves it outside the project and every SSR render
 *    dies on `Cannot find module '/lib/...'`;
 *  - an externalised module never reaches Rollup, so `nitroRawQueryPlugin`
 *    never runs on it and `lib/forms/pdf/buildPdfHtml.js` — which inlines its
 *    sibling's source with Vite's `?raw` suffix — dies on
 *    `does not provide an export named 'default'`.
 *
 * Either one answers 500 on *every route in the app* while `nuxt build` stays
 * green, because the production build does go through Rollup. Nothing in CI
 * runs `nuxt dev`, so the only signal is a developer discovering the whole
 * product is down locally.
 *
 * It was patched twice, one directory at a time, and broke again both times as
 * soon as the server bundle reached a different `lib/` module. This pins the
 * general fix.
 */
describe('nitro must not externalise first-party lib/', () => {
  it('inlines the whole first-party lib directory', () => {
    expect(nuxtConfig).toMatch(
      /inline:\s*\[\s*FIRST_PARTY_LIB_DIR\s*(?:,\s*FIRST_PARTY_DATA_DIR\s*)?(?:,\s*\.\.\.FIRST_PARTY_SERVER_MODULES\s*)?(?:,\s*'[^']+'\s*)*,?\s*\]/,
    )
  })

  it('resolves that directory as an absolute path, not a bare regex', () => {
    // A `/[\\/]lib[\\/]/` regex would also match `node_modules/*/lib/` and drag
    // third-party packages into the server bundle.
    expect(nuxtConfig).toMatch(
      /const FIRST_PARTY_LIB_DIR = fileURLToPath\(new URL\('\.\/lib\/', import\.meta\.url\)\)/,
    )
    expect(nuxtConfig).toContain("import {fileURLToPath} from 'node:url'")
  })

  it('does not reintroduce per-subdirectory patches', () => {
    const inlineBlock = nuxtConfig.slice(nuxtConfig.indexOf('externals:'), nuxtConfig.indexOf('esbuild:'))
    expect(inlineBlock).not.toMatch(/lib\[\\\\\/\]sentry/)
    expect(inlineBlock).not.toMatch(/lib\[\\\\\/\]forms/)
  })

  it('still hands Nitro the ?raw resolver, which only runs on inlined modules', () => {
    expect(nuxtConfig).toContain('nitroRawQueryPlugin()')
  })
})

// Node can load these itself, so in `nuxt dev` Nitro hands them to Node unless
// they are inlined. TypeScript and JSON never qualify (Nitro only externalises
// what passes mlly's isValidNodeImport), so Rollup always bundles those.
const NODE_LOADABLE = /\.[cm]?js$/
const SOURCE = /\.[cm]?[jt]s$/
const ALIASES = ['~~/', '@@/', '~/', '@/']
const IMPORT_SPECIFIER = /(?:^|[^\w$.])(?:import|export)(?!\s+type\b)\s*(?:[^'"`;()]*?\s*from\s*)?['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/g

const stripComments = (source: string) => source
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:'"\\])\/\/.*$/gm, '$1')

const sourceFiles = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name)
  if (entry.isDirectory()) return sourceFiles(path)
  return SOURCE.test(entry.name) && !entry.name.endsWith('.d.ts') ? [path] : []
})

/** Absolute path of a first-party import, null if it cannot be found, undefined for packages and virtual ids. */
function resolveFirstParty(specifier: string, importer: string): string | null | undefined {
  const bare = specifier.split('?')[0]
  let base: string
  if (bare.startsWith('./') || bare.startsWith('../')) {
    base = resolve(dirname(importer), bare)
  } else {
    const alias = ALIASES.find((prefix) => bare.startsWith(prefix))
    if (!alias) return undefined
    base = join(APP_DIR, bare.slice(alias.length))
  }
  const candidates = [base, base.replace(/\.js$/, '.ts'), ...['.ts', '.js', '.mjs', '/index.ts', '/index.js', '/index.mjs'].map((suffix) => base + suffix)]
  return candidates.find((candidate) => existsSync(candidate) && statSync(candidate).isFile()) ?? null
}

/** Package name and optional subpath of a bare specifier such as `lodash/isEqual` or `@scope/pkg/sub`. */
const PACKAGE_SPECIFIER = /^((?:@[^/]+\/)?[^/]+)(?:\/(.+))?$/

/**
 * Every import reachable from the server bundle's entries, as paths relative to the app:
 * first-party modules it follows, and the packages those modules import.
 */
function walkServerImports() {
  const entries = [...sourceFiles(join(APP_DIR, 'server')), join(APP_DIR, 'sentry.server.config.ts')].filter(existsSync)
  const visited = new Set<string>()
  const imports: { importer: string, specifier: string, target: string | null }[] = []
  const packages: { importer: string, specifier: string }[] = []
  const queue = [...entries]
  while (queue.length > 0) {
    const file = queue.shift() as string
    if (visited.has(file)) continue
    visited.add(file)
    for (const match of stripComments(readFileSync(file, 'utf8')).matchAll(IMPORT_SPECIFIER)) {
      const specifier = match[1] ?? match[2]
      const target = resolveFirstParty(specifier, file)
      if (target === undefined) {
        // Nitro's externals plugin leaves virtual (`#…`, `\0…`, `virtual:`) and query ids to other plugins.
        if (!/^[#\0]|[:?]/.test(specifier) && !isBuiltin(specifier)) {
          packages.push({ importer: relative(APP_DIR, file), specifier })
        }
        continue
      }
      if (target?.includes(`${sep}node_modules${sep}`)) continue
      imports.push({ importer: relative(APP_DIR, file), specifier, target: target && relative(APP_DIR, target) })
      // A `?raw` import arrives as text through nitroRawQueryPlugin; its own imports never run.
      if (target && !specifier.includes('?') && SOURCE.test(target)) queue.push(target)
    }
  }
  return { imports, packages }
}

const serverGraph = walkServerImports()

// `data/` holds plain content modules (no Vue), so it is inlined whole, like
// `lib/`, rather than one file at a time: the /changelog feed route reaches a
// month file per month through lib/changelog.js.
const inlinesDataDir = () => /const FIRST_PARTY_DATA_DIR = fileURLToPath\(new URL\('\.\/data\/', import\.meta\.url\)\)/.test(nuxtConfig)
  && /externals:\s*\{\s*inline:\s*\[[^\]]*\bFIRST_PARTY_DATA_DIR\b/.test(nuxtConfig)

const listedServerModules = () => {
  const declaration = nuxtConfig.match(/const FIRST_PARTY_SERVER_MODULES = \[([\s\S]*?)\n\]/)
  return [...(declaration?.[1] ?? '').matchAll(/new URL\('\.\/([^']+)', import\.meta\.url\)/g)].map((match) => match[1])
}

/**
 * Inlining `lib/` covers only `lib/`. Bug 2's PDF mention formatting made
 * `lib/forms/pdf/PdfDocumentModel.js` (reached from `server/routes/__pdf/`)
 * import `components/forms/components/FormSubmissionFormatter.js`, and the dev
 * bundle emitted `../../../../../../components/forms/components/...`: every
 * route answered 500 in `nuxt dev` while `nuxt build` and all of CI stayed
 * green. This walks the imports the server can reach and requires every
 * first-party JavaScript module among them to be one Nitro inlines.
 */
describe('nitro must not externalise first-party JavaScript the server reaches', () => {
  const { imports } = serverGraph
  const targets = new Set(imports.flatMap(({ target }) => (target ? [target] : [])))
  const listed = listedServerModules()

  it('resolves every first-party import it follows', () => {
    expect(imports.filter(({ target }) => target === null)).toEqual([])
  })

  it('follows aliased and relative imports out of server/', () => {
    // `~/lib/...` from server/routes/__pdf/, then relative imports inside lib/.
    expect(targets).toContain('lib/forms/pdf/PdfDocumentModel.js')
    expect(imports.some(({ importer, specifier }) => importer.startsWith('lib/') && specifier.startsWith('.'))).toBe(true)
  })

  it('finds every server-reached JavaScript module inside lib/, server/, an inlined data/ or FIRST_PARTY_SERVER_MODULES', () => {
    const dataInlined = inlinesDataDir()
    const outside = imports.filter(({ target }) => target
      && NODE_LOADABLE.test(target)
      && !target.startsWith('lib/')
      && !target.startsWith('server/')
      && !(dataInlined && target.startsWith('data/'))
      && !listed.includes(target))
    expect(outside).toEqual([])
  })

  it('follows the /changelog feed route into data/, which is why data/ is inlined', () => {
    // server/routes/changelog/feed.xml.get.js -> lib/changelog.js -> data/.
    // Left external, each of these was emitted as `../../../../../../data/...`
    // and `nuxt dev` answered 500 on every route.
    expect(targets).toContain('data/changelog/index.js')
    expect(targets).toContain('data/seo/capability-directory.js')
    expect(inlinesDataDir()).toBe(true)
  })

  it('lists only modules that exist and that the server still reaches', () => {
    for (const path of listed) {
      expect(existsSync(join(APP_DIR, path)), path).toBe(true)
      expect(targets, path).toContain(path)
    }
  })
})

/** The package's root directory, looked up from the importing file the way Node does. */
function packageDirectory(name: string, importer: string): string | null {
  for (let dir = dirname(join(APP_DIR, importer)); ; dir = dirname(dir)) {
    const candidate = join(dir, 'node_modules', name)
    if (existsSync(join(candidate, 'package.json'))) return candidate
    if (dirname(dir) === dir) return null
  }
}

/** The quoted entries of Nitro's `externals.inline`. Nitro inlines every id that starts with one. */
const inlinedPackages = () => {
  const inline = nuxtConfig.match(/externals:\s*\{\s*inline:\s*\[([^\]]*)\]/)
  return [...(inline?.[1] ?? '').matchAll(/'([^']+)'/g)].map((match) => match[1])
}

/**
 * Bug 2 also made the PDF route reach `lib/forms/FormLogicConditionChecker.js`,
 * which imports `lodash/isEqual`. A production build externalises a package
 * import exactly as written, and Node's ESM resolver takes a subpath of a
 * package with no "exports" map literally: it does not add an extension or
 * look for an index file. `.output/server/chunks/routes/__pdf/render.post.mjs`
 * died on ERR_MODULE_NOT_FOUND, so every PDF answered 500. Pages kept working,
 * because Vite's SSR build appends the `.js`, and the dev server hands Node a
 * full path, so only the production server showed it. Nothing in CI starts
 * that server. This requires every such import the server reaches to belong
 * to a package Nitro inlines.
 */
describe('nitro must not externalise a package subpath that Node cannot load', () => {
  const { packages } = serverGraph
  const inlined = inlinedPackages()
  const unloadable = packages.filter(({ importer, specifier }) => {
    const [, name, subpath] = specifier.match(PACKAGE_SPECIFIER) ?? []
    if (!subpath) return false
    const dir = packageDirectory(name, importer)
    if (!dir) return true
    if (JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).exports !== undefined) return false
    const target = join(dir, subpath)
    return !(existsSync(target) && statSync(target).isFile())
  })

  it('collects the package imports of the modules it follows', () => {
    // The import that took the production PDF route down. If it moves, point this at another one.
    expect(packages).toContainEqual({ importer: 'lib/forms/FormLogicConditionChecker.js', specifier: 'lodash/isEqual' })
  })

  it('inlines every package that the server imports by a subpath Node cannot load', () => {
    expect(unloadable.filter(({ specifier }) => !inlined.some((pattern) => specifier.startsWith(pattern)))).toEqual([])
  })

  it('inlines only packages that are installed', () => {
    for (const name of inlined) {
      expect(existsSync(join(APP_DIR, 'node_modules', name, 'package.json')), name).toBe(true)
    }
  })
})
