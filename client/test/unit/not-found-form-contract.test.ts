import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const componentPath = resolve(clientRoot, 'components/pages/NotFoundForm.vue')
const routePath = resolve(clientRoot, 'pages/forms/[slug]/index.vue')

describe('missing form fallback contract', () => {
  const component = readFileSync(componentPath, 'utf8')
  const route = readFileSync(routePath, 'utf8')

  it('is explicitly a Hebrew RTL page', () => {
    expect(component).toContain('lang="he"')
    expect(component).toContain('dir="rtl"')
  })

  // A browser restoring the page from an earlier visit hydrates the form, then
  // the refetch finds it unpublished; the fire-and-forget view counter then
  // rejected unhandled (FORMY-PHP-4A).
  it('counts a view only for an available form and never lets the counter reject unhandled', () => {
    expect(route).toContain('if (!form.value?.slug || formErrorStatus.value) return')
    expect(route).toContain('formsApi.view(form.value.slug).catch(() => {})')
  })

  // The layout already renders the page's <main> landmark, so nesting another
  // one here produced two `main` elements. The W3C validator rejects both
  // ("the main element must not appear as a descendant of the main element"
  // and "a document must not include more than one visible main element"),
  // and screen-reader landmark navigation ends up with an ambiguous target.
  it('does not nest a second <main> landmark inside the layout', () => {
    expect(component).not.toContain('<main')
  })

  it('starts its heading outline at h1 and does not skip a level', () => {
    expect(component).toContain('<h1')
    expect(component).not.toContain('<h3')
  })

  it('uses buttons for Crisp actions instead of fragment links', () => {
    expect(component).toContain(":is=\"action.onClick ? 'button' : NuxtLink\"")
    expect(component).not.toContain("href: '#'")
    expect(component).toContain('onClick: () => crisp.openHelpdesk()')
    expect(component).toContain('onClick: () => crisp.openChat()')
  })

  it('drops the helpdesk card when Crisp is not configured', () => {
    // The Crisp helpdesk only exists when a workspace is configured; without
    // one this card used to open nothing at all.
    expect(component).toContain('...(crisp.isEnabled ? [docsAction] : [])')
    // ...and the grid must not keep an empty column when the card is gone.
    expect(component).toContain(
      "actions.length === 5 ? 'md:grid-cols-5' : 'md:grid-cols-4'",
    )
  })

  it('keeps the SSR response as a 404 when a public form is unavailable', () => {
    // Localize the body, not the HTTP reason phrase: Node rejects Hebrew there.
    expect(route).toContain("setResponseStatus(event, 404, 'Not Found')")
  })
})
