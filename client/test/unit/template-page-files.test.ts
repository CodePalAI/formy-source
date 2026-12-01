import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { NOINDEXED_TEMPLATE_SLUGS } from '~/lib/seo/indexability-contract.js'
import { TEMPLATE_CONTENT_DIR, TEMPLATE_COVERS_DIR, TEMPLATE_VIDEOS_DIR } from '~/lib/templates/template-content-files.mjs'
import { TEMPLATE_MEDIA_DIR } from '~/lib/templates/template-media.js'
import { TEMPLATE_PAGE_BLOCK_FIELDS } from '~/lib/templates/template-page-override.js'
import { validateTemplateCover, validateTemplatePageOverride, validateTemplateVideo } from '~/lib/templates/template-page-validation.js'
import { buildTemplateSitemapEntries } from '~/lib/templates/template-sitemap-entries.js'
import { COVER_DATA_DIR, VIDEO_DATA_DIR } from '../../../scripts/template-videos/upload-media.mjs'
import { localizeTemplateForLocale, ownTemplateContentHe, templatePageFallbacks } from '../support/template-content.js'
import { isOwnedTemplateSlug } from '../support/template-ownership.js'
import { readTemplatePageBlocks } from '../support/template-page-blocks.js'

// Every committed per-template data file (client/data/templates/README.md):
// client/data/templates/videos/<slug>.json, client/data/templates/pages/<slug>.json
// and client/data/templates/covers/<slug>.json.
// A file that fails here would render nothing on its page, so it fails CI
// instead. With no files committed, every check passes vacuously.

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const repoRoot = resolve(clientRoot, '..')
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')

function dataFiles(directory: string) {
  const dir = resolve(clientRoot, 'data/templates', directory)
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter(fileName => !fileName.startsWith('.') && fileName !== 'README.md')
    .sort()
    .map(fileName => ({ fileName, slug: fileName.replace(/\.json$/, ''), path: `data/templates/${directory}/${fileName}` }))
}

const videoFiles = dataFiles('videos')
const pageFiles = dataFiles('pages')
const coverFiles = dataFiles('covers')

describe('template data directories', () => {
  // Several readers find a worker's files by directory: the page
  // (template-page-registry.js for videos, pages and covers,
  // template-content-registry.js for content and covers), the cards
  // (template-cover-index.js), the Node reader of the content files, covers
  // and videos (the /videos guides and llms.txt), the sitemap lastmod
  // generator and the media upload script.
  // Renaming one drops every file from that reader alone, and nothing else
  // fails.
  const videos = 'data/templates/videos'
  const pages = 'data/templates/pages'
  const covers = 'data/templates/covers'
  const content = 'data/templates/content'
  const globbed = (file: string) => [...read(file).matchAll(/import\.meta\.glob\('([^']+)\/\*\.json'/g)]
    .map(match => relative(clientRoot, resolve(clientRoot, dirname(file), match[1])))

  it('are where every reader looks', () => {
    expect(globbed('lib/templates/template-page-registry.js')).toEqual([videos, pages, covers])
    expect(globbed('lib/templates/template-content-registry.js')).toEqual([content, covers])
    expect(globbed('lib/templates/template-cover-index.js')).toEqual([covers])
    expect(relative(clientRoot, TEMPLATE_CONTENT_DIR)).toBe(content)
    expect(relative(clientRoot, TEMPLATE_COVERS_DIR)).toBe(covers)
    expect(relative(clientRoot, TEMPLATE_VIDEOS_DIR)).toBe(videos)

    // A video, an override, a content file or a cover changes what the page
    // renders, so it moves the page's sitemap lastmod and its JSON-LD
    // dateModified; only a commit marked `Lastmod-Neutral: true` (a byte-only
    // re-encode or re-crop of the same picture) does not. Other families in the
    // same array (help articles) list their own directories.
    const generator = read('scripts/generate-sitemap-lastmod.mjs')
    const start = generator.indexOf("prefix: '/templates/'", generator.indexOf('const PER_FILE_FAMILIES'))
    const families = generator.slice(start, generator.indexOf('\n  },\n', start))
    expect([...families.matchAll(/'client\/([^']+)'/g)].map(match => match[1])).toEqual([videos, pages, content, covers])

    expect(relative(clientRoot, VIDEO_DATA_DIR)).toBe(videos)
    expect(relative(clientRoot, COVER_DATA_DIR)).toBe(covers)
  })

  it('exist before the first file lands', () => {
    // Each keeps a .gitkeep: git does not record an empty directory.
    for (const dir of [videos, pages, covers]) expect(existsSync(resolve(clientRoot, dir)), `client/${dir}`).toBe(true)
    expect(readdirSync(resolve(clientRoot, content)).length, `client/${content}`).toBeGreaterThan(0)
  })
})

// Every template page the site publishes from its content files: the
// sitemap's, and a noindexed one, which stays live outside the sitemap.
const knownSlugs = new Set([
  ...buildTemplateSitemapEntries({ templateContent: ownTemplateContentHe })
    .map(entry => entry.url.replace(/^\/templates\//, '')),
  ...NOINDEXED_TEMPLATE_SLUGS,
])

const parse = (path: string) => JSON.parse(read(path))

// The block fields of one page override that have no block to replace: `has`
// holds the blocks [slug].vue has for its slug. An owned template's page has
// none of them, so there the file's fields are the blocks (README, "Page
// blocks").
function blockFieldProblems(path: string, data: Record<string, unknown>, { owned, has }: { owned: boolean, has: Set<string> }) {
  if (owned) return []
  return TEMPLATE_PAGE_BLOCK_FIELDS
    .filter(field => data?.[field] !== undefined && !has.has(field))
    .map(field => `${path}: ${field} has no block to replace on this template's page (it has: ${[...has].join(', ') || 'none'})`)
}

// The cue texts and times of a WebVTT file, in order.
function vttCues(text: string) {
  const seconds = (stamp: string) => {
    const parts = stamp.split(':').map(Number)
    return parts.reduce((total, part) => total * 60 + part, 0)
  }
  return text.replace(/\r\n/g, '\n').split(/\n{2,}/).flatMap((block) => {
    const lines = block.split('\n')
    const timing = lines.findIndex(line => line.includes('-->'))
    if (timing === -1) return []
    const [start, end] = lines[timing].split('-->').map(part => seconds(part.trim().split(/\s+/)[0]))
    return [{ start, end, text: lines.slice(timing + 1).join(' ').trim() }]
  })
}

function trackedFiles(path: string) {
  try {
    return execFileSync('git', ['ls-files', '--', path], { cwd: repoRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .split('\n')
      .filter(Boolean)
  } catch {
    return null
  }
}

describe('template video data files', () => {
  it('are JSON files named after a template slug', () => {
    for (const { fileName } of videoFiles) expect(fileName, fileName).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*\.json$/)
  })

  it('match the contract', () => {
    const problems = videoFiles.flatMap(({ slug, path }) => {
      const { errors, warnings } = validateTemplateVideo(parse(path), { slug })
      if (warnings.length) console.warn(`${path}: ${warnings.join('; ')}`)
      return errors.map(error => `${path}: ${error}`)
    })
    expect(problems).toEqual([])
  })

  it('belong to published templates', () => {
    expect(videoFiles.map(file => file.slug).filter(slug => !knownSlugs.has(slug))).toEqual([])
  })

  it('ship their captions, exactly the cues', () => {
    for (const { path } of videoFiles) {
      const data = parse(path)
      const captions = resolve(clientRoot, 'public', TEMPLATE_MEDIA_DIR.replace(/^\//, ''), data.media.captions)
      expect(existsSync(captions), `missing client/public${TEMPLATE_MEDIA_DIR}/${data.media.captions}`).toBe(true)
      const cues = vttCues(readFileSync(captions, 'utf8'))
      expect(cues.map(cue => cue.text), path).toEqual(data.cues.map((cue: { text: string }) => cue.text.replace(/\s+/g, ' ').trim()))
      cues.forEach((cue, index) => {
        expect(Math.abs(cue.start - data.cues[index].start), `${path} cue ${index} start`).toBeLessThan(0.01)
        expect(Math.abs(cue.end - data.cues[index].end), `${path} cue ${index} end`).toBeLessThan(0.01)
      })
    }
  })
})

describe('template page override files', () => {
  it('are JSON files named after a template slug', () => {
    for (const { fileName } of pageFiles) expect(fileName, fileName).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*\.json$/)
  })

  it('match the contract', () => {
    const problems = pageFiles.flatMap(({ slug, path }) => {
      // The page's own description and FAQ, which section ids and glossary
      // terms are checked against when the override does not replace them.
      const page = localizeTemplateForLocale(templatePageFallbacks[slug] ?? { slug })
      const { errors, warnings } = validateTemplatePageOverride(parse(path), {
        slug,
        knownSlugs,
        description: page?.description ?? null,
        questions: page?.questions ?? null,
        owned: isOwnedTemplateSlug(slug),
      })
      if (warnings.length) console.warn(`${path}: ${warnings.join('; ')}`)
      return errors.map(error => `${path}: ${error}`)
    })
    expect(problems).toEqual([])
  })

  it('replace only blocks their template has', () => {
    // quick_facts, page_sections, howto and glossary replace a block the
    // template's page already has, and add none (README, "Page blocks").
    const blocks = readTemplatePageBlocks()
    const problems = pageFiles.flatMap(({ slug, path }) => blockFieldProblems(path, parse(path), {
      owned: isOwnedTemplateSlug(slug),
      has: blocks.get(slug) ?? new Set<string>(),
    }))
    expect(problems).toEqual([])
  })

  it('let an owned template\'s file make its blocks', () => {
    // An owned template's page has none of [slug].vue's blocks, whatever the
    // code holds for its slug (README, "Owned templates"): its file's fields
    // are its blocks.
    const page = { quick_facts: [{ label: 'גוף מוסמך', value: 'רשות המסים' }], intro: 'פתיח' }
    const none = new Set<string>()
    expect(blockFieldProblems('pages/form-101.json', page, { owned: false, has: none })).toEqual([
      'pages/form-101.json: quick_facts has no block to replace on this template\'s page (it has: none)',
    ])
    expect(blockFieldProblems('pages/form-101.json', page, { owned: true, has: none })).toEqual([])
  })

  it('belong to published templates', () => {
    expect(pageFiles.map(file => file.slug).filter(slug => !knownSlugs.has(slug))).toEqual([])
  })

  it('link downloads that exist on this site', () => {
    const missing = pageFiles.flatMap(({ path }) => {
      const url = parse(path).download_url
      if (typeof url !== 'string' || !url.startsWith('/files/')) return []
      return existsSync(resolve(clientRoot, 'public', url.slice(1))) ? [] : [`${path}: client/public${url} does not exist`]
    })
    expect(missing).toEqual([])
  })
})

describe('template cover data files', () => {
  it('are JSON files named after a template slug', () => {
    for (const { fileName } of coverFiles) expect(fileName, fileName).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*\.json$/)
  })

  it('match the contract', () => {
    const problems = coverFiles.flatMap(({ slug, path }) => {
      const { errors, warnings } = validateTemplateCover(parse(path), { slug })
      if (warnings.length) console.warn(`${path}: ${warnings.join('; ')}`)
      return errors.map(error => `${path}: ${error}`)
    })
    expect(problems).toEqual([])
  })

  it('belong to published templates', () => {
    expect(coverFiles.map(file => file.slug).filter(slug => !knownSlugs.has(slug))).toEqual([])
  })
})

describe('template media in git', () => {
  it('commits only captions: videos and posters live in object storage', () => {
    const tracked = trackedFiles(`client/public${TEMPLATE_MEDIA_DIR}`)
    if (tracked === null) return
    expect(tracked.filter(path => !path.endsWith('.he.vtt'))).toEqual([])
  })

  it('keeps local preview media out of git', () => {
    const ignore = read('.gitignore')
    expect(ignore).toContain(`public${TEMPLATE_MEDIA_DIR}/*`)
    expect(ignore).toContain(`!public${TEMPLATE_MEDIA_DIR}/*.he.vtt`)
  })

  it('keeps no captions that no video file names', () => {
    const dir = resolve(clientRoot, 'public', TEMPLATE_MEDIA_DIR.replace(/^\//, ''))
    const tracked = trackedFiles(`client/public${TEMPLATE_MEDIA_DIR}`)
    if (!existsSync(dir) || tracked === null) return
    // The portrait cut's captions are not on the page, but may be committed.
    const named = new Set(videoFiles.flatMap(({ path }) => {
      const data = parse(path)
      return [data.media.captions, data.portrait?.captions].filter(Boolean)
    }))
    const orphans = tracked.map(path => path.split('/').pop()!).filter(fileName => !named.has(fileName))
    expect(orphans).toEqual([])
  })
})
