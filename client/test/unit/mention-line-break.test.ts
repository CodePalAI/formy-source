import { describe, expect, it } from 'vitest'
import { needsMentionLineBreak } from '../../lib/forms/mention-line-break.js'

describe('needsMentionLineBreak', () => {
  it('does not break an empty input', () => {
    expect(needsMentionLineBreak('')).toBe(false)
    expect(needsMentionLineBreak('   ')).toBe(false)
    expect(needsMentionLineBreak('<br>')).toBe(false)
  })

  it('breaks when an address was typed before the caret', () => {
    expect(needsMentionLineBreak('office@arbel.example')).toBe(true)
    expect(needsMentionLineBreak('office@arbel.example ')).toBe(true)
  })

  it('does not break twice when the caret already sits on a fresh line', () => {
    expect(needsMentionLineBreak('office@arbel.example<br>')).toBe(false)
    expect(needsMentionLineBreak('office@arbel.example<br />')).toBe(false)
    expect(needsMentionLineBreak('office@arbel.example<br> ')).toBe(false)
  })

  it('breaks after an existing mention so two mentions never glue together', () => {
    const mention = '<span mention="true" mention-field-id="a">Email</span>'

    expect(needsMentionLineBreak(mention)).toBe(true)
    expect(needsMentionLineBreak(`${mention}<br>`)).toBe(false)
  })

  it('tolerates a non-string argument', () => {
    expect(needsMentionLineBreak(undefined as unknown as string)).toBe(false)
  })
})
