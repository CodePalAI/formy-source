// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { defineComponent, nextTick } from 'vue'
import { createI18n } from 'vue-i18n'
import { localizeTemplateForLocale } from '../support/template-content.js'
import TemplatePageFooter from '../../components/pages/templates/TemplatePageFooter.vue'
import TemplateDemoSuccess from '../../components/pages/templates/TemplateDemoSuccess.vue'
import routeSource from '../../pages/templates/[slug].vue?raw'
import he from '../../i18n/lang/he.json'
import { FormMode } from '../../lib/forms/FormModeStrategy.js'

const state = vi.hoisted(() => ({
  user: { value: null as null | { id: number } },
  navigationRef: { value: null as string | null },
}))

mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: state.user }) }))
mockNuxtImport('useInternalNavigationRef', () => () => state.navigationRef)
mockNuxtImport('useRuntimeConfig', () => () => ({ public: { appName: 'Formy' } }))

const options = {
  stubs: {
    NuxtLink: { props: ['to'], template: '<a :data-to="JSON.stringify(to)"><slot /></a>' },
    LandingContact: {
      props: ['ctaWithRef'],
      template: '<a data-contact :data-to="JSON.stringify(ctaWithRef(\'home_contact_cta\'))" />',
    },
    SiteFooter: true,
    LandingIcon: true,
  },
}

beforeEach(() => {
  state.user.value = null
  state.navigationRef.value = null
})
afterEach(() => vi.restoreAllMocks())

describe('Form 101 employer routing', () => {
  it.each(['form-101', 'price-quote-form-template'])('renders actual preview/clone gates and download controls for %s', (slug) => {
    const sections = routeSource.match(/<section\b[\s\S]*?<\/section>/g) || []
    const preview = sections.find(section => section.includes('ref="templatePreviewParent"'))
    const clone = sections.find(section => section.includes('templates_page.how_it_works'))
    const heroDownload = routeSource.match(/<TrackClick\s+name="template_download_button_clicked_hero"[\s\S]*?<\/TrackClick>/)?.[0]
    if (!preview || !clone || !heroDownload) throw new Error('Missing actual route controls')
    const createTarget = { name: 'register', query: { template: slug } }
    const localized = localizeTemplateForLocale({ slug, name: slug }, 'he')
    const host = defineComponent({
      components: { TemplateDemoSuccess },
      template: `<div>${heroDownload}${preview}${clone}</div>`,
      setup: () => ({
        isForm101Template: slug === 'form-101',
        isClientMounted: true,
        hasHebrewTemplateStructure: true,
        isDownloadPrimaryTemplate: Boolean(localized.download_url),
        templateOnlineService: null,
        form: localized.structure,
        previewFormKey: slug,
        darkMode: false,
        FormMode,
        templateFillCtaTo: localized.fill_cta_url || createTarget,
        templateFillCtaHref: undefined,
        templateFillCtaTarget: undefined,
        templateFillCtaLabel: localized.fill_cta_label || 'Use template',
        isExternalTemplateFillCta: false,
        templateDownloadUrl: localized.download_url,
        templateDownloadLabel: localized.download_label,
        createFormWithTemplateUrl: createTarget,
        localizedTemplate: localized,
        freeSubmissionLimit: 8,
      }),
    })
    const wrapper = mount(host, {
      global: {
        plugins: [createI18n({ legacy: false, locale: 'he', messages: { he } })],
        stubs: {
          UIcon: true, LandingIcon: true,
          TrackClick: { template: '<span><slot /></span>' },
          NuxtLink: options.stubs.NuxtLink,
          OpenCompleteForm: {
            template: '<div data-preview><slot name="after-submit" :restart="restart" /></div>',
            setup: () => ({ restart: vi.fn() }),
          },
          UButton: { props: ['to', 'href', 'label'], template: '<a :href="href" :data-to="JSON.stringify(to)">{{ label }}</a>' },
        },
      },
    })
    expect(wrapper.find('[data-preview]').exists()).toBe(slug !== 'form-101')
    expect(wrapper.text().includes(he.templates_page.step1_link)).toBe(slug !== 'form-101')
    if (slug === 'form-101') {
      expect(wrapper.findComponent(TemplateDemoSuccess).exists()).toBe(false)
      expect(wrapper.findAll('a[data-to]')).toHaveLength(0)
      expect(wrapper.get('a[href]').attributes('href')).toBe(localized.download_url)
      expect(wrapper.get('a[href]').text()).toContain('חינם')
    } else {
      expect(wrapper.text()).toContain('כלום לא נשלח')
      expect(wrapper.findComponent(TemplateDemoSuccess).props('useTemplateTo')).toEqual(createTarget)
      expect(wrapper.findAll('a[data-to]').map(link => JSON.parse(link.attributes('data-to')))).toContainEqual(createTarget)
    }
    wrapper.unmount()
  })

  it.each([false, true])('keeps footer and contact out of tax-template signup when authenticated=%s', (authenticated) => {
    state.user.value = authenticated ? { id: 101 } : null
    state.navigationRef.value = 'compare_google_forms'
    const wrapper = mount(TemplatePageFooter, { props: { templateSlug: 'form-101' }, global: options })
    expect(wrapper.text()).toContain('ללא חתימה')
    expect(wrapper.text()).toContain('בלי מסמכי מס')
    const links = wrapper.findAll('a[data-to]').map(link => JSON.parse(link.attributes('data-to')))
    expect(links).toContain('/templates/industries/human_resources_forms')
    expect(links).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ query: expect.objectContaining({ template: 'form-101' }) }),
    ]))
    expect(JSON.parse(wrapper.get('[data-contact]').attributes('data-to'))).toEqual({
      path: '/templates/industries/human_resources_forms', query: {}, state: { ref: 'home_contact_cta' },
    })
    wrapper.unmount()
  })

  it.each([false, true])('preserves non101 template selection and allowlisted ref when authenticated=%s', async (authenticated) => {
    state.user.value = authenticated ? { id: 102 } : null
    state.navigationRef.value = 'compare_google_forms'
    const wrapper = mount(TemplatePageFooter, { props: { templateSlug: 'price-quote-form-template' }, global: options })
    await nextTick()
    const expected = {
      // Signed out, a template opens in the guest editor; the account comes at publish.
      name: authenticated ? 'forms-create' : 'forms-create-guest',
      query: { template: 'price-quote-form-template', ref: 'compare_google_forms' },
    }
    expect(JSON.parse(wrapper.get('[data-contact]').attributes('data-to'))).toEqual(expected)
    expect(wrapper.findAll('a[data-to]').map(link => JSON.parse(link.attributes('data-to')))).toContainEqual(expected)
    wrapper.unmount()
  })

  it.each([false, true])('carries the Form 101 packet ref into the packet template signup when authenticated=%s', async (authenticated) => {
    state.user.value = authenticated ? { id: 103 } : null
    state.navigationRef.value = 'templates_form101_season'
    const wrapper = mount(TemplatePageFooter, { props: { templateSlug: 'employment-agreement-form-template' }, global: options })
    await nextTick()
    const expected = {
      // Signed out, a template opens in the guest editor; the account comes at publish.
      name: authenticated ? 'forms-create' : 'forms-create-guest',
      query: { template: 'employment-agreement-form-template', ref: 'templates_form101_season' },
    }
    expect(JSON.parse(wrapper.get('[data-contact]').attributes('data-to'))).toEqual(expected)
    expect(wrapper.findAll('a[data-to]').map(link => JSON.parse(link.attributes('data-to')))).toContainEqual(expected)
    wrapper.unmount()
  })

  it('localizes the real editorial CTA without claiming a canonical onboarding fixture', () => {
    const localized = localizeTemplateForLocale({
      slug: 'form-101', name: 'Form 101', fill_cta_url: '/register?template=form-101',
    }, 'he')
    expect(localized.fill_cta_url).toBe('/templates/industries/human_resources_forms')
    expect(localized.fill_cta_label).toContain('בנפרד מטופס 101')
    expect(localized.download_url).toContain('www.gov.il/BlobFolder/service/itc101/')
    expect(localized.download_label).toContain('חינם')
    expect(localized.description).toContain('ללא הרשמה')
  })
})
