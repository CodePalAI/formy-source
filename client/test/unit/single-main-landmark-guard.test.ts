import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const clientRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

/**
 * Strip comments before scanning so the guard cannot flag the prose that
 * documents it. Non-newline characters become spaces so line numbers survive.
 */
function neutralize(source: string): string {
  const blank = (match: string) => match.replace(/[^\n]/g, ' ')

  return source
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/\/\/[^\n]*/g, blank)
}

function collectVueFiles(dir: string, out: string[] = []): string[] {
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }

  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
      collectVueFiles(full, out)
    } else if (entry.name.endsWith('.vue')) {
      out.push(path.relative(clientRoot, full))
    }
  }

  return out
}

const RENDERS_MAIN = /<main[\s/>]/g

/**
 * Layouts that deliberately do NOT wrap the page in <main>, mapped to the
 * pages allowed to own it instead.
 *
 * The landing page renders full page chrome — a site <header role="banner">,
 * the content region and the site <footer>. banner and contentinfo landmarks
 * must be top-level, so they cannot sit inside the layout's <main>. The page
 * therefore owns the <main> itself and the layout supplies only the shell.
 *
 * The invariant this file protects is unchanged: exactly one <main> per
 * rendered page. Delegation just moves who owns it, and the assertions below
 * pin the delegation down on both sides so it cannot silently spread.
 */
const MAIN_DELEGATING_LAYOUTS: Record<string, string[]> = {
  'layouts/landing.vue': ['pages/index.vue'],
  // The /templates family ends every page with TemplatePageFooter (the
  // custom-build form and the site footer), which must sit after <main>.
  'layouts/templates.vue': [
    'pages/templates/index.vue',
    'pages/templates/[slug].vue',
    'pages/templates/types/[slug].vue',
    'pages/templates/industries/[slug].vue',
  ],
}

const MAIN_OWNING_PAGES = new Set(Object.values(MAIN_DELEGATING_LAYOUTS).flat())

function read(file: string): string {
  return neutralize(fs.readFileSync(path.resolve(clientRoot, file), 'utf8'))
}

function countMain(source: string): number {
  return source.match(RENDERS_MAIN)?.length ?? 0
}

function declaredLayout(source: string): string | null {
  return /layout:\s*['"]([\w-]+)['"]/.exec(source)?.[1] ?? null
}

describe('single <main> landmark', () => {
  const pageFiles = [
    ...collectVueFiles(path.join(clientRoot, 'components')),
    ...collectVueFiles(path.join(clientRoot, 'pages')),
  ].sort()

  const layoutFiles = collectVueFiles(path.join(clientRoot, 'layouts')).sort()

  it('scans a meaningful number of files', () => {
    // Guards against a silently-empty walk turning this suite into a no-op.
    expect(pageFiles.length).toBeGreaterThan(100)
    expect(layoutFiles.length).toBeGreaterThan(0)
  })

  // Every route renders inside a layout, and layouts already provide the
  // page's <main>. A component or page that renders its own <main> is therefore
  // nested inside one, which the HTML spec forbids outright ("a hierarchically
  // correct main element is one whose ancestor elements are limited to html,
  // body, div, form without an accessible name...") and which leaves assistive
  // tech with two competing "main" landmarks.
  //
  // This was live on the homepage, every auth page, the form-creation funnel and
  // the Hebrew form-not-found page. The W3C validator flagged it on
  // https://formy.co.il/login as two separate errors.
  //
  // The only exception is a page paired with a main-delegating layout, which is
  // asserted exhaustively below.
  it('is owned by the layouts, never by an arbitrary page or component', () => {
    const offenders = pageFiles.filter(
      (file) => !MAIN_OWNING_PAGES.has(file) && countMain(read(file)) > 0,
    )

    expect(offenders).toEqual([])
  })

  it('is rendered by every layout that does not delegate it', () => {
    for (const layout of layoutFiles) {
      if (layout in MAIN_DELEGATING_LAYOUTS) continue
      expect(countMain(read(layout)), `${layout} should own a <main>`).toBe(1)
    }
  })

  it('is not rendered by a layout that delegates it', () => {
    for (const layout of Object.keys(MAIN_DELEGATING_LAYOUTS)) {
      expect(layoutFiles, `${layout} is declared but missing`).toContain(layout)
      expect(countMain(read(layout)), `${layout} delegates <main>, so must not render one`).toBe(0)
    }
  })

  // Both halves of the delegation are pinned: the page really opts into that
  // layout, and it really renders exactly one <main>. Break either and the
  // route ships with zero or two main landmarks.
  it('is rendered exactly once by every page that a layout delegates it to', () => {
    for (const [layout, owners] of Object.entries(MAIN_DELEGATING_LAYOUTS)) {
      const layoutName = path.basename(layout, '.vue')

      for (const owner of owners) {
        expect(pageFiles, `${owner} is declared but missing`).toContain(owner)

        const source = read(owner)
        expect(countMain(source), `${owner} must own exactly one <main>`).toBe(1)
        expect(declaredLayout(source), `${owner} must use the ${layoutName} layout`).toBe(layoutName)
      }
    }
  })

  // Nuxt reads definePageMeta at build time from the SFC's script blocks, found
  // with a regex over the raw file. A literal "<script" in a template comment
  // starts a false block there, the layout is never read, and the page renders
  // inside the default layout's <main> too (two main landmarks). It happened to
  // pages/templates/index.vue on 2026-11-02.
  it('keeps the delegated pages free of script-tag text before their script block', () => {
    for (const owners of Object.values(MAIN_DELEGATING_LAYOUTS)) {
      for (const owner of owners) {
        const raw = fs.readFileSync(path.resolve(clientRoot, owner), 'utf8')
        const firstBlock = raw.search(/^<script\b/m)
        expect(firstBlock, `${owner} has no top-level script block`).toBeGreaterThan(-1)
        expect(raw.slice(0, firstBlock), `${owner} mentions <script before its script block`).not.toMatch(/<script\b/i)
      }
    }
  })

  // The inverse direction: nothing may opt into a main-delegating layout
  // without also being registered as an owner, or the route renders no <main>
  // at all and the skip link points at nothing.
  it('has no page using a main-delegating layout without owning the <main>', () => {
    const delegating = new Map(
      Object.entries(MAIN_DELEGATING_LAYOUTS).map(([layout, owners]) => [
        path.basename(layout, '.vue'),
        owners,
      ]),
    )

    const offenders = pageFiles.filter((file) => {
      const layout = declaredLayout(read(file))
      return layout !== null && delegating.has(layout) && !delegating.get(layout)!.includes(file)
    })

    expect(offenders).toEqual([])
  })

  // countMain() is used rather than RENDERS_MAIN.test(): the regex is global,
  // so .test() advances lastIndex and would make consecutive calls unreliable.
  it('ignores <main> mentioned only inside comments', () => {
    const commented = '<template>\n  <!-- <main> is owned by the layout -->\n  <div />\n</template>'

    expect(countMain(neutralize(commented))).toBe(0)
    expect(countMain(neutralize('<template>\n  <main />\n</template>'))).toBe(1)
    expect(countMain(neutralize('<template>\n  <main><main /></main>\n</template>'))).toBe(2)
  })
})
