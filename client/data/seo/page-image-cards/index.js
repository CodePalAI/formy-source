// The share cards of every indexable page outside /templates/<slug>, one file
// per group of families (scripts/seo/page-images/families/cards.mjs). The
// rules for an entry are in docs/seo/images/README.md, "Cards of the other
// pages".
import blog from './blog.js'
import changelog from './changelog.js'
import compare from './compare.js'
import developers from './developers.js'
import features from './features.js'
import guides from './guides.js'
import help from './help.js'
import integrations from './integrations.js'
import site from './site.js'
import solutions from './solutions.js'
import templateHubs from './template-hubs.js'
import tools from './tools.js'
import videos from './videos.js'

export default {
  blog,
  features,
  compare,
  site,
  help,
  guides,
  changelog,
  developers,
  tools,
  solutions,
  integrations,
  'template-hubs': templateHubs,
  videos,
}
