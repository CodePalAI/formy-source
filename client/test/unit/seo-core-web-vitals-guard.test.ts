import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { selfHostedFontFamilies } from '../../scripts/self-hosted-font-families.mjs'
import { FEATURE_HERO_SCREENSHOTS } from '../../data/seo/feature-hero-screenshots.js'

/**
 * Core Web Vitals regression guard (CLS + LCP stability).
 *
 * Production lab audits (throttled Slow 4G + 4x CPU, 390x844 mobile) on the
 * money pages all pass comfortably:
 *   /                              LCP 747 ms · CLS 0.00
 *   /templates                     LCP 202 ms · CLS 0.00
 *   /templates/form-101            LCP 696 ms · CLS 0.00
 *   /features/digital-signature    LCP 104 ms · CLS 0.00
 *
 * Those numbers were NOT free. The homepage hero once shipped a catastrophic
 * ~0.897 CLS that surfaced only under throttling and was traced to a single
 * `features.inlineStyles: false` flag — i.e. an ordinary, well-intentioned
 * config change silently re-introduced a top-of-funnel layout shift that no
 * one noticed until a manual PageSpeed audit. The fixes below (selective
 * critical-CSS inlining, font auto-preload suppression, an explicit subset
 * preload, metric-matched fallback faces, and an immutable `/_nuxt` cache)
 * are load-bearing for CWV but are easy to undo by accident.
 *
 * These source-read assertions exist so any edit that removes a CWV
 * protection fails CI deterministically (no browser / network needed),
 * instead of regressing in the field where Google's page-experience signal
 * and real users pay for it.
 */

const read = (relativePath: string) =>
  readFileSync(resolve(__dirname, relativePath), 'utf8')

const nuxtConfig = read('../../nuxt.config.ts')
const appVue = read('../../app.vue')
const fontsCss = read('../../css/fonts.css')
const appCss = read('../../css/app.css')
const digitalSignaturePage = read('../../pages/features/digital-signature.vue')

describe('CWV guard — hero CLS: selective critical-CSS inlining', () => {
  it('keeps inlineStyles as a function scoped to landing components', () => {
    // The root cause of the historical homepage CLS 0.897: with
    // inlineStyles:false the landing hero's scoped CSS shipped in a route
    // chunk injected ~5 s into a throttled load, so the hero rendered ~3x
    // too tall then collapsed. A function that inlines only landing
    // components fixes the hero while keeping every other route on the
    // cacheable-link strategy (avoids re-inlining ~300 KB everywhere).
    expect(nuxtConfig).toMatch(/inlineStyles:\s*\(id\)\s*=>/)
    expect(nuxtConfig).toContain('/components/landing/')
  })

  it('never reverts inlineStyles to a blanket false or true', () => {
    expect(nuxtConfig).not.toMatch(/inlineStyles:\s*false/)
    expect(nuxtConfig).not.toMatch(/inlineStyles:\s*true/)
  })
})

describe('CWV guard — font-swap CLS + critical-path bandwidth', () => {
  it('suppresses @nuxt/fonts auto-preload of the full variable face', () => {
    // @nuxt/fonts otherwise auto-injects a preload for the 110 KB full
    // Rubik face onto every page's critical path. We preload only the
    // 44 KB subset explicitly (below); the full face only covers rare
    // out-of-subset glyphs and must be fetched on demand.
    expect(nuxtConfig).toMatch(
      /fonts:\s*\{[\s\S]*?defaults:\s*\{[\s\S]*?preload:\s*false/
    )
  })

  it('keeps @nuxt/fonts from re-declaring any family fonts.css self-hosts', () => {
    // For a family a stylesheet uses without declaring it, @nuxt/fonts
    // injects its own faces into that stylesheet: whole files, no
    // unicode-range. A scoped `font-family: Rubik` put them in a CSS chunk
    // that route prefetch loads after hydration. Declared last, they won
    // over fonts.css, so all text fell back and re-wrapped twice (CLS 0.26
    // on the template pages). Every fonts.css family must stay opted out.
    const declared = [...fontsCss.matchAll(/font-family:\s*"([^"]+)"/g)].map(([, name]) => name)
    expect(selfHostedFontFamilies()).toEqual([...new Set(declared)])
    expect(selfHostedFontFamilies()).toEqual(expect.arrayContaining(['Rubik', 'Heebo', 'Inter']))
    expect(nuxtConfig).toMatch(
      /fonts:\s*\{[\s\S]*?families:\s*selfHostedFontFamilies\(\)\.map\(\(name\)\s*=>\s*\(\{\s*name,\s*provider:\s*'none'\s*\}\)\)/
    )
  })

  it('leaves @nuxt/fonts only its local provider, so a build fetches no font', () => {
    // Each remote provider downloads its catalogue when a build starts, used
    // or not, and Google's sometimes made the build wait and retry. Every
    // family is in fonts.css, so none of them is needed.
    const fontsOption = nuxtConfig.match(/^ {4}fonts:\s*\{[\s\S]*?^ {4}\},$/m)?.[0] ?? ''
    expect(fontsOption).toMatch(/^ {8}provider:\s*'local',$/m)
    expect(fontsOption).not.toMatch(/providers:/)
    expect(selfHostedFontFamilies()).toContain('JetBrains Mono')
  })

  it('reads only @font-face rules, not comments or other declarations', () => {
    const css = `
      /* @font-face { font-family: "Commented"; } */
      body { font-family: "Body Only"; }
      @font-face { font-family: 'Single'; src: url(a.woff2); }
      @font-face { src: url(b.woff2); font-family: Bare; }
      @font-face { font-family: "Single"; src: url(c.woff2); }
    `
    expect(selfHostedFontFamilies(css)).toEqual(['Single', 'Bare'])
  })

  it('preloads the Rubik Hebrew+Latin subset (not the full variable font)', () => {
    expect(appVue).toContain("key: 'preload-rubik'")
    expect(appVue).toContain('/fonts/rubik/Rubik-Hebrew-Latin-subset.woff2')
    expect(appVue).toMatch(/rel:\s*'preload'/)
    expect(appVue).toMatch(/as:\s*'font'/)
    expect(appVue).toMatch(/type:\s*'font\/woff2'/)
    expect(appVue).toContain("crossorigin: 'anonymous'")
    // The full 110 KB variable face must never be added to app.head as a
    // preload — that is the wasteful hint we deliberately removed.
    expect(appVue).not.toContain('Rubik-VariableFont_wght.woff2')
  })

  it('keeps metric-override fallback faces for Rubik and Heebo', () => {
    // Local("Arial") sized to the web font's box so the pre-swap fallback
    // occupies the same line box, minimising swap reflow.
    for (const family of ['Rubik Fallback', 'Heebo Fallback']) {
      const face = new RegExp(
        `font-family:\\s*"${family}"[\\s\\S]*?\\}`,
        'i'
      ).exec(fontsCss)?.[0]
      expect(face, `${family} @font-face missing`).toBeTruthy()
      expect(face!).toMatch(/size-adjust:\s*\d/)
      expect(face!).toMatch(/ascent-override:\s*\d/)
      expect(face!).toMatch(/descent-override:\s*\d/)
    }
  })

  it('sizes "Rubik Fallback" per weight band to the width Rubik draws, keeping its line box', () => {
    // Rubik widens with weight far more than Arial, so one size-adjust
    // cannot fit every weight. The old single 140.91% face (an OS/2
    // xAvgCharWidth ratio) drew text ~35% wider than Rubik, so nearly every
    // paragraph re-wrapped when Rubik swapped in.
    const faces = [...fontsCss.matchAll(/@font-face\s*\{[^}]*\}/g)]
      .map(([face]) => face)
      .filter((face) => /font-family:\s*"Rubik Fallback"/.test(face))
    const percent = (face: string, descriptor: string) =>
      Number(new RegExp(`${descriptor}:\\s*([\\d.]+)%`).exec(face)?.[1])
    const bands = faces
      .map((face) => {
        const [, from, to] = /font-weight:\s*(\d+)\s+(\d+)\s*;/.exec(face) ?? []
        return { face, from: Number(from), to: Number(to) }
      })
      .sort((a, b) => a.from - b.from)

    // Every weight maps to exactly one face, so bold is never synthesized.
    expect(bands.map(({ from, to }) => [from, to])).toEqual([
      [1, 449],
      [450, 549],
      [550, 1000],
    ])
    // Bold text draws with real Arial Bold, not Arial thickened by the browser.
    expect(bands[2].face).toMatch(/src:\s*local\("Arial Bold"\)/)
    for (const { face } of bands.slice(0, 2)) {
      expect(face).toMatch(/src:\s*local\("Arial"\);/)
    }
    for (const { face } of bands) {
      const size = percent(face, 'size-adjust')
      expect(size).toBeGreaterThanOrEqual(100)
      expect(size).toBeLessThanOrEqual(110)
      // Rubik's ascent 935 and descent 250 per 1000 em, after the size-adjust.
      expect((size * percent(face, 'ascent-override')) / 100).toBeCloseTo(93.5, 1)
      expect((size * percent(face, 'descent-override')) / 100).toBeCloseTo(25, 1)
      expect(percent(face, 'line-gap-override')).toBe(0)
    }
  })

  it('wires the fallback faces into --font-sans right after each web font', () => {
    // Order matters: the fallback must immediately follow its web font so
    // the browser uses the metric-matched face during the swap window.
    expect(appCss).toMatch(
      /--font-sans:\s*Rubik,\s*"Rubik Fallback",\s*Heebo,\s*"Heebo Fallback"/
    )
  })
})

describe('CWV guard — repeat-visit caching', () => {
  it('serves hashed /_nuxt assets with an immutable long-lived cache', () => {
    // Amplify does not auto-cache /_nuxt/** (was TTL=0); this routeRule
    // restores a 1-year immutable cache for the hashed JS/CSS bundles.
    expect(nuxtConfig).toMatch(
      /'\/_nuxt\/\*\*':\s*\{\s*headers:\s*\{[^}]*max-age=31536000[^}]*immutable/
    )
  })
})

describe('CWV guard — LCP image stability on the digital-signature money page', () => {
  it('renders the hero image with reserved dimensions and a high-priority hint', () => {
    // An LCP/hero image without intrinsic width+height is a classic CLS
    // source; eager loading + fetchpriority="high" keep its LCP fast. One <img>
    // tag, so the byline avatar placed before the hero isn't swept in.
    const heroImg = digitalSignaturePage.match(
      /<img\b[^>]*\bfetchpriority="high"[^>]*>/
    )?.[0]
    expect(heroImg, 'high-priority hero <img> not found').toBeTruthy()
    expect(heroImg!).toMatch(/\bwidth="\d+"/)
    expect(heroImg!).toMatch(/\bheight="\d+"/)
    expect(heroImg!).toMatch(/loading="eager"/)
  })
})

/*
 * ----------------------------------------------------------------------------
 * Extension (2026-06-29): guard the newer /tools and hub money pages too.
 *
 * The original guard above locked the global font/CSS/cache protections plus
 * the digital-signature hero. Since then the product grew a /tools/* family of
 * interactive calculators and signature canvases, and the template/feature hubs
 * now drive a large share of organic landings. Those pages sit at GSC positions
 * 18-55 where Core Web Vitals act as a ranking tiebreaker, so they must not
 * ship the two regressions that are easiest to introduce by accident:
 *
 *   1. A <ClientOnly> interactive tool with no space-reserving fallback — the
 *      widget pops in on hydration and shoves the page down (CLS). web.dev:
 *      reserve space up front for content that arrives after first paint.
 *   2. An above-the-fold hero/cover image with no fetchpriority/eager hint —
 *      the LCP element waits in the network queue (a production trace measured
 *      a ~449 ms load-delay on the /templates/form-101 cover before this fix).
 *
 * Update (2026-07-31, row 57): no tool page uses <ClientOnly> any more. Every
 * /tools/{slug} page now renders its widget server-side, which is the stronger
 * form of protection #1 — there is no hydration gap left to reserve space for,
 * and the tool is in the HTML Google indexes instead of a "טוען…" placeholder.
 * The fallback assertion is kept as a net for any future reintroduction; the
 * SSR contract itself is enforced by test/nuxt/tools-page-ssr-contract.spec.ts.
 * ----------------------------------------------------------------------------
 */

const readToolPage = (file: string) => read(`../../pages/tools/${file}`)
const toolPages = readdirSync(resolve(__dirname, '../../pages/tools')).filter(
  (file) => file.endsWith('.vue') && file !== 'index.vue'
)
const clientOnlyToolPages = toolPages.filter((file) =>
  readToolPage(file).includes('<ClientOnly>')
)

describe('CWV guard — tool pages reserve space for client-only hydration (CLS)', () => {
  it('actually has tool pages to check', () => {
    // Guards the guard: if the directory ever moves, the assertions below would
    // silently pass on an empty set. Fail loudly instead.
    expect(toolPages.length, 'expected pages/tools/*.vue to exist').toBeGreaterThan(0)
  })

  it.each(toolPages)(
    '%s renders its tool inline so there is no hydration pop-in at all',
    (file) => {
      const src = readToolPage(file)
      expect(
        src,
        `${file}: a <ClientOnly> tool is absent from the server HTML (SEO) and pops in on hydration (CLS). Render it inline instead — see test/nuxt/tools-page-ssr-contract.spec.ts`
      ).not.toContain('<ClientOnly')
      expect(src, `${file}: no <Tools*> widget found`).toMatch(/<Tools[A-Za-z0-9]+[\s/>]/)
    }
  )

  it.each(clientOnlyToolPages)(
    '%s ships a space-reserving #fallback for its <ClientOnly> tool',
    (file) => {
      const src = readToolPage(file)
      expect(
        src,
        `${file}: <ClientOnly> tool without a <template #fallback>`
      ).toContain('#fallback')
      // The fallback must reserve vertical space via an explicit min-height so
      // the tool's late client-side mount does not shift the content below it.
      expect(
        /min-h-\[\d+px\]/.test(src),
        `${file}: the #fallback must reserve height with a min-h-[NNNpx] class (CLS protection on hydration)`
      ).toBe(true)
    }
  )
})

// Static hero/cover images that are the LCP element on their money page. Each
// must reserve its box (width+height) and be prioritised (eager + high) so it
// is not lazily queued behind other requests. digital-signature has its own
// dedicated assertion above; these are the remaining high-traffic siblings.
const staticHeroImagePages = [
  'pages/features/send-for-signature.vue',
  'pages/templates/israeli-government-forms.vue',
]

describe('CWV guard — LCP hero image contract on the sibling money pages', () => {
  it.each(staticHeroImagePages)(
    '%s prioritises its hero <img> with reserved dimensions',
    (relativePath) => {
      const src = read(`../../${relativePath}`)
      // One <img> tag, so an avatar placed before the hero isn't swept in.
      const heroImg = src.match(/<img\b[^>]*\bfetchpriority="high"[^>]*>/)?.[0]
      expect(
        heroImg,
        `${relativePath}: high-priority hero <img> not found`
      ).toBeTruthy()
      expect(heroImg!, `${relativePath}: hero <img> missing width`).toMatch(
        /\bwidth="\d+"/
      )
      expect(heroImg!, `${relativePath}: hero <img> missing height`).toMatch(
        /\bheight="\d+"/
      )
      expect(
        heroImg!,
        `${relativePath}: hero <img> must load eagerly (it is the LCP element)`
      ).toMatch(/loading="eager"/)
    }
  )
})

// The capability heroes of the /features/* pages (SEO + GEO plan item #34):
// each is the page's LCP element, so it reserves its box at the file's own
// size, loads eagerly with a high priority, and offers its AVIF/WebP copies
// (CaptureSources, with the hero column's sizes) before the JPEG.
// test/unit/feature-hero-screenshots.test.ts checks the files themselves.
describe('CWV guard — LCP capability heroes on the feature pages', () => {
  const heroes = Object.entries(FEATURE_HERO_SCREENSHOTS) as Array<[string, { width: number, height: number }]>

  it('has heroes to check', () => {
    expect(heroes.length).toBeGreaterThan(0)
  })

  it.each(heroes)('%s prioritises its hero with its own width and height', (route, shot) => {
    const src = read(`../../pages${route}.vue`)
    // One <img> tag, so a byline avatar placed before the hero isn't swept in.
    const heroImg = src.match(/<img\b[^>]*\bfetchpriority="high"[^>]*>/)?.[0]
    expect(heroImg, `${route}: high-priority hero <img> not found`).toBeTruthy()
    expect(heroImg!).toContain(`width="${shot.width}"`)
    expect(heroImg!).toContain(`height="${shot.height}"`)
    expect(heroImg!).toMatch(/loading="eager"/)
    expect(src.slice(0, src.indexOf(heroImg!))).toMatch(/<CaptureSources\s+:jpg="heroShot\.jpg"\s+:webp="heroShot\.webp"\s+sizes="[^"]+"\s*\/>\s*$/)
    // Only one image on the page asks for a high priority.
    expect(src.match(/fetchpriority="high"/g)).toHaveLength(1)
  })
})

describe('CWV guard — LCP image on the template pages', () => {
  const slugPage = read('../../pages/templates/[slug].vue')
  // A cover file's <img>: the header's picture on every screen.
  const coverImg = slugPage.match(/<img\b[^>]*data-testid="template-hero-cover"[^>]*>/)?.[0]
  // With no header picture, a phone's first picture is the form's own figure in
  // the preview's server box (docs/seo/images/README.md, "The template header").
  const standInImg = slugPage.match(/<img\b[^>]*:src="previewStandIn\.src"[^>]*>/)?.[0]

  it('prioritises the header cover and the phone stand-in, the LCP images', () => {
    // fetchpriority="high" + eager loading remove the ~449 ms network
    // load-delay a production trace measured on /templates/form-101's hero. The
    // page also preloads each from <head>, so neither is queued behind the
    // module preloads; test/nuxt/template-hero-preload.spec.ts pins that the
    // preload and the <img> request one identical file.
    for (const [name, img] of [['cover', coverImg], ['stand-in', standInImg]] as const) {
      expect(img, `template ${name} <img> not found`).toBeTruthy()
      expect(img!, name).toMatch(/fetchpriority="high"/)
      expect(img!, name).toMatch(/loading="eager"/)
    }
  })

  it('never shows the cover and the stand-in on one page', () => {
    // One image per page asks for a high priority: the stand-in only where the
    // header has no picture.
    expect(slugPage).toMatch(/const previewStandInFigure = computed\(\(\) => \(\s*templateFigure\.value\s*(?:&& !previewStandInRemoved\.value\s*)?&& !templateHeaderMedia\.value/)
    expect(slugPage).toMatch(/const templateHeaderMedia = computed\(\(\) => \(\s*templateVideo\.value\?\.placement === 'hero' \|\| Boolean\(templateHeroCover\.value\)/)
  })

  it('shows the stand-in only in the server\'s HTML and its hydration', () => {
    // A visit from another page of the site renders the live form at once; a
    // picture there would only cost a download.
    expect(slugPage).toContain('const previewStandInRemoved = ref(!(import.meta.server || nuxtApp.isHydrating))')
  })

  it('reserves both boxes before the image loads (CLS)', () => {
    // The cover fills an aspect-ratio box; the stand-in carries the figure's
    // own width and height, so its box is the picture's from the first frame.
    expect(coverImg!, 'cover <img> should fill its positioned container').toContain('absolute inset-0')
    expect(slugPage, 'cover image must sit in an aspect-ratio box to reserve space').toContain('aspect-[4/3]')
    expect(standInImg!).toMatch(/:width="previewStandIn\.width"/)
    expect(standInImg!).toMatch(/:height="previewStandIn\.height"/)
    expect(standInImg!).toContain('h-auto w-full')
  })

  it('fetches the stand-in on a phone only', () => {
    // From sm up the preview is a card whose server box stays blank, and the
    // picture's first source is an empty image, so a wide screen downloads
    // nothing; the preload carries the opposite media query.
    const at = slugPage.indexOf(standInImg!)
    const picture = slugPage.slice(slugPage.lastIndexOf('<picture>', at), at)
    expect(picture).toMatch(/^<picture>\s*<source\s+:media="PREVIEW_STAND_IN_WIDE"\s+:srcset="EMPTY_IMAGE"\s*>/)
    expect(slugPage).toContain("const PREVIEW_STAND_IN_WIDE = '(min-width: 40rem)'")
    expect(slugPage).toContain('media: `not all and ${PREVIEW_STAND_IN_WIDE}`')
  })

  it('fades the stand-in out at an even rate', () => {
    // tokens.css redefines ease-out to drop most of the opacity in the first
    // two frames, so at 360 and 430 px the re-wrap looked like a jump.
    const standIn = slugPage.match(/<div\s+v-if="previewStandIn"\s+class="([^"]*)"/)?.[1]
    expect(standIn, 'stand-in wrapper not found').toBeTruthy()
    expect(standIn!.split(/\s+/)).toEqual(expect.arrayContaining(['transition-opacity', 'duration-150', 'ease-linear']))
  })

  it('times the loading cue from first paint', () => {
    // A page's <style> arrives with the route's CSS at hydration, which the
    // server HTML does not link: the pill showed at first paint, vanished when
    // that CSS landed and faded back 1.5s later. app.css loads before paint.
    const appCss = read('../../css/app.css')
    expect(appCss).toMatch(/\.template-preview-loading\s*\{\s*animation:\s*template-preview-loading-in\s+200ms\s+ease-out\s+1\.5s\s+both;\s*\}/)
    expect(appCss).toMatch(/@keyframes template-preview-loading-in\s*\{\s*from\s*\{\s*opacity:\s*0;\s*\}\s*\}/)
    const pageStyle = slugPage.slice(slugPage.lastIndexOf('<style'))
    expect(pageStyle).not.toContain('template-preview-loading')
    expect(slugPage).toMatch(/class="template-preview-loading pointer-events-none absolute inset-x-0 top-2\.5\b/)
  })
})

describe('CWV guard — LCP card cover on the template type hubs', () => {
  const card = read('../../components/pages/templates/SingleTemplate.vue')
  const list = read('../../components/pages/templates/TemplatesList.vue')
  const typesHub = read('../../pages/templates/types/[slug].vue')
  const cover = card.match(/<img\b[^>]*data-testid="template-card-cover"[^>]*>/)?.[0]
  // A template without a cover shows its form instead (template-thumbs.js).
  const thumb = card.match(/<img\b[^>]*data-testid="template-card-thumb"[^>]*>/)?.[0]

  it('loads the first card image eagerly at high priority on /templates/types/*', () => {
    // On a phone the grid starts inside the first viewport of a type hub, so
    // the first card's image is the LCP element. Lazy-loaded, it waited for
    // layout: Lighthouse (mobile) measured a ~4.1 s load delay on
    // /templates/types/event_registration_forms in November 2026, where the
    // first card had no cover and showed a catalog photo.
    expect(typesHub).toMatch(/<templates-list[^>]*\bprioritize-first-card\b/)
    expect(list).toContain(':priority="prioritizeFirstCard && index === 0"')
    expect(cover, 'card cover <img> not found').toBeTruthy()
    expect(thumb, 'card thumbnail <img> not found').toBeTruthy()
    for (const img of [cover!, thumb!]) {
      expect(img).toContain(`:loading="priority ? 'eager' : 'lazy'"`)
      expect(img).toContain(`:fetchpriority="priority ? 'high' : undefined"`)
    }
  })

  it('keeps every other card image lazy', () => {
    // /templates and the industry hubs open with a hero, so their grid (and
    // every card after the first on a type hub) starts below the fold.
    expect(list).toMatch(/prioritizeFirstCard:\s*\{\s*type: Boolean,\s*default: false,/)
    expect(card).toMatch(/priority:\s*\{\s*type: Boolean,\s*default: false,/)
  })
})
