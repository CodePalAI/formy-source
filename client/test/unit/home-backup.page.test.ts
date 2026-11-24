import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * /home-backup route contract.
 *
 * Originally authored in Phase 1 as a mirror-check against `/home`. Phase 4
 * intentionally replaces `/home` with the OpnForm-parity Hebrew dashboard
 * while `/home-backup` remains the MVP fallback. From Phase 4 onward the
 * two pages diverge by design, so this suite pins only the invariants that
 * make `/home-backup` a working MVP dashboard on its own terms:
 *
 *   1. Route exists on disk.
 *   2. `definePageMeta` — middleware ['auth'], layout 'mvp-dashboard'.
 *   3. Imports the MVP components + composables.
 *   4. Exposes the MVP handler function signatures.
 *   5. Still calls `useDashboardForms({ search, status, enabled })` so the
 *      MVP cache keys line up with BE expectations.
 */

const ROOT = resolve(__dirname, '../..')
const BACKUP = readFileSync(resolve(ROOT, 'pages/home-backup.vue'), 'utf8')

const EXPECTED_IMPORTS = [
  `import DashboardHeader from '~/components/dashboard/mvp/DashboardHeader.vue'`,
  `import DashboardToolbar from '~/components/dashboard/mvp/DashboardToolbar.vue'`,
  `import DashboardFormTable from '~/components/dashboard/mvp/DashboardFormTable.vue'`,
  `import RenameFormModal from '~/components/dashboard/mvp/RenameFormModal.vue'`,
  `import { useDashboardForms } from '~/composables/query/forms/useDashboardForms'`,
  `import { useForms } from '~/composables/query/forms/useForms'`,
]

const EXPECTED_HANDLERS = [
  'function openRename(form)',
  'function onRenameSubmit({ id, title, expectedRevision })',
  'function onTogglePublish(payload)',
  'function onDuplicate(form)',
  'function onDelete(form)',
  'function confirmDelete()',
]

describe('/home-backup page contract (MVP fallback)', () => {
  it('exists on disk', () => {
    expect(BACKUP.length).toBeGreaterThan(0)
  })

  it('declares the MVP layout and auth middleware', () => {
    expect(BACKUP).toMatch(/definePageMeta\(\{[\s\S]*?middleware:\s*\['auth'\][\s\S]*?layout:\s*'mvp-dashboard'[\s\S]*?\}\)/)
  })

  it('imports every MVP component and composable', () => {
    for (const imp of EXPECTED_IMPORTS) {
      expect(BACKUP, `home-backup.vue missing import: ${imp}`).toContain(imp)
    }
  })

  it('defines every MVP handler function', () => {
    for (const handler of EXPECTED_HANDLERS) {
      expect(BACKUP, `home-backup.vue missing handler: ${handler}`).toContain(handler)
    }
  })

  it('renders the Hebrew load-more label verbatim', () => {
    expect(BACKUP).toContain('label="טען עוד"')
  })

  it('wires DashboardFormTable to the expected event handlers', () => {
    for (const evt of [
      '@rename="openRename"',
      '@toggle-publish="onTogglePublish"',
      '@duplicate="onDuplicate"',
      '@delete="onDelete"',
    ]) {
      expect(BACKUP, `home-backup.vue missing binding: ${evt}`).toContain(evt)
    }
  })

  it('marks itself as a backup via updated SEO title', () => {
    expect(BACKUP).toMatch(/title:\s*'דאשבורד גיבוי/)
  })

  it('shows a banner pointing users back to /home', () => {
    expect(BACKUP).toContain('/home')
    expect(BACKUP).toMatch(/NuxtLink\s+to="\/home"/)
    expect(BACKUP).toContain('דאשבורד גיבוי')
  })

  it('wires useDashboardForms with the MVP filter contract', () => {
    // Cache-key contract with the MVP BE: `{ search, status, enabled }`.
    const call = /useDashboardForms\(\{\s*search:\s*debouncedSearch,\s*status:\s*statusTab,/
    expect(BACKUP).toMatch(call)
  })

  it('asks about the signed-document balance before its toggle publishes, as /home does', () => {
    const handler = BACKUP.slice(BACKUP.indexOf('function onTogglePublish(payload)'))
    const body = handler.slice(0, handler.indexOf('\n}\n'))

    expect(body).toContain("if (payload.visibility !== 'public' || !form) return run()")
    expect(body).toContain("surface: 'dashboard_backup'")
    // The mutation only runs once the author has chosen to publish.
    expect(body).toMatch(/confirmPublish\([\s\S]*\.then\(\(decision\) => \{\s*if \(decision === 'publish'\) run\(\)/)
  })
})
