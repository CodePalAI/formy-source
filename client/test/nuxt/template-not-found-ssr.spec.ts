// @vitest-environment nuxt
import { describe, expect, it, vi } from 'vitest'
import { renderToString } from '@vue/server-renderer'
import { createSSRApp, h } from 'vue'
import { createRouter, createMemoryHistory } from 'vue-router'

/**
 * SSR contract for the "template not found" state shared by
 * `/templates/[slug]`, `/templates/types/[slug]` and
 * `/templates/industries/[slug]`.
 *
 * All three used to render the 404 body as a single bare paragraph:
 *
 *     <p v-if="!template" class="text-center my-4">{{ $t('...not_found') }}</p>
 *
 * Verified against production, that shipped a page with **zero `<h1>`** — the
 * heading outline jumped straight to the marketing contact section's `<h2>`,
 * so the document had no accessible name and screen-reader users landed in a
 * sales pitch. The `<title>` was the generic "Formy" (or, worse, the template
 * *index* title on the type/industry pages, which claims a listing exists),
 * there was no meta description, and there was no recovery path at all — every
 * stale template link a customer had ever shared dead-ended.
 *
 * The HTTP status was already a correct 404 and must stay one; this pins the
 * document structure that goes with it.
 */

async function ssrRenderTemplateNotFound() {
  const TemplateNotFound = (await import('~/components/pages/templates/TemplateNotFound.vue')).default

  const app = createSSRApp({
    render: () => h(TemplateNotFound, {
      title: 'התבנית הזאת לא נמצאה',
      description: 'ייתכן שהתבנית הוסרה מהמאגר.',
    }),
  })
  app.component('Icon', { props: ['name'], template: '<i />' })
  // $t comes from the i18n plugin in the real app; echo the key back so the
  // assertions can confirm a key was resolved at all.
  app.config.globalProperties.$t = (key: string) => key

  // A real router, so NuxtLink renders genuine <a href> anchors. Without one it
  // degrades to an unresolved <RouterLink> element that silently drops its
  // children — which is precisely the "looks like a link, navigates nowhere"
  // failure mode this page exists to avoid.
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/:pathMatch(.*)*', component: { template: '<div />' } }],
  })
  app.use(router)
  await router.push('/templates/does-not-exist')

  return renderToString(app)
}

const ANCHOR = /<a [^>]*href="([^"]*)"/g

describe('TemplateNotFound SSR contract', () => {
  it('renders without throwing', async () => {
    await expect(ssrRenderTemplateNotFound()).resolves.toBeTruthy()
  })

  it('gives the page an <h1> so the heading outline does not start at <h2>', async () => {
    const html = await ssrRenderTemplateNotFound()

    expect(html.match(/<h1[\s>]/g) ?? []).toHaveLength(1)
    expect(html).toContain('התבנית הזאת לא נמצאה')
  })

  it('renders every recovery action as a real, navigable anchor', async () => {
    const html = await ssrRenderTemplateNotFound()
    const grid = html.match(/<ul[\s\S]*?<\/ul>/)?.[0] ?? ''

    expect(grid.match(/<li>/g) ?? []).toHaveLength(4)

    // Pass 5 shipped literal `<NuxtLink>` elements with no href on two SEO
    // pages: they looked like links, took no tab stop and navigated nowhere.
    expect([...grid.matchAll(ANCHOR)].map((m) => m[1])).toEqual([
      '/templates',
      '/templates/israeli-government-forms',
      '/forms/create/guest',
      '/',
    ])
    expect(grid).not.toContain('<NuxtLink')
    expect(grid).not.toContain('<RouterLink')
  })

  it('gives every action a visible text label', async () => {
    const grid = (await ssrRenderTemplateNotFound()).match(/<ul[\s\S]*?<\/ul>/)?.[0] ?? ''

    // An icon-only card has no accessible name. Each must carry resolved copy.
    for (const key of ['browse', 'government', 'create', 'home']) {
      expect(grid).toContain(`templates_page.not_found_action_${key}`)
    }
  })

  it('keeps native list semantics and hides the decorative icons', async () => {
    const html = await ssrRenderTemplateNotFound()

    expect(html).toContain('<ul')
    expect(html).toContain('<li')
    // role="listitem" on an <a> would replace its link role for screen readers.
    expect(html).not.toContain('listitem')
    expect(html).toContain('aria-hidden="true"')
  })

  it('does not open a second `main` landmark inside the layout', async () => {
    const html = await ssrRenderTemplateNotFound()

    // The default layout already renders <main class="flex-1">; a nested one
    // would give the document two main landmarks.
    expect(html).not.toMatch(/<main[\s>]/)
  })

  it('inherits direction and language from <html> rather than pinning Hebrew', async () => {
    const html = await ssrRenderTemplateNotFound()

    // The copy is passed in through `$t()`, so a hardcoded lang="he"/dir="rtl"
    // would mislabel it under any other locale.
    expect(html).not.toMatch(/\blang="he"/)
    expect(html).not.toMatch(/\bdir="rtl"/)
  })

  it('keeps every recovery action keyboard-visible', async () => {
    const html = await ssrRenderTemplateNotFound()

    expect(html.match(/focus-visible:outline-2/g) ?? []).toHaveLength(4)
  })
})
