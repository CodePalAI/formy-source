// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { renderToString } from '@vue/server-renderer'
import { createSSRApp, h } from 'vue'

/**
 * SSR contract for the public "form not found" page.
 *
 * `NotFoundForm.vue` rendered its action cards with
 *
 *     <component :is="action.onClick ? 'button' : NuxtLink" ...>
 *
 * `NuxtLink` there is a *value* in an expression, not a tag, and Nuxt's
 * auto-import only registers components for tag usage. The SFC compiler
 * therefore emitted `resolveDynamicComponent(_ctx.NuxtLink)`, which is
 * `undefined` at runtime, so Vue substituted a Comment vnode while keeping the
 * card's children. Vue's SSR renderer does
 * `escapeHtmlComment(children)` -> `children.replace(...)` for comment vnodes,
 * which throws `TypeError: src.replace is not a function` on a non-string.
 *
 * The result was a 500 on every visit to a deleted, disabled or renamed form
 * URL -- exactly when this page is meant to be shown. It is fixed by importing
 * NuxtLink from '#components', as the backoffice components already do.
 *
 * This test SSR-renders the real component, so it fails if the import is
 * dropped again or a similar `_ctx.` dynamic component is introduced here.
 */

vi.stubGlobal('useCrisp', () => ({
  isEnabled: false,
  openHelpdesk: vi.fn(),
  openChat: vi.fn(),
}))

// The footer is auto-imported and drags in the auth/vue-query stack, which is
// irrelevant here. Stub the module so this test stays about NotFoundForm.
vi.mock('~/components/global/SiteFooter.vue', () => ({
  default: { name: 'SiteFooter', template: '<footer />' },
}))

async function ssrRenderNotFoundForm() {
  const NotFoundForm = (await import('~/components/pages/NotFoundForm.vue')).default
  const app = createSSRApp({ render: () => h(NotFoundForm) })
  app.component('Icon', { props: ['name'], template: '<i />' })

  return renderToString(app)
}

/**
 * The link actions use named routes, and this bare SSR app has no router, so
 * the real NuxtLink renders as an unresolved `<RouterLink>` element. That is a
 * harness artifact -- what matters is that each card renders as a link or a
 * button rather than collapsing into a comment vnode.
 */
const LINK_OPEN_TAG = /<RouterLink|<a /g

describe('NotFoundForm renders under SSR', () => {
  it('does not throw while server-rendering the action cards', async () => {
    await expect(ssrRenderNotFoundForm()).resolves.toBeTruthy()
  })

  it('renders every action as a real link or button, not a comment vnode', async () => {
    const html = await ssrRenderNotFoundForm()
    const grid = html.slice(html.indexOf('<ul'), html.indexOf('</ul>') + 5)

    // An unresolved `:is` collapses the card into a comment vnode (and, before
    // the fix, threw outright). Crisp is disabled above, so the four actions
    // are three links plus the "need help?" button.
    expect(grid.match(/<li>/g) ?? []).toHaveLength(4)
    expect(grid.match(LINK_OPEN_TAG) ?? []).toHaveLength(3)
    expect(grid.match(/<button/g) ?? []).toHaveLength(1)
    expect(grid).toContain('צריכים עזרה?')
  })

  it('passes `to` only to links and `type` only to buttons', async () => {
    const grid = (await ssrRenderNotFoundForm()).match(/<ul[\s\S]*?<\/ul>/)?.[0] ?? ''

    // `to` on a <button> and type="button" on a link are both invalid DOM.
    expect(grid).not.toMatch(/<button[^>]*\sto=/)
    expect(grid).not.toMatch(/(?:<RouterLink|<a )[^>]*\stype=/)
  })

  it('keeps native list semantics instead of overriding roles on the controls', async () => {
    const html = await ssrRenderNotFoundForm()

    expect(html).toContain('<ul')
    expect(html).toContain('<li')
    // role="listitem" on an <a>/<button> replaces its link/button role for
    // screen readers, so the interactive elements must not carry it.
    expect(html).not.toContain('listitem')
  })

  it('stays Hebrew and RTL', async () => {
    const html = await ssrRenderNotFoundForm()

    expect(html).toContain('dir="rtl"')
    expect(html).toContain('lang="he"')
  })
})
