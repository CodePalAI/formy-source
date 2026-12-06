// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { translateEn, translateHe } from '../support/i18n'
// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import FormMadeWithInvite from '../../components/open/forms/FormMadeWithInvite.vue'

const locale = vi.hoisted(() => ({ current: 'he' as 'he' | 'en' }))

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string) => (locale.current === 'he' ? translateHe(key) : translateEn(key)) }),
}))

const mountInvite = (lang: 'he' | 'en' = 'he') => {
  locale.current = lang
  return mount(FormMadeWithInvite, {
    props: { form: { id: 77, slug: 'school-registration-ab12', no_branding: false } },
    global: { stubs: { UIcon: { template: '<i />' } } },
  })
}

describe('the thank-you invitation', () => {
  it('links to the respondent landing page, tagged as the thank-you placement and the form', () => {
    const href = mountInvite().find('[data-testid="formy-made-with-invite-link"]').attributes('href')!
    const url = new URL(href)

    expect(url.pathname).toBe('/made-with-formy')
    expect(url.searchParams.get('ref')).toBe('badge_thank_you')
    expect(url.searchParams.get('utm_content')).toBe('powered_by_thank_you')
    expect(url.searchParams.get('utm_campaign')).toBe('form_77')
  })

  it('is a labelled complementary region, so a screen reader can name or skip it', () => {
    const wrapper = mountInvite()
    const aside = wrapper.find('aside')
    const title = wrapper.find(`#${aside.attributes('aria-labelledby')}`)

    expect(title.exists()).toBe(true)
    expect(title.text()).toBe(translateHe('forms.branding.invite_title'))
  })

  it('says it opens a new tab, and does not hand over the opener', () => {
    const link = mountInvite().find('a')

    expect(link.attributes('target')).toBe('_blank')
    expect(link.attributes('rel')).toContain('noopener')
    expect(link.text()).toContain(translateHe('forms.opens_in_new_tab'))
  })

  it('gives the link a 44px target and keeps the logo silent', () => {
    const wrapper = mountInvite()

    expect(wrapper.find('a').classes()).toContain('min-h-11')
    expect(wrapper.find('img').attributes('alt')).toBe('')
  })

  it.each(['he', 'en'] as const)('speaks the respondent language (%s) without promising "free"', (lang) => {
    const text = mountInvite(lang).text()
    const translate = lang === 'he' ? translateHe : translateEn

    expect(text).toContain(translate('forms.branding.invite_title'))
    expect(text).toContain(translate('forms.branding.create_your_own'))
    // docs/competitive/positioning-and-claims.md §4: no "free to start" slogans.
    expect(text).not.toMatch(/חינם|free/i)
  })
})
