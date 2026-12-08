import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// In forced colors (Windows high contrast, for example) the browser replaces
// an author's background colour with Canvas. An icon (a CSS mask over
// `background-color: currentColor`) and the house dot (a list marker drawn
// with a background colour) are both drawn that way, so each needs a rule of
// its own or it vanishes into the page
// (docs/seo/decision-log/2026-11-13-blank-icons.md, "B7").

const clientRoot = resolve(__dirname, '../..')

function vueFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return vueFiles(path)
    return name.endsWith('.vue') ? [path] : []
  })
}

// A static class attribute, not a `:class` binding.
const CLASS_ATTR = /(?<![:\w-])class="([^"]*)"/g

// A dot: round, 1.5 by 1.5 (a height and a width, or a size), drawn with a
// background colour. Each class is checked on its own, in any order.
// Tailwind reads this file too, so the size class is built, not written out:
// written out, it would add an unused rule to the site's CSS.
function isDot(classes: string[]): boolean {
  const has = (name: string) => classes.includes(name)
  const small = (has('h-1.5') && has('w-1.5')) || has(['size', '1.5'].join('-'))
  return small && has('rounded-full') && classes.some(name => name.startsWith('bg-'))
}

// Dots in the app's own screens that B7 left for later. Each needs more than a
// fill, so they are listed here, not skipped silently.
const LEFT_FOR_LATER = new Map([
  // Drawn inside every option, selected or not: a fill would mark them all.
  ['components/employees/console/new/EmployeesNewSingle.vue', 1],
  // Status dots beside text that already says the status.
  ['components/employees/console/settings/EmployeesDocTypeEditor.vue', 1],
  ['components/review/ReviewSheet.vue', 2],
  // A pending step inside a ring that forced colors removes.
  ['components/pages/home/OnboardingChecklist.vue', 1],
  ['components/studio/plan/PlanCompiling.vue', 2],
])

// Removes comments, so a brace inside one doesn't count.
function withoutComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

describe('forced colors keep what a background colour draws', () => {
  it('keeps the icons: .iconify takes the colour around it, outside any layer', () => {
    const css = withoutComments(readFileSync(resolve(clientRoot, 'css/app.css'), 'utf8'))
    const rule = css.match(
      /@media \(forced-colors: active\) \{\s*\.iconify \{\s*forced-color-adjust: preserve-parent-color;\s*color: inherit;\s*\}\s*\}/,
    )
    expect(rule).not.toBeNull()
    // Inside an @layer, Tailwind's colour utilities would win over the rule.
    const before = css.slice(0, rule!.index)
    const depth = (before.match(/\{/g) ?? []).length - (before.match(/\}/g) ?? []).length
    expect(depth).toBe(0)
  })

  it('keeps every dot: a system colour in forced colors', () => {
    const missing: string[] = []
    const leftForLater = new Map<string, number>()
    let dots = 0
    for (const dir of ['pages', 'components', 'layouts']) {
      for (const file of vueFiles(resolve(clientRoot, dir))) {
        const path = relative(clientRoot, file)
        for (const [, attr] of readFileSync(file, 'utf8').matchAll(CLASS_ATTR)) {
          const classes = attr.trim().split(/\s+/)
          if (!isDot(classes)) continue
          dots++
          if (classes.includes('forced-colors:bg-[CanvasText]')) continue
          if (LEFT_FOR_LATER.has(path)) leftForLater.set(path, (leftForLater.get(path) ?? 0) + 1)
          else missing.push(path)
        }
      }
    }
    expect(missing).toEqual([])
    // A fixed dot leaves the list; remove its entry above.
    expect(Object.fromEntries(leftForLater)).toEqual(Object.fromEntries(LEFT_FOR_LATER))
    // 48 since the 2026-11-26 sweep retired the crm-integration (3), form-templates (2),
    // form-branding (1) and slack-integration (1) feature pages with 301s.
    expect(dots).toBeGreaterThanOrEqual(48)
  })
})
