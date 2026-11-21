import { describe, expect, it } from 'vitest'
import { detectPresentationIntent, normalizePromptForIntent } from '~/lib/forms/presentation-intent'

/*
 * The same phrases are asserted on the server, in
 * api/tests/Unit/Service/AI/PresentationIntentTest.php. A phrase added to one
 * list belongs in the other.
 */
const FOCUSED = [
  // Hebrew
  'טופס הרשמה לסדנה, שאלה אחת בכל פעם',
  'אני רוצה שאלה אחת בכל מסך',
  'שאלון משוב – שאלה בכל פעם, שיהיה נעים בטלפון',
  'טופס שלב אחר שלב להרשמה לחוג',
  'טופס שלב-אחר-שלב',
  'שאלון כמו טייפפורם עם 6 שאלות',
  'בסגנון Typeform בבקשה',
  'שאלון בדומה לטייפ פורם',
  'כל שאלה במסך נפרד',
  'מסך נפרד לכל שאלה',
  'שאלה אחת לעמוד',
  'שאלה אחרי שאלה, בלי גלילה',
  'שְׁאֵלָה אַחַת בְּכָל פַּעַם',
  'טופס ארוך?\nשאלה אחת בכל פעם',
  'בלי מעברי עמוד, שאלה אחת בכל פעם',
  // English
  'A lead form, one question at a time',
  'one question per screen please',
  'Typeform-style survey for customers',
  'make it like Typeform',
  'every question on its own screen',
  'a screen per question',
  'Step-by-step intake form',
  'one-question-at-a-time quiz',
  'no page breaks, one question at a time',
  // Arabic
  'نموذج تسجيل، سؤال واحد في كل مرة',
  'سؤالٌ واحدٌ لكل شاشة',
  'استبيان خطوة بخطوة',
  'مثل تايب فورم',
  'كل سؤال في شاشة منفصلة',
  'سؤال تلو الآخر',
]

const CLASSIC = [
  // A word for steps or pages, without the one-question experience.
  'טופס בשלושה שלבים: פרטים אישיים, כתובת ותשלום',
  'שלב 1 פרטים, שלב 2 תשלום',
  'טופס הרשמה עם שלבים',
  'הוסיפו מעבר עמוד אחרי הפרטים האישיים',
  'a multi-step form with 3 steps',
  'add page breaks between sections',
  'split it into steps',
  'צעדים ברורים להרשמה',
  // "One question" as a field, not as a layout.
  'הוסיפו שאלה אחת על אלרגיות',
  'טופס עם שאלה אחת בלבד: מה שמך',
  'add one question about dietary needs',
  'أضف سؤالا واحدا عن الحساسية',
  // Typeform as a source, not a style.
  'ייבוא הטופס שלי מטייפפורם',
  'move my form over from Typeform',
  // Negated.
  'לא שאלה אחת בכל פעם, כל השאלות בעמוד אחד',
  'טופס רגיל ולא שלב אחר שלב',
  'not one question at a time — everything on one page',
  "don't make it step by step",
  'بدون خطوة بخطوة',
  // Nothing about presentation at all.
  'טופס יצירת קשר עם שם, טלפון ואימייל',
  'Contact form with name, phone and email',
  '',
  '   ',
]

describe('detectPresentationIntent', () => {
  it.each(FOCUSED)('reads %j as asking for one question at a time', (text) => {
    expect(detectPresentationIntent(text)).toMatchObject({ style: 'focused' })
  })

  it.each(CLASSIC)('leaves %j to the default', (text) => {
    expect(detectPresentationIntent(text)).toBeNull()
  })

  it('names the phrase it matched', () => {
    expect(detectPresentationIntent('טופס, שאלה אחת בכל פעם')?.phrase).toBe('שאלה אחת בכל פעם')
  })

  it('tolerates input that is not a string', () => {
    expect(detectPresentationIntent(null)).toBeNull()
    expect(detectPresentationIntent(undefined)).toBeNull()
  })
})

describe('normalizePromptForIntent', () => {
  it('folds hyphens, maqaf, points and case', () => {
    expect(normalizePromptForIntent('שלב־אחר־שלב')).toBe('שלב אחר שלב')
    expect(normalizePromptForIntent('Step-By-Step')).toBe('step by step')
    expect(normalizePromptForIntent('שָׁלוֹם')).toBe('שלום')
  })
})
