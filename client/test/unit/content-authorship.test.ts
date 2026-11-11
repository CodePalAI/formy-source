import { existsSync, readFileSync } from 'node:fs'
import { compile } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it, vi } from 'vitest'
import { AUTHOR_IDS, TOMER_GAL, authorPersonJsonLd, authorProfileJsonLd, authorUrl, getAuthor } from '../../data/authors.js'
import { STANDING_APPROVAL } from '../../data/editorial/standing-approval.js'
import { hebrewDateLabel } from '../../lib/seo/content-provenance-note.js'
import { blogPosts, getBlogPost } from '../../data/seo/blog-posts.js'
import { comparisonPages, getComparisonPage } from '../../data/seo/comparison-pages.js'
import { TEMPLATE_GUIDE_BYLINES, isBylinedTemplateGuide } from '../../data/seo/template-guide-bylines.js'
import { PUBLISHED_INTEGRATION_SLUGS, STATIC_MARKETING_SITEMAP_ENTRIES } from '../../lib/seo/indexability-contract.js'
import { changelogMonths } from '../../lib/changelog.js'
import { guides } from '../../data/guides/catalog.js'
import templateMeta from '../../data/forms/templates/meta.he.js'
import { INDUSTRY_HUB_GUIDE_SLUGS } from '../../lib/templates/industry-hub-guide.js'
import { developerDocs } from '../../data/developers/catalog.js'
import keywordMap from '../../data/seo/keyword-map.json'

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const ORIGIN = 'https://formy.co.il'
const LINKEDIN = 'https://www.linkedin.com/in/tomergal'
const PERSON = {
  '@type': 'Person',
  '@id': `${ORIGIN}/authors/tomer-gal#person`,
  name: 'תומר גל',
  alternateName: 'Tomer Gal',
  jobTitle: 'Co-founder and CTO',
  url: `${ORIGIN}/authors/tomer-gal`,
  image: `${ORIGIN}/img/authors/tomer-gal-400.jpg`,
  worksFor: { '@id': `${ORIGIN}/#organization` },
  sameAs: [LINKEDIN],
}

const stripImports = (source: string) => source.replace(/^[\t ]*import\s[\s\S]*?\sfrom\s+['"][^'"]+['"];?\s*$/gm, '')

// Executes a page's real <script setup> with deterministic Nuxt inputs and
// returns its JSON-LD blocks, the same way the route suites do.
function runSetup(file: string, dependencies: Record<string, unknown>) {
  const scripts: Array<{ key: string, innerHTML: Vue.ComputedRef<string> }> = []
  let metadata: Record<string, unknown> = {}
  const source = stripImports(parse(read(file)).descriptor.scriptSetup!.content)
  const all = {
    computed: Vue.computed,
    ref: Vue.ref,
    definePageMeta: () => {},
    defineRouteRules: () => {},
    useRuntimeConfig: () => ({ public: { appUrl: ORIGIN, appName: 'Formy' } }),
    usePublicAssetUrl: () => (path: string) => path,
    useOpnSeoMeta: (value: Record<string, unknown>) => { metadata = value },
    useHead: (value: { script?: typeof scripts }) => { scripts.push(...(value.script || [])) },
    createError: ({ statusMessage }: { statusMessage: string }) => new Error(statusMessage),
    ...dependencies,
  }
  new Function(...Object.keys(all), source)(...Object.values(all))
  return {
    metadata,
    schemas: scripts.map(script => JSON.parse(Vue.unref(script.innerHTML))),
  }
}

describe('the author record', () => {
  it('states only the facts Formy stands behind', () => {
    expect(AUTHOR_IDS).toEqual(['tomer-gal'])
    expect(getAuthor('tomer-gal')).toBe(TOMER_GAL)
    expect(getAuthor('צוות Formy')).toBeNull()
    expect(getAuthor(undefined)).toBeNull()
    expect(TOMER_GAL).toMatchObject({ name: 'תומר גל', alternateName: 'Tomer Gal', jobTitle: 'Co-founder and CTO', path: '/authors/tomer-gal' })
    // The one profile he supplied (2026-10-16); nothing else may be asserted.
    expect(TOMER_GAL.sameAs).toEqual([LINKEDIN])
    expect(TOMER_GAL.linkedin).toBe(LINKEDIN)
  })

  it('ships his real headshot, without metadata, in the sizes the pages ask for', () => {
    const { photo } = TOMER_GAL
    expect(photo.alt).toBe('תומר גל, שותף מייסד ו-CTO של Formy')
    for (const [path, size] of [[photo.jpg, 400], [photo.webp, 400], [photo.avatarJpg, 96], [photo.avatarWebp, 96]] as const) {
      const bytes = readFileSync(new URL(`../../public${path}`, import.meta.url))
      expect(bytes.length, path).toBeLessThan(40_000)
      if (path.endsWith('.jpg')) {
        expect(bytes.subarray(0, 2).toString('hex'), path).toBe('ffd8')
        // Only JFIF (APP0) may precede the image data: no EXIF, XMP, ICC, IPTC or comments.
        let offset = 2
        while (bytes[offset + 1] !== 0xda) {
          const marker = bytes[offset + 1]
          expect((marker >= 0xe1 && marker <= 0xef) || marker === 0xfe, `${path}: metadata segment 0x${marker.toString(16)}`).toBe(false)
          offset += 2 + bytes.readUInt16BE(offset + 2)
        }
        // SOF2 (progressive) carries height then width.
        const sof = bytes.indexOf(Buffer.from([0xff, 0xc2]))
        expect([bytes.readUInt16BE(sof + 5), bytes.readUInt16BE(sof + 7)], path).toEqual([size, size])
      } else {
        expect(bytes.subarray(8, 12).toString('latin1'), path).toBe('WEBP')
        for (const chunk of ['EXIF', 'XMP ', 'ICCP']) expect(bytes.includes(Buffer.from(chunk, 'latin1')), `${path}: ${chunk}`).toBe(false)
      }
    }
  })

  it('builds the article author Person with the name alone in name and a URL to the author page', () => {
    expect(authorPersonJsonLd(TOMER_GAL, `${ORIGIN}/`)).toEqual(PERSON)
    expect(authorPersonJsonLd(TOMER_GAL, '')).toEqual({
      '@type': 'Person',
      name: 'תומר גל',
      alternateName: 'Tomer Gal',
      jobTitle: 'Co-founder and CTO',
      url: '/authors/tomer-gal',
      image: '/img/authors/tomer-gal-400.jpg',
      worksFor: { '@type': 'Organization', name: 'Formy' },
      sameAs: [LINKEDIN],
    })
    expect(authorUrl(TOMER_GAL, ORIGIN)).toBe(`${ORIGIN}/authors/tomer-gal`)
  })
})

describe('bylines', () => {
  it('names a known author on every blog post, never the organization or AI', () => {
    for (const post of blogPosts) expect(getAuthor(post.author), post.slug).toBe(TOMER_GAL)
  })

  it('names the author in BlogPosting and keeps the Organization as publisher', () => {
    const post = blogPosts[0]
    const { schemas } = runSetup('../../pages/blog/[slug].vue', {
      getBlogPost,
      getAuthor,
      authorPersonJsonLd,
      useJourneyAnalytics: () => ({ record: vi.fn() }),
      useJourneyCta: () => {},
      useRoute: () => ({ params: { slug: post.slug } }),
    })
    const article = schemas.find(node => node['@type'] === 'BlogPosting')
    expect(article.author).toEqual(PERSON)
    expect(article.publisher).toEqual({ '@id': `${ORIGIN}/#organization` })
    // No speakable: a US-English news beta, and its 'aside ul' selector matched nothing on the page.
    expect(article).not.toHaveProperty('speakable')
  })

  it('renders the blog byline as a link to the author page, with a decorative avatar', () => {
    const template = parse(read('../../pages/blog/[slug].vue')).descriptor.template!.content
    expect(template).toContain('data-testid="blog-byline"')
    expect(template).toContain(':to="author.path"')
    expect(template).toContain('rel="author"')
    expect(template).not.toContain('{{ post.author }}')
    // The name follows the avatar, so the image is decorative; its size is fixed, so it causes no layout shift.
    for (const page of ['blog/[slug].vue', 'compare/[slug].vue', 'integrations/[slug].vue', 'templates/[slug].vue']) {
      const source = parse(read(`../../pages/${page}`)).descriptor.template!.content
      expect(source, page).toMatch(/<source :srcset="publicAssetUrl\((author|templateGuideAuthor)\.photo\.avatarWebp\)" type="image\/webp">/)
      expect(source, page).toMatch(/:src="publicAssetUrl\((author|templateGuideAuthor)\.photo\.avatarJpg\)"\s+alt=""\s+width="24"\s+height="24"/)
    }
  })

  it('names the author on every comparison', () => {
    const page = comparisonPages[0]
    const { schemas } = runSetup('../../pages/compare/[slug].vue', {
      getComparisonPage,
      comparisonPages,
      TOMER_GAL,
      authorPersonJsonLd,
      useRoute: () => ({ params: { slug: page.slug } }),
    })
    const webPage = schemas.find(node => node['@type'] === 'WebPage')
    expect(webPage.author).toEqual(PERSON)
    expect(webPage.publisher).toEqual({ '@id': `${ORIGIN}/#organization` })
    expect(read('../../pages/compare/[slug].vue')).toContain('data-testid="compare-byline"')
  })

  it('bylines the government-form and legal guides that carry an Article', () => {
    const route = read('../../pages/templates/[slug].vue')
    expect(route).not.toMatch(/author:\s*\{\s*'@type':\s*'Organization'/)
    expect(route.match(/author: templateGuideAuthorJsonLd\.value/g)).toHaveLength(TEMPLATE_GUIDE_BYLINES.length)
    expect(route).toContain('data-testid="template-guide-byline"')
    for (const guide of TEMPLATE_GUIDE_BYLINES) {
      expect(isBylinedTemplateGuide(guide.slug)).toBe(true)
      const file = new URL(`../../data/templates/content/${guide.slug}.json`, import.meta.url)
      expect(existsSync(file), guide.slug).toBe(true)
      // The guide is a per-slug package; a Formy-owned template renders without it.
      expect(JSON.parse(readFileSync(file, 'utf8')).origin, guide.slug).not.toBe('formy')
    }
    expect(route).toContain('isBylinedTemplateGuide(legacySlug.value)')
    expect(isBylinedTemplateGuide('customer-feedback-form-template')).toBe(false)
  })

  it('names the author of the integration guides and the government-forms hub', () => {
    expect(read('../../pages/integrations/[slug].vue')).toContain('author: authorPersonJsonLd(author, seoOrigin.value)')
    expect(read('../../pages/integrations/[slug].vue')).toContain('data-testid="integration-byline"')
    expect(read('../../pages/templates/israeli-government-forms.vue')).toContain('author: authorPersonJsonLd(TOMER_GAL, seoOrigin.value)')
  })
})

describe('/authors/tomer-gal', () => {
  const descriptor = parse(read('../../pages/authors/tomer-gal.vue')).descriptor

  // The text of the element with a data-testid, as a reader gets it: tags
  // dropped, paragraphs apart, whitespace collapsed.
  function section(html: string, testId: string) {
    const start = html.indexOf(`data-testid="${testId}"`)
    expect(start, testId).toBeGreaterThan(-1)
    const open = html.lastIndexOf('<', start)
    const tag = html.slice(open + 1).match(/^\w+/)![0]
    let depth = 0
    const pattern = new RegExp(`<(/?)${tag}\\b[^>]*>`, 'g')
    pattern.lastIndex = open
    for (let match = pattern.exec(html); match; match = pattern.exec(html)) {
      depth += match[1] ? -1 : 1
      if (!depth) {
        return html.slice(open, match.index + match[0].length)
          .replace(/<\/?(?:p|li|dd|dt|figcaption)\b[^>]*>/g, ' ')
          .replace(/<[^>]+>/g, '')
          .replace(/&quot;/g, '"')
          .replace(/\s+/g, ' ')
          .trim()
      }
    }
    throw new Error(`no end for ${testId}`)
  }

  async function render() {
    const head: any[] = []
    let metadata: Record<string, any> = {}
    const dependencies = {
      computed: Vue.computed,
      TOMER_GAL,
      authorPersonJsonLd,
      authorProfileJsonLd,
      blogPosts,
      comparisonPages,
      TEMPLATE_GUIDE_BYLINES,
      PUBLISHED_INTEGRATION_SLUGS,
      changelogMonths,
      guides,
      developerDocs,
      usePublicAssetUrl: () => (path: string) => path,
      useRuntimeConfig: () => ({ public: { appName: 'Formy', appUrl: ORIGIN } }),
      useOpnSeoMeta: (value: Record<string, any>) => { metadata = value },
      useHead: (value: any) => { head.push(value) },
      defineRouteRules: () => {},
    }
    const script = stripImports(descriptor.scriptSetup!.content)
    const names = [...script.matchAll(/^const (\w+)/gm)].map(match => match[1])
    const page = new Function('dependencies', `
      const { ${Object.keys(dependencies).join(', ')} } = dependencies
      ${script}
      return { ${names.join(', ')} }
    `)(dependencies)
    const renderFn = new Function('Vue', compile(descriptor.template!.content, { mode: 'function', prefixIdentifiers: true }).code)(Vue)
    const app = Vue.createSSRApp({ setup: () => page, render: renderFn })
    const warnings: string[] = []
    app.config.warnHandler = (message) => { warnings.push(message) }
    app.component('NuxtLink', Vue.defineComponent({
      props: ['to'],
      setup: (props, { slots }) => () => Vue.h('a', { href: typeof props.to === 'string' ? props.to : `/${props.to.name}` }, slots.default?.()),
    }))
    const html = await renderToString(app)
    expect(warnings).toEqual([])
    const profile = JSON.parse(Vue.unref(head[0].script[0].innerHTML))
    return { html, metadata, profile }
  }

  it('renders one heading, the facts and the process on the server', async () => {
    const { html } = await render()
    expect(html.match(/<h1/g)).toHaveLength(1)
    for (const text of ['תומר גל', 'שותף מייסד ו-CTO ב-Formy (פורמי)', 'Tomer Gal', 'CodePal, עוסק מורשה בישראל', 'בסיוע כלי בינה מלאכותית', 'support@formy.co.il', 'tomer@formy.co.il']) {
      expect(html).toContain(text)
    }
    for (const href of ['href="/about"', 'href="/editorial-policy"', 'href="/blog"', 'href="/compare"', 'href="/templates/israeli-government-forms"', 'href="/integrations"']) {
      expect(html).toContain(href)
    }
    expect(html).toContain(`לכל ${blogPosts.length} המדריכים בבלוג`)
    for (const guide of TEMPLATE_GUIDE_BYLINES) expect(html).toContain(`href="/templates/${guide.slug}"`)
    // Every industry hub whose guide carries his byline is listed, by the
    // hub's own name, and no other hub.
    expect(INDUSTRY_HUB_GUIDE_SLUGS.length).toBeGreaterThan(0)
    expect(html.match(/href="\/templates\/industries\//g)).toHaveLength(INDUSTRY_HUB_GUIDE_SLUGS.length)
    for (const slug of INDUSTRY_HUB_GUIDE_SLUGS) {
      expect(html).toMatch(new RegExp(`href="/templates/industries/${slug}"[^>]*>${templateMeta.industries[slug].name}</a>`))
    }
  })

  it('says what the approval is not, and claims no review that did not happen', async () => {
    const { html } = await render()
    expect(html).toContain('שכל שורה נקראה')
    expect(html).toContain('עורך דין, רואה חשבון או איש מקצוע מוסמך אחר')
    expect(html).not.toMatch(/נבדק ידנית|בדיקה ידנית של כל|עורך דין בדק|נבדק על ידי עורך/)
    // The owner-review step, as it stands: he reviews some pages himself, and
    // only a page he reviewed says so.
    expect(section(html, 'owner-review-step')).toContain('מנובמבר 2026 נוסף שלב: תומר גל קורא ובודק בעצמו')
    expect(html).toContain('גם אז זו בדיקה של מי שבנה את המוצר, לא ייעוץ משפטי או ייעוץ מס.')
  })

  it('gives his background from the facts he supplied, and nothing else', async () => {
    const { html } = await render()
    // Text A of 2026-11-04, word for word.
    expect(section(html, 'author-bio')).toBe(TOMER_GAL.bio)
    expect(section(html, 'author-bio-source')).toContain('בריאיון ב-4 בנובמבר 2026')
    for (const job of TOMER_GAL.career) {
      expect(section(html, 'author-career')).toContain(`${job.role} ב${job.organizationHe ?? `-${job.organization}`}`)
    }
    expect(html).toContain('תואר <span lang="en" dir="ltr">B.Sc.</span> במדעי המחשב, המכללה האקדמית תל אביב-יפו, 2012-2016')
    expect(html).toContain('<span lang="en" dir="ltr">Microsoft Certified: Azure Solutions Architect Expert</span>')
    for (const company of TOMER_GAL.coFounded) expect(section(html, 'author-co-founded')).toContain(`${company.name}: ${company.description}`)
    // Texts D and E, his own words, attributed to him.
    expect(section(html, 'author-why')).toContain('בניתי את Formy כי עסקים בישראל עדיין מאבדים שעות על טפסי נייר וקובצי PDF')
    expect(section(html, 'author-contact')).toContain('מצאתם טעות באתר? כתבו לי ל-tomer@formy.co.il ואטפל בזה מיד.')
    expect(html).toContain('href="mailto:tomer@formy.co.il"')
    expect(html).toContain('href="mailto:support@formy.co.il"')
    // Microsoft is his employer, stated as his role: no logo, no link.
    expect(html).not.toMatch(/href="https?:\/\/[^"]*microsoft/i)
  })

  it('shows his photo with its size set, and his LinkedIn profile as a rel="me" link', async () => {
    const { html } = await render()
    expect(html).toContain('<source srcset="/img/authors/tomer-gal-400.webp" type="image/webp">')
    expect(html).toMatch(/<img src="\/img\/authors\/tomer-gal-400\.jpg" alt="תומר גל, שותף מייסד ו-CTO של Formy" width="400" height="400"/)
    expect(html.match(/<img\b/g)).toHaveLength(1)
    const links = [...html.matchAll(/<a href="https:\/\/www\.linkedin\.com\/in\/tomergal"([^>]*)>/g)].map(match => match[1])
    expect(links.length).toBeGreaterThan(0)
    for (const attributes of links) {
      expect(attributes).toContain('rel="me noopener"')
      expect(attributes).toContain('target="_blank"')
    }
  })

  it('marks the page up as the author\'s ProfilePage, matching what it shows', async () => {
    const { html, metadata, profile } = await render()
    expect(profile['@type']).toBe('ProfilePage')
    expect(profile.url).toBe(`${ORIGIN}/authors/tomer-gal`)
    expect(profile.publisher).toEqual({ '@id': `${ORIGIN}/#organization` })
    expect(profile.mainEntity).toMatchObject(PERSON)
    expect(profile.mainEntity.image).toBe(`${ORIGIN}/img/authors/tomer-gal-400.jpg`)
    expect(profile.mainEntity.sameAs).toEqual([LINKEDIN])
    expect(profile.mainEntity.agentInteractionStatistic.userInteractionCount).toBe(blogPosts.length)
    // What the page shows about him, and no more.
    expect(profile.mainEntity.description).toBe(TOMER_GAL.summary)
    expect(profile.mainEntity.email).toBe('tomer@formy.co.il')
    expect(profile.mainEntity.alumniOf).toEqual([{ '@type': 'CollegeOrUniversity', name: 'המכללה האקדמית תל אביב-יפו', alternateName: 'The Academic College of Tel Aviv-Yaffo' }])
    expect(profile.mainEntity.hasCredential).toEqual([{ '@type': 'EducationalOccupationalCredential', name: 'Microsoft Certified: Azure Solutions Architect Expert', credentialCategory: 'certification' }])
    for (const subject of profile.mainEntity.knowsAbout) expect(html).toContain(subject)
    // Formy is the only organization he works for in the markup.
    expect(profile.mainEntity.worksFor).toEqual({ '@id': `${ORIGIN}/#organization` })
    expect(JSON.stringify(profile)).not.toMatch(/"(?:worksFor|affiliation|memberOf|sponsor|funder)":[^}]*Microsoft/)
    expect(profile.hasPart.length).toBe(6)
    for (const part of profile.hasPart) {
      expect(html).toContain(part.headline)
      expect(part.author).toEqual({ '@id': PERSON['@id'] })
    }
    expect(Vue.unref(metadata.title)).toMatch(/Formy$/)
    expect(metadata.breadcrumbs).toEqual([{ name: 'בית', url: '/' }, { name: 'תומר גל', url: '/authors/tomer-gal' }])
  })

  it('is registered as an indexable page with one intent owner', () => {
    expect(STATIC_MARKETING_SITEMAP_ENTRIES.map(entry => entry.url)).toContain('/authors/tomer-gal')
    const cluster = keywordMap.clusters.find(entry => entry.id === 'author-tomer-gal')
    expect(cluster?.primaryTarget).toBe('/authors/tomer-gal')
  })
})

describe('/editorial-policy', () => {
  const page = read('../../pages/editorial-policy.vue')

  it('names the author, the AI assistance and the standing approval without overstating it', () => {
    expect(page).toContain('to="/authors/tomer-gal"')
    expect(page).toContain('נכתבים בסיוע כלי בינה מלאכותית')
    expect(page).toContain('ב-16 באוקטובר 2026 הוא נתן אישור קבוע')
    expect(page).toContain('הוא לא אומר שכל שורה נקראה על ידו')
    expect(page).not.toContain('ומופיע בחתימה "צוות Formy"')
    // Dated when the page last changed, never before the approval it describes.
    const lastUpdated = page.match(/const lastUpdatedIso = '(\d{4}-\d{2}-\d{2})'/)?.[1] ?? ''
    expect(lastUpdated >= STANDING_APPROVAL.date, lastUpdated).toBe(true)
    expect(page).toContain(`const lastUpdatedDisplay = '${hebrewDateLabel(lastUpdated)}'`)
  })
})
