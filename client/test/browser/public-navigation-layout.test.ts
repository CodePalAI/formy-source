import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from '@playwright/test'
import { readFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { compile } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import he from '../../i18n/lang/he.json'
import { SITE_NAV_GROUPS } from '../../data/site-navigation.js'

const root = resolve(__dirname, '../..')
const source = (file: string) => readFileSync(resolve(root, file), 'utf8')
const template = (file: string) => parse(source(file)).descriptor.template!.content
const render = (file: string) => new Function('Vue', compile(template(file), {
  mode: 'function', prefixIdentifiers: true,
}).code)(Vue)
const noop = () => {}
let browser: Browser
let css: string
let navbar: string

beforeAll(async () => {
  const cssPath = resolve(root, 'css/app.css')
  css = (await postcss([tailwind({ base: root })]).process(source('css/app.css'), { from: cssPath })).css
  const navSource = source('components/global/Navbar.vue')
  const navClasses = navSource.match(/const navLinkClasses =\s*'([^']+)'/)?.[1]
  if (!navClasses) throw new Error('Navbar link classes not found')
  const menuProps = parse(source('components/global/SiteNavMenu.vue')).descriptor.scriptSetup!.content
  const defaultAlign = menuProps.match(/panelAlign:.*default: '([^']+)'/)?.[1]
  if (!defaultAlign) throw new Error('SiteNavMenu panel alignment default not found')
  const translations: Record<string, string> = {
    'app.name': he.app.name,
    ...Object.fromEntries(Object.entries(he.app.navbar).map(([key, value]) => [`app.navbar.${key}`, value])),
  }
  const app = Vue.createSSRApp({
    render: render('components/global/Navbar.vue'),
    setup: () => ({
      hasNavbar: true, user: null, showPersonalizedNavbar: false,
      navLinkClasses: navClasses, useFeatureFlag: () => true,
      // Without the guest create-form CTA, Resources is closest to the viewport edge.
      isSelfHosted: true, forwardIcon: '',
      showMobilePrimaryNav: true, mobileMenuButtonClasses: 'h-10',
      mobilePrimaryLinks: [], support: { open: noop },
    }),
  })
  app.config.globalProperties.$t = (key: string) => translations[key]
  app.config.globalProperties.$route = { name: 'pricing' }
  app.component('SiteNavMenu', Vue.defineComponent({
    props: { listClass: String, triggerClass: [String, Array], panelAlign: { default: defaultAlign } },
    render: render('components/global/SiteNavMenu.vue'),
    setup: () => ({
      groups: SITE_NAV_GROUPS, openGroup: 'resources', rootRef: null,
      triggerId: (id: string) => `site-nav-${id}-button`,
      panelId: (id: string) => `site-nav-${id}-panel`,
      setTrigger: noop, toggle: noop, close: noop, onGroupFocusOut: noop,
    }),
  }))
  app.component('SiteNavSheet', Vue.defineComponent({
    setup: () => () => Vue.h('button', { class: 'h-10', type: 'button' }, 'תפריט'),
  }))
  app.component('LandingIcon', Vue.defineComponent({
    setup: () => () => Vue.h('svg', { 'aria-hidden': 'true' }),
  }))
  app.component('NuxtLink', Vue.defineComponent({
    props: ['to', 'activeClass'],
    setup: (props, { slots }) => () => Vue.h('a', {
      href: typeof props.to === 'string' ? props.to : `/${props.to.name}`,
    }, slots.default?.()),
  }))
  app.component('TrackClick', Vue.defineComponent({
    props: ['name'], setup: (_props, { slots }) => () => Vue.h('div', slots.default?.()),
  }))
  app.component('UButton', Vue.defineComponent({
    props: ['label', 'to', 'variant', 'color', 'trailingIcon'],
    setup: props => () => Vue.h('a', { href: '/forms/create/guest', class: 'px-2.5 py-1.5 text-sm font-medium' }, props.label),
  }))
  for (const name of ['WorkspaceDropdown', 'WorkspaceIcon', 'UserDropdown']) {
    app.component(name, Vue.defineComponent({ setup: () => () => null }))
  }
  const warnings: string[] = []
  app.config.warnHandler = message => warnings.push(message)
  navbar = await renderToString(app)
  expect(warnings).toEqual([])
  browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHROMIUM_CHANNEL })
})

afterAll(async () => { await browser?.close() })

async function pageAt(width: number, content: string, direction = 'rtl') {
  const page = await browser.newPage({ viewport: { width, height: 900 } })
  await page.route('https://formy.test/**', route => {
    const pathname = new URL(route.request().url()).pathname
    if (pathname.startsWith('/fonts/') || pathname === '/img/logo-96.png') {
      return route.fulfill({ body: readFileSync(resolve(root, `public${pathname}`)) })
    }
    return route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: `<!doctype html><html lang="he" dir="${direction}"><head><meta charset="utf-8"><style>${css}</style></head>
        <body>${navbar}<main>${content}</main></body></html>`,
    })
  })
  await page.goto('https://formy.test/')
  await page.evaluate(() => document.fonts.ready)
  return page
}

async function screenshot(page: Awaited<ReturnType<typeof pageAt>>, name: string) {
  const directory = process.env.PUBLIC_NAV_SCREENSHOTS
  if (!directory) return
  mkdirSync(directory, { recursive: true })
  await page.screenshot({ path: resolve(directory, `${name}.png`) })
}

describe('public navigation layout', () => {
  it.each([
    { width: 1024, direction: 'rtl' }, { width: 1440, direction: 'rtl' },
    { width: 1024, direction: 'ltr' }, { width: 1440, direction: 'ltr' },
  ])('keeps public panels and focus rings on screen at $width px ($direction)', async ({ width, direction }) => {
    const page = await pageAt(width, '<div style="height:2000px"></div>', direction)
    try {
      for (const group of SITE_NAV_GROUPS) {
        const panel = page.locator(`#site-nav-${group.id}-panel`)
        await panel.evaluate(el => { (el as HTMLElement).style.display = '' })
        await panel.locator('a').first().focus()
        await screenshot(page, `${group.id}-${width}-${direction}`)
        const bounds = await panel.boundingBox()
        expect(bounds).not.toBeNull()
        expect(bounds!.x).toBeGreaterThanOrEqual(0)
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width)
        const link = await panel.locator('a').first().boundingBox()
        expect(link!.x - 2).toBeGreaterThanOrEqual(0)
        expect(link!.x + link!.width + 2).toBeLessThanOrEqual(width)
        await panel.evaluate(el => { (el as HTMLElement).style.display = 'none' })
      }
    } finally { await page.close() }
  })

  for (const file of ['accessibility-statement', 'privacy-policy', 'terms-conditions']) {
    it.each([390, 1440])(`keeps every ${file} anchor below the sticky navbar at %ipx`, async width => {
      const markup = template(`pages/${file}.vue`)
      const article = markup.match(/<article\b[^>]*>/)?.[0]
      const targets = [...markup.matchAll(/<(section|h3) id="([^"]+)" class="([^"]+)">/g)]
      expect(article).toBeTruthy()
      expect(targets.length).toBeGreaterThan(0)
      const sections = targets.map(([opening, tag, id]) => {
        const start = markup.indexOf(opening) + opening.length
        const headingEnd = markup.indexOf(tag === 'h3' ? '</h3>' : '</h2>', start)
        const heading = markup.slice(start, headingEnd) + (tag === 'h3' ? '' : '</h2>')
        return `${opening}${heading}</${tag}><div style="height:1000px"></div>`
      }).join('')
      const page = await pageAt(width, `<a href="#${targets[0][2]}">קפיצה לסעיף</a>
        <div style="height:1200px"></div>${article}${sections}</article>`)
      try {
        // Layout fixture uses the real page target tags and shared navbar;
        // menu behavior is covered by site-navigation.spec.ts.
        await page.locator('#site-nav-resources-panel').evaluate(el => { (el as HTMLElement).style.display = 'none' })
        await page.locator('main > a').click()
        await screenshot(page, `${file}-${width}`)
        for (const [, , id] of targets) {
          await page.locator(`[id="${id}"]`).evaluate(el => el.scrollIntoView())
          const bounds = await page.locator(`[id="${id}"]`).boundingBox()
          const nav = await page.locator('#primary-navigation').boundingBox()
          expect(bounds!.y, id).toBeGreaterThanOrEqual(nav!.y + nav!.height)
        }
      } finally { await page.close() }
    })
  }
})
