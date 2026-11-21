import { describe, expect, it } from 'vitest'
import { conflictCount } from '~/lib/studio/run'

/**
 * «אישור כל המאומתים» and «ביטול השינוי כולו» answer with the forms they left
 * as they were (a later change had changed them). The page said «הטפסים חזרו
 * לגרסה הקודמת» of them too; it counts them now, to say so.
 */
describe('the forms an approval or an undo left as they were', () => {
  it('counts the API\'s list, or a bare count, and nothing when there is none', () => {
    expect(conflictCount({ restored: 288, conflicts: [{ document_id: 'a', reason: 'document_changed' }, { document_id: 'b', reason: 'document_changed' }] })).toBe(2)
    expect(conflictCount({ approved: 290, conflicts: [] })).toBe(0)
    expect(conflictCount({ conflicts: 3 })).toBe(3)
    expect(conflictCount({})).toBe(0)
    expect(conflictCount(null)).toBe(0)
  })
})
