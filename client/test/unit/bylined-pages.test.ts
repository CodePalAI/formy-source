import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BYLINED_FEATURE_PAGES, BYLINED_TOOL_PAGES } from '../../data/seo/bylined-pages.js'
import { LAYOUT_NOTE_BYLINE_PAGES } from '../../data/seo/layout-provenance-notes.js'

// The work table on /authors/tomer-gal counts the feature and tool pages that
// carry Tomer Gal's byline. Each list is the set of page files that render it.

const clientRoot = resolve(__dirname, '../..')
const bylined = (dir: string) => readdirSync(resolve(clientRoot, 'pages', dir))
  .filter((name) => name.endsWith('.vue') && name !== 'index.vue')
  .filter((name) => readFileSync(resolve(clientRoot, 'pages', dir, name), 'utf8').includes('rel="author"'))
  .map((name) => `/${dir}/${name.replace(/\.vue$/, '')}`)
  .sort()

describe('the pages signed with his name', () => {
  it('lists every feature page that renders his byline, and no other', () => {
    expect([...BYLINED_FEATURE_PAGES].sort()).toEqual(bylined('features'))
  })

  it('lists every tool page that renders his byline, and no other', () => {
    expect([...BYLINED_TOOL_PAGES].sort()).toEqual(bylined('tools'))
  })

  it('names only pages that exist', () => {
    for (const path of [...BYLINED_FEATURE_PAGES, ...BYLINED_TOOL_PAGES]) {
      expect(existsSync(resolve(clientRoot, `pages${path}.vue`)), path).toBe(true)
    }
  })

  it('includes every feature page whose layout note says he is responsible', () => {
    for (const path of LAYOUT_NOTE_BYLINE_PAGES) expect(BYLINED_FEATURE_PAGES, path).toContain(path)
  })
})
