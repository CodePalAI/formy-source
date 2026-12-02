import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  LEGAL_UPDATE_2026_10,
  PRIVACY_UPDATE_LATER,
  PRIVACY_UPDATE_NOW,
  TERMS_CARD_IDENTIFICATION_2026_10,
  TERMS_UPDATE_LATER,
  TERMS_UPDATE_NOW,
} from '../../data/legal/legal-update-2026-10.js'
import { PHONE_OPTIONAL_2026_12 } from '../../data/legal/phone-optional-2026-12.js'

/**
 * The October 2026 update ships part A at once and part B on one later date.
 *
 * Part B must take effect at least 30 days after the notice email. That is the
 * terms' period for paying customers (terms §17), and it also covers the
 * policy's 14 days (privacy §16). The email has to go out no later than
 * `noticeSendByIso`.
 */
const root = resolve(__dirname, '../..')
const read = (path: string) => readFileSync(resolve(root, path), 'utf8')
const DAY = 24 * 60 * 60 * 1000
const days = (from: string, to: string) => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY

const HEBREW_MONTHS = ['בינואר', 'בפברואר', 'במרץ', 'באפריל', 'במאי', 'ביוני', 'ביולי', 'באוגוסט', 'בספטמבר', 'באוקטובר', 'בנובמבר', 'בדצמבר']
const hebrewDate = (iso: string) => {
  const [year, month, day] = iso.split('-').map(Number)
  return `${day} ${HEBREW_MONTHS[month - 1]} ${year}`
}

const update = LEGAL_UPDATE_2026_10
const policy = read('pages/privacy-policy.vue')
const terms = read('pages/terms-conditions.vue')
const section = (source: string, id: string) => {
  const match = source.match(new RegExp(`<section id="${id}"[\\s\\S]*?</section>`))
  if (!match) throw new Error(`Missing section: ${id}`)
  return match[0]
}

describe('legal update of October 2026: dates', () => {
  it('gives part B at least 30 days after the latest day the notice can go out', () => {
    expect(days(update.noticeSendByIso, update.effectiveIso)).toBeGreaterThanOrEqual(30)
    expect(days(update.publishedIso, update.noticeSendByIso)).toBeGreaterThanOrEqual(0)
  })

  it('writes the same dates in Hebrew as in ISO', () => {
    expect(update.publishedHe).toBe(hebrewDate(update.publishedIso))
    expect(update.effectiveHe).toBe(hebrewDate(update.effectiveIso))
  })

  it('dates the policy claims correction separately from the original notice and the terms amendment', () => {
    const amendment = TERMS_CARD_IDENTIFICATION_2026_10
    expect(amendment.publishedHe).toBe(hebrewDate(amendment.publishedIso))
    expect(days(update.publishedIso, amendment.publishedIso)).toBeGreaterThan(0)
    // The policy is dated to its latest change, the TLS wording correction.
    const policyCorrection = { publishedIso: '2026-12-01', publishedHe: '1 בדצמבר 2026' }
    expect(policyCorrection.publishedHe).toBe(hebrewDate(policyCorrection.publishedIso))
    expect(days(update.publishedIso, policyCorrection.publishedIso)).toBeGreaterThan(0)
    expect(days(PHONE_OPTIONAL_2026_12.publishedIso, policyCorrection.publishedIso)).toBeGreaterThanOrEqual(0)
    for (const [source, dated] of [[policy, policyCorrection], [terms, amendment]] as const) {
      expect(source).toContain(`const lastUpdatedIso = '${dated.publishedIso}'`)
      expect(source).toContain(`const lastUpdatedDisplay = '${dated.publishedHe}'`)
      expect(source).not.toContain('DRAFT')
    }
  })
})

describe('legal update of October 2026: the pages', () => {
  it('shows the summary box on both pages, with what changes now and what changes later', () => {
    expect(policy).toContain(':now="PRIVACY_UPDATE_NOW"')
    expect(policy).toContain(':later="PRIVACY_UPDATE_LATER"')
    expect(terms).toContain(':now="TERMS_UPDATE_NOW"')
    expect(terms).toContain(':later="TERMS_UPDATE_LATER"')
  })

  it('links every summary item to a section the page has', () => {
    for (const [source, items] of [
      [policy, [...PRIVACY_UPDATE_NOW, ...PRIVACY_UPDATE_LATER]],
      [terms, [...TERMS_UPDATE_NOW, ...TERMS_UPDATE_LATER]],
    ] as const) {
      for (const item of items) {
        expect(item.to).toMatch(/^#[a-z-]+$/)
        expect(source).toContain(`<section id="${item.to.slice(1)}"`)
      }
    }
  })

  it('marks the new statistics use as in force only from the effective date', () => {
    expect(section(policy, 'aggregate-statistics')).toContain('סעיף זה ייכנס לתוקף ב-{{ update.effectiveHe }}')
    expect(section(policy, 'purposes')).toContain('החל מ-{{ update.effectiveHe }}, חישוב ופרסום של נתונים סטטיסטיים מצטברים')
    expect(section(policy, 'data-we-collect')).toContain('מתוארים בסעיף 15, שייכנס לתוקף ב-{{ update.effectiveHe }}')
    expect(policy).toContain("title: `נתונים סטטיסטיים מצטברים (מ-${LEGAL_UPDATE_2026_10.effectiveHe})`")
    expect(section(terms, 'privacy-roles')).toContain('נתונים סטטיסטיים מצטברים (בתוקף מ-{{ update.effectiveHe }})')
  })

  it('counts only activity from the effective date onward, in the text and in the report pipeline', () => {
    expect(section(policy, 'aggregate-statistics')).toContain('יחושב רק מפעילות שהתרחשה מ-{{ update.effectiveHe }} ואילך')
    expect(section(terms, 'privacy-roles')).toContain('ורק מפעילות שהתרחשה מ-{{ update.effectiveHe }} ואילך')
    expect(PRIVACY_UPDATE_LATER[0].text).toContain(`רק מפעילות מ-${update.effectiveHe} ואילך`)
    expect(TERMS_UPDATE_LATER[0].text).toContain(`מ-${update.effectiveHe} ואילך`)
    // formy:signing-report-dataset refuses a period that starts earlier.
    expect(read('../api/config/reports.php')).toContain(`'earliest_activity' => '${update.effectiveIso}'`)
  })

  it('keeps the existing-processing corrections in force now', () => {
    const sharing = section(policy, 'sharing')
    expect(sharing).toContain('<strong>Paddle</strong>')
    expect(sharing).not.toContain('<strong>Stripe</strong>')
    expect(sharing).toContain('דרכה יוצאות הודעות ה-SMS ש-Formy שולחת בשם לקוחות')
    expect(section(policy, 'ai-assistants')).not.toContain('ייכנס לתוקף')
    expect(section(terms, 'acceptable-use')).toContain('השירות אינו מציע כיום גבייה של תשלום בתוך הטופס')
    expect(section(terms, 'acceptable-use')).not.toContain('שדה התשלום המאובטח של השירות')
  })

  it('does not present the privacy policy as blanket regulatory certification', () => {
    expect(policy).not.toContain("title: 'תואם רגולציה'")
    expect(policy).not.toContain('לצד עמידה ב-GDPR וב-CCPA')
    expect(policy).toContain('היא אינה אישור לעמידה בכל דרישה של תיקון 13, GDPR או CCPA')
    expect(policy).toContain('privacy@formy.co.il')
  })

  it('lets a form ask for a card\'s last 4 digits and its type, to identify it only, and nothing more', () => {
    const acceptableUse = section(terms, 'acceptable-use')
    expect(acceptableUse).toContain('איסוף מספרי כרטיסי אשראי מלאים, תאריכי התוקף שלהם, קודי אבטחה (CVV), קודים סודיים (PIN) או פרטים אחרים של אמצעי תשלום בשדות הטופס, למעט 4 הספרות האחרונות של הכרטיס וסוג הכרטיס (למשל ויזה או ישראכרט), שמותר לבקש לצורך זיהוי הכרטיס בלבד.')

    const summary = TERMS_UPDATE_NOW.find(item => item.to === '#acceptable-use')
    expect(summary?.text).toContain('מספר כרטיס מלא, תאריך תוקף, קוד אבטחה (CVV) או קוד סודי (PIN) עדיין חל')
    expect(summary?.text).toContain(`מ-${TERMS_CARD_IDENTIFICATION_2026_10.publishedHe} מותר לבקש את 4 הספרות האחרונות של הכרטיס ואת סוג הכרטיס, לצורך זיהוי בלבד.`)
  })
})

describe('legal update of October 2026: the notice email', () => {
  const template = JSON.parse(read('../api/database/email-templates/transactional.legal-update-2026-10.json'))
  const copy = JSON.stringify(template.content.he)

  it('is a transactional notice with no trigger, so it goes out once as a campaign and reaches every account holder', () => {
    expect(template.category).toBe('transactional')
    expect(template.trigger_key).toBeNull()
    expect(copy).not.toContain('unsubscribe_url')
  })

  it('names both dates and links to both summaries', () => {
    expect(copy).toContain(`בתוקף מ-${update.publishedHe}`)
    expect(copy).toContain(`ייכנס לתוקף ב-${update.effectiveHe}`)
    expect(copy).toContain('/privacy-policy#update-summary')
    expect(copy).toContain('/terms-conditions#update-summary')
    expect(copy).toContain(`רק מפעילות מ-${update.effectiveHe} ואילך`)
  })
})
