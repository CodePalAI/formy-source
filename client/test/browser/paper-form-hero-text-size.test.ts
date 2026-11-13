/*
  The paper-form hero at 200% text.

  At 1280px with the page's text at 200%, the facts aside "בקצרה" on
  /features/paper-form-to-digital stuck out 32px past the left edge and the
  page scrolled sideways (a11y audit, 2026-10-24; WCAG 1.4.4). Media queries do
  not grow with the page's text, so the hero kept its twelve-column grid, and
  that grid's eleven 3.5rem gaps alone came to 1232px of the 1120px it had.

  The hero now splits from lg only while its section has 56rem of room, a
  container query that does grow with the text, so the aside wraps under the
  copy. At the default text size nothing moves.

  Real CSS, real browser, real pixels: the classes are read from the page and
  the copy from its data module, so a change there is measured, not mirrored.
*/
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from '@vue/compiler-sfc'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { PAGE, QUICK_FACTS } from '../../data/seo/paper-form-to-digital.js'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

let browser: Browser
let css: string

beforeAll(async () => {
  browser = await chromium.launch()
  const source = readFileSync(resolve(clientRoot, 'css/app.css'), 'utf8')
  css = (await postcss([tailwind({ base: clientRoot })]).process(source, { from: resolve(clientRoot, 'css/app.css') })).css
}, 120_000)

afterAll(async () => {
  await browser?.close()
})

type Node = { type: number, tag?: string, props?: Array<{ type: number, name: string, value?: { content: string } }>, children?: Node[] }

const attr = (node: Node, name: string) => node.props?.find(p => p.type === 6 && p.name === name)?.value?.content
const find = (node: Node, test: (node: Node) => boolean): Node | null => {
  if (node.type === 1 && test(node)) return node
  for (const child of node.children ?? []) {
    const found = find(child, test)
    if (found) return found
  }
  return null
}
const elements = (node: Node) => (node.children ?? []).filter(child => child.type === 1)

const { descriptor } = parse(readFileSync(resolve(clientRoot, 'pages/features/paper-form-to-digital.vue'), 'utf8'))
const template = descriptor.template!.ast as unknown as Node
const heroNode = find(template, node => attr(node, 'aria-labelledby') === 'paper-hero-heading')!
const gridNode = elements(heroNode)[0]
const [copyNode, asideNode] = elements(gridNode)
const classOf = (node: Node | null) => {
  const value = node && attr(node, 'class')
  if (!value) throw new Error('hero markup changed: a class this test reads is gone')
  return value
}
const hero = {
  section: classOf(heroNode),
  grid: classOf(gridNode),
  copy: classOf(copyNode),
  aside: classOf(asideNode),
  heading: classOf(find(copyNode, node => node.tag === 'h1')),
  answer: classOf(find(copyNode, node => attr(node, 'data-testid') === 'paper-form-answer')),
  actions: classOf(find(copyNode, node => attr(node, 'data-testid') === 'paper-form-start')),
  factsHeading: classOf(find(asideNode, node => node.tag === 'h2')),
  facts: classOf(find(asideNode, node => node.tag === 'dl')),
  fact: classOf(find(asideNode, node => node.tag === 'dl' ? false : elements(node).some(child => child.tag === 'dt'))),
  term: classOf(find(asideNode, node => node.tag === 'dt')),
  detail: classOf(find(asideNode, node => node.tag === 'dd')),
}

const page = (layout: { grid: string, copy: string, aside: string, section: string }, doubled: boolean) => `<!doctype html>
<html dir="rtl" lang="he"><head><meta charset="utf-8"><style>${css}</style>
${doubled ? '<style>html { font-size: 200% !important; }</style>' : ''}
<style>body { margin: 0; }</style></head>
<body><div dir="rtl" class="min-h-full bg-surface text-ink-800">
  <section class="${layout.section}">
    <div class="${layout.grid}">
      <div id="copy" class="${layout.copy}">
        <h1 class="${hero.heading}">${PAGE.heading}</h1>
        <p class="${hero.answer}">${PAGE.answer}</p>
        <a class="${hero.actions}" href="#">פתיחת חשבון והעלאת טופס</a>
      </div>
      <aside id="aside" class="${layout.aside}">
        <h2 class="${hero.factsHeading}">בקצרה</h2>
        <dl class="${hero.facts}">${QUICK_FACTS.map(fact => `
          <div class="${hero.fact}"><dt class="${hero.term}">${fact.term}</dt><dd class="${hero.detail}">${fact.detail}</dd></div>`).join('')}
        </dl>
      </aside>
    </div>
  </section>
</div></body></html>`

async function measure(layout: Parameters<typeof page>[0], width: number, doubled: boolean) {
  const tab = await browser.newPage({ viewport: { width, height: 900 } })
  try {
    await tab.setContent(page(layout, doubled))
    return await tab.evaluate(() => {
      const box = (id: string) => {
        const { left, right, top, bottom, width } = document.getElementById(id)!.getBoundingClientRect()
        return { left: Math.round(left), right: Math.round(right), top: Math.round(top), bottom: Math.round(bottom), width: Math.round(width) }
      }
      return {
        scrolls: document.documentElement.scrollWidth > innerWidth + 1,
        viewport: innerWidth,
        copy: box('copy'),
        aside: box('aside'),
      }
    })
  } finally {
    await tab.close()
  }
}

// The grid as it shipped: twelve columns from lg at every text size.
const shipped = {
  section: hero.section.replace('@container ', ''),
  grid: 'mx-auto grid max-w-7xl items-start gap-10 lg:grid-cols-12 lg:gap-14',
  copy: 'lg:col-span-7',
  aside: hero.aside.replace('lg:@min-[56rem]:col-span-5', 'lg:col-span-5'),
}

// Pixel positions depend on whether the browser draws a classic scrollbar,
// which takes 15px of the layout on Linux and none on macOS: the shipped aside
// sat at -32px in the audit and -47px on a CI runner. So the layout is compared
// with the shipped grid in the same browser instead of with fixed numbers.
describe('the paper-form hero', () => {
  it('as it shipped, pushed the aside off the page at 200% text', async () => {
    const result = await measure(shipped, 1280, true)
    expect(result.scrolls).toBe(true)
    expect(result.aside.left).toBeLessThan(0)
  })

  it('wraps the aside under the copy at 200% text, inside the page', async () => {
    const result = await measure(hero, 1280, true)
    expect(result.scrolls).toBe(false)
    expect(result.aside.left).toBeGreaterThanOrEqual(0)
    expect(result.aside.right).toBeLessThanOrEqual(result.viewport)
    expect(result.aside.top).toBeGreaterThanOrEqual(result.copy.bottom)
  })

  it('keeps the two columns at the default text size from lg', async () => {
    for (const width of [1024, 1280, 1440]) {
      const result = await measure(hero, width, false)
      expect(result.scrolls, `${width}px`).toBe(false)
      // RTL: the copy on the right, the aside beside it on the left.
      expect(result.aside.right, `${width}px`).toBeLessThan(result.copy.left)
      expect(result.aside.top, `${width}px`).toBe(result.copy.top)
    }
  })

  it('gives the columns the widths the twelve-column grid gave them', async () => {
    for (const width of [1024, 1280, 1440]) {
      const before = await measure(shipped, width, false)
      const after = await measure(hero, width, false)
      expect({ copy: after.copy, aside: after.aside }, `${width}px`).toEqual({ copy: before.copy, aside: before.aside })
    }
  })

  it('stacks below lg, as before', async () => {
    const result = await measure(hero, 1023, false)
    expect(result.scrolls).toBe(false)
    expect(result.aside.top).toBeGreaterThanOrEqual(result.copy.bottom)
  })
})
