import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { chromium, firefox, webkit, type Browser } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compileTemplate, parse } from '@vue/compiler-sfc'
import { NodeTypes, type ElementNode } from '@vue/compiler-core'
import { build } from 'esbuild'
import postcss from 'postcss'
import tailwind from '@tailwindcss/postcss'

const clientRoot = resolve(__dirname, '../..')
const engine = [chromium, firefox, webkit].find(candidate =>
  candidate.name() === (process.env.FORM_LOGO_BROWSER || 'chromium'),
)
if (!engine) throw new Error('Unknown FORM_LOGO_BROWSER')
let browser: Browser
let css: string
let bundle: string

type Layout = 'classic' | 'focused'
type FixtureOptions = {
  layout?: Layout
  viewport?: number
  container?: number
  direction?: 'rtl' | 'ltr'
  preview?: boolean
  iframe?: boolean
  cover?: boolean
  formWidth?: 'centered' | 'full'
  imageWidth?: number
  imageHeight?: number
  imageFormat?: 'svg' | 'png' | 'jpeg'
  fontSize?: number
  coverSettings?: Record<string, unknown> | null
  logoSettings?: Record<string, unknown> | null
}

function hasCondition(node: ElementNode, expression: string) {
  return node.props.some(prop =>
    prop.type === NodeTypes.DIRECTIVE
    && prop.name === 'if'
    && prop.exp?.type === NodeTypes.SIMPLE_EXPRESSION
    && prop.exp.content === expression,
  )
}

function openingTag(node: ElementNode) {
  return node.loc.source.slice(0, node.loc.source.indexOf('>') + 1)
}

// Compile the real branding markup and its containing form, not copied CSS
// classes. Unrelated questions are replaced with a fixed-height placeholder.
function brandingTemplate(layout: Layout) {
  const filename = resolve(clientRoot, `components/open/forms/${layout === 'classic' ? 'OpenForm' : 'OpenFormFocused'}.vue`)
  const { descriptor } = parse(readFileSync(filename, 'utf8'), { filename })
  const form = descriptor.template?.ast?.children.find(
    (node): node is ElementNode => node.type === NodeTypes.ELEMENT && node.tag === 'form',
  )
  if (!form) throw new Error(`Missing form template in ${filename}`)

  const children = form.children.filter((node): node is ElementNode => node.type === NodeTypes.ELEMENT)
  const branding = children.filter(node => layout === 'classic'
    ? hasCondition(node, 'showBrandingMedia')
    : hasCondition(node, 'form.logo_picture') || hasCondition(node, 'form.cover_picture'),
  )
  if (!branding.length) throw new Error(`Missing branding template in ${filename}`)

  const body = children.find(node => node.props.some(prop =>
    prop.type === NodeTypes.ATTRIBUTE && prop.name === 'class'
    && prop.value?.content.includes('@container w-full mx-auto px-4'),
  ))
  if (layout === 'classic' && !body) throw new Error('Missing classic form body')

  const bodyTag = body ? openingTag(body).replace('<div', '<div data-form-body') : '<div data-form-body>'
  const { code, errors } = compileTemplate({
    filename,
    id: `logo-${layout}`,
    source: `${openingTag(form)}${branding.map(node => node.loc.source).join('')}
      ${bodyTag}<div style="height:200px"></div></div></form>`,
  })
  if (errors.length) throw new Error(errors.join('\n'))
  return code
}

beforeAll(async () => {
  const templates = new Map([
    ['classic', brandingTemplate('classic')],
    ['focused', brandingTemplate('focused')],
  ])
  const result = await build({
    stdin: {
      resolveDir: clientRoot,
      contents: `
        import { createApp, h } from 'vue'
        import { render as classic } from 'logo:classic'
        import { render as focused } from 'logo:focused'
        import {
          coverHeightClass,
          coverMediaImage,
          logoAlignClass,
          logoSizeClass,
        } from './lib/forms/branding.js'
        let app
        const image = (width, height, format = 'svg') => {
          if (format !== 'svg') {
            const canvas = document.createElement('canvas')
            canvas.width = width
            canvas.height = height
            const context = canvas.getContext('2d')
            context.fillStyle = '#d88c23'
            context.fillRect(0, 0, width, height)
            return canvas.toDataURL('image/' + format)
          }
          return 'data:image/svg+xml,' + encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height
            + '"><rect width="100%" height="100%" fill="#d88c23"/></svg>'
          )
        }
        window.renderLogoFixture = (options) => {
          app?.unmount()
          const logo = image(options.imageWidth ?? 541, options.imageHeight ?? 177, options.imageFormat)
          const cover = options.cover ? image(1600, 400) : null
          app = createApp({
            render: options.layout === 'focused' ? focused : classic,
            setup: () => {
              // Derive the branding bindings from the real helper rather than
              // restating the class names, so a changed mapping is caught here
              // instead of silently rendering a band of the wrong height.
              const form = {
                logo_picture: logo,
                cover_picture: cover,
                width: options.formWidth ?? 'centered',
                cover_settings: options.coverSettings ?? null,
                logo_settings: options.logoSettings ?? null,
              }
              return {
                form,
                showBrandingMedia: true,
                formDirection: options.direction ?? 'rtl',
                isPreviewMode: !!options.preview,
                isIframe: !!options.iframe,
                coverMedia: coverMediaImage(form),
                coverBandHeightClass: coverHeightClass(form.cover_settings),
                logoHeightClass: logoSizeClass(form.logo_settings),
                logoAlignmentClass: logoAlignClass(
                  form.logo_settings,
                  options.layout === 'focused' ? 'wide' : 'narrow',
                ),
                // The reposition overlay is editor-only; a respondent's form
                // never injects it, so the fixture renders without it.
                brandingEdit: null,
              }
            },
          })
          app.config.globalProperties.$t = (key) => key
          app.component('BlockMediaLayout', {
            props: {
              image: {},
              imgClass: {},
              alt: {},
              // The real component's default: space reserved for a block image
              // that has no height of its own.
              fallbackHeight: { default: '12rem' },
            },
            // Mirrors the real component's box: a wrapper that fills its
            // parent, with \`fallbackHeight\` reserved as a \`min-height\`. A
            // cover band supplies its own height and must opt out of that floor.
            setup: (props) => () => h('div', {
              class: 'relative w-full h-full',
              style: props.fallbackHeight === null || props.fallbackHeight === undefined || props.fallbackHeight === ''
                ? {}
                : { minHeight: typeof props.fallbackHeight === 'number' ? props.fallbackHeight + 'px' : props.fallbackHeight },
            }, [h('img', { src: props.image.url, class: props.imgClass, alt: props.alt })]),
          })
          app.mount('#app')
        }
      `,
    },
    bundle: true,
    write: false,
    format: 'iife',
    plugins: [{
      name: 'respondent-branding-templates',
      setup(builder) {
        builder.onResolve({ filter: /^logo:/ }, args => ({
          path: args.path.slice(5),
          namespace: 'logo',
        }))
        builder.onLoad({ filter: /.*/, namespace: 'logo' }, args => {
          const contents = templates.get(args.path)
          if (!contents) throw new Error(`Unknown logo template: ${args.path}`)
          return { contents, resolveDir: clientRoot }
        })
      },
    }],
    define: {
      'process.env.NODE_ENV': '"production"',
      __VUE_OPTIONS_API__: 'true',
      __VUE_PROD_DEVTOOLS__: 'false',
      __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
    },
  })
  bundle = result.outputFiles[0].text
  const stylesheet = resolve(clientRoot, 'css/app.css')
  css = (await postcss([tailwind({ base: clientRoot })])
    .process(readFileSync(stylesheet, 'utf8'), { from: stylesheet })).css
  browser = await engine.launch()
}, 120_000)

afterAll(async () => {
  await browser?.close()
})

declare global {
  interface Window {
    renderLogoFixture: (options: FixtureOptions) => void
  }
}

async function render(options: FixtureOptions = {}) {
  const viewport = options.viewport ?? 1280
  const page = await browser.newPage({ viewport: { width: viewport, height: 800 } })
  await page.route('**/*', route => route.abort())
  await page.setContent(`<!doctype html><html dir="${options.direction ?? 'rtl'}" style="font-size:${options.fontSize ?? 16}px">
    <head><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head>
    <body><div id="app" class="@container" style="width:${options.container ?? viewport}px;height:600px"></div></body>
    </html>`)
  await page.addScriptTag({ content: bundle })
  await page.evaluate(options => window.renderLogoFixture(options), options)
  return page
}

async function measure(options: FixtureOptions = {}) {
  const page = await render(options)
  try {
    const logo = page.getByAltText('forms.logo_alt', { exact: true })
    await logo.evaluate((element: HTMLImageElement) => element.decode())
    const dimensions = await logo.evaluate((element: HTMLImageElement, source) => {
      const box = element.getBoundingClientRect()
      const frame = element.closest('form')!.getBoundingClientRect()
      const body = document.querySelector('[data-form-body]')!.getBoundingClientRect()
      // object-contain can paint a tiny wordmark inside a large square box.
      // Measuring only the img element would miss the reported regression.
      // WebKit reports rounded rendered dimensions as an SVG's natural size.
      // The fixture's source dimensions remain exact in every engine.
      const scale = Math.min(box.width / source.width, box.height / source.height)
      return {
        objectFit: getComputedStyle(element).objectFit,
        width: source.width * scale,
        height: source.height * scale,
        left: box.left,
        right: box.right,
        bottom: box.bottom,
        bodyTop: body.top,
        centerX: (box.left + box.right) / 2,
        bodyCenterX: (body.left + body.right) / 2,
        formCenterX: (frame.left + frame.right) / 2,
        frameLeft: frame.left,
        frameRight: frame.right,
      }
    }, { width: options.imageWidth ?? 541, height: options.imageHeight ?? 177 })
    expect(dimensions.objectFit).toBe('contain')
    return dimensions
  } finally {
    await page.close()
  }
}

describe(`${engine.name()} respondent logo sizing and alignment`, () => {
  it.each([
    ['short', 'short', 160],
    ['default medium', null, 224],
    ['tall', 'tall', 320],
  ] as const)('paints a %s cover at exactly its band height', async (_label, height, expected) => {
    const page = await render({ cover: true, coverSettings: height ? { height } : null })
    try {
      const measured = await page.getByAltText('forms.cover_image_alt').evaluate((image) => {
        const band = document.getElementById('cover-picture')!
        return {
          band: band.getBoundingClientRect().height,
          image: image.getBoundingClientRect().height,
        }
      })
      expect(measured.band).toBeCloseTo(expected, 1)
      // `BlockMediaLayout` reserves a 12rem (192px) `min-height` for block
      // images that have no height of their own. A cover band has one, and for
      // `short` that floor is taller than the band — the image would paint past
      // the crop the author framed, and the editor overlay would measure a
      // frame the respondent never sees.
      expect(measured.image).toBe(measured.band)
    } finally { await page.close() }
  })

  it.each(['classic', 'focused'] as const)('leaves the %s respondent cover inert to the pointer', async (layout) => {
    // Without the reposition overlay there is nothing on a cover to interact
    // with, and a hit-testable band lets a respondent drag or select the image
    // — and, in the focused layout, swallows clicks on the background.
    const page = await render({ layout, cover: true })
    try {
      const hit = await page.getByAltText('forms.cover_image_alt').evaluate((image) => {
        // The classic band is `#cover-picture`; the focused cover is the
        // fullscreen backdrop that is the form's own child.
        let node: HTMLElement = image
        while (node.parentElement && node.parentElement.tagName !== 'FORM') node = node.parentElement
        const cover = document.getElementById('cover-picture') ?? node
        const frame = image.closest('form')!.getBoundingClientRect()
        const target = document.elementFromPoint(frame.left + 8, frame.top + 8)
        return { tag: target?.tagName ?? null, inCover: Boolean(target && cover.contains(target)) }
      })
      expect(hit.inCover).toBe(false)
      expect(hit.tag).not.toBe('IMG')
    } finally { await page.close() }
  })

  // Synthetic artwork with the reported image's 541:177 aspect ratio.
  it.each([1280, 390, 320])('keeps a wide logo readable at a %ipx viewport', async (viewport) => {
    const logo = await measure({ viewport })
    expect(logo.width).toBeCloseTo(240, 0)
    expect(logo.height).toBeGreaterThan(70)
    expect(logo.bodyTop).toBeGreaterThanOrEqual(logo.bottom)
    expect(logo.centerX).toBeCloseTo(logo.bodyCenterX, 0)
  })

  it.each(['rtl', 'ltr'] as const)('centers %s branding without changing header spacing, with or without a cover', async (direction) => {
    for (const viewport of [1280, 390]) {
      for (const cover of [false, true]) {
        const logo = await measure({ direction, cover, viewport })
        expect(logo.width).toBeCloseTo(240, 0)
        expect(logo.centerX).toBeCloseTo(logo.bodyCenterX, 0)
        expect(logo.bodyTop).toBeCloseTo(cover ? 272 : 108, 0)
        expect(logo.bodyTop - logo.bottom).toBeCloseTo(8, 0)
      }
    }
  })

  it.each([512, 320])('centers the readable logo within a %ipx editor preview, not the viewport', async (container) => {
    const logo = await measure({ preview: true, container })
    expect(logo.width).toBeCloseTo(240, 0)
    expect(logo.bodyTop).toBeGreaterThanOrEqual(logo.bottom)
    expect(logo.centerX).toBeCloseTo(logo.bodyCenterX, 0)
  })

  it.each([1280, 390])('centers the logo in a full-width form at %ipx', async (viewport) => {
    const logo = await measure({ formWidth: 'full', viewport })
    expect(logo.width).toBeCloseTo(240, 0)
    expect(logo.centerX).toBeCloseTo(logo.bodyCenterX, 0)
  })

  it.each(['centered', 'full'] as const)('fits a %s form inside a narrow embed', async (formWidth) => {
    const logo = await measure({ iframe: true, formWidth, container: 180 })
    expect(logo.width).toBeCloseTo(140, 0)
    expect(logo.left).toBeGreaterThanOrEqual(logo.frameLeft + 20)
    expect(logo.right).toBeLessThanOrEqual(logo.frameRight - 20)
    expect(logo.bodyTop).toBeGreaterThanOrEqual(logo.bottom)
    expect(logo.centerX).toBeCloseTo(logo.bodyCenterX, 0)
  })

  it.each([[200, 200, 80], [100, 200, 40], [40, 40, 80]])(
    'preserves the height of a %ix%i square or portrait logo',
    async (imageWidth, imageHeight, width) => {
      const logo = await measure({ imageWidth, imageHeight })
      expect(logo.width).toBeCloseTo(width, 0)
      expect(logo.height).toBeCloseTo(80, 0)
      expect(logo.centerX).toBeCloseTo(logo.bodyCenterX, 0)
    },
  )

  it.each([390, 1280])('keeps focused wordmarks as readable as Classic at %ipx', async (viewport) => {
    const logo = await measure({ layout: 'focused', viewport })
    expect(logo.width).toBeCloseTo(240, 0)
    expect(logo.height).toBeGreaterThan(70)
    expect(logo.centerX).toBeCloseTo(logo.formCenterX, 0)
  })

  it('matches the focused phone preview to an actual phone viewport', async () => {
    const preview = await measure({ layout: 'focused', container: 390, viewport: 1280, preview: true })
    const phone = await measure({ layout: 'focused', viewport: 390 })
    expect(preview.width).toBeCloseTo(phone.width, 0)
    expect(preview.height).toBeCloseTo(phone.height, 0)
    expect(preview.centerX).toBeCloseTo(preview.formCenterX, 0)
  })

  it.each(['rtl', 'ltr'] as const)('centers the focused logo in %s with or without a cover', async (direction) => {
    for (const viewport of [1280, 390]) {
      for (const cover of [false, true]) {
        const logo = await measure({ layout: 'focused', direction, viewport, cover })
        expect(logo.centerX).toBeCloseTo(logo.formCenterX, 0)
        expect(logo.bottom).toBeCloseTo(120, 0)
      }
    }
  })

  it.each([1280, 390, 180])('bounds an extra-wide focused logo inside a %ipx container', async (container) => {
    const logo = await measure({ layout: 'focused', container, imageWidth: 1800, imageHeight: 100 })
    expect(logo.width).toBeCloseTo(Math.min(240, container - 80), 0)
    expect(logo.left).toBeGreaterThanOrEqual(logo.frameLeft + 40)
    expect(logo.right).toBeLessThanOrEqual(logo.frameRight - 40)
    expect(logo.centerX).toBeCloseTo(logo.formCenterX, 0)
  })

  it.each(['svg', 'png', 'jpeg'] as const)('preserves proportions and alignment for a %s upload', async (imageFormat) => {
    for (const layout of ['classic', 'focused'] as const) {
      const logo = await measure({ layout, imageFormat, viewport: 390 })
      expect(logo.width).toBeCloseTo(240, 0)
      expect(logo.width / logo.height).toBeCloseTo(541 / 177, 4)
      expect(logo.centerX).toBeCloseTo(logo.formCenterX, 0)
    }
  })

  it.each(['classic', 'focused'] as const)('keeps %s logos inside the form with enlarged text', async (layout) => {
    const logo = await measure({ layout, fontSize: 32, viewport: 320 })
    expect(logo.left).toBeGreaterThanOrEqual(logo.frameLeft)
    expect(logo.right).toBeLessThanOrEqual(logo.frameRight)
    expect(logo.centerX).toBeCloseTo(logo.formCenterX, 0)
    expect(logo.width / logo.height).toBeCloseTo(541 / 177, 4)
  })
})
