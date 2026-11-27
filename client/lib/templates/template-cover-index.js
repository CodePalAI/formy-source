import { isTemplateCoverVersion } from './template-cover.js'

// Which templates have a cover (client/data/templates/covers/<slug>.json), and
// its version, for the cards that show it. A card renders wherever templates
// are listed (/templates, the gallery, a template's related cards), from data
// that never passes through the template's own page, so it looks its cover up
// here by slug.
//
// Only each file's `version` is bundled. The query makes these modules
// distinct from the ones template-page-registry.js loads lazily for a page:
// a module imported both ways cannot be split, so every cover file would
// otherwise land whole, alt text included, in the chunk of every card.
//
// The query ends in `.json` on purpose (Vite's `lang.<ext>` idiom).
// @nuxtjs/i18n wraps vite:json and skips every id that does not end in
// `.json`, so a bare `?cover-version` reached Rollup as raw JSON and failed
// the production build. vitest does not load that wrapper;
// test/unit/template-cover-index-build.test.ts builds this file through it.
const versions = import.meta.glob('../../data/templates/covers/*.json', {
  eager: true,
  import: 'version',
  query: '?cover-version&lang.json',
})

const versionBySlug = new Map(Object.entries(versions).map(([path, version]) => [
  path.slice(path.lastIndexOf('/') + 1, -'.json'.length),
  version,
]))

// The cover version of the template `slug`, or null when it has no cover.
export function templateCoverVersion(slug) {
  const version = versionBySlug.get(String(slug || ''))
  return isTemplateCoverVersion(version) ? version : null
}
