import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, nextTick, type PropType } from 'vue'
import { mount, renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import { ogCardPath } from '../../data/seo/og-cards.js'
import SignaturePage from '../../pages/tools/signature-maker.vue'
import SignatureMaker from '../../components/tools/SignatureMaker.vue'
import SuccessBridge from '../../components/tools/SuccessBridge.vue'
import { templateSelectionPayload } from '../../lib/audit/public-template'
import { localCatalogRecords } from '../support/template-content.js'

const state = vi.hoisted(() => ({
  authenticated: false, local: false, selfHosted: false, registration: false,
  capture: vi.fn(),
  journey: vi.fn(),
}))
mockNuxtImport('useCurrentActor', () => () => ({
  isAuthenticated: computed(() => state.authenticated),
  isLocalActorMode: computed(() => state.local),
}))
mockNuxtImport('useFeatureFlag', () => (name: string) =>
  name === 'self_hosted' ? state.selfHosted : state.registration)
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appUrl: 'https://formy.test', appName: 'Formy', seo: { defaultLocale: 'he_IL' } },
}))
mockNuxtImport('useHead', async () => (await import('@unhead/vue')).useHead)
mockNuxtImport('useSeoMeta', async () => (await import('@unhead/vue')).useSeoMeta)
mockNuxtImport('useRoute', () => () => ({ path: '/tools/signature-maker', query: {} }))
mockNuxtImport('useJourneyAnalytics', () => () => ({ record: state.journey }))
mockNuxtImport('useJourneyCta', () => () => {})
vi.mock('~/composables/useProductAnalytics', () => ({ captureProductEvent: (...args: unknown[]) => state.capture(...args) }))
vi.mock('~/composables/useSubdomainRedirect', () => ({
  useSubdomainRedirect: () => ({ shouldRedirect: () => false }),
}))

type LinkTarget = string | { name: string, query?: Record<string, string> }
const LinkStub = defineComponent({
  name: 'NuxtLink',
  props: { to: { type: [String, Object] as PropType<LinkTarget>, required: true } },
  setup: (props, { slots }) => () => {
    const target = props.to
    const path = typeof target === 'string' ? target : target.name === 'forms-create' ? '/forms/create' : `/${target.name}`
    const query = typeof target === 'object' && target.query ? `?${new URLSearchParams(target.query)}` : ''
    return h('a', { href: path + query, onClick: (event: MouseEvent) => event.preventDefault() }, slots.default?.())
  },
})
const template = 'work-completion-confirmation-form-template'
const toolRef = 'tools_signature_maker'
const privateText = 'SYNTHETIC-PRIVATE-SIGNATURE'
const privateImage = 'data:image/png;base64,cHJpdmF0ZS1zeW50aGV0aWM='
const wrappers: ReturnType<typeof mount>[] = []
let rejectOutput = false
let anchors: { connected: boolean, masked: boolean, href: string }[]

const globalOptions = () => ({
  stubs: { NuxtLink: LinkStub, ToolsSignatureMaker: SignatureMaker, ToolsSuccessBridge: SuccessBridge },
  plugins: [createHead()],
})

function mountPage() {
  const wrapper = mount(SignaturePage, { attachTo: document.body, global: globalOptions() })
  wrappers.push(wrapper)
  return wrapper
}

async function typeSignature(wrapper: ReturnType<typeof mount>) {
  await wrapper.get('#signature-maker [role="tab"]:nth-child(2)').trigger('click')
  await wrapper.get('#signature-maker input[type="text"]').setValue(privateText)
}

async function requestExport(wrapper: ReturnType<typeof mount>) {
  const button = wrapper.findAll('#signature-maker button').find(button => button.text().includes('הורדה כ-PNG שקוף'))
  if (!button) throw new Error('Missing original free PNG action')
  await button.trigger('click')
  await nextTick()
}

beforeEach(() => {
  Object.assign(state, { authenticated: false, local: false, selfHosted: false, registration: false })
  state.capture.mockReset()
  state.journey.mockReset()
  rejectOutput = false
  anchors = []
  vi.spyOn(HTMLCanvasElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 320, 180))
  const context = {
    clearRect: vi.fn(), scale: vi.fn(), fillText: vi.fn(), fillRect: vi.fn(), drawImage: vi.fn(),
    measureText: () => ({ width: 100 }),
    getImageData: (_x: number, _y: number, width: number, height: number) => {
      const data = new Uint8ClampedArray(width * height * 4)
      data[(width + 1) * 4 + 3] = 255
      return { data }
    },
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    return rejectOutput && !this.isConnected ? null : context as CanvasRenderingContext2D
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(privateImage)
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    anchors.push({
      connected: this.isConnected,
      masked: this.classList.contains('ph-no-capture') && this.getAttribute('data-clarity-mask') === 'true',
      href: this.href,
    })
    expect(state.capture).not.toHaveBeenCalled()
  })
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('signature-maker optional customer handoff', () => {
  it('keeps the tool crawlable and the optional panel absent in SSR with unchanged SEO identity', async () => {
    const head = createHead()
    const html = await renderToString(SignaturePage, { global: { ...globalOptions(), plugins: [head] } })
    const body = new DOMParser().parseFromString(html, 'text/html')
    expect(body.querySelector('#signature-maker canvas')).not.toBeNull()
    expect(body.querySelector('#signature-maker')?.classList.contains('ph-no-capture')).toBe(true)
    expect(body.querySelector('#signature-maker')?.getAttribute('data-clarity-mask')).toBe('true')
    expect(body.querySelector('[data-testid="signature-maker-handoff"]')).toBeNull()
    expect(body.querySelector('a[href="#signature-maker"]')).not.toBeNull()
    expect(state.capture).not.toHaveBeenCalled()
    const { headTags } = await renderSSRHead(head)
    const document = new DOMParser().parseFromString(`<html><head>${headTags}</head></html>`, 'text/html')
    expect(document.title).toBe('מחולל חתימה גרפית — יצירת חתימה דיגיטלית חינם | Formy')
    expect(document.querySelectorAll('link[rel="canonical"]')).toHaveLength(1)
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://formy.test/tools/signature-maker')
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content') || '').not.toMatch(/noindex|none/)
    expect(document.querySelector('meta[property="og:image"]')?.getAttribute('content')).toBe(`https://formy.test${ogCardPath('signature-maker')}`)
    const schemas = [...document.querySelectorAll('script[type="application/ld+json"]')].map(script => JSON.parse(script.textContent || '{}'))
    const faq = schemas.find(schema => schema['@type'] === 'FAQPage')
    expect(faq.mainEntity).toHaveLength(12)
    for (const item of faq.mainEntity) {
      expect(body.body.textContent).toContain(item.name)
      expect(body.body.textContent).toContain(item.acceptedAnswer.text)
    }
    expect(body.body.textContent).not.toContain('לרוב המסמכים היומיומיים מספיקה')
    // The paper route merged in from /blog/signature-maker-guide: the background
    // comes off on the reader's device, never on an upload site.
    expect(body.querySelectorAll('#paper ol > li')).toHaveLength(5)
    expect(body.querySelector('#paper')?.textContent).toContain('לא מעלים את תמונת החתימה לאתר להסרת רקע')
  })

  it('initiates local export before a payload-free signal and reveals only an optional next step', async () => {
    const wrapper = mountPage()
    expect(wrapper.find('[data-testid="signature-maker-handoff"]').exists()).toBe(false)
    await typeSignature(wrapper)
    expect(state.capture).not.toHaveBeenCalled()
    await requestExport(wrapper)
    expect(anchors).toEqual([{ connected: false, masked: true, href: privateImage }])
    expect(document.querySelector('a[download]')).toBeNull()
    expect(wrapper.findComponent(SignatureMaker).emitted('export-requested')).toEqual([[]])
    expect(wrapper.get('[data-testid="signature-maker-handoff"]').text()).toContain('אישור ביצוע עבודה')
    expect(wrapper.get('#signature-maker-handoff-heading').text()).toBe('רוצים שגם הלקוח יחתום?')
    expect(wrapper.findAll('[data-testid="signature-maker-handoff"] ol > li')).toHaveLength(3)
    expect(wrapper.get('[data-testid="signature-maker-handoff"]').text()).toContain('החתימה שיצרתם כאן לא מועברת לטופס')
    expect(wrapper.findAll('[role="status"]').filter(node => node.text() === 'הורדת קובץ החתימה התחילה.')).toHaveLength(1)
    expect(state.capture).toHaveBeenCalledExactlyOnceWith('signature_maker_export_requested', {
      contract: 'signature-maker-handoff-v1',
    })
    expect(state.journey).toHaveBeenCalledExactlyOnceWith('tool_result_ready', { placement: 'tool', output_format: 'png' })
    const primary = wrapper.get('[data-testid="signature-maker-business-start"]')
    expect(primary.attributes('href')).toBe(`/register?template=${template}&ref=${toolRef}`)
    expect(wrapper.get('[data-testid="signature-maker-handoff"] a[href="/features/send-for-signature"]').exists()).toBe(true)
    await primary.trigger('click')
    expect(state.capture).toHaveBeenLastCalledWith('signature_maker_business_handoff_selected', {
      contract: 'signature-maker-handoff-v1', placement: 'post_export',
    })
    expect(JSON.stringify(state.capture.mock.calls)).not.toContain(privateText)
    expect(JSON.stringify(state.capture.mock.calls)).not.toContain(privateImage)
    expect(wrapper.findComponent(SignatureMaker).get<HTMLInputElement>('input[type="text"]').element.value).toBe(privateText)
  })

  it('does not signal an empty or failed export and permits a successful retry', async () => {
    const wrapper = mountPage()
    await requestExport(wrapper)
    expect(anchors).toHaveLength(0)
    await typeSignature(wrapper)
    rejectOutput = true
    await requestExport(wrapper)
    expect(wrapper.get('#signature-maker [role="alert"]').text()).toContain('נסו להוריד שוב')
    expect(wrapper.find('[data-testid="signature-maker-handoff"]').exists()).toBe(false)
    expect(wrapper.findComponent(SignatureMaker).emitted('export-requested')).toBeUndefined()
    expect(state.capture).not.toHaveBeenCalled()
    expect(state.journey).toHaveBeenCalledExactlyOnceWith('tool_action_failed', { placement: 'tool', blocked_reason: 'result_unavailable' })
    expect(anchors).toHaveLength(0)
    rejectOutput = false
    await requestExport(wrapper)
    expect(wrapper.find('#signature-maker [role="alert"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="signature-maker-handoff"]').exists()).toBe(true)
  })

  it('does not replay utility events or signatures into a new page instance', async () => {
    const first = mountPage()
    await typeSignature(first)
    await requestExport(first)
    first.unmount()
    wrappers.pop()
    state.capture.mockClear()
    const second = mountPage()
    expect(second.find('[data-testid="signature-maker-handoff"]').exists()).toBe(false)
    expect(second.findComponent(SignatureMaker).emitted('export-requested')).toBeUndefined()
    expect(second.get('#signature-maker').text()).not.toContain(privateText)
    expect(state.capture).not.toHaveBeenCalled()
  })

  it('does not gate export or reveal the panel when a visitor only selects the lower business CTA', async () => {
    const wrapper = mountPage()
    await wrapper.get('#collect a').trigger('click')
    expect(state.capture).toHaveBeenCalledExactlyOnceWith('signature_maker_business_handoff_selected', {
      contract: 'signature-maker-handoff-v1', placement: 'collect_section',
    })
    expect(anchors).toHaveLength(0)
    expect(wrapper.find('[data-testid="signature-maker-handoff"]').exists()).toBe(false)
    state.capture.mockClear()
    state.capture.mockReturnValue(false)
    await typeSignature(wrapper)
    await requestExport(wrapper)
    expect(anchors).toHaveLength(1)
    expect(wrapper.find('[data-testid="signature-maker-handoff"]').exists()).toBe(true)
    expect(wrapper.findComponent(SignatureMaker).emitted('export-requested')).toEqual([[]])
  })

  it.each([
    [{}, 'register'],
    [{ authenticated: true }, 'forms/create'],
    [{ local: true }, 'forms/create'],
    [{ selfHosted: true }, 'login'],
    [{ selfHosted: true, registration: true }, 'register'],
  ])('uses the same real selected customer template for %j', async (actor, path) => {
    Object.assign(state, actor)
    const wrapper = mountPage()
    await typeSignature(wrapper)
    await requestExport(wrapper)
    const href = `/${path}?template=${template}&ref=${toolRef}`
    expect(wrapper.get('[data-testid="signature-maker-business-start"]').attributes('href')).toBe(href)
    expect(wrapper.get('#collect a').attributes('href')).toBe(href)
    expect(wrapper.get('#collect').text()).toContain('חתימת הלקוח')
    expect(wrapper.get('#collect').text()).not.toContain('כל הגשה הופכת')
    expect(templateSelectionPayload('/tools/signature-maker', href, 'https://formy.test')).toBeNull()
  })

  it('selects a Free-fitting customer signature, never the supplier PNG or a paid-only upload', () => {
    const fields = localCatalogRecords().find((entry: { slug: string }) => entry.slug === template).structure.properties
    expect(fields).toHaveLength(10)
    expect(fields.filter((field: { type: string }) => field.type === 'signature')).toEqual([
      expect.objectContaining({ name: 'חתימת הלקוח לאישור ביצוע העבודה', required: true }),
    ])
    expect(fields.some((field: { type: string }) => ['files', 'url'].includes(field.type))).toBe(false)
  })
})
