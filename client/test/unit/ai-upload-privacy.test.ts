import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const policy = readFileSync(new URL('../../pages/privacy-policy.vue', import.meta.url), 'utf8')
const section = (id: string) => {
  const match = policy.match(new RegExp(`<section id="${id}"[\\s\\S]*?</section>`))
  if (!match) throw new Error(`Missing privacy section: ${id}`)
  return match[0].replace(/\s+/g, ' ')
}

describe('AI upload privacy disclosures', () => {
  it('identifies voluntary uploads, the processor and support access', () => {
    expect(section('data-we-collect')).toContain('העלאת קובץ אינם חובה')
    expect(section('sharing')).toContain('OpenAI')
    expect(section('ai')).toContain('הנפקת קישור גישה מתועדת ביומן ביקורת')
    expect(section('ai')).toContain('לא מעבר לתום חלון השמירה')
  })

  it('distinguishes access expiry, asynchronous deletion and derived content', () => {
    const retention = section('retention')
    expect(retention).toContain('30 יום לאחר שיוך הקובץ לבקשה')
    expect(retention).toContain('המופעל מדי שעה')
    expect(retention).toContain('כשל במחיקה מדווח')
    expect(retention).toContain('לאחר 24 שעות')
    expect(retention).toContain('לא לטופס שנוצר, לתוכן השיחה')
    expect(retention).toContain('לבקשת מחיקה מוקדמת')
  })

  it('does not conflate provider retention or a default training policy with verified contractual controls', () => {
    const ai = section('ai')
    expect(ai).toContain('https://developers.openai.com/api/docs/guides/your-data')
    expect(ai).toContain('כברירת מחדל')
    expect(ai).toContain('בדרך כלל עד 30 יום')
    expect(ai).toContain('למשך זמן ארוך יותר')
    expect(ai).toContain('אינה בקשת מחיקה של עותק אצל OpenAI')
    expect(ai).not.toContain('כפופים להסכמי DPA')
    expect(policy).not.toContain('AI כפופים להסכמי DPA')
  })

  it('keeps the existing advance-notice promise and dates this revision', () => {
    expect(section('changes')).toContain('לפחות 14 יום לפני כניסתו לתוקף')
    // Dated no earlier than this revision; later revisions move it forward.
    const lastUpdated = policy.match(/const lastUpdatedIso = '(\d{4}-\d{2}-\d{2})'/)?.[1] ?? ''
    expect(lastUpdated >= '2026-09-23').toBe(true)
  })
})

describe('privacy policy: nonprofit and student discount documents', () => {
  it('says what is kept, who sees it and when it is deleted', () => {
    expect(policy).toContain("type: 'מסמכי זכאות להנחה'")
    expect(policy).toContain('המסמך: עד 30 יום מההחלטה, או מיד עם ביטול הבקשה או סגירת החשבון')
    expect(policy).toContain('המסמך נפתח רק בידי הצוות שבודק את הבקשות, וכל פתיחה מתועדת')
  })
})
