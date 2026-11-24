import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

/**
 * Crisp affordance invariants.
 *
 * Formy ships without a Crisp workspace (`NUXT_PUBLIC_CRISP_WEBSITE_ID` is
 * unset), which used to make every Crisp-backed button a silent no-op. The
 * contract now is:
 *
 *  - chat/contact intents open in-app support inside `useCrisp()`, so call
 *    sites need no guard;
 *  - helpdesk *article* affordances have no Formy equivalent, so each call
 *    site must be gated on `crisp.isEnabled` / `isCrispConfigured()` and
 *    reappear as soon as a Crisp website id is configured.
 */

const ROOT = join(__dirname, '..', '..')
const SKIP_DIRS = new Set(['node_modules', '.nuxt', '.output', 'dist', 'test', 'data'])

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') && entry.name !== '.') continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue
      out.push(...sourceFiles(full))
    } else if (/\.(vue|js|ts)$/.test(entry.name)) {
      out.push(full)
    }
  }
  return out
}

const files = sourceFiles(ROOT).map((f) => ({ path: relative(ROOT, f), source: readFileSync(f, 'utf8') }))

const GUARDS = ['crisp.isEnabled', 'isCrispConfigured(']

describe('Crisp affordances', () => {
  it('finds the helpdesk call sites it is meant to protect', () => {
    const helpdeskSites = files.filter(
      (f) => f.path !== 'composables/useCrisp.js' && f.source.includes('openHelpdesk'),
    )

    expect(helpdeskSites.length).toBeGreaterThan(10)
  })

  it('gates every helpdesk affordance on a configured Crisp workspace', () => {
    const unguarded = files
      .filter((f) => f.path !== 'composables/useCrisp.js' && f.source.includes('openHelpdesk'))
      .filter((f) => !GUARDS.some((guard) => f.source.includes(guard)))
      .map((f) => f.path)

    expect(unguarded).toEqual([])
  })

  it('keeps an independent contact fallback when chat is absent or fails', () => {
    const source = readFileSync(join(ROOT, 'composables/useCrisp.js'), 'utf8')

    expect(source).toContain('support.open({ topic, message:')
    expect(source).toContain('if (!isCrispEnabled())')
    expect(source).toContain('onUnavailable: fallback')
    expect(source).toContain("openConversation(message, 'sales')")
  })

  it('gates the chat entry point of the form editor navbar without hiding the menu', () => {
    // The navbar's help control is a menu holding two different things: the
    // guided tour, which always exists, and live chat, which only exists when
    // Crisp is configured. The menu itself must therefore render unconditionally
    // while every call into Crisp stays behind the flag — a single shared
    // `v-if` on the trigger would take the tour down with it.
    const source = readFileSync(
      join(ROOT, 'components/open/forms/components/FormEditorNavbar.vue'),
      'utf8',
    )

    const crispCalls = (source.match(/crisp\.(?!isEnabled)\w+/g) ?? []).length
    const guards = (source.match(/crisp\.isEnabled/g) ?? []).length

    expect(crispCalls).toBeGreaterThan(0)
    expect(guards).toBeGreaterThanOrEqual(crispCalls)
    // The tour lives in the same menu, so the menu is not Crisp-gated.
    expect(source).toContain(':items="helpMenuItems"')
    expect(source).not.toMatch(/<UDropdownMenu\n\s+v-if="crisp\.isEnabled"/)
    expect(source).toContain('onSelect: () => support.open()')
  })

  it('keeps the mailboxes and docs link the fallbacks depend on', () => {
    const config = readFileSync(join(ROOT, 'opnform.config.js'), 'utf8')

    expect(config).toContain('support_email:')
    expect(config).toContain('sales_email:')
    // `stores/working_form.js` opens this; it used to be undefined.
    expect(config).toContain('tech_docs:')
  })
})
