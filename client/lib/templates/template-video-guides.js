// The template video guides: every template tutorial
// (data/templates/videos/<slug>.json) as a card in the "מדריכי וידאו לתבניות"
// section of /videos and as a line of llms.txt, grouped by the field the
// template serves. Both are built from the files themselves: the page through
// `virtual:template-video-guides` (scripts/templates/template-catalog-vite-plugin.mjs),
// llms.txt by scripts/template-videos/llms-guides.mjs. A new tutorial is listed
// without anyone editing a list.
//
// The template's page stays the video's one watch page: the player, the
// VideoObject, the chapters and the transcript live there. A guide only links
// to it, at the player.
//
// Build time only: the page imports the virtual module, never this file.

import { pathIsInSitemapExclude } from '../seo/indexability-contract.js'
import { isFormyOwned } from './formy-owned.js'
import { readTemplateVideo } from './template-page-validation.js'

// The id of the player's section on a template page (TemplateVideo.vue).
export const TEMPLATE_VIDEO_ANCHOR = 'template-video'
// The guides' section on /videos.
export const TEMPLATE_VIDEO_GUIDES_ANCHOR = 'template-video-guides'

// The Israeli government forms go by their number (form-101, form-116), the
// rule the home shelf uses too (home-template-shelf.js).
const GOVERNMENT_FORM_SLUG = /^form-\d+$/
// The industry most templates carry beside their own.
const GENERIC_INDUSTRIES = new Set(['business_forms'])

const byIndustry = (...industries) => ({ industry }) => industries.includes(industry)

// In display order. A guide joins the first group that claims it: the
// government forms by slug, the rest by the template's first industry that is
// not a generic one. The last group takes whatever is left.
export const TEMPLATE_VIDEO_GUIDE_GROUPS = Object.freeze([
  {
    id: 'government',
    title: 'טפסים ממשלתיים',
    llmsTitle: 'Israeli government forms',
    hub: { path: '/templates/israeli-government-forms', label: 'לכל הטפסים הממשלתיים' },
    claims: ({ slug }) => GOVERNMENT_FORM_SLUG.test(slug),
  },
  {
    id: 'hr',
    title: 'משאבי אנוש',
    llmsTitle: 'Human resources',
    hub: { path: '/templates/industries/human_resources_forms', label: 'לכל טפסי משאבי האנוש' },
    claims: byIndustry('human_resources_forms'),
  },
  {
    id: 'automotive',
    title: 'רכב',
    llmsTitle: 'Vehicles and garages',
    hub: { path: '/templates/industries/automotive_forms', label: 'לכל טפסי הרכב' },
    claims: byIndustry('automotive_forms'),
  },
  {
    id: 'field',
    title: 'בנייה ושירותי שטח',
    llmsTitle: 'Construction and field services',
    hub: { path: '/templates/industries/construction_forms', label: 'לכל טפסי הבנייה' },
    claims: byIndustry('construction_forms', 'services_forms'),
  },
  {
    id: 'education',
    title: 'חינוך וילדים',
    llmsTitle: 'Education and childcare',
    // The education hub left the index on 2026-11-05; the childcare hub
    // features most of this group's templates.
    hub: { path: '/templates/industries/childcare_forms', label: 'לכל הטפסים לגנים ולמעונות יום' },
    claims: byIndustry('education_forms', 'childcare_forms', 'summer_camps_forms'),
  },
  {
    id: 'business',
    title: 'עסקים, אירועים ומכירות',
    llmsTitle: 'Business, events and sales',
    hub: { path: '/templates', label: 'לכל התבניות' },
    claims: () => true,
  },
])

// "טופס 101 להדפסה: PDF רשמי ומדריך קצר": every title names the template,
// then what the video shows. A card sets the two apart.
export function splitGuideTitle(title) {
  const index = title.indexOf(': ')
  if (index <= 0 || index + 2 >= title.length) return { lead: title, rest: '' }
  return { lead: title.slice(0, index), rest: title.slice(index + 2) }
}

// An owned template's record, or a local one's; an API template has neither.
function templateRecordOf(entry) {
  if (isFormyOwned(entry)) return entry.template ?? null
  return entry?.fallback ?? null
}

const collator = new Intl.Collator('he', { numeric: true })
const byTitle = (a, b) => collator.compare(a.title, b.title) || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0)

function guideOf(video) {
  return {
    slug: video.slug,
    path: `/templates/${video.slug}`,
    href: `/templates/${video.slug}#${TEMPLATE_VIDEO_ANCHOR}`,
    title: video.title,
    ...splitGuideTitle(video.title),
    duration: video.duration,
    poster: { ...video.media.poster },
    // an industry hub says what its videos are made of (videosAiDisclosure)
    ...(video.screenOnly ? { screenOnly: true } : {}),
  }
}

/**
 * `videos`: slug → parsed video file; `content`: slug → parsed content file
 * (template-content-files.mjs reads both). Returns the non-empty groups in
 * display order, each with its guides sorted by title. A file the page would
 * not render is left out, and so is a template whose page is not published.
 */
export function buildTemplateVideoGuides(videos, { content }) {
  const groups = TEMPLATE_VIDEO_GUIDE_GROUPS.map(group => ({ group, guides: [] }))
  for (const [slug, data] of videos) {
    const video = readTemplateVideo(data, { slug })
    const entry = content.get(slug)
    const record = entry ? templateRecordOf(entry) : null
    if (!video || !entry || record?.publicly_listed === false || pathIsInSitemapExclude(`/templates/${slug}`)) continue
    const industry = (record?.industries ?? []).find(id => !GENERIC_INDUSTRIES.has(id)) ?? null
    groups.find(({ group }) => group.claims({ slug, industry })).guides.push(guideOf(video))
  }
  return {
    groups: groups
      .filter(({ guides }) => guides.length)
      .map(({ group, guides }) => ({
        id: group.id,
        title: group.title,
        llmsTitle: group.llmsTitle,
        hub: { ...group.hub },
        guides: guides.sort(byTitle),
      })),
  }
}

// Every guide, in display order.
export function templateVideoGuideList({ groups }) {
  return groups.flatMap(group => group.guides)
}
