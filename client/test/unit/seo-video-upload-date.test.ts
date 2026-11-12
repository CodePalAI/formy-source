import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// Guard for VideoObject provenance (SEO action-plan package S1).
//
// `uploadDate` is a required VideoObject property and it states one fact: when
// the clip was published. It is not the page's modification date. The two had
// been fused on /features/ai-form-builder, where `uploadDate` read the same
// `lastUpdatedIso` constant that feeds the WebPage `dateModified`, so every
// future copy edit would have silently re-dated a video nobody re-uploaded --
// the same "refreshed to look current" failure the sitemap lastmod contract
// exists to prevent, just in a different vocabulary.
//
// Video files are served from the repository, so their provenance is checkable
// rather than declared. The original AI demo clip has since been removed. The
// how-to clips build their VideoObject from data/seo/how-to-videos.js, whose
// upload dates and files are guarded by how-to-videos.test.ts; this guard
// stays for any page that writes a VideoObject inline.
// https://developers.google.com/search/docs/appearance/structured-data/video

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const pagesDir = resolve(clientRoot, 'pages')

function vueFilesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = resolve(dir, entry.name)
    if (entry.isDirectory()) return vueFilesUnder(full)
    return entry.isFile() && entry.name.endsWith('.vue') ? [full] : []
  })
}

const allPages = vueFilesUnder(pagesDir)
  .map((path) => ({ path, source: readFileSync(path, 'utf8') }))
const videoPages = allPages
  .filter(({ source }) => source.includes("'VideoObject'"))
  .map(({ path, source }) => ({ name: path.slice(clientRoot.length + 1), source }))

describe('VideoObject upload-date provenance', () => {
  it('scans the pages directory', () => {
    // Without this the suite would pass by enumerating nothing.
    expect(allPages.length).toBeGreaterThan(0)
  })

  it('does not date any video from the page modification constant', () => {
    for (const { name, source } of videoPages) {
      const uploadDate = source.match(/uploadDate:\s*([A-Za-z0-9_]+)/)?.[1]

      expect(uploadDate, name).toBeDefined()
      // The specific fusion this guard exists to prevent.
      expect(uploadDate, name).not.toBe('lastUpdatedIso')
    }
  })

  it('declares a real past upload date for every video', () => {
    for (const { name, source } of videoPages) {
      const constantName = source.match(/uploadDate:\s*([A-Za-z0-9_]+)/)?.[1]
      const declared = constantName
        ? source.match(new RegExp(`const ${constantName} = '([^']+)'`))?.[1]
        : undefined

      expect(declared, name).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(Number.isNaN(Date.parse(declared as string)), name).toBe(false)
      // A clip cannot have been uploaded in the future.
      expect(Date.parse(declared as string), name).toBeLessThanOrEqual(Date.now())
    }
  })

  it('points every contentUrl at a file that is actually served', () => {
    for (const { name, source } of videoPages) {
      const constantName = source.match(/contentUrl:\s*([A-Za-z0-9_]+)/)?.[1]?.replace(/Url$/, '')
      const assetPath = constantName
        ? source.match(new RegExp(`const ${constantName} = '([^']+)'`))?.[1]
        : undefined

      expect(assetPath, name).toMatch(/^\//)

      const onDisk = resolve(clientRoot, 'public', (assetPath as string).replace(/^\//, ''))
      expect(existsSync(onDisk), name).toBe(true)
      // An empty placeholder would satisfy existence but not availability.
      expect(statSync(onDisk).size, name).toBeGreaterThan(0)
    }
  })
})
