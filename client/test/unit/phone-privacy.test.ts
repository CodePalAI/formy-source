import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/**
 * Sign-up asks for a mobile number and may send one WhatsApp tutorial video.
 * The policy must say so before the number is collected, in the section the
 * sign-up notice and the phone step can link to (`/privacy-policy#phone`).
 */
const policy = readFileSync(new URL('../../pages/privacy-policy.vue', import.meta.url), 'utf8')
const flat = (text: string) => text.replace(/\s+/g, ' ')
const section = (id: string) => {
  const match = policy.match(new RegExp(`<section id="${id}"[\\s\\S]*?</section>`))
  if (!match) throw new Error(`Missing privacy section: ${id}`)
  return flat(match[0])
}
const phone = () => {
  const match = policy.match(/<h3 id="phone"[\s\S]*?<\/ul>/)
  if (!match) throw new Error('Missing the #phone subsection')
  return flat(match[0])
}

describe('mobile number privacy disclosures', () => {
  it('has a #phone anchor inside what we collect', () => {
    expect(section('data-we-collect')).toContain('<h3 id="phone"')
  })

  it('says why the number is asked for and that no law obliges anyone to give it', () => {
    const text = phone()
    expect(text).toContain('כדי לזהות אתכם כשאתם פונים לתמיכה')
    expect(text).toContain('סרטון הדרכה קצר')
    expect(text).toContain('אין חובה חוקית למסור לנו מספר טלפון')
    expect(text).toContain('דרוש לפתיחת חשבון')
  })

  it('names the processor, the retention, the opt-out and how to correct it', () => {
    const text = phone()
    expect(text).toContain('WhatsApp Business Platform של Meta')
    expect(text).toContain('נמחק יחד עם החשבון')
    expect(text).toContain('רק שתי הספרות האחרונות של המספר וגיבוב חד-כיווני')
    expect(text).toContain('השיבו "הסר"')
    expect(text).toContain('בהגדרות החשבון')
  })

  it('says when the same tutorial goes by SMS instead, through which processor, and only once', () => {
    const text = phone()
    expect(text).toContain('אם ההודעה הזכירה גם SMS ומתברר שלמספר אין וואטסאפ')
    expect(text).toContain('פעם אחת ב-SMS')
    expect(text).toContain('Micropay, ספקית ה-SMS שלנו')
    expect(text).toContain('הודעת ה-SMS נשלחת פעם אחת בלבד')
    expect(section('sharing')).toContain('<strong>Micropay</strong>')
  })

  it('lists Meta among the processors and the number in retention', () => {
    expect(section('sharing')).toContain('WhatsApp Business Platform של Meta')
    expect(section('retention')).toContain('מספר הטלפון הנייד')
  })
})
