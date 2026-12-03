/**
 * A link into a template page stops its target below the sticky navbar.
 *
 * Search results deep-link a template page's HowTo steps (`#howto-step-N`,
 * lib/seo/template-schema.js) and the description's sections (the pages'
 * hasPart urls), the jump-to-section chips link into the description, and the
 * template video guides on /videos link to the page's player
 * (`#template-video`): most are same-page links, and form-101's scroll their
 * target into view.
 * Each of those scrolled the target to the top of the viewport, where the
 * sticky navbar covered its heading. Where a target stops is a question about
 * scrolling, so this loads a page in Chromium with the rule from css/app.css
 * and a navbar built as components/global/Navbar.vue builds it, and measures
 * where the target lands each way.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, type Browser, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const clientRoot = resolve(__dirname, '../..')
const ORIGIN = 'https://formy.test'

// The rule in css/app.css that places link targets.
function landingRule() {
  const css = readFileSync(resolve(clientRoot, 'css/app.css'), 'utf8')
  const start = css.indexOf('/* ── Where in-page links land')
  const end = css.indexOf('}', css.indexOf('scroll-margin-block-start', start))
  const rule = css.slice(start, end + 1)
  if (start < 0 || !rule.includes('.template-description [id]') || !rule.includes('#howto [id]')) {
    throw new Error('css/app.css no longer places in-page link targets the way this test reads it')
  }
  return rule
}

const TARGETS = [
  ['a section of the description', 'work-log-fields'],
  ['a section nested deeper in the description', 'retention'],
  ['the template video', 'template-video'],
  ['the HowTo', 'howto'],
  ['a HowTo step', 'howto-step-2'],
] as const

const filler = (height: number) => `<div style="height: ${height}px"></div>`

// The navbar is a sticky <nav> with a bottom border around an h-16 row.
// The page is tall enough below every target for it to reach its stop.
const html = (rule: string) => `<!doctype html>
<html lang="he" dir="rtl"><head><meta charset="utf-8"><style>
*, ::before, ::after { box-sizing: border-box; }
body { margin: 0; font: 16px/1.5 system-ui, sans-serif; }
#primary-navigation { position: sticky; top: 0; z-index: 40; border-bottom: 1px solid; background: white; }
#primary-navigation > div { height: 4rem; }
.scroll-mt-24 { scroll-margin-top: 6rem; }
${rule}
</style></head><body>
<nav id="primary-navigation" tabindex="-1" aria-label="ניווט ראשי"><div></div></nav>
<main>
  <p>${[...TARGETS.map(([, id]) => id), 'own-margin'].map(id => `<a href="#${id}">${id}</a>`).join(' ')}</p>
  ${filler(1200)}
  <section id="template-video" class="template-video">
    <h2>מדריך וידאו</h2>
    ${filler(900)}
  </section>
  <div class="nf-text template-description">
    <h2 id="work-log-fields">שדות יומן העבודה</h2>
    ${filler(900)}
    <section><div><h3 id="retention">שמירת הרשומות</h3></div></section>
    ${filler(900)}
    <h2 id="own-margin" class="scroll-mt-24">יעד עם שוליים משלו</h2>
    ${filler(900)}
  </div>
  <section id="howto">
    <h2 id="howto-heading">איך ממלאים</h2>
    <ol>
      <li id="howto-step-1">${filler(900)}</li>
      <li id="howto-step-2">${filler(900)}</li>
    </ol>
  </section>
  ${filler(2000)}
</main>
</body></html>`

describe('a link into a template page', () => {
  let browser: Browser

  beforeAll(async () => {
    browser = await chromium.launch()
  })

  afterAll(async () => {
    await browser?.close()
  })

  async function withPage(rule: string, url: string, check: (page: Page) => Promise<void>) {
    const page = await browser.newPage({ viewport: { width: 1024, height: 700 } })
    try {
      await page.route(`${ORIGIN}/**`, route => route.fulfill({ contentType: 'text/html; charset=utf-8', body: html(rule) }))
      await page.goto(url)
      await check(page)
    } finally {
      await page.close()
    }
  }

  // Where the navbar ends and the target starts, in CSS pixels from the top
  // of the viewport. `+ 0` turns the -0 that Math.round makes of a top just
  // above the viewport's edge into 0, which toEqual tells apart.
  const stop = (page: Page, id: string) => page.evaluate(target => ({
    navbar: document.getElementById('primary-navigation')!.getBoundingClientRect().bottom,
    target: Math.round(document.getElementById(target)!.getBoundingClientRect().top) + 0,
    scrolled: scrollY > 0,
  }), id)

  // Follows a same-page link the way a click does. page.click() waits on the
  // browser's input pipeline, which a loaded machine stalls past its timeout.
  const follow = (page: Page, id: string) =>
    page.locator(`a[href="#${id}"]`).evaluate(link => (link as HTMLAnchorElement).click())

  // 5rem: 15px of room below the 65px navbar.
  const BELOW_THE_NAVBAR = { navbar: 65, target: 80, scrolled: true }

  it.each(TARGETS)('stops %s below the navbar, from a search result', async (_label, id) => {
    await withPage(landingRule(), `${ORIGIN}/templates/demo#${id}`, async (page) => {
      await page.waitForFunction(() => scrollY > 0)
      expect(await stop(page, id)).toEqual(BELOW_THE_NAVBAR)
    })
  })

  it.each(TARGETS)('stops %s below the navbar, from a jump-to-section chip', async (_label, id) => {
    await withPage(landingRule(), `${ORIGIN}/templates/demo`, async (page) => {
      await follow(page, id)
      await page.waitForFunction(() => scrollY > 0)
      expect(await stop(page, id)).toEqual(BELOW_THE_NAVBAR)

      await page.evaluate(() => scrollTo(0, 0))
      await page.evaluate(target => document.getElementById(target)!.scrollIntoView({ block: 'start' }), id)
      expect(await stop(page, id)).toEqual(BELOW_THE_NAVBAR)
    })
  })

  it('leaves a target that sets its own scroll margin where it asks to stop', async () => {
    await withPage(landingRule(), `${ORIGIN}/templates/demo`, async (page) => {
      await follow(page, 'own-margin')
      await page.waitForFunction(() => scrollY > 0)
      expect(await stop(page, 'own-margin')).toEqual({ navbar: 65, target: 96, scrolled: true })
    })
  })

  it('needs the rule: without it a target stops under the navbar', async () => {
    await withPage('', `${ORIGIN}/templates/demo#howto-step-2`, async (page) => {
      await page.waitForFunction(() => scrollY > 0)
      expect(await stop(page, 'howto-step-2')).toEqual({ navbar: 65, target: 0, scrolled: true })
    })
  })
})
