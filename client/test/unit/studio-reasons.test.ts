import { describe, expect, it } from 'vitest'
import {
  hasLegalReview,
  hasManualReview,
  hasTechnicalIssue,
  matchesReasonFilter,
  mergeReasonItems,
  REASON_FILTERS,
  REASON_PARAMS,
  reasonBucket,
  reasonCodes,
  reasonScanScopes,
} from '~/lib/studio/reasons'

/**
 * The three review filters split the documents to check by why they need a
 * person, as the API does: a problem with the file first (so a broken file
 * never hides behind a legal hold), then a legal decision, then anything else
 * a person should look at (an Arabic line, an unsure reference, no code at
 * all). Each document is in exactly one, so the filters add up to the 🟡
 * count and none is out of reach; a code the client does not know yet is a
 * problem rather than hidden.
 */
describe('studio review reasons', () => {
  const legal = { qa: { reason_codes: ['legal_review'] } }
  const font = { qa: { reason_codes: ['font_glyphs_missing'] } }
  const both = { qa: { reason_codes: ['legal_review', 'no_room'] } }
  const info = { qa: { reason_codes: ['font_fallback_new_line', 'faux_bold'] } }
  const unknown = { qa: { reason_codes: ['something_new'] } }
  const unsure = { qa: { reason_codes: ['review_needed'] } }
  const none = { qa: {} }

  it('reads codes from the QA report', () => {
    expect(reasonCodes(both)).toEqual(['legal_review', 'no_room'])
    expect(reasonCodes(none)).toEqual([])
    expect(reasonCodes(null)).toEqual([])
  })

  it('finds a legal decision', () => {
    expect(hasLegalReview(legal)).toBe(true)
    expect(hasLegalReview(both)).toBe(true)
    expect(hasLegalReview(font)).toBe(false)
  })

  it('treats technical and unknown codes as a problem, informative ones as none', () => {
    expect(hasTechnicalIssue(font)).toBe(true)
    expect(hasTechnicalIssue(both)).toBe(true)
    expect(hasTechnicalIssue(unknown)).toBe(true)
    expect(hasTechnicalIssue(info)).toBe(false)
    expect(hasTechnicalIssue(legal)).toBe(false)
  })

  it('never takes the engine\'s notes about the PDF itself for a problem, on a verified document or one to check', () => {
    // Engine 0.5.3.11: scanned pages, a repaired file, restrictions dropped. Notes never lower the grade.
    for (const note of ['scanned_pages', 'repaired_file', 'restrictions_dropped']) {
      const green = { grade: 'green', qa: { grade: 'green', reason_codes: [note] } }
      expect(hasTechnicalIssue(green), note).toBe(false)
      expect(reasonBucket(green), note).toBe('review')
      expect(hasTechnicalIssue({ qa: { reason_codes: [note, 'faux_bold'] } }), note).toBe(false)
      expect(reasonBucket({ qa: { reason_codes: [note, 'legal_review'] } }), note).toBe('legal')
      // Beside a real problem, the problem still leads
      expect(reasonBucket({ qa: { reason_codes: [note, 'no_room'] } }), note).toBe('technical')
    }
  })

  it('gives a spot left for a person its own family', () => {
    expect(hasManualReview(unsure)).toBe(true)
    expect(hasTechnicalIssue(unsure)).toBe(false)
    expect(hasLegalReview(unsure)).toBe(false)
  })

  it('puts each document in one family: the file, then legal, then a person\'s look', () => {
    expect(reasonBucket(font)).toBe('technical')
    expect(reasonBucket(unknown)).toBe('technical')
    expect(reasonBucket(both)).toBe('technical')
    expect(reasonBucket({ qa: { reason_codes: ['no_room', 'review_needed'] } })).toBe('technical')
    expect(reasonBucket(legal)).toBe('legal')
    expect(reasonBucket({ qa: { reason_codes: ['review_needed', 'legal_review', 'faux_bold'] } })).toBe('legal')
    expect(reasonBucket(unsure)).toBe('review')
    expect(reasonBucket(info)).toBe('review')
    expect(reasonBucket(none)).toBe('review')
  })

  it('filters by family, or not at all, and the families add up', () => {
    const items = [legal, font, both, info, unknown, unsure, none]
    expect(items.filter(item => matchesReasonFilter(item, 'legal'))).toEqual([legal])
    expect(items.filter(item => matchesReasonFilter(item, 'review'))).toEqual([info, unsure, none])
    expect(items.filter(item => matchesReasonFilter(item, 'technical'))).toEqual([font, both, unknown])
    expect(items.filter(item => matchesReasonFilter(item, null))).toHaveLength(items.length)
    const sum = REASON_FILTERS.reduce((total, filter) => total + items.filter(item => matchesReasonFilter(item, filter)).length, 0)
    expect(sum).toBe(items.length)
  })

  it('asks the server by its own names, within the documents to check', () => {
    expect(REASON_PARAMS).toEqual({ legal: 'legal_review', technical: 'technical', review: 'review' })
    expect(reasonScanScopes()).toEqual([{ grade: 'yellow' }])
  })

  it('keeps the matches from every list, newest first', () => {
    const older = { id: 'a', finished_at: '2026-10-14T10:00:00Z', qa: { reason_codes: ['no_room'] } }
    const newer = { id: 'b', finished_at: '2026-10-14T11:00:00Z', qa: { reason_codes: ['font_glyphs_missing'] } }
    const legalOnly = { id: 'c', finished_at: '2026-10-14T12:00:00Z', qa: { reason_codes: ['legal_review'] } }
    expect(mergeReasonItems([older, legalOnly, newer], 'technical').map(item => item.id)).toEqual(['b', 'a'])
  })
})
