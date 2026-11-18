import { describe, expect, it } from 'vitest'
import { AI_DOCUMENT_ACCEPT, validateAiDocument } from '../../composables/forms/useAiDocumentReader.js'

function file(name: string, type = '', size = 1024) {
  return { name, type, size } as File
}

describe('AI document reader formats', () => {
  it('offers extension entries for formats whose browser mime is unreliable', () => {
    for (const extension of ['.xlsx', '.ods', '.csv', '.tsv', '.pptx', '.odp', '.odt', '.rtf', '.txt', '.md', '.html', '.htm']) {
      expect(AI_DOCUMENT_ACCEPT.split(',')).toContain(extension)
    }
  })

  it('trusts supported extensions locally and leaves proof to the server', () => {
    for (const name of ['טופס.xlsx', 'טופס.csv', 'טופס.pptx', 'טופס.odt', 'טופס.rtf', 'טופס.html']) {
      expect(validateAiDocument(file(name, 'application/octet-stream')), name).toBeNull()
    }
  })

  it('still rejects unsupported names with unsupported mime types', () => {
    expect(validateAiDocument(file('legacy.xls', 'application/vnd.ms-excel'))).toBe('document_unsupported')
    expect(validateAiDocument(file('deck.ppt', 'application/vnd.ms-powerpoint'))).toBe('document_unsupported')
    expect(validateAiDocument(file('notes.pages', 'application/octet-stream'))).toBe('document_unsupported')
  })
})
