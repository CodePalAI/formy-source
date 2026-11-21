import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import { parseFragment } from 'parse5'
import * as Vue from 'vue'
import { describe, expect, it } from 'vitest'

import { stripBidiMarks } from '../../lib/bidi.js'
import { HEAD_DESCRIPTION_KEYS, stripHeadBidiMarks } from '../../lib/seo/head-bidi.js'
import { featurePageComposables, pageHeadInputs } from '../support/page-setup-head'

// The coordinator's rulings of 20 Nov 2026 (12:11; 14:15 item 4; 18:47 items 2, 3 and 5): no bidi mark reaches the
// head text a machine reads. One plugin strips every ld+json block and the description, og:description and
// twitter:description tags as the head resolves, so a page needs no strip of its own. The page keeps its marks on
// screen. The nightly sitemap smoke checks the built pages (seo-crawl-scripts.test.ts).
const CLIENT = resolve(__dirname, '../..')
const MARKS = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/
const MARKS_ALL = /[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g

async function render(input: Record<string, unknown> | Array<Record<string, unknown>>, { strip = true } = {}) {
  const head = createHead()
  if (strip) head.hooks.hook('tags:resolve', (ctx) => { stripHeadBidiMarks(ctx.tags) })
  for (const entry of Array.isArray(input) ? input : [input]) head.push(entry)
  return (await renderSSRHead(head)).headTags
}

const ldJsonOf = (html: string) => Array.from(
  html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g),
  match => match[1],
)

const metaContent = (html: string, key: string) =>
  new RegExp(`<meta (?:name|property)="${key}" content="([^"]*)"`).exec(html)?.[1]

// Marks in every place a page could put them, in each shape unhead accepts.
const MARKED = {
  title: 'מעקב המרות:\u200F Google Analytics',
  meta: [
    { name: 'description', content: 'מ-Basic,\u200F Pro ו-Unlimited' },
    { property: 'og:description', content: 'Zapier,\u200F Make,\u200F n8n' },
    { name: 'twitter:description', content: '\u2068Slack\u2069 בעברית' },
    { property: 'og:title', content: 'Zapier,\u200F Make' },
  ],
  script: [
    { key: 'string', type: 'application/ld+json', innerHTML: JSON.stringify({ '@type': 'FAQPage', text: 'https://hooks.slack.com/\u200E. מ-Basic' }) },
    { key: 'object', type: 'application/ld+json', innerHTML: { '@type': 'WebPage', name: 'Zapier,\u200F Make,\u200F n8n' } },
    { key: 'text', type: 'application/ld+json', textContent: JSON.stringify({ '@type': 'HowTo', name: '\u202BRLE\u202C ו-\u2066FSI\u2069' }) },
    { key: 'escaped', type: 'application/ld+json', innerHTML: JSON.stringify({ '@type': 'Article', text: 'a \\u200F b "c"\u200F' }) },
    { key: 'other', innerHTML: 'window.x = "\u200F"' },
  ],
}

describe('the head strip', () => {
  it('removes every mark from each ld+json block and the three description tags, through unhead\'s own render', async () => {
    const html = await render(MARKED)
    const blocks = ldJsonOf(html)
    expect(blocks).toHaveLength(4)
    for (const block of blocks) {
      expect(block).not.toMatch(MARKS)
      expect(() => JSON.parse(block)).not.toThrow()
    }
    expect(blocks.map(block => JSON.parse(block))).toEqual([
      { '@type': 'FAQPage', text: 'https://hooks.slack.com/. מ-Basic' },
      { '@type': 'WebPage', name: 'Zapier, Make, n8n' },
      { '@type': 'HowTo', name: 'RLE ו-FSI' },
      // Only the mark characters go: an escape a page wrote stays as written.
      { '@type': 'Article', text: 'a \\u200F b "c"' },
    ])
    for (const key of HEAD_DESCRIPTION_KEYS) expect(metaContent(html, key), key).not.toMatch(MARKS)
    expect(metaContent(html, 'description')).toBe('מ-Basic, Pro ו-Unlimited')
  })

  it('leaves the title, og:title and every other script as written', async () => {
    const html = await render(MARKED)
    expect(html).toContain('<title>מעקב המרות:\u200F Google Analytics</title>')
    expect(metaContent(html, 'og:title')).toBe('Zapier,\u200F Make')
    expect(html).toContain('window.x = "\u200F"')
  })

  it('is what removes them: without it the same head carries them', async () => {
    const html = await render(MARKED, { strip: false })
    expect(ldJsonOf(html).filter(block => MARKS.test(block))).toHaveLength(4)
    for (const key of HEAD_DESCRIPTION_KEYS) expect(metaContent(html, key), key).toMatch(MARKS)
  })

  it('reads a tag with no props, or a description in the other attribute, without failing', () => {
    const tags = [
      { tag: 'meta', props: { property: 'description', content: 'a\u200Fb' } },
      { tag: 'meta', props: { name: 'og:description', content: 'c\u200Fd' } },
      { tag: 'meta', props: { charset: 'utf-8' } },
      { tag: 'script', props: { type: 'application/ld+json' } },
      { tag: 'link' },
    ]
    expect(stripHeadBidiMarks(tags)).toBe(tags)
    expect(tags.map(tag => (tag as any).props?.content)).toEqual(['ab', 'cd', undefined, undefined, undefined])
  })
})

// The security review of 20-21 Nov 2026: removing a mark must never let a block end its script early or swallow the
// next one. The rendered head is parsed the way a browser parses it (parse5, the HTML standard's tokenizer), for every
// shape a page can hand unhead. "<!--<script" matters on the textContent path, which unhead escapes only for
// "</script": there it would put the tokenizer in its double-escaped state and swallow the following script, so the
// strip writes every "<" of a block as \u003C, as unhead does for innerHTML.
describe('the rendered head never lets a block end early', () => {
  const PAYLOADS = [
    '<\u200F/script><script>alert(1)</script>',
    '</SCRIPT',
    '</script>',
    '<\u200F/SCRIPT><b>',
    '<\u200F!--<script>',
    '<!--<script>x</script>',
  ]
  const SHAPES: Array<[string, (value: string) => Record<string, unknown>]> = [
    ['string innerHTML', value => ({ innerHTML: JSON.stringify({ a: value }) })],
    ['object innerHTML', value => ({ innerHTML: { a: value } })],
    ['textContent', value => ({ textContent: JSON.stringify({ a: value }) })],
  ]

  function scriptsOf(html: string) {
    const scripts: string[] = []
    const walk = (node: any) => {
      if (node.nodeName === 'script') scripts.push((node.childNodes ?? []).map((child: any) => child.value).join(''))
      for (const child of node.childNodes ?? []) walk(child)
    }
    walk(parseFragment(html))
    return scripts
  }

  for (const [shape, block] of SHAPES) {
    it.each(PAYLOADS)(`${shape}: %j stays one script, and the next one survives`, async (payload) => {
      const html = await render({ script: [
        { key: 'probe', type: 'application/ld+json', ...block(payload) },
        { key: 'next', type: 'application/ld+json', innerHTML: JSON.stringify({ b: 'next' }) },
      ] })
      const scripts = scriptsOf(html)
      expect(scripts).toHaveLength(2)
      expect(JSON.parse(scripts[0])).toEqual({ a: stripBidiMarks(payload) })
      expect(JSON.parse(scripts[1])).toEqual({ b: 'next' })
    })
  }
})

describe('the plugin', () => {
  const plugin = readFileSync(join(CLIENT, 'plugins/seo-head-bidi-strip.js'), 'utf8')

  it('runs on the server and in the browser, on every page', () => {
    expect(readdirSync(join(CLIENT, 'plugins'))).toContain('seo-head-bidi-strip.js')
    expect(plugin).toContain("head.hooks.hook('tags:resolve', (ctx) => {")
    expect(plugin).toContain('stripHeadBidiMarks(ctx.tags)')
    expect(plugin).not.toMatch(/import\.meta\.(?:server|client)|\.client|\.server/)
  })

  it('runs after every other plugin, so nothing adds a mark after it', () => {
    expect(plugin).toContain("enforce: 'post'")
    for (const file of readdirSync(join(CLIENT, 'plugins')).filter(name => name !== 'seo-head-bidi-strip.js')) {
      const source = readFileSync(join(CLIENT, 'plugins', file), 'utf8')
      if (source.includes("'tags:resolve'")) expect(source, file).not.toContain("enforce: 'post'")
    }
  })
})

// Every ld+json block on the site goes through the head, and so through the strip: no page, component or plugin
// writes one any other way.
describe('every ld+json block is set through the head', () => {
  const ROOTS = ['app.vue', 'pages', 'components', 'composables', 'layouts', 'plugins', 'lib', 'data', 'server', 'utils', 'middleware']
  // Files that name the type without writing a block: the compression list, and the two head hooks.
  const NOT_WRITERS = new Set(['server/plugins/01.ssr-compression.js', 'plugins/owner-review-jsonld.js', 'plugins/seo-head-bidi-strip.js', 'lib/seo/head-bidi.js'])

  function files(path: string): string[] {
    const full = join(CLIENT, path)
    let stat
    try { stat = statSync(full) }
    catch { return [] }
    if (stat.isFile()) return /\.(?:vue|js|mjs|ts)$/.test(path) ? [path] : []
    return readdirSync(full).flatMap(name => files(join(path, name)))
  }

  const writers = ROOTS.flatMap(files)
    .filter(path => !NOT_WRITERS.has(path))
    .map(path => ({ path, source: readFileSync(join(CLIENT, path), 'utf8') }))
    .filter(({ source }) => source.includes('ld+json'))

  it('finds the writers', () => {
    expect(writers.length).toBeGreaterThan(60)
  })

  it('writes each block as a head script object, never as a tag', () => {
    const outside: string[] = []
    for (const { path, source } of writers) {
      source.split('\n').forEach((line, index) => {
        if (!line.includes('ld+json') || /^\s*(?:\/\/|\*|\/\*)/.test(line)) return
        if (/type:\s*['"]application\/ld\+json['"]/.test(line)) return
        outside.push(`${path}:${index + 1}: ${line.trim()}`)
      })
      expect(source, path).not.toMatch(/<script[^>]*ld\+json/)
    }
    expect(outside).toEqual([])
  })
})

// Real pages whose own JSON-LD or description carries marks, from the coordinator's live baseline of 20 Nov (18:47,
// items 2 and 3), each run with its real data and pushed through a real head.
const unwrap = (value: unknown): any => (typeof value === 'function' ? (value as () => unknown)() : Vue.unref(value))

// useOpnSeoMeta as far as this test reads it: the page's description on the three description tags, and its
// extraJsonLd blocks (composables/useOpnSeoMeta.js).
function opnSeoMetaInput(meta: unknown) {
  const options = Vue.computed(() => (unwrap(meta) ?? {}) as Record<string, unknown>)
  return {
    meta: Vue.computed(() => {
      const description = unwrap(options.value.description)
      if (!description) return []
      return [
        { name: 'description', content: String(description) },
        { property: 'og:description', content: String(description) },
        { name: 'twitter:description', content: String(description) },
      ]
    }),
    script: Vue.computed(() => ([] as unknown[]).concat(unwrap(options.value.extraJsonLd) ?? [])
      .map(unwrap)
      .filter(Boolean)
      .map((block, index) => ({ key: `formy-extra-jsonld-${index}`, type: 'application/ld+json', innerHTML: JSON.stringify(block) }))),
  }
}

describe('pages whose head carries marks', () => {
  const PAGES = [
    'pages/features/ai-assistants.vue',
    'pages/features/ai-form-assistant.vue',
    'pages/features/barcode-scanner-field.vue',
    'pages/features/calculated-fields.vue',
    'pages/features/paper-form-to-digital.vue',
    'pages/features/send-for-signature.vue',
    'pages/features/unlimited-responses.vue',
    'pages/features/webhooks.vue',
  ]

  it.each(PAGES)('%s', async (file) => {
    const seo: unknown[] = []
    const inputs = [
      ...await pageHeadInputs(file, { ...featurePageComposables, useOpnSeoMeta: (meta: unknown) => { seo.push(opnSeoMetaInput(meta)) } }),
      ...seo,
    ] as Array<Record<string, unknown>>
    const before = await render(inputs, { strip: false })
    expect(before.match(MARKS_ALL)?.length ?? 0, 'the page still carries marks, so this checks the strip').toBeGreaterThan(0)
    const after = await render(inputs)
    const [blocksBefore, blocksAfter] = [ldJsonOf(before), ldJsonOf(after)]
    expect(blocksAfter).toHaveLength(blocksBefore.length)
    for (const [index, block] of blocksAfter.entries()) {
      expect(block).not.toMatch(MARKS)
      expect(JSON.parse(block)).toEqual(JSON.parse(stripBidiMarks(blocksBefore[index])))
    }
    for (const key of HEAD_DESCRIPTION_KEYS) {
      expect(metaContent(after, key), key).toBe(stripBidiMarks(metaContent(before, key) ?? '') || undefined)
    }
  })
})
