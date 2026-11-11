import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * The admin console renders on the client, on purpose.
 *
 * Everything it draws depends on the authenticated viewer — which tabs exist,
 * which role badge shows, which rows and actions the API will return. During
 * SSR that identity is frequently still in flight, so the server renders the
 * console of an anonymous visitor while the client hydrates the console of an
 * admin. Vue then reports "Hydration completed but contains mismatches" and
 * abandons the subtree, and because Reka derives component ids from render
 * order, one extra popover on either side shifts every id after it.
 *
 * That was an intermittent, ~1-in-3 failure that only showed up under load —
 * exactly the kind of bug that is expensive to rediscover. This locks the fix
 * in place: it is one deleted `<ClientOnly>` away from coming back.
 */
const source = readFileSync(resolve(__dirname, '../../pages/admin.vue'), 'utf8')

describe('admin console client rendering', () => {
  it('renders the tab content on the client only', () => {
    expect(source).toMatch(/<ClientOnly>[\s\S]*?<NuxtPage\s*\/>/)
  })

  it('renders the role-derived tab bar on the client only', () => {
    expect(source).toMatch(/<ClientOnly>[\s\S]*?<BackofficeTabs/)
  })

  it('holds layout for both, so the header does not jump on mount', () => {
    // Two `#fallback` templates: one behind the tab bar, one behind the page.
    expect(source.match(/<template #fallback>/g) || []).toHaveLength(2)
  })

  it('still has exactly one root node, which is what broke tab navigation', () => {
    const template = source.slice(source.indexOf('<template>') + '<template>'.length, source.lastIndexOf('</template>'))
    const roots = template
      .split('\n')
      .filter((line) => /^\s{2}<[a-zA-Z]/.test(line))
    expect(roots.length).toBe(1)
  })

  // The console is dark-only. `plugins/force-light.client.ts` strips `dark`
  // off <html>, so the theme has to live on <body> — putting it back on <html>
  // would silently turn the console light again.
  it('forces dark mode on <body> while the admin wrapper is mounted', () => {
    expect(source).toMatch(/definePageMeta\(\{[\s\S]*?colorMode:\s*['"]dark['"]/)
    expect(source).toMatch(/useHead\(\{[\s\S]*?bodyAttrs:\s*\{[\s\S]*?class:\s*['"]dark formy-admin-dark['"]/)
    expect(source).not.toMatch(/htmlAttrs:\s*\{[\s\S]*?class:\s*['"]dark['"]/)
  })
})
