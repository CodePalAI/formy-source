import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Every plan gate on the client names a feature. Nothing checked that the
 * feature exists.
 *
 * The failure this guards is quiet in both directions. `workspaceHasPlanFeature`
 * answers `false` for a key the matrix does not declare, so a typo or a retired
 * name locks a capability away on every plan including the ones that pay for
 * it — and it locks it away *in the UI only*, because the server gates by its
 * own list, so the feature keeps working over the API while being invisible in
 * the product. That is exactly the shape of the bug that hid the "suggest
 * values from past responses" switch from every free author: a panel gated on
 * a feature that had nothing to do with what was inside it.
 *
 * A name that does not exist is the automatable half of that. Whether a gate
 * protects what it names is a reading exercise, and the audit that did it once
 * is recorded in the second test below.
 */

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

const plansPhp = readFileSync(resolve(clientRoot, '../api/config/plans.php'), 'utf-8')

const featureBlocks = [...plansPhp.matchAll(/'features'\s*=>\s*\[([\s\S]*?)\n\s{12}\]/g)]

/** Every key declared inside any tier's `features` block. */
const declaredFeatures = new Set(
  featureBlocks.flatMap((block) => [...block[1].matchAll(/'([a-z0-9_]+)'\s*=>/g)].map((m) => m[1])),
)

function* vueAndJsFiles(dir: string): Generator<string> {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry.startsWith('.')) continue

    const full = join(dir, entry)

    if (statSync(full).isDirectory()) {
      yield* vueAndJsFiles(full)

      continue
    }

    if (/\.(vue|js|ts)$/.test(entry)) yield full
  }
}

/** Where a gate key appears, so a failure names the file to open. */
function collectGateKeys(): Map<string, string[]> {
  const found = new Map<string, string[]>()

  const patterns = [
    // <ProTag feature="…">
    /\bfeature="([a-z0-9_]+)"/g,
    // workspaceHasPlanFeature(thing, '…')
    /workspaceHasPlanFeature\([^,)]+,\s*['"]([a-z0-9_]+)['"]/g,
    // usePlanFeatureGate('…')
    /usePlanFeatureGate\(\s*['"]([a-z0-9_]+)['"]/g,
  ]

  for (const dir of ['components', 'pages', 'composables']) {
    for (const file of vueAndJsFiles(resolve(clientRoot, dir))) {
      const source = readFileSync(file, 'utf-8')

      for (const pattern of patterns) {
        for (const match of source.matchAll(pattern)) {
          const key = match[1]
          found.set(key, [...(found.get(key) ?? []), file.slice(clientRoot.length + 1)])
        }
      }
    }
  }

  return found
}

describe('client plan gates name real features', () => {
  const gates = collectGateKeys()

  it('found the gates at all, so the rest of this is not vacuous', () => {
    // One block per tier. Pinned against the tiers themselves rather than a
    // number, because the block regex leans on the indentation in `plans.php`:
    // reformat that file and this would quietly capture fewer tiers, which
    // fails in the dangerous direction — a gate key would look undeclared, or
    // worse, the set would shrink to something every key happens to be in.
    const tierCount = [...plansPhp.matchAll(/^\s{8}'[a-z]+' => \[$/gm)].length

    expect(tierCount).toBeGreaterThan(3)
    expect(featureBlocks).toHaveLength(tierCount)
    expect(declaredFeatures.size).toBeGreaterThan(10)
    expect(gates.size).toBeGreaterThan(10)
  })

  it('gates only on features the plan matrix declares', () => {
    const undeclared = [...gates.entries()]
      .filter(([key]) => !declaredFeatures.has(key))
      .map(([key, files]) => `${key} (${files[0]})`)

    // A gate on a name that does not exist is answered `false` on every plan,
    // so the capability is hidden from the people paying for it while still
    // reachable over the API.
    expect(undeclared).toEqual([])
  })
})

/**
 * The half no regex can check: a gate can name a real feature and still guard
 * the wrong thing. `FieldOptions.vue` gated the whole select-option editor on
 * `file_upload` — a real feature, correctly spelled — while the panel behind it
 * held the suggestions switch and per-option conditions, which the server gave
 * away free. Both sides "worked", so no test could fail.
 *
 * This is the record of reading all of them once. It is a checklist, not a
 * derivation: when a gate is added, add it here having checked what it covers.
 */
describe('every gate covers what it names', () => {
  const AUDITED = [
    'analytics',
    // Shows a notice, suppresses the cost estimate, and names the plan on the
    // clickable send upgrade. The wizard itself stays usable: picking a form,
    // pasting a list, mapping columns and saving a group are all free, and the
    // list survives the upgrade.
    'bulk_send',
    'custom_code',
    'custom_css',
    // Keeps the SMTP credential preview visible without allowing changes.
    'custom_smtp',
    'database_fields_update',
    'drive_folder_routing',
    'editable_submissions',
    'email_advanced_recipients',
    'email_appearance',
    // Post-fix: badges the display-style selector and the per-option image
    // controls. It used to wrap the whole option editor, including the
    // suggestions switch and per-option conditions, which are free.
    'file_upload',
    'generated_ids',
    'ip_tracking',
    // Gates Morning availability itself, not the records screen — which has to
    // outlive the switch so an owner can still reconcile what it issued.
    'morning_integration',
    'partial_submissions',
    'phone_delivery',
    'pro_integrations',
    // Gates turning the protected preset ON, and nothing else. Turning it OFF
    // is ungated on both sides, so a downgraded workspace is never stranded in
    // a mode it cannot leave; the tab, the limits and the retention fields stay
    // readable on every plan. It withholds a stricter setting rather than
    // hiding an existing capability — free and lite cannot collect IPs or
    // partial responses at all, so their baseline is already the stricter one.
    'protected_questionnaire',
    'redirect_url',
    'remove_branding',
    'repeatable_groups',
    'seo_meta',
    'secret_input',
    // Keeps invite actions visible without granting extra seats.
    'team_invites',
  ]

  it('has read every gate currently in the client', () => {
    const unaudited = [...collectGateKeys().keys()].filter((key) => !AUDITED.includes(key))

    // A new gate is a new chance to hide something free behind something paid.
    // Read what it wraps, then add it above.
    expect(unaudited).toEqual([])
  })
})
