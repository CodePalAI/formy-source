import { afterEach, describe, expect, it } from 'vitest'
import { defineComponent, h, nextTick, reactive, type PropType } from 'vue'
import { mount, renderToString, type VueWrapper } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import SiteNavMenu from '../../components/global/SiteNavMenu.vue'
import SiteNavSheet from '../../components/global/SiteNavSheet.vue'
import { SITE_NAV_GROUPS, SITE_NAV_LINKS } from '../../data/site-navigation.js'

// The header menu's two halves, mounted for real (plan item #11): the desktop
// disclosure buttons (SiteNavMenu) and the narrow-screen sheet (SiteNavSheet).
// jsdom applies no media queries, so which half shows at which width is the
// responsive classes' job, checked here as classes; what each half renders,
// says to assistive technology and does with the keyboard is checked here as
// behaviour.

const route = reactive({ path: '/features' })
mockNuxtImport('useRoute', () => () => route)

// A router link that stays on the page: jsdom implements no navigation, and
// the menus' own click handlers still run.
const LinkStub = defineComponent({
  name: 'NuxtLink',
  inheritAttrs: false,
  props: { to: { type: [String, Object] as PropType<string | Record<string, unknown>>, required: true } },
  setup: (props, { slots, attrs }) => () => h('a', {
    ...attrs,
    href: typeof props.to === 'string' ? props.to : `/${String(props.to.name)}`,
    onClick: (event: Event) => {
      event.preventDefault()
      ;(attrs.onClick as ((event: Event) => void) | undefined)?.(event)
    },
  }, slots.default?.()),
})
const global = { stubs: { NuxtLink: LinkStub } }

const parse = (html: string) => new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
const hrefs = (root: ParentNode) => [...root.querySelectorAll('a')].map((anchor) => anchor.getAttribute('href'))

const mounted: VueWrapper[] = []
const attach = <T extends VueWrapper>(wrapper: T) => {
  mounted.push(wrapper)
  return wrapper
}
const key = (name: string) => window.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }))
const pointerDownOn = (target: EventTarget) => target.dispatchEvent(new Event('pointerdown', { bubbles: true }))

afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount())
  route.path = '/features'
  document.body.innerHTML = ''
})

describe('the desktop menu (SiteNavMenu)', () => {
  it('preserves start alignment by default and lets edge-positioned callers align inward', async () => {
    for (const panelAlign of [undefined, 'end']) {
      const body = parse(await renderToString(SiteNavMenu, {
        global, props: panelAlign ? { panelAlign } : {},
      }))
      for (const group of SITE_NAV_GROUPS) {
        const panel = body.getElementById(`site-nav-${group.id}-panel`)!
        expect(panel.classList.contains(panelAlign === 'end' ? 'end-0' : 'start-0')).toBe(true)
        expect(panel.classList.contains(panelAlign === 'end' ? 'start-0' : 'end-0')).toBe(false)
      }
    }
  })

  it('server-renders every link, closed, as a disclosure per group', async () => {
    const body = parse(await renderToString(SiteNavMenu, { global }))
    expect(hrefs(body)).toEqual(SITE_NAV_LINKS.map((link) => link.to))
    for (const group of SITE_NAV_GROUPS) {
      const button = body.querySelector(`#site-nav-${group.id}-button`)!
      const panel = body.getElementById(button.getAttribute('aria-controls')!)!
      expect(button.tagName).toBe('BUTTON')
      expect(button.getAttribute('type')).toBe('button')
      expect(button.getAttribute('aria-expanded')).toBe('false')
      expect(button.hasAttribute('aria-haspopup')).toBe(false)
      expect(button.textContent?.trim()).toBe(group.title)
      expect(panel.getAttribute('style')).toContain('display:none')
      expect(panel.querySelector('ul')?.getAttribute('aria-labelledby')).toBe(button.id)
      expect([...panel.querySelectorAll('a')].map((anchor) => anchor.textContent?.replace(/\s+/g, ' ').trim()))
        .toEqual(group.links.map((link) => `${link.label} ${link.description}`))
    }
    // No ARIA menu roles: these are links to pages, not application commands.
    expect(body.querySelector('[role="menu"], [role="menuitem"], [role="menubar"]')).toBeNull()
  })

  it('opens one panel at a time and closes it from its button', async () => {
    const wrapper = attach(mount(SiteNavMenu, { global, attachTo: document.body }))
    const button = (id: string) => wrapper.get(`#site-nav-${id}-button`)
    const panel = (id: string) => wrapper.get(`#site-nav-${id}-panel`)

    await button('product').trigger('click')
    expect(button('product').attributes('aria-expanded')).toBe('true')
    expect(panel('product').isVisible()).toBe(true)

    await button('resources').trigger('click')
    expect(button('product').attributes('aria-expanded')).toBe('false')
    expect(panel('product').isVisible()).toBe(false)
    expect(panel('resources').isVisible()).toBe(true)

    await button('resources').trigger('click')
    expect(panel('resources').isVisible()).toBe(false)
  })

  it('closes on Escape and gives focus back to the button', async () => {
    const wrapper = attach(mount(SiteNavMenu, { global, attachTo: document.body }))
    const button = wrapper.get('#site-nav-resources-button')
    await button.trigger('click')
    const link = wrapper.get('#site-nav-resources-panel a').element as HTMLAnchorElement
    link.focus()
    key('Escape')
    await nextTick()
    expect(button.attributes('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(button.element)
  })

  it('closes when focus or a click leaves it, after a link is followed, and on a new route', async () => {
    const outside = document.createElement('button')
    document.body.appendChild(outside)
    const wrapper = attach(mount(SiteNavMenu, { global, attachTo: document.body }))
    const button = wrapper.get('#site-nav-product-button')
    const isOpen = () => button.attributes('aria-expanded') === 'true'

    await button.trigger('click')
    await wrapper.get('#site-nav-product-panel li').trigger('focusout', { relatedTarget: outside })
    expect(isOpen()).toBe(false)

    await button.trigger('click')
    await wrapper.get('#site-nav-product-panel li').trigger('focusout', { relatedTarget: wrapper.get('#site-nav-product-panel a').element })
    expect(isOpen()).toBe(true)
    pointerDownOn(outside)
    await nextTick()
    expect(isOpen()).toBe(false)

    await button.trigger('click')
    await wrapper.get('#site-nav-product-panel a').trigger('click')
    expect(isOpen()).toBe(false)

    await button.trigger('click')
    route.path = '/help'
    await nextTick()
    expect(isOpen()).toBe(false)
  })

  it('closes when an item the caller slotted in is pressed, though it is inside the list', async () => {
    // Safari gives a clicked button no focus, so no focusout follows; the home
    // page's "#pricing" link changes no route either.
    const wrapper = attach(mount(SiteNavMenu, {
      global,
      attachTo: document.body,
      slots: { default: () => h('li', [h('a', { id: 'slotted', href: '#pricing' }, 'מחירים')]) },
    }))
    const button = wrapper.get('#site-nav-product-button')
    await button.trigger('click')
    pointerDownOn(wrapper.get('#site-nav-product-panel').element)
    await nextTick()
    expect(button.attributes('aria-expanded')).toBe('true')
    pointerDownOn(wrapper.get('#slotted').element)
    await nextTick()
    expect(button.attributes('aria-expanded')).toBe('false')

    // Pressing another group's button closes this one; its click opens that one.
    await button.trigger('click')
    const other = wrapper.get('#site-nav-solutions-button')
    pointerDownOn(other.element)
    await other.trigger('click')
    expect(button.attributes('aria-expanded')).toBe('false')
    expect(other.attributes('aria-expanded')).toBe('true')
  })

  it('takes the caller\'s list layout and appends the caller\'s own items', async () => {
    const html = await renderToString(SiteNavMenu, {
      global,
      props: { listClass: 'hidden items-center gap-6 lg:flex', idPrefix: 'lp-nav' },
      slots: { default: () => h('li', [h('a', { href: '#pricing' }, 'מחירים')]) },
    })
    const list = parse(html).querySelector('ul')!
    expect(list.getAttribute('class')).toBe('hidden items-center gap-6 lg:flex')
    expect(list.querySelector('#lp-nav-product-button')).not.toBeNull()
    expect(hrefs(list).at(-1)).toBe('#pricing')
  })
})

describe('the narrow-screen sheet (SiteNavSheet)', () => {
  it('server-renders every group behind one closed button', async () => {
    const body = parse(await renderToString(SiteNavSheet, {
      global,
      props: { extraLinks: [{ href: '#pricing', label: 'מחירים' }, { to: { name: 'login' }, label: 'התחברות' }] },
    }))
    const button = body.querySelector('button')!
    const panel = body.getElementById(button.getAttribute('aria-controls')!)!
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(button.querySelector('.sr-only')?.textContent).toBe('תפריט')
    expect(panel.getAttribute('style')).toContain('display:none')
    expect(hrefs(panel)).toEqual([...SITE_NAV_LINKS.map((link) => link.to), '#pricing', '/login'])
    for (const group of SITE_NAV_GROUPS) {
      const heading = body.getElementById(`site-nav-sheet-${group.id}-heading`)!
      expect(heading.textContent?.trim()).toBe(group.title)
      expect(body.querySelector(`ul[aria-labelledby="${heading.id}"]`)?.querySelectorAll('a')).toHaveLength(group.links.length)
    }
    // Touch targets of at least 44px for every link a thumb has to hit.
    for (const anchor of panel.querySelectorAll('a')) expect(anchor.getAttribute('class')).toContain('min-h-11')
  })

  it('shows its label when asked to, as the Navbar row does', async () => {
    const body = parse(await renderToString(SiteNavSheet, { global, props: { showLabel: true } }))
    const label = [...body.querySelectorAll('button span')].find((span) => span.textContent === 'תפריט')!
    expect(label.classList.contains('sr-only')).toBe(false)
  })

  it('opens and closes from its button, on Escape, after a link and on a new route', async () => {
    const wrapper = attach(mount(SiteNavSheet, { global, attachTo: document.body }))
    const button = wrapper.get('button')
    const panel = wrapper.get('#site-nav-sheet-panel')

    await button.trigger('click')
    expect(button.attributes('aria-expanded')).toBe('true')
    expect(panel.isVisible()).toBe(true)

    ;(wrapper.get('#site-nav-sheet-panel a').element as HTMLAnchorElement).focus()
    key('Escape')
    await nextTick()
    expect(panel.isVisible()).toBe(false)
    expect(document.activeElement).toBe(button.element)

    await button.trigger('click')
    await wrapper.get('#site-nav-sheet-panel a').trigger('click')
    expect(panel.isVisible()).toBe(false)

    await button.trigger('click')
    route.path = '/guides'
    await nextTick()
    expect(panel.isVisible()).toBe(false)
  })

  it('closes when a click or focus leaves it, not when the click lands inside', async () => {
    const outside = document.createElement('a')
    outside.href = '#elsewhere'
    document.body.appendChild(outside)
    const wrapper = attach(mount(SiteNavSheet, { global, attachTo: document.body }))
    const button = wrapper.get('button')
    const isOpen = () => button.attributes('aria-expanded') === 'true'

    await button.trigger('click')
    pointerDownOn(wrapper.get('#site-nav-sheet-panel').element)
    await nextTick()
    expect(isOpen()).toBe(true)
    pointerDownOn(outside)
    await nextTick()
    expect(isOpen()).toBe(false)

    await button.trigger('click')
    await button.trigger('focusout', { relatedTarget: outside })
    expect(isOpen()).toBe(false)
  })
})
