// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref, Suspense, type Component } from 'vue'
import { renderToString } from '@vue/test-utils'
import { createMemoryHistory, createRouter, RouterLink } from 'vue-router'
import { mockComponent, mockNuxtImport } from '@nuxt/test-utils/runtime'
import TemplatePage from '../../pages/templates/[slug].vue'

/*
 * The "built with" chips on a template page (SEO + GEO plan item #10): server
 * rendered, read from the form definition the page previews, linked to live
 * capability pages, and silent about what production has switched off.
 */

const template = ref(makeTemplate('synthetic-built-with', []))

function makeTemplate(slug: string, properties: object[], extra: Record<string, unknown> = {}) {
  return {
    slug, name: 'תבנית בדיקה', short_description: 'תיאור', description: '<h2 id="about">על התבנית</h2><p>גוף.</p>',
    creator_id: 99, questions: [], related_templates: [], industries: [], types: [], fill_cta_url: null,
    structure: { title: 'טופס', language: 'he', layout_rtl: true, properties },
    ...extra,
  }
}

const questions = (count: number) => Array.from({ length: count }, (_, index) => ({ id: `q${index}`, type: 'text', name: `שאלה ${index}` }))

mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: ref(null) }) }))
mockNuxtImport('useCurrentActor', () => () => ({ isLocalActorMode: { value: false } }))
mockNuxtImport('useInternalNavigationRef', () => () => ref(null))
mockNuxtImport('useTemplates', () => () => ({
  detail: () => ({
    data: template, isFetching: ref(false), refetch: vi.fn(), suspense: () => Promise.resolve(),
  }),
  list: () => ({ data: ref([]) }),
}))
mockNuxtImport('useAppDirection', () => () => ({ direction: ref('rtl'), isRtl: ref(true) }))
mockNuxtImport('useRuntimeConfig', () => () => ({
  app: { cdnURL: '' },
  public: { appName: 'Formy', appUrl: 'https://formy.example' },
}))
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('useHead', () => () => {})

vi.mock('~/composables/data/useTemplateRequestState', () => ({
  useTemplateRequestState: () => ({ unavailable: ref(false) }),
}))
vi.mock('~/lib/forms/public-page.js', () => ({
  useDarkMode: () => ref(false), handleDarkMode: vi.fn(),
}))
vi.mock('~/components/app/Breadcrumb.vue', () => ({
  default: { template: '<div><slot name="left" /><slot name="right" /></div>' },
}))
vi.mock('~/components/global/TrackClick.vue', () => ({
  default: { template: '<div><slot /></div>' },
}))
vi.mock('~/components/open/forms/OpenCompleteForm.vue', () => ({
  default: { template: '<div data-form-preview />' },
}))
vi.mock('~/components/open/forms/components/templates/FormTemplateModal.vue', () => ({
  default: { template: '<div data-template-modal />' },
}))
vi.mock('~/components/pages/templates/TemplateTags.vue', () => ({
  default: { template: '<span />' },
}))
vi.mock('~/components/landing/LandingContact.vue', () => ({
  default: { template: '<div data-contact />' },
}))
mockComponent('NuxtLink', async () => (await import('vue-router')).RouterLink)
mockComponent('SiteFooter', { template: '<div />' })
mockComponent('LandingIcon', { template: '<span />' })

const components = {
  UButton: defineComponent({
    props: ['to', 'href', 'label'],
    setup: (props, { slots }) => () => props.to
      ? h(RouterLink, { to: props.to }, () => [props.label, slots.default?.()])
      : h(props.href ? 'a' : 'button', { href: props.href }, [props.label, slots.default?.()]),
  }),
  UIcon: defineComponent({ render: () => h('span') }),
}

async function render(component: Component = TemplatePage) {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/templates/:slug', name: 'template', component: { render: () => null } },
      { path: '/forms/create', name: 'forms-create', component: { render: () => null } },
      { path: '/forms/create/guest', name: 'forms-create-guest', component: { render: () => null } },
      { path: '/register', name: 'register', component: { render: () => null } },
      { path: '/templates', name: 'templates', component: { render: () => null } },
      { path: '/:pathMatch(.*)*', component: { render: () => null } },
    ],
  })
  await router.push(`/templates/${template.value.slug}`)
  const root = defineComponent({ render: () => h(Suspense, null, { default: () => h(component) }) })
  const html = await renderToString(root, {
    global: { plugins: [router], mocks: { $t: (key: string) => key }, components },
  })
  return new DOMParser().parseFromString(html, 'text/html')
}

const chipsOf = (page: Document) => [...page.querySelectorAll('[data-testid="template-capabilities"] li')]
  .map(item => ({ text: item.textContent?.replace(/\s+/g, ' ').trim(), href: item.querySelector('a')?.getAttribute('href') || null }))

describe('a template page says what its form is built with', () => {
  beforeEach(() => {
    useState('featureFlags').value = { computed_fields: true, payments: { enabled: false } }
  })

  it('renders the chips on the server, each linked to its live capability page', async () => {
    template.value = makeTemplate('synthetic-built-with', [
      { id: 'name', type: 'text', name: 'שם' },
      { id: 'sign', type: 'signature', name: 'חתימת הלקוח' },
      { id: 'photo', type: 'files', name: 'צילום' },
      { id: 'total', type: 'computed', name: 'סה״כ' },
      { id: 'pay', type: 'payment', name: 'תשלום' },
    ])
    const page = await render()
    const section = page.querySelector('[data-testid="template-capabilities"]')
    expect(section?.querySelector('h2')?.textContent?.trim()).toBe('מה כבר בנוי בטופס')
    expect(chipsOf(page)).toEqual([
      { text: 'שדה חתימה', href: '/features/digital-signature' },
      { text: 'שדה מחושב', href: '/features/calculated-fields' },
      { text: 'העלאת קבצים · לייט ומעלה', href: '/features/file-upload' },
    ])
    expect(section?.textContent).not.toContain('תשלום')
    expect(page.querySelector('[data-testid="template-question-cap"]')).toBeNull()
  })

  it('says when Free cannot publish the form as it is', async () => {
    template.value = makeTemplate('synthetic-long-form', questions(31))
    const page = await render()
    expect(chipsOf(page)).toEqual([])
    expect(page.querySelector('[data-testid="template-question-cap"]')?.textContent?.replace(/\s+/g, ' ').trim())
      .toBe('בטופס הזה 31 שאלות. במסלול החינמי אפשר לפרסם טופס עם עד 30 שאלות, ולכן כדי לפרסם אותו כמו שהוא צריך מסלול בתשלום (לייט ומעלה), או להסיר ממנו שאלות.')
  })

  it('shows nothing for a plain form, for a form it cannot read, and on Form 101', async () => {
    template.value = makeTemplate('synthetic-plain', [{ id: 'name', type: 'text', name: 'שם' }])
    expect((await render()).querySelector('[data-testid="template-capabilities"]')).toBeNull()
    template.value = makeTemplate('synthetic-unread', [{ name: 'חתימה' }])
    expect((await render()).querySelector('[data-testid="template-capabilities"]')).toBeNull()
    template.value = makeTemplate('form-101', [{ id: 'files', type: 'files', name: 'צירוף מסמכים' }], { creator_id: null })
    expect((await render()).querySelector('[data-testid="template-capabilities"]')).toBeNull()
  })
})
