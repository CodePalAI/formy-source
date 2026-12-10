import { describe, expect, it } from 'vitest'
import { createI18n } from 'vue-i18n'
import { minimumFamilyForScenario } from '../../lib/plan/feature-gates'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'
import he from '../../i18n/lang/he.json'
import en from '../../i18n/lang/en.json'

/**
 * The sentence an author reads after a save deleted part of their form.
 *
 * Asserted against the real bundles through real vue-i18n, because the two
 * things that can go wrong here are invisible to a component test: the nuxt
 * test environment resolves `t()` to the key, and `count` is a *reserved*
 * name in @intlify — it selects a plural branch rather than interpolating,
 * which is why the count has to be passed as the third argument too.
 */
const translator = (locale: string) =>
  createI18n({ legacy: false, locale, fallbackLocale: 'en', messages: { he, en } }).global.t

const STRIP_CODES = [
  'remove_branding',
  'partial_submissions',
  'ip_tracking',
  'editable_submissions',
  'custom_code',
  'custom_css',
  'seo_meta',
  'redirect_url',
  'database_fields_update',
  'secret_input',
  'file_upload',
  'generated_ids',
  'analytics',
]

describe('stripped-capability copy', () => {
  it.each(['he', 'en'])('agrees with itself in the singular (%s)', (locale) => {
    const t = translator(locale)
    const title = t('plan_limits.strip_warnings_banner.title', { count: 1 }, 1)
    const description = t('plan_limits.strip_warnings_banner.description', { features: 'X' }, 1)

    // "1 capabilities were not saved" is how a careful report reads as machine
    // output, and one capability is the common case.
    expect(title).not.toContain('{count}')
    expect(title).not.toMatch(/^1 capabilities/)
    expect(description).toContain('X')
    expect(description).not.toContain('{features}')
  })

  it.each(['he', 'en'])('uses the plural branch for several (%s)', (locale) => {
    const t = translator(locale)

    expect(t('plan_limits.strip_warnings_banner.title', { count: 3 }, 3)).toContain('3')
    expect(t('plan_limits.strip_warnings_banner.description', { features: 'A, B, C' }, 3))
      .toContain('A, B, C')
  })

  it.each(['he', 'en'])('differs between one and many, so the count is doing work (%s)', (locale) => {
    const t = translator(locale)
    const one = t('plan_limits.strip_warnings_banner.title', { count: 1 }, 1)
    const many = t('plan_limits.strip_warnings_banner.title', { count: 2 }, 2)

    expect(one).not.toBe(many)
  })

  it.each(['he', 'en'])('has a noun for every capability a save can strip (%s)', (locale) => {
    const t = translator(locale)

    for (const code of STRIP_CODES) {
      const key = `plan_limits.strip_features.${code}`
      // A missing key resolves to itself, which is the fallback the runtime
      // relies on — so this is also what keeps that fallback honest.
      expect(t(key)).not.toBe(key)
    }
  })

  it('keeps the two bundles in step on those nouns', () => {
    const heNouns = Object.keys((he as any).plan_limits.strip_features).sort()
    const enNouns = Object.keys((en as any).plan_limits.strip_features).sort()

    expect(heNouns).toEqual(enNouns)
  })

  /**
   * Both surfaces pick which plan to offer by ranking these against
   * `tier_order`. A code whose family is not in that list ranks -1 alongside
   * every other, the reduce keeps its seed, and the author is quietly offered
   * whichever capability the server happened to list first — cheapest, since
   * the coercion tables are declared cheapest-first.
   */
  it('maps every capability to a plan the ladder knows', () => {
    for (const code of STRIP_CODES) {
      expect(FALLBACK_PLAN_MATRIX.tier_order).toContain(minimumFamilyForScenario(code))
    }
  })

  it('does not put them all on one rung, or the ranking proves nothing', () => {
    const families = new Set(STRIP_CODES.map((code) => minimumFamilyForScenario(code)))

    expect(families.size).toBeGreaterThan(1)
  })
})
