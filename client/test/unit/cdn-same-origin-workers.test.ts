import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// Build chunks are served from the asset CDN (assets.<domain>, see
// infra/terraform/cdn_assets.tf), a different origin from the page. A browser
// refuses to start a worker whose script lives on another origin, so a worker
// built from a chunk-relative URL, such as `new Worker(new URL('./x.js',
// import.meta.url))` or a plain `?worker` import, passes every local check and
// throws SecurityError in production.
describe('workers start from the page origin while chunks come from the CDN', () => {
  const clientRoot = resolve(__dirname, '../..')
  const sourceRoots = [
    'app.vue',
    'error.vue',
    'components',
    'composables',
    'layouts',
    'lib',
    'middleware',
    'mixins',
    'pages',
    'plugins',
    'stores',
    'utils',
  ]

  function sourceFiles(path: string): string[] {
    const full = resolve(clientRoot, path)
    if (!existsSync(full)) return []
    if (/\.(?:js|mjs|ts|vue)$/.test(full)) return [full]

    return readdirSync(full, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? sourceFiles(relative(clientRoot, join(full, entry.name)))
        : /\.(?:js|mjs|ts|vue)$/.test(entry.name)
          ? [join(full, entry.name)]
          : [],
    )
  }

  const files = sourceRoots.flatMap(sourceFiles)

  it('constructs no worker from a script URL', () => {
    const offenders = files.filter((file) =>
      /new\s+(?:Shared)?Worker\s*\(|serviceWorker\s*\.\s*register\s*\(/.test(readFileSync(file, 'utf8')),
    )

    expect(offenders.map((file) => relative(clientRoot, file))).toEqual([])
  })

  it('inlines every first-party worker so it starts from a same-origin blob', () => {
    const workerImports = files.flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/['"]([^'"\n]+\?worker\b[^'"\n]*)['"]/g)]
        .map((match) => `${relative(clientRoot, file)}: ${match[1]}`),
    )

    expect(workerImports.length).toBeGreaterThan(0)
    expect(workerImports.filter((entry) => !/[?&]inline\b/.test(entry))).toEqual([])
  })

  it('imports inlined workers on demand, so their code stays off the pages that never start them', () => {
    // An inlined worker ships inside whichever chunk imports it. A static import
    // from a module on the public form path would make every respondent
    // download a worker that only some forms use.
    const staticImports = files.flatMap((file) =>
      [...readFileSync(file, 'utf8').matchAll(/\bfrom\s*['"]([^'"\n]+\?worker\b[^'"\n]*)['"]/g)]
        .map((match) => `${relative(clientRoot, file)}: ${match[1]}`),
    )

    expect(staticImports).toEqual([])
  })

  it('relies on pdf.js wrapping its own cross-origin worker in a blob', () => {
    // pdf.js is handed a CDN workerSrc through `?url` and starts it through a
    // same-origin blob when the origins differ. An upgrade that dropped that
    // would break every PDF surface the same way.
    const pdfjs = readFileSync(resolve(clientRoot, 'node_modules/pdfjs-dist/build/pdf.mjs'), 'utf8')

    expect(pdfjs).toMatch(/_isSameOrigin\(window\.location\.href, workerSrc\)/)
    expect(pdfjs).toContain('_createCDNWrapper')
  })
})
