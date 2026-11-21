// @vitest-environment nuxt
/**
 * The share page's "quick access from the phone" section: saving a form as a
 * home-screen icon, for a team that fills it in themselves from the field.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { h, nextTick, ref } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import FormHomeScreenShortcut from '../../components/pages/forms/show/FormHomeScreenShortcut.vue'
import { translateHe } from '../support/i18n'

const state = vi.hoisted(() => ({ log: vi.fn() }))

mockNuxtImport('useAmplitude', () => () => ({ logEvent: state.log }))
mockNuxtImport('useAppDirection', () => () => ({ isRtl: ref(true) }))

// See test/nuxt/setup.ts: the test build has no i18n module, so the app's
// auto-imported useI18n is a global.
const useHebrew = () => ({
  t: (key: string, params?: Record<string, unknown>) => translateHe(key, params),
  locale: ref('he'),
})

const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  android: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36',
  desktop: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36',
}

const form = { id: 123, slug: 'field-report', title: 'דוח שטח', share_url: 'https://formy.test/forms/field-report' }
const shareUrl = `${form.share_url}?auto_submit=true`

const stubs = {
  UIcon: { props: ['name'], template: '<i :data-icon="name" />' },
  UButton: {
    props: ['to', 'target', 'icon'],
    emits: ['click'],
    template: '<a v-if="to" :href="to" :target="target" @click="$emit(\'click\')"><slot /></a><button v-else type="button" @click="$emit(\'click\')"><slot /></button>',
  },
  // Renders the message with each named slot in place of its placeholder, the
  // way vue-i18n's <i18n-t> does.
  'i18n-t': {
    props: ['keypath', 'tag'],
    setup(props, { slots }) {
      return () => {
        const message = translateHe(props.keypath)
        const parts = message.split(/(\{\w+\})/).map((part) => {
          const slot = part.match(/^\{(\w+)\}$/)?.[1]
          return slot && slots[slot] ? slots[slot]() : part
        })
        return h(props.tag || 'span', { 'data-keypath': props.keypath }, parts)
      }
    },
  },
}

const setUserAgent = (userAgent: string, maxTouchPoints = 0) => {
  vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(userAgent)
  // Not implemented by the test DOM, so it cannot be spied on.
  Object.defineProperty(window.navigator, 'maxTouchPoints', { value: maxTouchPoints, configurable: true })
}

const mountSection = async (userAgent = UA.desktop) => {
  setUserAgent(userAgent, userAgent === UA.desktop ? 0 : 5)
  const wrapper = mount(FormHomeScreenShortcut, {
    props: { form, shareUrl },
    attachTo: document.body,
    global: { stubs },
  })
  await flushPromises()
  return wrapper
}

const selectedTab = wrapper => wrapper.find('[role="tab"][aria-selected="true"]')
const visiblePanel = wrapper => wrapper.findAll('[role="tabpanel"]').filter(panel => panel.element.style.display !== 'none')

beforeEach(() => {
  state.log.mockClear()
  vi.stubGlobal('useI18n', useHebrew)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  delete (window.navigator as { maxTouchPoints?: number }).maxTouchPoints
  document.body.innerHTML = ''
})

describe('quick access from the phone', () => {
  it('names the section and explains it in a sentence', async () => {
    const wrapper = await mountSection()

    expect(wrapper.get('h2').text()).toBe(translateHe('forms.share.home_screen.title'))
    expect(wrapper.text()).toContain(translateHe('forms.share.home_screen.description'))
    expect(wrapper.attributes('aria-labelledby')).toBe(wrapper.get('h2').attributes('id'))
  })

  describe('on a computer', () => {
    it('shows a QR code for the link as shared, and no "open" button', async () => {
      const wrapper = await mountSection()

      expect(wrapper.find('[data-testid="home-screen-qr"]').exists()).toBe(true)
      expect(wrapper.find('[data-testid="home-screen-open-form"]').exists()).toBe(false)
      expect(wrapper.get('[data-testid="home-screen-qr"]').text()).toContain(translateHe('forms.share.home_screen.qr_caption'))
    })

    it('starts the steps with scanning the code', async () => {
      const wrapper = await mountSection()
      const first = visiblePanel(wrapper)[0].find('li')

      expect(first.find('[data-keypath]').attributes('data-keypath')).toBe('forms.share.home_screen.step_scan')
      expect(first.text()).toContain('Safari')
    })

    it('opens on the iPhone steps', async () => {
      const wrapper = await mountSection()

      expect(selectedTab(wrapper).attributes('data-testid')).toBe('home-screen-tab-ios')
    })
  })

  describe('on a phone', () => {
    it('offers to open the form instead of a QR code', async () => {
      const wrapper = await mountSection(UA.iphone)
      const open = wrapper.get('[data-testid="home-screen-open-form"]')

      expect(wrapper.find('[data-testid="home-screen-qr"]').exists()).toBe(false)
      expect(open.attributes('href')).toBe(shareUrl)
      expect(open.attributes('target')).toBe('_blank')
      expect(open.text()).toContain(translateHe('forms.opens_in_new_tab'))
    })

    it('opens on the steps for the phone in hand', async () => {
      expect(selectedTab(await mountSection(UA.iphone)).attributes('data-testid')).toBe('home-screen-tab-ios')
      expect(selectedTab(await mountSection(UA.android)).attributes('data-testid')).toBe('home-screen-tab-android')
    })

    it('starts the steps with opening the form in the right browser', async () => {
      const wrapper = await mountSection(UA.android)
      const first = visiblePanel(wrapper)[0].find('li')

      expect(first.find('[data-keypath]').attributes('data-keypath')).toBe('forms.share.home_screen.step_open')
      expect(first.text()).toContain('Chrome')
    })

    it('does not count picking the tab for the reader as a choice they made', async () => {
      await mountSection(UA.android)

      expect(state.log).not.toHaveBeenCalled()
    })
  })

  describe('the platform tabs', () => {
    it('is a labelled tab list with one panel per phone', async () => {
      const wrapper = await mountSection()
      const tablist = wrapper.get('[role="tablist"]')
      const tabs = wrapper.findAll('[role="tab"]')

      expect(tablist.attributes('aria-label')).toBe(translateHe('forms.share.home_screen.platforms_label'))
      expect(tabs.map(tab => tab.text())).toEqual([
        translateHe('forms.share.home_screen.platform_ios'),
        translateHe('forms.share.home_screen.platform_android'),
      ])
      tabs.forEach((tab) => {
        const panel = wrapper.get(`#${tab.attributes('aria-controls')}`)
        expect(panel.attributes('role')).toBe('tabpanel')
        expect(panel.attributes('aria-labelledby')).toBe(tab.attributes('id'))
      })
      expect(visiblePanel(wrapper)).toHaveLength(1)
    })

    it('keeps one tab in the tab order', async () => {
      const wrapper = await mountSection()

      expect(wrapper.findAll('[role="tab"]').map(tab => tab.attributes('tabindex'))).toEqual(['0', '-1'])
    })

    it('moves with the arrow keys in reading order, right to left', async () => {
      const wrapper = await mountSection()
      const tablist = wrapper.get('[role="tablist"]')

      await tablist.trigger('keydown', { key: 'ArrowLeft' })
      await nextTick()
      expect(selectedTab(wrapper).attributes('data-testid')).toBe('home-screen-tab-android')
      expect(document.activeElement).toBe(selectedTab(wrapper).element)

      await tablist.trigger('keydown', { key: 'Home' })
      await nextTick()
      expect(selectedTab(wrapper).attributes('data-testid')).toBe('home-screen-tab-ios')
    })

    it('shows the Android menu names and gives the ⋮ glyph a spoken name', async () => {
      const wrapper = await mountSection()
      await wrapper.get('[data-testid="home-screen-tab-android"]').trigger('click')
      const panel = visiblePanel(wrapper)[0]

      expect(panel.findAll('li')).toHaveLength(4)
      expect(panel.text()).toContain('התקנה ויצירת קיצור דרך')
      expect(panel.text()).toContain(translateHe('forms.share.home_screen.menu_label'))
      expect(panel.find('[data-icon="i-lucide-ellipsis-vertical"]').exists()).toBe(true)
      expect(state.log).toHaveBeenCalledWith('form_home_screen_click', {
        form_id: 123, form_slug: 'field-report', action: 'platform_tab', platform: 'android',
      })
    })

    it('shows the iPhone menu names', async () => {
      const wrapper = await mountSection()
      const panel = visiblePanel(wrapper)[0]

      expect(panel.findAll('li')).toHaveLength(4)
      expect(panel.text()).toContain('הוספה למסך הבית')
      expect(panel.text()).toContain('פתיחה ביישום רשת')
      expect(panel.find('[data-icon="i-lucide-share"]').exists()).toBe(true)
    })
  })

  it('sends the link and the steps to a team member on WhatsApp', async () => {
    const wrapper = await mountSection()
    const link = wrapper.get('[data-testid="home-screen-whatsapp"]')
    const href = link.attributes('href')

    expect(href.startsWith('https://wa.me/?text=')).toBe(true)
    const message = decodeURIComponent(href.split('text=')[1])
    expect(message).toContain(form.title)
    expect(message).toContain(shareUrl)
    expect(message).toContain('הוספה למסך הבית')
    expect(link.attributes('target')).toBe('_blank')

    await link.trigger('click')
    expect(state.log).toHaveBeenCalledWith('form_home_screen_click', expect.objectContaining({ action: 'whatsapp' }))
  })

  it('points to a personal prefilled link for each team member', async () => {
    const wrapper = await mountSection()

    await wrapper.get('[data-testid="home-screen-personal-link"]').trigger('click')

    expect(wrapper.emitted('open-prefill')).toHaveLength(1)
    expect(state.log).toHaveBeenCalledWith('form_home_screen_click', expect.objectContaining({ action: 'prefill_tip' }))
  })

  it('warns that regenerating the link breaks saved icons', async () => {
    const wrapper = await mountSection()

    expect(wrapper.text()).toContain(translateHe('forms.share.home_screen.regenerate_note'))
  })
})
