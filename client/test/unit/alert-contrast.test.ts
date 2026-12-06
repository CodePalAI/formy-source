import { describe, expect, it } from 'vitest'
import { globSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tv } from 'tailwind-variants'
import { contrastRatio, relativeLuminance } from '../../lib/forms/readable-text.js'

const CLIENT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

/**
 * Nuxt UI paints a coloured alert's text in the colour's 500 stop over a tenth
 * of the same colour, and dims the description a further tenth: amber and
 * green about 1.9:1 on white, red 3.1:1, the brand blue 3.8:1, and red and blue
 * about 3.6:1 on a dark form's card. Its solid warning button is white on amber
 * 500, about 2.15:1. Owners met these on 72 warning alerts and respondents on
 * every closed, full or paused form.
 *
 * The fix lives once in `app.config.ts`. This guard merges it over Nuxt UI's
 * own theme exactly as the components do (tailwind-variants, then
 * tailwind-merge), reads the colours that come out, and measures every colour
 * and variant, light and dark, over every surface the app puts an alert on.
 * A new colour, a lighter stop, a merge that keeps Nuxt UI's class, or a
 * per-component override cannot quietly bring the pale text back.
 */

type CompoundVariant = { color: string | string[], variant: string | string[], class: string | Record<string, string> }
type Theme = Record<string, unknown>
type Mode = 'light' | 'dark'

const read = (path: string) => readFileSync(resolve(CLIENT, path), 'utf8')

// `app.config.ts` calls Nuxt's auto-imported `defineAppConfig`.
;(globalThis as Record<string, unknown>).defineAppConfig = (config: unknown) => config
const appConfig = (await import('../../app.config.ts')).default as {
  ui: {
    colors: Record<string, string>
    alert: Theme & { compoundVariants: CompoundVariant[] }
    button: Theme & { compoundVariants: CompoundVariant[] }
  }
}

/** Nuxt UI's generated theme for a component, as its package ships it. */
async function nuxtUiTheme(component: string): Promise<Theme> {
  const source = read(`node_modules/@nuxt/ui/.nuxt/ui/${component}.ts`)
    .replace(/ as const/g, '')
    .replace(/ as typeof \w+\[number\]/g, '')
  return (await import(`data:text/javascript,${encodeURIComponent(source)}`)).default
}

const nuxtAlertTheme = await nuxtUiTheme('alert')
const alertSlots = tv({ extend: tv(nuxtAlertTheme), ...appConfig.ui.alert })
const plainAlertSlots = tv(nuxtAlertTheme)
const buttonSlots = tv({ extend: tv(await nuxtUiTheme('button')), ...appConfig.ui.button })
const split = (value: string) => value.split(/\s+/).filter(Boolean)

// --- Colours, as the build resolves them --------------------------------------

function oklchHex(lightness: number, chroma: number, hue: number) {
  const h = (hue * Math.PI) / 180
  const a = chroma * Math.cos(h)
  const b = chroma * Math.sin(h)
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (lightness - 0.0894841775 * a - 1.2914855480 * b) ** 3
  const linear = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  ]
  return '#' + linear
    .map(c => Math.min(1, Math.max(0, c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)))
    .map(c => Math.round(c * 255).toString(16).padStart(2, '0'))
    .join('')
}

const palette = new Map<string, string>([['white', '#ffffff'], ['black', '#000000']])
for (const m of read('node_modules/tailwindcss/theme.css').matchAll(/--color-([a-z]+)-(\d+):\s*oklch\(([\d.]+)%\s+([\d.]+)\s+([\d.]+|none)\)/g)) {
  palette.set(`${m[1]}-${m[2]}`, oklchHex(Number(m[3]) / 100, Number(m[4]), m[5] === 'none' ? 0 : Number(m[5])))
}
// The first declaration in tokens.css is the light theme's.
for (const m of read('css/tokens.css').matchAll(/--color-(brand|accent|ink)-(\d+):\s*(#[0-9a-fA-F]{6})/g)) {
  if (!palette.has(`${m[1]}-${m[2]}`)) palette.set(`${m[1]}-${m[2]}`, m[3])
}
for (const m of read('css/app.css').matchAll(/--color-(notion-dark(?:-light)?):\s*(#[0-9a-fA-F]{6})/g)) {
  palette.set(m[1], m[2])
}

const hex = (name: string) => {
  const value = name.startsWith('#') ? name : palette.get(name)
  if (!value) throw new Error(`no colour for ${name}`)
  return value
}
const channels = (value: string) => [1, 3, 5].map(i => parseInt(hex(value).slice(i, i + 2), 16))
const over = (top: string, alpha: number, below: string) => {
  const [a, b] = [channels(top), channels(below)]
  return '#' + a.map((c, i) => Math.round(c * alpha + b[i] * (1 - alpha)).toString(16).padStart(2, '0')).join('')
}
const ratio = (fg: string, bg: string) => contrastRatio(relativeLuminance(hex(fg)) as number, relativeLuminance(hex(bg)) as number)

// --- What the app paints alerts on ---------------------------------------------

/** White cards, the ink canvas and chips; /admin's neutrals and a dark form's page and card. */
const SURFACES: Record<Mode, string[]> = {
  light: ['white', 'ink-50', 'ink-100'],
  dark: ['neutral-900', 'neutral-950', 'neutral-800', 'notion-dark', 'notion-dark-light'],
}

const SEMANTIC = ['primary', 'secondary', 'success', 'info', 'warning', 'error']

/** The users and email consoles rebind the semantic tokens for their own alerts. */
function consoleTokens(): Record<Mode, Record<string, string>> {
  const css = read('css/user-directory.css')
  const darkAt = css.indexOf('.dark')
  const parse = (block: string) => Object.fromEntries([...block.matchAll(/--ui-(\w+):\s*var\(--color-([a-z]+)-(\d+)\)/g)]
    .map(m => [m[1], `${m[2] === 'primary' ? appConfig.ui.colors.primary : m[2]}-${m[3]}`]))
  return { light: parse(css.slice(0, darkAt)), dark: parse(css.slice(darkAt)) }
}
const CONSOLE = consoleTokens()

/**
 * A Nuxt UI colour utility as the page paints it: a palette stop, a semantic
 * token (its 500 stop in light and 400 in dark, or a console's own binding),
 * or one of Nuxt UI's neutral roles. Null for anything that is not a colour.
 */
function paint(token: string, property: 'text' | 'bg', mode: Mode, inConsole: boolean): string | null {
  if (palette.has(token)) return token
  if (SEMANTIC.includes(token)) return (inConsole && CONSOLE[mode][token]) || `${appConfig.ui.colors[token]}-${mode === 'light' ? 500 : 400}`
  const roles: Record<string, [string, string]> = property === 'text'
    ? { inverted: ['white', 'neutral-900'], highlighted: ['neutral-900', 'white'] }
    : { inverted: ['neutral-900', 'white'], default: ['white', 'neutral-900'], elevated: ['neutral-100', 'neutral-800'], neutral: ['neutral-500', 'neutral-400'] }
  const role = roles[token]
  return role ? role[mode === 'light' ? 0 : 1] : null
}

/** The colour (and opacity) a list of classes paints, `dark:` winning in dark mode. */
function colourOf(classes: string[], property: 'text' | 'bg', mode: Mode, inConsole: boolean) {
  const pattern = new RegExp(`^(dark:)?${property}-([a-z]+(?:-[a-z]+)*(?:-\\d{2,3})?)(?:/(\\d+))?$`)
  let found: { colour: string, alpha: number } | null = null
  let foundDark = false
  for (const name of classes) {
    const match = pattern.exec(name)
    if (!match) continue
    const isDark = Boolean(match[1])
    if (isDark && mode === 'light') continue
    const colour = paint(match[2], property, mode, inConsole)
    if (!colour) continue
    if (foundDark && !isDark) continue
    found = { colour, alpha: match[3] ? Number(match[3]) / 100 : 1 }
    foundDark = isDark
  }
  return found
}

const COLOURS = ['warning', 'error', 'success', 'primary', 'info', 'secondary', 'neutral']
const VARIANTS = ['soft', 'subtle', 'outline', 'solid']

function measure(color: string, variant: string, mode: Mode, surface: string, inConsole: boolean, theme = alertSlots) {
  const slots = theme({ color, variant, title: true }) as Record<string, () => string>
  const root = split(slots.root())
  const description = split(slots.description())
  const fill = colourOf(root, 'bg', mode, inConsole)
  const background = fill ? over(fill.colour, fill.alpha, surface) : surface
  const text = colourOf(root, 'text', mode, inConsole)?.colour
  if (!text) throw new Error(`${color} ${variant} paints no text colour`)
  const icon = colourOf(split(slots.icon()), 'text', mode, inConsole)?.colour ?? text
  const alpha = description.includes('opacity-90') ? 0.9 : 1

  return {
    text: ratio(text, background),
    description: ratio(over(text, alpha, background), background),
    icon: ratio(icon, background),
  }
}

describe('alerts are readable in every colour and variant, light and dark', () => {
  for (const mode of ['light', 'dark'] as const) {
    for (const color of COLOURS) {
      for (const variant of VARIANTS) {
        it(`${color} ${variant} (${mode})`, () => {
          for (const surface of SURFACES[mode]) {
            for (const inConsole of [false, true]) {
              const where = `${surface}${inConsole ? ', in a console' : ''}`
              const { text, description, icon } = measure(color, variant, mode, surface, inConsole)
              expect(text, `title on ${where}`).toBeGreaterThanOrEqual(4.5)
              expect(description, `description on ${where}`).toBeGreaterThanOrEqual(4.5)
              expect(icon, `icon on ${where}`).toBeGreaterThanOrEqual(3)
            }
          }
        })
      }
    }
  }

  it('measures something real: Nuxt UI\'s own warning alert would fail', () => {
    // Without the app's classes the same arithmetic must find the old
    // 1.85:1, or the guard above is measuring nothing.
    const { description } = measure('warning', 'subtle', 'light', 'white', false, plainAlertSlots)
    expect(description).toBeLessThan(2)
  })

  it('gives a solid warning button a fill that white text reads on, and the darkest amber in dark', () => {
    const classes = split((buttonSlots({ color: 'warning', variant: 'solid', size: 'md' }) as Record<string, () => string>).base())

    expect(classes).not.toContain('bg-warning')
    expect(classes).not.toContain('text-inverted')
    for (const mode of ['light', 'dark'] as const) {
      const fill = colourOf(classes, 'bg', mode, false)!.colour
      const text = colourOf(classes, 'text', mode, false)!.colour
      const hover = classes.map(name => new RegExp(`^${mode === 'dark' ? 'dark:' : ''}hover:bg-([a-z]+-\\d+)$`).exec(name)?.[1]).filter(Boolean).pop()!
      expect(ratio(text, fill), `${mode} fill`).toBeGreaterThanOrEqual(4.5)
      expect(ratio(text, hover), `${mode} hover`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('leaves the other solid buttons as Nuxt UI draws them', () => {
    const classes = split((buttonSlots({ color: 'error', variant: 'solid', size: 'md' }) as Record<string, () => string>).base())

    expect(classes).toContain('bg-error')
  })
})

// --- No alert paints its own colours -------------------------------------------

function templateOf(file: string) {
  const source = read(file)
  const end = source.lastIndexOf('</template>')
  return end === -1 ? '' : source.slice(0, end)
}

/** The attribute text of every opening `<Tag …>`, quotes respected. */
function openingTags(source: string, tag: string) {
  const tags: string[] = []
  let from = 0
  for (;;) {
    const start = source.indexOf(`<${tag}`, from)
    if (start === -1) return tags
    const next = source[start + tag.length + 1]
    if (next && /[\w-]/.test(next)) {
      from = start + 1
      continue
    }
    let quote: string | null = null
    let end = start + tag.length + 1
    for (; end < source.length; end++) {
      const char = source[end]
      if (quote) {
        if (char === quote) quote = null
      } else if (char === '"' || char === '\'') {
        quote = char
      } else if (char === '>') {
        break
      }
    }
    tags.push(source.slice(start, end + 1))
    from = end + 1
  }
}

const COLOUR_CLASS = /\b(?:dark:)?(?:text|bg)-(?:(?:amber|red|green|emerald|yellow|orange|sky|blue|brand|cyan|accent)-\d{2,3}|warning|error|success|info|primary|secondary)\b|\bopacity-\d+/

const VUE_FILES = globSync('**/*.vue', { cwd: CLIENT })
  .filter(file => !/^(?:node_modules|\.nuxt|\.output|test)\//.test(file))

describe('alerts take their colours from the theme', () => {
  const alerts = VUE_FILES.flatMap(file => openingTags(templateOf(file), 'UAlert').map(tag => ({ file, tag })))

  it('finds the app\'s alerts, so a parsing slip cannot pass vacuously', () => {
    expect(alerts.length).toBeGreaterThan(150)
  })

  it('never overrides an alert\'s colours in a component', () => {
    for (const { file, tag } of alerts) {
      expect(tag, file).not.toMatch(/(?:^|\s)(?::|v-bind:)?ui=/)
      const classes = [...tag.matchAll(/(?:^|\s)(?::|v-bind:)?class="([^"]*)"/g)].map(m => m[1]).join(' ')
      expect(classes, file).not.toMatch(COLOUR_CLASS)
    }
  })
})

/**
 * Why a form is closed, full, paused or unavailable is the one thing a
 * respondent on that screen has to read.
 */
const RESPONDENT_SURFACES = [
  'components/open/forms/OpenCompleteForm.vue',
  'components/open/forms/OpenForm.vue',
  'components/evidence/EvidenceCopyPanel.vue',
]

describe('warnings a respondent reads on a public form', () => {
  const alerts = RESPONDENT_SURFACES.flatMap(file => openingTags(templateOf(file), 'UAlert')
    .filter(tag => /\bcolor="warning"/.test(tag))
    .map(tag => ({ file, tag })))

  it('finds every one of them', () => {
    // Closed, full, unavailable, paused and framed; the save issue; the copy error.
    expect(alerts.map(({ file }) => file.split('/').pop())).toEqual([
      'OpenCompleteForm.vue',
      'OpenCompleteForm.vue',
      'OpenCompleteForm.vue',
      'OpenCompleteForm.vue',
      'OpenCompleteForm.vue',
      'OpenForm.vue',
      'EvidenceCopyPanel.vue',
    ])
  })

  it('leaves their colours, and the solid warning button\'s, to the theme', () => {
    for (const { file, tag } of alerts) {
      expect(tag, file).not.toMatch(/(?::|v-bind:)?ui=/)
    }
    const buttons = RESPONDENT_SURFACES.flatMap(file => openingTags(templateOf(file), 'UButton')
      .filter(tag => /\bcolor="warning"/.test(tag) && /\bvariant="solid"/.test(tag)))

    expect(buttons.length).toBeGreaterThan(0)
    for (const tag of buttons) {
      expect(tag).not.toMatch(/(?::|v-bind:)?class=/)
    }
  })

  it('sets them on the form\'s own card in the one-question layout, where a cover photo fills the screen', () => {
    // A tenth of amber over a photo is no background at all. The classic
    // layout already keeps these notices inside the form card.
    const focused = templateOf('components/open/forms/OpenFormFocused.vue')
    const alertsBranch = focused.slice(focused.indexOf('key="alerts"'), focused.indexOf('key="submitted"'))

    expect(alertsBranch).toMatch(/<div :class="formSurfaceClass"[^>]*>\s*<slot name="alerts" \/>\s*<\/div>/)
  })
})
