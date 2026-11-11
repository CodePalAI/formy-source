import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  AWAITING_COLOR_SCHEME_CLASS,
  TRANSPARENT_CANVAS_CLASS,
  publicFormCanvasScript,
} from '../../lib/forms/public-page.js'

const read = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8')

const publicFormPage = read('../../pages/forms/[slug]/index.vue')
const appCss = read('../../css/app.css')

/**
 * Runs the inline script the way a browser does at the top of <body>, against
 * stand-ins for the only globals it touches.
 */
function runCanvasScript (script: string, {
  prefersDark = false,
  framed = false,
  matchMediaThrows = false,
}: { prefersDark?: boolean, framed?: boolean, matchMediaThrows?: boolean } = {}) {
  const classes = new Set<string>()
  const body = {
    classList: { add: (...names: string[]) => names.forEach(name => classes.add(name)) },
    style: { colorScheme: '' },
  }
  const location = {}
  const window = { location, parent: { location: framed ? {} : location }, frameElement: null }
  const queries: string[] = []
  const matchMedia = (query: string) => {
    if (matchMediaThrows) throw new Error('matchMedia is unavailable')
    queries.push(query)
    return { matches: prefersDark }
  }
  new Function('document', 'window', 'matchMedia', script)({ body }, window, matchMedia)
  return { classes: [...classes], colorScheme: body.style.colorScheme, queries }
}

/**
 * The public form page is the one surface Formy's customers send to their own
 * customers, and most forms follow the respondent's device (`dark_mode:
 * 'auto'`), which the server cannot see. Those pages used to ship concealed —
 * first `display: none` and later `visibility: hidden` with a CSS failsafe —
 * until the app had booted and themed them. Either way most respondents waited
 * for the whole app before they saw a form, and a failed bundle could leave the
 * page blank.
 *
 * Nothing conceals the page now. A few bytes of inline script at the top of
 * <body> settle the theme before the first paint, and the app takes over at
 * hydration. These tests hold both halves.
 */
describe('public form page: first paint', () => {
  it('never conceals the document', () => {
    expect(publicFormPage).not.toMatch(/^\s*hidden:/m)
    expect(publicFormPage).not.toMatch(/\[AWAITING_COLOR_SCHEME_CLASS\]\s*:/)
    expect(appCss).not.toContain(`html.${AWAITING_COLOR_SCHEME_CLASS}`)
    expect(appCss).not.toMatch(/(^|\n)\s*html[^{]*\{[^}]*visibility\s*:\s*hidden/)
  })

  it('still clears the classes older HTML was concealed with', () => {
    expect(publicFormPage).toMatch(/classList\.remove\('hidden', AWAITING_COLOR_SCHEME_CLASS\)/)
  })

  it('themes a form that follows the device before the first paint', () => {
    const script = publicFormCanvasScript({ followsDevice: true })!

    const dark = runCanvasScript(script, { prefersDark: true })
    expect(dark.queries).toEqual(['(prefers-color-scheme: dark)'])
    expect(dark.classes).toEqual(['dark'])
    // Date pickers and scrollbars are painted from `color-scheme`, not classes.
    expect(dark.colorScheme).toBe('dark')

    const light = runCanvasScript(script, { prefersDark: false })
    expect(light.classes).toEqual([])
    expect(light.colorScheme).toBe('')
  })

  it('makes a transparent form see-through before the first paint, but only in a frame', () => {
    const script = publicFormCanvasScript({ transparent: true })!

    expect(runCanvasScript(script, { framed: true }).classes).toEqual([TRANSPARENT_CANVAS_CLASS])
    expect(runCanvasScript(script, { framed: false }).classes).toEqual([])
    // Transparency alone never asks about the device's scheme.
    expect(runCanvasScript(script, { framed: true }).queries).toEqual([])
  })

  it('never lets one failing step stop the page or the next step', () => {
    const script = publicFormCanvasScript({ followsDevice: true, transparent: true })!

    expect(() => runCanvasScript(script, { matchMediaThrows: true, framed: true })).not.toThrow()
    expect(runCanvasScript(script, { matchMediaThrows: true, framed: true }).classes).toEqual([TRANSPARENT_CANVAS_CLASS])
  })

  it('ships nothing when there is nothing to settle', () => {
    expect(publicFormCanvasScript({})).toBeNull()
    expect(publicFormCanvasScript()).toBeNull()
  })

  it('cannot end the inline <script> it is shipped in', () => {
    const script = publicFormCanvasScript({ followsDevice: true, transparent: true })!

    expect(script).not.toMatch(/<\/script/i)
    expect(script).not.toContain('<!--')
  })
})
