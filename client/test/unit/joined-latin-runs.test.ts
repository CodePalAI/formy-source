import { describe, expect, it } from 'vitest'

import { JOINED_RUN_ALLOWLIST, joinedLatinRuns } from '../../lib/seo/joined-latin-runs.js'

// The coordinator's rulings of 20 Nov 2026 (13:0x item 7, 19:36 item 4): in a Hebrew title or description, two Latin
// runs joined only by punctuation, spaces or "|" swap places when read right to left.
const shapes = (text: string) => joinedLatinRuns(text).map(hit => `${hit.shape} ${hit.match}`)

describe('joinedLatinRuns', () => {
  it('finds each shape', () => {
    expect(shapes('עדכון שם, טלפון ולוגו במאות טפסי PDF ו-Word | Formy')).toEqual(['A Word | Formy'])
    expect(shapes('תבנית לטופס לכידת לידים ואוטומציה עם ActivePieces - Formy')).toEqual(['A ActivePieces - Formy'])
    expect(shapes('הטמעת טופס ב-WordPress, Wix ו-Shopify בעברית | Formy')).toEqual(['B WordPress, Wix'])
    expect(shapes('סנכרון יומן דרך Webhook או Make; SMS אחרי הגשה זמין מ-Lite.')).toEqual(['C Make; SMS'])
    expect(shapes('העלאת קבצים בטפסים בעברית מ-Lite: PDF, תמונות')).toEqual(['C Lite: PDF'])
    expect(shapes('חיבור ChatGPT ו-Claude לטפסים ולתגובות (MCP) | Formy')).toEqual(['D MCP) | Formy'])
    expect(shapes('התראות אימייל לטפסים בעברית | נמענים נוספים (מ-Lite) | Formy')).toEqual(['D Lite) | Formy'])
  })

  it('follows a chain, one pair at a time', () => {
    expect(shapes('מדריך ל-WordPress, Wix, Shopify, Webflow ו-Squarespace.')).toEqual([
      'B WordPress, Wix', 'B Wix, Shopify', 'B Shopify, Webflow',
    ])
  })

  it('passes a Hebrew letter at every boundary, and Hebrew in parentheses', () => {
    for (const text of [
      'השוואות בעברית בין Formy לטופסי, ל-easy2sign, ל-PowerDoc, ל-Google Forms, ל-Jotform ולמערכות נוספות.',
      'סנכרון יומן דרך Webhook או Make. הודעת SMS אחרי הגשה זמינה מ-Lite.',
      'חיבור טופס למורנינג (חשבונית ירוקה) | Formy',
      'טופס 1500: תביעה לדמי אבטלה אונליין (בל/1500) | Formy',
      'מחברים את Google Sheets ו-Make לטופס',
    ]) expect(shapes(text), text).toEqual([])
  })

  it('never splits a Latin word, and lets a run start after a Hebrew prefix', () => {
    expect(shapes('הצהרת בריאות לרישיון נשק: טופס gov.il ותבנית למטווח - Formy')).toEqual([])
    expect(shapes('חיבור טופס ל-monday.com דרך Make, כולל PDF חתום - Formy')).toEqual([])
    expect(shapes('בדיקת חתימה דיגיטלית בקובץ PDF/signed: זיהוי ראשוני | Formy')).toEqual([])
    expect(shapes('קישור ל-PDF ו-Word | Formy')).toEqual(['A Word | Formy'])
  })

  it('reads the text without its bidi marks, as a search engine shows it', () => {
    expect(shapes('מחברים את Claude,\u200F ChatGPT,\u200F Cursor או VS Code')).toEqual(['B Claude, ChatGPT', 'B ChatGPT, Cursor'])
    expect(shapes('')).toEqual([])
    expect(shapes(undefined as unknown as string)).toEqual([])
  })

  it('allows only comma lists, each with a reason', () => {
    for (const [path, fields] of Object.entries(JOINED_RUN_ALLOWLIST)) {
      expect(path).toMatch(/^\//)
      for (const [field, reason] of Object.entries(fields as Record<string, string>)) {
        expect(['title', 'description'], `${path} ${field}`).toContain(field)
        expect(String(reason).length, `${path} ${field}`).toBeGreaterThan(20)
      }
    }
  })
})
