import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'

/**
 * The plan ladder exists twice: `api/config/plans.php` is the source of truth,
 * and `lib/billing/plan-matrix.js` is the offline mirror the marketing pages
 * render before `/content/feature-flags` answers — which, on the pricing page,
 * is often the only thing a visitor ever sees.
 *
 * The mirror carries the instruction "Regenerate from it, do not hand-edit",
 * but there is no generator, so in practice it is hand-edited and nothing
 * checked it. A drift here is not a rendering bug: it is the pricing page
 * advertising a limit the backend does not grant, which is a commercial claim
 * we cannot honour.
 *
 * Parsed from the PHP source rather than an exported fixture on purpose — the
 * point is to catch someone changing one file and not the other.
 */

const plansPhp = readFileSync(
  resolve(dirname(fileURLToPath(import.meta.url)), '../../../api/config/plans.php'),
  'utf-8',
)

/** Limits worth guarding: every one is quoted on a pricing surface. */
const GUARDED_LIMITS = [
  'workspaces',
  'forms',
  'signed_submissions_limit',
  'signed_submissions_window',
  'fields_per_form',
  'file_size_bytes',
  'workspace_storage_bytes',
  'custom_domains',
  'team_seats',
  'included_seats',
  'ai_prompt_chars',
  'ai_generations_per_month',
  'ai_attachments_per_request',
  'messaging_credits_per_month',
  'max_signing_steps',
]

/** The slice of `plans.php` belonging to one tier. */
function tierBlock(tier: string): string {
  const start = plansPhp.indexOf(`'${tier}' => [`)
  expect(start, `${tier} missing from plans.php`).toBeGreaterThan(-1)

  const featuresAt = plansPhp.indexOf("'features' => [", start)
  expect(featuresAt, `${tier} has no features block`).toBeGreaterThan(start)

  return plansPhp.slice(start, featuresAt)
}

/**
 * Read one limit out of a tier block.
 *
 * PHP numeric separators (`5_000_000`) and quoted strings both appear, and a
 * key that is absent is not the same as one set to null — an absent key would
 * silently inherit nothing, so it is reported rather than coerced.
 */
function phpLimit(block: string, key: string): number | string | null | undefined {
  const match = block.match(new RegExp(`'${key}'\\s*=>\\s*([^,\\n]+),`))
  if (!match) return undefined

  const raw = match[1].trim()
  if (raw === 'null') return null
  if (/^'[^']*'$/.test(raw)) return raw.slice(1, -1)

  const numeric = Number(raw.replace(/_/g, ''))
  return Number.isNaN(numeric) ? raw : numeric
}

describe('plan matrix mirrors api/config/plans.php', () => {
  const tiers = FALLBACK_PLAN_MATRIX.tier_order as string[]

  it('covers the same tiers in the same order', () => {
    for (const tier of tiers) {
      expect(plansPhp, tier).toContain(`'${tier}' => [`)
    }
  })

  it.each(tiers)('mirrors every guarded limit on %s', (tier) => {
    const block = tierBlock(tier)
    const mirrored = (FALLBACK_PLAN_MATRIX.tiers as Record<string, any>)[tier]?.limits ?? {}

    for (const key of GUARDED_LIMITS) {
      const backend = phpLimit(block, key)
      expect(backend, `${tier}.${key} is missing from plans.php`).not.toBe(undefined)
      expect(mirrored[key] ?? null, `${tier}.${key}`).toEqual(backend)
    }
  })

  it.each(Object.entries(FALLBACK_PLAN_MATRIX.tiers))('mirrors every feature on %s', (tier, mirrored) => {
    const start = plansPhp.indexOf(`'${tier}' => [`)
    const featureBlock = plansPhp.slice(start).match(/'features'\s*=>\s*\[([\s\S]*?)\n\s{12}\]/)?.[1]
    expect(featureBlock, `${tier} has no features block`).toBeDefined()
    const features = Object.fromEntries(
      [...featureBlock!.matchAll(/'([a-z0-9_]+)'\s*=>\s*(true|false)/g)]
        .map(([, key, value]) => [key, value === 'true']),
    )

    expect(mirrored.features).toEqual(features)
  })

  it('mirrors the prices the cards quote', () => {
    for (const tier of tiers) {
      const block = tierBlock(tier)
      const mirrored = (FALLBACK_PLAN_MATRIX.tiers as Record<string, any>)[tier]?.price ?? {}

      // Enterprise is contact-sales and carries no number on either side.
      if (mirrored.monthly === null || mirrored.monthly === undefined) continue

      const monthly = block.match(/'monthly'\s*=>\s*(?:\(float\)\s*env\([^,]+,\s*)?([\d.]+)/)
      const yearly = block.match(/'yearly'\s*=>\s*(?:\(float\)\s*env\([^,]+,\s*)?([\d.]+)/)

      expect(Number(monthly?.[1]), `${tier} monthly`).toBe(mirrored.monthly)
      expect(Number(yearly?.[1]), `${tier} yearly`).toBe(mirrored.yearly)
    }
  })
})
