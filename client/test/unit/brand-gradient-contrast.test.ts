import { describe, expect, it } from 'vitest'
import { readFileSync, globSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from '@vue/compiler-sfc'
import { contrastRatio, relativeLuminance } from '../../lib/forms/readable-text.js'

/**
 * White text on the brand gradient, measured from the tokens.
 *
 * The bright sweep, `.bg-brand-gradient`, runs brand 500 → accent 500. White
 * holds 5.17:1 at its blue end and falls to 3.6:1 mid-button and 2.43:1 at
 * the cyan end, so most of every white label on it fails WCAG 1.4.3. On
 * 2026-10-24 that was 116 elements and 6 script class strings in 94 files:
 * the actions of the /features pages and the free tools, and of the template,
 * help, guide, comparison, solution, developer, blog and video pages, the
 * hero button of /features/paper-form-to-digital among them.
 *
 * The text-safe sweep, `.bg-brand-gradient-strong`, ends on accent 700
 * instead and holds 5.17:1 or better end to end. Those labels moved to it.
 * Retuning the bright token instead would have had to end it on accent 700
 * too (accent 600 still gives 3.7:1), darkening the glows and progress fills
 * that never carry text, and the bright cyan with them.
 *
 * A hover that brightens the fill eats into the margin: 110% takes the sweep
 * down to 4.4:1. Hovers on white text stop at 105% (4.76:1).
 *
 * Gradients between hex colours interpolate in gamma-encoded sRGB, which is
 * how the audit's numbers were measured; this samples the same way.
 */

const CLIENT = fileURLToPath(new URL('../..', import.meta.url))
const read = (path: string) => readFileSync(join(CLIENT, path), 'utf8')
const tokens = read('css/tokens.css')
const app = read('css/app.css')

type Rgb = [number, number, number]

const token = (name: string): Rgb => {
  const match = new RegExp(`--color-${name}:\\s*#([0-9a-fA-F]{6})`).exec(tokens)
  if (!match) throw new Error(`token --color-${name} not found in tokens.css`)
  return [0, 2, 4].map(i => parseInt(match[1].slice(i, i + 2), 16)) as Rgb
}

/** The gradient's stops, as app.css writes them: `var(--color-x) N%`. */
const stopsOf = (utility: string) => {
  const rule = new RegExp(`\\.${utility}\\s*\\{([^}]*)\\}`).exec(app)
  if (!rule) throw new Error(`.${utility} not found in app.css`)
  const stops = [...rule[1].matchAll(/var\(--color-([a-z0-9-]+)\)\s+(\d+(?:\.\d+)?)%/g)]
    .map(([, name, at]) => ({ name, rgb: token(name), at: Number(at) / 100 }))
  if (stops.length < 2) throw new Error(`.${utility} has fewer than two stops`)
  return stops
}

const at = (stops: ReturnType<typeof stopsOf>, t: number): Rgb => {
  const next = stops.findIndex(stop => stop.at >= t)
  if (next <= 0) return stops[next === -1 ? stops.length - 1 : 0].rgb
  const [a, b] = [stops[next - 1], stops[next]]
  const f = (t - a.at) / (b.at - a.at)
  return a.rgb.map((c, i) => c + (b.rgb[i] - c) * f) as Rgb
}

const hex = (rgb: Rgb) => `#${rgb.map(c => Math.round(Math.min(255, c)).toString(16).padStart(2, '0')).join('')}`

const whiteOn = (rgb: Rgb) => contrastRatio(1, relativeLuminance(hex(rgb)) as number)

/**
 * What a state does to the fill under white text. `filter: brightness(b)`
 * scales each sRGB channel; `opacity: o` fades the whole control, label and
 * fill, toward the white page, so the label stays white and the fill pales.
 */
type State = { brightness?: number, opacity?: number }
const under = (rgb: Rgb, { brightness = 1, opacity = 1 }: State = {}): Rgb =>
  rgb.map(c => Math.min(255, c * brightness) * opacity + 255 * (1 - opacity)) as Rgb

const sweep = (utility: string, state: State = {}) => {
  const stops = stopsOf(utility)
  return Array.from({ length: 201 }, (_, i) => whiteOn(under(at(stops, i / 200), state)))
}

const round = (ratio: number) => Math.round(ratio * 100) / 100

describe('white on the brand gradient, from the tokens', () => {
  it('the text-safe sweep holds 4.5:1 end to end', () => {
    const ratios = sweep('bg-brand-gradient-strong')
    expect(stopsOf('bg-brand-gradient-strong').map(stop => stop.name)).toEqual(['brand-500', 'accent-700'])
    expect(round(Math.min(...ratios))).toBe(5.17)
    expect(round(ratios[0])).toBe(5.17)
    expect(round(ratios[100])).toBeGreaterThan(5.3)
    expect(round(ratios[200])).toBe(5.36)
  })

  it('a hover brightness of 105% keeps it above 4.5:1', () => {
    expect(round(Math.min(...sweep('bg-brand-gradient-strong', { brightness: 1.05 })))).toBe(4.76)
  })

  it('110% would not, which is why the hovers stop at 105%', () => {
    expect(Math.min(...sweep('bg-brand-gradient-strong', { brightness: 1.1 }))).toBeLessThan(4.5)
  })

  it('the bright sweep is not a text surface', () => {
    // The premise for keeping it on glows and fills only.
    const ratios = sweep('bg-brand-gradient')
    expect(stopsOf('bg-brand-gradient').map(stop => stop.name)).toEqual(['brand-500', 'accent-500'])
    expect(round(ratios[0])).toBe(5.17)
    expect(round(ratios[100])).toBeLessThan(3.6)
    expect(round(ratios[200])).toBe(2.43)
  })

  it('retuning the bright sweep would cost its cyan: accent 600 still fails', () => {
    expect(whiteOn(token('accent-600'))).toBeLessThan(4.5)
    expect(whiteOn(token('accent-700'))).toBeGreaterThan(4.5)
  })
})

/**
 * Where white text sits on the gradient in the tree.
 *
 * An element counts when its classes (static, or any string in `:class`) put
 * the gradient under white text that renders: `text-white` on the element
 * itself, or on a descendant that reaches it without painting a surface of its
 * own first. Rendering means a text node, an interpolation or a `label`; a
 * white icon alone in a gradient tile is ornament and stays on the bright
 * sweep. Class strings built in scripts, in a component or in a module of its
 * own, count whenever they carry both.
 */
const PLAIN = /(^|[^\w-])bg-brand-gradient(?![\w-])/
const STRONG = /(^|[^\w-])bg-brand-gradient-strong(?![\w-])/
const WHITE_TEXT = /(^|[\s'"`[,])text-white(?![\w/-])/
const ICON = /(?:^|[-.])icon$|^u?icon$/i
// Background utilities that paint no surface of their own over the gradient.
const NO_SURFACE = /^bg-(?:transparent|none|inherit|current|clip-.+|origin-.+|blend-.+|cover|contain|auto|center|top|bottom|left|right|fixed|local|scroll|repeat|no-repeat|repeat-.+|size-.+|position-.+|gradient-to-.+|linear-.+|radial.*|conic.*|\[url\(.+)$/

type Node = { type: number, tag?: string, content?: string, props?: any[], children?: Node[], branches?: Node[], loc: { start: { line: number } } }

const literalsIn = (expression: string) =>
  [...expression.matchAll(/(['"`])((?:(?!\1)[^\\]|\\.)*)\1/g)].map(match => match[2])

const classesOf = (node: Node) => {
  const strings: string[] = []
  for (const prop of node.props ?? []) {
    if (prop.type === 6 && prop.name === 'class') strings.push(prop.value?.content ?? '')
    if (prop.type === 7 && prop.name === 'bind' && prop.arg?.content === 'class') strings.push(...literalsIn(prop.exp?.content ?? ''))
  }
  return strings.join(' ')
}

const rendersText = (node: Node): boolean => {
  if ((node.props ?? []).some(p => (p.type === 6 && p.name === 'label') || (p.type === 7 && p.arg?.content === 'label'))) return true
  for (const child of [...(node.children ?? []), ...(node.branches ?? [])]) {
    if (child.type === 2 && child.content?.trim()) return true
    if (child.type === 5) return true
    if (child.type === 1 && ICON.test(child.tag ?? '')) continue
    if (rendersText(child)) return true
  }
  return false
}

/** `brightness-110` → 1.1, `brightness-[1.06]` → 1.06, `opacity-[85%]` → 0.85. */
const amount = (utility: string, name: string) => {
  const scale = new RegExp(`^${name}-(\\d+)$`).exec(utility)
  if (scale) return Number(scale[1]) / 100
  const arbitrary = new RegExp(`^${name}-\\[(\\d*\\.?\\d+)(%?)\\]$`).exec(utility)
  if (arbitrary) return Number(arbitrary[1]) / (arbitrary[2] ? 100 : 1)
  return null
}

/**
 * Hover and focus states that lighten or fade the fill under white text past
 * 4.5:1 anywhere on the text-safe sweep, measured like the sweep above:
 * `hover:brightness-110` (4.4:1), `group-hover:opacity-90`. A disabled control
 * is exempt from 1.4.3, so `disabled:` states are not counted.
 */
const failingStates = (classes: string) =>
  classes.split(/\s+/).filter((token) => {
    const variants = token.split(/:(?![^[]*\])/)
    const utility = variants.pop() ?? ''
    if (!variants.some(v => /hover|focus/.test(v)) || variants.some(v => /disabled/.test(v))) return false
    const brightness = amount(utility, 'brightness')
    const opacity = amount(utility, 'opacity')
    if (brightness === null && opacity === null) return false
    const state = brightness !== null ? { brightness } : { opacity: opacity! }
    return Math.min(...sweep('bg-brand-gradient-strong', state)) < 4.5
  })

/**
 * A descendant that puts white text over this element's own fill: `text-white`
 * on something that renders text, reached without passing an element that
 * paints a surface of its own (an opaque or mostly opaque `bg-*`).
 */
const paintsSurface = (classes: string) => classes.split(/\s+/).some((token) => {
  if (!token.startsWith('bg-') || NO_SURFACE.test(token)) return false
  const alpha = /\/(\d+)$/.exec(token) ?? /\/\[(0?\.\d+)\]$/.exec(token)
  return !alpha || Number(alpha[1]) >= (alpha[1].includes('.') ? 0.5 : 50)
})

const whiteDescendant = (node: Node): Node | null => {
  for (const child of [...(node.children ?? []), ...(node.branches ?? [])]) {
    if (child.type === 1) {
      const classes = classesOf(child)
      if (paintsSurface(classes)) continue
      if (WHITE_TEXT.test(classes) && rendersText(child)) return child
    }
    const found = whiteDescendant(child)
    if (found) return found
  }
  return null
}

/** One class string (or one element's classes) with white text on it, checked against both sweeps. */
const gradientFindings = (classes: string, where: string) => {
  const findings: string[] = []
  if (PLAIN.test(classes)) findings.push(`${where}: white text on .bg-brand-gradient`)
  if (STRONG.test(classes)) {
    for (const state of failingStates(classes)) findings.push(`${where}: ${state} on white text`)
  }
  return findings
}

/** Class strings in script source, line by line past comments: they sit on one line, and a quote in a comment would otherwise pair with one on another line. */
const scriptFindings = (content: string, file: string, firstLine: number, where: string) =>
  content.split('\n').flatMap((text, index) => /^\s*(\/\/|\*|\/\*)/.test(text)
    ? []
    : literalsIn(text).filter(literal => WHITE_TEXT.test(literal))
      .flatMap(literal => gradientFindings(literal, `${file}:${firstLine + index} ${where}`)))

function gradientTextFindings(source: string, file: string) {
  if (!/\.vue$/.test(file)) return scriptFindings(source, file, 1, 'module')

  const findings: string[] = []
  const { descriptor } = parse(source, { filename: file })
  const walk = (node: Node) => {
    if (node.type === 1) {
      const classes = classesOf(node)
      if (PLAIN.test(classes) || STRONG.test(classes)) {
        const carrier = WHITE_TEXT.test(classes) && rendersText(node) ? node : whiteDescendant(node)
        if (carrier) {
          const where = carrier === node
            ? `${file}:${node.loc.start.line} <${node.tag}>`
            : `${file}:${carrier.loc.start.line} <${carrier.tag}> (on the <${node.tag}> of line ${node.loc.start.line})`
          findings.push(...gradientFindings(classes, where))
        }
      }
    }
    for (const child of [...(node.children ?? []), ...(node.branches ?? [])]) walk(child)
  }
  if (descriptor.template?.ast) walk(descriptor.template.ast as unknown as Node)

  for (const block of [descriptor.script, descriptor.scriptSetup]) {
    if (block) findings.push(...scriptFindings(block.content, file, block.loc.start.line, 'script'))
  }
  return findings
}

describe('white text sits on the text-safe sweep', () => {
  it('flags a white label on the bright sweep, static or bound', () => {
    expect(gradientTextFindings('<template><a class="bg-brand-gradient text-white">x</a></template>', 'A.vue')).toHaveLength(1)
    expect(gradientTextFindings('<template><b :class="on ? \'bg-brand-gradient text-white\' : \'bg-white\'">x</b></template>', 'B.vue')).toHaveLength(1)
    expect(gradientTextFindings('<script setup>\nconst c = (on) => [on ? \'bg-brand-gradient text-white\' : \'\']\n</script>', 'C.vue')).toEqual(['C.vue:2 script: white text on .bg-brand-gradient'])
  })

  it('flags white text a child puts on its parent\'s bright sweep', () => {
    expect(gradientTextFindings('<template><section class="bg-brand-gradient p-8">\n<h2 class="text-2xl text-white">x</h2></section></template>', 'A.vue'))
      .toEqual(['A.vue:2 <h2> (on the <section> of line 1): white text on .bg-brand-gradient'])
    expect(gradientTextFindings('<template><div class="bg-brand-gradient"><div class="bg-white/10 p-4"><p class="text-white">x</p></div></div></template>', 'A.vue')).toHaveLength(1)
  })

  it('stops at a child that paints its own surface', () => {
    expect(gradientTextFindings('<template><div class="bg-brand-gradient p-8"><div class="rounded-xl bg-ink-950 p-4"><p class="text-white">x</p></div></div></template>', 'A.vue')).toEqual([])
  })

  it('flags a class string built in a module of its own', () => {
    expect(gradientTextFindings('// a comment with a quote: "\nexport const pill = \'rounded-full bg-brand-gradient px-4 text-white\'\n', 'lib/pill.js'))
      .toEqual(['lib/pill.js:2 module: white text on .bg-brand-gradient'])
  })

  it('flags a hover that lightens the text-safe sweep too far', () => {
    expect(gradientTextFindings('<template><a class="bg-brand-gradient-strong text-white hover:brightness-110">x</a></template>', 'A.vue'))
      .toEqual(['A.vue:1 <a>: hover:brightness-110 on white text'])
    expect(gradientTextFindings('<template><a class="bg-brand-gradient-strong text-white hover:opacity-90">x</a></template>', 'A.vue')).toHaveLength(1)
    expect(gradientTextFindings('<template><a class="bg-brand-gradient-strong text-white md:hover:brightness-[1.1]">x</a></template>', 'A.vue')).toHaveLength(1)
    expect(gradientTextFindings('<template><a class="group bg-brand-gradient-strong hover:brightness-110"><span class="text-white">x</span></a></template>', 'A.vue')).toHaveLength(1)
  })

  it('leaves the text-safe sweep, ornament and inactive states alone', () => {
    const clean = [
      '<a class="bg-brand-gradient-strong text-white hover:brightness-105 disabled:opacity-40">x</a>',
      '<a class="bg-brand-gradient-strong text-white hover:brightness-[1.06] focus-visible:brightness-95">x</a>',
      '<a class="bg-brand-gradient-strong"><span class="text-white">x</span></a>',
      '<span class="bg-brand-gradient text-white" aria-hidden="true"><UIcon name="i-x" /></span>',
      '<div class="bg-brand-gradient opacity-[0.06] blur-3xl" />',
      '<div class="h-full rounded-full bg-brand-gradient" />',
    ]
    for (const template of clean) expect(gradientTextFindings(`<template>${template}</template>`, 'A.vue')).toEqual([])
  })

  it('holds across the tree', () => {
    const files = [
      ...globSync('{pages,components,layouts}/**/*.vue', { cwd: CLIENT }),
      ...globSync('{app,error}.vue', { cwd: CLIENT }),
      ...globSync('{components,pages,layouts,composables,lib,data,plugins,stores,utils}/**/*.{js,mjs,ts}', { cwd: CLIENT }),
    ]
    expect(files.length).toBeGreaterThan(100)
    const findings = files
      .map(file => ({ file, source: read(file) }))
      .filter(({ source }) => source.includes('bg-brand-gradient'))
      .flatMap(({ file, source }) => gradientTextFindings(source, file))
    expect(findings).toEqual([])
  }, 60_000)
})
