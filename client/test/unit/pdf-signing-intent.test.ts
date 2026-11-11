import { describe, expect, it } from 'vitest'
import { getBlogPost } from '../../data/seo/blog-posts.js'
import { LEGACY_MARKETING_REDIRECTS } from '../../lib/seo/internal-ref.js'
import { AI_DOCUMENT_ACCEPT, AI_DOCUMENT_MAX_BYTES } from '../../composables/forms/useAiDocumentReader.js'

const post = getBlogPost('how-to-sign-a-pdf')
const text = JSON.stringify(post)

describe('PDF signing and document import promises', () => {
  it('preserves the free original-PDF utility, practical instructions and consolidated destination', () => {
    expect(post.interactiveTool).toBe('pdf-signer')
    expect(post.howTo.steps).toHaveLength(4)
    expect(post.howTo.steps[0].text).toContain('לא נשלח לשום שרת')
    expect(post.howTo.steps[2].text).toContain('הקישו על התצוגה המקדימה')
    expect(post.howTo.steps[3].text).toContain('הורדת PDF חתום')
    expect(post.intro).toContain('בחינם, בלי הרשמה')
    expect(LEGACY_MARKETING_REDIRECTS['/blog/how-to-digitally-sign-pdf-document'])
      .toBe('/blog/how-to-sign-a-pdf')
    expect(LEGACY_MARKETING_REDIRECTS).not.toHaveProperty('/blog/how-to-sign-a-pdf')
  })

  it('qualifies the commercial handoff without changing its destination or CTA ref', () => {
    expect(post.commercialCallout.to).toBe('/features/digital-signature')
    expect(post.commercialCallout.text).toContain('PDF חדש מההגשה')
    expect(post.commercialCallout.text).toContain('אם חייבים לחתום על המקור')
    expect(post.cta.ref).toBe('blog_how_to_sign_pdf')
    expect(post.cta.body).toContain('כדי לשמור את עמודי המקור')
    expect(text).toContain('/features/paper-form-to-digital')
  })

  it('distinguishes original-page overlays from AI extraction and cloud form responses', () => {
    const boundary = JSON.stringify(post.sections[0].paragraphs)
    expect(boundary).toContain('תמונת חתימה')
    expect(boundary).toContain('עד 25MB')
    expect(boundary).toContain('סעיפים ארוכים עלולים להתקצר')
    expect(boundary).toContain('עמודי המקור והרקע אינם נשמרים')
    expect(boundary).toContain('לשרתי השירות ולספק ה-AI המוגדר')
    expect(boundary).toContain('הנתונים והחתימות נשלחים לשירות')
    expect(text).not.toContain('PDF חתום בלי שהקובץ עובר בין שרתים')
    expect(text).not.toContain('PDF חתום שלא \\"מסתובב\\" בין שרתים')
    expect(text).not.toContain('טופס עם שדה חתימה חוסך את ההעלאה לגמרי')
  })

  it('does not turn a generated document into certified signing or recipient acceptance', () => {
    expect(post.intro).toContain('אינו חתימה מבוססת תעודה')
    expect(text).toContain('אינה מוכיחה שהלקוח השלים את המילוי')
    expect(text).toContain('הכלי המקומי מוסיף חתימה גרפית, לא חתימה מאושרת או אימות זהות')
    expect(text).not.toContain('לרוב הטפסים היומיומיים חתימה אלקטרונית פשוטה עם תיעוד מספיקה')
    expect(text).toContain('טפסים ותגובות רגילות ללא חתימה אינם מוגבלים')
    expect(text).toContain('Free לפי מכסת המסמכים החתומים')
  })

  it('pins the documented AI input scope separately from the local signing utility', () => {
    expect(AI_DOCUMENT_MAX_BYTES).toBe(15360 * 1024)
    expect(AI_DOCUMENT_ACCEPT.split(',').sort()).toEqual([
      '.csv', '.doc', '.docx', '.gif', '.heic', '.heif', '.htm', '.html',
      '.jpeg', '.jpg', '.markdown', '.md', '.odp', '.ods', '.odt', '.pdf',
      '.png', '.pptx', '.rtf', '.tsv', '.txt', '.webp', '.xlsx',
      'application/msword',
      'application/pdf',
      'application/rtf',
      'application/vnd.oasis.opendocument.presentation',
      'application/vnd.oasis.opendocument.spreadsheet',
      'application/vnd.oasis.opendocument.text',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'image/gif', 'image/heic', 'image/heif', 'image/jpeg',
      'image/jpg', 'image/png', 'image/webp',
      'text/csv', 'text/html', 'text/markdown', 'text/plain',
      'text/tab-separated-values',
    ])
  })

  it('walks through Formy\'s original-PDF mode with its real limits and screenshots (#25, rechecked against the code 2026-11-05)', () => {
    const section = post.sections.find((item: { heading: string }) => item.heading.startsWith('איך מחתימים לקוח על PDF שכבר יש לכם'))
    expect(section).toBeDefined()
    const prose = section.paragraphs
      .flatMap((paragraph: unknown) => (Array.isArray(paragraph) ? paragraph : [paragraph]))
      .map((segment: string | { text: string, to?: string }) => (typeof segment === 'string' ? segment : `${segment.text} ${segment.to ?? ''}`))
      .join(' ')
    expect(prose).toContain('"טופס על גבי PDF מקורי"')
    expect(prose).toContain('עד 10 MiB ו-30 עמודים, ועד 200 מיקומי שדות')
    expect(prose).toContain('קובץ מוצפן, קובץ שכבר נחתם דיגיטלית או PDF עם שדות טופס אינטראקטיביים נדחים')
    expect(prose).toContain('אלה חתימות אלקטרוניות רגילות, לא חתימה מאושרת')
    expect(prose).toContain('/features/send-for-signature')
    expect(prose).toContain('/features/digital-signature')
    expect(section.listType).toBe('ordered')
    const steps = section.list.join(' ')
    for (const label of ['"שליחה ותגובות"', '"טופס על גבי PDF מקורי"', '"צירוף PDF מקורי"', '"בחירת קובץ PDF"', '"שדה בטופס"', '"הוספת מיקום בעמוד הזה"', '"שמירת מיקומי השדות"']) {
      expect(steps).toContain(label)
    }
    expect(section.figures.map((figure: { jpg: string }) => figure.jpg)).toEqual([
      '/img/product/original-pdf-editor-he.jpg',
      '/img/product/original-pdf-respondent-phone-he.jpg',
    ])
    expect(post.provenance.capabilities).toContain('document-signing-pdf')
    expect(prose).toContain('כפי שנבדקו בקוד ב-5 בנובמבר 2026')
    expect(post.provenance.lastVerified).toBe('2026-11-05')
  })
})
