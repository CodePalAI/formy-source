// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import { defineComponent, ref } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
// @ts-expect-error Vue SFC imports are transformed by the Nuxt test project.
import CreateMethodStep from '../../components/pages/forms/create/wizard/CreateMethodStep.vue'
import { getHowToVideo } from '../../data/seo/how-to-videos'
import { SCREEN_ONLY_VIDEO_AI_DISCLOSURE } from '../../lib/seo/ai-media.js'
import he from '../../i18n/lang/he.json'

const { logEvent } = vi.hoisted(() => ({ logEvent: vi.fn() }))
mockNuxtImport('useAmplitude', () => () => ({ logEvent }))

/**
 * A new account meets "how would you like to start?" before it has seen the
 * product do anything. The one-minute clip shows the AI way through first:
 * it opens over the step, never in place of it, and only when asked.
 */
const template = { slug: 'gym-health-declaration-form-template', name: 'הצהרת בריאות למתאמנים', short_description: 'שאלון בריאות וחתימה' }
const fresh = { aiAvailable: true, template: null, templateState: 'none' }
const SLUG = 'create-form-with-ai'

// Nuxt UI is not registered in this project: the stub keeps the contract the
// clip relies on (open state, title, description, the body slot, closing).
const UModal = defineComponent({
  props: { open: Boolean, title: String, description: String },
  emits: ['update:open'],
  template: `
    <div v-if="open" role="dialog" :aria-label="title">
      <h2>{{ title }}</h2>
      <p>{{ description }}</p>
      <slot name="body" />
      <button type="button" data-testid="dialog-close" @click="$emit('update:open', false)">close</button>
    </div>`,
})
const mountStep = (props: Record<string, unknown>, attach = false) => mountSuspended(CreateMethodStep, {
  props,
  global: { stubs: { UModal } },
  ...(attach ? { attachTo: document.body } : {}),
})

const dialogBody = () => document.body.querySelector<HTMLElement>('[data-testid="create-onboarding-video"]')

async function openClip() {
  const wrapper = await mountStep(fresh, true)
  await wrapper.get('[data-testid="create-method-video"]').trigger('click')
  await vi.waitFor(() => expect(dialogBody()).not.toBeNull())
  await flushPromises()
  return wrapper
}

// The copy is what the author reads, so it is checked in Hebrew.
const translate = (key: string) => key.split('.').reduce((node: any, part) => node?.[part], he) ?? key

beforeEach(() => {
  logEvent.mockReset()
  vi.stubGlobal('useI18n', () => ({ t: translate, locale: ref('he') }))
})

afterEach(() => vi.unstubAllGlobals())

describe('the AI onboarding clip on the method step', () => {
  let wrapper: Awaited<ReturnType<typeof mountSuspended>> | undefined

  afterEach(() => {
    wrapper?.unmount()
    wrapper = undefined
  })

  it('sits under the question when AI is on and the visit brought no template', async () => {
    wrapper = await mountStep(fresh)
    const link = wrapper.get('[data-testid="create-method-video"]')

    expect(link.element.tagName).toBe('BUTTON')
    expect(link.attributes('type')).toBe('button')
    expect(link.attributes('aria-haspopup')).toBe('dialog')
    expect(link.text()).toBe(he.forms.create.video.method_link)
    // An aside, not a fifth way to start: the rows stay the choice.
    expect(wrapper.findAll('button.method')).toHaveLength(4)
    expect(link.classes()).not.toContain('method')
    // Nothing about the clip loads until it is asked for.
    expect(dialogBody()).toBeNull()
    expect(logEvent).not.toHaveBeenCalled()
  })

  it.each([
    ['AI is unavailable', { aiAvailable: false, template: null, templateState: 'none' }],
    ['the visit brought a template', { aiAvailable: true, template, templateState: 'ready' }],
    ['the visit\'s template is still loading', { aiAvailable: true, template: null, templateState: 'pending' }],
  ])('stays out of the way when %s', async (_, props) => {
    wrapper = await mountStep(props)

    expect(wrapper.find('[data-testid="create-method-video"]').exists()).toBe(false)
  })

  it('opens the clip over the step with its captions, the AI disclosure and the watch page', async () => {
    wrapper = await openClip()
    const video = getHowToVideo(SLUG)!
    const body = dialogBody()!
    const dialog = body.closest('[role="dialog"]')!

    expect(dialog.getAttribute('aria-label')).toBe(video.title)
    expect(dialog.textContent).toContain(he.forms.create.video.summary)
    expect(logEvent).toHaveBeenCalledWith('how_to_video_opened', { slug: SLUG, surface: 'create_method' })

    const player = body.querySelector('video')!
    expect(player.getAttribute('preload')).toBe('metadata')
    expect(player.hasAttribute('autoplay')).toBe(false)
    expect(body.querySelector('track[kind="captions"]')?.getAttribute('src')).toBe(video.captions)

    // A screen-only cut: the voice is the one generated part it names.
    const disclosure = body.querySelector('[data-testid="video-ai-disclosure"]')!
    expect(disclosure.textContent?.trim()).toBe(SCREEN_ONLY_VIDEO_AI_DISCLOSURE)
    expect(player.getAttribute('aria-describedby')).toBe(disclosure.id)

    const page = body.querySelector<HTMLAnchorElement>('[data-testid="create-onboarding-video-page"]')!
    expect(page.getAttribute('href')).toBe(`/videos/${SLUG}?utm_source=app&utm_medium=create&utm_content=create_method`)
    expect(page.getAttribute('target')).toBe('_blank')
    expect(page.getAttribute('rel')).toBe('noopener')

    // The step is still there underneath, so closing returns to it as it was.
    expect(wrapper.findAll('button.method')).toHaveLength(4)
  })

  it('closes back onto the step, and opens again from the same link', async () => {
    wrapper = await openClip()

    await wrapper.get('[data-testid="dialog-close"]').trigger('click')
    expect(dialogBody()).toBeNull()
    expect(wrapper.get('[data-testid="create-method-video"]').isVisible()).toBe(true)

    await wrapper.get('[data-testid="create-method-video"]').trigger('click')
    await vi.waitFor(() => expect(dialogBody()).not.toBeNull())
    expect(logEvent.mock.calls.filter(([name]) => name === 'how_to_video_opened')).toHaveLength(2)
  })

  it('counts a play once per opening, however often the clip is paused and resumed', async () => {
    wrapper = await openClip()
    const player = dialogBody()!.querySelector('video')!

    player.dispatchEvent(new Event('play'))
    player.dispatchEvent(new Event('play'))

    const plays = logEvent.mock.calls.filter(([name]) => name === 'how_to_video_played')
    expect(plays).toEqual([['how_to_video_played', { slug: SLUG, surface: 'create_method' }]])
  })
})
