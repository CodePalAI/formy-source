#!/usr/bin/env node
/**
 * A heading on a dark surface has to name its own text colour.
 *
 * `css/app.css` paints every h1–h6 in its base layer:
 *
 *   h1, h2, h3, h4, h5, h6 { @apply text-neutral-900 dark:text-white text-inherit; }
 *
 * A rule that matches the element itself always beats a colour the element
 * would inherit. So a section that sets `text-white` for its content does not
 * reach its headings: they stay near-black. On `bg-ink-950` that is 1.1:1 —
 * the closing heading of /features/paper-form-to-digital shipped that way and
 * read as an empty dark band (axe audit, 2026-10-24). axe could not flag it:
 * Tailwind's neutral greys compute to `oklch(L 0 none)`, which it cannot parse,
 * so it filed the heading under "incomplete" instead of failing it.
 *
 * The base rule styles the whole app, Studio and the product UI included, so
 * the fix is local: a heading whose surface is dark carries its own colour
 * class. This guard finds the ones that do not.
 *
 * It parses each SFC template into an AST and, for every h1–h6 without a
 * colour of its own, walks up to the nearest surface its own template paints:
 *
 *   - a `bg-*` colour (tokens, Tailwind's palette, `bg-[#…]`, `/alpha`),
 *   - a gradient (`bg-brand-gradient`, `from-/via-/to-` stops, `bg-[linear-gradient(…)]`),
 *   - an inline `background` style, or a class the component's `<style>` paints.
 *
 * Translucent layers are composited over what lies beneath them; a template
 * that paints nothing sits on the page's white. Static classes, responsive
 * variants and every string in a bound `:class` count, because any of them can
 * be the one that applies; `dark:`, `hover:` and other state variants do not.
 * A layer painted only from some size or in some state (`lg:bg-white`,
 * `{ 'bg-white': light }`) may paint nothing, so the walk also looks under it.
 * The surface is dark when near-black (`neutral-900`, what the base rule
 * paints) falls below 4.5:1 on any colour it can take.
 *
 * A heading names its colour with a `text-<colour>` class that applies at
 * every size (static or in a bound `:class`), `text-inherit`/`text-current`,
 * a gradient text utility, an inline `color`, or a rule in its component's
 * `<style>` that colours it (`.title { color }`, `.band h2 { color }`).
 *
 * What it cannot see: a surface painted by another component (a heading in a
 * slot of a dark wrapper), or by an image. Those need a browser.
 *
 * Usage: node scripts/check-dark-section-headings.mjs [--json]
 */

import { readFileSync, globSync } from 'node:fs'
import { join, relative } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { parse } from '@vue/compiler-sfc'
import { contrastRatio, relativeLuminance } from '../lib/forms/readable-text.js'

const CLIENT_ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..')
const require = createRequire(join(CLIENT_ROOT, 'package.json'))

/** WCAG 1.4.3 for body-sized text; a heading's size is not known from here. */
export const MIN_CONTRAST = 4.5

const HEADING = /^h[1-6]$/

/**
 * An h1–h6, or a `<component>` that renders one: a static `is="h2"`, a bound
 * `:is` naming a heading level (`'h3'`), or a prop called like one
 * (`headingLevel`, `headingTag`).
 */
function isHeading(node) {
  if (HEADING.test(node.tag)) return true
  if (node.tag !== 'component') return false
  for (const prop of node.props ?? []) {
    if (prop.type === 6 && prop.name === 'is') return HEADING.test(prop.value?.content ?? '')
    if (prop.type === 7 && prop.name === 'bind' && prop.arg?.content === 'is') {
      const expression = prop.exp?.content ?? ''
      return literalsIn(expression).some((literal) => HEADING.test(literal)) || /heading/i.test(expression)
    }
  }
  return false
}

// ── Colours ────────────────────────────────────────────────────────────────

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

/** oklch → gamma-encoded sRGB, clipped to the gamut, 0–255 per channel. */
function oklchToRgb(lightness, chroma, hue) {
  const radians = (hue * Math.PI) / 180
  const a = chroma * Math.cos(radians)
  const b = chroma * Math.sin(radians)
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3
  const linear = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
  return linear.map((channel) => {
    const value = clamp(channel, 0, 1)
    const encoded = value <= 0.0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - 0.055
    return Math.round(clamp(encoded, 0, 1) * 255)
  })
}

const number = (value, percentScale = 1) => {
  const text = String(value).trim()
  if (text === 'none') return 0
  return text.endsWith('%') ? (parseFloat(text) / 100) * percentScale : parseFloat(text)
}

/**
 * One CSS colour as `{ r, g, b, a }` (channels 0–255, alpha 0–1), or null.
 * Hex, rgb()/rgba() and oklch() — what the token files and Tailwind use.
 */
export function parseColour(value) {
  const text = String(value ?? '').trim().toLowerCase()
  if (text === 'transparent') return { r: 0, g: 0, b: 0, a: 0 }
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(text)
  if (hex) {
    let digits = hex[1]
    if (digits.length <= 4) digits = digits.split('').map((d) => d + d).join('')
    const channel = (i) => parseInt(digits.slice(i, i + 2), 16)
    return { r: channel(0), g: channel(2), b: channel(4), a: digits.length === 8 ? channel(6) / 255 : 1 }
  }
  const rgb = /^rgba?\(([^)]+)\)$/.exec(text)
  if (rgb) {
    const parts = rgb[1].split(/[\s,/]+/).filter(Boolean)
    if (parts.length < 3) return null
    const [r, g, b] = parts.slice(0, 3).map((part) => number(part, 255))
    const a = parts[3] === undefined ? 1 : number(parts[3])
    return { r: Math.round(r), g: Math.round(g), b: Math.round(b), a }
  }
  const oklch = /^oklch\(([^)]+)\)$/.exec(text)
  if (oklch) {
    const parts = oklch[1].split(/[\s/]+/).filter(Boolean)
    if (parts.length < 3) return null
    const [r, g, b] = oklchToRgb(number(parts[0]), number(parts[1]), number(parts[2]))
    const a = parts[3] === undefined ? 1 : number(parts[3])
    return { r, g, b, a }
  }
  return null
}

export const toHex = ({ r, g, b }) => `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`

/** `top` drawn over the opaque `bottom`. */
const over = (top, bottom) => ({
  r: Math.round(top.r * top.a + bottom.r * (1 - top.a)),
  g: Math.round(top.g * top.a + bottom.g * (1 - top.a)),
  b: Math.round(top.b * top.a + bottom.b * (1 - top.a)),
  a: 1,
})

export const contrast = (a, b) => contrastRatio(relativeLuminance(toHex(a)), relativeLuminance(toHex(b)))

// ── The palette the app actually renders ─────────────────────────────────────

const read = (path) => readFileSync(path, 'utf8')

/**
 * `--color-*` values from the token sheet first (it is imported after
 * `@theme`, so it wins), then `@theme` in app.css, then Tailwind's palette.
 */
function loadPalette() {
  const palette = new Map()
  const sources = [
    read(join(CLIENT_ROOT, 'css/tokens.css')),
    read(join(CLIENT_ROOT, 'css/app.css')),
    read(require.resolve('tailwindcss/theme.css')),
  ]
  for (const css of sources) {
    for (const [, name, value] of css.matchAll(/--color-([a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
      if (palette.has(name)) continue
      const colour = parseColour(value)
      if (colour) palette.set(name, colour)
    }
  }
  return palette
}

let cachedPalette
const palette = () => (cachedPalette ??= loadPalette())

/** What the base heading rule paints, read from the same palette. */
export const baseHeadingColour = () => palette().get('neutral-900')

const withAlpha = (colour, alpha) => (alpha === undefined ? colour : { ...colour, a: colour.a * alpha })

const parseAlpha = (suffix) => {
  if (suffix === undefined) return undefined
  const bracket = /^\[(.+)\]$/.exec(suffix)
  const value = bracket ? bracket[1] : suffix
  return value.endsWith('%') ? parseFloat(value) / 100 : bracket ? parseFloat(value) : parseFloat(value) / 100
}

/** A palette name or arbitrary value after a utility prefix, e.g. `ink-950/80`. */
function colourValue(value) {
  const [base, suffix] = splitAlpha(value)
  if (base === 'transparent') return { r: 0, g: 0, b: 0, a: 0 }
  const arbitrary = /^\[(?:color:)?(.+)\]$/.exec(base)
  if (arbitrary) {
    const colour = parseColour(arbitrary[1].replace(/_/g, ' '))
      ?? cssVarColour(arbitrary[1])
    return colour ? withAlpha(colour, parseAlpha(suffix)) : null
  }
  const named = palette().get(base)
  return named ? withAlpha(named, parseAlpha(suffix)) : null
}

/** `ink-950/80` → [`ink-950`, `80`]; leaves `[rgba(0,0,0,0.5)]` whole. */
function splitAlpha(value) {
  if (value.startsWith('[') && value.endsWith(']')) return [value, undefined]
  const slash = value.lastIndexOf('/')
  return slash === -1 ? [value, undefined] : [value.slice(0, slash), value.slice(slash + 1)]
}

function cssVarColour(text) {
  const match = /var\(\s*--color-([a-z0-9-]+)/i.exec(text)
  return match ? palette().get(match[1]) ?? null : null
}

/** Every colour named inside a CSS value: hex, rgb(), oklch(), color-mix(), var(--color-…), transparent. */
function coloursIn(text) {
  const found = []
  let rest = text
  for (const call of callsOf(text, 'color-mix')) {
    const colour = colourMix(call.args)
    if (colour) found.push(colour)
    rest = rest.replace(call.raw, ' ')
  }
  const pattern = /#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|oklch\([^)]*\)|var\(\s*--color-[a-z0-9-]+[^)]*\)|\btransparent\b/gi
  for (const [token] of rest.matchAll(pattern)) {
    const colour = token.toLowerCase().startsWith('var(') ? cssVarColour(token) : parseColour(token)
    if (colour) found.push(colour)
  }
  return found
}

/** `name(…)` calls in a CSS value, with their top-level arguments; parentheses balanced. */
function callsOf(text, name) {
  const calls = []
  let from = 0
  for (;;) {
    const start = text.indexOf(`${name}(`, from)
    if (start === -1) return calls
    let depth = 0
    let end = start + name.length
    const args = []
    let argStart = end + 1
    for (; end < text.length; end++) {
      const char = text[end]
      if (char === '(') depth++
      else if (char === ')' && --depth === 0) break
      else if (char === ',' && depth === 1) {
        args.push(text.slice(argStart, end).trim())
        argStart = end + 1
      }
    }
    args.push(text.slice(argStart, end).trim())
    calls.push({ raw: text.slice(start, end + 1), args })
    from = end + 1
  }
}

/** `color-mix(in srgb, A p%, B)`, mixed per channel in sRGB; enough to tell a 4% tint from a fill. */
function colourMix(args) {
  const parts = args.slice(1).map((arg) => {
    const percent = /\s(\d+(?:\.\d+)?)%\s*$/.exec(arg)
    const value = percent ? arg.slice(0, percent.index).trim() : arg.trim()
    const fallback = /^var\(\s*--[a-z0-9-]+\s*,\s*(.+)\)$/i.exec(value)
    const colour = parseColour(value) ?? cssVarColour(value) ?? (fallback ? coloursIn(fallback[1])[0] ?? null : null)
    return { colour, weight: percent ? parseFloat(percent[1]) / 100 : null }
  })
  if (parts.length !== 2 || parts.some((part) => !part.colour)) return null
  const [a, b] = parts
  const wa = a.weight ?? (b.weight === null ? 0.5 : 1 - b.weight)
  const wb = b.weight ?? 1 - wa
  const alpha = a.colour.a * wa + b.colour.a * wb
  if (alpha === 0) return { r: 0, g: 0, b: 0, a: 0 }
  const channel = (key) => Math.round((a.colour[key] * a.colour.a * wa + b.colour[key] * b.colour.a * wb) / alpha)
  return { r: channel('r'), g: channel('g'), b: channel('b'), a: alpha }
}

// ── Classes ──────────────────────────────────────────────────────────────────

// A class that applies at some viewport in the default (light) scheme. `dark:`
// is the scheme the base rule already handles; hover/focus/group and friends
// are momentary states, not the surface a heading sits on.
const RESPONSIVE = /^(?:sm|md|lg|xl|2xl|max-(?:sm|md|lg|xl|2xl)|min-\[[^\]]+\]|max-\[[^\]]+\]|@[a-z0-9]+(?:\/[a-z0-9-]+)?|@(?:min|max)-\[[^\]]+\]|rtl|ltr|rtl-only|ltr-only|print|motion-safe|motion-reduce|phone-portrait)$/

/**
 * The utility without its variants, and whether a size or direction variant
 * gates it (`lg:bg-white` applies from lg only); null when a state variant does.
 */
function parseToken(token) {
  const parts = token.split(/:(?![^[]*\])/)
  const utility = parts.pop().replace(/^!/, '').replace(/!$/, '')
  return parts.every((variant) => RESPONSIVE.test(variant)) ? { utility, gated: parts.length > 0 } : null
}

const baseUtility = (token) => parseToken(token)?.utility ?? null

/** Class tokens on an element, each marked with whether it came from a bound `:class`. */
function classTokens(node) {
  const tokens = []
  for (const prop of node.props ?? []) {
    if (prop.type === 6 && prop.name === 'class') {
      tokens.push(...tokensOf([prop.value?.content ?? '']).map((token) => ({ token, bound: false })))
    }
    if (prop.type === 7 && prop.name === 'bind' && prop.arg?.content === 'class') {
      tokens.push(...tokensOf(literalsIn(prop.exp?.content ?? '')).map((token) => ({ token, bound: true })))
    }
  }
  return tokens
}

/** String literals in a bound expression; class keys with a dash are quoted, so they count. */
function literalsIn(expression) {
  const out = []
  for (const [, , text] of expression.matchAll(/(['"`])((?:(?!\1)[^\\]|\\.)*)\1/g)) out.push(text)
  return out
}

const tokensOf = (strings) => strings.flatMap((s) => s.split(/\s+/)).filter(Boolean)

/** `{ static, bound }` inline style text of an element. */
function styleText(node) {
  const parts = { static: '', bound: '' }
  for (const prop of node.props ?? []) {
    if (prop.type === 6 && prop.name === 'style') parts.static += `;${prop.value?.content ?? ''}`
    if (prop.type === 7 && prop.name === 'bind' && prop.arg?.content === 'style') parts.bound += `;${prop.exp?.content ?? ''}`
  }
  return parts
}

// ── Scoped styles ────────────────────────────────────────────────────────────

/**
 * What a component's `<style>` blocks paint: `colours`, the classes that set a
 * text colour; `surfaces`, the classes that paint a background, by colour; and
 * `headingScopes`, the classes under which a rule colours the headings
 * (`.band h2 { color: … }`).
 */
function readStyles(descriptor) {
  const colours = new Set()
  const surfaces = new Map()
  const headingScopes = new Set()
  for (const block of descriptor.styles ?? []) {
    for (const [, selectors, body] of (block.content ?? '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const setsColour = /(^|[;\s])color\s*:/i.test(body)
      for (const selector of selectors.split(',')) {
        const compounds = selector.trim().split(/\s*[\s>+~]\s*/).filter(Boolean)
        const subject = compounds.at(-1) ?? ''
        const subjectClasses = [...subject.matchAll(/\.([a-z0-9_-]+)/gi)].map((m) => m[1])
        if (setsColour && /(^|[^a-z0-9-])h[1-6]\b/i.test(subject)) {
          for (const compound of compounds.slice(0, -1)) {
            for (const [, name] of compound.matchAll(/\.([a-z0-9_-]+)/gi)) headingScopes.add(name)
          }
          subjectClasses.forEach((name) => headingScopes.add(name))
        }
        if (setsColour) subjectClasses.forEach((name) => colours.add(name))
        const background = [...body.matchAll(/(?:^|[;\s])background(?:-color|-image)?\s*:([^;]+)/gi)].map((m) => m[1])
        const stops = background.flatMap(coloursIn)
        if (stops.length) subjectClasses.forEach((name) => surfaces.set(name, stops))
      }
    }
  }
  return { colours, surfaces, headingScopes }
}

/** Background utilities app.css defines itself: `.bg-brand-gradient`, `.surface-panel`, … */
let cachedAppSurfaces
function appSurfaces() {
  if (cachedAppSurfaces) return cachedAppSurfaces
  cachedAppSurfaces = new Map()
  const css = read(join(CLIENT_ROOT, 'css/app.css'))
  for (const [, selector, body] of css.matchAll(/(?:^|\n)\s*\.([a-z0-9-]+)\s*\{([^{}]*)\}/gi)) {
    const background = [...body.matchAll(/(?:^|[;\s])background(?:-color|-image)?\s*:([^;]+)/gi)].map((m) => m[1])
    const stops = background.flatMap(coloursIn)
    if (stops.length) cachedAppSurfaces.set(selector, stops)
  }
  return cachedAppSurfaces
}

// ── Surfaces ─────────────────────────────────────────────────────────────────

const GRADIENT = /^bg-(?:gradient-to-|linear-|radial|conic)/
const NOT_A_COLOUR = /^bg-(?:none|cover|contain|auto|center|top|bottom|left|right|fixed|local|scroll|repeat|no-repeat|repeat-x|repeat-y|repeat-round|repeat-space|clip-.+|origin-.+|blend-.+|size-.+|position-.+|\[url\(.+|\[image:.+|\[length:.+|\[position:.+|\[size:.+|gradient-to-.+|linear-.+|radial.*|conic.*|top-.+|bottom-.+|left-.+|right-.+|center-.+|x-.+|y-.+)$/

const TRANSPARENT = { r: 0, g: 0, b: 0, a: 0 }

/**
 * The layer an element paints, as the colours it can take: `{ stops, unknown }`,
 * or null when it paints nothing. Each alternative (`bg-white lg:bg-ink-950`,
 * both arms of a ternary) is a stop, since any of them can be the one shown.
 * A layer whose every colour is gated by a size variant or a binding
 * (`lg:bg-white`, `{ 'bg-white': light }`) may also paint nothing, so it gets
 * a transparent stop too, and the walk looks at what lies under it.
 */
function surfaceOf(node, styles) {
  const stops = []
  let unknown = false
  let always = false
  const paint = (colours, gated) => {
    if (!colours.length) return
    stops.push(...colours)
    if (!gated) always = true
  }
  let gradient = null
  const gradientStops = []

  for (const { token, bound } of classTokens(node)) {
    const parsed = parseToken(token)
    if (!parsed) continue
    const { utility } = parsed
    const gated = bound || parsed.gated
    if (GRADIENT.test(utility)) gradient = { gated: gated && (gradient?.gated ?? true) }
    const stop = /^(from|via|to)-(.+)$/.exec(utility)
    if (stop) {
      const colour = colourValue(stop[2])
      if (colour) gradientStops.push({ colour, gated })
      continue
    }
    const app = appSurfaces().get(utility)
    if (app) {
      paint(app, gated)
      continue
    }
    if (styles.surfaces.has(utility)) {
      paint(styles.surfaces.get(utility), gated)
      continue
    }
    const arbitraryGradient = /^bg-\[(?:linear|radial|conic)-gradient\((.+)\)\]$/.exec(utility)
    if (arbitraryGradient) {
      paint(coloursIn(arbitraryGradient[1].replace(/_/g, ' ')), gated)
      continue
    }
    if (!utility.startsWith('bg-') || NOT_A_COLOUR.test(utility)) continue
    const colour = colourValue(utility.slice(3))
    if (colour) paint([colour], gated)
    else unknown = true // bg-form, bg-(--x): a colour, but not one this can resolve
  }

  if (gradient && gradientStops.length) {
    // `from-x` alone fades to transparent.
    const colours = gradientStops.map(({ colour }) => colour).concat(gradientStops.length === 1 ? [TRANSPARENT] : [])
    paint(colours, gradient.gated || gradientStops.some((stop) => stop.gated))
  }

  const style = styleText(node)
  const background = /(?:^|[;{,\s'"])background(?:-color|-image|Color|Image)?['"]?\s*:\s*([^;}]+)/i
  for (const [text, gated] of [[style.static, false], [style.bound, true]]) {
    const inline = background.exec(text)
    if (inline) paint(coloursIn(inline[1]), gated)
  }

  if (!stops.length && !unknown) return null
  if (!always) stops.push(TRANSPARENT)
  return { stops, unknown }
}

const WHITE = { r: 255, g: 255, b: 255, a: 1 }

/**
 * Every colour the surface under a heading can be, nearest layer first,
 * composited down to the first opaque one (or the page's white). Null when a
 * layer's colour cannot be resolved.
 */
function effectiveSurface(layers) {
  const stack = []
  for (const layer of layers) {
    if (layer.unknown) return null
    stack.push(layer)
    if (layer.stops.every((stop) => stop.a >= 1)) break
  }
  let colours = [WHITE]
  for (const layer of stack.reverse()) {
    colours = layer.stops.flatMap((stop) => colours.map((under) => over(stop, under)))
  }
  return colours
}

// ── Heading colour ───────────────────────────────────────────────────────────

const NOT_A_TEXT_COLOUR = /^text-(?:xs|sm|base|md|lg|xl|[2-9]xl|display|left|right|center|justify|start|end|wrap|nowrap|balance|pretty|ellipsis|clip|\[length:.+|\[\d.*(?:px|rem|em|%|vw|vh|ch)\]|\[(?:clamp|min|max|calc)\(.+)$/

/**
 * Whether the heading names its own colour at every size: an unprefixed
 * colour class (static, or in a bound `:class`, whose arms are taken to cover
 * its states), an inline `color`, or a class its component's style colours.
 * `lg:text-white` alone leaves it near-black below lg.
 */
function namesItsColour(node, styles) {
  for (const { token } of classTokens(node)) {
    const parsed = parseToken(token)
    if (!parsed || parsed.gated) continue
    const { utility } = parsed
    if (utility === 'text-brand-gradient' || utility === 'bg-clip-text') return true
    if (styles.colours.has(utility)) return true
    if (!utility.startsWith('text-') || NOT_A_TEXT_COLOUR.test(utility)) continue
    if (['text-inherit', 'text-current'].includes(utility)) return true
    if (/^text-\((?:color:)?--/.test(utility)) return true
    if (colourValue(utility.slice(5))) return true
  }
  const style = styleText(node)
  return /(?:^|[;{,\s'"])color['"]?\s*:/i.test(`${style.static};${style.bound}`)
}

// ── Walk ─────────────────────────────────────────────────────────────────────

function walk(node, layers, context, styledHeadings = false) {
  let inner = layers
  let styled = styledHeadings
  if (node.type === 1) {
    const layer = surfaceOf(node, context.styles)
    if (layer) inner = [layer, ...layers]
    // A scoped rule such as `.band h2 { color: #fff }` colours the headings under it.
    styled ||= classTokens(node).some(({ token }) => context.styles.headingScopes.has(baseUtility(token)))
    if (isHeading(node)) {
      const surface = effectiveSurface(inner)
      const heading = baseHeadingColour()
      const worst = (surface ?? []).reduce((low, colour) => {
        const ratio = contrast(heading, colour)
        return ratio < low.ratio ? { ratio, colour } : low
      }, { ratio: Infinity, colour: null })
      context.out.push({
        file: context.file,
        line: node.loc.start.line,
        tag: node.tag,
        id: idOf(node),
        namesColour: styled || namesItsColour(node, context.styles),
        // The darkest surface it can sit on and what near-black reads at there;
        // null when a layer's colour could not be resolved.
        surface: worst.colour ? toHex(worst.colour) : null,
        ratio: worst.colour ? Math.round(worst.ratio * 100) / 100 : null,
      })
    }
  }
  for (const child of node.children ?? []) walk(child, inner, context, styled)
  for (const branch of node.branches ?? []) walk(branch, inner, context, styled)
}

function idOf(node) {
  const id = (node.props ?? []).find((p) => p.type === 6 && p.name === 'id')
  return id?.value?.content ?? null
}

/** Every h1–h6 in one component, with the surface it sits on and whether it names a colour. */
export function inspectHeadings(source, filename = 'anonymous.vue') {
  let descriptor
  try {
    descriptor = parse(source, { filename }).descriptor
  } catch {
    return []
  }
  const out = []
  if (descriptor.template?.ast) {
    walk(descriptor.template.ast, [], { file: filename, styles: readStyles(descriptor), out })
  }
  return out
}

const onDarkSurface = (heading) => heading.ratio !== null && heading.ratio < MIN_CONTRAST

/**
 * Every heading in one component that would render near-black on a dark
 * surface. Exported so the rules can be pinned against synthetic templates;
 * scanning the real tree only proves the tree is currently clean.
 */
export function findViolations(source, filename = 'anonymous.vue') {
  return inspectHeadings(source, filename)
    .filter((heading) => !heading.namesColour && onDarkSurface(heading))
    .map(({ namesColour: _named, ...heading }) => heading)
}

// A template with no heading in it has nothing to check; skipping it halves the
// SFCs parsed, which keeps the scan quick on a two-core CI runner.
const HAS_HEADING = /<h[1-6][\s>/]|<component\b/

function sourceFiles() {
  const files = globSync('{pages,components,layouts}/**/*.vue', {
    cwd: CLIENT_ROOT,
    exclude: (name) => name === 'node_modules' || name === '.nuxt' || name === 'dist',
  })
  const out = []
  for (const rel of [...files, 'app.vue', 'error.vue']) {
    let source
    try {
      source = readFileSync(join(CLIENT_ROOT, rel), 'utf8')
    } catch {
      continue // app.vue / error.vue are optional
    }
    if (HAS_HEADING.test(source)) out.push({ rel: relative(CLIENT_ROOT, join(CLIENT_ROOT, rel)), source })
  }
  return out
}

export function scanTree() {
  return sourceFiles()
    .flatMap(({ rel, source }) => findViolations(source, rel))
    .sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
}

function main() {
  const violations = scanTree()
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(violations, null, 2))
    return
  }
  if (!violations.length) {
    console.log('OK: every heading on a dark surface names its own colour.')
    return
  }
  console.error(
    `\n${violations.length} heading(s) on a dark surface without a colour of their own.\n` +
      'The base rule in css/app.css paints h1–h6 neutral-900 and beats the colour a\n' +
      'section sets for its content, so these render near-black on the dark surface.\n' +
      'Give each heading its own class, e.g. text-white.\n',
  )
  for (const v of violations) {
    console.error(`  ${v.file}:${v.line}  <${v.tag}${v.id ? ` id="${v.id}"` : ''}> on ${v.surface}: ${v.ratio}:1`)
  }
  console.error('')
  process.exit(1)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main()
