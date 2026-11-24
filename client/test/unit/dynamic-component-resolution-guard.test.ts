import { describe, expect, it } from 'vitest'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

/**
 * `<component :is="...">` guard: a dynamic component must resolve.
 *
 * Nuxt auto-imports components for *tag* usage only. The moment a component
 * name appears as a **value in an expression** it is on its own, and there are
 * two distinct ways for it to silently fail. Both were live in production.
 *
 * 1. A bare identifier -- `:is="cond ? 'button' : NuxtLink"`.
 *    The SFC compiler emits `resolveDynamicComponent(_ctx.NuxtLink)`, and
 *    `_ctx.NuxtLink` is `undefined`. Vue rewrites the vnode type to `Comment`
 *    but *keeps the children*, and the SSR renderer then calls
 *    `escapeHtmlComment(children)` -> `src.replace(...)` on an object:
 *
 *        TypeError: src.replace is not a function
 *
 *    That is a hard **500 on every render**. It took down the Hebrew "form not
 *    found" page, so every deleted / disabled / renamed form link served a raw
 *    JSON error blob instead of the 404 (Sentry FORMY-PHP-1K, confirmed live).
 *    Note `eslint`'s `no-undef` cannot see this -- template expressions are
 *    compiled to `_ctx` member access, not to identifier references.
 *
 * 2. A quoted name -- `:is="cond ? 'NuxtLink' : 'div'"`.
 *    `resolveDynamicComponent` falls back to `resolveAsset(COMPONENTS, name)`,
 *    which only searches *registered* components. `NuxtLink` is auto-imported,
 *    never globally registered, so resolution fails and Vue treats the string
 *    as a **native tag**. No crash -- it renders a literal, inert
 *    `<NuxtLink to="/...">` element:
 *
 *      - no `<a>` and no `href`, so Google cannot crawl it,
 *      - no navigation on click,
 *      - no tab stop and no link role for screen readers.
 *
 *    Verified against the live production HTML of
 *    `/tools/tax-refund-estimator` (4 tags) and
 *    `/templates/israeli-government-forms` (9 tags) -- SEO landing pages whose
 *    primary CTAs were dead.
 *
 * The fix for both is the same, and matches what `BackofficeStatCard.vue` and
 * `BackofficeOverviewBreakdown.vue` already did correctly:
 *
 *     import { NuxtLink } from '#components'
 *
 * then pass the *reference*: `:is="cond ? NuxtLink : 'div'"`.
 *
 * `'router-link'` / `'router-view'` stay legal as strings: vue-router registers
 * those globally via `app.use(router)`, and `resolveAsset` camelizes and
 * capitalizes before giving up, so `router-link` finds `RouterLink`.
 *
 * 3. `const X = resolveComponent('X')` -- the same failure wearing a disguise.
 *    `resolveComponent(name)` and the string form of `:is` both end in
 *    `resolveAsset(COMPONENTS, name)`, so they fail together. But the result is
 *    assigned to a *declared* identifier and the string never appears inside
 *    `:is`, so checks 1 and 2 both pass it. This is why a re-fix of FORMY-PHP-1K
 *    that swapped `import { NuxtLink } from '#components'` for
 *    `resolveComponent('NuxtLink')` had to be reverted by hand.
 *
 *    Two instances were live in this repo and both were proven by rendering the
 *    component in the real Nuxt app context, not by reading:
 *
 *      - `HeaderAsH2.vue` did `resolveComponent('NotionTextRenderer')`.
 *        vue-notion registers that renderer *locally* on its own blocks and only
 *        registers globally if you install its default-export plugin, which this
 *        app does not. It rendered
 *        `<h2 class="notion-h2"><notiontextrenderer text="שלום עולם"></notiontextrenderer></h2>`
 *        -- a visually empty heading with the text stranded in an attribute,
 *        the exact SEO/a11y outcome that component exists to prevent.
 *      - `NotionPage.vue` did `resolveComponent('NuxtLink')` for
 *        `pageLinkOptions.component`, so internal Notion page links would render
 *        as inert `<NuxtLink to="...">` tags.
 *
 *    Probing the real app showed what actually resolves by name. Notably even
 *    `components/global/` components do **not** -- Nuxt registers those by
 *    rewriting tags at compile time, not via `app.component()`:
 *
 *      RouterLink COMPONENT | router-link COMPONENT | OverlayScrollbarsComponent COMPONENT
 *      NuxtLink STRING | Loader STRING | Navbar STRING | NotionPage STRING | UButton STRING
 *
 *    So the only names safe to resolve by string are vue-router's built-ins and
 *    whatever a plugin passes to `.component()`, which this guard reads from
 *    `plugins/` rather than hardcoding.
 */

const clientRoot = resolve(__dirname, '../..')

const SCAN_DIRS = ['components', 'pages', 'layouts', 'app']
const IGNORED_DIRS = new Set(['node_modules', '.nuxt', '.output', 'dist', 'coverage'])

/**
 * Globally registered by `app.use(router)`, so a string name resolves.
 * Everything else PascalCase must be imported and passed by reference.
 */
const GLOBALLY_REGISTERED = new Set(['router-link', 'router-view', 'RouterLink', 'RouterView'])

function walk(dir: string, out: string[] = []): string[] {
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return out
  }

  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry)) continue
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (full.endsWith('.vue')) out.push(full)
  }

  return out
}

function vueFiles(): string[] {
  return SCAN_DIRS.flatMap((dir) => walk(join(clientRoot, dir)))
}

/** Every source file a `resolveComponent()` call could hide in. */
function sourceFiles(): string[] {
  const dirs = [...SCAN_DIRS, 'composables', 'plugins', 'lib', 'stores', 'utils']
  const out: string[] = []

  for (const dir of dirs) {
    walkAny(join(clientRoot, dir), out)
  }

  return out
}

function walkAny(dir: string, out: string[]): string[] {
  let entries: string[]
  try {
    entries = readdirSync(dir)
  } catch {
    return out
  }

  for (const entry of entries) {
    if (IGNORED_DIRS.has(entry)) continue
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) walkAny(full, out)
    else if (/\.(vue|js|ts|mjs)$/.test(full)) out.push(full)
  }

  return out
}

/**
 * Blank out comments and string bodies so prose *describing* a defective call
 * is not reported as the call itself. Offsets are preserved so line numbers in
 * the failure message still point at real source.
 */
function neutralize(source: string): string {
  const blank = (match: string) => match.replace(/[^\n]/g, ' ')

  return source
    .replace(/<!--[\s\S]*?-->/g, blank)
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, lead) => lead + blank(m.slice(lead.length)))
}

/**
 * Names a plugin hands to `app.component()`, which *are* globally registered
 * and therefore genuinely resolvable by string. Read from source so the guard
 * follows the app instead of drifting from a hardcoded list.
 */
function pluginRegisteredComponents(): Set<string> {
  const names = new Set<string>()

  for (const file of walkAny(join(clientRoot, 'plugins'), [])) {
    const source = neutralize(readFileSync(file, 'utf8'))
    for (const match of source.matchAll(/\.component\(\s*['"]([^'"]+)['"]/g)) {
      names.add(match[1])
    }
  }

  return names
}

/** Every `:is` / `v-bind:is` binding, with its expression and 1-based line. */
function isBindings(source: string): { expression: string, line: number }[] {
  const found: { expression: string, line: number }[] = []
  const pattern = /(?::|v-bind:)is="([^"]*)"/g

  for (const match of source.matchAll(pattern)) {
    found.push({
      expression: match[1],
      line: source.slice(0, match.index).split('\n').length,
    })
  }

  return found
}

/** The `<script>` blocks, where an imported reference would be declared. */
function scriptSource(source: string): string {
  return [...source.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)]
    .map((match) => match[1])
    .join('\n')
}

describe('dynamic component resolution', () => {
  const files = vueFiles()

  it('scans a meaningful number of components', () => {
    expect(files.length).toBeGreaterThan(200)
  })

  it('never names a component as a string literal in `:is`', () => {
    const offenders: string[] = []

    for (const file of files) {
      const source = readFileSync(file, 'utf8')

      for (const { expression, line } of isBindings(source)) {
        for (const literal of expression.matchAll(/'([^']+)'|"([^"]+)"/g)) {
          const name = literal[1] ?? literal[2]
          if (GLOBALLY_REGISTERED.has(name)) continue

          // A native tag is lowercase and has no dash; anything else is a
          // component name and will not resolve from a string.
          const isNativeTag = /^[a-z][a-z0-9]*$/.test(name)
          if (isNativeTag) continue

          offenders.push(
            `${relative(clientRoot, file)}:${line} -> :is="${expression}" uses the string '${name}'`,
          )
        }
      }
    }

    expect(
      offenders,
      'A quoted component name in `:is` does not resolve -- Vue renders it as an '
      + 'inert native tag (no href, no click, no a11y role). Import it from '
      + "'#components' and pass the reference instead.",
    ).toEqual([])
  })

  it('never passes an undeclared identifier to `:is`', () => {
    const offenders: string[] = []

    for (const file of files) {
      const source = readFileSync(file, 'utf8')
      const bindings = isBindings(source)
      if (bindings.length === 0) continue

      const script = scriptSource(source)

      for (const { expression, line } of bindings) {
        // Strip string literals so their contents are not read as identifiers.
        const withoutStrings = expression.replace(/'[^']*'|"[^"]*"/g, '')

        for (const identifier of withoutStrings.matchAll(/\b[A-Z][A-Za-z0-9_]*\b/g)) {
          const name = identifier[0]

          // Only a component-shaped reference matters here; the binding is
          // resolved from the setup scope, so it must be declared there.
          const declared = new RegExp(
            `(?:\\b(?:import|const|let|var|function|class)\\b[^\\n]*\\b${name}\\b`
            + `|\\b${name}\\b\\s*[,}][^\\n]*from\\s|\\b${name}\\b\\s*:)`,
          ).test(script)

          if (!declared) {
            offenders.push(
              `${relative(clientRoot, file)}:${line} -> :is="${expression}" references `
              + `'${name}', which is not declared in <script>`,
            )
          }
        }
      }
    }

    expect(
      offenders,
      'An undeclared identifier in `:is` resolves to undefined. With children '
      + 'present that is an SSR 500 (`src.replace is not a function`), not a '
      + "silent no-op. Import it from '#components'.",
    ).toEqual([])
  })

  it('never resolves an auto-imported component by string name', () => {
    const registered = pluginRegisteredComponents()
    const offenders: string[] = []

    for (const file of sourceFiles()) {
      const source = neutralize(readFileSync(file, 'utf8'))

      for (const match of source.matchAll(/resolveComponent\(\s*['"]([^'"]+)['"]\s*\)/g)) {
        const name = match[1]
        if (GLOBALLY_REGISTERED.has(name) || registered.has(name)) continue

        const line = source.slice(0, match.index).split('\n').length
        offenders.push(
          `${relative(clientRoot, file)}:${line} -> resolveComponent('${name}')`,
        )
      }
    }

    expect(
      offenders,
      'resolveComponent() only finds *globally registered* components. Nuxt '
      + 'auto-imports (including everything in components/global/) are registered '
      + 'by compile-time tag rewriting, so the lookup fails and Vue falls back to '
      + 'rendering the name as an inert native tag with the props stranded in '
      + 'attributes. Import the component and use the reference instead.',
    ).toEqual([])
  })
})
