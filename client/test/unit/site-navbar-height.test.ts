import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// The sticky navbar's height, and what sticks under it (plan item #11).
// Below `md` a marketing page's Navbar is two rows: the 4rem bar and the h-10
// link row. The section navs of 36 pages stuck at a fixed `top-16` (4rem), so
// on a phone 41px of each sat under the navbar, links and all. They now stick
// at --site-navbar-height, which css/app.css sets per breakpoint; the visual
// pass that found it is in docs/seo/briefs/site-navigation/_batch-2026-10-17.md.

const clientRoot = resolve(__dirname, '../..')
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')
const vueFiles = (dir: string): string[] => readdirSync(resolve(clientRoot, dir)).flatMap((name) => {
  const path = join(dir, name)
  return statSync(resolve(clientRoot, path)).isDirectory() ? vueFiles(path) : (name.endsWith('.vue') ? [path] : [])
})

describe('the sticky navbar height', () => {
  const css = read('css/app.css')
  const navbar = read('components/global/Navbar.vue')

  it('is 4rem, and 6.5rem and the border below md where a marketing page shows the link row', () => {
    expect(css).toMatch(/:root \{\s*--site-navbar-height: 4rem;\s*\}/)
    expect(css).toMatch(/@media \(max-width: 767\.98px\) \{\s*:root:has\(#primary-navigation \.navbar-mobile-links\) \{\s*--site-navbar-height: calc\(6\.5rem \+ 1px\);/)
    // The numbers above: the bar is h-16, the row h-10 (its border inside),
    // and the navbar adds a 1px bottom border.
    expect(navbar).toMatch(/<div class="flex h-16 items-center justify-between">/)
    expect(navbar).toMatch(/v-if="showMobilePrimaryNav"\s+class="md:hidden -mx-4 flex h-10 items-center border-t /)
    expect(navbar).toMatch(/class="sticky top-0 z-40 border-b /)
  })

  it('is what every section nav sticks under, and what in-page links land below', () => {
    const fixed = vueFiles('pages').concat(vueFiles('components')).filter((file) => /\bsticky\b[^"]*\btop-16\b|\btop-16\b[^"]*\bsticky\b/.test(read(file)))
    expect(fixed).toEqual([])
    const underNavbar = vueFiles('pages').filter((file) => read(file).includes('sticky top-[var(--site-navbar-height)]'))
    // 30 since 2026-11-26, when seven feature pages merged into others.
    expect(underNavbar.length).toBeGreaterThanOrEqual(30)
    expect(css).toMatch(/scroll-margin-block-start: calc\(var\(--site-navbar-height, 4rem\) \+ 1rem\);/)
  })
})
