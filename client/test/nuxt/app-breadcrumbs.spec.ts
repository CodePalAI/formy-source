// @vitest-environment nuxt
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import AppBreadcrumbs from '~/components/dashboard/AppBreadcrumbs.vue'

/**
 * Behavioural contract for the dashboard breadcrumb trail.
 *
 * The interesting cases are all about not lying to the reader: the current page
 * must not be a link back to itself, a one-item trail must not render at all,
 * and the phone-sized fallback must point at something that actually exists.
 */

const { currentPath } = vi.hoisted(() => ({ currentPath: { value: '/home' } }))

/**
 * A stand-in for the app's route table. `resolve` throws on an unknown name,
 * exactly as vue-router does, so the component's guard is exercised against the
 * failure mode it has to survive.
 */
const routeTable: Record<string, (params: Record<string, string>) => string> = {
  home: () => '/home',
  'forms-slug-show-submissions': (params) => `/forms/${params.slug}/show/submissions`,
  'forms-slug-show-summary': (params) => `/forms/${params.slug}/show/summary`,
}

mockNuxtImport('useRoute', () => () => ({ path: currentPath.value, query: {} }))
mockNuxtImport('useRouter', () => () => ({
  resolve: (to: { name?: string, params?: Record<string, string> }) => {
    const build = to?.name ? routeTable[to.name] : undefined
    if (!build) throw new Error(`No match for ${JSON.stringify(to)}`)
    return { path: build(to.params ?? {}) }
  },
}))

const trail = [
  { label: 'הטפסים שלי', to: { name: 'home' }, icon: 'i-heroicons-home' },
  { label: 'ניהול הטופס ״טופס יצירת קשר״', to: { name: 'forms-slug-show-submissions', params: { slug: 'contact' } } },
  { label: 'תגובות' },
]

const mountTrail = (items: unknown[], props: Record<string, unknown> = {}) =>
  mount(AppBreadcrumbs, {
    props: { items, ...props },
    global: {
      mocks: {
        $t: (key: string, values: Record<string, string> = {}) =>
          key === 'breadcrumbs.back_to' ? `חזרה ל${values.label}` : key,
      },
      stubs: {
        NuxtLink: { props: ['to'], template: '<a :data-to="JSON.stringify(to)"><slot /></a>' },
        UIcon: { props: ['name'], template: '<i :data-icon="name" />' },
      },
    },
  })

beforeEach(() => {
  currentPath.value = '/forms/contact/show/summary'
})

describe('AppBreadcrumbs', () => {
  it('renders every crumb in order', () => {
    const wrapper = mountTrail(trail)
    const labels = wrapper.findAll('[data-testid="app-breadcrumbs-trail"] li').map((li) => li.text())

    expect(labels).toHaveLength(3)
    expect(labels[0]).toContain('הטפסים שלי')
    expect(labels[1]).toContain('טופס יצירת קשר')
    expect(labels[2]).toContain('תגובות')
  })

  it('links the ancestors and marks the current page instead of linking it', () => {
    const wrapper = mountTrail(trail)
    const links = wrapper.findAll('[data-testid="app-breadcrumbs-trail"] a')

    expect(links).toHaveLength(2)
    expect(wrapper.find('[aria-current="page"]').text()).toContain('תגובות')
  })

  it('never links the last crumb even when the caller passes a route for it', () => {
    // Callers build crumbs from shared helpers that always carry a `to`; the
    // component, not the caller, decides which one is "here".
    const wrapper = mountTrail([...trail.slice(0, 2), { label: 'תגובות', to: { name: 'forms-slug-show-submissions' } }])

    expect(wrapper.findAll('[data-testid="app-breadcrumbs-trail"] a')).toHaveLength(2)
    expect(wrapper.find('[aria-current="page"]').exists()).toBe(true)
  })

  it('does not link an ancestor that resolves to the page already open', () => {
    // The complaint this guards: on the responses tab the form crumb targeted
    // `/forms/{slug}/show/submissions` — the open page — so it rendered as a
    // link, invited a click, and did nothing. Only the dashboard stays a link.
    currentPath.value = '/forms/contact/show/submissions'
    const wrapper = mountTrail(trail)
    const links = wrapper.findAll('[data-testid="app-breadcrumbs-trail"] a')

    expect(links).toHaveLength(1)
    expect(links[0].text()).toContain('הטפסים שלי')
    expect(wrapper.find('[data-testid="app-breadcrumbs-trail"]').text()).toContain('טופס יצירת קשר')
  })

  it('ignores query state when deciding whether a crumb is the open page', () => {
    // A filtered or paginated responses table is the same screen, so the crumb
    // for it is still not somewhere to navigate to.
    currentPath.value = '/forms/contact/show/submissions'
    const wrapper = mountTrail([
      ...trail.slice(0, 2),
      { label: 'תגובות', to: { name: 'forms-slug-show-submissions', params: { slug: 'contact' } } },
    ])

    expect(wrapper.findAll('[data-testid="app-breadcrumbs-trail"] a')).toHaveLength(1)
  })

  it('keeps linking a crumb whose route cannot be resolved at all', () => {
    const wrapper = mountTrail([
      trail[0],
      { label: 'מסך אחר', to: { name: 'route-that-does-not-exist' } },
      { label: 'תגובות' },
    ])

    expect(wrapper.findAll('[data-testid="app-breadcrumbs-trail"] a')).toHaveLength(2)
  })

  it('renders nothing when the trail is only the root', () => {
    expect(mountTrail([trail[0]]).find('[data-testid="app-breadcrumbs"]').exists()).toBe(false)
    expect(mountTrail([]).find('[data-testid="app-breadcrumbs"]').exists()).toBe(false)
  })

  it('offers phones a single named link to the parent rather than the whole trail', () => {
    const mobile = mountTrail(trail).find('[data-testid="app-breadcrumbs-mobile"]')

    expect(mobile.exists()).toBe(true)
    expect(mobile.text()).toContain('חזרה ל')
    expect(mobile.text()).toContain('טופס יצירת קשר')
    expect(mobile.attributes('class')).toContain('sm:hidden')
  })

  it('skips a structural crumb with no route when picking the phone target', () => {
    const wrapper = mountTrail([trail[0], { label: 'קבוצה' }, { label: 'תגובות' }])
    const mobile = wrapper.find('[data-testid="app-breadcrumbs-mobile"]')

    // "הטפסים שלי" after the Hebrew "ל" drops its article.
    expect(mobile.text()).toContain('חזרה לטפסים שלי')
  })

  it('skips a self-referential crumb when picking the phone target', () => {
    // On a phone this link is the only way out of the screen; pointing it at
    // the screen itself would strand the reader.
    currentPath.value = '/forms/contact/show/submissions'
    const mobile = mountTrail(trail).find('[data-testid="app-breadcrumbs-mobile"]')

    expect(mobile.text()).toContain('חזרה לטפסים שלי')
  })

  it('keeps an ה that belongs to the name itself', () => {
    const mobile = mountTrail([{ label: 'הגדרות', to: { name: 'home' } }, { label: 'פרופיל' }]).find('[data-testid="app-breadcrumbs-mobile"]')

    expect(mobile.text()).toContain('חזרה להגדרות')
  })

  it('names the trail for screen readers', () => {
    expect(mountTrail(trail).find('nav').attributes('aria-label')).toBe('breadcrumbs.aria_label')
  })
})
