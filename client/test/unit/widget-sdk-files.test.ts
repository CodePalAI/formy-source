import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { JSDOM } from 'jsdom'

// The files under public/widgets are served as-is to the pages that embed a
// form; nothing builds them. formy-sdk.js and formy-local.js are the sources.
// Every other name serves the same bytes: the embed snippet loads the .min
// name, and the opnform-* names keep snippets copied before October 2026
// working. After editing a source, copy it over the other names.

const WIDGETS = resolve(__dirname, '../../public/widgets')
const widget = (name: string) => readFileSync(resolve(WIDGETS, name), 'utf8')
const appSource = (path: string) => readFileSync(resolve(__dirname, '../..', path), 'utf8')

function runWidget(name: string, setup?: (window: any) => void) {
  const dom = new JSDOM('<!doctype html><html><body></body></html>', {
    url: 'https://embedder.example.test/',
    runScripts: 'outside-only',
  })
  setup?.(dom.window)
  dom.window.eval(widget(name))
  return dom.window as any
}

const SDK_FILES = ['formy-sdk.js', 'formy-sdk.min.js', 'opnform-sdk.js', 'opnform-sdk.min.js']
const LOCAL_SDK_FILES = ['formy-local.js', 'opnform-local.js']

const WIDGET_REFERENCES = [
  'components/pages/forms/show/EmbedCode.vue',
  'components/pages/forms/show/EmbedFormAsPopupModal.vue',
  'pages/forms/[slug]/index.vue',
]

describe('public widget SDK files', () => {
  it.each([
    ['SDK', SDK_FILES],
    ['local SDK stub', LOCAL_SDK_FILES],
  ])('ships the same %s under every file name', (_label, names) => {
    const [source, ...copies] = names.map(widget)

    for (const copy of copies) {
      expect(copy).toBe(source)
    }
  })

  // The redirect target belongs to the form owner, not to the embedding page.
  // An unchecked `javascript:` target would run on the embedder's origin.
  it.each(SDK_FILES)('checks a redirect target before %s navigates to it', (name) => {
    const source = widget(name)

    expect(source).not.toMatch(/location\.href\s*=\s*data\.form\.redirect_target_url/)
    expect(source.match(/location\.href\s*=\s*target\b/g)).toHaveLength(2)
  })

  // Lower-case `opnform` stays: it is the window.opnform alias and the
  // `opnform:` message prefix that customers' code already listens for.
  it.each(readdirSync(WIDGETS))('names Formy, not the upstream project, in %s', (name) => {
    expect(widget(name)).not.toMatch(/OpnForm/)
  })

  it('publishes the SDK as window.formy and keeps window.opnform as its alias', () => {
    const window = runWidget('formy-sdk.js')

    expect(typeof window.formy.get).toBe('function')
    expect(typeof window.formy.on).toBe('function')
    expect(window.opnform).toBe(window.formy)
  })

  it('creates the custom-code stub under both global names', () => {
    const window = runWidget('formy-local.js')

    expect(window.formy._isStub).toBe(true)
    expect(window.opnform).toBe(window.formy)
  })

  it.each(['formy', 'opnform'])('keeps an SDK that already sits on window.%s', (name) => {
    const existing = { _isLocal: true }
    const window = runWidget('formy-local.js', (target) => { target[name] = existing })

    expect(window.formy).toBe(existing)
    expect(window.opnform).toBe(existing)
  })

  it('gives new embeds and form pages the Formy file names', () => {
    expect(appSource('components/pages/forms/show/EmbedCode.vue')).toContain(`appUrl('/widgets/formy-sdk.min.js')`)
    expect(appSource('pages/forms/[slug]/index.vue')).toContain(`src: '/widgets/formy-local.js'`)
  })

  it.each(WIDGET_REFERENCES)('loads only widget files that exist from %s', (path) => {
    const referenced = [...appSource(path).matchAll(/\/widgets\/([\w.-]+\.js)/g)].map(match => match[1])

    expect(referenced.length).toBeGreaterThan(0)
    for (const name of referenced) {
      expect(existsSync(resolve(WIDGETS, name)), name).toBe(true)
    }
  })
})

describe('the popup embed widget', () => {
  // embed-min.js is what the popup snippet loads, and it is kept by hand
  // rather than built: its stylesheet is embed.js's template literal as one
  // JSON string. A fix made only in embed.js — like pinning the panel to ltr
  // so it opens beside its button on a dir="rtl" site — never reaches a
  // customer. Rebuild: replace the string with JSON.stringify of the literal.
  const stylesheet = (source: string) => source.match(/\}\)\(`([\s\S]*?)`\)/)?.[1]
  const minifiedStylesheet = (source: string) => source.match(/\(\n {2}("\.nf-main[\s\S]*?"),\n\)/)?.[1]

  it('ships the stylesheet of embed.js, byte for byte, in embed-min.js', () => {
    const css = stylesheet(widget('embed.js'))

    expect(css).toContain('.nf-main .nf-popup')
    expect(minifiedStylesheet(widget('embed-min.js'))).toBe(JSON.stringify(css))
  })

  it('places the panel with physical sides, whatever the host page\'s direction', () => {
    // The button sits at a physical left/right. Logical start/end on the
    // panel's column flexbox followed the host page and opened it on the far
    // side; `right: inherit` on the left button let an rtl page move it.
    const css = stylesheet(widget('embed.js'))!
    const rule = (selector: string) => css.match(new RegExp(`${selector.replace(/[.*]/g, '\\$&')}\\s*\\{([^}]*)\\}`))?.[1] ?? ''

    expect(rule('.nf-main .nf-popup')).toMatch(/direction:\s*ltr/)
    expect(rule('.nf-main .nf-popup')).toMatch(/box-sizing:\s*border-box/)
    expect(rule('.nf-main.nf-left .nf-emoji')).toMatch(/right:\s*auto/)
    expect(css).not.toMatch(/right:\s*inherit/)
  })
})
