import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { FALLBACK_PLAN_MATRIX, normalizeMatrix } from '../../lib/billing/plan-matrix'
import { minimumTierFor, resolveCapabilityChips } from '../../lib/landing/capability-chips.js'
import { useLandingContent } from '../../composables/useLandingContent'

const content = useLandingContent()
const tiers = normalizeMatrix(FALLBACK_PLAN_MATRIX)
const plans = readFileSync(resolve(__dirname, '../../../api/config/plans.php'), 'utf8')

// The value plans.php gives a feature on each tier, in ladder order.
function backendFeature(feature: string) {
  return [...plans.matchAll(new RegExp(`'${feature}' => (true|false)`, 'g'))].map(match => match[1] === 'true')
}

describe('homepage capability chips', () => {
  it('names the lowest tier that has a feature, null when Free has it, undefined when none does', () => {
    expect(minimumTierFor(tiers, 'ai_generation')).toBeNull()
    expect(minimumTierFor(tiers, 'signing_flows')).toBeNull()
    expect(minimumTierFor(tiers, 'bulk_send')).toBe('lite')
    expect(minimumTierFor(tiers, 'no_such_feature')).toBeUndefined()
    expect(minimumTierFor(tiers, undefined)).toBeNull()
  })

  it('gates every chip from the same booleans the API enforces', () => {
    for (const chip of content.capabilityChips.filter(item => item.feature)) {
      const backend = backendFeature(chip.feature!)
      expect(backend, chip.feature).toHaveLength(tiers.length)
      expect(tiers.map(tier => tier.features[chip.feature!] === true), chip.feature).toEqual(backend)
    }
  })

  it('shows the real capabilities, with "Lite and up" on bulk send only', () => {
    const chips = resolveCapabilityChips(content.capabilityChips, { tiers })
    expect(chips.map(chip => chip.key)).toEqual(['ai', 'logic', 'calculations', 'validation', 'signing', 'pdf', 'bulk', 'api'])
    expect(chips.filter(chip => chip.minTier).map(chip => [chip.key, chip.minTier])).toEqual([['bulk', 'lite']])
    expect(chips.find(chip => chip.key === 'ai')).toMatchObject({ to: '/features/ai-form-builder', minTier: null })
  })

  it('drops a chip no tier has and hides hosted-only chips on a closed self-hosted instance', () => {
    expect(resolveCapabilityChips([{ key: 'x', feature: 'no_such_feature' }], { tiers })).toEqual([])
    const selfHosted = resolveCapabilityChips(content.capabilityChips, { tiers, selfHosted: true })
    expect(selfHosted.map(chip => chip.key)).not.toContain('ai')
    expect(selfHosted.map(chip => chip.key)).not.toContain('signing')
    expect(selfHosted.map(chip => chip.key)).toContain('bulk')
  })

  it('names only channels Formy ships, and never says Formy itself sends SMS or WhatsApp', () => {
    const channels = [...content.heroChannels.send, ...content.heroChannels.receive]
    expect(channels.map(channel => channel.key)).toEqual(['whatsapp', 'email', 'qr', 'embed', 'pdf', 'sheets'])
    expect(content.heroChannels.send.find(channel => channel.key === 'whatsapp')!.label).toContain('קישור')
    const copy = JSON.stringify([content.heroChannels, content.capabilityChips])
    expect(copy).not.toMatch(/SMS|מסרון|Slack|Notion|Zapier|SSO|CRM|שולחים בוואטסאפ/)
  })
})
