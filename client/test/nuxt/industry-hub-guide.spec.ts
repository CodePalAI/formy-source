// @vitest-environment nuxt
import { describe, expect, it } from 'vitest'
import { defineComponent, h } from 'vue'
import { renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import IndustryHubGuide from '~/components/pages/templates/IndustryHubGuide.vue'
import { INDUSTRY_HUB_GUIDE_SLUGS, loadIndustryHubGuide } from '~/lib/templates/industry-hub-guide.js'
import { durationLabel } from '~/lib/video/media-time.js'

/*
 * The use-case guide of an upgraded industry hub (SEO + GEO plan item #27),
 * rendered on the server from the real view model: the workflow as an ordered
 * list, the templates' videos linked to their players, the two plan tables
 * with header cells, the limits, the official sources, the FAQ that the
 * FAQPage mirrors, and the provenance note with its check date.
 */

mockNuxtImport('useRuntimeConfig', () => () => ({ public: { appUrl: 'https://formy.co.il' }, app: { cdnURL: '' } }))

const LinkStub = defineComponent({
  props: { to: { type: [String, Object], default: '' } },
  setup: (props, { slots }) => () => h('a', { href: String(props.to) }, slots.default?.()),
})

async function render(slug: string) {
  const guide = await loadIndustryHubGuide(slug)
  const html = await renderToString(IndustryHubGuide, {
    props: { guide },
    global: { stubs: { NuxtLink: LinkStub, Icon: true } },
  })
  return { guide, body: new DOMParser().parseFromString(html, 'text/html') }
}

const text = (node: Element | null) => (node?.textContent || '').replace(/\s+/g, ' ').trim()

describe('an upgraded industry hub renders its use-case guide', () => {
  it.each(INDUSTRY_HUB_GUIDE_SLUGS)('%s: every video card shows the length its spoken label says', async (slug) => {
    const guide = await loadIndustryHubGuide(slug)
    const cards = [
      ...guide.videos,
      ...guide.workflow.steps.flatMap((step: { templates: { video: { clock: string, spoken: string } | null }[] }) =>
        step.templates.map((item) => item.video).filter(Boolean)),
    ]
    for (const { clock, spoken } of cards) {
      const [minutes, seconds] = clock.split(':').map(Number)
      expect(durationLabel(minutes * 60 + seconds), clock).toBe(spoken)
    }
  })

  it.each(INDUSTRY_HUB_GUIDE_SLUGS)('%s: steps, tables, limits and FAQ in the server HTML', async (slug) => {
    const { guide, body } = await render(slug)
    const steps = body.querySelectorAll('section[aria-labelledby="hub-workflow-heading"] > ol > li')
    expect(steps).toHaveLength(guide.workflow.steps.length)
    for (const [index, step] of guide.workflow.steps.entries()) {
      expect(text(steps[index].querySelector('h3'))).toBe(step.title)
      for (const item of step.templates) {
        expect(steps[index].querySelector(`a[href="${item.path}"]`), item.slug).not.toBeNull()
      }
    }

    const tables = [...body.querySelectorAll('table')]
    expect(tables.length).toBe(guide.builtWith.groups.length ? 2 : 1)
    for (const table of tables) {
      expect(table.querySelectorAll('thead th[scope="col"]')).toHaveLength(2)
      expect(table.querySelectorAll('tbody th[scope="row"]').length).toBeGreaterThan(0)
    }

    const faq = body.querySelectorAll('section[aria-labelledby="hub-faq-heading"] dt')
    expect([...faq].map(text)).toEqual(guide.faqs.map((entry: { question: string }) => entry.question))
    expect(body.querySelectorAll('section[aria-labelledby="hub-limits-heading"] li')).toHaveLength(guide.limits.items.length)

    const note = body.querySelector('[data-testid="content-provenance-note"]')
    expect(text(note)).toContain(`העובדות על Formy נבדקו מול המוצר ב-${guide.lastVerifiedLabel}`)
    // The plan footnote dates the check, the same day the provenance note names.
    const footnote = body.querySelector('section[aria-labelledby="hub-capabilities-heading"] > p:last-of-type time')
    expect(footnote?.getAttribute('datetime')).toBe(guide.lastVerified)
    expect(note?.querySelector('a[href="/authors/tomer-gal"]')).not.toBeNull()

    // One h2 per section, and nothing deeper than h3.
    const levels = [...body.querySelectorAll('h1, h2, h3, h4, h5, h6')].map(node => Number(node.tagName[1]))
    expect(Math.min(...levels)).toBe(2)
    expect(Math.max(...levels)).toBe(3)
  })

  it('links every template video to its player and says how the videos were made', async () => {
    const { guide, body } = await render('automotive_forms')
    const section = body.querySelector('section[aria-labelledby="hub-videos-heading"]')
    expect(section).not.toBeNull()
    for (const video of guide.videos) {
      expect(section!.querySelector(`a[href="${video.href}"]`), video.slug).not.toBeNull()
    }
    expect(section!.querySelectorAll('img[alt=""][width="1280"][height="720"]')).toHaveLength(guide.videos.length)
    expect(text(section)).toContain('קול סינתטי שנוצר ב-AI')
  })

  it('cites each Israeli rule with its official source and the day it was read', async () => {
    const { guide, body } = await render('real_estate_forms')
    const section = body.querySelector('section[aria-labelledby="hub-israel-heading"]')
    const items = section!.querySelectorAll('li')
    expect(items).toHaveLength(guide.israel.items.length)
    for (const item of items) {
      expect(item.querySelector('a[href^="https://fs.knesset.gov.il/"]')).not.toBeNull()
      expect(item.querySelector('time[datetime="2026-10-17"]')).not.toBeNull()
    }
    // The intro's claim about the later amendments carries their sources too.
    for (const source of guide.israel.introSources) {
      const link = section!.querySelector(`a[href="${source.url}"]`)
      expect(link, source.url).not.toBeNull()
      expect(link!.closest('li'), source.url).toBeNull()
      expect(link!.parentElement!.querySelector(`time[datetime="${source.accessed}"]`), source.url).not.toBeNull()
    }
    expect(guide.israel.introSources.length).toBe(2)
  })

  it('links the official page where a step or a limit leaves Formy', async () => {
    const { guide, body } = await render('automotive_forms')
    const transfer = 'https://www.gov.il/he/service/ownership-vehicles-transfer'
    const sale = guide.workflow.steps.findIndex((step: { link: { href: string } | null }) => step.link?.href === transfer)
    expect(sale).toBeGreaterThanOrEqual(0)
    const steps = body.querySelectorAll('section[aria-labelledby="hub-workflow-heading"] > ol > li')
    expect(steps[sale].querySelector(`a[href="${transfer}"]`)).not.toBeNull()
    const limits = [...body.querySelectorAll('section[aria-labelledby="hub-limits-heading"] li')]
    expect(limits.filter((item) => item.querySelector(`a[href="${transfer}"]`))).toHaveLength(1)
    expect(limits.filter((item) => item.querySelector('a[href="https://www.nevo.co.il/law_html/law00/72042.htm"]'))).toHaveLength(1)
  })

  it('shows a plan detail where the guide relies on it', async () => {
    const { body } = await render('construction_forms')
    const drive = [...body.querySelectorAll('section[aria-labelledby="hub-capabilities-heading"] tbody tr')]
      .find(row => text(row.querySelector('th a')) === 'Google Drive')
    expect(text(drive!.querySelector('th'))).toContain('לייט ומעלה')
    expect(text(drive!.querySelector('th'))).toContain('תת-תיקיות לפי תשובות: בייסיק ומעלה')
  })
})
