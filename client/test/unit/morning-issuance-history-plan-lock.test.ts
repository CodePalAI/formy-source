import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import integrations from '../../data/forms/integrations.json'

/**
 * The issuance history must outlive the plan that paid for it.
 *
 * `IntegrationModal` makes locked settings inert while keeping them visible.
 * Morning's issuance history once lived inside that component, so a customer who
 * downgraded or cancelled lost the only screen in the product that reads
 * `morning_document_issuances` — records of tax documents that cannot be
 * edited or deleted once issued. The API deliberately keeps the matching
 * endpoint outside its own availability gate (`guardStored`, not `guard`);
 * this pins the client to the same boundary.
 */
const read = (relative: string) =>
  readFileSync(resolve(__dirname, '../..', relative), 'utf8')

const modal = read('components/open/integrations/components/IntegrationModal.vue')
const registry = read('composables/components/useComponentRegistry.js')
const morning = read('components/open/integrations/MorningIntegration.vue')
const history = read('components/open/integrations/components/MorningIssuanceHistory.vue')
const card = read('components/open/integrations/components/IntegrationCard.vue')
const recordModal = read('components/open/integrations/components/IntegrationRecordModal.vue')
const recordsLib = read('lib/integrations/records.js')

describe('Integration record components', () => {
  it('declares Morning issuance history as a record component', () => {
    expect(
      (integrations as Record<string, Record<string, unknown>>).morning.record_component
    ).toBe('MorningIssuanceHistory')
  })

  it('is the only integration that declares one', () => {
    // Only an integration with irreversible external side effects earns this.
    const declaring = Object.entries(
      integrations as Record<string, Record<string, unknown>>
    )
      .filter(([, entry]) => entry.record_component)
      .map(([key]) => key)

    expect(declaring).toEqual(['morning'])
  })

  it('resolves record components through the registry', () => {
    expect(registry).toContain('integrationRecordRegistry')
    expect(registry).toContain(
      "['MorningIssuanceHistory', () => import('~/components/open/integrations/components/MorningIssuanceHistory.vue')]"
    )
    expect(registry).toContain('getIntegrationRecordComponent')
  })

  it('renders the record component outside the plan lock', () => {
    const lockedStart = modal.indexOf('<PlanFeatureGate')
    const settingsEnd = modal.indexOf('</PlanFeatureGate>', lockedStart)
    const recordStart = modal.indexOf('<Suspense v-if="recordComponent && formIntegrationId">')

    // The record block comes after the locked block, and carries no plan test.
    expect(lockedStart).toBeGreaterThanOrEqual(0)
    expect(settingsEnd).toBeGreaterThan(lockedStart)
    expect(recordStart).toBeGreaterThan(settingsEnd)

    const recordBlock = modal.slice(
      recordStart,
      modal.indexOf('</OverlayScrollbarsComponent>')
    )
    expect(recordBlock).not.toContain('isPlanLocked')
  })

  it('does not render the history twice', () => {
    // It used to live inside MorningIntegration, which is the plan-locked half.
    expect(morning).not.toContain('<MorningIssuanceHistory')
    expect(morning).not.toContain("import MorningIssuanceHistory")
  })

  it('lets the history frame itself so it reads the same in both places', () => {
    expect(history).toContain('<MorningSection')
    expect(history).toContain("import MorningSection from './MorningSection.vue'")
  })
})

describe('Records survive the kill switch, not just the plan lock', () => {
  it('resolves record components from the unfiltered registry', () => {
    // `availableIntegrations` drops any entry whose feature flag is off, which
    // is how the kill switch removes Morning. Resolving through it would take
    // the records with it.
    const code = recordsLib.replace(/\/\*[\s\S]*?\*\//g, '')

    expect(code).toContain("import integrationsList from '~/data/forms/integrations.json'")
    expect(code).not.toContain('availableIntegrations')
    expect(code).not.toContain('useFeatureFlag')
  })

  it('opens a record-only door when the type is gone from the registry', () => {
    expect(card).toContain(
      'v-if="form && integration && hasRecords"'
    )
    expect(card).toContain('<IntegrationRecordModal')
    expect(card).toContain(
      "integrationRecordComponent(props.integration.integration_id) !== null"
    )
  })

  it('offers the records in the menu that no longer offers edit', () => {
    // Round 10 removed the dead "edit" item for an unresolved type. That left
    // the menu with no way into the records at all.
    const menu = card.slice(
      card.indexOf('const dropdownItems'),
      card.indexOf('// Past Events option')
    )

    // The predicate matches the modal's exactly. A menu entry that could fire
    // where the modal does not mount would open nothing.
    expect(menu).toContain('if (hasRecords.value) {')
    expect(menu).toContain('showIntegrationRecordModal.value = true')
  })

  it('keeps the settings door shut in that state', () => {
    // There is no registry entry to configure against, and the API rejects a
    // PUT for a type outside the registry with a 422.
    expect(card).toContain('v-if="form && integration && integrationTypeInfo"')
    expect(recordModal).not.toContain('integrationData')
    expect(recordModal).not.toContain('updateIntegration')
    expect(recordModal).not.toMatch(/common\.save/)
  })

  it('resolves the record modal through the same registry the settings modal uses', () => {
    expect(recordModal).toContain('getIntegrationRecordComponent')
    expect(recordModal).toContain(
      "import { integrationRecordComponent } from '~/lib/integrations/records'"
    )
  })
})
