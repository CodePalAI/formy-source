import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import FormBrandingFooter from '../../components/pages/forms/show/FormBrandingFooter.vue'

/**
 * This footer is on the bottom of every public form Formy customers send out,
 * so it is the most-rendered component in the product and the one place a
 * respondent can reach the privacy policy or report abuse.
 *
 * Two of its three links used to be 15-16px tall. That is under the 24px
 * minimum in WCAG 2.5.8, and it matters most exactly where the row wraps — on
 * a narrow phone the wrapped links sat about 21px apart centre-to-centre,
 * inside the spacing exception, so a thumb could not reliably separate
 * "privacy policy" from "report abusive content".
 */

const stubs = {
  // `$t` is provided by the app's i18n plugin, which these unit mounts do not
  // install; returning the key keeps assertions about *structure* honest.
}

const mountFooter = (props = {}) =>
  mount(FormBrandingFooter, {
    props: { form: { slug: 'my-form' }, ...props },
    global: {
      stubs,
      mocks: { $t: (key: string) => key },
      provide: {},
    },
  })

describe('FormBrandingFooter', () => {
  it('gives every link a target a thumb can hit', () => {
    const wrapper = mountFooter()

    const links = wrapper.findAll('a')
    expect(links.length).toBe(3)

    for (const link of links) {
      expect(link.classes()).toContain('min-h-6')
      expect(link.classes()).toContain('inline-flex')
      expect(link.classes()).toContain('items-center')
    }
  })

  /**
   * The logo sits inside the marketing link, whose text already says "Formy".
   * A non-empty alt made the link announce the word twice.
   */
  it('does not let the logo repeat the link text', () => {
    const wrapper = mountFooter()

    const logo = wrapper.find('img')
    expect(logo.exists()).toBe(true)
    expect(logo.attributes('alt')).toBe('')
  })

  it('opens every outbound link without handing over the opener', () => {
    const wrapper = mountFooter()

    for (const link of wrapper.findAll('a')) {
      expect(link.attributes('target')).toBe('_blank')
      expect(link.attributes('rel')).toBe('noopener noreferrer')
    }
  })

  /**
   * Paid plans can remove Formy's attribution. They cannot remove the privacy
   * policy or the abuse-report route: those are the respondent's, not the
   * form owner's.
   */
  it('keeps the safety links when branding is turned off', () => {
    const wrapper = mountFooter({ showMarketing: false })

    const links = wrapper.findAll('a')
    expect(links).toHaveLength(2)
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.html()).toContain('forms.branding.privacy_policy')
    expect(wrapper.html()).toContain('forms.branding.report_content')
  })

  it('sends the credit to the respondent landing page, tagged with the placement and the form', () => {
    const wrapper = mountFooter({ form: { id: 31, slug: 'my-form' } })

    const url = new URL(wrapper.findAll('a')[0].attributes('href')!)
    expect(url.pathname).toBe('/made-with-formy')
    expect(url.searchParams.get('ref')).toBe('badge_footer')
    expect(url.searchParams.get('utm_source')).toBe('form')
    expect(url.searchParams.get('utm_content')).toBe('powered_by_footer')
    expect(url.searchParams.get('utm_campaign')).toBe('form_31')
  })

  it('attributes an abuse report to the form being viewed', () => {
    const wrapper = mountFooter({ form: { slug: 'contract-signing' } })

    const report = wrapper.findAll('a').at(-1)
    expect(report?.attributes('href')).toContain('form=contract-signing')
  })

  /**
   * The separators are decoration. Announced, they read as stray punctuation
   * between two link names.
   */
  it('hides the decorative separators from assistive technology', () => {
    const wrapper = mountFooter()

    const separators = wrapper.findAll('span').filter(s => ['·', '|'].includes(s.text().trim()))
    expect(separators.length).toBeGreaterThan(0)
    for (const separator of separators) {
      expect(separator.attributes('aria-hidden')).toBe('true')
    }
  })

  /**
   * A separator is a standalone flex child in a wrapping row. On a phone the
   * row wraps, and whichever separator ends up at the break is left hanging at
   * the end of the line with nothing after it — punctuation floating in space
   * on the last screen a respondent sees. The row's `gap` already separates
   * the links, so every `|` is dropped below `sm`.
   *
   * This is guarded because the bug shipped exactly once already: the first
   * separator carried `hidden sm:inline` and the second, which is the one that
   * actually wraps, did not.
   */
  it('drops every bar separator on narrow screens so none can dangle at a wrap', () => {
    const wrapper = mountFooter()

    const bars = wrapper.findAll('span').filter(s => s.text().trim() === '|')
    expect(bars.length).toBeGreaterThan(0)
    for (const bar of bars) {
      const classes = bar.classes()
      expect(classes).toContain('hidden')
      expect(classes).toContain('sm:inline')
    }
  })
})
