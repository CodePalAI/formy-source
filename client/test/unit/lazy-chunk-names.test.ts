import { globSync, readFileSync, readdirSync } from 'node:fs'
import { basename, dirname, extname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { perTemplateChunkName } from '../../scripts/templates/template-catalog-vite-plugin.mjs'

// Nuxt's build cache hands the Vue build to the isolated Nitro phase in a ustar
// archive whose names stop at 100 bytes (scripts/build-stage.mjs). Rollup names
// a lazily imported file's chunk after the file, so a long file name makes a
// server file dist/server/_nuxt/<name>-<hash>.js.map.json that does not
// survive the handoff, and the deploy fails, as it did on 2026-11-08. Template
// files get fixed chunk names (perTemplateChunkName) and page image records
// share one file name (PAGE_IMAGE_RECORD_FILE in lib/seo/page-images.js); this
// keeps every file a lazy glob of the app imports within the limit.
const CLIENT_ROOT = fileURLToPath(new URL('../../', import.meta.url))
const APP_DIRS = ['components', 'composables', 'layouts', 'lib', 'middleware', 'pages', 'plugins', 'stores', 'utils']
const GLOB_CALL = /import\.meta\.glob\(/g
const STRING_GLOB = /import\.meta\.glob\(\s*(['"`])([^'"`]+)\1\s*(?:,\s*(\{[^)]*\}))?\s*\)/g

const sourceFiles = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
  const path = join(dir, entry.name)
  if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : sourceFiles(path)
  return /\.(?:js|mjs|ts|vue)$/.test(entry.name) ? [path] : []
})

const appSources = () => APP_DIRS.flatMap((dir) => {
  try {
    return sourceFiles(join(CLIENT_ROOT, dir))
  } catch {
    return []
  }
})

function lazyGlobs() {
  const unread: string[] = []
  const globs = appSources().flatMap((file) => {
    const text = readFileSync(file, 'utf8')
    const calls = text.match(GLOB_CALL)?.length ?? 0
    const read = [...text.matchAll(STRING_GLOB)]
    if (read.length !== calls) unread.push(relative(CLIENT_ROOT, file))
    return read
      .filter(([, , , options = '']) => !/\beager\s*:\s*true\b/.test(options))
      .map(([, , pattern]) => ({ file, pattern }))
  })
  return { globs, unread }
}

const serverMapPath = (file: string) =>
  `dist/server/_nuxt/${perTemplateChunkName(file) ?? basename(file, extname(file))}-CQrr_KIo.js.map.json`

describe('lazily imported files', () => {
  it('reads every glob of the app as one literal pattern', () => {
    const { globs, unread } = lazyGlobs()
    expect(unread).toEqual([])
    expect(globs.length).toBeGreaterThan(0)
  })

  it('keeps the server path of every file a lazy glob imports within a ustar name', () => {
    const tooLong = lazyGlobs().globs.flatMap(({ file, pattern }) => {
      const cwd = pattern.startsWith('/') ? CLIENT_ROOT : dirname(file)
      const matched = globSync(pattern.replace(/^\//, ''), { cwd }).map(match => join(cwd, match))
      return matched
        .map(match => ({ glob: `${relative(CLIENT_ROOT, file)}: ${pattern}`, path: serverMapPath(match) }))
        .filter(({ path }) => Buffer.byteLength(path) > 100)
    })
    expect(tooLong).toEqual([])
  })
})
