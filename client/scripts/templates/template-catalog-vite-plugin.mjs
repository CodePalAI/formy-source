/**
 * Builds three modules from data/templates/ at build time, so no committed
 * file lists every template and parallel edits never conflict:
 *
 * - `virtual:template-card-index`: what a template list needs of every
 *   template. The card fields of each template's own `he` (no aliases; the
 *   loader adds them), and each local template's card in gallery order.
 *   Loaded by lists (the gallery, the hubs, the related templates, the home
 *   shelf and /sitemap), never by a template page's own render.
 * - `virtual:template-search-text`: the descriptions the gallery search
 *   matches, loaded only once someone searches.
 * - `virtual:template-capability-index`: for each capability, the templates
 *   whose own form already uses it (lib/templates/template-capability-index.js),
 *   for the lists on the capability pages.
 * - `virtual:template-video-guides`: every template tutorial (videos/) as a
 *   card of the /videos page, grouped by field (lib/templates/template-video-guides.js).
 *
 * The card index, the search text and the capability index are imported
 * lazily (lib/templates/template-card-index.js, template-search-text.js and
 * template-capability-index-loader.js), so each becomes a chunk of its own;
 * /videos imports the video guides.
 *
 * It also names the chunk of each template's own file (content/, covers/,
 * videos/ and pages/) without the slug; see perTemplateChunkName.
 */
import { readdirSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { buildTemplateCapabilityIndex } from '../../lib/templates/template-capability-index.js'
import { TEMPLATE_CONTENT_DIR, localTemplateRecords, ownTemplateHeContent, readTemplateContentFiles, readTemplateCoverFiles, readTemplateVideoFiles, templateHeContent } from '../../lib/templates/template-content-files.mjs'
import { TEMPLATE_CARD_HE_FIELDS, TEMPLATE_LOCAL_CARD_FIELDS } from '../../lib/templates/template-localization.js'
import { buildTemplateVideoGuides } from '../../lib/templates/template-video-guides.js'

export const TEMPLATE_CARD_INDEX_ID = 'virtual:template-card-index'
export const TEMPLATE_SEARCH_TEXT_ID = 'virtual:template-search-text'
export const TEMPLATE_CAPABILITY_INDEX_ID = 'virtual:template-capability-index'
export const TEMPLATE_VIDEO_GUIDES_ID = 'virtual:template-video-guides'

// Rollup names a lazily imported file's chunk after the file, so the server
// chunk of a template's own file carries its slug, and a long slug takes
// dist/server/_nuxt/<slug>-<hash>.js.map.json past 100 bytes. Nuxt's build
// cache, which hands the Vue build to the isolated Nitro phase
// (scripts/build-stage.mjs), is a ustar archive whose names stop at 100 bytes:
// the chunk would not survive the handoff. These chunks get a fixed name.
const PER_TEMPLATE_CHUNK_NAMES = { content: 'template-content', covers: 'template-cover', videos: 'template-video', pages: 'template-page' }

export function perTemplateChunkName(moduleId, templatesDir = dirname(TEMPLATE_CONTENT_DIR)) {
  if (!moduleId?.endsWith('.json')) return null
  const [directory, file, ...rest] = relative(templatesDir, moduleId).split(sep)
  return file && rest.length === 0 && Object.hasOwn(PER_TEMPLATE_CHUNK_NAMES, directory)
    ? PER_TEMPLATE_CHUNK_NAMES[directory]
    : null
}

const pick = (object, fields) => {
  const picked = {}
  for (const field of fields) {
    if (object[field] !== undefined) picked[field] = object[field]
  }
  return picked
}

// `covers`: slug → parsed cover, which an owned template's card takes its
// image from (template-cover.js). Read from data/templates/covers/ when absent.
export function buildTemplateCardIndex(files, { covers } = {}) {
  const he = {}
  for (const [slug, entry] of Object.entries(ownTemplateHeContent(files, { covers }))) {
    he[slug] = pick(entry, TEMPLATE_CARD_HE_FIELDS)
  }
  return {
    he,
    local: localTemplateRecords(files, { covers }).map(record => pick(record, TEMPLATE_LOCAL_CARD_FIELDS)),
  }
}

// `he`: slug → the description a template's Hebrew content sets, aliases
// included. `inherit`: slug → a local template's own description, which a
// card built from that record inherits when its `he` sets none.
export function buildTemplateSearchText(files, { covers } = {}) {
  const he = {}
  for (const [slug, entry] of Object.entries(templateHeContent(files, { covers }))) {
    if (entry.description !== undefined) he[slug] = entry.description
  }
  const inherit = {}
  for (const record of localTemplateRecords(files, { covers })) {
    if (record.description !== undefined) inherit[record.slug] = record.description
  }
  return { he, inherit }
}

// The slugs of the templates that have a file in one of data/templates/'s
// per-template folders (videos/, pages/).
function slugsWithFile(directory) {
  try {
    return new Set(readdirSync(directory)
      .filter(fileName => fileName.endsWith('.json'))
      .map(fileName => fileName.slice(0, -'.json'.length)))
  }
  catch (error) {
    if (error.code === 'ENOENT') return new Set()
    throw error
  }
}

// capability id → the templates whose own form uses it, best first.
export function buildTemplateCapabilityIndexModule(files, { covers, templatesDir = dirname(TEMPLATE_CONTENT_DIR) } = {}) {
  return buildTemplateCapabilityIndex(files, {
    covers: covers || new Map(),
    videos: slugsWithFile(join(templatesDir, 'videos')),
    pages: slugsWithFile(join(templatesDir, 'pages')),
  })
}

// Each module's data, from the files it reads (`read`: one reader per
// directory, so a module reads only what it needs).
const BUILDERS = {
  [TEMPLATE_CARD_INDEX_ID]: read => buildTemplateCardIndex(read.content(), { covers: read.covers() }),
  [TEMPLATE_SEARCH_TEXT_ID]: read => buildTemplateSearchText(read.content(), { covers: read.covers() }),
  [TEMPLATE_CAPABILITY_INDEX_ID]: read => buildTemplateCapabilityIndexModule(read.content(), { covers: read.covers(), templatesDir: read.templatesDir }),
  [TEMPLATE_VIDEO_GUIDES_ID]: read => buildTemplateVideoGuides(read.videos(), { content: read.content() }),
}
const RESOLVED_PREFIX = '\0formy:'

// JSON.parse of a string literal parses faster than the same object literal.
const toModule = data => `export default JSON.parse(${JSON.stringify(JSON.stringify(data))})\n`

export function templateCatalogVitePlugin({ dir = TEMPLATE_CONTENT_DIR } = {}) {
  const resolvedIds = Object.keys(BUILDERS).map(id => `${RESOLVED_PREFIX}${id}`)
  const templatesDir = dirname(dir)
  const coversDir = join(templatesDir, 'covers', sep)
  const videosDir = join(templatesDir, 'videos', sep)
  const pagesDir = join(templatesDir, 'pages', sep)
  const read = {
    templatesDir,
    content: () => readTemplateContentFiles({ dir }),
    covers: () => readTemplateCoverFiles({ dir: coversDir }),
    videos: () => readTemplateVideoFiles({ dir: videosDir }),
  }

  return {
    name: 'formy:template-catalog',

    resolveId(id) {
      return Object.hasOwn(BUILDERS, id) ? `${RESOLVED_PREFIX}${id}` : null
    },

    load(id) {
      if (!id.startsWith(RESOLVED_PREFIX)) return null
      const builder = BUILDERS[id.slice(RESOLVED_PREFIX.length)]
      if (!builder) return null
      return toModule(builder(read))
    },

    outputOptions(options) {
      const chunkFileNames = options.chunkFileNames ?? '[name]-[hash].js'
      return {
        ...options,
        chunkFileNames: (chunk) => {
          const name = perTemplateChunkName(chunk.facadeModuleId, templatesDir)
          const pattern = typeof chunkFileNames === 'function'
            ? chunkFileNames(name ? { ...chunk, name } : chunk)
            : chunkFileNames
          return name ? pattern.replaceAll('[name]', name) : pattern
        },
      }
    },

    // A saved content file (or cover, for an owned template's card, or video,
    // for /videos) changes these modules, and the capability index also ranks
    // by a template's video and page override. Vite tracks the per-template
    // JSON imports itself; these it has to be told about.
    configureServer(server) {
      const watched = [dir, coversDir, videosDir, pagesDir]
      server.watcher.add(watched)
      const reload = (file) => {
        if (!watched.some(directory => file.startsWith(directory)) || !file.endsWith('.json')) return
        const graphs = server.environments
          ? Object.values(server.environments).map(environment => environment.moduleGraph)
          : [server.moduleGraph]
        let invalidated = false
        for (const graph of graphs) {
          for (const resolvedId of resolvedIds) {
            const module = graph.getModuleById(resolvedId)
            if (module) {
              graph.invalidateModule(module)
              invalidated = true
            }
          }
        }
        if (invalidated) server.ws.send({ type: 'full-reload' })
      }
      server.watcher.on('add', reload)
      server.watcher.on('change', reload)
      server.watcher.on('unlink', reload)
    },
  }
}
