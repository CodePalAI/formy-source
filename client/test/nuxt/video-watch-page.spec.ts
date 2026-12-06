import { describe, expect, it, vi } from 'vitest'
import { mountSuspended, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { computed, defineComponent, h, ref } from 'vue'
import VideoPage from '~/pages/videos/[slug].vue'
import { howToVideos } from '~/data/seo/how-to-videos'
import { hebrewMonthLabel } from '~/lib/seo/content-provenance-note.js'

// /videos/<slug>: the line above the player says in which month the clip's
// screens were recorded, from the clip's own timeline (recordedAt), so a
// viewer can tell how current the screens are.

const { route } = vi.hoisted(() => ({
  route: { params: { slug: '' } as Record<string, string>, query: {} as Record<string, string> },
}))

mockNuxtImport('useRoute', () => () => route)
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('useCurrentActor', () => () => ({ isAuthenticated: ref(false), isLocalActorMode: ref(false) }))
mockNuxtImport('useMarketingCtaAuth', () => () => computed(() => false))

const NuxtLink = defineComponent({
  props: { to: { type: [String, Object], required: true } },
  setup: (props, { slots }) => () => h('a', { href: typeof props.to === 'string' ? props.to : JSON.stringify(props.to) }, slots.default?.()),
})
const global = { stubs: { NuxtLink, HowToVideoPlayer: true, HowToVideoList: true, UIcon: true } }

describe('/videos/<slug>, the recording month', () => {
  it.each(howToVideos.map((video) => [video.slug, video.recordedMonth]))('%s says it was recorded in %s', async (slug, month) => {
    route.params.slug = slug
    const wrapper = await mountSuspended(VideoPage, { global })
    const time = wrapper.get('[data-testid="video-recorded"]')
    expect(time.element.tagName).toBe('TIME')
    expect(time.attributes('datetime')).toBe(month)
    expect(time.attributes('datetime')).toMatch(/^\d{4}-\d{2}$/)
    expect(time.text()).toBe(hebrewMonthLabel(month))
    expect(time.element.parentElement!.textContent!.replace(/\s+/g, ' ')).toContain(`הוקלט ב${hebrewMonthLabel(month)}`)
  })

  it('shows the signing-round clip as recorded in October 2026', async () => {
    route.params.slug = 'signing-round-rental-agreement'
    const wrapper = await mountSuspended(VideoPage, { global })
    expect(wrapper.get('[data-testid="video-recorded"]').text()).toBe('אוקטובר 2026')
  })
})
