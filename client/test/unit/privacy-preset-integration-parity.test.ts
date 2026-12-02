import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  MASKED_FORM_ATTRIBUTES,
  NOTIFICATION_INTEGRATIONS,
} from '../../lib/forms/privacy-presets.js'
import integrationsCatalog from '../../data/forms/integrations.json'

const apiPath = (...parts: string[]) => resolve(__dirname, '../../../api', ...parts)

const policySource = readFileSync(
  apiPath('app/Service/Privacy/FormPrivacyPolicy.php'),
  'utf8',
)

const phpConstantKeys = (name: string) => {
  const block = policySource.split(`const ${name} = [`)[1]?.split('];')[0]
  if (!block) throw new Error(`FormPrivacyPolicy::${name} not found`)
  return Array.from(block.matchAll(/'([^']+)'\s*=>/g), match => match[1]).sort()
}

/*
 * The privacy tab tells an owner which connected integrations keep receiving
 * the response after the preset is on. That sentence is only true while the
 * client's idea of "neutralised by the preset" matches the handlers that
 * actually read the flag. A handler gaining or losing it is a one-line change
 * in a file nobody would think to cross-check, and the failure mode is a
 * privacy claim that is quietly wrong rather than a broken screen.
 */
describe('protected preset parity with the API', () => {
  it('masks exactly the integrations whose handler reads include_submission_data', () => {
    const readsFlag = Object.entries(
      integrationsCatalog as Record<string, { file_name?: string }>,
    )
      .filter(([, entry]) => {
        if (!entry?.file_name) return false
        const handler = readFileSync(
          apiPath('app/Integrations/Handlers', `${entry.file_name}.php`),
          'utf8',
        )
        return handler.includes('include_submission_data')
      })
      .map(([key]) => key)
      .sort()

    expect(readsFlag).toEqual([...NOTIFICATION_INTEGRATIONS].sort())
  })

  it('carries every handler in the catalog, so the join cannot silently skip one', () => {
    const withoutHandler = Object.entries(
      integrationsCatalog as Record<string, { file_name?: string }>,
    )
      .filter(([, entry]) => !entry?.file_name)
      .map(([key]) => key)

    expect(withoutHandler).toEqual([])
    expect(Object.keys(integrationsCatalog).length).toBeGreaterThan(10)
  })

  it('mirrors the masked form attributes the server enforces', () => {
    expect([...MASKED_FORM_ATTRIBUTES].sort())
      .toEqual(phpConstantKeys('MASKED_FORM_ATTRIBUTES'))
  })

  it('names the same presets the server accepts', () => {
    const presets = Array.from(
      policySource.split('const PRESETS = [')[1].split('];')[0].matchAll(/self::(\w+)/g),
      match => match[1],
    )

    expect(presets).toEqual(['PRESET_STANDARD', 'PRESET_PROTECTED'])
    expect(policySource).toContain("PRESET_STANDARD = 'standard'")
    expect(policySource).toContain("PRESET_PROTECTED = 'protected'")
  })
})
