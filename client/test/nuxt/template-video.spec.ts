import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import TemplateVideo from '~/components/pages/templates/TemplateVideo.vue'
import { TEMPLATE_VIDEO_PORTRAIT_MEDIA } from '~/lib/templates/template-media.js'
import { normalizeTemplateVideo } from '~/lib/templates/template-video-data.js'
import { SCREEN_ONLY_VIDEO_AI_DISCLOSURE, VIDEO_AI_DISCLOSURE } from '~/lib/seo/ai-media.js'
import { FIXTURE_VERSION, FIXTURE_VIDEO_SLUG, templateVideoFixture } from '../fixtures/template-page-files'

// The template tutorial player once the page is interactive. The server HTML
// (links to the file, the deep link's moment, the portrait sources) is pinned
// where the page renders it, in template-page-extras-render.spec.ts.

const base = `${FIXTURE_VIDEO_SLUG}.${FIXTURE_VERSION}`
const portraitBase = `${FIXTURE_VIDEO_SLUG}-portrait.0f0f0f0f`
const PORTRAIT = {
  video: `${portraitBase}.mp4`,
  poster: { jpg: `${portraitBase}.jpg`, webp: `${portraitBase}.webp`, avif: `${portraitBase}.avif` },
  captions: `${portraitBase}.he.vtt`,
  duration: 47.25,
  width: 720,
  height: 1280,
}

// A real navigation would load the template page itself, so the route is a stand-in.
const routeState = vi.hoisted(() => ({ query: {} as Record<string, string> }))
mockNuxtImport('useRoute', () => () => routeState)

enableAutoUnmount(afterEach)

const model = (extra: Record<string, unknown> = {}) => normalizeTemplateVideo(templateVideoFixture(FIXTURE_VIDEO_SLUG, extra))

let play: ReturnType<typeof vi.fn>
let seeks: number[]

beforeEach(() => {
  play = vi.fn(() => Promise.resolve())
  seeks = []
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(play as never)
  vi.spyOn(HTMLMediaElement.prototype, 'currentTime', 'set').mockImplementation((value: number) => { seeks.push(value) })
  Element.prototype.scrollIntoView = vi.fn()
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    callback(0)
    return 0
  })
  window.history.replaceState({}, '', '/templates/synthetic-template-with-video')
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function mountPlayer(video = model(), query: Record<string, string> = {}) {
  routeState.query = query
  return mount(TemplateVideo, { props: { video }, attachTo: document.body })
}

function dispatch(element: Element, event: Event) {
  element.dispatchEvent(event)
  return event
}

const click = (element: Element, init: MouseEventInit = {}) => dispatch(element, new MouseEvent('click', { bubbles: true, cancelable: true, ...init }))
const key = (element: Element, keyName: string, init: KeyboardEventInit = {}) => dispatch(element, new KeyboardEvent('keydown', { key: keyName, bubbles: true, cancelable: true, ...init }))

describe('the template video player, once mounted', () => {
  it('turns the links to the file into buttons', async () => {
    const wrapper = await mountPlayer()
    const controls = [
      wrapper.get('[data-testid="template-video-play"]'),
      ...wrapper.findAll('[data-testid="template-video-chapter"]'),
    ]
    expect(controls).toHaveLength(4)
    for (const control of controls) {
      expect(control.element.tagName).toBe('A')
      expect(control.attributes('href')).toBeUndefined()
      expect(control.attributes('type')).toBeUndefined()
      expect(control.attributes('role')).toBe('button')
      expect(control.attributes('tabindex')).toBe('0')
    }
    expect(wrapper.get('[data-testid="template-video-play"]').attributes('aria-label'))
      .toBe('צפייה בסרטון: סרטון הדגמה: ממלאים וחותמים על התבנית מהנייד (47 שניות)')
  })

  it('plays here on a press, without following a link', async () => {
    const wrapper = await mountPlayer()
    const facade = wrapper.get('[data-testid="template-video-play"]').element
    const event = click(facade)
    expect(event.defaultPrevented).toBe(true)
    expect(play).toHaveBeenCalledTimes(1)
    await wrapper.vm.$nextTick()
    expect(wrapper.get('[data-testid="template-video-play"]').text()).toContain('טוען…')
    // Never autoplay: nothing played before the press.
    expect(wrapper.get('video').attributes('autoplay')).toBeUndefined()
  })

  it('presses with Enter and Space like a button, once per press', async () => {
    const wrapper = await mountPlayer()
    const facade = wrapper.get('[data-testid="template-video-play"]').element
    expect(key(facade, 'Enter').defaultPrevented).toBe(true)
    expect(play).toHaveBeenCalledTimes(1)
    expect(key(facade, ' ').defaultPrevented).toBe(true)
    expect(play).toHaveBeenCalledTimes(2)
    // A held key repeats keydown; it is still one press.
    expect(key(facade, ' ', { repeat: true }).defaultPrevented).toBe(true)
    expect(key(facade, 'Tab').defaultPrevented).toBe(false)
    expect(play).toHaveBeenCalledTimes(2)
  })

  it('plays a chapter from its start and puts the moment in the address', async () => {
    const wrapper = await mountPlayer()
    const chapter = wrapper.findAll('[data-testid="template-video-chapter"]')[1]!
    expect(chapter.text()).toContain('ממלאים את הפרטים')
    const event = click(chapter.element)
    expect(event.defaultPrevented).toBe(true)
    expect(play).toHaveBeenCalledTimes(1)
    expect(seeks).toContain(12.4)
    expect(window.location.search).toBe('?t=12')
    expect(window.location.pathname).toBe('/templates/synthetic-template-with-video')

    key(wrapper.findAll('[data-testid="template-video-chapter"]')[2]!.element, 'Enter')
    expect(seeks).toContain(30.2)
    expect(window.location.search).toBe('?t=30')
  })

  it('starts a ?t= deep link from its moment on the first press', async () => {
    const wrapper = await mountPlayer(model(), { t: '31' })
    const facade = wrapper.get('[data-testid="template-video-play"]')
    expect(facade.attributes('aria-label')).toBe('צפייה בסרטון: סרטון הדגמה: ממלאים וחותמים על התבנית מהנייד (47 שניות, מ-0:31)')
    expect(facade.text()).toContain('צפייה מ-0:31')
    expect(seeks).toEqual([])
    expect(play).not.toHaveBeenCalled()
    click(facade.element)
    expect(seeks).toContain(31)
    expect(play).toHaveBeenCalledTimes(1)
  })
})

describe('a template video with a 9:16 cut', () => {
  const sectionOf = (html: string) => html.slice(html.indexOf('<picture>'), html.indexOf('</picture>'))

  it('gives a phone held upright the cut\'s poster, file and shape', async () => {
    const wrapper = await mountPlayer(model({ portrait: PORTRAIT }))

    const sources = wrapper.findAll('picture source')
    expect(sources.map(source => [source.attributes('media') ?? null, source.attributes('type'), source.attributes('srcset')?.split('/').at(-1)])).toEqual([
      [TEMPLATE_VIDEO_PORTRAIT_MEDIA, 'image/avif', `${portraitBase}.avif`],
      [TEMPLATE_VIDEO_PORTRAIT_MEDIA, 'image/webp', `${portraitBase}.webp`],
      [TEMPLATE_VIDEO_PORTRAIT_MEDIA, 'image/jpeg', `${portraitBase}.jpg`],
      [null, 'image/avif', `${base}.avif`],
      [null, 'image/webp', `${base}.webp`],
    ])
    for (const source of sources.slice(0, 3)) {
      expect([source.attributes('width'), source.attributes('height')]).toEqual(['720', '1280'])
    }
    expect(wrapper.get('picture img').attributes('src')).toMatch(new RegExp(`/${base}\\.jpg$`))

    const videoSources = wrapper.findAll('video source')
    expect(videoSources.map(source => [source.attributes('media') ?? null, source.attributes('src')?.split('/').at(-1)])).toEqual([
      [TEMPLATE_VIDEO_PORTRAIT_MEDIA, `${portraitBase}.mp4`],
      [null, `${base}.mp4`],
    ])
    // One captions track: the cuts share a timeline.
    expect(wrapper.findAll('video track')).toHaveLength(1)

    const frame = wrapper.get('.template-video__frame')
    expect(frame.classes()).toEqual(expect.arrayContaining([
      'phone-portrait:mx-auto',
      'phone-portrait:w-(--template-video-portrait-width)',
      'phone-portrait:aspect-(--template-video-portrait-ratio)!',
    ]))
    const style = (frame.element as HTMLElement).style
    expect(style.aspectRatio).toBe('1280 / 720')
    expect(style.getPropertyValue('--template-video-portrait-ratio')).toBe('720 / 1280')
    expect(style.getPropertyValue('--template-video-portrait-width')).toBe('min(100%, calc(80svh * 720 / 1280))')
  })

  it('leaves a video without one exactly as it was', async () => {
    const wrapper = await mountPlayer()
    expect(wrapper.html()).not.toContain('media=')
    expect(wrapper.html()).not.toContain('portrait')
    expect(sectionOf(wrapper.html())).not.toContain('image/jpeg')
    expect(wrapper.findAll('video source')).toHaveLength(1)
    const frame = wrapper.get('.template-video__frame')
    expect(frame.attributes('style')).toBe('aspect-ratio: 1280 / 720;')
  })
})

describe('the poster', () => {
  it('says what it shows when the file describes it, and stays decorative otherwise', async () => {
    const poster = async (video: ReturnType<typeof model>) => (await mountPlayer(video)).get('img.template-video__poster')
    expect((await poster(model({ posterAlt: 'מתוך הסרטון: שתי חתימות בטלפון' }))).attributes('alt')).toBe('מתוך הסרטון: שתי חתימות בטלפון')
    expect((await poster(model())).attributes('alt')).toBe('')
    // The play control keeps its own name; the alt describes the picture.
    const wrapper = await mountPlayer(model({ posterAlt: 'מתוך הסרטון: שתי חתימות בטלפון' }))
    expect(wrapper.get('[data-testid="template-video-play"]').attributes('aria-label')).toMatch(/^צפייה בסרטון: /)
  })
})

describe('the AI disclosure next to the player', () => {
  it('says what this cut is made of: generated scenes, or only the voice in a screen-only cut', async () => {
    const lines = async (video: ReturnType<typeof model>) => (await mountPlayer(video))
      .findAll('[data-testid="template-video-ai-disclosure"]').map((line) => line.text())
    expect(await lines(model())).toEqual([VIDEO_AI_DISCLOSURE])
    expect(await lines(model({ screenOnly: true }))).toEqual([SCREEN_ONLY_VIDEO_AI_DISCLOSURE])
    const hero = mount(TemplateVideo, { props: { video: model({ screenOnly: true }), variant: 'hero' }, attachTo: document.body })
    expect(hero.findAll('[data-testid="template-video-ai-disclosure"]').map((line) => line.text())).toEqual([SCREEN_ONLY_VIDEO_AI_DISCLOSURE])
  })
})
