// A form owner can choose Dark, Light or Auto for the page their respondents
// see. That setting used to do nothing: respondent theming put `dark` on
// `<html>`, and `plugins/force-light.client.ts` — which locks the *admin* shell
// to light — stripped it straight back off through a MutationObserver. Both
// pieces were individually correct and individually tested, so nothing failed;
// the form simply rendered light no matter what the owner picked.
//
// These tests run the real theming code against the real plugin, in one
// document, because the bug only existed in the space between them.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  handleDarkMode,
  disableDarkMode,
  getThemeRoot,
  publicFormCanvasScript,
  TRANSPARENT_CANVAS_CLASS,
} from '~/lib/forms/public-page.js'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (p: string) => readFileSync(resolve(root, p), 'utf8')

const PLUGIN = 'plugins/force-light.client.ts'
const THEMING = 'lib/forms/public-page.js'
const PUBLIC_PAGE = 'pages/forms/[slug]/index.vue'
const APP_SHELL = 'app.vue'
const STYLESHEET = 'css/app.css'

/**
 * Runs the real plugin body. The plugin is `export default defineNuxtPlugin(fn)`
 * and `defineNuxtPlugin` is identity-like for a bare function, so importing it
 * under the Nuxt test environment gives us `fn` itself.
 */
async function runForceLightPlugin (): Promise<() => void> {
  const mod = await import('~/plugins/force-light.client.ts')
  const plugin: any = (mod as any).default
  const setup = typeof plugin === 'function' ? plugin : plugin?.setup
  expect(typeof setup, 'force-light plugin should expose a callable setup').toBe('function')
  setup()
  return () => {}
}

/**
 * The Nuxt test environment has no `matchMedia`. Respondent theming asks it what
 * the device prefers, so every test needs one; `prefersDark` is what the
 * simulated device reports.
 */
function stubMatchMedia (prefersDark: boolean) {
  vi.stubGlobal('matchMedia', () => ({
    matches: prefersDark,
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
}

function resetDocument () {
  document.body.classList.remove('dark')
  document.body.style.colorScheme = ''
  document.documentElement.classList.remove('dark')
}

describe('a form whose owner chose dark', () => {
  beforeEach(() => {
    stubMatchMedia(false)
    resetDocument()
  })
  afterEach(() => {
    disableDarkMode()
    resetDocument()
    vi.unstubAllGlobals()
  })

  it('themes an element the app-shell lock does not police', () => {
    handleDarkMode('dark')

    expect(getThemeRoot()).toBe(document.body)
    expect(document.body.classList.contains('dark')).toBe(true)
  })

  it('never themes <html>, which is the element the lock strips', () => {
    handleDarkMode('dark')

    expect(document.documentElement.classList.contains('dark')).toBe(false)
  })

  it('survives the force-light plugin running in the same document', async () => {
    await runForceLightPlugin()
    handleDarkMode('dark')

    // The plugin's observer is async; give it more than one turn to fire.
    await new Promise((r) => setTimeout(r, 20))

    expect(document.body.classList.contains('dark')).toBe(true)
  })

  it('still lets the plugin keep <html> light while the form is dark', async () => {
    await runForceLightPlugin()
    handleDarkMode('dark')
    document.documentElement.classList.add('dark')

    await new Promise((r) => setTimeout(r, 20))

    expect(document.documentElement.classList.contains('dark')).toBe(false)
    expect(document.body.classList.contains('dark')).toBe(true)
  })

  it('darkens the browser-painted controls too', () => {
    handleDarkMode('dark')

    // Date pickers, select popups and scrollbars are painted by the browser
    // from `color-scheme`, not from any class we can set.
    expect(document.body.style.colorScheme).toBe('dark')
  })
})

describe('a form whose owner chose light or auto', () => {
  beforeEach(() => {
    stubMatchMedia(false)
    resetDocument()
  })
  afterEach(() => {
    disableDarkMode()
    resetDocument()
    vi.unstubAllGlobals()
  })

  it('stays light even on a device that prefers dark', () => {
    stubMatchMedia(true)

    handleDarkMode('light')

    expect(document.body.classList.contains('dark')).toBe(false)
    expect(document.body.style.colorScheme).toBe('')
  })

  it('follows a device that prefers dark when set to auto', () => {
    stubMatchMedia(true)

    handleDarkMode('auto')

    expect(document.body.classList.contains('dark')).toBe(true)
  })

  it('follows a device that prefers light when set to auto', () => {
    stubMatchMedia(false)

    handleDarkMode('auto')

    expect(document.body.classList.contains('dark')).toBe(false)
  })
})

describe('leaving a dark form', () => {
  beforeEach(() => {
    stubMatchMedia(false)
    resetDocument()
  })
  afterEach(resetDocument)

  it('takes the theme back off, so the next page is not dark', () => {
    handleDarkMode('dark')
    expect(document.body.classList.contains('dark')).toBe(true)

    disableDarkMode()

    expect(document.body.classList.contains('dark')).toBe(false)
    expect(document.body.style.colorScheme).toBe('')
  })
})

// Source-level guards. The runtime tests above prove today's behaviour; these
// fail the build if someone re-creates the original bug by pointing respondent
// theming back at the element the lock owns.
describe('the two halves stay on speaking terms', () => {
  it('the lock still polices only <html>', () => {
    const plugin = read(PLUGIN)

    expect(plugin).toContain('document.documentElement')
    expect(
      /observer\.observe\(\s*root\s*,/.test(plugin),
      'the plugin should observe <html> itself, not the whole document',
    ).toBe(true)
    expect(
      /subtree\s*:\s*true/.test(plugin),
      'observing the subtree would let the lock strip a respondent theme off <body>',
    ).toBe(false)
  })

  it('respondent theming does not default to <html>', () => {
    const theming = read(THEMING)
    const themeRoot = theming.match(/export function getThemeRoot[\s\S]*?\n}/)?.[0] ?? ''

    expect(themeRoot, 'getThemeRoot should exist').not.toBe('')
    expect(
      themeRoot.includes('documentElement'),
      'getThemeRoot must not return <html> — force-light strips `dark` off it',
    ).toBe(false)
    expect(themeRoot).toContain('document.body')
  })

  it('the public form page relies on that default', () => {
    const page = read(PUBLIC_PAGE)
    const calls = [...page.matchAll(/handleDarkMode\(([^)]*)\)/g)].map((m) => m[1])

    expect(calls.length, 'expected the page to apply the form theme').toBeGreaterThan(0)

    // If any call site passes its own element, the default above stops being
    // what protects respondents and this suite is testing the wrong thing.
    const withOwnElement = calls.filter((args) => args.includes(','))
    expect(
      withOwnElement,
      'handleDarkMode should be called with only the form setting',
    ).toEqual([])
  })

  it('the app shell has a dark background to match', () => {
    const shell = read(APP_SHELL)
    const appDiv = shell.match(/id="app"[\s\S]{0,160}/)?.[0] ?? ''

    // Without this the page keeps a white background behind a dark form.
    expect(
      /dark:bg-\S+/.test(appDiv),
      'expected #app to carry a dark: background utility',
    ).toBe(true)
  })
  it('the server themes the same element the client does', () => {
    const page = read(PUBLIC_PAGE)
    const htmlAttrs = page.match(/htmlAttrs:\s*\{[\s\S]*?\}/)?.[0] ?? ''
    const bodyClass = page.match(/const getBodyClass[\s\S]*?\n\}\)\)/)?.[0] ?? ''

    // Server-rendering `dark` on <html> meant the first paint was dark and
    // hydration then handed it to the lock to strip — a visible flash.
    expect(htmlAttrs, 'expected the page to set <html> attributes').not.toBe('')
    expect(
      /\bdark\b/.test(htmlAttrs),
      'the server must not put `dark` on <html>; force-light strips it',
    ).toBe(false)
    expect(bodyClass, 'expected a server-rendered body theme').toContain('dark:')
    expect(page).toContain('bodyAttrs')
  })
})

// A form that follows the device is themed by an inline script at the top of
// <body>, before the first paint and long before the app (and the lock) boot.
describe('a form that follows the device, before and after the app boots', () => {
  const runInlineScript = () => new Function(publicFormCanvasScript({ followsDevice: true })!)()

  beforeEach(resetDocument)
  afterEach(() => {
    disableDarkMode()
    resetDocument()
    vi.unstubAllGlobals()
  })

  it('is dark from the first paint on a dark device, and stays dark through the boot', async () => {
    stubMatchMedia(true)

    runInlineScript()
    expect(document.body.classList.contains('dark')).toBe(true)
    expect(document.body.style.colorScheme).toBe('dark')

    await runForceLightPlugin()
    handleDarkMode('auto')
    await new Promise((r) => setTimeout(r, 20))

    expect(document.body.classList.contains('dark')).toBe(true)
    expect(document.body.style.colorScheme).toBe('dark')
    expect(document.documentElement.classList.contains('dark')).toBe(false)
  })

  it('stays light on a light device', () => {
    stubMatchMedia(false)

    runInlineScript()

    expect(document.body.classList.contains('dark')).toBe(false)
    expect(document.body.style.colorScheme).toBe('')
  })
})
// iOS overscroll bounce — is taken from <html>, which respondent theming
// deliberately never touches. css/app.css therefore has to carry it.
describe('the page canvas follows the form', () => {
  const css = read(STYLESHEET)

  it('turns dark when the form is dark, so overscroll is not a light flash', () => {
    expect(
      /html:has\(body\.dark\)[\s\S]{0,80}\{[^}]*background:/.test(css),
      'expected a dark canvas rule keyed off the themed <body>',
    ).toBe(true)
  })

  it('gets out of the way entirely for a transparent embed', () => {
    // `bg-transparent` only clears background-color; the canvas is painted from
    // a `background` shorthand carrying a gradient image, which kept showing
    // through and made the embed look like a light blue block on the host site.
    expect(
      new RegExp(`html:has\\(body\\.${TRANSPARENT_CANVAS_CLASS}\\)[\\s\\S]{0,120}background:\\s*transparent`).test(css),
      'expected the transparent-canvas rule to clear the background shorthand',
    ).toBe(true)
  })

  it('lets transparency win over darkness, not the other way round', () => {
    // Both selectors are `body.<class>` and so tie on specificity; source order
    // decides. A transparent embed of a dark form must stay transparent.
    const darkAt = css.indexOf('html:has(body.dark)')
    const transparentAt = css.indexOf(`html:has(body.${TRANSPARENT_CANVAS_CLASS})`)

    expect(darkAt, 'dark canvas rule missing').toBeGreaterThan(-1)
    expect(transparentAt, 'transparent canvas rule missing').toBeGreaterThan(-1)
    expect(transparentAt).toBeGreaterThan(darkAt)
  })

  it('is marked by the class the code actually applies', () => {
    const theming = read(THEMING)
    const transparentMode = theming.match(/export function handleTransparentMode[\s\S]*?\n}/)?.[0] ?? ''

    // Derived from the exported constant rather than repeated as a literal, so
    // renaming it cannot leave the stylesheet behind.
    expect(transparentMode).toContain('TRANSPARENT_CANVAS_CLASS')
    expect(css).toContain(TRANSPARENT_CANVAS_CLASS)
  })

  it('clears the app shell too, before the app is there to strip it', () => {
    // The inline script marks a framed transparent form before #app exists,
    // and #app's `bg-white` would otherwise paint a white block over the host
    // page until hydration. Unlayered, so it outranks the utility.
    expect(
      new RegExp(`body\\.${TRANSPARENT_CANVAS_CLASS}\\s+#app\\s*\\{[^}]*background-color:\\s*transparent`).test(css),
      'expected #app to be cleared under the transparent canvas class',
    ).toBe(true)
  })
})
