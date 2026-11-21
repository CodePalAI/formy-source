import { describe, expect, it } from 'vitest'
import * as Vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import { compile } from '@vue/compiler-dom'
import { parse } from '@vue/compiler-sfc'
import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { hebrewDayLabel, israelDay, sitemapEntryDay, sitemapPageDay } from '~/lib/seo/page-dates.js'
import { solutionPages } from '~/data/seo/solution-pages.js'

// Visible "updated" dates (docs/seo/geo-peec-audit-2026-11.md, F1): AI answer
// engines prefer pages that say how current they are, and a page's visible
// date, its dateModified and its sitemap lastmod must be one date.

const CLIENT = resolve(fileURLToPath(new URL('.', import.meta.url)), '../..')
const read = (path: string) => readFileSync(join(CLIENT, path), 'utf8')

describe('page dates', () => {
  it('reads a day as a day in Israel', () => {
    expect(israelDay('2026-11-15')).toBe('2026-11-15')
    // 23:30 UTC is already the next day in Israel.
    expect(israelDay('2026-11-14T23:30:00Z')).toBe('2026-11-15')
    expect(hebrewDayLabel('2026-11-15')).toBe('15 בנובמבר 2026')
  })

  it('never invents a date', () => {
    for (const value of [null, undefined, '', 'not a date']) {
      expect(israelDay(value as string)).toBeNull()
      expect(hebrewDayLabel(value as string)).toBeNull()
    }
    expect(sitemapEntryDay('/solutions/none', {})).toBeNull()
    expect(sitemapPageDay('/pricing', { pages: {} })).toBeNull()
  })

  it('takes the sitemap generator\'s own date for a URL', () => {
    const map = { entries: { '/solutions/x': '2026-10-01T22:15:00Z' }, pages: { '/about': '2026-11-18T09:08:36Z' } }
    expect(sitemapEntryDay('/solutions/x', map)).toBe('2026-10-02')
    expect(sitemapPageDay('/about', map)).toBe('2026-11-18')
  })

  it('dates every solution page from its sitemap entry', () => {
    for (const page of solutionPages) {
      expect(sitemapEntryDay(`/solutions/${page.slug}`), page.slug).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }
    const source = read('pages/solutions/[slug].vue')
    expect(source).toContain('sitemapEntryDay(`/solutions/${page.slug}`)')
    expect(source).toMatch(/<PageUpdatedNote\s+:date="contentUpdatedDay"/)
    expect(source).toContain('dateModified: contentUpdatedDay')
  })

  it('shows the dateModified of every dated feature page', () => {
    const dir = join(CLIENT, 'pages/features')
    const missing = readdirSync(dir)
      .filter((file) => file.endsWith('.vue'))
      .filter((file) => {
        const source = readFileSync(join(dir, file), 'utf8')
        if (!/const lastUpdatedIso = '\d{4}-\d{2}-\d{2}'/.test(source)) return false
        const template = source.split('<script')[0]
        return !template.includes(':date="lastUpdatedIso"') && !template.includes(':datetime="lastUpdatedIso"')
      })
    expect(missing).toEqual([])
  })

  it('renders the day as a dated line, and nothing without one', async () => {
    const { descriptor } = parse(read('components/global/PageUpdatedNote.vue'))
    const setup = new Function('dependencies', `
      const { computed, defineProps, hebrewDayLabel, israelDay } = dependencies
      ${descriptor.scriptSetup!.content.replace(/^import .+ from ['"].+['"]\s*$/gm, '')}
      return { tag: props.tag, lead: props.lead, day, label }
    `)
    const render = new Function('Vue', compile(descriptor.template!.content, { mode: 'function', prefixIdentifiers: true }).code)(Vue)
    const html = (props: Record<string, unknown>) => renderToString(Vue.createSSRApp({
      setup: () => setup({ computed: Vue.computed, defineProps: () => ({ tag: 'p', lead: 'עודכן לאחרונה:', ...props }), hebrewDayLabel, israelDay }),
      render,
    }))
    expect(await html({ date: '2026-11-15' })).toBe('<p data-testid="page-updated-note">עודכן לאחרונה: <time datetime="2026-11-15">15 בנובמבר 2026</time></p>')
    expect(await html({ date: null })).not.toContain('<time')
  })
})
