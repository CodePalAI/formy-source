import { describe, expect, it } from 'vitest'
import Errors from '~/composables/lib/vForm/Errors'

describe('field-scoped validation errors', () => {
  it('opts into descendant lookup without changing exact-key getters', () => {
    const errors = new Errors()
    errors.set({ 'files.0': ['יש לבחור קובץ תקין'], filename: ['שם חסר'] })
    expect(errors.has('files')).toBe(false)
    expect(errors.get('files')).toBeUndefined()
    expect(errors.has('files', true)).toBe(true)
    expect(errors.has('file', true)).toBe(false)
    expect(errors.get('files.0')).toBe('יש לבחור קובץ תקין')
  })

  it('clears the changed field and its descendants without clearing similarly named siblings', () => {
    const errors = new Errors()
    errors.set({ files: ['שגיאה'], 'files.0': ['שגיאת קובץ'], 'files.1.type': ['סוג שגוי'], 'files_other.0': ['אחר'], filename: ['שם'] })
    errors.clear('files', true)
    expect(errors.all()).toEqual({ 'files_other.0': ['אחר'], filename: ['שם'] })
  })

  it('retains exact-only clearing for callers that did not request a whole field', () => {
    const errors = new Errors()
    errors.set({ files: ['שגיאה'], 'files.0': ['שגיאת קובץ'] })
    errors.clear('files')
    expect(errors.all()).toEqual({ 'files.0': ['שגיאת קובץ'] })
    errors.clear()
    expect(errors.any()).toBe(false)
  })
})
