import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Every dashboard screen must say where the reader is.
 *
 * The dashboard is used by people who navigate by recognition, not by URL. A
 * page three levels down that offers only "חזרה להטפסים שלי" tells them where
 * one link goes but never where they currently are, so the trail
 * (`components/dashboard/AppBreadcrumbs.vue`) is the baseline, not a nicety.
 *
 * The trail is rendered per page rather than by `layouts/dashboard.vue`,
 * because each dashboard page centres its content on a different max width and
 * a layout-level bar could not line up with all of them. That choice is what
 * makes this contract necessary: a new page added to the dashboard layout would
 * otherwise ship with no trail and nothing would notice.
 *
 * Two kinds of page are exempt, and only these two:
 *   - the dashboard root, which *is* the first crumb; a one-item trail would
 *     only repeat the page's own title.
 *   - a page nested under a parent route file (`pages/admin/*` under
 *     `pages/admin.vue`), where the parent renders one trail for the whole
 *     group and the child contributes its leaf via `useChildBreadcrumbs`.
 */

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const pagesRoot = join(clientRoot, 'pages')

/** Pages that are the breadcrumb root itself. */
const ROOT_PAGES = new Set(['pages/home.vue'])

function walk(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolute = join(directory, entry.name)
    if (entry.isDirectory()) return walk(absolute)
    return entry.name.endsWith('.vue') ? [absolute] : []
  })
}

const pageFiles = walk(pagesRoot).map((absolute) => ({
  path: relative(clientRoot, absolute).split('\\').join('/'),
  source: readFileSync(absolute, 'utf8'),
}))

const usesDashboardLayout = (source: string): boolean =>
  /layout:\s*['"]dashboard['"]/.test(source)

/**
 * `pages/admin/users.vue` is rendered inside `pages/admin.vue`, which owns the
 * trail for the whole console. Nuxt derives that nesting from the file names
 * alone, so the same check works for any future route group.
 */
const hasParentRouteFile = (pagePath: string): boolean => {
  const withoutExtension = pagePath.replace(/\.vue$/, '')
  const segments = withoutExtension.split('/')
  // Drop the file name, then walk up looking for a sibling `.vue` wrapper.
  for (let depth = segments.length - 1; depth > 1; depth -= 1) {
    const candidate = `${segments.slice(0, depth).join('/')}.vue`
    if (candidate !== pagePath && existsSync(join(clientRoot, candidate))) return true
  }
  return false
}

const rendersBreadcrumbs = (source: string): boolean => source.includes('<AppBreadcrumbs')

const dashboardPages = pageFiles.filter((page) => usesDashboardLayout(page.source))

const pagesOwningTheirTrail = dashboardPages.filter(
  (page) => !ROOT_PAGES.has(page.path) && !hasParentRouteFile(page.path),
)

describe('dashboard breadcrumb coverage', () => {
  it('finds the dashboard pages (guards against an empty sweep)', () => {
    expect(dashboardPages.length).toBeGreaterThanOrEqual(10)
    expect(dashboardPages.map((page) => page.path)).toContain('pages/forms/[slug]/show.vue')
    expect(pagesOwningTheirTrail.length).toBeGreaterThanOrEqual(5)
  })

  it('renders a breadcrumb trail on every dashboard page that owns its own route', () => {
    const missing = pagesOwningTheirTrail
      .filter((page) => !rendersBreadcrumbs(page.source))
      .map((page) => page.path)

    expect(
      missing,
      `dashboard pages without <AppBreadcrumbs>:\n${missing.join('\n')}\n` +
        'Render `<AppBreadcrumbs :items="breadcrumbs" />` built from `useBreadcrumbs()`, ' +
        'or add the page to ROOT_PAGES if it really is the trail root.',
    ).toEqual([])
  })

  it('keeps the dashboard root free of a one-item trail', () => {
    const home = pageFiles.find((page) => page.path === 'pages/home.vue')
    expect(home).toBeDefined()
    expect(rendersBreadcrumbs(home!.source)).toBe(false)
  })

  it('starts the form trail at the dashboard and names the form', () => {
    const showPage = pageFiles.find((page) => page.path === 'pages/forms/[slug]/show.vue')!
    expect(showPage.source).toMatch(/useBreadcrumbs\(\)/)
    expect(showPage.source).toMatch(/dashboardCrumb\(\)/)
    expect(showPage.source).toMatch(/formCrumb\(form\.value\)/)
    // The leaf is read from the same `navItems` that render the tab strip, so
    // the trail and the highlighted tab cannot disagree about where you are.
    expect(showPage.source).toMatch(/navItems\.value\.find\(\(item\) => item\.active\)/)
  })

  it('does not add a leaf naming the tab the form crumb already points at', () => {
    // `/forms/{slug}/show` redirects to the responses tab, so the form's own
    // crumb and that tab are one destination. Listing the tab as a third crumb
    // invented a level above the page and left "ניהול הטופס ״X״" rendered as a
    // link back to the screen the reader was standing on — clicking it did
    // nothing, which is how it was reported.
    const showPage = pageFiles.find((page) => page.path === 'pages/forms/[slug]/show.vue')!

    expect(
      showPage.source,
      'The form show trail must skip the active-tab crumb when it duplicates ' +
        "the form crumb's destination.",
    ).toMatch(/activeItem\.name !== hubCrumb\.to\?\.name/)
  })

  it('lets a nested console page contribute the record it loaded', () => {
    const adminWrapper = pageFiles.find((page) => page.path === 'pages/admin.vue')!
    const adminFormPage = pageFiles.find((page) => page.path === 'pages/admin/forms/[slug].vue')!
    expect(adminWrapper.source).toMatch(/useChildBreadcrumbsState\(\)/)
    expect(adminFormPage.source).toMatch(/useChildBreadcrumbs\(/)
  })

  it('keeps the sidebar highlight on the dashboard while inside a form', () => {
    const sidebar = readFileSync(join(clientRoot, 'components/layouts/AppSidebar.vue'), 'utf8')

    expect(
      sidebar,
      'AppSidebar no longer claims `/forms/{slug}/show/…` for the dashboard item. ' +
        'Those screens have no sidebar entry of their own, so without this the ' +
        'highlight goes blank three levels deep while the trail still reads ' +
        '"הטפסים שלי › ניהול הטופס ״X״" — the two would disagree about where the reader is.',
    ).toMatch(/isActiveRoute\(['"]forms-slug-show['"]\)/)
  })
})

describe('breadcrumb translations', () => {
  const he = JSON.parse(readFileSync(join(clientRoot, 'i18n/lang/he.json'), 'utf8'))
  const en = JSON.parse(readFileSync(join(clientRoot, 'i18n/lang/en.json'), 'utf8'))

  it('names the dashboard identically in the trail and in the sidebar', () => {
    // One place, one name. A sidebar reading "בית" next to a trail reading
    // "הטפסים שלי" makes a single destination look like two.
    expect(he.breadcrumbs.dashboard).toBe(he.dashboard.sidebar.home)
    expect(en.breadcrumbs.dashboard).toBe(en.dashboard.sidebar.home)
  })

  it('interpolates the form title into the form crumb', () => {
    expect(he.breadcrumbs.form).toContain('{title}')
    expect(en.breadcrumbs.form).toContain('{title}')
    expect(he.breadcrumbs.form_fallback).toBeTruthy()
  })

  it('spells out the destination of the phone-sized back link', () => {
    expect(he.breadcrumbs.back_to).toContain('{label}')
    expect(en.breadcrumbs.back_to).toContain('{label}')
  })
})
