import { describe, expect, it } from 'vitest'
import {
  hasFormDefinitionRevision, savedFormFromResponse, snapshotFormDefinition, reconcileRelatedDefinition,
} from '~/lib/forms/definition-revision'

const form = () => {
  const nested: { keep: boolean; remove?: boolean } = { keep: true, remove: true }
  return {
    id: 42, definition_revision: 7, etag: '"form-42-v7"', title: 'Local',
    properties: [],
    pdf_settings: { enabled: false, show_on_thank_you: false, nested },
  }
}

describe('canonical definition metadata', () => {
  it.each([undefined, null, 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])('rejects an invalid submitted base %s', (revision) => {
    const current = form()
    const submitted = { ...snapshotFormDefinition(current), definition_revision: revision }
    expect(() => reconcileRelatedDefinition(current, submitted, {
      definition_revision: 8, etag: '"form-42-v8"',
    })).toThrow('invalid_form_revision_base')
    expect(current).toEqual(form())
  })

  it.each([
    { definition_revision: 0, etag: '"form-42-v0"' },
    { definition_revision: 8, etag: '"form-43-v8"' },
    { definition_revision: 8, etag: 'W/"form-42-v8"' },
    { definition_revision: 8, etag: '"form-42-v7"' },
    { definition_revision: '8', etag: '"form-42-v8"' },
  ])('rejects malformed or differently scoped metadata', (metadata) => {
    const current = form()
    expect(hasFormDefinitionRevision(42, metadata)).toBe(false)
    expect(() => reconcileRelatedDefinition(current, snapshotFormDefinition(current), metadata))
      .toThrow('invalid_form_revision_response')
    expect(current).toEqual(form())
  })

  it('checks successful full-save metadata and identity before any cache or draft promotion', () => {
    const saved = form()
    expect(savedFormFromResponse({ form: saved }, 42, 7)).toBe(saved)
    expect(() => savedFormFromResponse({ form: { ...saved, etag: undefined } })).toThrow('invalid_save_response')
    expect(() => savedFormFromResponse({ form: saved }, 43, 7)).toThrow('invalid_save_response')
    expect(() => savedFormFromResponse({ form: saved }, 42, 8)).toThrow('invalid_save_response')
    expect(() => savedFormFromResponse({ form: { ...saved, properties: undefined } })).toThrow('invalid_save_response')
  })
})

describe('related-definition response reconciliation', () => {
  it('merges canonical nested settings without losing newer local edits or deletions', () => {
    const current = form()
    const submitted = snapshotFormDefinition(current, ['pdf_settings'])
    current.pdf_settings.show_on_thank_you = true
    delete current.pdf_settings.nested.remove
    const response = {
      definition_revision: 8, etag: '"form-42-v8"',
      pdf_settings: { ...submitted.pdf_settings, enabled: true, nested: { ...submitted.pdf_settings.nested, added: true } },
    }

    expect(reconcileRelatedDefinition(current, submitted, response)).toBe(true)
    expect(current.pdf_settings).toEqual({
      enabled: true, show_on_thank_you: true, nested: { keep: true, added: true },
    })
    expect(current.definition_revision).toBe(8)
    expect(current.etag).toBe('"form-42-v8"')
    expect(current.title).toBe('Local')
    current.pdf_settings.nested.keep = false
    expect(response.pdf_settings.nested.keep).toBe(true)
    expect(submitted.pdf_settings.nested.remove).toBe(true)
  })

  it('does not adopt a superseded response or another target even when revisions happen to match', () => {
    const current = form()
    const submitted = snapshotFormDefinition(current, ['pdf_settings'])
    current.definition_revision = 9
    current.etag = '"form-42-v9"'
    expect(reconcileRelatedDefinition(current, submitted, { definition_revision: 8, etag: '"form-42-v8"' })).toBe(false)
    expect(current.definition_revision).toBe(9)
    current.id = 43
    current.definition_revision = 7
    expect(reconcileRelatedDefinition(current, submitted, { definition_revision: 8, etag: '"form-42-v8"' })).toBe(false)
    expect(current.id).toBe(43)
    expect(current.definition_revision).toBe(7)
  })

  it('accepts a confirmed no-op but never a lower revision', () => {
    const current = form()
    const submitted = snapshotFormDefinition(current)
    expect(reconcileRelatedDefinition(current, submitted, { definition_revision: 7, etag: '"form-42-v7"' })).toBe(true)
    expect(() => reconcileRelatedDefinition(current, submitted, { definition_revision: 6, etag: '"form-42-v6"' }))
      .toThrow('invalid_form_revision_response')
    expect(current).toEqual(form())
  })
})
