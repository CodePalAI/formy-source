/**
 * The thumbnails the template cards may show (lib/templates/template-thumbs.js):
 * for each template whose page would show its phone figure, the figure's size
 * and files. The catalog, its hubs and the related templates of every
 * template page ask for them (composables/useTemplateThumbs.js).
 *
 * The figures come from the build (TEMPLATE_THUMBS, generated from
 * data/seo/page-images/), and so does what the build knows of each template's
 * form (#template-thumb-forms, scripts/seo/page-images/stale-module.mjs). The
 * rest of each form is the API's record of the template, as its page gets it:
 * from the public catalog, cached in memory per server and refreshed in the
 * background, as /_templates/cards does, or on its own for a template the
 * catalog leaves out. Only a hash per template is kept. Until the API has
 * been read, only Formy's own templates, whose form the build settles, can
 * show theirs, and the answer is not cached.
 */
import { setResponseHeader } from 'h3'
import forms from '#template-thumb-forms'
import { TEMPLATE_THUMBS } from '~/data/seo/page-images.generated.js'
import { freshTemplateThumbs } from '~/lib/templates/template-thumbs.js'
import { templateFormHashes } from '../../utils/templateFormHashes.js'

export default defineEventHandler((event) => {
  setResponseHeader(event, 'X-Robots-Tag', 'noindex, nofollow')
  setResponseHeader(event, 'Cache-Control', 'public, max-age=300')
  // A build that could not tell the forms shows no thumbnails.
  if (forms === null || typeof forms !== 'object') return { thumbs: {}, complete: true, missing: [] }
  return templateFormHashes().hashes().then(({ hashes, complete }) => {
    // An answer from an API that has not been read must not stick.
    if (!complete) setResponseHeader(event, 'Cache-Control', 'no-store')
    // `missing`: the templates with a thumbnail that this answer could not
    // tell about, so a page that lists one of them knows it is incomplete
    // (lib/seo/incomplete-render.js). All of them until the API was read.
    const missing = complete
      ? []
      : Object.keys(forms).filter(slug => !Object.hasOwn(forms[slug], 'fixed') && Object.hasOwn(TEMPLATE_THUMBS, slug) && !hashes.has(slug))
    return { thumbs: freshTemplateThumbs(TEMPLATE_THUMBS, { forms, hashes }), complete, missing }
  })
})
