// Formy-owned templates. A content file with "origin": "formy" holds the
// template's whole Hebrew-native definition under "template", with no "he"
// overlay or "fallback" record beside it, and the API serves the same file.
// Contract: client/data/templates/README.md, "Owned templates".
//
// The app, the Node reader and the API's reader all derive the record the
// same way, so a record says it is owned wherever it travels.
import { coverImageUrl } from './template-cover.js'

export const FORMY_ORIGIN = 'formy'

// What an owned file replaced: a template the API proxied from upstream, a row
// of Formy's own templates table, or a page fallback that only this repo had.
export const FORMY_REPLACED_KINDS = Object.freeze(['upstream_proxy', 'formy_db', 'local_only'])

/**
 * Whether a template is Formy's own: the one test for it, wherever it runs.
 * True for an owned content file ({ "origin": "formy", "template": {...} }),
 * for the record built from one and for that record's card-index entry, which
 * carry its provenance. (A rendered list card is projected without it.)
 */
export const isFormyOwned = value => value?.origin === FORMY_ORIGIN || value?.provenance?.origin === FORMY_ORIGIN

/**
 * The record an owned file stands for: its template, with an id that no API
 * id can collide with, listed unless it says otherwise, the image its cover
 * gives it (`cover`: the parsed covers/<slug>.json, or null), and the
 * provenance the file states.
 */
export function formyOwnedRecord(file, cover = null) {
  const { template } = file
  return {
    ...template,
    id: template.id ?? `fallback-${template.slug}`,
    publicly_listed: template.publicly_listed ?? true,
    image_url: coverImageUrl(template.slug, cover),
    provenance: { origin: FORMY_ORIGIN, replaced: file.replaced, revamped_at: file.revamped_at },
  }
}
