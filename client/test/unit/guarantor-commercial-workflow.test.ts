import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { blogPosts } from '../../data/seo/blog-posts.js'
import realEstateHub from '../../data/seo/industry-hubs/real_estate_forms.js'
import { getTemplatePageFallback } from '../support/template-content.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'
import { RENTAL_GUARANTEE_PDF_PATH, RENTAL_GUARANTEE_WORD_PATH } from '../../data/seo/rental-guarantee-letter.js'

const post = blogPosts.find(entry => entry.slug === 'rental-guarantor-guide')
if (!post) throw new Error('Missing guarantor guide')

function faqAnswer(question: string) {
  const faq = post.faqs.find(entry => entry.question === question)
  if (!faq) throw new Error(`Missing guarantor FAQ: ${question}`)
  return faq.answer
}

const KNESSET_GUARANTEE_LAW = 'https://fs.knesset.gov.il/6/law/6_lsr_209115.pdf'
const KNESSET_GUARANTEE_AMENDMENT_1997 = 'https://fs.knesset.gov.il/14/law/14_lsr_211444.pdf'
const NEVO_RENTAL_LAW = 'https://www.nevo.co.il/law_html/law00/5149.htm'

describe('guarantor guide: a working letter, the law it rests on, and bounded signing requirements', () => {
  it('keeps the existing intent, referral and contextual destination', () => {
    expect(blogPosts.filter(entry => entry.slug === post.slug)).toHaveLength(1)
    expect(post.slug).toBe('rental-guarantor-guide')
    expect(post.cta.ref).toBe('blog_rental_guarantor_guide')
    // The landlord hub, which explains the separate guarantee form the callout promises.
    expect(post.commercialCallout.to).toBe('/templates/industries/real_estate_forms')
    expect(realEstateHub.faqs.some(faq => faq.answer.includes('יוצרים לכתב הערבות טופס נפרד'))).toBe(true)
    expect(post.commercialCallout.text).toContain('כל ערב')
    expect(post.commercialCallout.text).toContain('לא חבילת חוזה, נספח וערבות מוכנה')
  })

  it('offers the letter as files and a generator, free and without an account', () => {
    expect(post.interactiveTool).toBe('rental-guarantee-letter')
    expect(post.title).toContain('להורדה ב-Word וב-PDF')
    expect(post.metaTitle).toContain('ב-Word וב-PDF להורדה')
    expect(post.metaDescription).toContain('בחינם ובלי הרשמה')
    expect(post.metaDescription).toContain('לפני החתימה: מה כל ערב צריך לבדוק')
    for (const path of [RENTAL_GUARANTEE_PDF_PATH, RENTAL_GUARANTEE_WORD_PATH]) {
      expect(existsSync(new URL(`../../public${path}`, import.meta.url)), path).toBe(true)
    }
    const answer = faqAnswer('איפה מורידים כתב ערבות לשכירות ב-Word או ב-PDF?')
    expect(answer).toContain('בלי הרשמה')
    expect(answer).toContain('נשארים בדפדפן')
    expect(answer).toContain('שמירת הקובץ אינה חתימה')
    expect(post.howTo.steps.length).toBeGreaterThanOrEqual(2)
    expect(post.howTo).not.toHaveProperty('totalTime')
    expect(post.howTo).not.toHaveProperty('estimatedCost')
  })

  it('links the laws it states, with the edition and the read date', () => {
    const urls = post.officialSources.map(source => source.url)
    expect(urls).toEqual(expect.arrayContaining([KNESSET_GUARANTEE_LAW, KNESSET_GUARANTEE_AMENDMENT_1997, NEVO_RENTAL_LAW]))
    for (const source of post.officialSources) {
      expect(source.authority, source.url).toContain('נבדק ב-04.11.2026')
      expect(source.claimScope.length, source.url).toBeGreaterThan(40)
    }
    expect(post.officialSources.find(source => source.url === NEVO_RENTAL_LAW).authority).toContain('נוסח עדכני ליום 30.09.2026')
    expect(JSON.stringify(post)).not.toContain('wikisource')
  })

  it('states the securities rule of s.25י(ב) and leaves a personal guarantor outside it', () => {
    const text = JSON.stringify(post)
    expect(text).toContain('הכרוכה בהוצאה כספית לשוכר')
    expect(text).toContain('דמי השכירות לשליש מתקופת השכירות, ושלושה חודשי שכירות')
    expect(text).toContain('ערב אישי לא עולה לשוכר כסף, וכך גם שטר חוב, ולכן הם אינם בתוך התקרה')
    expect(text).toContain('סעיף 25טו')
    expect(faqAnswer('האם ערב נכלל בתקרת הבטוחות בשכירות?')).toMatch(/^לא\./)
  })

  it('quotes the exceptions of s.8 and nothing beyond them', () => {
    const answer = faqAnswer('מתי המשכיר רשאי לפנות לערב?')
    expect(answer).toContain('הערב ויתר על הדרישה מהשוכר')
    expect(answer).toContain('ניתן נגד השוכר צו קבלת נכסים או צו פירוק')
    expect(answer).toContain('השוכר מת, נמצא מחוץ לישראל, או שדרישה ממנו כרוכה בקשיים מיוחדים')
    expect(JSON.stringify(post)).not.toContain('הליך חדלות פירעון')
  })

  it('applies the ערב יחיד chapter only where the creditor lends in the ordinary course of business', () => {
    const text = JSON.stringify(post)
    expect(text).toContain('מי שמתן הלוואות הוא במהלך עסקיו הרגיל')
    expect(text).toContain('משכיר שאינו עוסק במתן הלוואות אינו נושה כזה')
  })

  it('keeps the advice to see a lawyer to named situations, without generic cautions', () => {
    const text = JSON.stringify(post)
    expect(post.intro).toContain('Formy אינה משרד עורכי דין')
    expect(faqAnswer('האם כתב ערבות לשכירות צריך עורך דין?')).toContain('אין חובה בחוק')
    expect(text).not.toMatch(/אין להחיל באופן אוטומטי|אין להסיק/)
  })

  it('does not describe the rental template as a ready guarantor document or import', () => {
    const template = getTemplatePageFallback('rental-agreement-form-template')
    expect(template).not.toBeNull()
    const answer = faqAnswer('האם תבנית השכירות כוללת כתב ערבות וסבב ערבים מוכנים?')
    expect(answer).toContain('לא.')
    expect(answer).toContain('הכנה ידנית ובדיקה נפרדת')
    expect(answer).toContain('אין ייבוא אוטומטי')
    expect(answer).toContain('חידוש אוטומטי')
    expect(JSON.stringify(post.sections)).toContain('שדות חתימה רגילים')
    expect(post.relatedLinks.map(link => link.to)).toContain('/templates/rental-agreement-form-template')
  })

  it('makes the unsigned preparer and independent guarantor actions explicit', () => {
    const text = JSON.stringify(post.sections)
    expect(text).toContain('מכין המסמך שאינו נדרש לחתום נשאר ללא חתימה')
    expect(text).toContain('תפקיד חתימה נפרד')
    expect(text).toContain('נמען מתוך שדה האימייל')
    expect(text).toContain('אישור, יידוע או קבלת עותק אינם חתימה')
    expect(text).toContain('כל ערב פועל בעצמו ונותן הסכמה אישית')
    expect(text).toContain('אין להוסיף חותם ראשון מיותר')
    expect(text).toContain('/guides/apartment-rental#stage-guarantee')
    expect(faqAnswer('האם המשכיר או מנהל הנכס חייבים לחתום לפני הערב?'))
      .toContain('לא להוסיף חתימה מיותרת כדי שההפקה תצליח')
  })

  it('gates use on the full wording, the actual output and fresh separate records', () => {
    const text = JSON.stringify(post.sections)
    expect(text).toContain('מלוא ההתחייבות')
    expect(text).toContain('אם מוצגים רק שדות פרטים בלי הנוסח המלא, עוצרים')
    expect(text).toContain('תעודת ההשלמה ב-PDF מופעלת כברירת מחדל בטפסים חדשים')
    expect(text).toContain('צריך לפתוח את הקובץ הסופי')
    expect(text).toContain('שתי שכירויות במילויים חדשים ונקיים')
    expect(text).toContain('הפרטים, הקישורים והחתימות לא עברו מהשכירות האחרת')
    expect(post.cta.body).toContain('סבב חתימות לערבים לא מגיע מוכן')
    expect(JSON.stringify(post)).not.toMatch(/PDF חתום אוטומטית|PDF חתום עם חותמת זמן/)
  })

  it('keeps useful Free collection and separates document usage from additional roles', () => {
    const free = FALLBACK_PLAN_MATRIX.tiers.free
    const answer = faqAnswer('האם תיאום חתימות של ערבים מחייב מסלול בתשלום?')
    expect(answer).toContain(`${free.limits.signed_submissions_limit} מסמכים חתומים בחודש קלנדרי`)
    expect(answer).toContain('טפסים ותגובות ללא חתימה ללא הגבלה')
    expect(answer).toContain('מסמך נספר פעם אחת בלי קשר למספר החותמים')
    expect(answer).toContain(`${free.limits.max_signing_steps} תפקידים נוספים אחרי הממלא`)
    expect(answer).toContain('כולל מאשרים ונמעני עותק')
    expect(answer).toContain('שני תפקידים, לא שני מסמכים')
    expect(answer).toContain('רק לפי נפח או יכולת שבאמת נחוצים')
    expect(answer).toContain('אין צורך להוסיף חתימה לאיסוף פרטים רגיל')
  })

  it('does not turn mailbox verification into identity or legal certification', () => {
    const text = JSON.stringify(post.sections)
    expect(text).toContain('בודק גישה לתיבה')
    expect(text).toContain('לא מאשר זהות אזרחית, יכולת כלכלית או תוקף משפטי')
  })

  it('links role and sending explanations to existing feature pages without a new landing', () => {
    const text = JSON.stringify(post.sections)
    for (const slug of ['approval-workflow', 'send-for-signature']) {
      expect(text).toContain(`/features/${slug}`)
      expect(existsSync(new URL(`../../pages/features/${slug}.vue`, import.meta.url))).toBe(true)
    }
    expect(JSON.stringify(post)).not.toContain('/templates/rental-guarantor-')
  })
})
