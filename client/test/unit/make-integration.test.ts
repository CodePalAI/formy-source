import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { getIntegrationDestination } from '../../lib/integrations/destination.js'
import clientRegistry from '../../data/forms/integrations.json'

const root = resolve(__dirname, '../..')
const apiRegistry = JSON.parse(
  readFileSync(resolve(root, '../api/resources/data/forms/integrations.json'), 'utf8')
)

/**
 * Make used to be a dead end. The card was `is_external` with a `url`, and
 * `index.vue` short-circuits on that pair by opening the link instead of the
 * settings modal — so clicking "Make" navigated to *OpnForm's* Make
 * app-invitation page, which authenticates against opnform.com. There was no
 * way to configure Make on a Formy form at all, and the one affordance the UI
 * offered took the owner to another company's product.
 */
describe('the Make card is configured in Formy, not on someone else', () => {
  it('has no external link for the editor to short-circuit on', () => {
    for (const [source, registry] of [['client', clientRegistry], ['api', apiRegistry]] as const) {
      const make = (registry as Record<string, Record<string, unknown>>).make

      expect(make, source).toBeDefined()
      expect(make, source).not.toHaveProperty('url')
      expect(make, source).not.toHaveProperty('is_external')
      expect(make, source).not.toHaveProperty('is_editable')
      expect(make.file_name, source).toBe('MakeIntegration')
    }
  })

  it('names a settings component that exists', () => {
    // `useComponentRegistry` resolves `file_name` through an explicit map, so
    // a registry entry naming a component nobody registered renders nothing.
    const registry = readFileSync(
      resolve(root, 'composables/components/useComponentRegistry.js'), 'utf8'
    )

    expect(registry).toContain('MakeIntegration.vue')
    expect(() => readFileSync(
      resolve(root, 'components/open/integrations/MakeIntegration.vue')
    )).not.toThrow()
  })

  it('keeps Make on the free tier it was already on', () => {
    expect(clientRegistry.make.required_tier).toBe('free')
  })
})

describe('an automation row says where it actually sends', () => {
  it('reads Make rows from the key the API stores them under', () => {
    expect(getIntegrationDestination({
      integration_id: 'make',
      data: { webhook_url: 'https://hook.eu1.make.com/abc123xyz' },
    })).toEqual({ parts: ['hook.eu1.make.com/…/abc123xyz'], countKey: null, count: 0 })
  })

  it.each(['n8n', 'pabbly', 'albato', 'activepieces'])(
    'reads %s from the same key, because the handler family shares it',
    (integrationId) => {
      expect(getIntegrationDestination({
        integration_id: integrationId,
        data: { webhook_url: 'https://flows.example.test/hooks/inbound' },
      }).parts).toEqual(['flows.example.test/…/inbound'])
    }
  )

  it('reads Zapier from its own key, which is not webhook_url', () => {
    // Zapier's stored shape is frozen by its published app; reading
    // `webhook_url` here would show every Zapier row as having no destination.
    expect(getIntegrationDestination({
      integration_id: 'zapier',
      data: { hook_url: 'https://hooks.zapier.com/hooks/catch/123/abc' },
    }).parts).toEqual(['hooks.zapier.com/…/abc'])
  })

  it('says nothing rather than something wrong when the row has no URL yet', () => {
    expect(getIntegrationDestination({ integration_id: 'make', data: {} }))
      .toEqual({ parts: [], countKey: null, count: 0 })
  })
})
