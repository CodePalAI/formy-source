import { describe, expect, it } from 'vitest'
import {
  continuePreview,
  formatBytes,
  formatDuration,
  parseCountries,
  rowState,
  smsState,
  topicProblem,
  welcomeSentence,
  whatsappLink,
} from '../../lib/backoffice/whatsapp-welcome.js'

describe('the WhatsApp welcome admin helpers', () => {
  it('words the sentence exactly as the approved template does', () => {
    expect(welcomeSentence('יוצרים טופס עם AI ומשנים אותו בשיחה'))
      .toBe('החשבון שלכם מוכן. צירפנו סרטון הדרכה קצר שמראה איך יוצרים טופס עם AI ומשנים אותו בשיחה.')
  })

  it.each([
    ['', 'required'],
    ['   ', 'required'],
    ['א'.repeat(121), 'too_long'],
    ['שתי\nשורות', 'line_break'],
    ['רווחים    רבים', 'spaces'],
    ['בונים טופס', null],
  ])('checks a topic before the server does: %j', (topic, problem) => {
    expect(topicProblem(topic)).toBe(problem)
  })

  it('shows the continue link with the template filled in', () => {
    expect(continuePreview('/forms/create?template={template}', 'rental-agreement-form-template'))
      .toBe('https://formy.co.il/forms/create?template=rental-agreement-form-template')
    expect(continuePreview('home')).toBe('https://formy.co.il/home')
  })

  it('describes a sent row by what Meta reported, and any other by its own status', () => {
    expect(rowState({ status: 'sent', delivery: { status: 'read' } })).toMatchObject({ kind: 'delivery', value: 'read', color: 'success' })
    expect(rowState({ status: 'sent', delivery: { status: 'accepted' } })).toMatchObject({ kind: 'status', value: 'sent' })
  })

  it('reads the SMS fallback beside the WhatsApp state, and only when there was one', () => {
    expect(smsState(null)).toBeNull()
    expect(smsState({ status: null })).toBeNull()
    expect(smsState({ status: 'sent', reason: null })).toEqual({ value: 'sent', reason: null, color: 'success' })
    expect(smsState({ status: 'skipped', reason: 'sms_off' })).toEqual({ value: 'skipped', reason: 'sms_off', color: 'warning' })
    expect(rowState({ status: 'skipped', delivery: null })).toMatchObject({ kind: 'status', value: 'skipped', color: 'warning' })
    expect(rowState({ status: 'failed' })).toMatchObject({ color: 'error' })
  })

  it('formats sizes, durations, wa.me links and country lists', () => {
    expect(formatBytes(1227211)).toBe('1.2 MB')
    expect(formatBytes(45455)).toBe('44 KB')
    expect(formatBytes(null)).toBeNull()
    expect(formatDuration(41.57)).toBe('0:42')
    expect(formatDuration(75)).toBe('1:15')
    expect(formatDuration(Number.NaN)).toBeNull()
    expect(whatsappLink('+972522345678')).toBe('https://wa.me/972522345678')
    expect(whatsappLink(null)).toBeNull()
    expect(parseCountries('il, us il  xx1 g')).toEqual(['IL', 'US'])
  })
})
