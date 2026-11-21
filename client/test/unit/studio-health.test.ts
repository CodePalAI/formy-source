import { describe, expect, it } from 'vitest'
import { documentIssues, HEALTH_KEYS, isTaggedPdf, isUntaggedPdf } from '~/lib/studio/health'

/**
 * What the studio says about any form, whoever's library it is: a PDF a
 * screen reader cannot follow, and an old printed version date. Nothing about
 * a customer (a previous name, a logo, a channel) is ever a fixed badge.
 */
describe('studio library health', () => {
  it('knows only the generic signals', () => {
    expect(HEALTH_KEYS).toEqual(['untagged', 'outdated_year'])
  })

  it('reads accessibility from the tag tree, for PDFs only', () => {
    expect(isTaggedPdf({ format: 'pdf', tagged: true })).toBe(true)
    expect(isUntaggedPdf({ format: 'pdf', tagged: false })).toBe(true)
    expect(isUntaggedPdf({ format: 'pdf', health: { untagged: true } })).toBe(true)
    expect(isUntaggedPdf({ format: 'docx', tagged: false })).toBe(false)
    expect(isTaggedPdf({ format: 'docx', tagged: true })).toBe(false)
  })

  it('lists a document\'s generic issues in badge order', () => {
    expect(documentIssues({ format: 'pdf', tagged: false, health: { outdated_year: true } })).toEqual([{ key: 'untagged' }, { key: 'outdated_year' }])
    expect(documentIssues({ format: 'pdf', tagged: true, health: {} })).toEqual([])
  })

  it('leaves out anything customer-specific, from the report or from the server\'s badges', () => {
    expect(documentIssues({ format: 'pdf', tagged: true, health: { old_name: 12, old_logo: true, fax: 2, whatsapp: 0 } })).toEqual([])
    expect(documentIssues({ badges: ['old_name', 'fax_no_whatsapp', 'outdated_year', 'untagged'] })).toEqual([{ key: 'untagged' }, { key: 'outdated_year' }])
  })
})
