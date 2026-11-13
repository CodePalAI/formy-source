// Whether a template is Formy-owned: its data/templates/content/<slug>.json
// holds a whole Formy-made record ("origin": "formy"), not an overlay on an
// upstream one. A shared spec that pins a template's legacy copy holds that
// copy only while the template is not owned; the template's revamp carries
// the spec's intent into a spec of its own.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isFormyOwned } from '../../lib/templates/formy-owned.js'
import { TEMPLATE_CONTENT_DIR, readTemplateContentFiles } from '../../lib/templates/template-content-files.mjs'

export function isOwnedTemplateSlug(slug) {
  const path = join(TEMPLATE_CONTENT_DIR, `${slug}.json`)
  return existsSync(path) && isFormyOwned(JSON.parse(readFileSync(path, 'utf8')))
}

// The slugs whose legacy copy a shared spec may still pin.
export const legacyTemplateSlugs = slugs => slugs.filter(slug => !isOwnedTemplateSlug(slug))

let contentFiles = null

/**
 * A template a shared spec can show a legacy mechanism on (a Hebrew overlay
 * on the API's record, a local record the API may not know): `preferred`
 * while it is not owned and `fits(file, slug)` its content file, else the
 * first other such template in slug order. Undefined once none is left, and
 * the spec's case skips with `it.runIf()`: no page runs the mechanism then.
 *
 * @param {string} preferred
 * @param {(file: any, slug: string) => unknown} [fits]
 * @returns {string | undefined}
 */
export function legacyExample(preferred, fits = () => true) {
  contentFiles ??= readTemplateContentFiles()
  const usable = slug => contentFiles.has(slug)
    && !isFormyOwned(contentFiles.get(slug))
    && Boolean(fits(contentFiles.get(slug), slug))
  return usable(preferred) ? preferred : [...contentFiles.keys()].find(usable)
}
