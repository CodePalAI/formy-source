import { describe, expect, it } from 'vitest'
import { getBlogPost } from '../../data/seo/blog-posts.js'
import { SIGNATURE_SCREENSHOTS } from '../../data/seo/signature-screenshots.js'

// The legal and product claims the 2026-11 helpful content audit found wrong in the
// signature cluster, checked against the Electronic Signature Law at its 30.09.2026
// edition on Nevo and against the code (docs/seo/decision-log/2026-11-05-helpful-content-signature-cluster.md).
const LAW_URL = 'https://www.nevo.co.il/law_html/law00/72042.htm'

const copyOf = (slug: string) => JSON.stringify(getBlogPost(slug))

describe('signature cluster legal claims', () => {
  it('free-digital-signature states the law, not a yes/no list the law does not contain', () => {
    const post = getBlogPost('free-digital-signature')!
    const copy = copyOf('free-digital-signature')
    const table = post.sections.find((section: { table?: { headers: string[] } }) => section.table?.headers.includes('מה קובע החוק'))!.table

    expect(copy).toContain(LAW_URL)
    expect(copy).toContain('ברמת ודאות מספקת בנסיבות העניין, התכליות לדרישת החתימה בהתאם לאותו חיקוק')
    expect(table.headers).toEqual(['סוג המסמך', 'מה קובע החוק', 'מה לבדוק מול הגורם שמקבל את המסמך'])
    expect(copy).not.toContain('נוטריון')
    expect(copy).not.toContain('כתבי ערבות')
    expect(copy).toContain('על צוואה בכתב יד (סעיף 19) אי אפשר לחתום בחתימה אלקטרונית')
    expect(copy).not.toMatch(/חתימה (?:אלקטרונית )?פשוטה עם (?:תיעוד ו)?חותמת זמן/)
    expect(post.title).not.toMatch(/הכן|כנה/)
  })

  it('free-digital-signature gives the competitor check one date and states the Free plan meter', () => {
    const post = getBlogPost('free-digital-signature')!
    const copy = copyOf('free-digital-signature')
    const freeFaq = post.faqs.find((faq: { question: string }) => faq.question === 'אפשר לאסוף חתימות מהרבה אנשים בלי לשלם?')!

    expect(copy).not.toContain('10 באוקטובר 2026')
    expect(copy).toContain('17 באוקטובר 2026')
    expect(copy).not.toMatch(/טבלה כנה|השוואה כנה/)
    expect(freeFaq.answer).toContain('עד 5 מסמכים חתומים בכל חודש קלנדרי')
    expect(copy).not.toContain('הגבלה מלאכותית')
  })

  it('how-to-sign-a-pdf links the law where it calls the signature ordinary, and dates the 200-placement limit', () => {
    const post = getBlogPost('how-to-sign-a-pdf')!
    const copy = copyOf('how-to-sign-a-pdf')
    const original = JSON.stringify(post.sections.find((section: { heading: string }) => section.heading.startsWith('איך מחתימים לקוח על PDF')))
    const law = JSON.stringify(post.sections.find((section: { heading: string }) => section.heading === 'מה חוק חתימה אלקטרונית אומר על חתימה כזאת'))

    expect(original).toContain(LAW_URL)
    expect(original).toContain('נקרא ב-05.11.2026')
    expect(original).toContain('כפי שנבדקו בקוד ב-5 בנובמבר 2026')
    expect(law).toContain(LAW_URL)
    expect(law).toContain('היא אינה \\"חתימה אלקטרונית מאובטחת\\"')
    expect(law).toContain('ברמת ודאות מספקת בנסיבות העניין, התכליות לדרישת החתימה בהתאם לאותו חיקוק')
    expect(law).toContain('על צוואה בכתב יד (סעיף 19) אי אפשר לחתום בחתימה אלקטרונית')
    expect(post.metaTitle).not.toMatch(/20\d\d/)
    expect(copy).not.toMatch(/המדריך המלא|מדריך מלא/)
  })

  // 2026-11-20 (lane H, H1c): Microsoft and Apple are verdict 1 (docs/competitive/hosts.md), so neither's help pages
  // are a source. Edge stays as steps (the coordinator's ruling of 18 Nov 2026, 15:48, item 11); the Mac and iPhone
  // steps left with Apple's pages and their 5 November date, until Tomer follows them on the devices.
  it('how-to-sign-a-pdf keeps Edge as steps only, and takes nothing from Apple\'s or Microsoft\'s help pages', () => {
    const post = getBlogPost('how-to-sign-a-pdf')!
    const copy = copyOf('how-to-sign-a-pdf')
    const devices = post.sections.find((section: { heading: string }) => section.heading === 'חתימה במחשב ובטלפון בלי להתקין תוכנה')!

    expect(copy).not.toMatch(/support\.apple\.com|microsoft\.com|דפי העזרה של Apple|לפי Apple|Preview|Markup|הסימון של iPhone/)
    expect(devices.table.rows.map((row: string[]) => row[1])).toEqual(['Microsoft Edge', 'הכלי שבראש העמוד'])
    expect(devices.table.caption).not.toMatch(/נקרא/)
    expect(devices.listType).toBe('ordered')
    // One step list replaces the separate Mac, Windows, iPhone, Android and online walkthroughs.
    expect(post.sections.filter((section: { heading: string }) => /^איך לחתום (?:ב-Mac|ב-Windows|באייפון|באנדרואיד|אונליין)/.test(section.heading))).toEqual([])
    // Labels no vendor page we could read confirms, and claims about other tools we did not check.
    for (const unverified of ['צור חתימה', 'מלא וחתום', 'iLovePDF', 'אין בו כלי חתימה מובנה', 'בכל אחד מהכלים שלמעלה']) {
      expect(copy).not.toContain(unverified)
    }
  })

  // 2026-11-20 (lane H, H1c): Microsoft is verdict 1 (docs/competitive/hosts.md). The post keeps every step and
  // button name, and states nothing on Microsoft's word: no help-page links, no availability or behaviour claims,
  // nothing about certificates' terms.
  it('how-to-sign-in-word keeps the steps and button names, says nothing on Microsoft\'s word, and links the law', () => {
    const post = getBlogPost('how-to-sign-in-word')!
    const copy = copyOf('how-to-sign-in-word')
    const law = JSON.stringify(post.sections.find((section: { heading: string }) => section.heading === 'מה חוק חתימה אלקטרונית אומר על כל אחת מהדרכים'))
    const certificate = JSON.stringify(post.sections.find((section: { heading: string }) => section.heading === 'חתימה דיגיטלית עם תעודה'))

    expect(post.intro).toContain('ובגרסה שלכם השמות עשויים להיות מעט שונים')
    expect(post.sections[0].table.caption).toBe('ארבע הדרכים לחתום בוורד')
    expect(post.sections[0].table.headers).toEqual(['הדרך', 'מה מקבלים'])
    expect(copy).not.toMatch(/support\.microsoft\.com|לפי Microsoft|דפי העזרה של Microsoft/)
    // Microsoft 365's current label, in the Text group of the Insert tab.
    expect(copy).toContain('בקבוצה \\"טקסט\\", בוחרים \\"הוסף שורת חתימה\\"')
    // A certificate's terms and price are the issuer's to state, not this post's.
    expect(certificate).not.toMatch(/תקפות לרוב לשנה|SelfCert/)
    expect(certificate).toContain('את התנאים ואת המחיר של תעודה בודקים מול מי שמנפיק אותה')
    expect(copy).not.toContain('תעודה בתשלום שמתחדשת')
    // Signing a signature line adds a digital signature, so it always needs a certificate.
    expect(copy).not.toContain('אם יש לו תעודה דיגיטלית, החתימה על השורה גם מצרפת')
    expect(law).toContain(LAW_URL)
    expect(law).toContain('גורם מאשר הוא מי שרשום במרשם לפי החוק')
    expect(law).toContain('ברמת ודאות מספקת בנסיבות העניין, התכליות לדרישת החתימה בהתאם לאותו חיקוק')
    expect(copy).not.toContain('מי חתם ומתי')
    expect(`${post.title} ${post.metaTitle}`).not.toMatch(/20\d\d|כל הדרכים/)
    expect(post.sections.filter((section: { heading: string }) => /Formy|טופס/.test(section.heading))).toHaveLength(1)
  })

  it('mobile-digital-signature takes phone steps from Apple and Google, with no completion-rate claims', () => {
    const post = getBlogPost('mobile-digital-signature')!
    const copy = copyOf('mobile-digital-signature')
    const law = JSON.stringify(post.sections.find((section: { heading: string }) => section.heading === 'מה חוק חתימה אלקטרונית אומר על חתימה מהטלפון'))
    const examples = JSON.stringify(post.sections.find((section: { heading: string }) => section.heading === 'מי מחתים מהטלפון: כמה דוגמאות'))

    expect(post.intro).toContain('שנקראו ב-5 בנובמבר 2026')
    expect(post.sections[0].table.caption).toContain('נקראו ב-05.11.2026')
    for (const page of [
      'https://support.apple.com/he-il/guide/iphone/iph1d3607e5c/ios',
      'https://support.google.com/drive/answer/13207179?hl=iw',
      'https://support.google.com/drive/answer/9463834?hl=iw&co=GENIE.Platform%3DAndroid',
      'https://support.google.com/drive/answer/12315692?hl=iw',
    ]) {
      expect(copy).toContain(page)
    }
    // The audit found completion and abandonment claims with no data behind them.
    for (const unsupported of ['שבאמת מסתיימות', 'מסיים יותר', 'שיעור ההשלמה', 'ינטשו', 'נטישה']) {
      expect(copy).not.toContain(unsupported)
    }
    // Lawyers send a power of attorney for representation; a lasting one is signed before a trained lawyer.
    expect(examples).toContain('ייפוי כוח לייצוג')
    expect(examples).toContain('סעיף 32יד(א) לחוק הכשרות המשפטית והאפוטרופסות')
    expect(law).toContain(LAW_URL)
    expect(law).toContain('היא אינה \\"חתימה אלקטרונית מאובטחת\\"')
    expect(law).toContain('ברמת ודאות מספקת בנסיבות העניין, התכליות לדרישת החתימה בהתאם לאותו חיקוק')
    expect(copy).not.toMatch(/המדריך המלא|מדריך מלא/)
    expect(post.sections.filter((section: { heading: string }) => /Formy|טופס|לחתום מהטלפון שלו/.test(section.heading))).toHaveLength(1)
  })

  it('digital-signature-complete-guide states the law with its sections and sources, and leaves the steps to the how-to posts', () => {
    const post = getBlogPost('digital-signature-complete-guide')!
    const copy = copyOf('digital-signature-complete-guide')
    const section = (start: string) => JSON.stringify(post.sections.find((entry: { heading: string }) => entry.heading.startsWith(start)))

    // The PDF and Word posts own the steps; the guide links them rather than repeating a step list.
    expect(post.howTo).toBeUndefined()
    expect(post.sections.filter((entry: { listType?: string }) => entry.listType === 'ordered')).toEqual([])
    for (const to of ['/blog/how-to-sign-a-pdf', '/blog/how-to-sign-in-word', '/features/digital-signature', '/features/send-for-signature']) {
      expect(section('איך חותמים על מסמך'), to).toContain(to)
    }
    // The law at its sections, Amendment 3, the registrar's list and the lasting power of attorney rules.
    for (const url of [
      LAW_URL,
      'https://fs.knesset.gov.il/20/law/20_lsr_491449.pdf',
      'https://www.gov.il/he/pages/approving_authorities',
      'https://fs.knesset.gov.il/20/law/20_lsr_340801.pdf',
      'https://www.gov.il/he/service/edit_and_deposit_continuous_power_of_attorney',
    ]) {
      expect(copy, url).toContain(url)
    }
    expect(copy).toContain('ברמת ודאות מספקת בנסיבות העניין, התכליות לדרישת החתימה בהתאם לאותו חיקוק')
    expect(copy).toContain('על צוואה בכתב יד (סעיף 19) אי אפשר לחתום בחתימה אלקטרונית')
    expect(copy).not.toMatch(/מספיקה לרוב|לרוב המסמכים היומיומיים|ממסמכי מקרקעין/)
    // A timestamp shows when the data existed, not who signed or that they agreed; Formy keeps server time.
    const nonRepudiation = section('מניעת הכחשה')
    expect(nonRepudiation).toContain('https://www.rfc-editor.org/rfc/rfc3161')
    expect(nonRepudiation).toContain('היא לא מראה מי חתם ולא שהחותם הסכים')
    expect(section('מה Formy שומרת')).toContain('לא חותמת זמן של רשות חותמות זמן')
    expect(copy).not.toMatch(/עם חותמת זמן|הפקת PDF עם חותמת/)
    // Abroad: eIDAS as amended in 2024 and the ESIGN exceptions; UETA has no official text to link.
    expect(copy).toContain('https://eur-lex.europa.eu/eli/reg/2024/1183/oj/eng')
    expect(section('תוקף חתימה אלקטרונית מחוץ לישראל')).toContain('סעיף 7003')
    expect(copy).not.toContain('UETA')
    // One dated capture of what Formy records, and no link to the solution page that merges into the feature page.
    expect(post.sections.flatMap((entry: { figures?: unknown[] }) => entry.figures || [])).toContain(SIGNATURE_SCREENSHOTS.completionCertificate)
    expect(copy).not.toContain('/solutions/digital-signature')
    expect(copy).not.toMatch(/המדריך המלא|מפת הדרכים המלאה|מדריך מלא/)
  })

  it('digital-signature-for-lawyers names the registered certifying authorities and quotes the law, not an EU term', () => {
    const post = getBlogPost('digital-signature-for-lawyers')!
    const copy = copyOf('digital-signature-for-lawyers')
    const section = (start: string) => JSON.stringify(post.sections.find((entry: { heading: string }) => entry.heading.startsWith(start)))

    // The registrar's own list, with its date, says where a certified signature comes from.
    const where = section('איפה מקבלים חתימה אלקטרונית מאושרת')
    expect(where).toContain('https://www.gov.il/he/pages/approving_authorities')
    expect(where).toContain('18.09.2019')
    expect(where).toContain('13.2.2003')
    expect(where).toContain('7.7.2011')
    expect(where).toContain('סעיף 18(ב)')
    // The law's own words: s.2(a), s.3(a), s.3A from Amendment 3, and no "מוסמכת" kind of Israeli signature.
    const law = section('מה חוק חתימה אלקטרונית קובע')
    expect(law).toContain(LAW_URL)
    expect(law).toContain('ברמת ודאות מספקת בנסיבות העניין, התכליות לדרישת החתימה בהתאם לאותו חיקוק')
    expect(law).toContain('לא תישלל קבילותה של חתימה רק בשל היותה חתימה אלקטרונית')
    expect(law).toContain('https://fs.knesset.gov.il/20/law/20_lsr_491449.pdf')
    expect(law).toContain('עליו הנטל להוכיח כי אותו צד חתם על המסר האלקטרוני')
    expect(law).toContain('ואינה סוג של חתימה בחוק הישראלי')
    expect(copy).not.toMatch(/מוסמכת \(qualified\)|חתימה מוסמכת לפי החוק/)
    // Wills and lasting powers of attorney follow their own rules, linked to the Knesset text and the service page.
    expect(law).toContain('ועל צוואה בכתב יד (סעיף 19) אי אפשר לחתום בחתימה אלקטרונית בכלל')
    expect(law).toContain('https://fs.knesset.gov.il/20/law/20_lsr_340801.pdf')
    expect(law).toContain('https://www.gov.il/he/service/edit_and_deposit_continuous_power_of_attorney')
    // The handoff goes to the feature page, with dated captures of the certificate setting and the signer's phone.
    expect(post.commercialCallout.to).toBe('/features/digital-signature')
    const figures = post.sections.flatMap((entry: { figures?: unknown[] }) => entry.figures || [])
    expect(figures).toContain(SIGNATURE_SCREENSHOTS.certificateSetting)
    expect(figures).toContain(SIGNATURE_SCREENSHOTS.signerPhone)
    expect(section('מתי יש טעם בחשבון ובמסלול בתשלום')).toContain('5 מסמכים חתומים בכל חודש קלנדרי')
    expect(copy).not.toContain('/solutions/digital-signature')
    expect(copy).not.toContain('חותמת זמן')
  })

  it('approved-vs-regular-digital-signature compares the three kinds by the law\'s sections, not by cost or strength', () => {
    const post = getBlogPost('approved-vs-regular-digital-signature')!
    const copy = copyOf('approved-vs-regular-digital-signature')
    const section = (start: string) => JSON.stringify(post.sections.find((entry: { heading: string }) => entry.heading.startsWith(start)))

    // s.1 quoted in full, with all four conditions of a secure signature.
    const kinds = section('שלושת סוגי החתימה בחוק')
    expect(kinds).toContain(LAW_URL)
    expect(kinds).toContain('(4) היא מאפשרת לזהות שינוי שבוצע במסר האלקטרוני לאחר מועד החתימה')
    expect(kinds).toContain('גורם המנפיק תעודות אלקטרוניות מאושרות, והרשום במרשם לפי הוראות חוק זה')
    // The table compares what each section of the law says; no cost, speed or "strong presumption" column.
    const table = post.sections.find((entry: { table?: unknown }) => entry.table)!.table
    expect(table.rows.map((row: string[]) => row[0])).toEqual([
      'הגדרה (סעיף 1)',
      'קבילות (סעיף 3(א))',
      'ראיה לכאורה (סעיף 3(ב))',
      'דרישת חתימה בחיקוק (סעיף 2(א))',
      'נטל ההוכחה בחוזה (סעיף 3א)',
      'זיהוי לפני הנפקת תעודה (סעיף 18(ב))',
      'צוואה (התוספת הראשונה)',
    ])
    expect(copy).not.toMatch(/חזקה חזקה|פנים-אל-פנים|מיידי וללא עלות|זמינה וחינמית/)
    // s.2(a) quoted, and no list of "simple" documents the law does not contain.
    const validity = section('תוקף משפטי')
    expect(validity).toContain('ברמת ודאות מספקת בנסיבות העניין, התכליות לדרישת החתימה בהתאם לאותו חיקוק')
    expect(validity).toContain('החוק לא מונה מסמכים שבהם חתימה רגילה מספיקה')
    expect(copy).not.toMatch(/מספיקה לרוב|לרוב המוחלט|בדרך כלל בחתימה אלקטרונית רגילה/)
    // The registrar's own list, with its date, and the amendment by what its text shows.
    const authority = section('מה זה גורם מאשר')
    expect(authority).toContain('https://www.gov.il/he/pages/approving_authorities')
    expect(authority).toContain('18.09.2019')
    expect(authority).toContain('13.2.2003')
    expect(authority).toContain('7.7.2011')
    expect(authority).toContain('נקט אמצעים סבירים לזהות את המבקש')
    expect(section('תיקון 3 לחוק')).toContain('https://fs.knesset.gov.il/20/law/20_lsr_491449.pdf')
    expect(copy).not.toMatch(/הכיר רק בשתי רמות|כבר אינה/)
    // Section 3A quoted, with "despite any contract" and its certified-signature exception.
    const burden = section('נטל ההוכחה בחוזה')
    expect(burden).toContain('עליו הנטל להוכיח כי אותו צד חתם על המסר האלקטרוני')
    expect(burden).toContain('על אף האמור בכל חוזה')
    expect(burden).toContain('סעיף 3א(ג)')
    // A lasting power of attorney follows its own law, linked to the Knesset text and the service page.
    const documents = section('מסמכים שהחוק קובע להם דרך חתימה')
    expect(documents).toContain('https://fs.knesset.gov.il/20/law/20_lsr_340801.pdf')
    expect(documents).toContain('https://www.gov.il/he/service/edit_and_deposit_continuous_power_of_attorney')
    // eIDAS linked, with the EU terms in Hebrew and their acronyms.
    expect(section('eIDAS')).toContain('https://eur-lex.europa.eu/eli/reg/2014/910/oj/eng')
    expect(copy).toContain('מוסמכת (QES)')
    // What Formy records, with a dated capture, and no step list ahead of the content.
    expect(post.howTo).toBeUndefined()
    expect(post.sections.flatMap((entry: { figures?: unknown[] }) => entry.figures || [])).toEqual([SIGNATURE_SCREENSHOTS.completionCertificate])
    expect(section('איפה Formy נכנסת')).toContain('/help/check-signed-document')
    expect(copy).not.toContain('/solutions/digital-signature')
    expect(copy).not.toMatch(/המדריך המלא|מדריך מלא/)
    expect(copy).not.toContain('חותמת זמן')
  })

  it('digital-signature-business-use-cases quotes the law a business relies on, and describes the real kiosk setting and meter', () => {
    const post = getBlogPost('digital-signature-business-use-cases')!
    const copy = copyOf('digital-signature-business-use-cases')
    const section = (start: string) => JSON.stringify(post.sections.find((entry: { heading: string }) => entry.heading.startsWith(start)))

    // s.2(a)(2) and s.3(a) quoted, s.3(b) for a secure signature only, and s.3A's burden on the party that designed the signing.
    const law = section('מה החוק מטיל על עסק')
    expect(law).toContain(LAW_URL)
    expect(law).toContain('ברמת ודאות מספקת בנסיבות העניין, התכליות לדרישת החתימה')
    expect(law).toContain('לא תישלל קבילותה של חתימה רק בשל היותה חתימה אלקטרונית')
    expect(law).toContain('שיש לו עדיפות בעיצוב אופן החתימה האלקטרונית')
    expect(law).toContain('הסעיף לא חל על חתימה מאושרת')
    expect(law).toContain('/blog/approved-vs-regular-digital-signature')
    // The kiosk uses the form's real re-fill setting; the form does not reset by itself.
    const kiosk = section('חתימה בעמדה')
    expect(kiosk).toContain('טופס לשליחה חוזרת')
    expect(kiosk).toContain('שליחת תגובה נוספת')
    expect(copy).not.toMatch(/מתאפס לרשומה חדשה|מתאפס אוטומטית/)
    // Signed documents are metered by document, with the Free plan's monthly allowance.
    const pays = section('מי משלם')
    expect(pays).toContain('עד 5 מסמכים חתומים בכל חודש קלנדרי')
    expect(pays).toContain('/pricing')
    expect(copy).not.toMatch(/בלי תשלום פר-חתימה|ללא הגבלת חתימות/)
    // What Formy records, and that a one-time code is not identity.
    const records = section('מה Formy מתעד')
    expect(records).toContain('בכוונה שחתימה זו תחייב אותי')
    expect(records).toContain('אינו גורם מאשר')
    expect(records).toContain('לא זהות')
    expect(records).toContain('/help/check-signed-document')
    // A real round, captured on a dated run, the kiosk's "send again" setting, and no step list ahead of the content.
    expect(post.howTo).toBeUndefined()
    expect(post.sections.flatMap((entry: { figures?: unknown[] }) => entry.figures || [])).toEqual([
      SIGNATURE_SCREENSHOTS.roundSettings,
      SIGNATURE_SCREENSHOTS.signerPhone,
      SIGNATURE_SCREENSHOTS.completionCertificate,
      SIGNATURE_SCREENSHOTS.reFillableSetting,
    ])
    // Claims the audit found without a source.
    expect(copy).not.toMatch(/ייפוי כוח|הסכמה מדעת|המדריך המלא|מדריך מלא/)
    expect(copy).not.toContain('/blog/digital-signature-benefits')
    expect(copy).not.toContain('/solutions/digital-signature')
    expect(copy).not.toContain('חותמת זמן')
  })

  it.each([
    'digital-stamp-guide',
    'digital-signature-software-comparison',
    'free-digital-signature',
    'how-to-sign-a-pdf',
    'how-to-sign-in-word',
    'mobile-digital-signature',
  ])('%s says "date and time of submission", never a timestamp Formy does not issue', (slug) => {
    expect(copyOf(slug)).not.toContain('חותמת זמן')
  })
})
