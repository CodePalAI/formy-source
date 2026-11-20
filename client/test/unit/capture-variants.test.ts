import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { compile } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it } from 'vitest'
import { CaptureSources as CaptureSourcesStandIn, captureSourcesHtml } from '../support/capture-sources'
import { CAPTURE_COPY_ROOT, captureCopySrc, captureFiles, captureMaster, captureSources } from '../../lib/seo/capture-variants.js'
import { absolutePublicAssetUrl } from '../../lib/public-asset-url.js'
import { CAPTURE_MAP_FILE, checkCaptures, listMasters, mapSource, readRecords, staleCaptures } from '../../scripts/seo/page-images/capture-records.mjs'
import { copyWidths } from '../../scripts/seo/page-images/captures.mjs'
import { contentHash, publicFile } from '../../scripts/seo/page-images/lib.mjs'

const HASH = 'a1b2c3d4e5f6'
const OTHER = '0123456789ab'
const MASTER = '/img/product/help-logic-editor-he.jpg'
const CDN = (path: string) => `https://assets.formy.co.il/br${path}`

describe('a capture master', () => {
  it('is a JPEG, or a WebP, under the product or tools captures', () => {
    expect(captureMaster(MASTER)).toEqual({ path: MASTER, stem: 'help-logic-editor-he', format: 'jpg', webp: '/img/product/help-logic-editor-he.webp' })
    expect(captureMaster('/img/tools/signature-maker-he.webp')).toMatchObject({ format: 'webp', webp: '/img/tools/signature-maker-he.webp' })
    expect(captureMaster('/img/templates/photo-1.jpg')).toBeNull()
    expect(captureMaster('/img/tools/customer-signature-form.png')).toBeNull()
    expect(captureMaster(undefined)).toBeNull()
  })

  it('names each copy after its width and bytes', () => {
    expect(captureCopySrc(MASTER, 800, HASH, 'avif')).toBe(`${CAPTURE_COPY_ROOT}/help-logic-editor-he-800.${HASH}.avif`)
    expect(() => captureCopySrc('/img/og/x.jpg', 800, HASH, 'webp')).toThrow()
  })

  it('gets a copy only where it is clearly narrower than the master', () => {
    expect(copyWidths(1440)).toEqual([800, 1440])
    expect(copyWidths(1000)).toEqual([800, 1000])
    expect(copyWidths(960)).toEqual([960])
    expect(copyWidths(780)).toEqual([780])
  })
})

describe('a capture\'s sources', () => {
  const variants = {
    [MASTER]: { avif: { 800: HASH, 1440: OTHER }, webp: { 800: OTHER, 1440: '' } },
    '/img/product/only-webp.webp': { webp: { 780: '' } },
  }
  const shot = { jpg: MASTER, webp: '/img/product/help-logic-editor-he.webp' }

  it('lists the master\'s own WebP by its name, from the narrowest width up', () => {
    expect(captureFiles(MASTER, variants[MASTER])).toEqual({
      avif: [
        { width: 800, src: `${CAPTURE_COPY_ROOT}/help-logic-editor-he-800.${HASH}.avif` },
        { width: 1440, src: `${CAPTURE_COPY_ROOT}/help-logic-editor-he-1440.${OTHER}.avif` },
      ],
      webp: [
        { width: 800, src: `${CAPTURE_COPY_ROOT}/help-logic-editor-he-800.${OTHER}.webp` },
        { width: 1440, src: '/img/product/help-logic-editor-he.webp' },
      ],
    })
  })

  it('offers AVIF first, then WebP, each at every width, loaded from the asset CDN', () => {
    expect(captureSources(shot, { assetUrl: CDN, sizes: '(min-width: 800px) 720px, 100vw', variants })).toEqual([
      {
        type: 'image/avif',
        srcset: `${CDN(`${CAPTURE_COPY_ROOT}/help-logic-editor-he-800.${HASH}.avif`)} 800w, ${CDN(`${CAPTURE_COPY_ROOT}/help-logic-editor-he-1440.${OTHER}.avif`)} 1440w`,
        sizes: '(min-width: 800px) 720px, 100vw',
      },
      {
        type: 'image/webp',
        srcset: `${CDN(`${CAPTURE_COPY_ROOT}/help-logic-editor-he-800.${OTHER}.webp`)} 800w, ${CDN('/img/product/help-logic-editor-he.webp')} 1440w`,
        sizes: '(min-width: 800px) 720px, 100vw',
      },
    ])
  })

  it('keeps the single WebP for a capture with no copies, or with copies older than it', () => {
    const single = [{ type: 'image/webp', srcset: '/img/product/help-logic-editor-he.webp' }]
    expect(captureSources(shot, { variants: {} })).toEqual(single)
    expect(captureSources(shot, { variants, stale: [MASTER] })).toEqual(single)
    expect(captureSources({ jpg: '/img/product/form-editor-he.jpg' }, { variants: {} })).toEqual([])
  })

  it('finds a capture that is a WebP alone by its WebP', () => {
    expect(captureSources({ webp: '/img/product/only-webp.webp' }, { variants, sizes: '20rem' })).toEqual([
      { type: 'image/webp', srcset: '/img/product/only-webp.webp 780w', sizes: '20rem' },
    ])
  })
})

describe('the CaptureSources component', () => {
  // The SFC's own template and script, with the Nuxt composable standing in.
  const { descriptor } = parse(readFileSync(resolve(__dirname, '../../components/pages/CaptureSources.vue'), 'utf8'))
  const render = new Function('Vue', compile(descriptor.template!.content, { mode: 'function', prefixIdentifiers: true }).code)(Vue)
  const body = descriptor.scriptSetup!.content.replace(/^import\s[\s\S]*?\sfrom\s+'[^']+'\s*$/gm, '')
  const component = (variants?: Record<string, unknown>) => Vue.defineComponent({
    props: ['jpg', 'webp', 'sizes'],
    setup(props) {
      const useCaptureSources = () => (shot: { jpg?: string, webp?: string }, options: { sizes?: string }) => captureSources(shot, { ...options, ...(variants ? { variants } : {}) })
      return new Function('computed', 'defineProps', 'useCaptureSources', `${body}\nreturn { sources }`)(Vue.computed, () => props, useCaptureSources)
    },
    render,
  })
  const html = (picture: Vue.Component, props: Record<string, string>) => renderToString(Vue.createSSRApp({ render: () => Vue.h('picture', [Vue.h(picture, props)]) }))

  it('renders the sources inside the picture, AVIF first', async () => {
    const variants = { [MASTER]: { avif: { 800: HASH }, webp: { 800: OTHER, 1440: '' } } }
    expect(await html(component(variants), { jpg: MASTER, webp: '/img/product/help-logic-editor-he.webp', sizes: '20rem' })).toBe(
      '<picture><!--[-->'
      + `<source srcset="/img/captures/help-logic-editor-he-800.${HASH}.avif 800w" type="image/avif" sizes="20rem">`
      + `<source srcset="/img/captures/help-logic-editor-he-800.${OTHER}.webp 800w, /img/product/help-logic-editor-he.webp 1440w" type="image/webp" sizes="20rem">`
      + '<!--]--></picture>',
    )
    expect(await html(component({}), { jpg: MASTER, webp: '/img/product/help-logic-editor-he.webp', sizes: '20rem' })).toBe(
      '<picture><!--[--><source srcset="/img/product/help-logic-editor-he.webp" type="image/webp"><!--]--></picture>',
    )
  })

  it('is what the page tests\' stand-in renders', async () => {
    const shot = { jpg: MASTER, webp: '/img/product/help-logic-editor-he.webp', sizes: '(min-width: 816px) 768px, calc(100vw - 2.5rem)' }
    const real = await html(component(), shot)
    expect(await html(CaptureSourcesStandIn, shot)).toBe(real)
    expect(real).toContain(captureSourcesHtml(shot, shot.sizes))
  })
})

describe('an image\'s URL in metadata', () => {
  it('is the URL its image element loads: on the asset CDN when one is set', () => {
    expect(absolutePublicAssetUrl(MASTER, { origin: 'https://formy.co.il/', cdnURL: 'https://assets.formy.co.il/br/' })).toBe(CDN(MASTER))
    expect(absolutePublicAssetUrl(MASTER, { origin: 'https://formy.co.il/' })).toBe(`https://formy.co.il${MASTER}`)
    expect(absolutePublicAssetUrl('/files/form.pdf', { origin: 'https://formy.co.il', cdnURL: 'https://assets.formy.co.il/br' })).toBe('https://formy.co.il/files/form.pdf')
    expect(absolutePublicAssetUrl(MASTER)).toBeNull()
  })
})

describe('the copies\' check', () => {
  const masters = listMasters().filter(master => master.path === MASTER)
  const record = {
    hash: masters.length ? contentHash(readFileSync(masters[0].file)) : HASH,
    width: 1440,
    height: 900,
    copies: { webp: { 800: OTHER, 1440: '' } },
  }

  it('fails the pipeline\'s own files out of step: a map that is not the records, a copy missing or one no record names', () => {
    const records = { [MASTER]: record }
    const { errors } = checkCaptures({ masters, records, mapText: '', files: [`${CAPTURE_COPY_ROOT}/stray-800.${HASH}.webp`] })
    expect(errors.join('\n')).toContain('is out of step with')
    expect(errors.join('\n')).toContain(`${CAPTURE_COPY_ROOT}/help-logic-editor-he-800.${OTHER}.webp is missing`)
    expect(errors.join('\n')).toContain(`${CAPTURE_COPY_ROOT}/stray-800.${HASH}.webp is no capture's copy`)
  })

  it('only warns about a capture that is new, changed or gone, and pages show it without copies', () => {
    const changed = { [MASTER]: { ...record, hash: HASH } }
    expect(staleCaptures({ masters, records: changed })).toEqual(masters.length ? [MASTER] : [])
    const result = checkCaptures({ masters, records: {}, mapText: mapSource({}), files: [] })
    expect(result.errors).toEqual([])
    expect(result.warnings.join('\n')).toContain(`${MASTER}: a new capture with no copies yet`)
    const gone = checkCaptures({ masters: [], records: changed, mapText: mapSource(changed), files: [] })
    expect(gone.warnings.join('\n')).toContain(`${MASTER}: the capture is gone`)
  })
})

describe('the repository\'s capture copies', () => {
  it('are all present and listed, and the map is written from the records', () => {
    const { errors, warnings } = checkCaptures()
    if (process.env.GITHUB_ACTIONS && warnings.length && !/Jerusalem/.test(process.env.TZ || '')) {
      console.log(`::warning title=Capture copies::${warnings.length} capture copy warnings; \`npm run seo:captures -- --check\` lists them`)
      for (const warning of warnings) console.log(`captures: ${warning}`)
    }
    expect(errors).toEqual([])
    expect(readFileSync(CAPTURE_MAP_FILE, 'utf8')).toBe(mapSource(readRecords()))
    for (const [path, entry] of Object.entries(readRecords())) {
      for (const file of Object.values(captureFiles(path, (entry as { copies: object }).copies)).flat()) {
        expect(file.src.startsWith(`${CAPTURE_COPY_ROOT}/`) || file.src === captureMaster(path)!.webp, file.src).toBe(true)
        expect(readFileSync(publicFile(file.src)).length, file.src).toBeGreaterThan(0)
      }
    }
  })
})
