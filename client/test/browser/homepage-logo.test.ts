import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compile } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import he from '../../i18n/lang/he.json'
import { SITE_NAV_GROUPS } from '../../data/site-navigation.js'

const clientRoot = resolve(__dirname, '../..')
let browser: Browser
let html: string

beforeAll(async () => {
  const filename = resolve(clientRoot, 'pages/index.vue')
  const { descriptor } = parse(readFileSync(filename, 'utf8'), { filename })
  const header = descriptor.template?.content.match(/<header\b[\s\S]*?<\/header>/)?.[0]
  if (!header) throw new Error('The homepage header template is missing')

  // Use the actual header and CSS, with only app state and child boundaries doubled.
  const render = new Function('Vue', compile(header, {
    mode: 'function', prefixIdentifiers: true,
  }).code)(Vue)
  const app = Vue.createSSRApp({
    render,
    setup: () => ({
      headerScrolled: false,
      appName: 'Formy',
      navSheetExtraLinks: [],
      secondaryCta: { to: { name: 'login' }, label: he.app.navbar.login },
      primaryCta: { to: { name: 'register' }, label: he.app.navbar.create_form },
    }),
  })
  app.component('NuxtLink', Vue.defineComponent({
    props: ['to'],
    setup: (props, { slots }) => () => Vue.h('a', {
      href: typeof props.to === 'string' ? props.to : props.to.name === 'index' ? '/' : `/${props.to.name}`,
    }, slots.default?.()),
  }))
  app.component('LandingIcon', Vue.defineComponent({
    props: ['name', 'strokeWidth'],
    setup: () => () => Vue.h('svg', { 'aria-hidden': 'true' }),
  }))
  // The site menu's two halves, closed, as they lay out in the bar: the group
  // buttons (from `lg`) and the "תפריט" button (below it). Their panels are
  // display:none until opened, so they take no room here.
  app.component('SiteNavMenu', Vue.defineComponent({
    props: ['listClass', 'triggerClass', 'idPrefix'],
    setup: (props, { slots }) => () => Vue.h('ul', { class: props.listClass }, [
      ...SITE_NAV_GROUPS.map(group => Vue.h('li', { class: 'relative' }, [
        Vue.h('button', { type: 'button', class: props.triggerClass }, [group.title, Vue.h('svg', { class: 'h-3 w-3', 'aria-hidden': 'true' })]),
      ])),
      slots.default?.(),
    ]),
  }))
  app.component('SiteNavSheet', Vue.defineComponent({
    props: ['idPrefix', 'extraLinks'],
    setup: () => () => Vue.h('div', [
      Vue.h('button', { type: 'button', class: 'inline-flex h-10 min-w-10 items-center justify-center gap-1.5 rounded-full border border-ink-200 bg-white px-2.5' }, [
        Vue.h('svg', { class: 'h-5 w-5 shrink-0', 'aria-hidden': 'true' }),
        Vue.h('span', { class: 'sr-only' }, 'תפריט'),
      ]),
    ]),
  }))
  const warnings: string[] = []
  app.config.warnHandler = message => warnings.push(message)
  const markup = await renderToString(app)
  expect(warnings).toEqual([])

  const cssPath = resolve(clientRoot, 'css/app.css')
  const { css } = await postcss([tailwind({ base: clientRoot })]).process(
    readFileSync(cssPath, 'utf8'), { from: cssPath },
  )
  html = `<!doctype html><html dir="rtl" lang="he"><head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <base href="http://formy.test/">
    <style>${css}\n${descriptor.styles.map(style => style.content).join('\n')}</style>
    </head><body><div class="lp-root">${markup}</div></body></html>`
  browser = await chromium.launch()
})

afterAll(async () => {
  await browser?.close()
})

describe('homepage header logo', () => {
  it.each([320, 390, 639, 640, 767, 768, 804, 1023, 1024, 1280, 1440])(
    'keeps the icon intact and shows the full name only on desktop at %ipx',
    async (width) => {
      const page = await browser.newPage({ viewport: { width, height: 200 } })
      try {
        await page.route('**/*', (route) => {
          const { pathname } = new URL(route.request().url())
          if (pathname.startsWith('/fonts/') || pathname === '/img/logo-96.png') {
            return route.fulfill({ body: readFileSync(resolve(clientRoot, `public${pathname}`)) })
          }
          return route.abort()
        })
        await page.setContent(html, { waitUntil: 'load' })
        await page.evaluate(() => document.fonts.ready)

        const logo = page.locator('header > div > a').first()
        const wordmark = logo.locator(':scope > span').last()
        expect(await logo.getAttribute('aria-label')).toBe('Formy')
        expect(await logo.getAttribute('href')).toBe('/')
        expect(await wordmark.textContent()).toContain('Formy')
        expect(await wordmark.isVisible()).toBe(width >= 1024)

        const dimensions = await logo.evaluate((element) => {
          const icon = element.querySelector('img')!
          const rect = element.getBoundingClientRect()
          return {
            left: rect.left,
            right: rect.right,
            width: rect.width,
            clipped: element.scrollWidth > element.clientWidth,
            iconWidth: icon.getBoundingClientRect().width,
            iconLoaded: icon.naturalWidth > 0,
          }
        })
        expect(dimensions.iconLoaded).toBe(true)
        expect(dimensions.iconWidth).toBe(16)
        expect(dimensions.left).toBeGreaterThanOrEqual(0)
        expect(dimensions.right).toBeLessThanOrEqual(width)
        expect(dimensions.clipped).toBe(false)
        if (width < 1024) expect(dimensions.width).toBe(28)
        else {
          expect(dimensions.width).toBeGreaterThan(28)
          expect(await wordmark.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(false)
        }
      } finally {
        await page.close()
      }
    },
  )
})
