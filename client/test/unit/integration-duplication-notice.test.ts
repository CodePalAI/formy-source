import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { integrationNameList } from '../../lib/integrations/records'
import { isolate, stripBidiControls } from '../../lib/bidi.js'
import registry from '../../data/forms/integrations.json'

/**
 * Duplicating a form does not carry every integration across: some rows are
 * handles on state outside the product (a Zapier subscription, a Google Sheets
 * spreadsheet id), and Morning issues irreversible fiscal documents so its copy
 * arrives switched off. The API reports what it left behind or deactivated and
 * the dashboard has to name it — silence reads as "everything was copied",
 * which is the failure this whole policy exists to prevent.
 */

const ROOT = resolve(__dirname, '../..')

describe('integrationNameList', () => {
  it('resolves registry ids to their display names', () => {
    expect(stripBidiControls(integrationNameList(['zapier', 'google_sheets'])))
      .toBe('Zapier, Google Sheets')
  })

  it('falls back to the raw id so an unknown integration is still named', () => {
    // getAllIntegrations() drops entries whose deployment_flag is off, so the
    // API can legitimately report an id this registry cannot describe. Dropping
    // it from the warning would make the warning wrong rather than incomplete.
    expect(stripBidiControls(integrationNameList(['definitely_not_real'])))
      .toBe('definitely_not_real')
  })

  it('isolates each name so a mixed-script list keeps its authored order', () => {
    // `Zapier, מורנינג (חשבונית ירוקה)` in an RTL sentence has bidi-neutral
    // separators between runs of opposite direction. Without isolates the
    // commas resolve to the paragraph direction and the items swap places.
    const list = integrationNameList(['zapier', 'morning'])

    expect(list).toBe(`${isolate('Zapier')}, ${isolate(registry.morning.name)}`)
    expect(list.startsWith('\u2068')).toBe(true)
    expect(list.endsWith('\u2069')).toBe(true)
  })

  it('returns an empty string for nothing, so callers can test it directly', () => {
    expect(integrationNameList([])).toBe('')
    expect(integrationNameList(undefined as unknown as string[])).toBe('')
    expect(integrationNameList(null as unknown as string[])).toBe('')
  })
})

describe('isolate', () => {
  it('wraps in a first-strong isolate rather than forcing a direction', () => {
    // FSI, not LRI: forcing an LTR base onto Hebrew mirrors its brackets.
    expect(isolate('מורנינג (חשבונית ירוקה)')).toBe('\u2068מורנינג (חשבונית ירוקה)\u2069')
  })

  it('leaves an empty value alone rather than emitting bare control characters', () => {
    expect(isolate('')).toBe('')
    expect(isolate(null)).toBe('')
    expect(isolate(undefined)).toBe('')
  })
})

describe('every surface that duplicates a form reports the outcome', () => {
  // Both routed duplicate call sites. A third would reintroduce the silence
  // this change removes, so they are pinned rather than assumed.
  const SURFACES = [
    'components/pages/forms/show/ExtraMenu.vue',
    'pages/home-backup.vue',
  ]

  it.each(SURFACES)('%s reads integration_copy_notice off the response', (file) => {
    const source = readFileSync(resolve(ROOT, file), 'utf8')

    expect(source).toContain('integration_copy_notice')
    expect(source).toContain('integrationNameList')
    expect(source).toContain('dashboard.toasts.duplicate_integrations_skipped')
    expect(source).toContain('dashboard.toasts.duplicate_integrations_deactivated')
  })
})

describe('the registry declares a duplication policy the API understands', () => {
  const POLICIES = ['copy', 'inactive', 'skip']

  it('only uses policy values the backend duplicator recognises', () => {
    // An unrecognised string fails closed to `skip` server-side, so a typo
    // here silently stops copying an integration instead of erroring.
    for (const [id, entry] of Object.entries(registry as Record<string, { duplication?: string }>)) {
      if (entry.duplication === undefined) continue
      expect(POLICIES, `${id} declares an unknown duplication policy`).toContain(entry.duplication)
    }
  })

  it('keeps the client registry in step with the API registry', () => {
    // Two copies of this file exist; the API one is authoritative because it
    // is what the duplicator reads. A client-only edit would make the warning
    // describe behaviour the server does not have.
    const api = JSON.parse(
      readFileSync(resolve(ROOT, '../api/resources/data/forms/integrations.json'), 'utf8'),
    ) as Record<string, { duplication?: string }>

    for (const [id, entry] of Object.entries(api)) {
      expect(
        (registry as Record<string, { duplication?: string }>)[id]?.duplication,
        `duplication policy for "${id}" differs between the two registries`,
      ).toBe(entry.duplication)
    }
  })
})
