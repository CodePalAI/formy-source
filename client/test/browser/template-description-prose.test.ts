/**
 * A template page's prose styles stay on its own description.
 *
 * The page styled its description through `.nf-text`, the class every form
 * text block also carries (BlockRenderer). The form preview on the same page
 * therefore drew a form's headings as the description's small grey label,
 * letter-spaced in Hebrew. A page's unscoped styles are global, and they reach
 * pages the visitor never opened: when NuxtLink prefetches a linked page, Vite
 * adds that page's stylesheet to the document. Copies of the rule in the type
 * and industry pages restyled every template page that way once it had loaded,
 * then stayed for the editor and the next form. Which rule wins is a question
 * about the cascade, so this loads every page's and layout's stylesheet next
 * to css/app.css in a real engine and measures a form text block with and
 * without them.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser } from '@playwright/test'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { compileStyle, parse } from '@vue/compiler-sfc'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'
import { tv } from 'tailwind-variants'

import { textBlockTheme } from '../../lib/forms/themes/text-block.theme.js'

const clientRoot = resolve(__dirname, '../..')

const tailwindCss = async (source: string, from: string) =>
  (await postcss([tailwind({ base: clientRoot })]).process(source, { from })).css

// The CSS a single-file component adds to the document.
async function componentCss(path: string) {
  const { descriptor } = parse(readFileSync(path, 'utf8'), { filename: path })
  return Promise.all(descriptor.styles.map((style, index) => {
    const compiled = compileStyle({
      id: `data-v-${index}`,
      source: style.content,
      filename: path,
      scoped: style.scoped,
      preprocessLang: style.lang as 'scss' | undefined,
    })
    if (compiled.errors.length) throw new Error(compiled.errors.join('\n'))
    return tailwindCss(compiled.code.replace(/@reference\s+(['"])~\//g, `@reference $1${clientRoot}/`), path)
  })).then(sheets => sheets.join('\n'))
}

// Every page and layout, since any of them can link to, and so prefetch,
// another.
const vueFiles = (dir: string): string[] => readdirSync(dir, { withFileTypes: true })
  .flatMap(entry => entry.isDirectory()
    ? vueFiles(join(dir, entry.name))
    : entry.name.endsWith('.vue') ? [join(dir, entry.name)] : [])

// The classes BlockRenderer gives a form's text block, read from the
// component so this test follows it.
function textBlockClasses() {
  const source = readFileSync(resolve(clientRoot, 'components/open/forms/BlockRenderer.vue'), 'utf8')
  const match = source.match(/v-if="block\.type === 'nf-text'[^>]*?\sclass="([^"]+)"/)
  if (!match) throw new Error('BlockRenderer no longer renders a text block the way this test reads it')
  return match[1]!
}

const PROSE = '<h2>פרטי המשתתף</h2><p>שם, גיל וכיתה.</p><ul><li>פרט ראשון</li></ul><h3>אישור הורה</h3>'

const html = (css: string) => `<!doctype html><html lang="he" dir="rtl"><head><style>${css}</style></head><body>
  <div id="block" class="${textBlockClasses()}">
    <div class="text-block ${tv(textBlockTheme)({ size: 'md' }).root()}">
      <div class="text-block-content">${PROSE}</div>
    </div>
  </div>
  <div id="description" class="nf-text template-description">${PROSE}</div>
  <span id="label-size" class="text-sm text-neutral-500">תווית</span>
</body></html>`

const PROPERTIES = [
  'font-size', 'font-weight', 'line-height', 'letter-spacing', 'color', 'text-transform',
  'margin-top', 'margin-bottom', 'list-style-position', 'list-style-type',
] as const

let browser: Browser
let formCss: string
let pagesCss: string

beforeAll(async () => {
  const appCss = resolve(clientRoot, 'css/app.css')
  formCss = [
    await tailwindCss(readFileSync(appCss, 'utf8'), appCss),
    await componentCss(resolve(clientRoot, 'components/forms/core/TextBlock.vue')),
  ].join('\n')
  const files = [...vueFiles(resolve(clientRoot, 'pages')), ...vueFiles(resolve(clientRoot, 'layouts'))]
  expect(files).toContain(resolve(clientRoot, 'pages/templates/[slug].vue'))
  expect(files).toContain(resolve(clientRoot, 'pages/templates/types/[slug].vue'))
  pagesCss = (await Promise.all(files.map(componentCss))).join('\n')
  browser = await chromium.launch()
}, 180_000)

afterAll(async () => {
  await browser?.close()
})

type Styles = Record<string, Record<string, string>>

async function measure(css: string, selectors: string[]): Promise<Styles> {
  const page = await browser.newPage()
  await page.route('**/*', route => route.abort())
  await page.setContent(html(css))
  const styles = await page.evaluate(({ selectors, properties }) => Object.fromEntries(selectors.map((selector) => {
    const style = getComputedStyle(document.querySelector(selector)!)
    return [selector, Object.fromEntries(properties.map(property => [property, style.getPropertyValue(property)]))]
  })), { selectors, properties: [...PROPERTIES] })
  await page.close()
  return styles
}

describe('a template page\'s prose styles', () => {
  it('leave a form text block\'s headings, paragraphs and lists as the form styles them', async () => {
    const block = ['#block', '#block h2', '#block h3', '#block p', '#block ul', '#block li']
    const alone = await measure(formCss, block)
    const afterPages = await measure(`${formCss}\n${pagesCss}`, block)
    expect(afterPages).toEqual(alone)
  })

  it('still draw the description\'s headings as its small grey label, never letter-spaced in Hebrew', async () => {
    const styles = await measure(`${formCss}\n${pagesCss}`, ['#description h2', '#block h2', '#label-size'])
    const label = styles['#description h2']!
    expect(label['font-size']).toBe(styles['#label-size']!['font-size'])
    expect(label.color).toBe(styles['#label-size']!.color)
    expect(label['font-weight']).toBe('400')
    expect(['0px', 'normal']).toContain(label['letter-spacing'])
    expect(label['font-size']).not.toBe(styles['#block h2']!['font-size'])
  })
})
