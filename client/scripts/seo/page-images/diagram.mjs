// Draws the diagrams inside blog posts (docs/seo/images/README.md, "Figures
// inside blog posts"). Each is an HTML file in ./diagrams, a whole document
// whose [data-diagram] element is the picture, laid out at the width it
// shows at in a post's text and captured at three times that width, in the
// site's own font. It fails rather than draw text too small to read on a
// phone, or anything that spills out of the picture.
import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

import { CLIENT_ROOT, PUBLIC_DIR, diagramSourceFile } from './lib.mjs'

// The widest a diagram shows in a post (pages/blog/[slug].vue), in CSS px,
// and the scale it is captured at: 1200 px wide, the largest file it ships.
export const DIAGRAM_CSS_WIDTH = 400
export const DIAGRAM_SCALE = 3
// Its smallest text, in its own CSS px. On a 360 px phone the post's column
// is 320 px wide, so 17 px shows at 13.6 px there.
export const DIAGRAM_MIN_FONT_SIZE = 17

const RUBIK = `data:font/woff2;base64,${readFileSync(join(PUBLIC_DIR, 'fonts/rubik/Rubik-VariableFont_wght.woff2')).toString('base64')}`
const FONT_FACE = `<style>@font-face { font-family: Rubik; src: url("${RUBIK}") format("woff2"); font-weight: 300 900; font-display: block; }</style>`

/** A diagram's HTML, with the site's font inlined. */
export function diagramHtml(name, { read = file => readFileSync(file, 'utf8') } = {}) {
  const file = diagramSourceFile(name)
  const html = read(file)
  if (!/<head>/i.test(html)) throw new Error(`${relative(CLIENT_ROOT, file)} has no <head>`)
  return html.replace(/<head>/i, head => `${head}${FONT_FACE}`)
}

/** Renders the diagram `name` to a PNG DIAGRAM_SCALE times its CSS size. */
export async function renderDiagram(browser, name) {
  const where = relative(CLIENT_ROOT, diagramSourceFile(name))
  const page = await browser.newPage({ viewport: { width: DIAGRAM_CSS_WIDTH, height: 600 }, deviceScaleFactor: DIAGRAM_SCALE })
  try {
    await page.setContent(diagramHtml(name), { waitUntil: 'load' })
    await page.evaluate(() => document.fonts.ready)
    if (!await page.evaluate(() => document.fonts.check('400 17px Rubik') && document.fonts.check('600 17px Rubik'))) {
      throw new Error(`${where}: the diagram font did not load`)
    }
    const { problem, height } = await page.evaluate(({ width, minimum }) => {
      const root = document.querySelector('[data-diagram]')
      if (!root) return { problem: 'no [data-diagram] element' }
      const box = root.getBoundingClientRect()
      const fail = problem => ({ problem, height: box.height })
      if (box.left !== 0 || box.top !== 0) return fail('it does not start at the top left of the page')
      if (Math.abs(box.width - width) > 0.5) return fail(`it is ${box.width} px wide, not ${width}`)
      for (const element of root.querySelectorAll('*')) {
        const own = [...element.childNodes].filter(node => node.nodeType === Node.TEXT_NODE).map(node => node.textContent).join('').trim()
        if (!own) continue
        const style = getComputedStyle(element)
        if (parseFloat(style.fontSize) < minimum) return fail(`"${own}" is ${style.fontSize}, under ${minimum}px`)
        if (!/^Rubik\b/.test(style.fontFamily.replace(/["']/g, ''))) return fail(`"${own}" is not set in Rubik`)
        const rect = element.getBoundingClientRect()
        if (rect.left < box.left - 0.5 || rect.right > box.right + 0.5 || rect.top < box.top - 0.5 || rect.bottom > box.bottom + 0.5) return fail(`"${own}" spills out of the diagram`)
        if (element.scrollWidth > element.clientWidth + 1 && style.display !== 'inline') return fail(`"${own}" is wider than its box`)
      }
      return { problem: null, height: box.height }
    }, { width: DIAGRAM_CSS_WIDTH, minimum: DIAGRAM_MIN_FONT_SIZE })
    if (problem) throw new Error(`${where}: ${problem}`)
    // The whole picture on the screen, to the last whole pixel.
    const size = { width: DIAGRAM_CSS_WIDTH, height: Math.ceil(height) }
    await page.setViewportSize(size)
    return await page.screenshot({ type: 'png', clip: { x: 0, y: 0, ...size }, animations: 'disabled' })
  } finally {
    await page.close()
  }
}
