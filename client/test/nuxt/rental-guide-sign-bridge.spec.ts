import { describe, expect, it, vi, beforeEach } from 'vitest'
import { defineComponent, h, type PropType } from 'vue'
import { mount, renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'

import RentalExtensionQuickStart from '../../components/tools/RentalExtensionQuickStart.vue'
import RentalExtensionSignBridge from '../../components/tools/RentalExtensionSignBridge.vue'
import {
  RENTAL_EXTENSION_PDF_PATH,
  RENTAL_EXTENSION_WORD_PATH,
} from '../../data/seo/rental-extension-appendix.js'

const state = vi.hoisted(() => ({ journey: vi.fn(), cta: vi.fn() }))
mockNuxtImport('useJourneyAnalytics', () => () => ({ record: state.journey }))
mockNuxtImport('useJourneyCta', () => (_target: unknown, details: unknown) => state.cta(details))

type LinkTarget = string | { path: string, state?: Record<string, string> }
const links: LinkTarget[] = []
const LinkStub = defineComponent({
  name: 'NuxtLink',
  props: { to: { type: [String, Object] as PropType<LinkTarget>, required: true } },
  setup: (props, { slots, attrs }) => () => {
    links.push(props.to)
    const path = typeof props.to === 'string' ? props.to : props.to.path
    return h('a', { ...attrs, href: path }, slots.default?.())
  },
})
const global = { stubs: { NuxtLink: LinkStub, UIcon: true } }

beforeEach(() => {
  links.length = 0
  state.journey.mockReset()
  state.cta.mockReset()
})

describe('rental guide first-screen quick start', () => {
  it('server-renders both blank downloads as plain download links', async () => {
    const html = await renderToString(RentalExtensionQuickStart, { global })
    expect(html).toContain(`href="${RENTAL_EXTENSION_WORD_PATH}"`)
    expect(html).toContain(`href="${RENTAL_EXTENSION_PDF_PATH}"`)
    expect(html.match(/ download="[^"]+"/g)).toHaveLength(2)
    expect(html).toContain('href="#rental-extension-appendix"')
    expect(html).toContain('<h2')
  })

  it('offers the digital path beside the downloads, says it needs an account, and carries the ref out of the URL', () => {
    const wrapper = mount(RentalExtensionQuickStart, { global })
    const sign = wrapper.get('[data-testid="rental-quick-start-sign"]')
    expect(sign.attributes('href')).toBe('/templates/rental-extension-addendum-form-template')
    expect(sign.text()).toContain('מלאו וחתמו דיגיטלית — שני הצדדים מהנייד')
    expect(sign.text()).toContain('דורש הרשמה ל-Formy')
    expect(links).toContainEqual({
      path: '/templates/rental-extension-addendum-form-template',
      state: { ref: 'blog_rental_guide_sign' },
    })
    expect(state.cta).toHaveBeenCalledWith({ tool_id: 'rental_extension', workflow_id: 'rental_paperwork', placement: 'hero' })
  })

  it('records each download with its format and the hero placement', async () => {
    const wrapper = mount(RentalExtensionQuickStart, { global })
    // jsdom cannot follow a download link; stop the default before it tries.
    wrapper.element.addEventListener('click', (event: Event) => event.preventDefault())
    await wrapper.get('[data-testid="rental-quick-start-word"]').trigger('click')
    await wrapper.get('[data-testid="rental-quick-start-pdf"]').trigger('click')
    expect(state.journey.mock.calls).toEqual([
      ['tool_download_requested', { placement: 'hero', output_format: 'word' }],
      ['tool_download_requested', { placement: 'hero', output_format: 'pdf_blank' }],
    ])
  })
})

describe('rental guide sign bridge after the generator', () => {
  it('explains the three-step flow and sends one CTA with its own ref', () => {
    const wrapper = mount(RentalExtensionSignBridge, { global })
    expect(wrapper.get('h2').text()).toBe('חותמים על הנספח בלי להדפיס ולסרוק')
    expect(wrapper.findAll('ol > li')).toHaveLength(3)
    expect(wrapper.text()).toContain('שלב של השוכר בפעולת חתימה')
    expect(wrapper.findAll('a')).toHaveLength(1)
    expect(links).toContainEqual({
      path: '/templates/rental-extension-addendum-form-template',
      state: { ref: 'blog_rental_guide_sign_after_tool' },
    })
    expect(wrapper.text()).toContain('ההורדות בעמוד הזה נשארות בלי הרשמה')
    expect(state.cta).toHaveBeenCalledWith({ tool_id: 'rental_extension', workflow_id: 'rental_paperwork', placement: 'tool_next_step' })
  })
})
