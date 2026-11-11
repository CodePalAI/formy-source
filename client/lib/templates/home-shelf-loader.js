import { fetchTemplateCatalog } from '~/composables/query/useTemplates'
import { HOME_STARTER_SLUGS } from '~/lib/landing/home-starters.js'
import { buildHomeTemplateShelf } from './home-template-shelf.js'

/**
 * The homepage template shelf, from the same public catalog request, merge
 * and localization `/templates` uses, so the count on the homepage is the
 * count the gallery shows. Loaded behind a dynamic import, like the template
 * card index it localizes with: the server renders the shelf into the page
 * and a client only pulls either on a client-side visit that reaches it.
 *
 * Must run inside a Nuxt context: the API client reads the current actor.
 */
export function loadHomeTemplateShelf() {
  return fetchTemplateCatalog({ summary: true, public_only: true }, { cards: true })
    .then(cards => buildHomeTemplateShelf(cards, { exclude: HOME_STARTER_SLUGS }))
}
