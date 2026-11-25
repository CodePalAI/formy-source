import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { readTemplateContentFiles, TEMPLATE_CONTENT_SLUG } from '../../lib/templates/template-content-files.mjs'

const clientRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const contentDir = path.join(clientRoot, 'data/templates/content')
const formTemplatesDir = path.join(clientRoot, 'data/forms/templates')
const readClientFile = (relativePath: string) =>
  fs.readFileSync(path.join(clientRoot, relativePath), 'utf8')

// The Hebrew template catalog is the single source of truth for which
// /templates/{slug} pages exist and what they say. It used to be duplicated
// across six files: three live catalogs plus content.he.runtime.json,
// content.he.runtime.js and content.he.runtime.overrides.js. Those three were
// stale mirrors — every slug in them was already covered by a live source, but
// 12, 13 and 23 entries respectively had drifted to copy that no longer matched
// what the site renders, and the runtime localizer never even loaded them.
// The damage was silent and asymmetric: the runtime read the .txt catalogs
// while sitemap.js and the SEO tooling read the stale .json, so the HTML
// sitemap advertised six template names that differed from the page titles,
// and `scripts/seo-content-uniqueness.mjs` audited stale copy for 27 slugs
// because the mirror was spread *over* content.he.json.
//
// The three live catalogs (content.he.json, content.he.runtime.txt and
// content.he.runtime.overrides.txt) and pageFallbacks.js went next. Every
// template page and /pricing downloaded all four (~863 KB brotli) to render
// one template, and every edit to one template touched the files every other
// edit touched. Each template now owns data/templates/content/<slug>.json.
//
// These cases keep the catalog in exactly those files, keep every consumer
// reading them the same way, and keep each page loading only what it renders.

// The Node consumers that enumerate the catalog to decide which template pages
// exist or what they contain. Reading the files through the shared reader is
// what keeps them from seeing a different site than the one that ships.
const NODE_CONSUMERS = [
  'sitemap.js',
  'scripts/seo-content-uniqueness.mjs',
  'scripts/seo-revenue-opportunities.mjs',
  'scripts/seo/internal-link-audit.mjs',
]

// Code that is bundled into the app.
const RUNTIME_ROOTS = [
  'app.vue', 'error.vue', 'components', 'composables', 'layouts', 'lib',
  'middleware', 'mixins', 'pages', 'plugins', 'server', 'stores',
]

// The modules that hold catalog data: the content files, the generated card
// index and search corpus, the registry that maps every slug to its file's
// chunk, and the Node-only reader.
const CATALOG_DATA = /data\/templates\/content|virtual:template-(?:card-index|search-text|capability-index)|template-content-registry|template-content-files/

const IMPORT_SPECIFIER = /(?:\bfrom\s*|\bimport\s+|\bimport\s*\(\s*|\bimport\.meta\.glob\(\s*)(['"])([^'"\n]+)\1/g

const RETIRED = [
  // The stale mirrors removed first.
  'content.he.runtime.json',
  'content.he.runtime.js',
  'content.he.runtime.overrides.js',
  // The shared catalogs the content files replaced, and their loaders.
  'forms/templates/content.he.json',
  'forms/templates/content.he.runtime.txt',
  'forms/templates/content.he.runtime.overrides.txt',
  'forms/templates/pageFallbacks.js',
  'composables/data/useLocalizedTemplateContent',
  'lib/templates/runtime-template-catalog',
  // The export of the local templates for the API, and the API's copy it wrote:
  // the API reads the content files itself (api/app/Service/Templates/TemplateContentFiles.php).
  'scripts/export-local-templates.mjs',
  'forms/templates/local-catalog.json',
]

// legacy-template-catalog.mjs names the retired catalogs for the lastmod
// generator, which still dates /templates/* from their git history, and for
// the split and port scripts, which read them at a git ref (never from the
// working tree). The lastmod contract test replays one in a fixture.
const HISTORY_READERS = new Set([
  'scripts/templates/legacy-template-catalog.mjs',
  'test/unit/seo-sitemap-lastmod-contract.test.ts',
])

// Specs in parallel workers create and delete fixture directories under data/
// while this walk runs, and one links back into data/seo. Never follow a
// symlink, and skip entries that vanish mid-walk.
const vanished = (error: unknown) => (error as NodeJS.ErrnoException)?.code === 'ENOENT'

const sourceFiles = (roots: string[]) => {
  const files: string[] = []
  const walk = (entryPath: string) => {
    let stat: fs.Stats
    try {
      stat = fs.lstatSync(entryPath)
    }
    catch (error) {
      if (vanished(error)) return
      throw error
    }
    if (stat.isSymbolicLink()) return
    if (stat.isDirectory()) {
      let names: string[]
      try {
        names = fs.readdirSync(entryPath)
      }
      catch (error) {
        if (vanished(error)) return
        throw error
      }
      for (const name of names) {
        if (name !== 'node_modules') walk(path.join(entryPath, name))
      }
    }
    else if (/\.(js|mjs|cjs|ts|vue)$/.test(entryPath)) {
      files.push(path.relative(clientRoot, entryPath))
    }
  }
  for (const root of roots) {
    const rootPath = path.join(clientRoot, root)
    if (fs.existsSync(rootPath)) walk(rootPath)
  }
  return files.sort()
}

describe('hebrew template catalog sources', () => {
  it('keeps the catalog in one content file per template', () => {
    const fileNames = fs.readdirSync(contentDir)
    const misnamed = fileNames.filter(fileName =>
      !fileName.endsWith('.json') || !TEMPLATE_CONTENT_SLUG.test(fileName.slice(0, -'.json'.length)),
    )

    expect(misnamed, 'data/templates/content holds only <slug>.json files').toEqual([])
    // The reader validates every file and throws naming the first it cannot use.
    expect(readTemplateContentFiles().size).toBe(fileNames.length)
  })

  it('leaves no shared catalog behind', () => {
    const shared = fs.readdirSync(formTemplatesDir).filter(fileName => /^(content\.he\.|pageFallbacks\.)/.test(fileName))

    expect(
      shared,
      'a shared template catalog reappeared — a template\'s copy belongs in data/templates/content/<slug>.json',
    ).toEqual([])
  })

  it.each(NODE_CONSUMERS)('reads the content files through the shared reader in %s', (relativePath) => {
    expect(readClientFile(relativePath)).toMatch(/from ['"][^'"]*lib\/templates\/template-content-files\.mjs['"]/)
  })

  it('loads catalog data only where a page asks for it', () => {
    const imports: Record<string, string[]> = {}
    for (const relativePath of sourceFiles(RUNTIME_ROOTS)) {
      for (const match of readClientFile(relativePath).matchAll(IMPORT_SPECIFIER)) {
        const specifier = match[2]
        if (!CATALOG_DATA.test(specifier)) continue
        const kind = match[0].startsWith('import.meta.glob')
          ? 'lazy glob'
          : /^import\s*\(/.test(match[0]) ? 'dynamic' : 'static'
        ;(imports[relativePath] ||= []).push(`${kind} ${specifier}`)
      }
    }

    // A static import here would put the whole catalog, or the map of every
    // template's chunk, into the bundle of every page that reaches the module.
    expect(imports).toEqual({
      'composables/query/useTemplates.js': ['dynamic ~/lib/templates/template-content-registry.js'],
      'lib/templates/template-capability-index-loader.js': ['dynamic virtual:template-capability-index'],
      'lib/templates/template-card-index.js': ['dynamic virtual:template-card-index'],
      'lib/templates/template-content-registry.js': ['lazy glob ../../data/templates/content/*.json'],
      'lib/templates/template-search-text.js': ['dynamic virtual:template-search-text'],
    })
    expect(readClientFile('lib/templates/template-content-registry.js')).not.toMatch(/eager\s*:\s*true/)
  })

  it.each(RETIRED)('has no reference left to the retired %s', (retired) => {
    const selfPath = path.relative(clientRoot, fileURLToPath(import.meta.url))
    // Anchor on what closes a specifier, so `content.he.runtime.js` does not
    // match `content.he.runtime.json` and a `?raw` import is still caught.
    const reference = new RegExp(`${retired.replace(/\./g, '\\.')}(?:\\.js)?['"?\`]`)
    const offenders = sourceFiles(['composables', 'components', 'lib', 'pages', 'plugins', 'server', 'scripts', 'test', 'data', 'sitemap.js', 'nuxt.config.ts', 'vitest.config.ts'])
      .filter(relativePath => relativePath !== selfPath && !HISTORY_READERS.has(relativePath))
      .filter(relativePath => reference.test(readClientFile(relativePath)))

    expect(offenders, `${retired} was deleted but is still referenced by: ${offenders.join(', ')}`).toEqual([])
  })
})
