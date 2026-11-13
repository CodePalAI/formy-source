import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import industries from '~/data/forms/templates/industries.json'
import { FORMY_ORIGIN } from '~/lib/templates/formy-owned.js'
import { TEMPLATE_CONTENT_DIR, readTemplateVideoFiles } from '~/lib/templates/template-content-files.mjs'
import {
  TEMPLATE_VIDEO_ANCHOR,
  TEMPLATE_VIDEO_GUIDES_ANCHOR,
  TEMPLATE_VIDEO_GUIDE_GROUPS,
  buildTemplateVideoGuides,
  splitGuideTitle,
  templateVideoGuideList,
} from '~/lib/templates/template-video-guides.js'
import { isPrunedTemplateIndustrySlug } from '~/lib/seo/indexability-contract.js'
import {
  LLMS_GUIDES_HEADING,
  renderLlmsTemplateVideoGuides,
  run as runLlmsGuides,
  templateVideoGuidesFromFiles,
  updateLlmsText,
} from '../../../scripts/template-videos/llms-guides.mjs'
import { TEMPLATE_VIDEO_GUIDES_ID, templateCatalogVitePlugin } from '../../scripts/templates/template-catalog-vite-plugin.mjs'
import { templateVideoFixture } from '../fixtures/template-page-files'

// The template video guides: every template tutorial as a card on /videos
// (components/pages/videos/TemplateVideoGuides.vue) and a line of llms.txt,
// both built from client/data/templates/videos (lib/templates/template-video-guides.js).

const clientRoot = resolve(__dirname, '../..')
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')

const videoFor = (slug: string, title = `${slug}: מה הסרטון מראה`) => templateVideoFixture(slug, { title })
const owned = (industries: string[], extra: Record<string, unknown> = {}) =>
  ({ schema: 1, origin: FORMY_ORIGIN, template: { industries, ...extra } })
const local = (slug: string, industries: string[]) => ({ schema: 1, fallback: { slug, industries }, local_order: 1 })
const apiOnly = () => ({ schema: 1, he: { name: 'שם' } })

const slugsOf = (guides: { groups: { id: string, guides: { slug: string }[] }[] }) =>
  Object.fromEntries(guides.groups.map(group => [group.id, group.guides.map(guide => guide.slug)]))

describe('the template video guides', () => {
  it('sets the template apart from what its video shows', () => {
    expect(splitGuideTitle('טופס 101 להדפסה: PDF רשמי ומדריך קצר')).toEqual({ lead: 'טופס 101 להדפסה', rest: 'PDF רשמי ומדריך קצר' })
    expect(splitGuideTitle('יומן עבודה: דיווח: יומי')).toEqual({ lead: 'יומן עבודה', rest: 'דיווח: יומי' })
    expect(splitGuideTitle('יומן עבודה דיגיטלי')).toEqual({ lead: 'יומן עבודה דיגיטלי', rest: '' })
    expect(splitGuideTitle(': יומן')).toEqual({ lead: ': יומן', rest: '' })
  })

  it('groups each guide by the field its template serves', () => {
    const videos = new Map([
      ['form-777', videoFor('form-777')],
      ['owned-hr-template', videoFor('owned-hr-template')],
      ['local-camp-template', videoFor('local-camp-template')],
      ['local-service-template', videoFor('local-service-template')],
      ['api-template', videoFor('api-template')],
    ])
    const content = new Map<string, unknown>([
      ['form-777', local('form-777', ['human_resources_forms'])],
      // The generic industry is not a field.
      ['owned-hr-template', owned(['business_forms', 'human_resources_forms'])],
      ['local-camp-template', local('local-camp-template', ['summer_camps_forms'])],
      ['local-service-template', local('local-service-template', ['services_forms'])],
      ['api-template', apiOnly()],
    ])

    const guides = buildTemplateVideoGuides(videos, { content })

    // In display order; a group with no guide is left out.
    expect(slugsOf(guides)).toEqual({
      government: ['form-777'],
      hr: ['owned-hr-template'],
      field: ['local-service-template'],
      education: ['local-camp-template'],
      business: ['api-template'],
    })
    expect(guides.groups[0]).toMatchObject({
      id: 'government',
      title: 'טפסים ממשלתיים',
      llmsTitle: 'Israeli government forms',
      hub: { path: '/templates/israeli-government-forms', label: 'לכל הטפסים הממשלתיים' },
    })
    const video = videos.get('form-777')!
    expect(guides.groups[0].guides[0]).toEqual({
      slug: 'form-777',
      path: '/templates/form-777',
      href: '/templates/form-777#template-video',
      title: 'form-777: מה הסרטון מראה',
      lead: 'form-777',
      rest: 'מה הסרטון מראה',
      duration: video.duration,
      poster: video.media.poster,
    })
  })

  it('flags a screen-only cut, so an industry hub says what its videos are made of', () => {
    const videos = new Map([
      ['form-777', videoFor('form-777')],
      ['form-778', templateVideoFixture('form-778', { title: 'form-778: מה הסרטון מראה', screenOnly: true })],
    ])
    const content = new Map<string, unknown>([['form-777', apiOnly()], ['form-778', apiOnly()]])
    const [first, second] = buildTemplateVideoGuides(videos, { content }).groups[0].guides
    expect(first).not.toHaveProperty('screenOnly')
    expect(second.screenOnly).toBe(true)
  })

  it('orders a group by title, numbers by value', () => {
    const titles = { 'form-1345': 'טופס 1345: פרטים', 'form-116': 'טופס 116: תלושים', 'form-501': 'טופס 501: מילואים' }
    const videos = new Map(Object.entries(titles).map(([slug, title]) => [slug, videoFor(slug, title)]))
    const content = new Map(Object.keys(titles).map(slug => [slug, apiOnly()]))

    expect(slugsOf(buildTemplateVideoGuides(videos, { content })).government).toEqual(['form-116', 'form-501', 'form-1345'])
  })

  it('lists only a video its page plays, on a page that is published', () => {
    const videos = new Map([
      ['listed-template', videoFor('listed-template')],
      ['unlisted-template', videoFor('unlisted-template')],
      ['template-without-content', videoFor('template-without-content')],
      ['template-with-broken-video', { ...videoFor('template-with-broken-video'), chapters: [] }],
      // Redirected to another template (indexability-contract.js).
      ['contact-form-template', videoFor('contact-form-template')],
    ])
    const content = new Map<string, unknown>([
      ['listed-template', owned([])],
      ['unlisted-template', owned([], { publicly_listed: false })],
      ['template-with-broken-video', apiOnly()],
      ['contact-form-template', apiOnly()],
    ])

    expect(slugsOf(buildTemplateVideoGuides(videos, { content }))).toEqual({ business: ['listed-template'] })
    expect(buildTemplateVideoGuides(new Map(), { content })).toEqual({ groups: [] })
  })

  it('sends every group to a hub that is published', () => {
    const industrySlugs = new Set(Object.keys(industries))
    for (const { hub } of TEMPLATE_VIDEO_GUIDE_GROUPS) {
      const industry = /^\/templates\/industries\/([a-z_]+)$/.exec(hub.path)?.[1]
      if (industry) {
        expect(industrySlugs.has(industry), hub.path).toBe(true)
        expect(isPrunedTemplateIndustrySlug(industry), hub.path).toBe(false)
      }
      else {
        expect(['/templates', '/templates/israeli-government-forms'], hub.path).toContain(hub.path)
      }
    }
    expect(TEMPLATE_VIDEO_GUIDE_GROUPS.at(-1)!.claims({ slug: 'any-template', industry: null })).toBe(true)
  })

  it('links to the player\'s section, from the section the page links to', () => {
    expect(read('components/pages/templates/TemplateVideo.vue')).toContain(`const sectionId = '${TEMPLATE_VIDEO_ANCHOR}'`)
    expect(read('css/app.css')).toMatch(new RegExp(`:where\\([^)]*#${TEMPLATE_VIDEO_ANCHOR}[,)]`))
    expect(read('components/pages/videos/TemplateVideoGuides.vue')).toContain(`id="${TEMPLATE_VIDEO_GUIDES_ANCHOR}"`)
    expect(read('pages/videos/index.vue')).toContain(`href="#${TEMPLATE_VIDEO_GUIDES_ANCHOR}"`)
  })
})

describe('the template video guides from the committed files', () => {
  const videoSlugs = readdirSync(resolve(clientRoot, 'data/templates/videos'))
    .filter(name => name.endsWith('.json'))
    .map(name => name.replace(/\.json$/, ''))
    .sort()
  const guides = templateVideoGuidesFromFiles()

  it('list every template video once', () => {
    expect(templateVideoGuideList(guides).map(guide => guide.slug).sort()).toEqual(videoSlugs)
  })

  it('are what /videos imports', () => {
    const plugin = templateCatalogVitePlugin()
    const code = plugin.load(plugin.resolveId(TEMPLATE_VIDEO_GUIDES_ID) as string) as string
    expect(JSON.parse(JSON.parse(code.slice('export default JSON.parse('.length, -')\n'.length)))).toEqual(guides)
  })

  // A merge that adds a video file reruns the generator; this fails until it does.
  it('are in llms.txt, as the generator writes them', () => {
    const logs: string[] = []
    const code = runLlmsGuides(['--check'], { log: (line: string) => logs.push(line) })
    expect(code, `${logs.join('\n')}\n(run: node scripts/template-videos/llms-guides.mjs)`).toBe(0)

    const llms = read('public/llms.txt')
    for (const slug of videoSlugs) expect(llms).toContain(`(https://formy.co.il/templates/${slug})`)
  })
})

describe('the llms.txt section', () => {
  const guides = {
    groups: [{
      id: 'hr',
      title: 'משאבי אנוש',
      llmsTitle: 'Human resources',
      hub: { path: '/templates/industries/human_resources_forms', label: 'לכל טפסי משאבי האנוש' },
      guides: [{ slug: 'work-log-form-template', path: '/templates/work-log-form-template', title: 'יומן [עבודה]: דיווח יומי' }],
    }],
  }
  const section = [
    '### Template Video Guides',
    '',
    'Short narrated Hebrew video guides, one per form template, with burned-in captions. Each link is the template\'s page, where its guide plays with chapters and the full Hebrew transcript. All of them, grouped by field: https://formy.co.il/videos#template-video-guides',
    '',
    '#### Human resources (משאבי אנוש)',
    '',
    '- [יומן \\[עבודה\\]: דיווח יומי](https://formy.co.il/templates/work-log-form-template)',
    '',
    '',
  ].join('\n')
  const before = '# Formy\n\n## Other Useful Pages\n\n### How-To Videos\n\n- A video: https://formy.co.il/videos/a\n\n### Comparisons\n\n- Compared: https://formy.co.il/compare\n'

  it('lists each guide under its group', () => {
    expect(renderLlmsTemplateVideoGuides(guides)).toBe(section)
    expect(renderLlmsTemplateVideoGuides({ groups: [] })).toBe('')
  })

  it('goes after the How-To Videos, then stays where it is', () => {
    const added = updateLlmsText(before, section)
    expect(added).toBe(before.replace('### Comparisons', `${section.replace(/\n$/, '')}\n### Comparisons`))
    expect(updateLlmsText(added, section)).toBe(added)

    const renamed = renderLlmsTemplateVideoGuides({ groups: [{ ...guides.groups[0], llmsTitle: 'People' }] })
    expect(updateLlmsText(added, renamed)).toBe(updateLlmsText(before, renamed))
    expect(updateLlmsText(added, '')).toBe(before)
  })

  it('needs a place to go', () => {
    expect(() => updateLlmsText('# Formy\n', section)).toThrow(LLMS_GUIDES_HEADING)
  })
})

describe('reading the video files', () => {
  let root: string
  const dir = () => join(root, 'videos')

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'formy-template-videos-'))
    mkdirSync(dir())
    writeFileSync(join(dir(), '.gitkeep'), '')
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('reads each slug\'s file, in slug order, and nothing else', () => {
    writeFileSync(join(dir(), 'b-template.json'), JSON.stringify(videoFor('b-template')))
    writeFileSync(join(dir(), 'a-template.json'), JSON.stringify(videoFor('a-template')))

    const files = readTemplateVideoFiles({ dir: `${dir()}${sep}` })
    expect([...files.keys()]).toEqual(['a-template', 'b-template'])
    expect(files.get('a-template')).toEqual(videoFor('a-template'))
    expect(readTemplateVideoFiles({ dir: join(root, 'no-such-dir') })).toEqual(new Map())
  })

  it('names a file that does not parse', () => {
    writeFileSync(join(dir(), 'broken.json'), '{"schema": 1,')
    expect(() => readTemplateVideoFiles({ dir: dir() })).toThrow('data/templates/videos/broken.json')
  })

  it('serves /videos from the directory beside the content', () => {
    mkdirSync(join(root, 'content'))
    writeFileSync(join(root, 'content', 'a-template.json'), JSON.stringify(local('a-template', ['automotive_forms'])))
    writeFileSync(join(dir(), 'a-template.json'), JSON.stringify(videoFor('a-template')))

    const plugin = templateCatalogVitePlugin({ dir: `${join(root, 'content')}${sep}` })
    const code = plugin.load(plugin.resolveId(TEMPLATE_VIDEO_GUIDES_ID) as string) as string
    expect(slugsOf(JSON.parse(JSON.parse(code.slice('export default JSON.parse('.length, -')\n'.length))))).toEqual({ automotive: ['a-template'] })
    expect(TEMPLATE_CONTENT_DIR.endsWith(`${sep}content${sep}`)).toBe(true)
  })
})
