// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick, ref, unref } from 'vue'

const scrollX = ref(0)
const isRtl = ref(true)
const preferredMotion = ref('no-preference')
let resize: (entries: Array<{ contentRect: { width: number } }>) => void
let resizeTarget: unknown

vi.mock('@vueuse/core', async (importOriginal) => ({
  ...await importOriginal<typeof import('@vueuse/core')>(),
  useScroll: () => ({ x: scrollX }),
  useResizeObserver: (target: unknown, callback: typeof resize) => {
    resizeTarget = target
    resize = callback
  },
  usePreferredReducedMotion: () => preferredMotion,
}))

vi.mock('~/composables/useAppDirection', () => ({
  useAppDirection: () => ({ isRtl }),
}))

vi.mock('~/components/global/NavigationList.vue', () => ({
  default: {
    props: ['items'],
    template: '<ul><li v-for="item in items" :key="item.id">{{ item.label }}</li></ul>',
  },
}))

// @ts-expect-error SFC imports do not carry TypeScript declarations.
import SettingsModal from '~/components/pages/settings/SettingsModal.vue'
// @ts-expect-error SFC imports do not carry TypeScript declarations.
import SettingsModalPage from '~/components/pages/settings/SettingsModalPage.vue'

const Host = {
  components: { SettingsModal, SettingsModalPage },
  template: `
    <SettingsModal :model-value="true" active-tab="account">
      <SettingsModalPage id="account" label="Account" icon="i-heroicons-user" />
      <SettingsModalPage id="security" label="Security" icon="i-heroicons-lock-closed" />
    </SettingsModal>
  `,
}

const startSelector = 'button[aria-label="גלילה לתחילת ניווט ההגדרות"]'
const endSelector = 'button[aria-label="גלילה לסוף ניווט ההגדרות"]'
const wrappers: ReturnType<typeof mount>[] = []

async function mountNav(width = 336, contentWidth = 480) {
  const wrapper = mount(Host, {
    global: {
      stubs: {
        UModal: { template: '<div><slot name="content" /></div>' },
        UButton: {
          emits: ['click'],
          template: '<button @click="$emit(\'click\')"><slot /></button>',
        },
        UIcon: true,
        USkeleton: true,
        VTransition: { template: '<div><slot /></div>' },
      },
    },
  })
  wrappers.push(wrapper)
  await nextTick()
  const nav = wrapper.get('nav ul').element
  Object.defineProperties(nav, {
    clientWidth: { configurable: true, value: width },
    scrollWidth: { configurable: true, value: contentWidth },
    scrollBy: { configurable: true, value: vi.fn() },
  })
  resize([{ contentRect: { width } }])
  await nextTick()
  return { wrapper, nav, scrollBy: nav.scrollBy }
}

beforeEach(() => {
  scrollX.value = 0
  isRtl.value = true
  preferredMotion.value = 'no-preference'
  vi.stubGlobal('useAppDirection', () => ({ isRtl }))
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  vi.unstubAllGlobals()
})

describe('settings navigation scrolling', () => {
  it('scrolls toward the remaining tabs in RTL', async () => {
    const { wrapper, scrollBy } = await mountNav()

    await wrapper.get(endSelector).trigger('click')

    expect(scrollBy).toHaveBeenCalledWith({ left: -268.8, behavior: 'smooth' })
  })

  it('shows the return arrow and hides the end arrow at the RTL end', async () => {
    const { wrapper, scrollBy } = await mountNav()
    scrollX.value = -144
    await nextTick()

    expect(wrapper.find(endSelector).exists()).toBe(false)
    expect(wrapper.find(startSelector).exists()).toBe(true)
    await wrapper.get(startSelector).trigger('click')
    expect(scrollBy).toHaveBeenCalledWith({ left: 268.8, behavior: 'smooth' })
  })

  it('shows both arrows between RTL edges', async () => {
    const { wrapper } = await mountNav()
    scrollX.value = -70
    await nextTick()

    expect(wrapper.find(startSelector).exists()).toBe(true)
    expect(wrapper.find(endSelector).exists()).toBe(true)
  })

  it('uses the scroll viewport width rather than the unpadded resize content box', async () => {
    const { wrapper } = await mountNav()
    resize([{ contentRect: { width: 320 } }])
    scrollX.value = -144
    await nextTick()

    expect(wrapper.find(startSelector).exists()).toBe(true)
    expect(wrapper.find(endSelector).exists()).toBe(false)
  })

  it('ignores positive overscroll at the RTL start', async () => {
    const { wrapper } = await mountNav()
    scrollX.value = 1
    await nextTick()

    expect(wrapper.find(startSelector).exists()).toBe(false)
    expect(wrapper.find(endSelector).exists()).toBe(true)
  })

  it('observes label resizing even when the navigation viewport stays the same width', async () => {
    const { wrapper, nav } = await mountNav(336, 550)
    const targets = unref(resizeTarget)
    expect(Array.isArray(targets)).toBe(true)
    expect(targets).toContain(nav)
    expect(targets).toContain(nav.children[0])

    Object.defineProperty(nav, 'scrollWidth', { configurable: true, value: 480 })
    resize([{ contentRect: { width: 80 } }])
    scrollX.value = -143
    await nextTick()

    expect(wrapper.find(endSelector).exists()).toBe(false)
    expect(wrapper.find(startSelector).exists()).toBe(true)
  })

  it('preserves LTR scrolling and edge indicators', async () => {
    isRtl.value = false
    const { wrapper, scrollBy } = await mountNav()
    await wrapper.get(endSelector).trigger('click')
    expect(scrollBy).toHaveBeenCalledWith({ left: 268.8, behavior: 'smooth' })

    scrollX.value = 144
    await nextTick()
    expect(wrapper.find(startSelector).exists()).toBe(true)
    expect(wrapper.find(endSelector).exists()).toBe(false)
  })

  it('does not offer scrolling when all tabs fit', async () => {
    const { wrapper } = await mountNav(500, 480)

    expect(wrapper.find(startSelector).exists()).toBe(false)
    expect(wrapper.find(endSelector).exists()).toBe(false)
  })

  describe('a deep-linked tab', () => {
    const DeepLinkHost = {
      components: { SettingsModal, SettingsModalPage },
      template: `
        <SettingsModal :model-value="true" active-tab="security">
          <SettingsModalPage id="account" label="Account" icon="i-heroicons-user" />
          <SettingsModalPage id="security" label="Security" icon="i-heroicons-lock-closed" />
        </SettingsModal>
      `,
    }

    // The strip at 375px: 321px wide from x=27, its arrows 44px over each edge.
    async function mountDeepLink({ tabLeft, scrollWidth = 813 }: { tabLeft: number, scrollWidth?: number }) {
      const wrapper = mount(DeepLinkHost, {
        global: {
          stubs: {
            UModal: { template: '<div><slot name="content" /></div>' },
            UButton: { emits: ['click'], template: '<button @click="$emit(\'click\')"><slot /></button>' },
            UIcon: true,
            USkeleton: true,
            VTransition: { template: '<div><slot /></div>' },
          },
        },
      })
      wrappers.push(wrapper)
      await nextTick()
      const nav = wrapper.get('nav ul').element as HTMLElement
      const tab = nav.children[1] as HTMLElement
      const rect = (left: number, right: number) => ({ left, right, top: 0, bottom: 44, width: right - left, height: 44, x: left, y: 0, toJSON: () => ({}) })
      Object.defineProperties(nav, {
        clientWidth: { configurable: true, value: 321 },
        scrollWidth: { configurable: true, value: scrollWidth },
        getBoundingClientRect: { configurable: true, value: () => rect(27, 348) },
      })
      const scrollIntoView = vi.fn()
      Object.defineProperties(tab, {
        getBoundingClientRect: { configurable: true, value: () => rect(tabLeft, tabLeft + 98) },
        scrollIntoView: { configurable: true, value: scrollIntoView },
      })
      const realStyle = globalThis.getComputedStyle
      vi.stubGlobal('getComputedStyle', (el: Element) => (el === nav
        ? { scrollPaddingInlineStart: '44px' } as CSSStyleDeclaration
        : realStyle(el)))
      resize([{ target: nav, contentRect: { width: 321 } }] as never)
      await nextTick()
      return scrollIntoView
    }

    it('is moved clear of the arrow that covers it at the strip\'s edge', async () => {
      const scrollIntoView = await mountDeepLink({ tabLeft: 27 })

      expect(scrollIntoView).toHaveBeenCalledWith({ inline: 'nearest', block: 'nearest' })
    })

    it('stays put once clear of the arrows', async () => {
      const scrollIntoView = await mountDeepLink({ tabLeft: 71 })

      expect(scrollIntoView).not.toHaveBeenCalled()
    })

    it('stays put when the tabs do not scroll sideways', async () => {
      const scrollIntoView = await mountDeepLink({ tabLeft: 27, scrollWidth: 321 })

      expect(scrollIntoView).not.toHaveBeenCalled()
    })
  })

  it('respects reduced motion when moving through tabs', async () => {
    preferredMotion.value = 'reduce'
    const { wrapper, scrollBy } = await mountNav()

    await wrapper.get(endSelector).trigger('click')

    expect(scrollBy).toHaveBeenCalledWith({ left: -268.8, behavior: 'auto' })
  })
})
