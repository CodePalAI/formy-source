/**
 * @fileoverview The use-case guide of an upgraded industry hub
 * (/templates/industries/<slug>, SEO + GEO plan item #27): how the work runs
 * in that business, which of the hub's templates serves each step, what those
 * templates' forms already use, which Formy capabilities the workflow adds,
 * what Formy does not do there, the Israeli rules that bear on it (official
 * sources only), and a FAQ.
 *
 * The words live in one file per hub, data/seo/industry-hubs/<slug>.js; its
 * check date and capabilities in data/seo/industry-hub-provenance.js. Nothing
 * a reader sees about a template's form is written by hand: the "built in the
 * forms" table is read from each template's own definition, with the same
 * reader and plan labels as the template pages' chips (plan item #10), and the
 * plan of every capability comes from the /features directory rows and the
 * live plan matrix (plan item #8). A template whose form only the API holds is
 * left out of that table rather than guessed at.
 *
 * Only an upgraded hub loads this module, inside useAsyncData, so the result
 * travels in the payload and hydration never runs it. Every import below that
 * is not needed to say whether a hub has a guide is dynamic.
 */

import { hebrewDateLabel } from '../seo/content-provenance-note.js'
import { INDUSTRY_HUB_PROVENANCE, industryHubPath } from '../../data/seo/industry-hub-provenance.js'

const GUIDE_FILES = import.meta.glob('../../data/seo/industry-hubs/*.js', { import: 'default' })

const slugOfPath = (path) => path.slice(path.lastIndexOf('/') + 1, -'.js'.length)
const GUIDE_LOADERS = new Map(Object.entries(GUIDE_FILES).map(([path, load]) => [slugOfPath(path), load]))

/** The hubs that have a guide, in file order. */
export const INDUSTRY_HUB_GUIDE_SLUGS = Object.freeze([...GUIDE_LOADERS.keys()])

/** Whether /templates/industries/<slug> renders a guide. */
export const hasIndustryHubGuide = (slug) => GUIDE_LOADERS.has(String(slug ?? ''))

/** The guide file itself, or null. */
export function loadIndustryHubGuideSource(slug) {
  const key = String(slug ?? '')
  return GUIDE_LOADERS.has(key) ? GUIDE_LOADERS.get(key)() : Promise.resolve(null)
}

/** The id of the template player on a template page (TemplateVideo.vue). */
const TEMPLATE_VIDEO_ANCHOR = 'template-video'

// A chip whose own label counts its blocks ("שדות חתימה") reads, on a hub
// that lists several templates under it, by the capability's name.
const GROUP_LABELS = Object.freeze({
  'signature-field': 'שדה חתימה',
  'calculated-fields': 'שדה מחושב',
  'read-only-prefill': 'שדה ממולא ונעול',
})

const plainText = (value) => String(value ?? '')
  .replace(/<[^>]*>/g, ' ')
  .replace(/&nbsp;/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()

// A step or a limit may point the reader at the official page that does what
// Formy doesn't (a government service, the law it summarises): one line under
// its text, a lead-in and the link.
const guideLink = (link) => (link ? { lead: link.lead || '', href: link.href, label: link.label } : null)

const guideLimit = (item) => (typeof item === 'string'
  ? { text: item, link: null }
  : { text: item.text, link: guideLink(item.link) })

const guideSource = (source) => ({ ...source, accessedLabel: hebrewDateLabel(source.accessed) })

/** Every external link a guide shows: its steps', its limits' and its sources. */
export function guideOfficialLinks(guide) {
  const links = []
  for (const step of guide?.workflow?.steps || []) if (step.link) links.push(step.link.href)
  for (const item of guide?.limits?.items || []) if (typeof item !== 'string' && item.link) links.push(item.link.href)
  for (const source of guide?.israel?.introSources || []) links.push(source.url)
  for (const item of guide?.israel?.items || []) links.push(item.source.url)
  return links
}

/** The templates a guide names, each once, in the order its steps name them. */
export function guideTemplateRefs(guide) {
  const seen = new Map()
  for (const step of guide?.workflow?.steps || []) {
    for (const ref of step.templates || []) {
      if (!seen.has(ref.slug)) seen.set(ref.slug, ref)
    }
  }
  return [...seen.values()]
}

/**
 * The capabilities the templates' own forms use, grouped for the hub:
 * `[{ key, id, label, owner, gate, templates: [{ slug, path, label }] }]` in
 * chip order. `forms` is `[{ slug, label, structure }]`; a form without typed
 * blocks contributes nothing. `chipsOf` is templateCapabilityChips.
 */
export function groupTemplateChips(forms, chipsOf, options = {}) {
  const groups = new Map()
  const order = []
  for (const form of forms) {
    for (const chip of chipsOf(form.structure, options)) {
      const label = GROUP_LABELS[chip.id] || chip.label
      const key = `${chip.id}:${label}`
      if (!groups.has(key)) {
        groups.set(key, { key, id: chip.id, label, owner: chip.owner, gate: chip.gate, templates: [] })
        order.push(key)
      }
      const group = groups.get(key)
      if (!group.templates.some((entry) => entry.slug === form.slug)) {
        group.templates.push({ slug: form.slug, path: `/templates/${form.slug}`, label: form.label })
      }
    }
  }
  return order.map((key) => groups.get(key))
}

/**
 * One capability row of the guide as the page shows it: the /features
 * directory row's name, plan and owner page, with the guide's own sentence on
 * how this workflow uses it. Throws for an unknown row, so a renamed directory
 * row fails the build instead of showing a capability nobody checked.
 */
export function resolveGuideCapability(item, { rows, resolveAvailability, resolveDetails, resolveOwner, getHelpArticle, trialLabel = null, matrix, flags }) {
  const row = rows.find((candidate) => candidate.id === item.row)
  if (!row) throw new Error(`industry hub guide: unknown capability row "${item.row}"`)
  const availability = resolveAvailability(row, { matrix, flags })
  // A plan detail of the row (a sub-capability's own plan) shows only where
  // the guide's sentence relies on it, as the email to other recipients. A
  // key the row does not define is a typo and fails the build; a detail the
  // live matrix and switches leave out (a row switched off, a sub-capability
  // that reached the row's own plan) is simply not shown, so production state
  // can drop a line but never the whole guide.
  const wanted = new Set(item.details || [])
  const defined = new Set((row.details || []).map((detail) => detail.feature).filter(Boolean))
  const undefinedKeys = [...wanted].filter((feature) => !defined.has(feature))
  if (undefinedKeys.length) throw new Error(`industry hub guide: "${item.row}" defines no plan detail for ${undefinedKeys.join(', ')}`)
  const details = wanted.size
    ? resolveDetails(row, availability, { matrix }).filter((detail) => wanted.has(detail.feature)).map((detail) => detail.text)
    : []
  const helpSlug = item.help ? String(item.help).replace(/^\/help\//, '') : null
  const help = helpSlug ? getHelpArticle(helpSlug) : null
  if (item.help && !help) throw new Error(`industry hub guide: unknown help article "${item.help}"`)
  return {
    id: row.id,
    name: row.name,
    use: item.use,
    status: availability.status,
    availability: availability.label,
    trial: availability.trialWithheld ? trialLabel : null,
    details,
    owner: resolveOwner(row.owners),
    help: help ? { path: `/help/${helpSlug}`, title: help.title } : null,
  }
}

// Rounded like the spoken label and the player (TemplateVideo.vue), so a 46.6-second
// video reads 0:47 next to "47 שניות", not 0:46.
const durationOf = (seconds, clockTime) => (Number.isFinite(Number(seconds)) ? clockTime(Math.round(Number(seconds))) : '')

/**
 * The whole view model of a hub's guide, or null when the hub has none.
 * `matrix` and `flags` are the live plan matrix and feature flags (both fall
 * back to the verified values the /features directory uses).
 */
export async function loadIndustryHubGuide(slug, { matrix, flags } = {}) {
  const guide = await loadIndustryHubGuideSource(slug)
  if (!guide) return null

  const [
    { loadTemplateContent },
    { localTemplatePage },
    { templateCapabilityChips },
    { CAPABILITY_ROWS },
    { AVAILABILITY_LABELS, resolveAvailability, resolveDetails, resolveOwner },
    { getHelpArticle },
    { clockTime, durationLabel },
    videoGuides,
  ] = await Promise.all([
    // The registry's one lazy entry point, shared with the template pages, so
    // the map of every template's chunk is still imported from one place only
    // (test/unit/template-catalog-sources.test.ts).
    import('../../composables/query/useTemplates.js'),
    import('./template-capability-index.js'),
    import('./template-capability-chips.js'),
    import('../../data/seo/capability-directory.js'),
    import('../seo/capability-directory.js'),
    import('../../data/help/catalog.js'),
    import('../video/media-time.js'),
    import('virtual:template-video-guides').then((module) => module.default),
  ])

  const resolveOptions = { matrix, flags: flags || {} }
  const refs = guideTemplateRefs(guide)
  const videosBySlug = new Map((videoGuides?.groups || []).flatMap((group) => group.guides).map((entry) => [entry.slug, entry]))

  const forms = await Promise.all(refs.map((ref) => loadTemplateContent(ref.slug).then((content) => {
    const record = content ? localTemplatePage(ref.slug, content) : null
    return { slug: ref.slug, label: ref.label, structure: record?.structure || null }
  })))

  const templateLink = (ref) => {
    const video = videosBySlug.get(ref.slug)
    return {
      slug: ref.slug,
      path: `/templates/${ref.slug}`,
      label: ref.label,
      video: video
        ? { href: `/templates/${ref.slug}#${TEMPLATE_VIDEO_ANCHOR}`, clock: durationOf(video.duration, clockTime), spoken: durationLabel(video.duration) }
        : null,
    }
  }

  const videos = refs
    .map((ref) => videosBySlug.get(ref.slug))
    .filter(Boolean)
    .map((video) => ({
      slug: video.slug,
      href: video.href,
      lead: video.lead,
      rest: video.rest,
      clock: durationOf(video.duration, clockTime),
      spoken: durationLabel(video.duration),
      poster: { ...video.poster },
      ...(video.screenOnly ? { screenOnly: true } : {}),
    }))

  const provenance = INDUSTRY_HUB_PROVENANCE[industryHubPath(slug)] || null
  const capabilityContext = {
    rows: CAPABILITY_ROWS,
    resolveAvailability,
    resolveDetails,
    resolveOwner,
    getHelpArticle,
    trialLabel: AVAILABILITY_LABELS.trial,
    ...resolveOptions,
  }

  return {
    slug,
    updatedAt: guide.updatedAt,
    updatedLabel: hebrewDateLabel(guide.updatedAt),
    lastVerified: provenance?.lastVerified ?? null,
    lastVerifiedLabel: provenance?.lastVerified ? hebrewDateLabel(provenance.lastVerified) : '',
    lead: guide.lead,
    workflow: {
      title: guide.workflow.title,
      intro: guide.workflow.intro || '',
      steps: guide.workflow.steps.map((step) => ({
        title: step.title,
        body: step.body,
        link: guideLink(step.link),
        templates: (step.templates || []).map(templateLink),
      })),
    },
    videos,
    builtWith: {
      title: guide.builtWith?.title || 'מה כבר בנוי בטפסים של התבניות',
      intro: guide.builtWith?.intro || '',
      groups: groupTemplateChips(forms.filter((form) => form.structure), templateCapabilityChips, resolveOptions),
    },
    capabilities: {
      title: guide.capabilities.title,
      intro: guide.capabilities.intro || '',
      rows: guide.capabilities.items
        .map((item) => resolveGuideCapability(item, capabilityContext))
        .filter((row) => row.status !== 'unavailable'),
    },
    limits: { title: guide.limits.title, items: guide.limits.items.map(guideLimit) },
    israel: guide.israel
      ? {
          title: guide.israel.title,
          intro: guide.israel.intro || '',
          // The sources of what the intro itself says (the amendments since
          // the quoted text, say), cited like the items' own.
          introSources: (guide.israel.introSources || []).map(guideSource),
          items: guide.israel.items.map((item) => ({
            text: item.text,
            source: guideSource(item.source),
          })),
        }
      : null,
    faqs: guide.faqs.map((faq) => ({ question: faq.question, answer: faq.answer })),
    related: (guide.related || []).map((link) => ({ to: link.to, label: link.label, description: link.description || '' })),
  }
}

const shownFaqs = (faqs) => (Array.isArray(faqs)
  ? faqs.filter((faq) => plainText(faq?.question) && plainText(faq?.answer))
  : [])

/** The FAQ as it is shown, for the FAQPage that mirrors it. */
export const industryHubFaqs = (guide) => shownFaqs(guide?.faqs)

/**
 * Every question an industry hub shows, in the order it shows them, for the
 * FAQPage that mirrors them. A hub with a guide shows the guide's FAQ and no
 * other. A hub without one shows the category's FAQ
 * (TemplateCategorySeoContent reads industry.faqs) and then the FAQ of the
 * seo_content section in pages/templates/industries/[slug].vue.
 */
export const industryHubPageFaqs = ({ guide = null, industry = null } = {}) => (guide
  ? industryHubFaqs(guide)
  : [...shownFaqs(industry?.faqs), ...shownFaqs(industry?.seo_content?.faqs)])
