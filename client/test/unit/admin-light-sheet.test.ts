import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * Every /admin route themes <body> `dark formy-admin-dark`, and that flips the
 * surface and ink tokens onto the console's dark ramp. The cookie-consent
 * sheet, which every page mounts, paints its own white and sets its copy in
 * those ink tokens, so on /admin it came out near-white on white: the consent
 * dialog was unreadable and its buttons blank (enterprise QA, G1).
 *
 * `.formy-light-sheet` takes the light values back for a subtree. These checks
 * read the token file and the banner source, so a token the console flips
 * without its light twin, or a banner that loses the class, fails here rather
 * than on a staff member's screen.
 */
const read = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
const tokens = read('../../css/tokens.css')
const banner = read('../../components/global/CookieConsentBanner.vue')

const ADMIN_DARK = 'body.formy-admin-dark'
const LIGHT_SHEET = 'body.formy-admin-dark .formy-light-sheet'

type Rule = { selectors: string[], declarations: Map<string, string> }

const rules: Rule[] = [...tokens.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map(([, selectorText, body]) => ({
    selectors: selectorText.split(',').map(s => s.trim().replace(/\s+/g, ' ')),
    declarations: new Map(
      body.split(';')
        .map(d => d.trim())
        .filter(Boolean)
        .map((d) => {
          const colon = d.indexOf(':')
          return [d.slice(0, colon).trim(), d.slice(colon + 1).trim()] as [string, string]
        }),
    ),
  }))

const declared = (selector: string, property: string) =>
  rules.find(rule => rule.selectors.includes(selector) && rule.declarations.has(property))
    ?.declarations.get(property)

const consoleFlip = rules.find(rule => rule.selectors.length === 1 && rule.selectors[0] === ADMIN_DARK)
const flippedColors = [...(consoleFlip?.declarations.keys() ?? [])].filter(p => p.startsWith('--color-'))

const template = banner.slice(banner.indexOf('<template>'), banner.lastIndexOf('</template>'))

describe('a light sheet inside the dark admin console keeps the light palette', () => {
  it('reads the console flip it guards', () => {
    expect(consoleFlip, `no \`${ADMIN_DARK}\` rule in css/tokens.css`).toBeDefined()
    expect(flippedColors.length).toBeGreaterThanOrEqual(10)
    expect(consoleFlip?.declarations.get('color-scheme')).toBe('dark')
  })

  // Only --color-* tokens: Nuxt UI's own variables (--ui-*) follow `.dark`, and
  // a light sheet is built without Nuxt UI components for that reason.
  it.each(flippedColors)('takes back the light value of %s', (property) => {
    const light = declared(':root', property)
    expect(light, `${property} has no light value on :root`).toBeDefined()
    expect(declared(LIGHT_SHEET, property), `${property} is flipped for the console but not restored on .formy-light-sheet`).toBe(light)
  })

  it('keeps native controls light as well', () => {
    expect(declared(LIGHT_SHEET, 'color-scheme')).toBe('light')
  })
})

describe('the cookie-consent sheet is a light sheet', () => {
  it('carries formy-light-sheet on its root element', () => {
    const root = /<section\b[^>]*?\sclass="([^"]*)"/.exec(template)
    expect(root, 'the banner root <section> has no static class').not.toBeNull()
    expect(root?.[1].split(/\s+/)).toContain('formy-light-sheet')
  })

  it('is built from plain Tailwind classes, light in every theme', () => {
    expect(template).not.toMatch(/\b(?:admin-)?dark:/)
    const nuxtUi = [...template.matchAll(/<(U[A-Z][A-Za-z]*)\b/g)].map(m => m[1])
    expect(nuxtUi.filter(name => name !== 'UIcon'), 'Nuxt UI components follow `.dark`, not the light sheet').toEqual([])
  })
})
