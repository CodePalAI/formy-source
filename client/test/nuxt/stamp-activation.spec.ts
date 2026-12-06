import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, nextTick, type PropType } from 'vue'
import { mount, renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead } from '@unhead/vue/server'
import StampMaker from '../../components/tools/StampMaker.vue'
import TemplatePageFooter from '../../components/pages/templates/TemplatePageFooter.vue'
import { blogPosts } from '../../data/seo/blog-posts.js'
import { LEGACY_MARKETING_REDIRECTS, STATIC_MARKETING_SITEMAP_ENTRIES } from '../../lib/seo/indexability-contract.js'
import { resolvePostAuthDestination } from '../../lib/auth/post-auth-destination'
import { buildAuthSwitchTarget, buildAuthIntention, parseAuthIntention } from '../../lib/auth/template-intent'

const state = vi.hoisted(() => ({ authenticated: false }))
const templateSlug = 'client-inquiry-service-request-form-template'
const templatePath = `/templates/${templateSlug}`
const pdfGuidePath = '/blog/how-to-sign-a-pdf'
const guide = blogPosts.find(post => post.slug === 'digital-stamp-guide')!
type LinkTarget = string | { name?: string, path?: string, query?: Record<string, string> }

mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appUrl: 'https://formy.co.il', appName: 'Formy', seo: { defaultLocale: 'he_IL' } },
}))
mockNuxtImport('useRoute', () => () => ({ path: '/blog/digital-stamp-guide', query: {} }))
mockNuxtImport('useAuth', () => () => ({
  user: () => ({ data: computed(() => state.authenticated ? { id: 42 } : null) }),
}))
mockNuxtImport('useInternalNavigationRef', () => () => computed(() => null))
mockNuxtImport('useHead', async () => (await import('@unhead/vue')).useHead)
mockNuxtImport('useSeoMeta', async () => (await import('@unhead/vue')).useSeoMeta)
vi.mock('~/composables/useSubdomainRedirect', () => ({
  useSubdomainRedirect: () => ({ shouldRedirect: () => false }),
}))

const LinkStub = defineComponent({
  name: 'NuxtLink',
  props: { to: { type: [String, Object] as PropType<LinkTarget>, default: '' } },
  setup: (props, { slots }) => () => {
    const target = props.to
    const path = typeof target === 'string' ? target : target.path || `/${target.name || ''}`
    const query = typeof target === 'object' && target.query ? `?${new URLSearchParams(target.query)}` : ''
    return h('a', { href: path + query }, slots.default?.())
  },
})
const stubs = {
  NuxtLink: LinkStub,
  LandingContact: true,
  SiteFooter: true,
  LandingIcon: true,
  Icon: true,
  UIcon: true,
  UButton: true,
}
const wrappers: ReturnType<typeof mount>[] = []
function render(component: typeof StampMaker) {
  const wrapper = mount(component, { global: { stubs, plugins: [createHead()] } })
  wrappers.push(wrapper)
  return wrapper
}

beforeEach(() => {
  state.authenticated = false
})
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('optional stamp-to-service-template handoff', () => {
  it('server-renders the generator with its downloads, its limits and the PDF guide, not a template upsell', async () => {
    const html = await renderToString(StampMaker, { global: { stubs, plugins: [createHead()] } })
    const body = new DOMParser().parseFromString(html, 'text/html')
    const tool = body.querySelector('#stamp-maker')!
    expect(tool).not.toBeNull()
    expect(tool.querySelector('canvas')).not.toBeNull()
    expect(tool.textContent).toContain('הורדה כ-PNG שקוף')
    expect(tool.textContent).toContain('PNG עם רקע לבן')
    // The tool page's limits paragraph moved into the generator's own note before the merge.
    expect(tool.textContent).toContain('תמונת חותמת אינה חותם אלקטרוני')
    expect(tool.textContent).toContain('אינה מאמתת זהות או הרשאה לפעול בשם העסק')
    expect(tool.textContent).toContain('אינה מבטיחה תוקף משפטי')
    expect(tool.querySelector(`a[href="${pdfGuidePath}"]`)).not.toBeNull()
    expect(tool.querySelector(`a[href="${templatePath}"]`)).toBeNull()
    expect(tool.querySelector('a[href^="/register"]')).toBeNull()
  })

  it('merges /tools/stamp-maker into the guide that embeds the same generator', () => {
    // Helpful content audit, owner's list item 10 (2026-11-05): the tool page answers 301
    // to the guide, leaves the sitemap, and its page file is gone.
    expect(LEGACY_MARKETING_REDIRECTS['/tools/stamp-maker']).toBe('/blog/digital-stamp-guide')
    expect(STATIC_MARKETING_SITEMAP_ENTRIES.map((entry: { url: string }) => entry.url)).not.toContain('/tools/stamp-maker')
    expect(existsSync(resolve(__dirname, '../../pages/tools/stamp-maker.vue'))).toBe(false)
    // What the tool page had and the guide lacked moved before the redirect.
    const faq = (question: string) => guide.faqs.find((item: { question: string }) => item.question === question)?.answer ?? ''
    expect(faq('מה ההבדל בין חותמת עגולה למלבנית?')).toContain('מלבנית')
    expect(faq('האם הפרטים שאני מקליד במחולל נשמרים אצלכם?')).toContain('בדפדפן')
  })

  it('puts the embedded tool first and keeps the guide and its generic footer honest', () => {
    expect(guide.interactiveTool).toBe('stamp-maker')
    // Nothing renders between the two-line answer and the generator.
    expect(guide.commercialCallout).toBeUndefined()
    expect(guide.toolCallout).toBeUndefined()
    expect(guide.officialSources).toBeUndefined()
    expect(guide.cta).toMatchObject({ ref: 'blog_digital_stamp_guide' })
    expect(guide.cta.body).toContain('ההרשמה כאן אינה בוחרת תבנית')
    expect(guide.howTo.estimatedCost).toBe('0')
    expect(guide.howTo.tool).not.toContain('חשבון Formy')
    expect(guide.howTo.steps).toHaveLength(4)
    expect(JSON.stringify(guide)).not.toMatch(/מה שמקנה תוקף הוא|אימות זהות במייל|כל מסמך יוצא חתום|תוטבע אוטומטית על כל PDF/)
    // eIDAS sits below the generator as a short section that links Art. 3 of the regulation.
    expect(JSON.stringify(guide.sections)).toContain('https://eur-lex.europa.eu/eli/reg/2014/910/oj/eng')
    expect(JSON.stringify(guide.sections)).toContain('https://www.nevo.co.il/law_html/law00/72042.htm')
  })

  it.each([false, true])('reuses explicit template copying for authenticated=%s', async (authenticated) => {
    state.authenticated = authenticated
    const footer = mount(TemplatePageFooter, {
      props: { templateSlug }, global: { stubs, plugins: [createHead()] },
    })
    wrappers.push(footer)
    await nextTick()
    const copy = footer.findAllComponents(LinkStub).find(link =>
      link.text().includes('שכפול התבנית והתחלה'))!
    const target = copy.props('to')
    // Signed out, a template opens in the guest editor; the account comes at publish.
    expect(target).toEqual({
      name: authenticated ? 'forms-create' : 'forms-create-guest', query: { template: templateSlug, ref: 'templates_detail' },
    })
    const intention = `/register?template=${templateSlug}`
    expect(buildAuthSwitchTarget('register', intention)).toEqual({
      name: 'login', query: { template: templateSlug },
    })
    expect(buildAuthIntention(`${intention}&company=private&stamp=data:image/png;base64,private`)).toBe(intention)
    const selected = parseAuthIntention(intention)
    expect(resolvePostAuthDestination({ isNewUser: true, ...selected })).toEqual({
      name: 'forms-create', query: { template: templateSlug },
    })
    expect(resolvePostAuthDestination({ isNewUser: false, ...selected })).toEqual({
      name: 'forms-create', query: { template: templateSlug },
    })
  })
})

describe('unchanged local stamp exports', () => {
  it.each(['round', 'rect'])('keeps %s transparent and white PNG downloads local', async (shape) => {
    const fillRect = vi.fn()
    const context = {
      scale: vi.fn(), measureText: (text: string) => ({ width: text.length * 8 }),
      save: vi.fn(), restore: vi.fn(), translate: vi.fn(), rotate: vi.fn(),
      fillText: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), arcTo: vi.fn(),
      closePath: vi.fn(), clearRect: vi.fn(), arc: vi.fn(), stroke: vi.fn(), fill: vi.fn(),
      fillRect, drawImage: vi.fn(),
      getImageData: (_x: number, _y: number, width: number, height: number) => {
        const data = new Uint8ClampedArray(width * height * 4)
        data[(Math.floor(height / 2) * width + Math.floor(width / 2)) * 4 + 3] = 255
        return { data }
      },
    }
    const getContext = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'getContext')!
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', { configurable: true, value: vi.fn(() => context) })
    vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue({
      x: 0, y: 0, width: 300, height: 300, top: 0, left: 0, right: 300, bottom: 300, toJSON: () => ({}),
    })
    const dataUrl = vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,c3RhbXA=')
    const downloads: { name: string, href: string }[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push({ name: this.download, href: this.href })
    })
    const storage = vi.spyOn(Storage.prototype, 'setItem')
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    try {
      const wrapper = render(StampMaker)
      if (shape === 'rect') await wrapper.findAll('[role="tab"]')[1].trigger('click')
      await wrapper.findAll('input[type="text"]')[0].setValue('עסק בדיקה פרטי')
      const transparent = wrapper.findAll('button').find(button => button.text() === 'הורדה כ-PNG שקוף')!
      const white = wrapper.findAll('button').find(button => button.text() === 'PNG עם רקע לבן')!
      await transparent.trigger('click')
      expect(fillRect).not.toHaveBeenCalled()
      await white.trigger('click')
      expect(fillRect).toHaveBeenCalledOnce()
      expect(downloads).toEqual([
        { name: 'stamp-transparent.png', href: 'data:image/png;base64,c3RhbXA=' },
        { name: 'stamp-white.png', href: 'data:image/png;base64,c3RhbXA=' },
      ])
      expect(dataUrl).toHaveBeenCalledWith('image/png')
      expect(wrapper.get('a').attributes('href')).toBe(pdfGuidePath)
      expect(fetch).not.toHaveBeenCalled()
      expect(storage).not.toHaveBeenCalled()
    } finally {
      Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', getContext)
    }
  })
})
