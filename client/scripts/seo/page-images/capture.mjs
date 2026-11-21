// Captures a template's own form as a phone shows it, from the live page
// (docs/seo/images/README.md, "Templates"). Node only; needs Playwright.
import { readFileSync } from 'node:fs'
import { templateRenderHash } from '../../../lib/seo/template-page-images.js'

const DEMO_NOTE = JSON.parse(readFileSync(new URL('../../../i18n/lang/he.json', import.meta.url), 'utf8')).templates_page.preview_demo_submit_note

export const PHONE = Object.freeze({ width: 390, height: 844, deviceScaleFactor: 2 })

// The site's own scripts that measure or report; a capture is not a visit.
const BLOCKED_HOSTS = [
  'googletagmanager.com',
  'google-analytics.com',
  'analytics.google.com',
  'doubleclick.net',
  'facebook.net',
  'facebook.com',
  'clarity.ms',
  'hotjar.com',
  'posthog.com',
  'sentry.io',
  'crisp.chat',
  'intercom.io',
  'tiktok.com',
  'linkedin.com',
  'licdn.com',
]

// A visitor who declined optional cookies: no consent banner over the form.
const DECLINED_CONSENT = encodeURIComponent(JSON.stringify({ version: 1, analytics: false, marketing: false, updated_at: null }))

export async function newPhoneContext(browser, { baseUrl }) {
  const context = await browser.newContext({
    viewport: { width: PHONE.width, height: PHONE.height },
    deviceScaleFactor: PHONE.deviceScaleFactor,
    isMobile: true,
    hasTouch: true,
    locale: 'he-IL',
    timezoneId: 'Asia/Jerusalem',
    colorScheme: 'light',
    reducedMotion: 'reduce',
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 FormyPageImages/1',
  })
  await context.addCookies([{ name: 'formy_cookie_consent', value: DECLINED_CONSENT, url: baseUrl }])
  await context.route('**/*', (route) => {
    const { hostname } = new URL(route.request().url())
    if (BLOCKED_HOSTS.some(host => hostname === host || hostname.endsWith(`.${host}`))) return route.abort()
    return route.continue()
  })
  return context
}

// devalue's flat array, as Nuxt writes it into __NUXT_DATA__; Nuxt's reactive
// wrappers (Ref, Reactive, ShallowReactive...) are read as their values.
const SPECIAL = { '-1': undefined, '-2': undefined, '-3': Number.NaN, '-4': Infinity, '-5': -Infinity, '-6': -0 }

export function unflattenPayload(values) {
  const cache = new Map()
  const hydrate = (index) => {
    if (index < 0) return SPECIAL[String(index)]
    if (cache.has(index)) return cache.get(index)
    const value = values[index]
    if (!value || typeof value !== 'object') {
      cache.set(index, value)
      return value
    }
    if (Array.isArray(value)) {
      if (typeof value[0] === 'string') {
        const [type, ...args] = value
        if (type === 'Date') return cache.set(index, new Date(args[0])).get(index)
        if (type === 'Set') {
          const set = new Set()
          cache.set(index, set)
          for (const item of args) set.add(hydrate(item))
          return set
        }
        if (type === 'Map') {
          const map = new Map()
          cache.set(index, map)
          for (let i = 0; i < args.length; i += 2) map.set(hydrate(args[i]), hydrate(args[i + 1]))
          return map
        }
        if (type === 'null') {
          const object = Object.create(null)
          cache.set(index, object)
          for (let i = 0; i < args.length; i += 2) object[args[i]] = hydrate(args[i + 1])
          return object
        }
        if (type === 'RegExp') return cache.set(index, new RegExp(args[0], args[1])).get(index)
        if (type === 'BigInt') return cache.set(index, BigInt(args[0])).get(index)
        return cache.set(index, args.length ? hydrate(args[0]) : undefined).get(index)
      }
      const array = []
      cache.set(index, array)
      value.forEach((item, position) => { array[position] = hydrate(item) })
      return array
    }
    const object = {}
    cache.set(index, object)
    for (const [key, item] of Object.entries(value)) object[key] = hydrate(item)
    return object
  }
  return hydrate(0)
}

export function readNuxtPayload(html) {
  const match = /<script[^>]*id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html)
  if (!match) return null
  return unflattenPayload(JSON.parse(match[1]))
}

const sameKey = (a, b) => Array.isArray(a) && a.length === b.length && a.every((part, index) => part === b[index])

/** The data of the cached query with `queryKey`, wherever the payload keeps it. */
export function findQueryData(payload, queryKey) {
  const seen = new Set()
  const stack = [payload]
  while (stack.length) {
    const node = stack.pop()
    if (!node || typeof node !== 'object' || seen.has(node)) continue
    seen.add(node)
    if (sameKey(node.queryKey, queryKey) && node.state && 'data' in node.state) return node.state.data
    for (const value of Object.values(node)) stack.push(value)
  }
  return null
}

/** The deployed commit the payload reports (featureFlags.version). */
export function findDeployedVersion(payload) {
  const seen = new Set()
  const stack = [payload]
  while (stack.length) {
    const node = stack.pop()
    if (!node || typeof node !== 'object' || seen.has(node)) continue
    seen.add(node)
    if (typeof node.version === 'string' && /^[0-9a-f]{40}$/.test(node.version) && 'self_hosted' in node) return node.version
    for (const value of Object.values(node)) stack.push(value)
  }
  return null
}

// Shows only the template's form, the way its public page lays it out on a
// phone: the preview container fills the screen from the top, nothing of the
// template page around it shows, and no ancestor clips or layers it. The demo
// note is the template page's, not the form's.
const FORM_ONLY_CSS = `
  html, body { background: #fff !important; overflow: hidden !important; }
  body * { visibility: hidden !important; }
  #template-preview-form, #template-preview-form * { visibility: visible !important; }
  *:has(#template-preview-form) {
    transform: none !important;
    filter: none !important;
    backdrop-filter: none !important;
    contain: none !important;
    isolation: auto !important;
    overflow: visible !important;
    will-change: auto !important;
  }
  #template-preview-form {
    position: fixed !important;
    inset: 0 0 auto 0 !important;
    width: 100vw !important;
    min-height: 100vh !important;
    margin: 0 !important;
    z-index: 2147483646 !important;
    background: #fff !important;
    display: flex !important;
    flex-direction: column !important;
    overflow: visible !important;
  }
  [data-template-preview-note] { display: none !important; }
  /* The form's last picture, shown on a phone until the live form paints. */
  [data-testid="template-preview-stand-in"] { display: none !important; }
  *, *::before, *::after { animation: none !important; transition: none !important; caret-color: transparent !important; }
`

/**
 * Runs in the page: the text fields of the whole form, not only its first
 * screen, whose placeholder or value is wider than the box shows, each as its
 * label and the text it cuts. A field that hides part of its own example is a
 * flaw on the page and in the picture, so the capture refuses the template
 * ("Fields that fit a phone" in docs/seo/images/README.md).
 */
export function findCutOffFields() {
  const TEXT_TYPES = new Set(['text', 'email', 'tel', 'url', 'number', 'search', 'password'])
  const root = document.querySelector('#template-preview-form')
  if (!root) return []
  const canvas = document.createElement('canvas').getContext('2d')
  const textWidth = (text, style) => {
    canvas.font = style.font || `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    const spacing = Number.parseFloat(style.letterSpacing) || 0
    return canvas.measureText(text).width + spacing * text.length
  }
  const labelOf = (input) => {
    const label = input.labels?.[0]?.innerText || input.getAttribute('aria-label') || input.name || input.id || ''
    return label.replace(/\s+/g, ' ').replace(/\s*\*$/, '').trim()
  }
  const cut = []
  for (const input of root.querySelectorAll('form input')) {
    if (!TEXT_TYPES.has((input.getAttribute('type') || 'text').toLowerCase())) continue
    if (input.closest('.sr-only')) continue
    const box = input.getBoundingClientRect()
    if (box.width <= 2 || box.height <= 2) continue
    const style = getComputedStyle(input)
    const room = input.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight)
    const text = input.value || input.placeholder || ''
    if (!text) continue
    const placeholderStyle = getComputedStyle(input, '::placeholder')
    const shown = input.value || !placeholderStyle.fontSize ? style : placeholderStyle
    if (input.scrollWidth > input.clientWidth + 1 || textWidth(text, shown) > room + 1) {
      cut.push({ label: labelOf(input), text })
    }
  }
  return cut
}

/**
 * Loads a template page and photographs its form's first screen.
 * Returns the screenshot (`png`, the phone screen at device pixels, and its
 * `height`), the template's `hash`, `name` and `formTitle`, the commit the site
 * runs (`version`), and what the first screen shows: its `title`, its field
 * `labels`, whether the title sits below a field (`titleBelowField`), the
 * share of the screen its intro text fills (`introShare`), its `fieldCount`,
 * and whether the form has several pages (`multiPage`).
 */
export async function captureTemplateForm(context, { baseUrl, path, slug }) {
  const page = await context.newPage()
  try {
    const response = await page.goto(new URL(path, baseUrl).href, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    if (!response || response.status() !== 200) throw new Error(`${path}: HTTP ${response?.status()}`)
    const payload = readNuxtPayload(await response.text())
    if (!payload) throw new Error(`${path}: no Nuxt payload`)
    const template = findQueryData(payload, ['templates', 'slug', slug])
    if (!template?.structure) throw new Error(`${path}: the payload has no template structure`)
    const hash = templateRenderHash(template.structure)
    if (!hash) throw new Error(`${path}: the template has no fields`)

    await page.waitForSelector('#template-preview-form form', { timeout: 45_000 })
    await page.waitForLoadState('networkidle', { timeout: 30_000 }).catch(() => {})
    await page.addStyleTag({ content: FORM_ONLY_CSS })
    await page.evaluate(async (note) => {
      // Pages deployed before the note had its attribute: find it by its words.
      for (const element of document.querySelectorAll('#template-preview-form p')) {
        if ((element.innerText || '').trim() === note) element.style.setProperty('display', 'none', 'important')
      }
      await document.fonts.ready
      await Promise.all([...document.querySelectorAll('#template-preview-form img')].map(image => (
        image.complete ? null : new Promise((resolve) => { image.onload = resolve; image.onerror = resolve })
      )))
      window.scrollTo(0, 0)
      document.activeElement?.blur?.()
    }, DEMO_NOTE)
    await page.waitForTimeout(400)

    const measured = await page.evaluate((maxHeight) => {
      const root = document.querySelector('#template-preview-form')
      const rect = root.getBoundingClientRect()
      const content = root.firstElementChild?.getBoundingClientRect() || rect
      const height = Math.min(maxHeight, Math.ceil(Math.max(content.bottom, 1)))
      // On the screen: not a screen-reader-only element (a multi-page form
      // opens with a hidden "page 1 of 2" heading) and above the fold.
      const visible = (element) => {
        if (element.closest('.sr-only')) return false
        const box = element.getBoundingClientRect()
        return box.width > 2 && box.height > 2 && box.bottom <= height
      }
      const text = element => (element.innerText || '').replace(/\s+/g, ' ').replace(/\s*\*$/, '').trim()
      const top = element => element.getBoundingClientRect().top
      const labelElements = [...root.querySelectorAll('form label')].filter(visible).filter(text)
      const controls = [...root.querySelectorAll('form input:not([type="hidden"]), form select, form textarea, form [role="radiogroup"], form [role="combobox"], form [contenteditable="true"]')]
        .filter(visible)
      const heading = [...root.querySelectorAll('h1, h2')].find(visible)
      const firstField = Math.min(...[...labelElements, ...controls].map(top))
      // The text above the first field, as a share of the screen: an intro
      // that fills a third of it is part of what the screen shows.
      const before = [...root.querySelectorAll('form p, form li')]
        .filter(element => visible(element) && text(element) && !element.closest('label') && element.getBoundingClientRect().bottom <= firstField + 1)
        .map(element => element.getBoundingClientRect())
      const introShare = before.length
        ? (Math.max(...before.map(box => box.bottom)) - Math.min(...before.map(box => box.top))) / height
        : 0
      return {
        height,
        labels: [...new Set(labelElements.map(text))],
        title: heading ? text(heading) : null,
        titleBelowField: Boolean(heading) && Number.isFinite(firstField) && top(heading) > firstField,
        introShare: Math.round(introShare * 100) / 100,
        fieldCount: controls.length,
        // A form of several pages opens with a hidden "עמוד 1 מתוך 2" heading.
        multiPage: [...root.querySelectorAll('.sr-only')].some(element => /עמוד\s*\d+\s*מתוך\s*\d+/.test(element.textContent || '')),
      }
    }, PHONE.height)

    const cutOff = await page.evaluate(findCutOffFields)
    if (cutOff.length) {
      throw new Error(`${path}: ${cutOff.map(field => `the field "${field.label}" cuts off "${field.text}"`).join('; ')}. In data/templates/content/${slug}.json, give it one short example, move an instruction into its help, or make it multi-line; then render again`)
    }

    const png = await page.screenshot({
      type: 'png',
      clip: { x: 0, y: 0, width: PHONE.width, height: measured.height },
      animations: 'disabled',
      caret: 'hide',
    })
    return {
      ...measured,
      png,
      hash,
      name: template.name,
      formTitle: template.structure.title ?? null,
      version: findDeployedVersion(payload),
    }
  } finally {
    await page.close()
  }
}
