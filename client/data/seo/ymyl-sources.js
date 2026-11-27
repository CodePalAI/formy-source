// The YMYL source registry: row TR-2 of the helpful content scorecard
// (docs/seo/page-brief-and-definition-of-done.md#the-helpful-content-scorecard).
//
// One entry per indexable page on a "your money or your life" topic for
// Formy's readers: tax, National Insurance, employment and labour law, rental
// and sale agreements, signature validity, health declarations, privacy and
// accessibility law. Google gives "even more weight" to
// E-E-A-T on these topics, so each page's figures and rules have to rest on
// the official source, read at a known edition or date.
//
// status
//   'checked'  Every figure and rule on the page was compared with the sources
//              below on `checkedOn`, and the page links them. `checkedBy` says
//              who compared: 'agent' (an AI agent, under the standing approval
//              of 2026-10-16), 'tomer' (Tomer Gal read the page and the
//              sources himself), or 'professional:<name>' only when that person
//              really reviewed the page and agreed to be named.
//   'pending'  The page is YMYL and has not yet been compared with its sources
//              under the scorecard. `reason` says what is open. The sources
//              listed are where the check will start, not a finding.
//   'no-claims' The page was read on `checkedOn` (by `checkedBy`, as above)
//              and states no figure, rule, deadline or legal requirement: it
//              only says how the Formy form or flow works and what it doesn't
//              do. `note` says what it covers. It lists no sources, and the
//              page doesn't gain a source to satisfy this file. An edit that
//              adds a rule or a figure makes the entry 'checked', with its
//              sources, in the same commit.
//
// sources[]: { authority, title, url, edition?, readOn? }. `edition` is the
// authority's own stamp (a form's revision, a law's amendment number or a
// page's "updated" date) and `readOn` the day the source was read. A checked
// entry needs `readOn` on every source.
//
// This file records source checks. It is not a legal or tax review, it never
// moves a page's lastmod or dateModified, and its dates must never be advanced
// without a new comparison (the same rule as GOV_FORM_SOURCES_VERIFIED_ON in
// ./gov-form-sources.js, whose PDF editions the gov-form entries reuse).
//
// DATED_TITLES: a year in a page's title or H1 is allowed only when it is
// recorded here with its basis (the tax year of the edition, or the year the
// rules were checked for) and the check that backs it.
//
// Guarded by test/unit/seo-ymyl-sources.test.ts and
// test/unit/seo-helpful-content-titles.test.ts.

export const YMYL_TOPICS = Object.freeze([
  'tax',
  'national-insurance',
  'employment',
  'rental',
  'sale-agreement',
  'signature-validity',
  'health',
  'privacy',
  'accessibility',
  'legal',
  'other',
])

// Hosts whose pages count as official sources for TR-2: the Israeli
// government (gov.il and its subdomains, which include btl.gov.il,
// taxes.gov.il and main.knesset.gov.il), the Bank of Israel, the Nevo
// legislation database, the Standards Institution and the W3C (WCAG, which
// IS 5568 adopts). Wikisource and Kol Zchut are useful but not official.
export const OFFICIAL_SOURCE_HOSTS = Object.freeze([
  'gov.il',
  'boi.org.il',
  'nevo.co.il',
  'sii.org.il',
  'w3.org',
])

export const isOfficialSourceUrl = (value) => {
  if (typeof value !== 'string' || !value) return false
  let parsed
  try {
    parsed = new URL(value)
  }
  catch {
    return false
  }
  if (parsed.protocol !== 'https:') return false
  const host = parsed.hostname.toLowerCase()
  return OFFICIAL_SOURCE_HOSTS.some(allowed => host === allowed || host.endsWith(`.${allowed}`))
}

const TAX_AUTHORITY = 'רשות המסים'
const NATIONAL_INSURANCE = 'הביטוח הלאומי'

export const YMYL_PAGES = Object.freeze({
  '/accessibility-statement': {
    topic: 'accessibility',
    status: 'pending',
    reason: 'Not yet compared with its sources under the scorecard. 1 claim still needs verification.',
    sources: [
      {
        authority: 'מכון התקנים הישראלי',
        title: 'מכון התקנים הישראלי',
        url: 'https://www.sii.org.il',
      },
    ],
  },
  '/blog/approved-vs-regular-digital-signature': {
    topic: 'signature-validity',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.1 (the three signature definitions and "גורם מאשר", quoted), s.2(א) quoted and s.2(ב) (the First Schedule exceptions), s.3(א) quoted and s.3(ב)(1)-(3) (what a secure and a certified signature are prima facie evidence of), s.3א (the "גורם מעצב" burden, "על אף האמור בכל חוזה", not for a certified signature), s.9 (the registrar and the public register) and s.18(ב) quoted',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת (רשומות, ספר החוקים)',
        title: 'חוק חתימה אלקטרונית (תיקון מס׳ 3), התשע"ח-2018, ס"ח 2696 עמ׳ 212: replaced ss.2 and 3, added s.3א, added the "בעל אמצעי חתימה" definition, made "תעודה אלקטרונית" a "תעודה אלקטרונית מאושרת" outside the definitions, replaced the First Schedule (wills only) and repealed the Second',
        url: 'https://fs.knesset.gov.il/20/law/20_lsr_491449.pdf',
        edition: 'ס"ח 2696, 28.02.2018',
        readOn: '2026-11-05',
      },
      {
        authority: 'הרשות להגנת הפרטיות (רשם הגורמים המאשרים)',
        title: 'גורמים מאשרים: the register (פרסונל איי.די. בע"מ, registered 7.7.2011; קומסיין בע"מ, registered 13.2.2003) and the personal smart card for reporting to the Companies Registrar',
        url: 'https://www.gov.il/he/pages/approving_authorities',
        edition: 'עודכן 18.09.2019',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת (רשומות, ספר החוקים)',
        title: 'חוק הכשרות המשפטית והאפוטרופסות (תיקון מס׳ 18), התשע"ו-2016, ס"ח 2550 עמ׳ 798: s.32יד(א) (signed before a trained lawyer with no personal interest) and s.32יז(א) (deposit with the Administrator General is a precondition)',
        url: 'https://fs.knesset.gov.il/20/law/20_lsr_340801.pdf',
        edition: 'ס"ח 2550, 11.04.2016 (the enacting text)',
        readOn: '2026-11-05',
      },
      {
        authority: 'האפוטרופוס הכללי והממונה על ענייני ירושה',
        title: 'עריכה והפקדה של ייפוי כוח מתמשך (read in a browser by the program lead; linked as the place that explains how to make and deposit one)',
        url: 'https://www.gov.il/he/service/edit_and_deposit_continuous_power_of_attorney',
        edition: 'עודכן 05.05.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  '/blog/digital-signature-business-use-cases': {
    topic: 'signature-validity',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.1 (electronic, secure and certified signature), s.2(א)(2) (a signature a law requires, quoted), s.3(א) (admissibility, quoted), s.3(ב) (prima facie evidence for a secure signature only) and s.3א (the "גורם מעצב" bears the burden in a contract, despite any contract term, not for a certified signature)',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  '/blog/digital-signature-complete-guide': {
    topic: 'signature-validity',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.1 (electronic, secure and certified signature, certifying authority), s.2(א) and the First Schedule (wills only), s.3(א) and 3(ב) (admissibility and prima facie evidence), s.3א (the "גורם מעצב" burden, not for a certified signature) and s.18(ב) (the certifying authority identifies the applicant)',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת (רשומות, ספר החוקים)',
        title: 'חוק חתימה אלקטרונית (תיקון מס׳ 3), התשע"ח-2018, ס"ח 2696 עמ׳ 212: the s.2(א) wording ("ברמת ודאות מספקת בנסיבות העניין"), s.3א and the replaced First Schedule',
        url: 'https://fs.knesset.gov.il/20/law/20_lsr_491449.pdf',
        edition: 'ס"ח 2696, 28.02.2018',
        readOn: '2026-11-05',
      },
      {
        authority: 'הרשות להגנת הפרטיות (רשם הגורמים המאשרים)',
        title: 'גורמים מאשרים: the registered certifying authorities (פרסונל איי.די., registered 7.7.2011; קומסיין, registered 13.2.2003) and the personal smart card for reporting to the Companies Registrar',
        url: 'https://www.gov.il/he/pages/approving_authorities',
        edition: 'עודכן 18.09.2019',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת (רשומות, ספר החוקים)',
        title: 'חוק הכשרות המשפטית והאפוטרופסות (תיקון מס׳ 18), התשע"ו-2016, ס"ח 2550 עמ׳ 798: s.32יד(א) (signed before a trained lawyer with no personal interest) and s.32יז(א) (deposit with the Administrator General is a precondition)',
        url: 'https://fs.knesset.gov.il/20/law/20_lsr_340801.pdf',
        edition: 'ס"ח 2550, 11.04.2016 (the enacting text)',
        readOn: '2026-11-05',
      },
      {
        authority: 'האפוטרופוס הכללי והממונה על ענייני ירושה',
        title: 'עריכה והפקדה של ייפוי כוח מתמשך (read in a browser by the program lead: signed before a lawyer trained by the Administrator General with no personal interest; deposit in the register is mandatory)',
        url: 'https://www.gov.il/he/service/edit_and_deposit_continuous_power_of_attorney',
        edition: 'עודכן 05.05.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  '/blog/digital-signature-for-lawyers': {
    topic: 'signature-validity',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.1 (electronic, secure and certified signature, certifying authority; "חתימה מוסמכת" is not a term of this law), s.2(א) and s.3(א) quoted, s.2(ב) and the First Schedule (wills), s.3א (the "גורם מעצב" burden, not for a certified signature) and s.18(ב) (the certifying authority identifies the applicant)',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת (רשומות, ספר החוקים)',
        title: 'חוק חתימה אלקטרונית (תיקון מס׳ 3), התשע"ח-2018, ס"ח 2696 עמ׳ 212: s.3א and the replaced First Schedule (a will under ss.20 and 22 of the Succession Law only with a certified signature; a handwritten will cannot be signed electronically)',
        url: 'https://fs.knesset.gov.il/20/law/20_lsr_491449.pdf',
        edition: 'ס"ח 2696, 28.02.2018',
        readOn: '2026-11-05',
      },
      {
        authority: 'הרשות להגנת הפרטיות (רשם הגורמים המאשרים)',
        title: 'גורמים מאשרים: the register under s.9(ב) (פרסונל איי.די., registered 7.7.2011; קומסיין, registered 13.2.2003) and the personal smart card for reporting to the Companies Registrar',
        url: 'https://www.gov.il/he/pages/approving_authorities',
        edition: 'עודכן 18.09.2019',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת (רשומות, ספר החוקים)',
        title: 'חוק הכשרות המשפטית והאפוטרופסות (תיקון מס׳ 18), התשע"ו-2016, ס"ח 2550 עמ׳ 798: s.32יד(א) (signed before a trained lawyer with no personal interest) and s.32יז(א) (deposit with the Administrator General is a precondition)',
        url: 'https://fs.knesset.gov.il/20/law/20_lsr_340801.pdf',
        edition: 'ס"ח 2550, 11.04.2016 (the enacting text)',
        readOn: '2026-11-05',
      },
      {
        authority: 'האפוטרופוס הכללי והממונה על ענייני ירושה',
        title: 'עריכה והפקדה של ייפוי כוח מתמשך (read in a browser by the program lead: signed before a lawyer trained by the Administrator General with no personal interest; deposit in the register is mandatory)',
        url: 'https://www.gov.il/he/service/edit_and_deposit_continuous_power_of_attorney',
        edition: 'עודכן 05.05.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'מערך הדיגיטל הלאומי (הר הידע)',
        title: 'חתימה דיגיטלית לתושב: the project focuses on a secure signature, not a certified one, which needs a third party; the certificate is issued in the personal area and used in connected government services',
        url: 'https://harhayeda.gov.il/success-stories/digital-signature/',
        edition: 'עמוד הפרויקט, ללא תאריך עדכון',
        readOn: '2026-11-05',
      },
    ],
  },
  '/blog/digital-signature-information-security': {
    topic: 'signature-validity',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.1 (the three signature definitions, quoted), s.2(א) quoted and s.2(ב) (the First Schedule), s.3(א) and s.3(ב) (what a secure and a certified signature are prima facie evidence of), s.3א (the "גורם מעצב" burden) and s.18(ב) (a certifying authority identifies the applicant before issuing a certificate)',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הפרטיות, התשמ"א-1981: s.3 ("מאגר מידע" and its two exceptions, "מחזיק"), s.8(ב) quoted (processing only for the database\'s purpose), s.11 (what the notice to a person asked for personal information states) and s.17(א) (the controller and the holder are each responsible for data security)',
        url: 'https://www.nevo.co.il/law_html/law00/71631.htm',
        edition: 'נוסח עדכני ליום 11.10.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  '/blog/digital-signature-software-comparison': {
    topic: 'signature-validity',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'מערך הדיגיטל הלאומי',
        title: 'חתימה דיגיטלית: the procedure for signing government online forms (smart card or token, card reader, the signing component, a forgotten card password goes to the card issuer)',
        url: 'https://www.gov.il/he/pages/digital_signature',
        edition: 'פורסם 14.08.2016',
        readOn: '2026-11-05',
      },
      {
        authority: 'מוקד מענה ממשלתי מרכזי',
        title: 'פתרון תקלות בהתקנה: the smart card installation guide and the Sign & Verify 4.0 file-signing manual, with its installation link (a certificate, usually on a smart card; Windows 10 and 11)',
        url: 'https://www.gov.il/he/pages/solving_install_problems',
        edition: 'עודכן 20.04.2023',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.1, electronic, secure and certified signatures',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  '/blog/digital-stamp-guide': {
    topic: 'signature-validity',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.1, the three kinds of signature and no seal',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  '/blog/form-100-explained': {
    topic: 'national-insurance',
    status: 'checked',
    checkedOn: '2026-11-06',
    checkedBy: 'agent',
    sources: [
      {
        authority: NATIONAL_INSURANCE,
        title: 'חובת דיווח מקוון ודיווח פרטני חודשי למעסיקים ולמשלמי פנסיה מוקדמת: the 102 report and the individual "קובץ 100 חודשי" for every employee, by work month, from the May 2021 or October 2021 report, after the s.355 amendment of 11/2020, sent from payroll or the payments site, and "קביעה בהעדר דיווח" when late; read again on 2026-11-21 for the post\'s worked example (by work month, not payment month)',
        url: 'https://www.btl.gov.il/Insurance/Maasik/Pages/personal100.aspx',
        readOn: '2026-11-21',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'איך להגיש תביעה לדמי לידה: maternity pay through the employer\'s form 100 with no claim, transmission during pregnancy not earlier than 9 weeks before the due date, the SMS after the birth, form 355 with the employer\'s part, online only after the birth, and the 12 months from stopping work',
        url: 'https://www.btl.gov.il/benefits/maternity/Childbirth_Allowance/Pages/%D7%90%D7%95%D7%A4%D7%9F%20%D7%94%D7%92%D7%A9%D7%AA%20%D7%94%D7%AA%D7%91%D7%99%D7%A2%D7%94.aspx',
        readOn: '2026-11-06',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'שיעורי דמי לידה: the daily amount (3 full months ÷ 90 or 6 ÷ 180, the higher), NI\'s July example, income from every workplace, and the maximum of 1,752.33 ₪ a day; read again on 2026-11-21 for the worked example: unchanged',
        url: 'https://www.btl.gov.il/benefits/maternity/Childbirth_Allowance/Pages/ShiureyLeda.aspx',
        readOn: '2026-11-21',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'הגשת תביעה לדמי אבטלה: check that form 100 was transmitted, otherwise the employer\'s confirmation or 12 of the last 18 months\' payslips; the last 6 payslips, payslips from every employer, and the employer\'s signed and stamped letter on the reason and date',
        url: 'https://www.btl.gov.il/benefits/Unemployment/Pages/submit.aspx',
        readOn: '2026-11-06',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'תביעה לדמי אבטלה, בל/1500 (PDF), page 1: the employer transmits form 100 for the last 12 months of work, including the date and reason work stopped; a signed stop-work letter when it wasn\'t transmitted and can\'t be; the employer\'s confirmation on pages 5-6 or a separate בל/1514',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/Documents/t1500.pdf',
        edition: 'בל/1500 (05.2026)',
        readOn: '2026-11-06',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'טפסי אבטלה: form 1514, the employer\'s confirmation of the employment period, the reason for stopping work and the wage',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/unemployment_forms/Pages/default.aspx',
        readOn: '2026-11-06',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'מתי עליך לבצע תיאום דמי ביטוח?: who should check, coordination when the monthly income "מהמעסיק העיקרי או ממשלם הפנסיה המוקדמת" is below 7,703 ₪ or the income from all employers is above 51,910 ₪ (both from 01.01.2026), and earlier years',
        url: 'https://www.btl.gov.il/Insurance/Teum/Pages/mizakay.aspx',
        readOn: '2026-11-07',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'תיאום דמי ביטוח: someone with several jobs, or a job and an early pension, updates "את המעסיק המשני ... או את משלם הפנסיה על עבודתך הנוספת בטופס 101" and checks whether coordination is needed; the site checks it, issues the current-year approval and takes requests for earlier years',
        url: 'https://www.btl.gov.il/Insurance/Teum/Pages/default.aspx',
        readOn: '2026-11-07',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'סירוב לפניה למעסיקים ומשלמי פנסיה מוקדמת (טופס 100), PDF: the insured refuses NI\'s digital request to employers and early-pension payers and sends confirmations and payslips himself',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/Documents/t100.pdf',
        edition: 'בל/100 (07.2022)',
        readOn: '2026-11-06',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'אישור על משכורת וניכוי מס, טופס 106: the annual certificate the employer gives, used for a refund request and as proof of income',
        url: 'https://www.gov.il/he/service/itc-106',
        edition: 'עודכן 20.08.2026',
        readOn: '2026-11-06',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'תקנות מס הכנסה (ניכוי ממשכורת ומשכר עבודה), התשנ"ג-1993, reg. 13(א): form 106 by 31 March after the tax year, or on the day employment ends',
        url: 'https://www.nevo.co.il/law_html/law01/255_163.htm',
        readOn: '2026-11-06',
      },
    ],
  },
  '/blog/form-101-explained': {
    topic: 'tax',
    status: 'checked',
    checkedOn: '2026-11-06',
    checkedBy: 'agent',
    sources: [
      {
        authority: TAX_AUTHORITY,
        title: 'כרטיס עובד ובקשה להקלה ולתיאום מס על ידי המעביד (טופס 101): עמוד השירות',
        url: 'https://www.gov.il/he/service/itc101',
        edition: 'עודכן 30.11.2025',
        readOn: '2026-11-06',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 101 (0101/130), כרטיס עובד ובקשה להקלה ולתיאום מס (PDF): parts א to י, the items of part ח, the declaration and the explanatory notes',
        url: 'https://www.gov.il/BlobFolder/service/itc101/he/Service_Pages_Income_tax_annual-report-2024_itc101.pdf',
        edition: 'מעודכן ל-11.2025',
        readOn: '2026-11-06',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'כללים והוראות להפקת טופס 101 אלקטרוני לשנת 2026, חוזר 2026-000058 (PDF): an electronic form only in a system the Authority approved (ב.1), the personal password (ב.2.א), the form locked as a PDF and signed with a certified electronic signature (ב.2.ח), and a form whose process is not completed is "טופס לקוי" with maximum deduction (ב.3.א); the basis of the post\'s section on where the form is filled in',
        url: 'https://www.gov.il/BlobFolder/service/itc-application-for-electronic-101/he/IncomeTax_employers-info-120126-1.pdf',
        edition: '12.1.2026',
        readOn: '2026-11-07',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'תקנות מס הכנסה (ניכוי ממשכורת ומשכר עבודה), התשנ"ג-1993: the definitions in reg. 1, regs. 2(א) to 2(ה), 5(א) and 13(א), and תוספת א׳(3)',
        url: 'https://www.nevo.co.il/law_html/law01/255_163.htm',
        readOn: '2026-11-06',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'פקודת מס הכנסה [נוסח חדש], ss. 33א, 34, 35, 36, 36א, 39א, 39ב and 66(ג)(4) and (5)',
        url: 'https://www.nevo.co.il/law_html/law00/84255.htm',
        edition: 'נוסח עדכני ליום 27.09.2026',
        readOn: '2026-11-06',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'לוח עזר לחישוב מס הכנסה ממשכורת ושכר עבודה לחודש ינואר 2026 ואילך: עמוד הלוחות',
        url: 'https://www.gov.il/he/pages/income-tax-monthly-deductions-booklet',
        edition: 'מעודכן לאפריל 2026 (page updated 15.04.2026)',
        readOn: '2026-11-06',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'לוח עזר לחישוב מס הכנסה ממשכורת ושכר עבודה 2026 (PDF): chapter ג, 242 ₪ a month, and section 8, form 101 updated for tax year 2026',
        url: 'https://www.gov.il/BlobFolder/generalpage/income-tax-monthly-deductions-booklet/he/generalInformation_income-tax-monthly-deductions-booklet_monthly-deductions-booklet-2026.pdf',
        edition: 'מעודכן לאפריל 2026, reissued after the law of 31.3.2026',
        readOn: '2026-11-06',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'הטבות מס להורים לילדים: the children\'s credit points for 2024 to 2026, same-sex couples, "ילד להורה אחד", the single parent and upkeep',
        url: 'https://www.gov.il/he/pages/tax-benefits-for-parents-with-small-children',
        edition: 'עודכן 11.05.2026',
        readOn: '2026-11-06',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'מדריך מס הכנסה להגשת בקשה להקלה במס ולתיאום מס: reliefs only at the main employer, 47% at any other payer without coordination',
        url: 'https://www.gov.il/he/departments/guides/income-tax-guide-for--tax-relief-and-tax-coordination',
        edition: 'עודכן 04.11.2026',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'דע זכויותיך וחובותיך, הקובץ השלם לשנת 2025 (PDF): olim before and from 2022, and national or civil service as regular service',
        url: 'https://www.gov.il/BlobFolder/generalpage/income-tax-guide-knowyourright/he/Guides_IncomeTax_da-2025.pdf',
        edition: 'the 2025 tax-year booklet; the page that lists it was updated 05.07.2026',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'מקבלי קצבת גמלאות מעל גיל 70 לא ידרשו למלא טופס 101 מידי שנה (הודעה לעיתונות): a pension payer may waive the yearly form for some recipients, such as those aged 70 and over',
        url: 'https://www.gov.il/he/departments/news/sa091122-1',
        edition: 'פורסם 08.11.2022',
        readOn: '2026-11-06',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'הקלות בחובת מילוי טופס 101 או 101ג למשלמי ומקבלי קצבאות, הבהרה 2025-001455: the reliefs extended to 31.12.2030',
        url: 'https://www.gov.il/BlobFolder/dynamiccollectorresultitem/employers-info-311225-1/he/IncomeTax_employers-info-311225-1.pdf',
        edition: '31.12.2025',
        readOn: '2026-11-06',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'בקשה להחזר מס, דו"ח מקוצר (טופס 135): עמוד השירות, refunds up to 6 years back',
        url: 'https://www.gov.il/he/service/itc135',
        edition: 'עודכן 11.06.2026',
        readOn: '2026-11-06',
      },
    ],
  },
  // Kol Zchut's form 106 page (https://www.kolzchut.org.il/he/טופס_106) is a
  // secondary, unofficial source, so it is not listed below. On 2026-11-07 the
  // payslip section's quote moved from it to the Tax Authority's itc-106 page
  // (re-read that day, unchanged). Kol Zchut stays, marked in the text as Kol
  // Zchut, for three lines no official page we read says: the duty survives the
  // employer's bankruptcy, the further uses of the form, and the personal area
  // keeping six years of forms. National Insurance's pages on coordinating
  // contributions, read the same day, do not mention form 106: Teum
  // (btl.gov.il/Insurance/Teum/Pages/default.aspx) and mizakay.aspx at 19:08,
  // and the request for past years (Teum/Hechzer/Pages/default.aspx) at 23:15.
  '/blog/form-106-explained': {
    topic: 'tax',
    status: 'checked',
    checkedOn: '2026-11-06',
    checkedBy: 'agent',
    sources: [
      {
        authority: TAX_AUTHORITY,
        title: 'אישור על משכורת וניכוי מס, טופס 106: what the form gathers (quoted in the payslip section), the short name "אישור 106", that employers issue it at no cost, the full form by 31 March of the year after the tax year, and its use as proof of income in a refund request and when employees must show their income',
        url: 'https://www.gov.il/he/service/itc-106',
        edition: 'עודכן 20.08.2026',
        readOn: '2026-11-07',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 106, אישור עפ"י תקנות מס הכנסה (PDF): the two pages, the months worked, items 1 to 18 with the annual-report field numbers beside them (158/172, 248/249, 244/245, 042, 045/086, 037/237), the declaration, the notes (part-year months, what counts as salary, "הכנסה מבוטחת", the numbers are annual-report fields), and the header saying it is not meant for employers with computerized payroll',
        url: 'https://www.gov.il/BlobFolder/service/itc-106/he/Service_Pages_Income_tax_itc106.pdf',
        edition: 'מעודכן ל-1.2026',
        readOn: '2026-11-06',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'תקנות מס הכנסה (ניכוי ממשכורת ומשכר עבודה), התשנ"ג-1993: reg. 1 ("מעביד" includes a provident fund, "משכורת" includes a pension), reg. 2 (form 101 at the start of work and each tax year), reg. 13(א) (form 106 whether or not tax was deducted, by 31 March or on the day employment ends) and 13(ג) (pay for past years paid 1 to 13 January)',
        url: 'https://www.nevo.co.il/law_html/law01/255_163.htm',
        readOn: '2026-11-06',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 135, דוח שנתי מקוצר לשנת המס 2025 (PDF): the explanatory notes telling the filer to copy boxes 158/172, 248/249, 244/245 and 045/086 from the forms 106',
        url: 'https://www.gov.il/BlobFolder/service/itc135/he/Service_Pages_Income_tax_annual-report-2026_itc135-2025.pdf',
        edition: 'מעודכן ל-1.2026',
        readOn: '2026-11-05',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'חובת דיווח מקוון ודיווח פרטני חודשי: form 100 as the individual monthly wage report the employer transmits for every employee',
        url: 'https://www.btl.gov.il/Insurance/Maasik/Pages/personal100.aspx',
        readOn: '2026-11-07',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'הגשת תביעה לדמי אבטלה: the wage data the employer transmits on form 100, and the employer\'s confirmation of the employment period and wages when it wasn\'t',
        url: 'https://www.btl.gov.il/benefits/Unemployment/Pages/submit.aspx',
        readOn: '2026-11-07',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'טפסים בענף אבטלה: "אישור המעסיק על תקופת ההעסקה והשכר (1514)", the number of the employer\'s confirmation the post names',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/unemployment_forms/Pages/default.aspx',
        readOn: '2026-11-07',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 101 (0101/130), כרטיס עובד ובקשה להקלה ולתיאום מס (PDF): the header, "הטופס מהווה אסמכתא למעסיק למתן הקלות במס ולעריכת תיאומי מס בחישוב משכורת העובד", the basis of the post\'s sentence on what form 101 is for',
        url: 'https://www.gov.il/BlobFolder/service/itc101/he/Service_Pages_Income_tax_annual-report-2024_itc101.pdf',
        edition: 'מעודכן ל-11.2025',
        readOn: '2026-11-07',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'עריכת תיאום מס באופן מקוון: tax coordination online in the personal area, and form 116, "בקשה להקלה ולתיאום בחישוב ניכויי המס", among the page\'s files',
        url: 'https://www.gov.il/he/service/tax-coordination-online',
        edition: 'עודכן 03.11.2026',
        readOn: '2026-11-07',
      },
    ],
  },
  '/blog/form-116-explained': {
    topic: 'tax',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: TAX_AUTHORITY,
        title: 'עריכת תיאום מס באופן מקוון: עמוד השירות',
        url: 'https://www.gov.il/he/service/tax-coordination-online',
        edition: 'עודכן 03.11.2026',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'מדריך מס הכנסה להגשת בקשה להקלה במס ולתיאום מס',
        url: 'https://www.gov.il/he/departments/guides/income-tax-guide-for--tax-relief-and-tax-coordination',
        edition: 'עודכן 04.11.2026',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'לוח עזר לחישוב מס הכנסה ממשכורת ושכר עבודה לחודש ינואר 2026 ואילך: the monthly brackets',
        url: 'https://www.gov.il/he/pages/income-tax-monthly-deductions-booklet',
        edition: 'מעודכן לאפריל 2026 (page updated 15.04.2026)',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'לוח עזר לחישוב מס הכנסה ממשכורת ושכר עבודה 2026 (PDF)',
        url: 'https://www.gov.il/BlobFolder/generalpage/income-tax-monthly-deductions-booklet/he/generalInformation_income-tax-monthly-deductions-booklet_monthly-deductions-booklet-2026.pdf',
        edition: 'מעודכן לאפריל 2026, reissued after the law of 31.3.2026',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'זיכוי במס הכנסה עבור החזקת קרוב משפחה עם מוגבלות במוסד (טופס 116): the section 44 service page and its 2026 ceilings',
        url: 'https://www.gov.il/he/service/itc116',
        edition: 'עודכן 01.06.2026',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'בקשה לזיכוי ממס בגין קרוב עם מוגבלות (טופס 116א)',
        url: 'https://www.gov.il/he/service/itc-request-for-tax-credits-disabled-relative',
        edition: 'עודכן 16.01.2025',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'פקודת מס הכנסה [נוסח חדש], ss. 44 and 45',
        url: 'https://www.nevo.co.il/law_html/law00/84255.htm',
        edition: 'נוסח עדכני ליום 27.09.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  '/blog/form-119-explained': {
    topic: 'tax',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: TAX_AUTHORITY,
        title: 'בקשה להטבה במס לזכאים לתואר אקדמי או לתעודת מקצוע (טופס 119): עמוד השירות',
        url: 'https://www.gov.il/he/service/itc119',
        edition: 'עודכן 18.03.2026',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 119, בקשה להקלה במס ליחיד הזכאי לתואר אקדמי / תעודת מקצוע (PDF), with its explanatory notes and the 181/182 codes',
        url: 'https://www.gov.il/BlobFolder/service/itc119/he/Service_Pages_Income_tax_annual-report-2024_itc119-2024.pdf',
        edition: 'מעודכן ל-11.2024',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'פקודת מס הכנסה [נוסח חדש], ss. 33א and 40ג to 40ה',
        url: 'https://www.nevo.co.il/law_html/law00/84255.htm',
        edition: 'נוסח עדכני ליום 27.09.2026',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'לוח עזר לחישוב מס הכנסה ממשכורת ושכר עבודה לחודש ינואר 2026 ואילך: the credit point value',
        url: 'https://www.gov.il/he/pages/income-tax-monthly-deductions-booklet',
        edition: 'מעודכן לאפריל 2026 (page updated 15.04.2026)',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'לוח עזר לחישוב מס הכנסה ממשכורת ושכר עבודה 2026 (PDF), chapter ג',
        url: 'https://www.gov.il/BlobFolder/generalpage/income-tax-monthly-deductions-booklet/he/generalInformation_income-tax-monthly-deductions-booklet_monthly-deductions-booklet-2026.pdf',
        edition: 'מעודכן לאפריל 2026, reissued after the law of 31.3.2026',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'עריכת תיאום מס באופן מקוון: עמוד השירות',
        url: 'https://www.gov.il/he/service/tax-coordination-online',
        edition: 'עודכן 03.11.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  '/blog/form-1500-explained': {
    topic: 'national-insurance',
    status: 'checked',
    checkedOn: '2026-11-06',
    checkedBy: 'agent',
    sources: [
      {
        authority: NATIONAL_INSURANCE,
        title: 'הגשת תביעה לדמי אבטלה: register and report first; the T1500 online form for those already registered; the combined national-identification form, which is also the initial registration; 12 months from first reporting, and a late claim paid only for the 12 months before it "ובתנאי שבתקופה זו ענית על תנאי הזכאות"; the documents; a repeat claim only after 12 months; claims may be suspended or rejected without the documents asked for',
        url: 'https://www.btl.gov.il/benefits/Unemployment/Pages/submit.aspx',
        readOn: '2026-11-07',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'רישום והתייצבות בשירות התעסוקה: registration and reporting are necessary conditions; entitlement follows the initial registration; report "בימים ובזמנים שיקבעו לך"; the Employment Service reports the days monthly and National Insurance pays by that report; no pay for the days up to the next report after a missed one',
        url: 'https://www.btl.gov.il/benefits/Unemployment/Pages/Avtala_att.aspx',
        readOn: '2026-11-06',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'טפסים בענף אבטלה: form 1500 to download, order or fill online "ללא קוד וסיסמה"; online filing recommended; a claim without all the documents is delayed; no new claim within 12 months of an approved one',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/unemployment_forms/Pages/default.aspx',
        readOn: '2026-11-06',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'תביעה לדמי אבטלה, בל/1500 (PDF): the documents (form 100, the stop-work letter, the employer\'s confirmation on pages 5-6 or בל/1514, unpaid leave, several employers), the ways to file by hand, the numbered sections 1 to 11, the 30-day duty to report changes, and the duty to sign',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/Documents/t1500.pdf',
        edition: 'בל/1500 (05.2026)',
        readOn: '2026-11-06',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'דמי אבטלה: the benefit\'s main page, linked for eligibility, the qualifying period and amounts',
        url: 'https://www.btl.gov.il/benefits/Unemployment/Pages/default.aspx',
        readOn: '2026-11-06',
      },
    ],
  },
  // Compared on 2026-11-12 (lane F, official forms, batch B1;
  // docs/seo/decision-log/2026-11-12-official-forms-btl.md). Six sources were
  // re-read that day. The benefit's main page and the 1514's rule on wage
  // components keep their 2026-11-06 read, so the 1514 PDF is listed twice.
  '/blog/form-1514-explained': {
    topic: 'national-insurance',
    status: 'checked',
    checkedOn: '2026-11-12',
    checkedBy: 'agent',
    sources: [
      {
        authority: NATIONAL_INSURANCE,
        title: 'אישור המעסיק על תקופת ההעסקה ועל השכר, בל/1514 (PDF): three pages; page 1 is a covering letter from a National Insurance branch to the employer, sent following a claim and asking for a number of months before a date the branch writes in; pages 2 and 3 are the form: the employer, the employee and the period of employment, the reason work stopped (including unpaid leave on the employer\'s or the employee\'s initiative), the unpaid-leave period and remaining vacation days, the terms of employment, the declaration with the employer\'s signature and stamp, the monthly table for at least 12 of the 18 months before work stopped including the last month, and one-off payments and wage differences, signed and stamped again',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/Documents/t1514.pdf',
        edition: 'בל/1514 (11.2017)',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'אישור המעסיק על תקופת ההעסקה ועל השכר, בל/1514 (PDF): the instruction to leave out wage components not liable for National Insurance contributions and payments made after the employment ended (not part of the 2026-11-12 reading)',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/Documents/t1514.pdf',
        edition: 'בל/1514 (11.2017)',
        readOn: '2026-11-06',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'טפסים בענף אבטלה: what form 1514 confirms, that page 1 isn\'t needed when the form is downloaded, that no other form on the list is filled by the employer, and that a claim is filed online or by hand and sent through the document-sending service',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/unemployment_forms/Pages/default.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'הגשת תביעה לדמי אבטלה: check that form 100 was transmitted, otherwise the employer\'s confirmation of the period of employment and the wages, or payslips for 12 of the 18 months before the first Employment Service visit; the last 6 payslips in every case; the employer\'s signed and stamped letter on the reason and date work stopped, listed with no condition; for unpaid leave of 30 days or more, the employer\'s confirmation of the expected leave and the remaining vacation days; filing within 12 months of the first Employment Service visit',
        url: 'https://www.btl.gov.il/benefits/Unemployment/Pages/submit.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'תביעה לדמי אבטלה, בל/1500 (PDF): form 100 includes the date and reason work stopped; a stop-work letter only when form 100 was not transmitted and cannot be; the employer\'s confirmation on pages 5 and 6 or a separate בל/1514; for unpaid leave of 30 days or more, on whose initiative and when it began; the ways to file',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/Documents/t1500.pdf',
        edition: 'בל/1500 (05.2026)',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'תנאי הזכאות (אבטלה): unpaid leave the employer started may qualify, unpaid leave on the employee\'s own initiative does not, even when justified; the reason work stopped affects when payment starts',
        url: 'https://www.btl.gov.il/benefits/Unemployment/Pages/zakaut.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'רישום והתייצבות בשירות התעסוקה: linked for registering and reporting at the Employment Service, which the post does not explain',
        url: 'https://www.btl.gov.il/benefits/Unemployment/Pages/Avtala_att.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'דמי אבטלה: the benefit\'s main page, linked for eligibility and amounts, which the post does not explain',
        url: 'https://www.btl.gov.il/benefits/Unemployment/Pages/default.aspx',
        readOn: '2026-11-06',
      },
    ],
  },
  '/blog/form-161-explained': {
    topic: 'employment',
    status: 'pending',
    reason: 'Not yet compared with its sources under the scorecard, apart from the severance-exemption ceiling. On 2026-11-12 the ceiling sentences (the section on the ceiling and the key takeaway) were compared with ss.9(7א)(א), 120א and 120ב(ה) of the Income Tax Ordinance in Wikisource\'s consolidated text, revision oldid=3080806, which is unofficial; the 13,750 NIS figure rests on that page\'s editorial note and on the freeze in s.120ב(ה)(1). The official text and the Tax Authority\'s pages still await a person\'s read. On 2026-11-21 the post dropped its claim that a new form 161 merged 161 and 161א from 1.1.2024 (no readable source confirms it), and with it the parts it built on that claim, the severance calculator and the sections on how much severance is due and who is entitled to it (helpful content verdict, fixes 1 and 4). What the current form\'s parts ask and who fills each, and the deductions booklet\'s ceiling, wait for a person\'s read of www.gov.il.',
    sources: [
      {
        authority: TAX_AUTHORITY,
        title: 'לוחות ניכויים חודשיים 2026 (PDF)',
        url: 'https://www.gov.il/BlobFolder/generalpage/income-tax-monthly-deductions-booklet/he/generalInformation_income-tax-monthly-deductions-booklet_monthly-deductions-booklet-2026.pdf',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 161: דף השירות',
        url: 'https://www.gov.il/he/service/itc161',
      },
    ],
  },
  '/blog/free-digital-signature': {
    topic: 'signature-validity',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.1 (three kinds), s.2(א) (when an electronic signature meets a legal signature requirement), s.3(א) (admissibility) and the First Schedule (wills only)',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  '/blog/freelancer-vs-employee-contract': {
    topic: 'employment',
    status: 'pending',
    reason: 'Not yet compared with its sources under the scorecard. 2 claims still need verification.',
    sources: [
      {
        authority: TAX_AUTHORITY,
        title: 'Tax Authority guide for a new VAT dealer',
        url: 'https://www.gov.il/he/Departments/Guides/vat-to-the-new-dealer?chapterIndex=4',
      },
    ],
  },
  // 2026-11-12, lane F (docs/seo/decision-log/2026-11-12-official-forms-btl.md):
  // the work-injury list said a self-employed person files בל/283 instead of
  // בל/211. National Insurance's 211 page, read that day, says the 211 claim is
  // for employees and the self-employed alike, and its 283 page says 283 is the
  // self-employed person's first-treatment form for the health fund. The same
  // list said form 250 gets the employee treatment "על חשבון הביטוח הלאומי";
  // no National Insurance page or law read that day says so (basket treatment
  // is the health fund's, under the National Health Insurance Law), so the line
  // now says only where the employee goes. Both lines were corrected from the
  // two pages below. checkedOn stays the date the whole post was compared with
  // its sources.
  '/blog/health-declaration-form': {
    topic: 'health',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'הכנסת',
        title: 'חוק מכוני כושר (רישוי ופיקוח) (תיקון מס\' 2), התשע"ה-2015, ספר החוקים 2499, 5.8.2015, p.237: s.4 as replaced (a signed health declaration before a gym accepts a trainee, a medical certificate after any "yes", a parent\'s written consent for a minor, a new declaration every two years and a certificate every year)',
        url: 'https://fs.knesset.gov.il/20/law/20_lsr_313646.pdf',
        edition: 'ספר החוקים 2499, 5.8.2015',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת',
        title: 'חוק מכוני כושר (רישוי ופיקוח), התשנ"ד-1994, ספר החוקים 1457, 24.3.1994, p.110: s.1, the definition of "מכון כושר" (a place where people train on machines that work the muscles under physical effort)',
        url: 'https://fs.knesset.gov.il/13/law/13_lsr_210975.PDF',
        edition: 'ספר החוקים 1457, 24.3.1994; the definition unchanged by amendments 1 to 4',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת',
        title: 'תקנות מכוני כושר (רישוי ופיקוח) (הצהרת בריאות ותעודה רפואית), התשע"ו-2015, קובץ התקנות 7568, 4.11.2015, p.140: reg 3 (a medical certificate no older than 3 months), reg 4 (documents kept 2 years from signing) and the first schedule (the 8-question form). The Knesset record identifies the publication; no official host carries the text, which was read from a scan of the official print (olaw.org.il), linked on the page as such',
        url: 'https://knesset.gov.il/Odata/ParliamentInfo.svc/KNS_Law(2152395)',
        edition: 'קובץ התקנות 7568, 4.11.2015, no amendments recorded',
        readOn: '2026-11-05',
      },
      {
        authority: 'משרד החינוך',
        title: 'חוזר מנכ"ל, הוראת קבע 0382: הצהרת בריאות שנתית והנחיות להיעדרויות תלמידים ממוסד החינוך מטעמים רפואיים, sections 2.2 and 3 (an annual declaration, online or on the ministry\'s form; no further declaration or medical document may be demanded; a doctor\'s signed document for a chronic condition)',
        url: 'https://apps.education.gov.il/Mankal/Horaa.aspx?siduri=482',
        edition: 'published and in force 29.12.2022',
        readOn: '2026-11-05',
      },
      {
        authority: 'משרד החינוך',
        title: 'חוזר מנכ"ל, הוראת קבע 0186: בטיחות, בריאות ותברואה בקייטנה, s.5.1 (each camper hands the camp director a health declaration signed by the parents, in the form of appendix ה)',
        url: 'https://apps.education.gov.il/Mankal/Horaa.aspx?siduri=202',
        edition: 'published and in force 7.5.2014',
        readOn: '2026-11-05',
      },
      {
        authority: 'המשרד לביטחון לאומי',
        title: 'תבחינים למתן רישיון פרטי לכלי ירייה: the declaration of medical fitness, signed by the applicant and a doctor, and signed again at every renewal (the old policies/firearm_licensing_criteria page now redirects here)',
        url: 'https://www.gov.il/he/pages/criteria_for',
        edition: 'updated 30.06.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הפרטיות, התשמ"א-1981: s.3 ("מידע בעל רגישות מיוחדת", item (2), a person\'s health) and s.11 (the notice to a person asked for data: legal duty or consent, purpose, the controller\'s name and contact details, recipients, the rights of access and correction)',
        url: 'https://www.nevo.co.il/law_html/law00/71631.htm',
        edition: 'נוסח עדכני ליום 11.10.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.1 (electronic, secure and certified signature) and s.2(א) (when an electronic signature meets a legal signature requirement)',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-05',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'תביעה לתשלום דמי פגיעה והודעה על פגיעה בעבודה (211): the form page ("מיועד לעובד שכיר ולעובד עצמאי, שנפגעו בעבודה כתוצאה מתאונת עבודה")',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/Work_Disability_and_Dependants_forms/Pages/211%20-%20%D7%AA%D7%91%D7%99%D7%A2%D7%94%20%D7%9C%D7%AA%D7%A9%D7%9C%D7%95%D7%9D%20%D7%93%D7%9E%D7%99%20%D7%A4%D7%92%D7%99%D7%A2%D7%94%20%D7%95%D7%94%D7%95%D7%93%D7%A2%D7%94%20%D7%A2%D7%9C%20%D7%A4%D7%92%D7%99%D7%A2%D7%94%20%D7%91%D7%A2%D7%91%D7%95%D7%93%D7%94.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'קבלת טיפול רפואי ראשון לאחר הפגיעה: an employee goes to the health fund with the employer\'s בל/250 and a self-employed person with בל/283. National Insurance\'s treatment pages, read the same day, say the health funds give the treatment and never name National Insurance as the payer (where they name one, it is the health fund, or the injured person for the difference above the fund\'s tariff), so the post no longer says the treatment is "על חשבון הביטוח הלאומי"',
        url: 'https://www.btl.gov.il/benefits/Work_Injury/TipulRefui/Pages/NotenTipul.aspx',
        readOn: '2026-11-12',
      },
    ],
  },
  '/blog/how-to-sign-a-pdf': {
    topic: 'signature-validity',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.1 (electronic, secure and certified signature), s.2(א) (when an electronic signature meets a legal signature requirement), s.3(א) (admissibility) and the First Schedule (wills only)',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  '/blog/how-to-sign-in-word': {
    topic: 'signature-validity',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.1 (electronic, secure and certified signature, certifier and certified certificate), s.2(א) (when an electronic signature meets a legal signature requirement), s.3(א) (admissibility) and the First Schedule (wills only)',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  '/blog/mobile-digital-signature': {
    topic: 'signature-validity',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.1 (electronic, secure and certified signature), s.2(א) (when an electronic signature meets a legal signature requirement), s.3(א) (admissibility) and the First Schedule (wills only)',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת (רשומות, ספר החוקים)',
        title: 'חוק הכשרות המשפטית והאפוטרופסות (תיקון מס׳ 18), התשע"ו-2016, ס"ח 2550 עמ׳ 798: s.32יד(א) (a lasting power of attorney is signed before a lawyer trained for it)',
        url: 'https://fs.knesset.gov.il/20/law/20_lsr_340801.pdf',
        edition: 'ס"ח 2550, 11.04.2016 (the enacting text; s.32יד(א) is unchanged by the later amendments)',
        readOn: '2026-11-05',
      },
      {
        authority: 'האפוטרופוס הכללי והממונה על ענייני ירושה',
        title: 'עריכה והפקדה של ייפוי כוח מתמשך (read in a browser by the program lead: signed before a lawyer trained by the Administrator General with no personal interest; deposit in the register is mandatory)',
        url: 'https://www.gov.il/he/service/edit_and_deposit_continuous_power_of_attorney',
        edition: 'עודכן 05.05.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  '/blog/rental-agreement-guide': {
    topic: 'rental',
    status: 'checked',
    checkedOn: '2026-11-04',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק השכירות והשאילה, התשל"א-1971',
        url: 'https://www.nevo.co.il/law_html/law00/5149.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-04',
      },
      {
        authority: 'הכנסת',
        title: 'חוק השכירות והשאילה (תיקון), התשע"ז-2017, ס"ח תשע"ז 1028, as passed',
        url: 'https://fs.knesset.gov.il/20/law/20_lsr_389390.pdf',
        edition: 'ספר החוקים 2649, 19.7.2017',
        readOn: '2026-11-04',
      },
      {
        authority: 'הכנסת',
        title: 'חוק הערבות, התשכ"ז-1967, as published (s. 5(ב))',
        url: 'https://fs.knesset.gov.il/6/law/6_lsr_209115.pdf',
        edition: 'ספר החוקים התשכ"ז, עמ\' 46; s. 5 not amended since',
        readOn: '2026-11-04',
      },
    ],
  },
  '/blog/rental-guarantor-guide': {
    topic: 'rental',
    status: 'checked',
    checkedOn: '2026-11-04',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'הכנסת',
        title: 'חוק הערבות, התשכ"ז-1967, as published (ss. 3, 4, 5, 8, 13)',
        url: 'https://fs.knesset.gov.il/6/law/6_lsr_209115.pdf',
        edition: 'ספר החוקים התשכ"ז, עמ\' 46; the cited sections not amended since',
        readOn: '2026-11-04',
      },
      {
        authority: 'הכנסת',
        title: 'חוק הערבות (תיקון מס\' 2), התשנ"ח-1997 (chapter ב, ss. 18, 19, 22, 24, 26)',
        url: 'https://fs.knesset.gov.il/14/law/14_lsr_211444.pdf',
        edition: 'ספר החוקים התשנ"ח, עמ\' 2; the cited sections not amended since',
        readOn: '2026-11-04',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק השכירות והשאילה, התשל"א-1971 (ss. 25י, 25טו)',
        url: 'https://www.nevo.co.il/law_html/law00/5149.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-04',
      },
    ],
  },
  '/compare/comsign': {
    topic: 'signature-validity',
    status: 'pending',
    reason: 'Not yet compared with its sources under the scorecard. The 2026-11 audit found 1 wrong or outdated claim (verdicts.json). 1 claim still needs verification.',
    sources: [
      {
        authority: 'הכנסת',
        title: 'Electronic Signature Law, Amendment 3, ספר החוקים 2696, 28.2.2018, p. 212',
        url: 'https://fs.knesset.gov.il/20/law/20_lsr_491449.pdf',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
      },
      {
        authority: 'gov.il',
        title: 'גורמים מאשרים לפי חוק חתימה אלקטרונית',
        url: 'https://www.gov.il/he/pages/approving_authorities',
      },
    ],
  },
  // A switching page since 2026-11-18, out of the index: its tax claim left
  // the page, which now quotes the Electronic Signature Law's sections 1 and
  // 2(א), states the exceptions of section 2(ב) and links the First Schedule
  // (docs/seo/decision-log/2026-11-18-compare-h1b-switching-pages.md).
  '/compare/easydo': {
    topic: 'signature-validity',
    status: 'pending',
    reason: 'Not yet compared with its sources under the scorecard: the quotes of sections 1 and 2(א), and the exceptions of section 2(ב) and the First Schedule, were taken from the consolidated text on Hebrew Wikisource (revision 3085795, read 2026-11-18), not yet from Nevo.',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
      },
    ],
  },
  '/features/accessibility': {
    topic: 'accessibility',
    status: 'checked',
    checkedOn: '2026-11-06',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'מכון התקנים הישראלי',
        title: 'IS 5568 Part 1, catalogue page: published 28/09/2023, Reshumot י"פ 11720 of 22/10/2023, replacing the 2021 edition; the page does not name the WCAG version. Linked in the legal sources list',
        url: 'https://www.sii.org.il/lobby/standardization/standard-page/?id=6751&atch=10407',
        edition: 'פורסם 28.09.2023, י"פ 11720',
        readOn: '2026-11-06',
      },
      {
        authority: 'מכון התקנים הישראלי',
        title: 'IS 5568 Part 1, full text from the public standards page (si-5568-1-september-2023-1.docx): the preface (WCAG 2.0 of December 2008 adopted with national changes and additions, not for digital documents, which Part 2 covers) and Annex D (2.4.10 Section Headings from AAA to AA; 1.2.1 to 1.2.3 from A to AA; 1.2.4 and 1.2.5 from AA to AAA; 3.1.2 Language of Parts does not apply), in the legal point on the standard and the level FAQ',
        url: 'https://www.sii.org.il/he/lobby/standardization/puublic-standards',
        edition: 'ספטמבר 2023',
        readOn: '2026-11-06',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'תקנות שוויון זכויות לאנשים עם מוגבלות (התאמות נגישות לשירות), התשע"ג-2013: reg. 35 (the definitions of "שירות אינטרנט", quoted, and "תקן נגישות אינטרנט"), 35א(א) (IS 5568 at level AA), 35א(ג)(2) (a form for filling in data used to receive a service), 35ה (what the accessibility statement contains) and 35ו (exemptions and reduced requirements), in the legal section, the statement point and the level FAQ',
        url: 'https://www.nevo.co.il/law_html/law01/500_865.htm',
        edition: 'נוסח משולב בנבו; התיקון האחרון בו: ק"ת תשפ"ב מס\' 10059 (16.3.2022)',
        readOn: '2026-11-06',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק שוויון זכויות לאנשים עם מוגבלות, התשנ"ח-1998: s.19י (the definition of "שירות ציבורי"), the Second Schedule (the listed services, among them commerce, banking, credit, insurance, pension, tourism and health) and s.19מב (a coordinator for a public service provider with at least 25 employees), in the legal section, the coordinator point and the finance use case',
        url: 'https://www.nevo.co.il/law_html/law01/p214m2_001.htm',
        edition: 'נוסח משולב בנבו, כולל העדכון מ-13.1.2026',
        readOn: '2026-11-06',
      },
      {
        authority: 'W3C',
        title: 'WCAG 2.1, W3C Recommendation: the conformance levels (one sentence on the page) and "New Features in WCAG 2.1" (1.4.10 Reflow and 4.1.3 Status Messages, named as additions over 2.0)',
        url: 'https://www.w3.org/TR/WCAG21/',
        edition: 'W3C Recommendation, 6 May 2025',
        readOn: '2026-11-06',
      },
      {
        authority: 'W3C',
        title: 'Developing an Accessibility Statement, linked from the statement point; Formy has its own statement and no statement generator for customers',
        url: 'https://www.w3.org/WAI/planning/statements/',
        edition: 'Updated 11 March 2021',
        readOn: '2026-11-06',
      },
    ],
  },
  '/features/conversion-tracking': {
    topic: 'privacy',
    status: 'pending',
    reason: 'Not yet compared with its sources under the scorecard.',
    sources: [
      {
        authority: 'הכנסת',
        title: 'Privacy Protection (Amendment 13) bill for second and third reading, 24.7.2024',
        url: 'https://fs.knesset.gov.il/25/law/25_ls2_4715568.pdf',
      },
    ],
  },
  '/features/digital-signature': {
    topic: 'signature-validity',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.1 (the definition of an electronic signature, quoted in the scanned-signature FAQ; certifying authority), s.2(א) (a signature a law requires), s.3(א) (admissibility, quoted) and the First Schedule (wills), in the legal section and the FAQ',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת (רשומות, ספר החוקים)',
        title: 'חוק חתימה אלקטרונית (תיקון מס׳ 3), התשע"ח-2018, ס"ח 2696 עמ׳ 212-214: the replaced ss.2 and 3 and the First Schedule',
        url: 'https://fs.knesset.gov.il/20/law/20_lsr_491449.pdf',
        edition: 'ס"ח 2696, 28.02.2018',
        readOn: '2026-11-05',
      },
      {
        authority: 'הרשות להגנת הפרטיות (רשם הגורמים המאשרים)',
        title: 'גורמים מאשרים: the registered certifying authorities (פרסונל איי.די., registered 7.7.2011; קומסיין, registered 13.2.2003), named in the legal sources list; Formy is not among them',
        url: 'https://www.gov.il/he/pages/approving_authorities',
        edition: 'עודכן 18.09.2019',
        readOn: '2026-11-05',
      },
      {
        authority: 'הרשות להגנת הפרטיות (רשם הגורמים המאשרים)',
        title: 'הנחיות רשם גורמים מאשרים, linked as further reading, with no claim that they approve Formy',
        url: 'https://www.gov.il/he/pages/2electronic_signature_directives',
        edition: 'עודכן 29.03.2020',
        readOn: '2026-11-05',
      },
    ],
  },
  // Compared on 2026-11-06. The allocation-number rule was read in the VAT
  // Law's consolidated text on Nevo (at 12:02, before the program found that
  // Nevo's robots.txt disallows scripted reads; the read stands as recorded)
  // and in the 2025 budget law as published. What Morning requires (Basic and
  // up, the customer's company number on the invoice, an authorisation that
  // lasts 3 months, the connection steps) comes from Morning's help page
  // https://www.greeninvoice.co.il/help-center/tax-auth-comp/ (modified
  // 11.10.2026, read 6.11.2026), and the price list from
  // https://www.greeninvoice.co.il/pricing/ (read 6.11.2026). On 2026-11-07
  // two more Morning pages were read and are linked from the author box: the
  // document types page
  // https://www.greeninvoice.co.il/help-center/all-documents-types/ (modified
  // 22.9.2025; "חשבון עסקה הוא מסמך לא חשבונאי ובו אתם מבקשים מהלקוחות את
  // התשלום") and the API documentation https://developers.morning.co/ (its
  // openapi.bundled.json, "morning API Documentation 2.0.0": the document
  // type codes, and "The link expires after 3 days" for the approval email).
  // Neither says whether documents issued through the API count toward the
  // monthly allowance, so the page no longer says they do. These are not
  // official sources, so they are not listed below.
  '/features/morning-integration': {
    topic: 'tax',
    status: 'checked',
    checkedOn: '2026-11-06',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק מס ערך מוסף, התשל"ו-1975: s.38(א1) (no input tax deduction on a tax invoice whose amount before VAT is above 5,000 ₪ and which has no number allocated by the Director), stated in the allocation section and its FAQ answer',
        url: 'https://www.nevo.co.il/law_html/law00/72813.htm',
        edition: 'נוסח עדכני ליום 13.07.2026',
        readOn: '2026-11-06',
      },
      {
        authority: 'הכנסת (רשומות, ספר החוקים)',
        title: 'חוק להשגת יעדי התקציב וליישום המדיניות הכלכלית לשנת התקציב 2025 (תיקוני חקיקה), התשפ"ה-2025: s.17 (in s.38(ב)(2) of the 2023 Economic Efficiency Law, the transitional threshold becomes 10,000 ₪ until 31.5.2026, so the VAT Law\'s 5,000 ₪ applies from 1.6.2026) and s.18 (for tax invoices issued from 1.1.2026)',
        url: 'https://fs.knesset.gov.il/25/law/25_lsr_6133485.pdf',
        edition: 'ספר החוקים 3384, 27.3.2025',
        readOn: '2026-11-06',
      },
    ],
  },
  '/features/privacy-compliance': {
    topic: 'privacy',
    status: 'checked',
    checkedOn: '2026-11-06',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הפרטיות, התשמ"א-1981: s.11 (the notice, paraphrased in "מה החוק אומר" and the consent FAQ), s.13(א) (inspection in person, by a representative or a guardian), s.14 (correcting or deleting information that is not correct, complete, clear or up to date; no general right to erasure) and s.17ו(ב) (deletion from a direct-mail database), in the legal section, the four request cards and the FAQ',
        url: 'https://www.nevo.co.il/law_html/law00/71631.htm',
        edition: 'נוסח עדכני ליום 11.10.2026',
        readOn: '2026-11-06',
      },
      {
        authority: 'הכנסת (רשומות, ספר החוקים)',
        title: 'חוק הגנת הפרטיות (תיקון מס׳ 13), התשפ"ד-2024, ס"ח 3287: s.1 (the new terms, e.g. "בעל שליטה במאגר"), s.2 (the definition of "מידע בעל רגישות מיוחדת"), s.74(א) (in force a year after publication) and fine item 21 of the schedule on p.1481 (₪80,000 for a medium-level database, ₪320,000 for a high-level one, for not notifying a severe security incident under reg. 11(ד)(1) of the 2017 Data Security Regulations, cited through this schedule)',
        url: 'https://fs.knesset.gov.il/25/law/25_lsr_4810658.pdf',
        edition: 'ס"ח 3287, 14.08.2024',
        readOn: '2026-11-06',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'תקנות הגנת הפרטיות (תנאים לעיון במידע וסדרי הדין בערעור על סירוב לבקשת עיון), התשמ"א-1981: reg. 2(א) (inspection within 30 days), reg. 5(א) (a refusal within 21 days) and reg. 7(ב) (a refusal to correct within 30 days), in the request cards, the legal section and the inspection FAQ',
        url: 'https://www.nevo.co.il/law_html/law00/71632.htm',
        edition: 'נוסח עדכני ליום 18.09.2023',
        readOn: '2026-11-06',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'תקנות הגנת הפרטיות (העברת מידע אל מאגרי מידע שמחוץ לגבולות המדינה), התשס"א-2001: regs. 1 to 3, named with their correct title in the storage FAQ',
        url: 'https://www.nevo.co.il/law_html/law00/71639.htm',
        edition: 'נוסח עדכני ליום 18.09.2023',
        readOn: '2026-11-06',
      },
      {
        authority: 'הכנסת (רשומות, ספר החוקים)',
        title: 'חוק התקשורת (בזק ושידורים) (תיקון מס׳ 40), התשס"ח-2008, ס"ח 2153 עמ׳ 518-519: s.30א(ב) (prior written consent to an advertisement by email, SMS, fax or automatic dialling) and s.30א(ד) (a refusal notice at any time), in the direct-mail card and the request card; the page names this as the enacted text, not a consolidated version',
        url: 'https://fs.knesset.gov.il/17/law/17_lsr_299991.pdf',
        edition: 'ס"ח 2153, 01.06.2008 (נוסח החקיקה)',
        readOn: '2026-11-06',
      },
      {
        authority: 'הרשות להגנת הפרטיות',
        title: 'the authority\'s landing page, linked as the place to ask about registration and legal duties; no claim on the page rests on it (read by the 2026-11 audit; gov.il refuses scripted reads)',
        url: 'https://www.gov.il/he/departments/the_privacy_protection_authority/govil-landing-page',
        edition: 'דף הבית של הרשות',
        readOn: '2026-11-04',
      },
    ],
  },
  '/features/quote-acceptance': {
    topic: 'signature-validity',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.3א(א) (the "גורם מעצב" who relies on the other party\'s signature has to prove that party signed) and s.3א(ג) (not for a message signed with a certified signature), matching the page\'s paraphrase and its "זו חתימה אלקטרונית רגילה" line',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  '/features/send-for-signature': {
    topic: 'signature-validity',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.3(א) (admissibility, quoted), s.2(א)(2) (a signature a law requires, quoted) and s.2(ב) with the First Schedule (wills), in the legal FAQ; s.1 (Formy is not a certifying authority and issues no certified signature)',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת (רשומות, ספר החוקים)',
        title: 'חוק חתימה אלקטרונית (תיקון מס׳ 3), התשע"ח-2018, ס"ח 2696 עמ׳ 212: the s.2(א) wording the FAQ quotes',
        url: 'https://fs.knesset.gov.il/20/law/20_lsr_491449.pdf',
        edition: 'ס"ח 2696, 28.02.2018',
        readOn: '2026-11-05',
      },
    ],
  },
  '/features/sms-notifications': {
    topic: 'legal',
    status: 'pending',
    reason: 'Not yet compared with its sources under the scorecard.',
    sources: [
      {
        authority: 'הכנסת',
        title: 'Communications Law, amendment 63, Sefer HaChukim 16.8.2016',
        url: 'https://fs.knesset.gov.il/20/law/20_lsr_348674.pdf',
      },
    ],
  },
  '/guides/apartment-rental': {
    topic: 'rental',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק השכירות והשאילה, התשל"א-1971 (ss. 25ב, 25ג and the Second Schedule, 25ז, 25י, 25יב, 25טו)',
        url: 'https://www.nevo.co.il/law_html/law00/5149.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-04',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001 (ss. 2(ב), 3א and the First Schedule)',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-04',
      },
      {
        authority: 'הכנסת',
        title: 'Electronic Signature Law, Amendment 3, ספר החוקים 2696, 28.2.2018, p. 212',
        url: 'https://fs.knesset.gov.il/20/law/20_lsr_491449.pdf',
        edition: 'ספר החוקים 2696, 28.2.2018',
        readOn: '2026-11-04',
      },
      {
        authority: 'הכנסת',
        title: 'חוק הערבות, התשכ"ז-1967, as published (s. 5(ב))',
        url: 'https://fs.knesset.gov.il/6/law/6_lsr_209115.pdf',
        edition: 'ספר החוקים התשכ"ז, עמ\' 46; s. 5 not amended since',
        readOn: '2026-11-04',
      },
      {
        authority: 'עיריית תל אביב-יפו',
        title: 'חוזה שכירות מומלץ (the page says the contract is not legal advice)',
        url: 'https://www.tel-aviv.gov.il/Residents/Assets/Pages/Rent.aspx',
        readOn: '2026-11-05',
      },
    ],
  },
  '/guides/employee-onboarding': {
    topic: 'employment',
    status: 'pending',
    reason: 'Not yet compared with its sources under the scorecard. The 2026-11 audit found 1 wrong or outdated claim (verdicts.json).',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הודעה לעובד ולמועמד לעבודה (תנאי עבודה והליכי מיון וקבלה לעבודה), התשס"ב-2002',
        url: 'https://www.nevo.co.il/law_html/law00/71702.htm',
      },
      {
        authority: 'gov.il',
        title: 'צו ההרחבה לביטוח פנסיוני מקיף, ילקוט הפרסומים 6302, 27.9.2011',
        url: 'https://www.gov.il/BlobFolder/guide/labor-wage/he/workers-rights_working-conditions_pension_H096.pdf',
      },
      {
        authority: 'הכנסת',
        title: 'Amendment 13, ספר החוקים 3287, 14.8.2024, in force 14.8.2025',
        url: 'https://fs.knesset.gov.il/25/law/25_lsr_4810658.pdf',
      },
      {
        authority: 'הכנסת',
        title: 'Electronic Signature Law, Amendment 3, ספר החוקים 2696, 28.2.2018, p. 212',
        url: 'https://fs.knesset.gov.il/20/law/20_lsr_491449.pdf',
      },
    ],
  },
  // Compared on 2026-11-06 with the same two texts as the Morning page, and
  // with the Contracts Law as published, whose ss.1, 2 and 11 read the same
  // in Nevo's consolidated text of 07.01.2026 (read at 12:02 on 2026-11-06,
  // before the program's robots.txt rule; the read stands as recorded). The
  // guide's Morning facts (Quote Plus at 20 ₪ a month before VAT on Basic and
  // up, the Tax Authority connection, the price list) were re-read on Morning's
  // help center and price list the same day; they are not official sources.
  // The guide's product claims keep their check of 2026-10-17, which is
  // re-dated with its captures.
  // Compared again on 2026-11-07 (batch A8, docs/seo/decision-log/
  // 2026-11-07-helpful-content-a8-follow-ups.md). What the guide says Morning
  // does now follows Morning's own help pages, read that day by script
  // (www.greeninvoice.co.il, whose robots.txt allows all, read 2026-11-07):
  // all-documents-types (a deal invoice asks for payment; Morning and
  // accountants recommend a tax invoice-receipt once paid), change-invoice (an
  // issued document can't change; cancel it and issue a new one),
  // tax-invoice-cancel (a tax invoice is credited with a credit invoice) and
  // follow-up-invoice (a receipt from a tax invoice; a follow-up of the same
  // amount closes its source). The page lists them, with Quote Plus, the Tax
  // Authority connection and the price list, under its own heading for
  // Morning's pages, apart from the official sources; none is an official
  // source, so none is listed here. The Contracts Law's ss.8 and 9 and the
  // Electronic Signature Law's s.1 were added below.
  '/guides/quote-to-invoice': {
    topic: 'tax',
    status: 'checked',
    checkedOn: '2026-11-07',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק מס ערך מוסף, התשל"ו-1975: s.38(א1) (no input tax deduction on a tax invoice whose amount before VAT is above 5,000 ₪ and which has no number allocated by the Director), stated in the "מספר הקצאה" fact and FAQ answer',
        url: 'https://www.nevo.co.il/law_html/law00/72813.htm',
        edition: 'נוסח עדכני ליום 13.07.2026',
        readOn: '2026-11-06',
      },
      {
        authority: 'הכנסת (רשומות, ספר החוקים)',
        title: 'חוק להשגת יעדי התקציב וליישום המדיניות הכלכלית לשנת התקציב 2025 (תיקוני חקיקה), התשפ"ה-2025: s.17 (in s.38(ב)(2) of the 2023 Economic Efficiency Law, the transitional threshold becomes 10,000 ₪ until 31.5.2026, so the VAT Law\'s 5,000 ₪ applies from 1.6.2026) and s.18 (for tax invoices issued from 1.1.2026)',
        url: 'https://fs.knesset.gov.il/25/law/25_lsr_6133485.pdf',
        edition: 'ספר החוקים 3384, 27.3.2025',
        readOn: '2026-11-06',
      },
      {
        authority: 'הכנסת (רשומות, ספר החוקים)',
        title: 'חוק החוזים (חלק כללי), התשל"ג-1973: s.1 (a contract is made by offer and acceptance), s.2 (an offer shows the will to contract and is definite enough to be accepted), s.8(א) (an offer can be accepted only within the period it sets, or within a reasonable time if it sets none), s.9 (an acceptance after the offer lapsed is a new offer) and s.11 (an acceptance with an addition, limit or other change is a new offer), in the "חוק החוזים" fact and FAQ answer',
        url: 'https://fs.knesset.gov.il/7/law/7_lsr_208381.pdf',
        edition: 'פורסם ברשומות 19.4.1973 (מאגר החקיקה של הכנסת), as published; ss.1, 2 and 11 read the same in Nevo\'s consolidated text of 07.01.2026, and ss.8 and 9 in Wikisource\'s consolidated copy (its /wiki/ page, last edited 8.1.2026, read 7.11.2026), where only s.25 carries an amendment',
        readOn: '2026-11-07',
      },
      {
        authority: 'הכנסת (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.1 (an approved electronic signature is a secure electronic signature for which a certifying authority issued an approved electronic certificate), in the list of what the process doesn\'t do. The text was read on Wikisource (its /wiki/ page, last edited 30.9.2026). The page links the Knesset\'s law page for readers; its latest publication was checked in the Knesset\'s OData (KNS_IsraelLaw 2000673) on 7.11.2026',
        url: 'https://main.knesset.gov.il/Activity/Legislation/Laws/Pages/LawPrimary.aspx?lawitemid=2000673',
        edition: 'פרסום אחרון ברשומות 31.3.2026 (מאגר החקיקה של הכנסת); the text read in Wikisource\'s consolidated copy, with amendments up to ס"ח תשפ"ו 364',
        readOn: '2026-11-07',
      },
    ],
  },
  '/help/check-signed-document': {
    topic: 'signature-validity',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.1 (a certified signature is a secure signature for which a certifying authority registered in the register issued a certificate)',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  '/privacy-policy': {
    topic: 'privacy',
    status: 'pending',
    reason: 'Not yet compared with its sources under the scorecard. 1 claim still needs verification.',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הפרטיות, התשמ"א-1981',
        url: 'https://www.nevo.co.il/law_html/law00/71631.htm',
      },
    ],
  },
  '/refund-policy': {
    topic: 'legal',
    status: 'pending',
    reason: 'Not yet compared with its sources under the scorecard. The 2026-11 audit found 3 wrong or outdated claims (verdicts.json). No official source recorded yet.',
    sources: [],
  },
  '/solutions/fitness-forms': {
    topic: 'health',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'הכנסת',
        title: 'חוק מכוני כושר (רישוי ופיקוח) (תיקון מס\' 2), התשע"ה-2015, ספר החוקים 2499, 5.8.2015, p.237: s.4 as replaced (a signed health declaration in the wording the Minister sets before a gym accepts a trainee; a medical certificate after any "yes"; a parent\'s signed written consent for a minor; a new declaration every two years; the gym keeps the declarations and the certificates)',
        url: 'https://fs.knesset.gov.il/20/law/20_lsr_313646.pdf',
        edition: 'ספר החוקים 2499, 5.8.2015; s.4 unchanged by amendment 3 (ספר החוקים 2933, 18.11.2021) and amendment 4 (ספר החוקים 3329, 10.12.2024)',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת',
        title: 'חוק מכוני כושר (רישוי ופיקוח) (תיקון מס\' 4), התשפ"ה-2024, ספר החוקים 3329, 10.12.2024, p.112: s.4א (a new trainee, one who declared at registration that it is their first time at a gym, is accepted only after an instructor\'s guidance with a personal training plan and the safety rules; not for a gym in a residential building, a workplace or a hotel that is not open to the public)',
        url: 'https://fs.knesset.gov.il/25/law/25_lsr_5256267.pdf',
        edition: 'ספר החוקים 3329, 10.12.2024',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת',
        title: 'חוק מכוני כושר (רישוי ופיקוח), התשנ"ד-1994, ספר החוקים 1457, 24.3.1994, p.110: s.1, the definition of "מכון כושר"',
        url: 'https://fs.knesset.gov.il/13/law/13_lsr_210975.PDF',
        edition: 'ספר החוקים 1457, 24.3.1994; the definition unchanged by amendments 1 to 4',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת',
        title: 'תקנות מכוני כושר (רישוי ופיקוח) (הצהרת בריאות ותעודה רפואית), התשע"ו-2015, קובץ התקנות 7568, 4.11.2015, pp.140-141: reg 2 and the first schedule (name, ID number and age, 8 questions, the signed declaration), reg 3 (a medical certificate no older than 3 months), reg 4 (documents kept 2 years from signing), reg 5 and the second schedule (the parent\'s consent). The Knesset record identifies the publication; no official host carries the text, which was read from a scan of the official print (olaw.org.il), linked on the page as such',
        url: 'https://knesset.gov.il/Odata/ParliamentInfo.svc/KNS_Law(2152395)',
        edition: 'קובץ התקנות 7568, 4.11.2015, no amendments recorded',
        readOn: '2026-11-05',
      },
    ],
  },
  // Compared on 2026-11-06. The page states the Form 101 rule once, in its FAQ,
  // with both sources linked. Its plan gates (uploads from Lite, team invites
  // from Basic, unlimited unsigned forms and responses, 30 fields on Free) were
  // read the same day in production's /api/content/feature-flags. Registering
  // as the client's representative at the Tax Authority is a separate step the
  // page names without a link: no Tax Authority page on it could be read by
  // script (the gov.il search is behind a bot challenge).
  // Compared again on 2026-11-07 (batch A8, docs/seo/decision-log/
  // 2026-11-07-helpful-content-a8-follow-ups.md): the page now says what a
  // certified electronic signature is, in s.1's terms, with the law linked on
  // the Knesset's site, and links the post that compares the signature types.
  '/solutions/forms-for-accountants': {
    topic: 'tax',
    status: 'checked',
    checkedOn: '2026-11-07',
    checkedBy: 'agent',
    sources: [
      {
        authority: TAX_AUTHORITY,
        title: 'כללים והוראות להפקת טופס 101 אלקטרוני לשנת 2026 (2026-000058, 12 January 2026): section א (an employer who wants to be covered by the rules for an electronic Form 101 uses a system the Tax Authority approved), section ב.1 (an employer may develop its own system and apply for approval four months before the end of the previous tax year) and section ג (the 30 software houses approved to market such a system for 2026; Formy and CodePal are not among them)',
        url: 'https://www.gov.il/BlobFolder/service/itc-application-for-electronic-101/he/IncomeTax_employers-info-120126-1.pdf',
        edition: '12.1.2026, for 2026',
        readOn: '2026-11-06',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'אישור מערכת להפקת טופס 101 (כרטיס עובד) אלקטרוני: who applies (a software house or an employer developing its own system), and that an employer using a system it did not develop must use an approved one and need not notify; its files list the 2026 rules',
        url: 'https://www.gov.il/he/service/itc-application-for-electronic-101',
        edition: 'עודכן 13.01.2026',
        readOn: '2026-11-06',
      },
      {
        authority: 'הכנסת (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.1, "חתימה אלקטרונית מאושרת" is a secure electronic signature for which a certifying authority issued an approved electronic certificate on the signature-verification device that identifies it. The text was read on Wikisource (its /wiki/ page, last edited 30.9.2026). The page links the Knesset\'s law page for readers; its latest publication was checked in the Knesset\'s OData (KNS_IsraelLaw 2000673) on 7.11.2026',
        url: 'https://main.knesset.gov.il/Activity/Legislation/Laws/Pages/LawPrimary.aspx?lawitemid=2000673',
        edition: 'פרסום אחרון ברשומות 31.3.2026 (מאגר החקיקה של הכנסת); the text read in Wikisource\'s consolidated copy, with amendments up to ס"ח תשפ"ו 364',
        readOn: '2026-11-07',
      },
    ],
  },
  // Compared on 2026-11-06 with directives 0382 and 0470, read on the
  // Education Ministry's site that day and linked from the page's health and
  // photo section. The audit's wrong claim (a shared link shows who has not
  // answered) rests on code, not a source: only a bulk send (plans.php, from
  // Lite) keeps a status per recipient (BulkSendRecipient) and can remind.
  '/solutions/forms-for-schools': {
    topic: 'privacy',
    status: 'checked',
    checkedOn: '2026-11-06',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'משרד החינוך',
        title: 'חוזר מנכ"ל, הוראת קבע 0382: הצהרת בריאות שנתית והנחיות להיעדרויות תלמידים ממוסד החינוך מטעמים רפואיים, sections 2.2.1, 2.2.2 and 3 (a school takes the declaration online or on the ministry\'s manual form, a kindergarten on the ministry\'s current form; "אין לדרוש מההורים כל הצהרה נוספת או כל מסמך רפואי אחר מלבד הצהרת הבריאות"; a doctor\'s official, signed document for a chronic condition)',
        url: 'https://apps.education.gov.il/Mankal/Horaa.aspx?siduri=482',
        edition: 'הוראת קבע 0382 (החלפה), published and in force 29.12.2022',
        readOn: '2026-11-06',
      },
      {
        authority: 'משרד החינוך',
        title: 'חוזר מנכ"ל, הוראת קבע 0470: אקלים חינוכי מיטבי והתמודדות מוסדות חינוך עם אירועי אלימות וסיכון: photography during educational activity follows the guidelines with the staff\'s consent, and "במקרה שבו יכלול הצילום תלמידים - יש לקבל הסכמת הורים מאושרת בכתב"',
        url: 'https://apps.education.gov.il/Mankal/Horaa.aspx?siduri=588',
        edition: 'הוראת קבע 0470 (החלפה), published and in force 2.2.2026',
        readOn: '2026-11-06',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.1 ("חתימה אלקטרונית מאושרת" is a secure electronic signature for which a "גורם מאשר" issued a "תעודה אלקטרונית מאושרת", quoted), for the FAQ on the level of a parent\'s signature',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-06',
      },
    ],
  },
  // Compared on 2026-11-05 with the Brokers Law, its written-order regulations
  // and its ethics regulations, read on Nevo that day, and with the Electronic
  // Signature Law as read on 2026-11-04 for /guides/apartment-rental. Nevo's
  // text of the ethics regulations carries no publication line, so only its
  // edition is recorded. The page names Zapier only as a connection step
  // (Webhooks by Zapier) and leaves the reader to check their own Zapier plan;
  // it states nothing about Zapier's plans, so no Zapier source belongs here.
  '/solutions/real-estate-forms': {
    topic: 'legal',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק המתווכים במקרקעין, התשנ"ו-1996 (ss. 9, 10, 12 and 14)',
        url: 'https://www.nevo.co.il/law_html/law00/72991.htm',
        edition: 'נוסח עדכני ליום 01.01.2025',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'תקנות המתווכים במקרקעין (פרטי הזמנה בכתב), התשנ"ז-1997 (reg. 1)',
        url: 'https://www.nevo.co.il/law_html/law00/72992.htm',
        edition: 'נוסח עדכני ליום 18.09.2023',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'תקנות המתווכים במקרקעין (אתיקה וחובות מקצועיות), התשפ"ד-2024 (regs. 6, 7(ד), 8 and 23(א))',
        url: 'https://www.nevo.co.il/law_html/law00/229640.htm',
        edition: 'נוסח עדכני ליום 09.03.2025',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001 (ss. 1, 2(א), 3א and the First Schedule)',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-04',
      },
      // Added on 2026-11-05 by workstream S with the sale and lease
      // paragraph of "מה Formy לא מחליף בעסקת נדל״ן", which the
      // /blog/digital-signature-real-estate merge brought here.
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק המקרקעין, התשכ"ט-1969 (ss. 7, 8 and 79)',
        url: 'https://www.nevo.co.il/law_html/law00/72897.htm',
        edition: 'נוסח עדכני ליום 08.07.2024',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק השכירות והשאילה, התשל"א-1971 (ss. 25ב and 25טו)',
        url: 'https://www.nevo.co.il/law_html/law00/5149.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  // Compared on 2026-11-06, when the alumni contact update and the alumni
  // event registration merged into this page and brought the privacy notice
  // their records asked for.
  '/templates/alumni-reunion-rsvp-and-information-form-template': {
    topic: 'privacy',
    status: 'checked',
    checkedOn: '2026-11-06',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הפרטיות, התשמ"א-1981: s.11 as amended, the notice to a person asked for personal data (a legal duty or consent and the result of not consenting, the purpose, the controller\'s name and contact details, the recipients and the purpose of passing the data on, and the rights of access and correction)',
        url: 'https://www.nevo.co.il/law_html/law00/71631.htm',
        edition: 'נוסח עדכני ליום 11.10.2026',
        readOn: '2026-11-06',
      },
      {
        authority: 'הכנסת',
        title: 'חוק הגנת הפרטיות (תיקון מס\' 13), התשפ"ד-2024: s.8 amends s.11 (adds "ומהי תוצאת אי־ההסכמה", (2א) and (4))',
        url: 'https://fs.knesset.gov.il/25/law/25_lsr_4810658.pdf',
        edition: 'ספר החוקים 3287, 14.8.2024, in force 14.8.2025',
        readOn: '2026-11-06',
      },
    ],
  },
  // Compared on 2026-11-05. gov.il answers scripted reads of its /he/service/
  // pages with a Cloudflare challenge or block, and their text is not in
  // gov.il's content API, which served every /he/pages/ source below. The
  // three /he/service/ pages were read in a browser the same day: the
  // program lead read ownership-vehicles-transfer and pawn_perusal, and
  // workstream B read those two again, with blocking-transfer-of-ownership
  // and the pledge fee table, in the app's browser canvas
  // (docs/seo/decision-log/2026-11-05-helpful-content-work-log-and-employment.md).
  '/templates/car-sale-agreement-form-template': {
    topic: 'sale-agreement',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'gov.il',
        title: 'משרד התחבורה: רישום שינוי בעלות ברכב (three routes; the online route\'s conditions and its 60 minutes from the seller\'s request to the fee; the documents for the post office and the licensing office; the cases only a licensing office handles; the disability tag fee difference; liens and pledges shown in the personal area)',
        url: 'https://www.gov.il/he/service/ownership-vehicles-transfer',
        edition: 'עודכן 26.10.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'gov.il',
        title: 'משרד התחבורה: חסימת העברת בעלות בדואר, press release (the block stops a post office transfer until the owner lifts it, not the online one)',
        url: 'https://www.gov.il/he/pages/news-0508-2',
        edition: 'פורסם 05.08.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'gov.il',
        title: 'משרד התחבורה: חסימה והסרת חסימה להעברת בעלות על רכב בדואר באמצעות האזור האישי (it blocks a transfer at a post office, not the online one, and can be removed at any time)',
        url: 'https://www.gov.il/he/service/blocking-transfer-of-ownership',
        edition: 'עודכן 26.10.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'gov.il',
        title: 'טבלאות אגרות רישוי, פרק 3 (ownership transfer, motor vehicle: 257 NIS by post, 235 NIS in the personal area, from 1 April 2026)',
        url: 'https://www.gov.il/he/pages/drivers-car-license-fee-boards?chapterIndex=3',
        edition: 'עודכן 04.11.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'gov.il',
        title: 'משטרת ישראל: דוחות תנועה, שאלות נפוצות (moving a ticket to the buyer within 90 days, the affidavit and a copy of the memo)',
        url: 'https://www.gov.il/he/pages/police_traffic_department_reports_faq',
        edition: 'עודכן 09.09.2024',
        readOn: '2026-11-05',
      },
      {
        authority: 'gov.il',
        title: 'רשות התאגידים: עיון בשעבודים ומשכונות (a pledge search by licence number, its fee paid during the online search, the result within about an hour)',
        url: 'https://www.gov.il/he/service/pawn_perusal',
        edition: 'עודכן 22.07.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'gov.il',
        title: 'רשות התאגידים: תעריפי אגרות יחידת המשכונות 2026 (an online pledge report: 12 NIS)',
        url: 'https://www.gov.il/he/pages/271220221',
        edition: 'עודכן 11.12.2025',
        readOn: '2026-11-05',
      },
      {
        authority: 'gov.il',
        title: 'משרד התחבורה: מידע על רכבים לפי מספר רישוי (previous owners, ownership type, mileage)',
        url: 'https://www.gov.il/he/pages/private_vehicle_hoard',
        edition: 'עודכן 02.11.2025',
        readOn: '2026-11-05',
      },
      {
        authority: 'gov.il',
        title: 'data.gov.il: היסטוריית כלי רכב פרטיים (the mileage field is kilometer_test_aharon, the reading at the last annual test)',
        url: 'https://data.gov.il/dataset/shinui_mivne',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'מדריך חוק לצמצום השימוש במזומן, פרק 6 (a private car sale: no cash limit up to 50,000 NIS, above it 10% or 50,000 NIS, whichever is lower; a cheque over 5,000 NIS names the payee)',
        url: 'https://www.gov.il/he/pages/law-guide-to-reducing-cash-use?chapterIndex=6',
        edition: 'עודכן 01.01.2025',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'פקודת התעבורה [נוסח חדש] (s. 27ב(א))',
        url: 'https://www.nevo.co.il/law_html/law01/p230_001.htm',
        edition: 'amendments listed to no. 140, 28.07.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק החוזים (חלק כללי), התשל"ג-1973 (ss. 2 and 23)',
        url: 'https://www.nevo.co.il/law_html/law00/71888.htm',
        edition: 'נוסח עדכני ליום 07.01.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק המכר, התשכ"ח-1968 (ss. 16, 18(א) and 33)',
        url: 'https://www.nevo.co.il/law_html/law00/72489.htm',
        edition: 'נוסח עדכני ליום 01.01.2025',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק מכירת רכב משומש (זכאות למידע וגילוי נאות), התשס"ח-2008 (s. 4(א): a dealer\'s written contract and separate disclosure form)',
        url: 'https://www.nevo.co.il/law_html/law00/4072.htm',
        edition: 'נוסח עדכני ליום 02.11.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001 (s. 3(א))',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  '/templates/childcare-health-and-allergy-form-template': {
    topic: 'health',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'משרד החינוך',
        title: 'הוראת קבע 0382, הצהרת בריאות שנתית: before each school year the kindergarten head makes sure every parent filled in the health declaration; "אין לדרוש מההורים כל הצהרה נוספת או כל מסמך רפואי אחר מלבד הצהרת הבריאות"; parents of a child with a chronic condition hand over the doctor\'s instructions in an official, signed document',
        url: 'https://apps.education.gov.il/Mankal/Horaa.aspx?siduri=482',
        edition: 'הוראת קבע 0382 (החלפה), published and in force 29.12.2022',
        readOn: '2026-11-05',
      },
      {
        authority: 'משרד החינוך',
        title: 'הוראת קבע 0042, food allergies in schools, kindergartens and afternoon programmes: s.4.1 parents sign the health declaration every year with the treating allergist\'s document; s.4.2 they deposit an unexpired injector',
        url: 'https://apps.education.gov.il/Mankal/Horaa.aspx?siduri=51',
        edition: 'הוראת קבע 0042 (החלפה), published and in force 21.11.2017',
        readOn: '2026-11-05',
      },
      {
        authority: 'משרד החינוך',
        title: 'נוהל רישוי מעונות יום לפעוטות: item 8 of the daycare file, a printed protected-environment document listing the toddlers with a food allergy, and suitable signage',
        url: 'https://meyda.education.gov.il/files/MinhalRishuyBakaraAchifa/rishoy/daycare/daycare-kicensing-proc.pdf',
        edition: 'July 2023 (תמוז תשפ"ג)',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הפרטיות, התשמ"א-1981: s.3, "מידע בעל רגישות מיוחדת" includes personal data on a person\'s health; s.11 as amended, the notice (a legal duty or consent and the result of not consenting, the purpose, the controller\'s name and contact details, the recipients and the rights of access and correction)',
        url: 'https://www.nevo.co.il/law_html/law00/71631.htm',
        edition: 'נוסח עדכני ליום 11.10.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת',
        title: 'חוק הגנת הפרטיות (תיקון מס\' 13), התשפ"ד-2024: personal data on a person\'s health is "מידע בעל רגישות מיוחדת"; s.11 as amended, the notice (a legal duty or consent and the result of not consenting, the purpose, the controller and how to reach them, the recipients, the rights of access and correction)',
        url: 'https://fs.knesset.gov.il/25/law/25_lsr_4810658.pdf',
        edition: 'ספר החוקים 3287, 14.8.2024, in force 14.8.2025',
        readOn: '2026-11-05',
      },
    ],
  },
  '/templates/childcare-photo-consent-form-template': {
    topic: 'privacy',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'משרד החינוך',
        title: 'הוראת קבע 0470, אקלים חינוכי מיטבי: photography during educational activity follows the guidelines with the educational staff\'s consent, and "במקרה שבו יכלול הצילום תלמידים - יש לקבל הסכמת הורים מאושרת בכתב, ובתנאי שהצילום לא יפגע בכבודו של המצולם ובפרטיותו"',
        url: 'https://apps.education.gov.il/Mankal/Horaa.aspx?siduri=588',
        edition: 'הוראת קבע 0470 (החלפה), published and in force 2.2.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הפרטיות, התשמ"א-1981: s.11 as amended, the notice (a legal duty or consent and the result of not consenting, the purpose, the controller\'s name and contact details, the recipients and the rights of access and correction); a retention period is not among its items',
        url: 'https://www.nevo.co.il/law_html/law00/71631.htm',
        edition: 'נוסח עדכני ליום 11.10.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת',
        title: 'חוק הגנת הפרטיות (תיקון מס\' 13), התשפ"ד-2024: s.8 amends s.11 (adds "ומהי תוצאת אי־ההסכמה", (2א) and (4))',
        url: 'https://fs.knesset.gov.il/25/law/25_lsr_4810658.pdf',
        edition: 'ספר החוקים 3287, 14.8.2024, in force 14.8.2025',
        readOn: '2026-11-05',
      },
    ],
  },
  // The ages come from the Knesset's print of the amendment that wrote them
  // into s.3(א); where and when parents register comes from the ministry's
  // notice for the year, which the page labels as an example of one year.
  '/templates/childcare-registration-form-template': {
    topic: 'privacy',
    status: 'checked',
    checkedOn: '2026-11-06',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'הכנסת',
        title: 'חוק לימוד חובה (תיקון מס\' 35), התשע"ו-2016: s.1 puts "בגיל 3 עד 5" in s.3(א) of the law, the parents\' duty to register the child',
        url: 'https://fs.knesset.gov.il/20/law/20_lsr_348523.pdf',
        edition: 'ספר החוקים 2573, 11.8.2016',
        readOn: '2026-11-06',
      },
      {
        authority: 'משרד החינוך',
        title: 'הודעה 0362, registration for 5787: 1.1 (19.1.2026 to 8.2.2026), 1.2 (the local education authority sets the days), 3.2 (ages 3, 4 and 5 under the Compulsory Education Law)',
        url: 'https://apps.education.gov.il/Mankal/Hodaa.aspx?siduri=361',
        edition: 'published 1.1.2026',
        readOn: '2026-11-06',
      },
      {
        authority: 'משרד החינוך',
        title: 'נוהל רישוי מעונות יום לפעוטות: the daycare file holds the toddlers\' names, ID numbers, birth dates and group and the parents\' names and contact details, and is kept for 7 years',
        url: 'https://meyda.education.gov.il/files/MinhalRishuyBakaraAchifa/rishoy/daycare/daycare-kicensing-proc.pdf',
        edition: 'July 2023 (תמוז תשפ"ג)',
        readOn: '2026-11-06',
      },
      {
        authority: 'משרד החינוך',
        title: 'הוראת קבע 0042, food allergies: 4.1, parents report a food allergy when they register for the afternoon programme (צהרון)',
        url: 'https://apps.education.gov.il/Mankal/Horaa.aspx?siduri=51',
        edition: 'החלפה, published and in force 21.11.2017',
        readOn: '2026-11-06',
      },
      {
        authority: 'משרד החינוך',
        title: 'הוראת קבע 0382, the annual health declaration: 2.2.2, a kindergarten asks for no declaration or medical document beyond it, and a chronic condition comes with the doctor\'s signed document',
        url: 'https://apps.education.gov.il/Mankal/Horaa.aspx?siduri=482',
        edition: 'החלפה, published and in force 29.12.2022',
        readOn: '2026-11-06',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הפרטיות, התשמ"א-1981: s.11, the notice to a person asked for information (a legal duty or consent and the result of not consenting, the purpose, the controller\'s name and contact details, the recipients and the rights of access and correction)',
        url: 'https://www.nevo.co.il/law_html/law00/71631.htm',
        edition: 'נוסח עדכני ליום 11.10.2026',
        readOn: '2026-11-06',
      },
      {
        authority: 'הכנסת',
        title: 'חוק הגנת הפרטיות (תיקון מס\' 13), התשפ"ד-2024: s.8 amends s.11 (adds "ומהי תוצאת אי־ההסכמה", (2א) and (4))',
        url: 'https://fs.knesset.gov.il/25/law/25_lsr_4810658.pdf',
        edition: 'ספר החוקים 3287, 14.8.2024, in force 14.8.2025',
        readOn: '2026-11-06',
      },
    ],
  },
  '/templates/committee-election-protocol-form-template': {
    topic: 'legal',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק המקרקעין, התשכ"ט-1969 (ss. 64-73, 77א-77ג; the standard bylaws in the Schedule, ss. 1, 5-16)',
        url: 'https://www.nevo.co.il/law_html/law00/72897.htm',
        edition: 'נוסח עדכני ליום 08.07.2024',
        readOn: '2026-11-05',
      },
    ],
  },
  // The definition of "עיסוק בפסיכולוגיה" is the 1977 text: the two
  // amendments that touched s.1 since (תשס"ה, תשפ"ה) added and deleted other
  // definitions, as their own prints show.
  '/templates/disc-survey-form-template': {
    topic: 'privacy',
    status: 'checked',
    checkedOn: '2026-11-06',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הפרטיות, התשמ"א-1981: s.3, "מידע בעל רגישות מיוחדת" item (8), a personality assessment made "באמצעי שמיועד לביצוע הערכה של מאפייני אישיות מהותיים, ובכלל זה קווי אופי"; s.11, the notice; ss.13 and 14, access and correction',
        url: 'https://www.nevo.co.il/law_html/law00/71631.htm',
        edition: 'נוסח עדכני ליום 11.10.2026',
        readOn: '2026-11-06',
      },
      {
        authority: 'הכנסת',
        title: 'חוק הגנת הפרטיות (תיקון מס\' 13), התשפ"ד-2024: s.2 writes the s.3 definitions, item (8) among them; s.8 amends s.11',
        url: 'https://fs.knesset.gov.il/25/law/25_lsr_4810658.pdf',
        edition: 'ספר החוקים 3287, 14.8.2024, in force 14.8.2025',
        readOn: '2026-11-06',
      },
      {
        authority: 'הכנסת',
        title: 'חוק הפסיכולוגים, התשל"ז-1977: s.1, "עיסוק בפסיכולוגיה", professional diagnosis and assessment in the mental, intellectual and behavioural field',
        url: 'https://fs.knesset.gov.il/8/law/8_lsr_211851.pdf',
        edition: 'ספר החוקים התשל"ז, p.158; s.1 amended in תשס"ה (16_lsr_299897) and תשפ"ה (25_lsr_6192697), neither touching this definition',
        readOn: '2026-11-06',
      },
      {
        authority: 'הרשות להגנת הפרטיות',
        title: 'מדריך מקצועי: תיקון מס\' 13 לחוק הגנת הפרטיות (background on the page; it backs no sentence of its own). Read through gov.il\'s content API, since gov.il refuses scripted page reads',
        url: 'https://www.gov.il/he/pages/guide_tikon13_professional',
        edition: 'פורסם 14.8.2025, עודכן 21.8.2025',
        readOn: '2026-11-06',
      },
    ],
  },
  // Compared on 2026-11-06, when the alumni donation, fundraising campaign,
  // matching gift and sponsorship forms merged into this page. It now states
  // who gets the section 46 credit and at what rate for an individual, and
  // says the receipt's contents are for the Tax Authority to confirm.
  '/templates/donation-form-template': {
    topic: 'tax',
    status: 'checked',
    checkedOn: '2026-11-06',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'פקודת מס הכנסה [נוסח חדש]: s.46(א) (a donation in a tax year above the indexed threshold to a קרן לאומית, or to a public institution under s.9(2) that the Minister of Finance named for this purpose with the Knesset Finance Committee\'s approval, earns a credit of 35% for an individual and of the s.126(א) rate for a body of persons, up to 30% of taxable income or 9,000,000 ₪, whichever is lower, with the excess carried over three tax years). The section does not set what the donation receipt contains',
        url: 'https://www.nevo.co.il/law_html/law01/255_001.htm',
        edition: 'נוסח עדכני ליום 27.09.2026',
        readOn: '2026-11-06',
      },
    ],
  },
  '/templates/employee-onboarding-form-template': {
    topic: 'employment',
    status: 'pending',
    reason: 'Not yet compared with official texts. On 2026-11-21 the page\'s legal lines were compared with Wikisource\'s consolidated copies, which are unofficial, and every line matched: חוק הודעה לעובד ולמועמד לעבודה ss.1 and 2(ד) (revision 2963887), חוק עבודת הנוער ss.9, 11(א), 16א and 24 (revision 2963240), חוק הגנת השכר s.6(א) (revision 2966245), חוק הפיקוח על שירותים פיננסיים (קופות גמל) s.20(א) (revision 3027431) and חוק הגנת הפרטיות s.11 (revision 3088217). The official texts still await a person\'s read.',
    sources: [
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 101: דף השירות',
        url: 'https://www.gov.il/he/service/itc101',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הפרטיות, התשמ"א-1981: s.11 (the notice to a person asked for personal data). A link for readers; the text was read on Wikisource (revision 3088217, 21.11), not on Nevo',
        url: 'https://www.nevo.co.il/law_html/law00/71631.htm',
      },
    ],
  },

  '/templates/employee-performance-appraisal-form-template': {
    topic: 'employment',
    status: 'pending',
    reason: 'Not yet compared with its sources under the scorecard.',
    sources: [
      {
        authority: 'gov.il',
        title: 'פרטיות בעבודה',
        url: 'https://www.gov.il/he/departments/topics/privacy_at_work/govil-landing-page',
      },
    ],
  },
  // Every legal figure on the page links one of these, with the date read.
  // The extension orders are read from the scans gov.il publishes: the 2016
  // order as signed on 23.05.2016, the 2011 order as published in ילקוט
  // הפרסומים 6302.
  '/templates/employment-agreement-form-template': {
    topic: 'employment',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הודעה לעובד ולמועמד לעבודה (תנאי עבודה והליכי מיון וקבלה לעבודה), התשס"ב-2002 (ss. 1, 2, 3, 5(ב), 5א)',
        url: 'https://www.nevo.co.il/law_html/law00/71702.htm',
        edition: 'נוסח עדכני ליום 18.09.2023',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת השכר, התשי"ח-1958 (ss. 1, 9, 17, 24)',
        url: 'https://www.nevo.co.il/law_html/law01/090_001.htm',
        edition: 'נוסח עדכני ליום 07.11.2025',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק שעות עבודה ומנוחה, התשי"א-1951 (s. 16)',
        url: 'https://www.nevo.co.il/law_html/law01/P225_001.htm',
        edition: 'נוסח עדכני ליום 18.09.2023',
        readOn: '2026-11-05',
      },
      {
        authority: 'gov.il',
        title: 'צו הרחבה בדבר הגדלת ההפרשות לביטוח פנסיוני במשק (ss. 3, 4: the rates from 1.1.2017)',
        url: 'https://www.gov.il/BlobFolder/dynamiccollectorresultitem/extention-order-pension-insurance-2016/he/extention-order-pension-insurance-2016.pdf',
        edition: 'נחתם 23.05.2016',
        readOn: '2026-11-05',
      },
      {
        authority: 'gov.il',
        title: 'צו הרחבה (נוסח משולב) לפנסיה חובה (s. 6(ה): the waiting period)',
        url: 'https://www.gov.il/BlobFolder/guide/labor-wage/he/workers-rights_working-conditions_pension_H096.pdf',
        edition: 'ילקוט הפרסומים 6302, 27.09.2011',
        readOn: '2026-11-05',
      },
    ],
  },
  // 2026-11-12, lane F (official forms; batch W-letters). The page's one rule,
  // s.8 of the Notice Law, was compared in Wikisource's consolidated text,
  // which is unofficial. The page links that section with the date it was
  // read, and says once that the text is not the official one. The four
  // National Insurance sources (two pages and two PDFs) were read that day.
  // The Knesset source is the law's entry in the national legislation
  // database, the link the law's Wikisource page prints in its title box.
  // The page links it in the same note, link only. Nobody has opened it, so
  // it has no readOn until a person reads s.8 there.
  '/templates/employment-confirmation-letter-template': {
    topic: 'employment',
    status: 'pending',
    reason: 'On 2026-11-12 the page\'s rule on the confirmation at the end of employment (#employment-confirmation-active-vs-former, FAQ 2 and the quick fact "בסיום העבודה") was compared with s.8(א) and (ב) of the Notice Law (חוק הודעה מוקדמת לפיטורים ולהתפטרות) in Wikisource\'s consolidated text, revision oldid=2967527, which is unofficial. The National Insurance statements were compared that day with the four sources below: the claim page, the claim form (בל/1500), form בל/1514 and the forms page. The official text of s.8 still awaits a person\'s read.',
    sources: [
      {
        authority: 'הכנסת (מאגר החקיקה)',
        title: 'חוק הודעה מוקדמת לפיטורים ולהתפטרות, התשס"א-2001: s.8(א) (at the end of work, a written confirmation of the start and the end of the employment relationship) and s.8(ב) (a fine if it is not given within 14 days of the last working day, or 7 days of the employee\'s written demand, whichever is earlier). The law\'s entry in the national legislation database, as its Wikisource page links it; not yet read',
        url: 'https://main.knesset.gov.il/apps/legislation/main/laws/2000283',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'איך מגישים תביעה? - אבטלה: check that the employer transmitted form 100 (the wage data), otherwise attach the employer\'s confirmation of the period of employment and the wages; also, listed with no condition, the employer\'s confirmation of the reason and the date work stopped, signed and stamped',
        url: 'https://www.btl.gov.il/benefits/Unemployment/Pages/submit.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'תביעה לדמי אבטלה, בל/1500 (PDF): the employer\'s confirmation of the period of employment and the wages is pages 5 and 6 of the form or a separate form, בל/1514; a letter on stopping work only when the employer did not transmit form 100 and cannot',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/Documents/t1500.pdf',
        edition: 'בל/1500 (05.2026)',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'אישור המעסיק על תקופת ההעסקה ועל השכר, בל/1514 (PDF): the reason work stopped, the vacation days left, and the work and wages in at least 12 of the 18 months before work stopped, including the last month',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/Documents/t1514.pdf',
        edition: 'בל/1514 (11.2017)',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'אבטלה - טפסים: the בל/1514 card (when the form is downloaded from the site, page 1 is not needed)',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/unemployment_forms/Pages/default.aspx',
        readOn: '2026-11-12',
      },
    ],
  },
  // Compared on 2026-11-06. The audit asked for Wikisource links; the page
  // cites the same sections on Nevo, which this registry accepts as official.
  '/templates/employment-reference-check-form-template': {
    topic: 'privacy',
    status: 'checked',
    checkedOn: '2026-11-06',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הפרטיות, התשמ"א-1981: s.11, the notice owed to a person asked for personal data (voluntary or required and the result of refusing, purpose, controller and contact, recipients, the ss.13 and 14 rights); ss.13 and 14, access and correction',
        url: 'https://www.nevo.co.il/law_html/law00/71631.htm',
        edition: 'נוסח עדכני ליום 11.10.2026',
        readOn: '2026-11-06',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק שוויון ההזדמנויות בעבודה, התשמ"ח-1988: s.2(א), the grounds on which an employer may not discriminate between job seekers in hiring; s.2(ג), the exception the nature of the job requires',
        url: 'https://www.nevo.co.il/law_html/law00/5016.htm',
        edition: 'נוסח עדכני ליום 13.7.2026',
        readOn: '2026-11-06',
      },
    ],
  },
  // Compared on 2026-11-05 with the Director-General's circulars on trips,
  // water activities and camps, and with the two laws the page cites. The
  // gov.il trips policy it used to link now opens an empty page.
  '/templates/field-trip-permission-slip-form-template': {
    topic: 'signature-validity',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'משרד החינוך (חוזרי המנכ"ל)',
        title: 'הוראת קבע 0339, טיולים ופעילויות חוץ־בית ספריות: ss.3.11.1-3.11.6 (the start-of-year approval with a signed health declaration, a signed approval before every trip, objections, separated parents), 3.16.1 (the trip file kept in Ministry-approved pedagogical software until the child is 25), 4.3.2(ד) and 4.3.3 (private car; a handwritten parent signature for public transport) and annex ח (the approval form, which may be sent through the school\'s pedagogical software)',
        url: 'https://apps.education.gov.il/Mankal/Horaa.aspx?siduri=450',
        edition: 'published 8.9.2022, in force from 8.9.2022',
        readOn: '2026-11-05',
      },
      {
        authority: 'משרד החינוך (חוזרי המנכ"ל)',
        title: 'הוראת קבע 0490, פעילויות חוץ־בית־ספריות ופעילויות מים: s.2(ד)-(ה) of the general part (a signed health approval and consent; for a pool or the sea, the parents confirm the child can swim) and s.2.6.1 of part ג (without that confirmation the child is treated as unable to swim)',
        url: 'https://apps.education.gov.il/Mankal/Horaa.aspx?siduri=614',
        edition: 'published 5.10.2026, in force from 5.10.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'משרד החינוך (חוזרי המנכ"ל)',
        title: 'הוראת קבע 0186, בטיחות, בריאות ותברואה בקייטנה: s.5.1 (each camper hands in a health declaration the parents signed, kept by the camp manager or the safety coordinator and shared only inside the camp) and annex ה (the declaration, with a can-swim box)',
        url: 'https://apps.education.gov.il/Mankal/Horaa.aspx?siduri=202',
        edition: 'published 7.5.2014, in force from 7.5.2014',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.2(א) (a signature an enactment requires; a non-certified signature meets it only where the purposes of the requirement are met at a sufficient level of certainty)',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הפרטיות, התשמ"א-1981: s.3 ("מידע בעל רגישות מיוחדת" includes health information) and s.11 (the notice that goes with a request for personal information)',
        url: 'https://www.nevo.co.il/law_html/law00/71631.htm',
        edition: 'נוסח עדכני ליום 11.10.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  // Compared on 2026-11-05 with the gov.il service, criteria and range pages
  // (read through the gov.il content API, which gives each page's update
  // date), the 2021 declaration PDF and the training regulations as
  // published. The Ministry of Health site refused scripted reads on
  // 2026-11-05, so the page cites its page at the audit's reading of
  // 2026-11-04. It answered on 2026-11-06, and its list of decisions still
  // says what the page quotes: fitness for three years, one year when a
  // balanced medical problem is under treatment and follow-up, documents
  // valid up to a year from the examination, and an appeal.
  '/templates/firearms-health-declaration-form-template': {
    topic: 'health',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'האגף לרישוי כלי ירייה, המשרד לביטחון לאומי',
        title: 'בקשת רישיון לכלי ירייה פרטי: the health declaration "חתומה על ידי רופא משפחה" among the documents to attach (the PDF behind the download button), the range visit "עם אישור התשלום, העתק הצהרת הבריאות והאישור המותנה" and the 4.5-hour regular training',
        url: 'https://www.gov.il/he/service/issue_firearms_license_to_a_private_individual',
        edition: 'updated 25.02.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'האגף לרישוי כלי ירייה, המשרד לביטחון לאומי',
        title: 'הצהרת בריאות, 2021 edition, still the file attached to the service page: who signs it (the family doctor or another doctor who reviewed the medical file, on one of three bases), the ethics committee decision of 7.2.2017 it quotes, 14 questions for the applicant and 10 for the doctor, the waiver of medical confidentiality, the 7-day duty to report a change, and where the signed declaration goes (the range manager or the licensing officer)',
        url: 'https://www.gov.il/BlobFolder/service/issue_firearms_license_to_a_private_individual/he/services_health-declaration-2021.pdf',
        edition: '2021 edition',
        readOn: '2026-11-05',
      },
      {
        authority: 'האגף לרישוי כלי ירייה, המשרד לביטחון לאומי',
        title: 'תבחינים למתן רישיון להחזקת כלי ירייה פרטי: a declaration of medical fitness signed by the applicant and a doctor, signed again at every renewal (the old policies/firearm_licensing_criteria page now redirects here)',
        url: 'https://www.gov.il/he/pages/criteria_for',
        edition: 'updated 30.06.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'האגף לרישוי כלי ירייה, המשרד לביטחון לאומי',
        title: 'מטווחי קליעה מורשים, the list of licensed ranges (the old firearm_firing_range page now redirects here)',
        url: 'https://www.gov.il/he/pages/firearm_firing_range_2025',
        edition: 'updated 08.09.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'האגף לרישוי כלי ירייה, המשרד לביטחון לאומי',
        title: 'הכשרת ריענון תקופתית: the refresher in the licence\'s second year, the "הצהרה בריאותית של מחזיק הרישיון" shown to the range manager (attached to the page) and an updated health declaration after a change',
        url: 'https://www.gov.il/he/service/refresher-training',
        edition: 'updated 21.03.2024',
        readOn: '2026-11-05',
      },
      {
        authority: 'האגף לרישוי כלי ירייה, המשרד לביטחון לאומי',
        title: 'חידוש רישיון לכלי ירייה פרטי: renewal in the third year, the personal document list in the personal area ("כלי ירייה", "להורדת הטפסים"), the photo and the temporary licence signed by the range',
        url: 'https://www.gov.il/he/service/private_firearm_license_renewal',
        edition: 'updated 12.05.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'האגף לרישוי כלי ירייה, המשרד לביטחון לאומי',
        title: 'הכשרת רענון תקופתית במטווח למאבטחים: a refresher every six months, and since 1.4.2020 a "הצהרה עצמית בדבר מצב בריאותי" shown to the range manager',
        url: 'https://www.gov.il/he/service/refresher-training-for-guards',
        edition: 'updated 20.08.2023',
        readOn: '2026-11-05',
      },
      {
        authority: 'האגף לרישוי כלי ירייה, המשרד לביטחון לאומי',
        title: 'ערר על החלטה ברישיון לכלי ירייה: the appeal is sent "עד 45 יום ממועד קבלת הדחייה או הודעת הביטול"',
        url: 'https://www.gov.il/he/service/firearm_license_appeal',
        edition: 'updated 23.10.2025',
        readOn: '2026-11-05',
      },
      {
        authority: 'משרד הבריאות',
        title: 'כשירות בריאותית להחזקת כלי ירייה ברישיון: fitness for three years, temporary fitness for one year, medical documents valid up to a year from the examination, and the appeal route (the FAQ on validity; the page itself only points here)',
        url: 'https://me.health.gov.il/mental-health/information-and-updates/prevention-of-suicide/legal-aspects/firearm-health-qualification/',
        edition: 'no update date shown; the audit read it on 2026-11-04, and on 2026-11-06 it still had every line the page quotes',
        readOn: '2026-11-06',
      },
      {
        authority: 'האגף לרישוי כלי ירייה, המשרד לביטחון לאומי',
        title: 'תקנות כלי הירייה (הכשרה), התשע"ח-2018, קובץ התקנות 8058 עמ׳ 2644: reg. 4(ו), the range\'s computerised register of trainees (name, ID number, licence number, training type, results, date), open to a licensing officer only; reg. 4(ז), the results entered in the authority\'s training system',
        url: 'https://www.gov.il/BlobFolder/legalinfo/training_amendments/he/firearms_Policies_training_amendments.pdf',
        edition: 'קובץ התקנות 8058, 12.8.2018, as published',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הפרטיות, התשמ"א-1981: s.3 ("מידע בעל רגישות מיוחדת", item (2), a person\'s health) and s.11 (the notice to a person asked for data: legal duty or consent and the result of refusing, purpose, recipients, the rights of access and correction)',
        url: 'https://www.nevo.co.il/law_html/law00/71631.htm',
        edition: 'נוסח עדכני ליום 11.10.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת (רשומות, ספר החוקים)',
        title: 'חוק התקשורת (בזק ושידורים) (תיקון מס׳ 40), התשס"ח-2008, ס"ח 2153 עמ׳ 518: s.30א(א), "דבר פרסומת" is a message whose aim is to encourage buying a product or service, and s.30א(ב), explicit prior consent of the recipient; Amendments 63 (ס"ח 2578) and 72 (ס"ח 2719) renumbered and widened the definition and left both points standing',
        url: 'https://fs.knesset.gov.il/17/law/17_lsr_299991.pdf',
        edition: 'ס"ח 2153, 1.6.2008',
        readOn: '2026-11-05',
      },
    ],
  },
  '/templates/form-101': {
    topic: 'tax',
    status: 'checked',
    checkedOn: '2026-11-06',
    checkedBy: 'agent',
    sources: [
      {
        authority: TAX_AUTHORITY,
        title: 'כרטיס עובד ובקשה להקלה ולתיאום מס על ידי המעביד (טופס 101): עמוד השירות',
        url: 'https://www.gov.il/he/service/itc101',
        edition: 'עודכן 30.11.2025',
        readOn: '2026-11-07',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 101 (0101/130), כרטיס עובד ובקשה להקלה ולתיאום מס (PDF): parts א to ט, the declaration and the explanatory notes',
        url: 'https://www.gov.il/BlobFolder/service/itc101/he/Service_Pages_Income_tax_annual-report-2024_itc101.pdf',
        edition: 'מעודכן ל-11.2025',
        readOn: '2026-11-07',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 101, the accessible version (PDF)',
        url: 'https://www.gov.il/BlobFolder/service/itc101/he/Service_Pages_Income_tax_annual-report-2024_itc101-ACC.pdf',
        edition: 'מעודכן ל-11.2025',
        readOn: '2026-11-06',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'תקנות מס הכנסה (ניכוי ממשכורת ומשכר עבודה), התשנ"ג-1993, regs. 2(א) to 2(ה), 5(א) and 13(א); reg. 2 is also the basis of the public-sector section (state, prison service and education employees fill in the form and give it to the employer like any employee)',
        url: 'https://www.nevo.co.il/law_html/law01/255_163.htm',
        readOn: '2026-11-06',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'פקודת מס הכנסה [נוסח חדש], ss. 34, 36 and 36א',
        url: 'https://www.nevo.co.il/law_html/law00/84255.htm',
        edition: 'נוסח עדכני ליום 27.09.2026',
        readOn: '2026-11-06',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'לוח עזר לחישוב מס הכנסה ממשכורת ושכר עבודה לחודש ינואר 2026 ואילך: the credit point value',
        url: 'https://www.gov.il/he/pages/income-tax-monthly-deductions-booklet',
        edition: 'מעודכן לאפריל 2026 (page updated 15.04.2026)',
        readOn: '2026-11-06',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'לוח עזר לחישוב מס הכנסה ממשכורת ושכר עבודה 2026 (PDF): 242 ₪ a month, 2,904 ₪ a year',
        url: 'https://www.gov.il/BlobFolder/generalpage/income-tax-monthly-deductions-booklet/he/generalInformation_income-tax-monthly-deductions-booklet_monthly-deductions-booklet-2026.pdf',
        edition: 'מעודכן לאפריל 2026, reissued after the law of 31.3.2026',
        readOn: '2026-11-07',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'מדריך מס הכנסה להגשת בקשה להקלה במס ולתיאום מס: reliefs only at the main employer, 47% at any other payer without coordination',
        url: 'https://www.gov.il/he/departments/guides/income-tax-guide-for--tax-relief-and-tax-coordination',
        edition: 'עודכן 04.11.2026',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'בקשה להחזר מס, דו"ח מקוצר (טופס 135): עמוד השירות, refunds up to 6 years back',
        url: 'https://www.gov.il/he/service/itc135',
        edition: 'עודכן 11.06.2026',
        readOn: '2026-11-06',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'מקבלי קצבת גמלאות מעל גיל 70 לא ידרשו למלא טופס 101 מידי שנה (הודעה לעיתונות): the five groups of pension recipients',
        url: 'https://www.gov.il/he/departments/news/sa091122-1',
        edition: 'פורסם 08.11.2022',
        readOn: '2026-11-06',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'הקלות בחובת מילוי טופס 101 או 101ג למשלמי ומקבלי קצבאות, הבהרה 2025-001455: a single survivors\' pension, and the reliefs extended to 31.12.2030',
        url: 'https://www.gov.il/BlobFolder/dynamiccollectorresultitem/employers-info-311225-1/he/IncomeTax_employers-info-311225-1.pdf',
        edition: '31.12.2025',
        readOn: '2026-11-06',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'אישור מערכת להפקת טופס 101 (כרטיס עובד) אלקטרוני: עמוד השירות',
        url: 'https://www.gov.il/he/service/itc-application-for-electronic-101',
        edition: 'עודכן 13.01.2026',
        readOn: '2026-11-07',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'כללים והוראות להפקת טופס 101 אלקטרוני לשנת 2026, חוזר 2026-000058: the personal password (ב.2.א), the 30 approved software houses (ג), and an electronic form only in a system the Authority approved, which the public-sector section and the employer packet state',
        url: 'https://www.gov.il/BlobFolder/service/itc-application-for-electronic-101/he/IncomeTax_employers-info-120126-1.pdf',
        edition: '12.1.2026',
        readOn: '2026-11-07',
      },
    ],
  },
  '/templates/form-116': {
    topic: 'tax',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: TAX_AUTHORITY,
        title: 'עריכת תיאום מס באופן מקוון: עמוד השירות',
        url: 'https://www.gov.il/he/service/tax-coordination-online',
        edition: 'עודכן 03.11.2026',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'מדריך מס הכנסה להגשת בקשה להקלה במס ולתיאום מס',
        url: 'https://www.gov.il/he/departments/guides/income-tax-guide-for--tax-relief-and-tax-coordination',
        edition: 'עודכן 04.11.2026',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 116, בקשה להקלה ולתיאום בחישוב ניכויי המס (PDF), with its instructions',
        url: 'https://www.gov.il/BlobFolder/service/tax-coordination-online/he/Service_Pages_Income_tax_annual-report-2024_itc116-2024.pdf',
        edition: 'מהדורה 12.2024',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'לוח עזר לחישוב מס הכנסה ממשכורת ושכר עבודה לחודש ינואר 2026 ואילך: the monthly brackets',
        url: 'https://www.gov.il/he/pages/income-tax-monthly-deductions-booklet',
        edition: 'מעודכן לאפריל 2026 (page updated 15.04.2026)',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'לוח עזר לחישוב מס הכנסה ממשכורת ושכר עבודה 2026 (PDF)',
        url: 'https://www.gov.il/BlobFolder/generalpage/income-tax-monthly-deductions-booklet/he/generalInformation_income-tax-monthly-deductions-booklet_monthly-deductions-booklet-2026.pdf',
        edition: 'מעודכן לאפריל 2026, reissued after the law of 31.3.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'תקנות מס הכנסה (ניכוי ממשכורת ומשכר עבודה), התשנ"ג-1993, regs. 5 and 10',
        url: 'https://www.nevo.co.il/law_html/law01/255_163.htm',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'זיכוי במס הכנסה עבור החזקת קרוב משפחה עם מוגבלות במוסד (טופס 116): the section 44 service page and its 2026 ceilings',
        url: 'https://www.gov.il/he/service/itc116',
        edition: 'עודכן 01.06.2026',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'בקשה לזיכוי ממס בגין קרוב עם מוגבלות (טופס 116א)',
        url: 'https://www.gov.il/he/service/itc-request-for-tax-credits-disabled-relative',
        edition: 'עודכן 16.01.2025',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'פקודת מס הכנסה [נוסח חדש], ss. 44 and 45',
        url: 'https://www.nevo.co.il/law_html/law00/84255.htm',
        edition: 'נוסח עדכני ליום 27.09.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  '/templates/form-119': {
    topic: 'tax',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: TAX_AUTHORITY,
        title: 'בקשה להטבה במס לזכאים לתואר אקדמי או לתעודת מקצוע (טופס 119): עמוד השירות',
        url: 'https://www.gov.il/he/service/itc119',
        edition: 'עודכן 18.03.2026',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 119, בקשה להקלה במס ליחיד הזכאי לתואר אקדמי / תעודת מקצוע (PDF), with its explanatory notes and the 181/182 codes',
        url: 'https://www.gov.il/BlobFolder/service/itc119/he/Service_Pages_Income_tax_annual-report-2024_itc119-2024.pdf',
        edition: 'מעודכן ל-11.2024',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'פקודת מס הכנסה [נוסח חדש], ss. 33א and 40ג to 40ה',
        url: 'https://www.nevo.co.il/law_html/law00/84255.htm',
        edition: 'נוסח עדכני ליום 27.09.2026',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'לוח עזר לחישוב מס הכנסה ממשכורת ושכר עבודה לחודש ינואר 2026 ואילך: the credit point value',
        url: 'https://www.gov.il/he/pages/income-tax-monthly-deductions-booklet',
        edition: 'מעודכן לאפריל 2026 (page updated 15.04.2026)',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'לוח עזר לחישוב מס הכנסה ממשכורת ושכר עבודה 2026 (PDF), chapter ג',
        url: 'https://www.gov.il/BlobFolder/generalpage/income-tax-monthly-deductions-booklet/he/generalInformation_income-tax-monthly-deductions-booklet_monthly-deductions-booklet-2026.pdf',
        edition: 'מעודכן לאפריל 2026, reissued after the law of 31.3.2026',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'עריכת תיאום מס באופן מקוון: עמוד השירות',
        url: 'https://www.gov.il/he/service/tax-coordination-online',
        edition: 'עודכן 03.11.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  '/templates/form-1345': {
    topic: 'tax',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: TAX_AUTHORITY,
        title: 'דיווח לרשות המסים בעקבות חוות דעת מומחה (טופס 1345): עמוד השירות, with the filing route, the income tax, VAT, customs and purchase tax forms (none for fuel excise), and its income condition "תמורה העולה על 1.5 מיליון ₪", where s.131ד(ז) and the form say income under s.89',
        url: 'https://www.gov.il/he/service/itc1345',
        edition: 'עודכן 02.01.2023',
        readOn: '2026-11-07',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 1345, דיווח בגין חוות דעת, מס הכנסה (PDF), the only income tax edition, with its explanatory notes; note 3 glosses income under s.89 as "ריווח הון" and "רווחי הון"',
        url: 'https://www.gov.il/BlobFolder/service/itc1345/he/Service_Pages_Income_tax_annual-report-2021_1345-2021.pdf',
        edition: 'מעודכן ל-10.2021',
        readOn: '2026-11-07',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס מע"מ 1345, דיווח בגין חוות דעת (PDF), with its explanatory notes',
        url: 'https://www.gov.il/BlobFolder/service/itc1345/he/Service_Pages_VAT_maam1345.pdf',
        edition: 'מעודכן ל-2.2017',
        readOn: '2026-11-07',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס מכס 1345, דיווח בגין חוות דעת (PDF), with its explanatory notes',
        url: 'https://www.gov.il/BlobFolder/service/itc1345/he/Service_Pages_Customs_meches1345.pdf',
        edition: 'מעודכן ל-2.2017',
        readOn: '2026-11-07',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס מס קניה 1345, דיווח בגין חוות דעת (PDF), with its explanatory notes',
        url: 'https://www.gov.il/BlobFolder/service/itc1345/he/Service_Pages_Purchase_and_Excise_tax_Mas_knia_1345.pdf',
        edition: 'מעודכן ל-2.2017',
        readOn: '2026-11-07',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'פקודת מס הכנסה [נוסח חדש], ss. 88 ("ריווח הון", the amount by which the consideration exceeds the balance of the original price), 89(א) (the consideration is treated as income under s.2 and the capital gain as taxable income), 131(ב1א), 131ד and 191(ג1); ss. 88 and 89 are quoted from the copy read on 5.11, not fetched again',
        url: 'https://www.nevo.co.il/law_html/law00/84255.htm',
        edition: 'נוסח עדכני ליום 27.09.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק מס ערך מוסף, התשל"ו-1975, ss. 67ג and 96ב',
        url: 'https://www.nevo.co.il/law_html/law00/72813.htm',
        edition: 'נוסח עדכני ליום 13.07.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת',
        title: 'חוק הטבות במס וייעוץ במס (תיקוני חקיקה), התשע"ו-2015, ספר החוקים 2513, with its application dates and s.8, which added s.21ב to the Fuel Excise Law',
        url: 'https://fs.knesset.gov.il/20/law/20_lsr_318394.pdf',
        edition: '9.12.2015',
        readOn: '2026-11-07',
      },
      {
        authority: 'הכנסת (מאגר החקיקה)',
        title: 'חוק הבלו על דלק, התשי"ח-1958, s.21ב: an opinion is reported online, within 60 days of the end of the tax year in which the tax advantage was received, or within 60 days of its receipt if it came after the year; not by a public institution, a non-profit or a dealer whose turnover is up to 3 million. The text was read on Wikisource (its /wiki/ page, last edited 2.3.2026), where s.21ב carries only the תשע"ו-2 amendment. The page links the Knesset\'s law page for readers; its latest publication was checked in the Knesset\'s OData (KNS_IsraelLaw 2000200) on 7.11.2026',
        url: 'https://main.knesset.gov.il/Activity/Legislation/Laws/Pages/LawPrimary.aspx?lawitemid=2000200',
        edition: 'פרסום אחרון ברשומות 19.11.2023 (מאגר החקיקה של הכנסת); the text read in Wikisource\'s consolidated copy, last edited 2.3.2026',
        readOn: '2026-11-07',
      },
    ],
  },
  '/templates/form-1346': {
    topic: 'tax',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: TAX_AUTHORITY,
        title: 'דיווח בגין נקיטת עמדה החייבת בדיווח (מס הכנסה, מכס, מע"מ) (טופס 1346): עמוד השירות, with the forms of each tax, each with an accessible Word file ("מונגש לתוכנות הקראה") in the files list',
        url: 'https://www.gov.il/he/service/itc1346',
        edition: 'עודכן 13.01.2026',
        readOn: '2026-11-07',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 1346, דיווח בגין נקיטת עמדה חייבת בדיווח, מס הכנסה, דוח שנתי 2025 (PDF), with the positions list and the explanatory notes',
        url: 'https://www.gov.il/BlobFolder/service/itc1346/he/Service_Pages_Income_tax_Income-tax-1346-2025.pdf',
        edition: 'מעודכן ל-1.2026',
        readOn: '2026-11-07',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 1346/מע"מ לשנת 2025 (PDF), with the positions list and the explanatory notes',
        url: 'https://www.gov.il/BlobFolder/service/itc1346/he/Service_Pages_VAT_vat-1346-2025.pdf',
        edition: 'מעודכן ל-1.2026',
        readOn: '2026-11-07',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 1346/מכס (PDF), with its explanatory notes',
        url: 'https://www.gov.il/BlobFolder/service/itc1346/he/Service_Pages_Customs_customs-1346-2022.pdf',
        edition: 'מעודכן ל-3.2023',
        readOn: '2026-11-07',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס בלו/1346 (PDF), with its explanatory notes',
        url: 'https://www.gov.il/BlobFolder/service/itc1346/he/Service_Pages_VAT_blo1346.pdf',
        edition: 'מעודכן ל-1.2022',
        readOn: '2026-11-07',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'עמדות החייבות בדיווח: the yearly lists from 2016',
        url: 'https://www.gov.il/he/Departments/policies/positionsmustbereported',
        edition: 'עודכן 30.12.2025',
        readOn: '2026-11-07',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'עמדות החייבות בדיווח שנת 2025: the income tax, VAT, customs and excise lists',
        url: 'https://www.gov.il/he/pages/tax-report-station-2025',
        edition: 'פורסם 30.12.2025',
        readOn: '2026-11-07',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'פקודת מס הכנסה [נוסח חדש], ss. 131(ב1א), 131ד (the definition of a tax advantage), 131ה and 191(ג1)',
        url: 'https://www.nevo.co.il/law_html/law00/84255.htm',
        edition: 'נוסח עדכני ליום 27.09.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק מס ערך מוסף, התשל"ו-1975, ss. 67ד and 96ב',
        url: 'https://www.nevo.co.il/law_html/law00/72813.htm',
        edition: 'נוסח עדכני ליום 13.07.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת',
        title: 'חוק הטבות במס וייעוץ במס (תיקוני חקיקה), התשע"ו-2015, ספר החוקים 2513, with its application dates',
        url: 'https://fs.knesset.gov.il/20/law/20_lsr_318394.pdf',
        edition: '9.12.2015',
        readOn: '2026-11-07',
      },
    ],
  },
  '/templates/form-135': {
    topic: 'tax',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: TAX_AUTHORITY,
        title: 'בקשה להחזר מס, דוח מקוצר למס הכנסה עבור יחידים המבקשים החזר מס (טופס 135): עמוד השירות, with the online filing route, the simulator and the documents list',
        url: 'https://www.gov.il/he/service/itc135',
        edition: 'עודכן 11.06.2026',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 135, דוח שנתי מקוצר לשנת המס 2025 (PDF), with its explanatory notes on pages 3 and 4',
        url: 'https://www.gov.il/BlobFolder/service/itc135/he/Service_Pages_Income_tax_annual-report-2026_itc135-2025.pdf',
        edition: 'מעודכן ל-1.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'פקודת מס הכנסה [נוסח חדש], s. 160',
        url: 'https://www.nevo.co.il/law_html/law00/84255.htm',
        edition: 'נוסח עדכני ליום 27.09.2026',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'דיווח ותשלום, דוח מס שנתי 2025 ליחידים ובעלי עסקים שאינם חברה (טופס 1301): עמוד השירות',
        url: 'https://www.gov.il/he/service/reporting-and-payment-2025-annual-tax-report-for-individuals',
        edition: 'עודכן 16.07.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  // Compared on 2026-11-12 (lane F, official forms, batch B1;
  // docs/seo/decision-log/2026-11-12-official-forms-btl.md), when the page
  // gained its sections on forms 284 and 283. That day form 250 (its page and
  // PDF), the first-treatment page and the form 211 page were re-read, and forms
  // 283 and 284 read. The two injury-benefit pages, the t211 PDF, the 1945
  // ordinance and the 2014 law keep their 2026-11-06 read, and the page says so;
  // the Knesset files are link-only now, so their recheck is the owner's.
  '/templates/form-250': {
    topic: 'national-insurance',
    status: 'checked',
    checkedOn: '2026-11-12',
    checkedBy: 'agent',
    sources: [
      {
        authority: NATIONAL_INSURANCE,
        title: 'טופס בל/250, בקשה למתן טיפול רפואי לנפגע עבודה (PDF): two pages, the form and the notes to the employer on page 2, which the form asks the employer to read first; parts 1 to 4 (the employer, with the request to the health fund or hospital and the employee, volunteer, foreign worker or other boxes; the claimant; the accident, confirmed by the employee; the employer declaration with reservations, signature and stamp) and the health fund\'s receipt box; signed by the employer or its authorised representative and given only to workers injured at work; a wrongly given form makes the employer pay for the treatment; not a claim for injury benefit (form 211) and not recognition of the accident as a work injury',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/Documents/T250.pdf',
        edition: 'בל/250 (07.2026)',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'טופס למתן טיפול רפואי לנפגע בעבודה- שכיר (250): the form page the page links as its official source; first medical treatment for an employee injured in a work accident, filled in by the employer or someone it appoints, given only in a work accident; a download and an accessible alternative, no online form',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/Work_Disability_and_Dependants_forms/Pages/matanTipul.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'קבלת טיפול רפואי ראשון לאחר הפגיעה: treatment only from the four health funds; first aid also from Magen David Adom, a hospital or an urgent-care clinic near the place of injury; continued treatment only through the health fund, not private medicine; an employee brings form 250 ("טופס הפנייה מהמעסיק"), a self-employed person form 283',
        url: 'https://www.btl.gov.il/benefits/Work_Injury/TipulRefui/Pages/NotenTipul.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'תקופת תשלום דמי הפגיעה: the employer pays the day of injury, more than 12 days absent (paid from the next day, the first 12 days collected from the employer, except a household employer), fewer than 12 (paid from the third day, with the 1.6 to 8.6 example), up to 91 days, regulation 22 employers, the self-employed, and the disability claim after 91 days',
        url: 'https://www.btl.gov.il/benefits/Work_Injury/%D7%93%D7%9E%D7%99%20%D7%A4%D7%92%D7%99%D7%A2%D7%94/Pages/%D7%AA%D7%A9%D7%9C%D7%95%D7%9D%20%D7%93%D7%9E%D7%99%20%D7%94%D7%A4%D7%92%D7%99%D7%A2%D7%94.aspx',
        readOn: '2026-11-06',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'שיעור דמי הפגיעה ליום: 75% of the insured income in one of two three-month periods (the higher), divided by 90, up to 1,314.25 shekels a day',
        url: 'https://www.btl.gov.il/benefits/Work_Injury/%D7%93%D7%9E%D7%99%20%D7%A4%D7%92%D7%99%D7%A2%D7%94/Pages/%D7%A9%D7%99%D7%A2%D7%95%D7%A8%20%D7%93%D7%9E%D7%99%20%D7%94%D7%A4%D7%92%D7%99%D7%A2%D7%94%20%D7%9C%D7%99%D7%95%D7%9D.aspx',
        edition: 'סכומים החל ב-01.01.2026',
        readOn: '2026-11-06',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'תביעה לתשלום דמי פגיעה והודעה על פגיעה בעבודה (211): the form page; for an employee and a self-employed person injured in a work accident, and also volunteers and occupational disease; an online form (its "מילוי" link to govforms.gov.il was recorded, not opened), a download and an order link',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/Work_Disability_and_Dependants_forms/Pages/211%20-%20%D7%AA%D7%91%D7%99%D7%A2%D7%94%20%D7%9C%D7%AA%D7%A9%D7%9C%D7%95%D7%9D%20%D7%93%D7%9E%D7%99%20%D7%A4%D7%92%D7%99%D7%A2%D7%94%20%D7%95%D7%94%D7%95%D7%93%D7%A2%D7%94%20%D7%A2%D7%9C%20%D7%A4%D7%92%D7%99%D7%A2%D7%94%20%D7%91%D7%A2%D7%91%D7%95%D7%93%D7%94.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'טופס בל/211, תביעה לתשלום דמי פגיעה והודעה על פגיעה בעבודה (PDF): the first medical certificate, an ER report or a hospital summary that must be attached, the 12-month deadline, the employer\'s sections 1 to 5 on pages 5 and 6, and the police confirmation, the notice to the insurer and the compulsory-insurance certificate for a road accident',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/Documents/t211.pdf',
        edition: 'בל/211 (11.2026)',
        readOn: '2026-11-06',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'הצהרת המעסיק על פגיעה בעבודה (284): the form page; for the employee, filled in and signed by the employer, attached to an injury-benefit claim made online or to a paper claim that lacks the information; a download only',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/Work_Disability_and_Dependants_forms/Pages/bl284.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'טופס בל/284, הצהרת המעסיק על פגיעה בעבודה (PDF): four pages; in a self-employed person\'s claim the claimant fills it in (its heading); the injury, injuries away from the business (a building site, the way to or from work), wages in the 4 months before work stopped, the employer declaration with reservations, and supplementary details for an authorised or approved employer (regulation 22) in some cases',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/Documents/t284.pdf',
        edition: 'בל/284 (08.2021)',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'אישור למתן טיפול רפואי לנפגע בעבודה - עצמאי (283): the form page; first medical treatment for a self-employed person injured in a work accident, who fills in the form and hands it to their health fund; a download only, no online form and no accessible alternative',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/Work_Disability_and_Dependants_forms/Pages/tipulREfuiLeatzmaii.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'טופס בל/283, בקשה למתן טיפול רפואי לנפגע עבודה - עצמאי (PDF): two pages; the condition is registration with National Insurance as self-employed; the applicant\'s signed declaration, including that the health fund may charge for the treatment if the claim is not recognised; section 5 is for the medical institution',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/Documents/t283.pdf',
        edition: 'בל/283 (05.2010)',
        readOn: '2026-11-12',
      },
      {
        authority: 'הכנסת',
        title: 'פקודת התאונות ומחלות משלח-היד (הודעה), 1945 (ע"ר 1945, תוס\' 1, 62), s. 3: the employer\'s immediate written notice to the district inspector of an accident that causes death or more than three days without full wages, notice of a later death, and the offence',
        url: 'https://fs.knesset.gov.il/0/law/0_lsr_562139.pdf',
        edition: 'נוסח 1945; s. 3 as amended in 2014 (מעביד to מעסיק)',
        readOn: '2026-11-06',
      },
      {
        authority: 'הכנסת',
        title: 'חוק להחלפת המונח מעביד (תיקוני חקיקה), התשע"ד-2014, ספר החוקים 2459, p. 600: the amendment that replaced "מעביד" with "מעסיק" in the ordinance',
        url: 'https://fs.knesset.gov.il/19/law/19_lsr_306572.pdf',
        edition: '15.7.2014',
        readOn: '2026-11-06',
      },
    ],
  },
  // Compared on 2026-11-12 (lane F, official forms, batch B1;
  // docs/seo/decision-log/2026-11-12-official-forms-btl.md), when
  // /blog/form-501-explained merged into this page with a 301. Eight sources
  // were re-read that day, the who-files page last, at 15:03; the rates and
  // calculator pages keep their 2026-11-07 read, and the page says so where it
  // uses them. The two forms.btl.gov.il services the page links are link-only
  // and never read.
  '/templates/form-501': {
    topic: 'national-insurance',
    status: 'checked',
    checkedOn: '2026-11-12',
    checkedBy: 'agent',
    sources: [
      {
        authority: NATIONAL_INSURANCE,
        title: 'טופס 501, תביעת מעסיק להחזרת תגמולי מילואים לאחר ששילם אותם לעובד: the official form page the page links as its official source (download, accessible version, order); it has no online form, states no deadline and says nothing about the wartime 3010 exemption',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/Reserve_Service_forms/Pages/501%20-%20%D7%AA%D7%91%D7%99%D7%A2%D7%AA%20%D7%9E%D7%A2%D7%A1%D7%99%D7%A7%20%D7%9C%D7%94%D7%97%D7%96%D7%A8%D7%AA%20%D7%AA%D7%92%D7%9E%D7%95%D7%9C%D7%99%20%D7%9E%D7%99%D7%9C%D7%95%D7%90%D7%99%D7%9D.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'טופס בל/501, תביעת מעסיק להחזרת תגמולי מילואים (PDF): "חובה לצרף טופס 3010 - אישור צה"ל או לחילופין טופס 3021", the concentrated one-day שמ"פ form entered in the last month of the quarter, the six-month wage table ("חובה לפרט את השכר ב-6 החודשים האחרונים"), the claim type and pay basis (section 6), 12 months of payment proof for a controlling shareholder, appendix 1 for new bank details, and the undertaking to pay the employee the difference on receipt; it names no channel and no deadline',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/Documents/t501.pdf',
        edition: 'בל/501 (04.2023)',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'מעסיק עובד המשרת במילואים: National Insurance refunds employers the reserve pay they paid, the employer files at the branch that holds its contributions account "מוקדם ככול האפשר" and reports the service period as on the military form without splitting it, the employer pays the employee any surplus, and "משרת מילואים ששכר העבודה שלו עלה ביותר מ- 20%, על המעסיק להגיש תביעה עבור ההפרש"',
        url: 'https://www.btl.gov.il/benefits/Reserve_Service/Pages/%D7%9E%D7%99%D7%93%D7%A2%20%D7%9C%D7%9E%D7%A2%D7%A1%D7%99%D7%A7.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'מעסיקים שהעובדים שלהם יצאו למילואים (Iron Swords): the duty to pay on time, no 3010 for any employer, payment by the period the IDF reported, the service type "רגיל ולא מל"ח", monthly claims during a long service, no printouts from employers who file by machine, the online system (employers with up to 10 reservists who worked in 9/23, WCF filers included, or their registered representative; form 100 for the service month at least two days before; no 3010; automatic payment), the 40% addition paid two months after the service or at the end of the war, the compensation period "מ-7.10.2023 ועד 31.03.2026." (it differs from PizoyLmasik; neither page says which is current), and the employers line 02-5393722 (Sunday to Thursday, 8:00 to 16:00)',
        url: 'https://www.btl.gov.il/HaravotBarzel1/KizbeotHB/MiloeimHB/Pages/MasikimMiloeim.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'מעסיקים (שאלות ותשובות נפוצות, מלחמת חרבות ברזל, מילואים): employers are exempt from attaching 3010 "לתקופות השירות של עובדיהם בזמן המלחמה", employers whose payroll systems transmit claims (WCF bureaus included) transmit as usual and send neither the 3010 nor the claim by post, and a salaried employee paid by the day or hour "הוא צריך להגיש תביעה אישית באופן מקוון באתר ולצרף 6 תלושי שכר אחרונים."',
        url: 'https://www.btl.gov.il/About/faq/HarvotBarzelOuestions/MiloeimQ/MasikimMilQ/Pages/default.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'שינוי בחישוב תגמולי המילואים לשכירים שנקראו לשירות נוסף מ-1.5.25: when the rise in wages comes from work alone the employer may request the difference on the site, a reservist paid through a personal claim requests it himself, and "בימים אלו מחושבים ההפרשים למי ששכרו עלה ביותר מ- 20%."',
        url: 'https://www.btl.gov.il/benefits/Reserve_Service/Pages/HisovTAGMOLSatHIROM.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'פיצוי למעסיק עבור הפרשות סוציאליות ודמי ביטוח: all employers except public employers, a daily compensation of 20% of the amount computed from the wage in the 3 months before the service divided by 90, paid as part of the current reserve pay for claims filed from "אפריל" (no year given), and the period "החל מה-7.10.2026 ואילך" (it differs from MasikimMiloeim; neither page says which is current)',
        url: 'https://www.btl.gov.il/benefits/Reserve_Service/Pages/PizoyLmasik.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'סכום התגמול (מילואים): the daily wage (gross wage in the 3 months before service / 90), the 40% addition that depends on the days served, and the minimum 328.76 and maximum 1,730.33 a day; not re-read on 12.11.2026, and the page says so',
        url: 'https://www.btl.gov.il/benefits/Reserve_Service/Pages/%D7%A9%D7%99%D7%A2%D7%95%D7%A8%D7%99%20%D7%94%D7%A7%D7%A6%D7%91%D7%94.aspx',
        edition: 'סכומים החל ב-01.01.2026',
        readOn: '2026-11-07',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'אופן הגשת התביעה (מילואים): who is paid through the employer (monthly employees, even after a single day; employees paid by the day or hour with 75 days in the 3 months before service; kibbutz and cooperative moshav members, whose line the page quotes) and some of those who file a personal claim (form 502): the employee paid by the day or hour below 75 days, an employee on unpaid leave of more than 60 days on the day the service began, an employee of more than one employer paid by the main one, who claims the difference with 6 payslips from every workplace, and (quoted) an employee with payslips from a previous employer in the 6 months before the service, who may claim the differences',
        url: 'https://www.btl.gov.il/benefits/Reserve_Service/Pages/%D7%9E%D7%A7%D7%95%D7%9D%20%D7%95%D7%90%D7%95%D7%A4%D7%9F%20%D7%94%D7%94%D7%92%D7%A9%D7%94.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'מחשבון לחישוב תגמולי מילואים: gives an estimate; the binding computation is that of National Insurance; not re-read on 12.11.2026, and the page says so',
        url: 'https://www.btl.gov.il/benefits/Reserve_Service/Pages/Calculator.aspx',
        readOn: '2026-11-07',
      },
    ],
  },
  '/templates/form-5329': {
    topic: 'tax',
    status: 'checked',
    checkedOn: '2026-11-06',
    checkedBy: 'agent',
    sources: [
      {
        authority: TAX_AUTHORITY,
        title: 'דו"ח פרטים אישיים והצהרה על מקורות הכנסה (טופס 5329): the service page; who files (only those required to, after a return envelope was sent to them, and citizens and residents opening a file to report income as self-employed, employing workers or renting out a property, and anyone required to under the Ordinance), the five documents to attach (4435, 4440, a current passport copy, 106, and 857 for the last two tax years), free of charge, and the three ways to file (printed, filled in and attached in the public inquiries system, a representative linked to שע"מ, or by hand at the branch that manages the file, by appointment only)',
        url: 'https://www.gov.il/he/service/itc5329',
        edition: 'עודכן 10.03.2026',
        readOn: '2026-11-07',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 5329, דו"ח פרטים אישיים והצהרה על מקורות הכנסה (PDF, 2 pages): the header (by authority of section 135, return within 120 days; not filing or omitting details is an offence), sections א to ט, and footnotes 1 to 6 (the registered spouse under s.64ב, its default and its five-year term, 4435 signed by both spouses, 4440 for פרוד/ה, a passport copy for a foreign resident, the small business up to 60,000 ש"ח, 106 and 857 for the last two tax years)',
        url: 'https://www.gov.il/BlobFolder/service/itc5329/he/Service_Pages_Income_tax_itc5329.pdf',
        edition: 'מעודכן ל-8.2017',
        readOn: '2026-11-07',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'פרטים על הכנסות ונכסים מחוץ לארץ (טופס 5329): the service page of form 5329ב (its title lacks the ב); for individuals reporting income and assets outside Israel in a shortened track (foreign income not from a business, such as renting real estate, interest, dividends, winnings and gambling; capital gains on foreign or Israeli securities; a substantial shareholder in a foreign company), form 150 attached, filed at the branch by home address, paid at the post office with voucher 352/351 or at the assessing office\'s collection department',
        url: 'https://www.gov.il/he/service/itc5329b',
        edition: 'עודכן 09.12.2024',
        readOn: '2026-11-07',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 5329ב, פרטים על הכנסות ונכסים מחו"ל בלבד (PDF): its sections (identifying details with the spouse, bank deposits and financial assets, vehicles, vessels and aircraft, real estate, rights in a foreign body of persons on form 150, remarks), the note that whoever marks פרוד/ה attaches form 4440, and its declaration that the filer, the spouse and children up to 18 have no foreign assets or income beyond those listed',
        url: 'https://www.gov.il/BlobFolder/service/itc5329b/he/Service_Pages_Income_tax_itc5329b.pdf',
        edition: '2.2005',
        readOn: '2026-11-07',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'פקודת מס הכנסה [נוסח חדש]: s.135(1)(א) (the assessing officer may demand by written notice any report the notice names, delivered by the date the notice sets) and s.216(1) (whoever, without sufficient reason, does not comply with a demand in a notice given under the Ordinance: a year in prison or a fine under s.61(א)(2) of the Penal Law, or both)',
        url: 'https://www.nevo.co.il/law_html/law01/255_001.htm',
        edition: 'נוסח עדכני ליום 27.09.2026',
        readOn: '2026-11-06',
      },
    ],
  },
  // Written and checked on 2026-11-12 (lane F, official forms, batch B2):
  // every rule and figure on the page against 13 National Insurance pages and
  // 4 PDFs, each read that day in the lane's source sheets (btl-b2-2026-11-12.md,
  // G1 to G7; btl-2026-11-12.md, E14, F17, F18 and F19). The page also links,
  // as plain links with no read date, pages nobody read, so they are not listed:
  // the online form on govforms.gov.il, the joint opening on gov.il, the
  // document-sending service, the rates page and the calculator. Where the 672
  // PDF and howtoregister.aspx differ on when differences are settled, the page
  // follows howtoregister.aspx (the end of the year).
  '/templates/form-6101': {
    topic: 'national-insurance',
    status: 'checked',
    checkedOn: '2026-11-12',
    checkedBy: 'agent',
    sources: [
      {
        authority: NATIONAL_INSURANCE,
        title: 'דין וחשבון רב שנתי (6101): the form\'s page, the page\'s official source: "הטופס משמש לפתיחת תיק גבייה בביטוח הלאומי ולהודעה על שינויים." It links the PDF and an online form on govforms.gov.il (linked, not opened), and asks that a form faxed to the branch carry the ID number on every page. It states no deadline.',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/insurance_forms/Pages/6101%20-%20%20%D7%93%D7%99%D7%9F%20%D7%95%D7%97%D7%A9%D7%91%D7%95%D7%9F%20%D7%A8%D7%91%20%D7%A9%D7%A0%D7%AA%D7%99.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'טופס בל/6101, דין וחשבון רב שנתי (PDF): three pages, the edition at the bottom of each: personal and contact details, marital status and the spouse; a bank account for payments; occupations and income in the last two years, with confirmations and an employee\'s payslip, income not from work and periods without work; part 4, the self-employed opening or closing a file: the three tests, and for someone who meets none "אינו מבוטח כעובד עצמאי לגמלאות", the start date, the occupation (mandatory), weekly hours in three bands, average monthly income, a spouse in the business with the spouse\'s signature, the end date, documents only for a closing that goes back beyond the current year, whether employing workers stopped (with the deductions file), the business\'s and the representative\'s addresses; the declaration and signature.',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/Documents/T6101.pdf',
        edition: 'בל/6101 (06.2026)',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'פתיחת תיק עצמאי בביטוח לאומי: someone with no Tax Authority file yet opens both files in one digital process on the Tax Authority\'s site, which the page says is also for an exempt dealer; anyone else fills in form 6101, online or by hand through the document-sending service, "מיד עם תחילת העבודה". The form\'s details set the contributions, so the income estimate should be accurate, and benefits are based on the income declared; the declaration may be changed "פעם בשלושה חודשים", and differences are settled at the end of the year (a refund, or the balance due).',
        url: 'https://www.btl.gov.il/Insurance/National%20Insurance/type_list/Self_Employed/Pages/howtoregister.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'עובד עצמאי: the three tests for counting as self-employed: at least 20 hours a week on average; or income of at least 50% of the average wage (6,885 from 1.1.2026, printed without a currency); or at least 12 hours a week and income of at least 15% of the average wage (2,065 ש"ח from 1.1.2026). Someone who meets none counts as having income not from work.',
        url: 'https://www.btl.gov.il/Insurance/National%20Insurance/type_list/Self_Employed/Pages/default.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'הגשת תביעות וטפסים און-ליין: National Insurance\'s list of online forms: the row "ביטוח וגבייה - דין וחשבון שנתי (6101)", for the self-employed and for someone not working, with or without income; and the representative\'s authorisation, which lets an accountant or tax adviser receive information and handle payments and contributions.',
        url: 'https://www.btl.gov.il/%d7%98%d7%a4%d7%a1%d7%99%d7%9d%20%d7%95%d7%90%d7%99%d7%a9%d7%95%d7%a8%d7%99%d7%9d/tfassim-mekuvanim/Pages/default.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'איך משלמים? (עובד עצמאי): the ways to pay: a bank standing order on form 6127, handed in at the bank branch or on the bank\'s website, charged on the 22nd of each month for the previous month, a date that may move for Saturdays and holidays; a card standing order on form 6124, sent to the insurance and collection department at the nearest branch or through the site, charged on the date agreed with the card company; paying by card each month on the dates in the payment page; cash at the Postal Bank with the payment page or a voucher. A standing order collects only the monthly payments, or debts under a payment arrangement, and no debt is collected without consent.',
        url: 'https://www.btl.gov.il/Insurance/National%20Insurance/type_list/Self_Employed/Pages/howtopay.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'תיקון מקדמות: the advances may be changed once a calendar quarter, and only if income changed by at least 10%, up or down, with supporting documents, on the website or at the nearest branch. A 2023 notice on the page is not used.',
        url: 'https://www.btl.gov.il/Insurance/National%20Insurance/type_list/Self_Employed/Pages/tikun.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'בקשה לתיקון מקדמות (672): the form\'s page: "ניתן להגיש בקשה כזו עד 4 פעמים במהלך השנה."',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/insurance_forms/Pages/672%20-%20%D7%91%D7%A7%D7%A9%D7%94%20%D7%9C%D7%AA%D7%99%D7%A7%D7%95%D7%9F%20%D7%9E%D7%A7%D7%93%D7%9E%D7%95%D7%AA.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'טופס בל/672, בקשה לתיקון מקדמות (PDF): the request: four grounds under regulation 4(a) of תקנות הביטוח הלאומי (מקדמות) התשמ"ד-1984, the first three with a supporting document; "לא יאוחר מה-31 בדצמבר של אותה שנה"; lowering the advances needs the insured\'s own declaration, even through a representative; and the warning "ידוע לי כי קבלת בקשתי לשינוי המקדמות יכולה ליצור שינוי בזכאותי לגמלה ובגובה הגמלה".',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/Documents/t672.pdf',
        edition: 'בל/672 (10.2025)',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'הוראה לחיוב חשבון מבוטח/עצמאי (6127): the form\'s page: "נא מלא/י טופס זה ומסור/י אותו בסניף שחשבונך מתנהל בו." Its line on debts disagrees with the PDF\'s, so the page uses howtopay.aspx\'s.',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/meyatzgim/Pages/6127%20-%20%D7%94%D7%95%D7%A8%D7%90%D7%94%20%D7%9C%D7%97%D7%99%D7%95%D7%91%20%D7%97%D7%A9%D7%91%D7%95%D7%9F.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'טופס בל/6127, הוראה לחיוב חשבון (PDF): two pages for the account holder to hand in at the bank, or to set up on the bank\'s website without going to the branch; "אין לשלוח את הטופס למוסד לביטוח לאומי"; an order handed in at the bank needs at least five business days to reach National Insurance (paraphrased).',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/Documents/T6127.pdf',
        edition: 'בל/6127 (06.2018)',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'הוראה לחיוב חשבון באמצעות כרטיס אשראי (6124): the form\'s page: "הטופס מיועד לתשלום מקדמות דמי הביטוח באמצעות כרטיס אשראי." and "יש למלא את הטופס ולהעבירו למחלקת הגבייה בסניף הקרוב למקום מגוריך."',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/insurance_forms/Pages/Form6124.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'חובות עובדים עצמאיים ומי שאינם עובדים: contributions not paid on time accrue fines and indexation; National Insurance may waive them for special reasons on a reasoned request (form 6134, the personal service site, *6050 or a branch), on condition that the rest of the debt is paid; instalments bear interest, and an arrangement that is kept counts as paid. No rates are given.',
        url: 'https://www.btl.gov.il/Insurance/payments/Pages/chovatsmaLoved.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'בקשה לביטול/הפחתת קנסות והצמדה (6134): the form\'s page: "מיועד להפחתת קנסות והצמדה למבוטח שהוא עובד עצמאי או שאינו עובד."',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/insurance_forms/Pages/6134%20-%20%D7%91%D7%A7%D7%A9%D7%94%20%D7%9C%D7%91%D7%99%D7%98%D7%95%D7%9C%D7%94%D7%A4%D7%97%D7%AA%D7%AA%20%D7%A7%D7%A0%D7%A1%D7%95%D7%AA%20%D7%95%D7%94%D7%A6%D7%9E%D7%93%D7%94.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'טופס בל/6134 (PDF): the request form, which also covers assessment differences and spreading a debt, more than its page names.',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/Documents/t6134.pdf',
        edition: 'בל/6134 (11.2022)',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'סגירת תיק עצמאי בביטוח לאומי: a self-employed file is closed "מיד עם סיום עבודתך כעצמאי", with form 6101, online or by hand, so that contributions stop; a late request "עשויה להידחות", and the file then closes near the date of the request; closing with National Insurance is separate from closing with the Tax Authority and does not depend on it. It does not say where to send a paper closing.',
        url: 'https://www.btl.gov.il/Insurance/National%20Insurance/type_list/Self_Employed/Pages/close.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'בני זוג העובדים בעסק משותף: spouses who work in a joint business "יכולים להגיש בקשה לחלוקת הכנסות ביניהם", at the branch near the workplace or online with form 6101. It does not say how the income is split.',
        url: 'https://www.btl.gov.il/Insurance/National%20Insurance/type_list/Self_Employed/Pages/%d7%91%d7%a0%d7%99-%d7%96%d7%95%d7%92-%d7%94%d7%a2%d7%95%d7%91%d7%93%d7%99%d7%9d-%d7%91%d7%a2%d7%a1%d7%a7-%d7%9e%d7%a9%d7%95%d7%aa%d7%a3.aspx',
        readOn: '2026-11-12',
      },
    ],
  },
  '/templates/freelance-service-agreement-form-template': {
    topic: 'employment',
    status: 'pending',
    reason: 'Not yet compared with its sources under the scorecard. 1 claim still needs verification. No official source recorded yet.',
    sources: [],
  },
  '/templates/gym-health-declaration-form-template': {
    topic: 'health',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'הכנסת',
        title: 'חוק מכוני כושר (רישוי ופיקוח) (תיקון מס\' 2), התשע"ה-2015, ספר החוקים 2499, 5.8.2015, p.237: s.4 as replaced ((א) a signed health declaration in the wording the Minister sets before a gym accepts a trainee, and the Minister may exempt types of gyms; (ב) a medical certificate after any "yes"; (ג) a parent\'s signed written consent for a minor; (ד) a new declaration every two years and a certificate every year; (ה) the gym keeps the declarations and the certificates)',
        url: 'https://fs.knesset.gov.il/20/law/20_lsr_313646.pdf',
        edition: 'ספר החוקים 2499, 5.8.2015; s.4 unchanged by amendment 3 (ספר החוקים 2933, 18.11.2021) and amendment 4 (ספר החוקים 3329, 10.12.2024)',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת',
        title: 'חוק מכוני כושר (רישוי ופיקוח), התשנ"ד-1994, ספר החוקים 1457, 24.3.1994, p.110: s.1, the definition of "מכון כושר" (a place where people train on machines that work the muscles under physical effort)',
        url: 'https://fs.knesset.gov.il/13/law/13_lsr_210975.PDF',
        edition: 'ספר החוקים 1457, 24.3.1994; the definition unchanged by amendments 1 to 4',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת',
        title: 'חוק מכוני כושר (רישוי ופיקוח) (תיקון), התשס"ג-2002, ספר החוקים 1873, p.50: the definition of "הורה", which includes a guardian',
        url: 'https://fs.knesset.gov.il/15/law/15_lsr_300576.pdf',
        edition: 'ספר החוקים 1873, 19.11.2002',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת',
        title: 'חוק מכוני כושר (רישוי ופיקוח) (תיקון מס\' 4), התשפ"ה-2024, ספר החוקים 3329, 10.12.2024, p.112: s.4א (a gym accepts a new trainee, one who declared at registration that it is their first time at a gym, only after an instructor\'s guidance with a personal training plan and the safety rules; not for a gym in a residential building, a workplace or a hotel that is not open to the public)',
        url: 'https://fs.knesset.gov.il/25/law/25_lsr_5256267.pdf',
        edition: 'ספר החוקים 3329, 10.12.2024',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת',
        title: 'תקנות מכוני כושר (רישוי ופיקוח) (הצהרת בריאות ותעודה רפואית), התשע"ו-2015, קובץ התקנות 7568, 4.11.2015, pp.140-141: reg 2 and the first schedule (the 8-question form and the declaration in part B), reg 3 (a medical certificate no older than 3 months), reg 4 (documents kept 2 years from signing), reg 5 and the second schedule (the parent\'s consent, for any type of training or the types listed). The Knesset record identifies the publication; no official host carries the text, which was read from a scan of the official print (olaw.org.il), linked on the page as such',
        url: 'https://knesset.gov.il/Odata/ParliamentInfo.svc/KNS_Law(2152395)',
        edition: 'קובץ התקנות 7568, 4.11.2015, no amendments recorded',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הפרטיות, התשמ"א-1981: s.3 ("מידע בעל רגישות מיוחדת", item (2), a person\'s health) and s.11 (the notice to a person asked for data: legal duty or consent and the result of refusing, purpose, the controller\'s name and contact details, recipients, the rights of access and correction)',
        url: 'https://www.nevo.co.il/law_html/law00/71631.htm',
        edition: 'נוסח עדכני ליום 11.10.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.1 (electronic, secure and certified signature) and s.2(א) (when an electronic signature meets a legal signature requirement)',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  // The camps regulations (תקנות הקייטנות, 1994) were listed from Wikisource
  // and backed no sentence on the page, so they were dropped rather than
  // re-sourced. The page states no plan quota: the Free field limit and the
  // Free signed-document allowance point to /pricing instead.
  '/templates/health-declaration-form-template': {
    topic: 'health',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'משרד החינוך',
        title: 'חוזר מנכ"ל, הוראת קבע 0186, בטיחות, בריאות ותברואה בקייטנה, s.5.1: each camper hands the camp director a health declaration signed by the parents, in the wording of the directive\'s appendix; it is kept by the director or the safety, health and hygiene coordinator, and medical details go only to the relevant camp staff',
        url: 'https://apps.education.gov.il/Mankal/Horaa.aspx?siduri=202',
        edition: 'published and in force 7.5.2014',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הפרטיות, התשמ"א-1981: s.3, "מידע בעל רגישות מיוחדת" includes data on a person\'s health; s.11 as amended, the notice (a legal duty or consent and the result of not consenting, the purpose, the controller\'s name and contact details, the recipients and the rights of access and correction)',
        url: 'https://www.nevo.co.il/law_html/law00/71631.htm',
        edition: 'נוסח עדכני ליום 11.10.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת',
        title: 'חוק הגנת הפרטיות (תיקון מס\' 13), התשפ"ד-2024: s.8 amends s.11 (adds "ומהי תוצאת אי־ההסכמה", (2א) and (4)); s.74(א), in force one year after publication',
        url: 'https://fs.knesset.gov.il/25/law/25_lsr_4810658.pdf',
        edition: 'ספר החוקים 3287, 14.8.2024, in force 14.8.2025',
        readOn: '2026-11-05',
      },
    ],
  },
  '/templates/hr-policy-acknowledgment-form-template': {
    topic: 'employment',
    status: 'pending',
    reason: 'Not yet compared with official texts. On 2026-11-21 (P08) the page\'s line on s.7(ב) of חוק למניעת הטרדה מינית was compared with Wikisource\'s consolidated copy, which is unofficial (revision 2901914), and matched. No official source is recorded yet; the official text awaits a person\'s read.',
    sources: [],
  },
  '/templates/industries/automotive_forms': {
    topic: 'sale-agreement',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'משרד התחבורה והבטיחות בדרכים',
        title: 'רישום שינוי בעלות ברכב (העברת בעלות ברכב): the service the hub links for the transfer itself, which Formy does not do',
        url: 'https://www.gov.il/he/service/ownership-vehicles-transfer',
        edition: 'עודכן 26.10.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.1, electronic, secure and certified signatures; s.2(א), when a signature that is not certified meets a signature requirement (the hub links it from its signature limit)',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  '/templates/industries/childcare_forms': {
    topic: 'health',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'הכנסת',
        title: 'חוק הפיקוח על מעונות יום לפעוטות, התשע"ט-2018: s.2 (מעון יום לפעוטות; "המשרד" was the Ministry of Labour, Welfare and Social Services), s.4(א) (no daycare without an operating or temporary licence) and the first schedule (seven toddlers)',
        url: 'https://fs.knesset.gov.il/20/law/20_lsr_518940.pdf',
        edition: 'ספר החוקים 2753, 31.10.2018',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת',
        title: 'חוק התקנת מצלמות לשם הגנה על פעוטות במעונות יום לפעוטות (תיקון), התשפ"ה-2024, s.4: amendment No. 4 to the Daycare Supervision Law, "המשרד" and "השר" become the Ministry and Minister of Education. KNS_IsraelLaw(2075532) shows no later publication of the supervision law',
        url: 'https://fs.knesset.gov.il/25/law/25_lsr_5168572.pdf',
        edition: 'ספר החוקים 3312, 14.11.2024',
        readOn: '2026-11-05',
      },
      {
        authority: 'משרד החינוך',
        title: 'נוהל רישוי מעונות יום לפעוטות: the daycare file (items 6 and 8: the toddlers\' names, ID numbers, birth dates and group, the parents\' names and contact details, a printed list of the toddlers with a food allergy) kept for 7 years',
        url: 'https://meyda.education.gov.il/files/MinhalRishuyBakaraAchifa/rishoy/daycare/daycare-kicensing-proc.pdf',
        edition: 'תמוז תשפ"ג, July 2023',
        readOn: '2026-11-05',
      },
      {
        authority: 'משרד החינוך',
        title: 'הוראת קבע 0382, הצהרת בריאות שנתית: s.2.2.2 (the kindergarten head makes sure every parent filled in the health declaration; no further declaration or medical document may be required; a chronic condition adds an official, signed document from the doctor)',
        url: 'https://apps.education.gov.il/Mankal/Horaa.aspx?siduri=482',
        edition: 'published and in force 29.12.2022',
        readOn: '2026-11-05',
      },
      {
        authority: 'משרד החינוך',
        title: 'הוראת קבע 0042, food allergies in schools and after-school programmes: ss.4.1, 4.2, 5.15 and 5.16',
        url: 'https://apps.education.gov.il/Mankal/Horaa.aspx?siduri=51',
        edition: 'published and in force 21.11.2017',
        readOn: '2026-11-05',
      },
      {
        authority: 'משרד החינוך',
        title: 'הוראת קבע 0043, activity hours in official education: ss.2.5.1 and 2.5.3 and appendix ב ("טופס אישור: הבאת ילדים לגן והחזרתם מהגן")',
        url: 'https://apps.education.gov.il/Mankal/Horaa.aspx?siduri=52',
        edition: 'published and in force 4.12.2017',
        readOn: '2026-11-05',
      },
      {
        authority: 'משרד החינוך',
        title: 'הוראת קבע 0390, נוהלי הבטיחות בגן הילדים: ss.6.4 (a sibling escort is approved in writing) and 6.6 (early release only to a parent or someone with the parents\' approval)',
        url: 'https://apps.education.gov.il/Mankal/Horaa.aspx?siduri=490',
        edition: 'published and in force 1.3.2023',
        readOn: '2026-11-05',
      },
      {
        authority: 'משרד החינוך',
        title: 'הוראת קבע 0470, אקלים חינוכי מיטבי: part ו, photographing pupils during educational activity needs the parents\' written consent (quoted)',
        url: 'https://apps.education.gov.il/Mankal/Horaa.aspx?siduri=588',
        edition: 'published and in force 2.2.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת',
        title: 'חוק הגנת הפרטיות (תיקון מס\' 13), התשפ"ד-2024: its amendment of s.3 of the main law (health data is "מידע בעל רגישות מיוחדת") and of s.11 (what a request for personal data must tell the person), in force a year after publication, 14.8.2025. KNS_IsraelLaw(2000234) shows no later publication',
        url: 'https://fs.knesset.gov.il/25/law/25_lsr_4810658.pdf',
        edition: 'ספר החוקים 3287, 14.8.2024',
        readOn: '2026-11-05',
      },
    ],
  },
  '/templates/industries/human_resources_forms': {
    topic: 'employment',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: TAX_AUTHORITY,
        title: 'circular 2026-000058, rules for producing an electronic Form 101 for 2026: section ב.1 (an employer filling Form 101 electronically must use a system the Tax Authority approved; no declaration to the Authority is needed) and section ג (the 30 software houses approved for 2026; Formy is not among them)',
        url: 'https://www.gov.il/BlobFolder/service/itc-application-for-electronic-101/he/IncomeTax_employers-info-120126-1.pdf',
        edition: '12.1.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  '/templates/industries/real_estate_forms': {
    topic: 'rental',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'הכנסת',
        title: 'חוק השכירות והשאילה (תיקון), התשע"ז-2017, ס"ח תשע"ז 1028: ss.25ב, 25ז(ג), 25ח(ב), 25י(ה) and 25יב(א) as the hub quotes them, and the exceptions in 25טו (a holiday flat, three months or less with no option to extend, rent above NIS 20,000 a month as updated)',
        url: 'https://fs.knesset.gov.il/20/law/20_lsr_389390.pdf',
        edition: 'ספר החוקים 2649, 19.7.2017',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת',
        title: 'חוק לעניין ועדות הכנסת (תיקוני חקיקה והוראת שעה), התשפ"ג-2023, s.48: amendment No. 2, which only renames the approving Knesset committee and leaves the quoted sections alone',
        url: 'https://fs.knesset.gov.il/25/law/25_lsr_1783627.pdf',
        edition: 'ספר החוקים 3016, 9.2.2023',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת',
        title: 'חוק התוכנית הכלכלית (תיקוני חקיקה ליישום המדיניות הכלכלית לשנת התקציב 2026), התשפ"ו-2026, s.24: amendment No. 3, which replaces 25י(א) and adds a guarantee from another licensed provider to 25י(ב), leaving 25י(ה) alone',
        url: 'https://fs.knesset.gov.il/25/law/25_lsr_12224370.pdf',
        edition: 'ספר החוקים 3510, 31.3.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת',
        title: 'KNS_IsraelLaw(2000596), the Knesset legislation database: the law was last amended in the publication of 31.3.2026',
        url: 'https://knesset.gov.il/Odata/ParliamentInfo.svc/KNS_IsraelLaw(2000596)',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.1, electronic, secure and certified signatures; s.2(א), when a signature that is not certified meets a signature requirement (the hub links it from its signature limit)',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  '/templates/industries/summer_camps_forms': {
    topic: 'health',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'הכנסת',
        title: 'חוק הקייטנות (רישוי ופיקוח), התש"ן-1990: s.1 (ילד, קייטנה) and s.2 (no camp without a licence under the Business Licensing Law), s.6(א) (the education minister\'s regulations) and s.7, which added s.2ג to the Business Licensing Law (exemption by order, with the Knesset education committee\'s approval). The hub no longer says the education minister grants that exemption: in the Business Licensing Law the order is the minister of that law\'s, which s.2ג(ב2) as amended in 2025 sets apart from the education minister',
        url: 'https://fs.knesset.gov.il/12/law/12_lsr_210769.pdf',
        edition: 'as published, 21.6.1990',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת',
        title: 'KNS_IsraelLaw(2000516), the Knesset legislation database: the camps law has no publication after 21.6.1990, so it has not been amended',
        url: 'https://knesset.gov.il/Odata/ParliamentInfo.svc/KNS_IsraelLaw(2000516)',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת',
        title: 'חוק רישוי עסקים (תיקון מס\' 39), התשפ"ה-2025, s.1: adds s.2ג(ב1), the statutory licensing exemption for a continuation camp of a youth movement, children and youth organisation or touring group the Ministry of Education supports, in the buildings it lists, and s.2ג(ב2)',
        url: 'https://fs.knesset.gov.il/25/law/25_lsr_5630587.pdf',
        edition: 'ספר החוקים 3366, 2.2.2025',
        readOn: '2026-11-05',
      },
    ],
  },
  '/templates/israeli-government-forms': {
    topic: 'tax',
    status: 'checked',
    checkedOn: '2026-11-12',
    checkedBy: 'agent',
    // Each card's own source is its GOV_FORM_HUB_CHECKS entry in
    // ./gov-form-sources.js, whose officialUrl and edition these repeat. The Tax
    // Authority sources keep their 2026-11-05 read (wave 2). The National
    // Insurance and Employment Service sources were read on 2026-11-12, except
    // Divuhach and personal100 (the 102 and 100 cards), which that read did not
    // cover. The self-employed sources (batch B2) were read the same day: the
    // 6101, 672, 6127 and 6124 form pages and PDFs in the morning, and the
    // self-employed, debt and 6134 pages and the 6134 PDF in the evening. The
    // online services the cards link (govforms.gov.il,
    // b2b.btl.gov.il) were not opened: each card describes its service from the
    // National Insurance page that lists it.
    sources: [
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 101: the service page and the form it links. Who fills it in, within a week of starting work and again at the start of each tax year, a change declared within a week, and the electronic 101 systems the Tax Authority approves',
        url: 'https://www.gov.il/he/service/itc101',
        edition: '11.2025',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 106: the service page and the form. What the annual certificate reports and that it backs a refund request',
        url: 'https://www.gov.il/he/service/itc-106',
        edition: '1.2026',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'תיאום מס מקוון: the online coordination for the current tax year only, the certificates it issues for employers and payers, and form 116',
        url: 'https://www.gov.il/he/service/tax-coordination-online',
        edition: '12.2024',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 119: the service page and the form. 1,700 hours of vocational study, the credit points per degree for those who finished from 2023, from the tax year after the studies, a request each year, attached to form 101 or made in tax coordination',
        url: 'https://www.gov.il/he/service/itc119',
        edition: '11.2024',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 135: the service page and the form for tax year 2025. Who may use it, online in full from tax year 2019 or printed through פניות הציבור or at an office, six years back, and the 106 forms to attach',
        url: 'https://www.gov.il/he/service/itc135',
        edition: '1.2026',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 1345: the service page and the form. The s.131ד conditions and thresholds, attached to the online annual report, or within 60 days of an opinion received later; VAT, customs and purchase tax within 60 days of the year\'s end',
        url: 'https://www.gov.il/he/service/itc1345',
        edition: '10.2021',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'פקודת מס הכנסה [נוסח חדש], s.131ד(ז)(2), with the form\'s notes (10.2021, para 3) re-read the same day: the 1345 card\'s thresholds, income above 3 million excluding income under s.89, or income under s.89 (the notes: "רווחי הון") above 1.5 million when the opinion concerns it. The service page\'s "תמורה" is not followed',
        url: 'https://www.nevo.co.il/law_html/law00/84255.htm',
        edition: 'נוסח עדכני ליום 27.09.2026',
        readOn: '2026-11-06',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 1346: the service page and the income tax form for tax year 2025. The s.131ה thresholds for income tax and for VAT, customs and excise, and the 60-day deadlines',
        url: 'https://www.gov.il/he/service/itc1346',
        edition: '1.2026',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 5329: the service page and the form. Who files it, the documents to attach and the three ways to hand it in',
        url: 'https://www.gov.il/he/service/itc5329',
        edition: '8.2017',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 2542: the service page, read in a headless browser (last updated 15.11.2020), and the form it links. Who may ask, the payment types the form lists, filed signed at the tax office that holds the file by appointment, and the decision recorded in the withholding certificates system rather than posted',
        url: 'https://www.gov.il/he/service/itc2542',
        edition: '5.2002',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 2279א: the service page and the form. A linked representative registers in the dedicated application; anyone else hands in the form with original signatures at an office',
        url: 'https://www.gov.il/he/service/itc2279a',
        edition: '8.2020',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'הודעה על פרישה (טופס 161): the page and the form. Parts א, ב and ג from 1.1.2024, the full form to the assessing officer and the employee, and the digital system for leaving a job',
        url: 'https://www.gov.il/he/pages/notice-of-retirement',
        edition: '1.2024',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'שידור דוחות 126 ו-856: online only, over the internet or the representatives\' portal, and approved in the submission approval system',
        url: 'https://www.gov.il/he/pages/report126',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'הדוח השנתי לשנת 2025 ליחיד: who files, online or through פניות הציבור for those exempt from online filing, the 2025 deadlines (29.5.2026 on paper, 30.6.2026 online), and form 1301',
        url: 'https://www.gov.il/he/pages/reporting-and-payment-2025-annual-tax-report-for-individuals',
        edition: '1.2026',
        readOn: '2026-11-05',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'בל/250 מתן טיפול רפואי לנפגע בעבודה - שכיר: the form page and the form. First treatment for a salaried employee in a work accident; the employer, or someone it appoints, fills in every detail, signs and hands it over only after a work accident, and pays for the treatment if it was handed over unlawfully; the employee goes to their health fund (the emergency room or the nearest doctor only for urgent first aid); not the 211 claim and not recognition of the accident; PDF only, no time limit stated',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/Work_Disability_and_Dependants_forms/Pages/matanTipul.aspx',
        edition: '07.2026',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'בל/283 טיפול רפואי לנפגע בעבודה - עצמאי: the form page and the form. First treatment for a self-employed person registered as such, who fills it in, signs the declaration (the health fund may charge if the claim is not recognised) and hands it to their health fund; PDF only',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/Work_Disability_and_Dependants_forms/Pages/tipulREfuiLeatzmaii.aspx',
        edition: '05.2010',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'בל/284 הצהרת המעסיק על פגיעה בעבודה: the form page and the form. The employer fills in and signs it (in a self-employed claim, the claimant); the injury and the wages in the 4 months before work stopped; attached to the 211 claim when filed online or when a paper claim lacks information; PDF, no channel stated',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/Work_Disability_and_Dependants_forms/Pages/bl284.aspx',
        edition: '08.2021',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: '501 תביעת מעסיק להחזרת תגמולי מילואים: the form page and the form. The employer that paid claims it back with the 6-month wage table; the form says the 3010, or the 3021 from the town major, must be attached; no channel in the form and no deadline on the page or in the form',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/Reserve_Service_forms/Pages/501%20-%20%D7%AA%D7%91%D7%99%D7%A2%D7%AA%20%D7%9E%D7%A2%D7%A1%D7%99%D7%A7%20%D7%9C%D7%94%D7%97%D7%96%D7%A8%D7%AA%20%D7%AA%D7%92%D7%9E%D7%95%D7%9C%D7%99%20%D7%9E%D7%99%D7%9C%D7%95%D7%90%D7%99%D7%9D.aspx',
        edition: '04.2023',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'מעסיק עובד המשרת במילואים (מידע למעסיק): paper claims go to the branch that runs the employer\'s contributions account, "מוקדם ככול האפשר"; no deadline',
        url: 'https://www.btl.gov.il/benefits/Reserve_Service/Pages/%D7%9E%D7%99%D7%93%D7%A2%20%D7%9C%D7%9E%D7%A2%D7%A1%D7%99%D7%A7.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'מעסיקים שהעובדים שלהם יצאו למילואים (חרבות ברזל): every employer is exempt from attaching the 3010, and the online system for employers with up to 10 reservists, subject to conditions (form 100 sent for the service month)',
        url: 'https://www.btl.gov.il/HaravotBarzel1/KizbeotHB/MiloeimHB/Pages/MasikimMiloeim.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'מעסיקים - מילואים (שאלות ותשובות): the 3010 exemption covers service periods during the war; employers whose payroll systems transmit claims keep transmitting them and need not send the 3010 or the claim by mail',
        url: 'https://www.btl.gov.il/About/faq/HarvotBarzelOuestions/MiloeimQ/MasikimMilQ/Pages/default.aspx',
        readOn: '2026-11-12',
      },
      // The 102 and 100 cards keep their 2026-11-05 read: the 2026-11-12 read
      // did not cover these two pages.
      {
        authority: NATIONAL_INSURANCE,
        title: 'דיווח חודשי ותשלום: the employer\'s monthly report and payment, by the 15th for the month before',
        url: 'https://www.btl.gov.il/Insurance/Maasik/MToshavYisrael/DivuahVetashlum/Pages/Divuhach.aspx',
        readOn: '2026-11-05',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'דיווח פרטני חודשי (קובץ 100): reported online only since the s.355 amendment, alongside the 102 report, the paper 102 used for payment only with report code 12, and early pension payers',
        url: 'https://www.btl.gov.il/Insurance/Maasik/Pages/personal100.aspx',
        readOn: '2026-11-05',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'שליחת טופס 126 חציוני: employers and early-pension payers report on form 126, online only; the file matches the income tax file with National Insurance fields; three dates (18 July, 18 January, 30 April)',
        url: 'https://www.btl.gov.il/Insurance/Maasik/Pages/Tofes126.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'טפסי אבטלה: form 1514, the employer\'s confirmation of the period, the reason work stopped and the wages (page 1 not needed when downloaded); the claim online or by hand through the document-sending service',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/unemployment_forms/Pages/default.aspx',
        edition: '11.2017',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'בל/1514 אישור המעסיק על תקופת ההעסקה ועל השכר (PDF): the branch\'s cover letter, and wages for at least 12 of the 18 months before work stopped, including the last',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/Documents/t1514.pdf',
        edition: '11.2017',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'בל/1500 תביעה לדמי אבטלה (PDF): the instruction sheet\'s ways to send it (online; by hand through the document-sending service; by mail, fax or the branch\'s service box), and pages 5-6, the employer\'s confirmation, or a separate בל/1514',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/Documents/t1500.pdf',
        edition: '05.2026',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'איך מגישים תביעה לדמי אבטלה: 6 payslips and the employer\'s signed and stamped letter on the reason and date; if form 100 was not sent, the employer\'s confirmation or payslips for 12 of the 18 months; within 12 months of the first Employment Service visit',
        url: 'https://www.btl.gov.il/benefits/Unemployment/Pages/submit.aspx',
        edition: '05.2026',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'תנאי הזכאות לדמי אבטלה: dismissed, left of one\'s own will, or put on unpaid leave by the employer; unpaid leave of the worker\'s own choice is not eligible',
        url: 'https://www.btl.gov.il/benefits/Unemployment/Pages/zakaut.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'בל/252 הפניה למתנדב, on "למי הסמכות להפנות מתנדבים": the bodies that may refer, the referral filled in before the volunteering starts, valid for a year at most, the wartime pre-registration instead of the form; the form\'s chapter 13 note',
        url: 'https://www.btl.gov.il/benefits/Volunteer_Rights/Pages/%D7%9C%D7%9E%D7%99%20%D7%94%D7%A1%D7%9E%D7%9B%D7%95%D7%AA%20%D7%9C%D7%94%D7%A4%D7%A0%D7%95%D7%AA%20%D7%9E%D7%AA%D7%A0%D7%93%D7%91%D7%99%D7%9D.aspx',
        edition: '12.2009',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'בל/253 בקשה לקבלת אישור כגוף ציבורי המוסמך להפנות מתנדבים: the page and the form. The conditions, the attachments, where to send it (email, the document-sending service or fax), and the Minister of Labor\'s approval',
        url: 'https://www.btl.gov.il/benefits/Volunteer_Rights/Pages/%D7%94%D7%92%D7%A9%D7%AA%20%D7%91%D7%A7%D7%A9%D7%94%20%D7%9C%D7%A7%D7%91%D7%9C%D7%AA%20%D7%90%D7%99%D7%A9%D7%95%D7%A8%20%D7%9B%D7%92%D7%95%D7%A3%20%D7%A6%D7%99%D7%91%D7%95%D7%A8%D7%99.aspx',
        edition: '09.2024',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'הגדרת מתנדב: the referring body fills in the referral before the volunteering starts, and keeping a copy is recommended',
        url: 'https://www.btl.gov.il/benefits/Volunteer_Rights/Pages/%D7%94%D7%92%D7%93%D7%A8%D7%AA%20%D7%9E%D7%AA%D7%A0%D7%93%D7%91.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'הגשת תביעות וטפסים און-ליין: the rows for 676 (the employer\'s questionnaire), 699 (stopping employing workers; its description says closing the deductions file), 754 (no description), 6134, 6101 ("דין וחשבון שנתי": for a self-employed person and for someone who does not work, with or without income), 672 (בקשה לתיקון מקדמות), and the power of attorney for a representative connected to the representation system',
        url: 'https://www.btl.gov.il/%d7%98%d7%a4%d7%a1%d7%99%d7%9d%20%d7%95%d7%90%d7%99%d7%a9%d7%95%d7%a8%d7%99%d7%9d/tfassim-mekuvanim/Pages/default.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'בל/6101 דין וחשבון רב שנתי: the form page and its PDF (T6101.pdf). Opening a collection file and reporting changes, the online form and the PDF, and the fax to the branch with the ID number on every page',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/insurance_forms/Pages/6101%20-%20%20%D7%93%D7%99%D7%9F%20%D7%95%D7%97%D7%A9%D7%91%D7%95%D7%9F%20%D7%A8%D7%91%20%D7%A9%D7%A0%D7%AA%D7%99.aspx',
        edition: '06.2026',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'פתיחת תיק עצמאי בביטוח לאומי: notify "מיד עם תחילת העבודה"; with no Tax Authority file, both files open in one digital process on the Tax Authority\'s site; with one, form 6101, online or on paper through the document-sending service',
        url: 'https://www.btl.gov.il/Insurance/National%20Insurance/type_list/Self_Employed/Pages/howtoregister.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'סגירת תיק עצמאי בביטוח לאומי: notify "מיד עם סיום עבודתך כעצמאי"; the file is closed with form 6101',
        url: 'https://www.btl.gov.il/Insurance/National%20Insurance/type_list/Self_Employed/Pages/close.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'בני זוג העובדים בעסק משותף: a request to split the income between them, at the branch or with form 6101',
        url: 'https://www.btl.gov.il/Insurance/National%20Insurance/type_list/Self_Employed/Pages/%d7%91%d7%a0%d7%99-%d7%96%d7%95%d7%92-%d7%94%d7%a2%d7%95%d7%91%d7%93%d7%99%d7%9d-%d7%91%d7%a2%d7%a1%d7%a7-%d7%9e%d7%a9%d7%95%d7%aa%d7%a3.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'בל/672 בקשה לתיקון מקדמות: the form page and its PDF (t672.pdf). Who files it, "עד 4 פעמים במהלך השנה", the four grounds under regulation 4(א), no later than 31 December of the same year, and the warning that benefits may change',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/insurance_forms/Pages/672%20-%20%D7%91%D7%A7%D7%A9%D7%94%20%D7%9C%D7%AA%D7%99%D7%A7%D7%95%D7%9F%20%D7%9E%D7%A7%D7%93%D7%9E%D7%95%D7%AA.aspx',
        edition: '10.2025',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'תיקון מקדמות: once a calendar quarter, only after a change of at least 10% in income, supporting documents as the form lists, and the routes (the site or the branch nearest home)',
        url: 'https://www.btl.gov.il/Insurance/National%20Insurance/type_list/Self_Employed/Pages/tikun.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'בל/6127 בקשה להקמת הרשאה לחיוב חשבון בנק: the form page and its PDF (T6127.pdf). Handed in at the bank branch or on the bank\'s website, never sent to National Insurance, at least 5 business days to take effect, and PDF only',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/meyatzgim/Pages/6127%20-%20%D7%94%D7%95%D7%A8%D7%90%D7%94%20%D7%9C%D7%97%D7%99%D7%95%D7%91%20%D7%97%D7%A9%D7%91%D7%95%D7%9F.aspx',
        edition: '06.2018',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'איך משלמים? (עובד עצמאי): the bank standing order (6127) charged on the 22nd for the previous month, a date that can move for Saturdays and holidays; the card standing order (6124) sent to the insurance and collection department at the branch nearest home or through the site, charged on the date agreed with the card company; a standing order collects only the monthly payments or debts under a payment arrangement',
        url: 'https://www.btl.gov.il/Insurance/National%20Insurance/type_list/Self_Employed/Pages/howtopay.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'בל/6124 הוראה לחיוב חשבון באמצעות כרטיס אשראי: the form page and its PDF (T6124.pdf). For paying the advances by credit card; PDF only, no online form',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/insurance_forms/Pages/Form6124.aspx',
        edition: '07.2019',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'חוב בדמי ביטוח: the self-employed and people who do not work who have a contribution debt are charged fines and indexation',
        url: 'https://www.btl.gov.il/Insurance/payments/Pages/default.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'חובות עובדים עצמאיים ומי שאינם עובדים: fines and indexation on contributions not paid on time, a waiver on a reasoned request for special reasons, the reduction conditional on paying the rest of the debt, the four routes, and interest on instalments',
        url: 'https://www.btl.gov.il/Insurance/payments/Pages/chovatsmaLoved.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'בל/6134 בקשה לביטול/הפחתת קנסות והצמדה: the form page and its PDF (t6134.pdf). For a self-employed person or someone who does not work; a reasoned request with the matching documents; the PDF also covers assessment differences and spreading a debt',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/forms/insurance_forms/Pages/6134%20-%20%D7%91%D7%A7%D7%A9%D7%94%20%D7%9C%D7%91%D7%99%D7%98%D7%95%D7%9C%D7%94%D7%A4%D7%97%D7%AA%D7%AA%20%D7%A7%D7%A0%D7%A1%D7%95%D7%AA%20%D7%95%D7%94%D7%A6%D7%9E%D7%93%D7%94.aspx',
        edition: '11.2022',
        readOn: '2026-11-12',
      },
      {
        authority: 'שירות התעסוקה',
        title: 'טפסים: form 53, "טופס פרסום משרה בשירות התעסוקה", offered as PDF and Word; the PDF (jobformnag.pdf) prints no number or edition and does not say where to send it',
        url: 'https://www.taasuka.gov.il/about/kaforms/',
        readOn: '2026-11-12',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'פקודת מס הכנסה [נוסח חדש]: s.131ד (expert opinions, form 1345), s.131ה (reportable positions, form 1346) and s.166(ב) (the employer\'s online annual report, form 126, by 30 April after the tax year)',
        url: 'https://www.nevo.co.il/law_html/law00/84255.htm',
        edition: 'נוסח עדכני ליום 27.09.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'תקנות מס הכנסה (ניכוי ממשכורת ומשכר עבודה), התשנ"ג-1993: reg. 13(א), the 106 certificate by 31 March after the tax year or on the day employment ends',
        url: 'https://www.nevo.co.il/law_html/law01/255_163.htm',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.2 (when an electronic signature meets a requirement to sign), s.3(א) (admissibility) and the first schedule',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  '/templates/job-application-form-template': {
    topic: 'employment',
    status: 'pending',
    reason: 'Not yet compared with official texts. On 2026-11-21 (P08) the page\'s lines were compared with Wikisource\'s consolidated copies, which are unofficial: חוק שוויון ההזדמנויות בעבודה ss.2(א), 2(ג) and 2א (revision 3023936); every line matched. The official texts still await a person\'s read.',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק שוויון ההזדמנויות בעבודה, התשמ"ח-1988',
        url: 'https://www.nevo.co.il/law_html/law00/5016.htm',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הפרטיות, התשמ"א-1981',
        url: 'https://www.nevo.co.il/law_html/law00/71631.htm',
      },
    ],
  },
  '/templates/job-interview-evaluation-form-template': {
    topic: 'employment',
    status: 'pending',
    reason: 'Not yet compared with its sources under the scorecard.',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק שוויון ההזדמנויות בעבודה, התשמ"ח-1988',
        url: 'https://www.nevo.co.il/law_html/law00/5016.htm',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הפרטיות, התשמ"א-1981',
        url: 'https://www.nevo.co.il/law_html/law00/71631.htm',
      },
    ],
  },
  '/templates/joint-account-opening-form-template': {
    topic: 'legal',
    status: 'pending',
    reason: 'Not yet compared with official texts. On 2026-11-21 (P08) the page\'s lines on the shared house were compared with Wikisource\'s consolidated copy of חוק המקרקעין, which is unofficial (revision 2962167): ss.64 and 65, and ss.15(א) and 16(ד) of the model bylaws in its schedule; every line matched. The two wrong claims (version history) are gone. The official text still awaits a person\'s read.',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק המקרקעין, התשכ"ט-1969',
        url: 'https://www.nevo.co.il/law_html/law00/72897.htm',
      },
    ],
  },
  '/templates/leave-request-form-template': {
    topic: 'employment',
    status: 'pending',
    reason: 'Not yet compared with its sources under the scorecard. No official source recorded yet.',
    sources: [],
  },
  '/templates/legal-matter-client-enquiry-form-template': {
    topic: 'legal',
    status: 'pending',
    reason: 'Not yet compared with its sources under the scorecard. 1 claim still needs verification. No official source recorded yet.',
    sources: [],
  },
  '/templates/loan-application-form-template': {
    topic: 'other',
    status: 'pending',
    reason: 'Not yet compared with its sources under the scorecard. 1 claim still needs verification.',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הפרטיות, התשמ"א-1981',
        url: 'https://www.nevo.co.il/law_html/law00/71631.htm',
      },
    ],
  },
  '/templates/mortgage-pre-approval-application-template': {
    topic: 'other',
    status: 'pending',
    reason: 'Not yet compared with its sources under the scorecard. 3 claims still need verification.',
    sources: [
      {
        authority: 'בנק ישראל',
        title: 'בנק ישראל',
        url: 'https://www.boi.org.il',
      },
    ],
  },
  // Compared on 2026-11-06, when the alumni, charity and entertainment
  // newsletters merged into this page. Both amendments were read against the
  // current consolidated text of s.30א, where every point below still stands.
  '/templates/newsletter-subscription-and-updates-preferences-template': {
    topic: 'legal',
    status: 'checked',
    checkedOn: '2026-11-06',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'הכנסת (רשומות, ספר החוקים)',
        title: 'חוק התקשורת (בזק ושידורים) (תיקון מס׳ 40), התשס"ח-2008, ס"ח 2153: s.30א(ב), explicit prior consent of the recipient, in writing, to advertising by email or SMS; s.30א(ד), the recipient may refuse at any time; s.30א(ה), the word "פרסומת" at the start and, in email, in the subject, the sender\'s name, address and contact details, the right to refuse with a simple way to do it and, in email, a valid web address for refusals; s.30א(י)(1), exemplary damages of up to 1,000 ₪ per message sent knowingly',
        url: 'https://fs.knesset.gov.il/17/law/17_lsr_299991.pdf',
        edition: 'ס"ח 2153, 1.6.2008',
        readOn: '2026-11-06',
      },
      {
        authority: 'הכנסת (רשומות, ספר החוקים)',
        title: 'חוק התקשורת (בזק ושידורים) (תיקון מס׳ 63), התשע"ו-2016, ס"ח 2578: donation requests become "דבר פרסומת"; s.30א(ב1), an עמותה or a חברה לתועלת הציבור may email a donation request without prior consent unless the recipient refused; s.30א(ה)(1)(א), the words "בקשת תרומה" at the start and in the subject',
        url: 'https://fs.knesset.gov.il/20/law/20_lsr_348674.pdf',
        edition: 'ס"ח 2578, 16.8.2016',
        readOn: '2026-11-06',
      },
    ],
  },
  '/templates/overtime-request-authorization-form-template': {
    topic: 'employment',
    status: 'pending',
    reason: 'Not yet compared with its sources under the scorecard. The 2026-11 audit found 1 wrong or outdated claim (verdicts.json). No official source recorded yet.',
    sources: [],
  },
  '/templates/patient-registration-form-template': {
    topic: 'privacy',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הפרטיות, התשמ"א-1981: s.3, "מידע בעל רגישות מיוחדת" includes personal data on a person\'s health, medical information as the Patient\'s Rights Law defines it included; s.11 as amended, the notice (a legal duty or consent and the result of not consenting, the purpose, the controller\'s name and contact details, the recipients and their purposes, and the rights of access and correction)',
        url: 'https://www.nevo.co.il/law_html/law00/71631.htm',
        edition: 'נוסח עדכני ליום 11.10.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת',
        title: 'חוק הגנת הפרטיות (תיקון מס\' 13), התשפ"ד-2024: s.8 amends s.11 (adds "ומהי תוצאת אי־ההסכמה", (2א) and (4)); s.74(א), in force one year after publication',
        url: 'https://fs.knesset.gov.il/25/law/25_lsr_4810658.pdf',
        edition: 'ספר החוקים 3287, 14.8.2024, in force 14.8.2025',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק זכויות החולה, התשנ"ו-1996: s.13, informed consent and the medical information the caregiver gives for it; s.14(ב), consent to a First Schedule treatment is a written document with the gist of the explanation; s.19(א), confidentiality of all information about the patient; s.20(א)(1) and (ב), disclosure with the patient\'s consent, only as far as the matter needs',
        url: 'https://www.nevo.co.il/law_html/law00/71833.htm',
        edition: 'נוסח עדכני ליום 6.4.2025',
        readOn: '2026-11-05',
      },
      {
        authority: 'הרשות להגנת הפרטיות',
        title: 'מדריך מקצועי: תיקון מס\' 13 לחוק הגנת הפרטיות: the amendment in force from 14 August 2025',
        url: 'https://www.gov.il/he/pages/guide_tikon13_professional',
        edition: 'פורסם 14.08.2025, עודכן 21.08.2025',
        readOn: '2026-11-05',
      },
    ],
  },
  '/templates/patient-satisfaction-survey-template': {
    topic: 'health',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הפרטיות, התשמ"א-1981: s.3, "מידע אישי" is data on a person who can be identified with reasonable effort, directly or indirectly, and "מידע בעל רגישות מיוחדת" includes personal data on a person\'s health; s.11 as amended, the notice (a legal duty or consent and the result of not consenting, the purpose, the controller\'s name and contact details, the recipients and the rights of access and correction)',
        url: 'https://www.nevo.co.il/law_html/law00/71631.htm',
        edition: 'נוסח עדכני ליום 11.10.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת',
        title: 'חוק הגנת הפרטיות (תיקון מס\' 13), התשפ"ד-2024: s.8 amends s.11 (adds "ומהי תוצאת אי־ההסכמה", (2א) and (4)); s.74(א), in force one year after publication',
        url: 'https://fs.knesset.gov.il/25/law/25_lsr_4810658.pdf',
        edition: 'ספר החוקים 3287, 14.8.2024, in force 14.8.2025',
        readOn: '2026-11-05',
      },
    ],
  },
  '/templates/performance-evaluation-form-template': {
    topic: 'employment',
    status: 'pending',
    reason: 'Not yet compared with official texts. On 2026-11-21 the page\'s legal lines were compared with Wikisource\'s consolidated copies, which are unofficial, and every line matched: חוק הגנת הפרטיות ss.3, 11, 13 and 14 (revision 3088217) and חוק שוויון ההזדמנויות בעבודה s.2 (revision 3023936). The official texts still await a person\'s read.',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הפרטיות, התשמ"א-1981: s.3 ("מידע בעל רגישות מיוחדת": a personality assessment by a tool meant for it, including character traits and mental ability; health; family life; salary data), s.11 (the notice to a person asked for personal data), ss.13 and 14 (access and correction)',
        url: 'https://www.nevo.co.il/law_html/law00/71631.htm',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק שוויון ההזדמנויות בעבודה, התשמ"ח-1988: s.2 (no discrimination for, among other grounds, pregnancy, fertility treatment, parenthood, age or reserve duty, in pay, promotion and dismissal among others)',
        url: 'https://www.nevo.co.il/law_html/law00/5016.htm',
      },
    ],
  },
  // Compared on 2026-11-06 with the sections each request type rests on, the
  // deadlines in the inspection regulations, and the refusal notice of the
  // Communications Law. D1 read s.13(א) for the conversation-copy request the
  // same day; S re-read it before taking the request in.
  '/templates/personal-data-deletion-request-form-template': {
    topic: 'privacy',
    status: 'checked',
    checkedOn: '2026-11-06',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הפרטיות, התשמ"א-1981: s.3 ("מאגר מידע", behind the "לרוב" for a stored conversation), s.13(א) (inspection in person, by a representative authorised in writing or by a guardian; the basis of the inspection and conversation-copy requests and of the on-behalf sentence), s.13(ב) (in Hebrew, Arabic or English), s.14(א) (correcting or deleting information that is not correct, complete, clear or up to date) and s.17ו(ב), (ד) and (ה) (a written demand to delete from a direct-mail database, the written notice, and the magistrates\' court after 30 days); no section gives a general right to erasure',
        url: 'https://www.nevo.co.il/law_html/law00/71631.htm',
        edition: 'נוסח עדכני ליום 11.10.2026',
        readOn: '2026-11-06',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'תקנות הגנת הפרטיות (תנאים לעיון במידע וסדרי הדין בערעור על סירוב לבקשת עיון), התשמ"א-1981: reg. 1 (a written, signed inspection request), reg. 2(א) (an inspection date within 30 days of receipt, by printout or display; the 15-day extension), reg. 5 (a refusal within 21 days; silence counts as a refusal), reg. 7 (correction or deletion by registered letter; notifying whoever received the information in the previous three years; a refusal within 30 days; silence counts as a refusal), reg. 8 (an appeal to the magistrates\' court within 30 days of the refusal) and the Second Schedule (bring an identity card to the inspection)',
        url: 'https://www.nevo.co.il/law_html/law00/71632.htm',
        edition: 'נוסח עדכני ליום 18.09.2023',
        readOn: '2026-11-06',
      },
      {
        authority: 'הכנסת (רשומות, ספר החוקים)',
        title: 'חוק התקשורת (בזק ושידורים) (תיקון מס׳ 40), התשס"ח-2008, ס"ח 2153 עמ׳ 518-519: s.30א(ד) (a refusal notice at any time, in writing or the way the advertisement was sent, at the recipient\'s choice); the page names this as the enacted text',
        url: 'https://fs.knesset.gov.il/17/law/17_lsr_299991.pdf',
        edition: 'ס"ח 2153, 01.06.2008 (נוסח החקיקה)',
        readOn: '2026-11-06',
      },
    ],
  },
  // Compared on 2026-11-05 with s.3א of the Electronic Signature Law, and
  // with the cancellation rights of the Consumer Protection Law that a typed
  // cancellation policy cannot take away.
  '/templates/personal-trainer-agreement-form-template': {
    topic: 'signature-validity',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.3א (the party with the upper hand in designing the signing method, the "גורם מעצב", must prove the other party signed; it applies whatever the contract says, and not to a certified signature)',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הצרכן, התשמ"א-1981: s.14ג(ג) and (ו) (a distance sale of a service may be cancelled within 14 days), s.14ג1(ג) (four months for a person with a disability, a senior citizen or a new immigrant, when the deal included a conversation), s.14ה(ב) (cancellation fee capped at 5% or 100 shekels, whichever is lower), s.13א1 with item 2 of the fourth schedule (a fixed-term fitness-institute subscription may be cancelled at any time, effective a month after written notice) and s.36 (the law applies despite any waiver or contrary agreement)',
        url: 'https://www.nevo.co.il/law_html/law00/70305.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  '/templates/pest-control-log-form-template': {
    topic: 'other',
    status: 'pending',
    reason: 'Not yet compared with official texts. Since 2026-11-21 (P08) the page states no licensing rule: the claim that pest control needs a licence from the Ministry of Environmental Protection waits for a person to read the ministry\'s page on www.gov.il, which agents do not read. The wrong reminder claim is gone.',
    sources: [
      {
        authority: 'gov.il',
        title: 'gov.il, אתר השירותים והמידע הממשלתי',
        url: 'https://www.gov.il',
      },
    ],
  },
  '/templates/photo-video-publication-consent-form-template': {
    topic: 'privacy',
    status: 'checked',
    checkedOn: '2026-11-06',
    checkedBy: 'agent',
    note: 'Sections 33 and 35 are read in the law as enacted. The consolidated text on Wikisource (read 2026-11-06), which marks each amendment from 2011 to 2026 on the sections it changed, marks neither.',
    sources: [
      {
        authority: 'הכנסת',
        title: 'חוק זכות יוצרים, התשס"ח-2007: s.33, the creator is the first owner of the copyright, subject to the chapter; s.35(א), in a commissioned work the creator, unless agreed otherwise; s.35(ב), in a commissioned portrait or photo of a family or other private event, whoever commissioned it, unless agreed otherwise',
        url: 'https://fs.knesset.gov.il/17/law/17_lsr_300007.pdf',
        edition: 'ספר החוקים 2119, 25.11.2007',
        readOn: '2026-11-06',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הפרטיות, התשמ"א-1981: s.1, no invasion of privacy without consent; s.2(6), using a person\'s name, nickname, image or voice for profit is an invasion of privacy; s.3, "הסכמה" is informed consent, express or implied',
        url: 'https://www.nevo.co.il/law_html/law00/71631.htm',
        edition: 'נוסח עדכני ליום 11.10.2026',
        readOn: '2026-11-06',
      },
    ],
  },
  '/templates/pre-task-safety-assessment-form-template': {
    topic: 'employment',
    status: 'pending',
    reason: 'Not yet compared with its sources under the scorecard. The 2026-11 audit found 1 wrong or outdated claim (verdicts.json). 1 claim still needs verification. No official source recorded yet.',
    sources: [],
  },
  // Compared on 2026-11-06 with every law the page cites, read on Nevo, and
  // with the Tax Authority's own record of the VAT rate. The page used to cite
  // Wikisource; it now links these texts.
  // Compared again on 2026-11-07 (batch A8, docs/seo/decision-log/
  // 2026-11-07-helpful-content-a8-follow-ups.md): the exempt dealer's 0 VAT
  // now quotes the VAT Law's s.31(3), below. What the page says Morning does
  // with an issued document follows Morning's help pages, read by script that
  // day (www.greeninvoice.co.il, whose robots.txt allows all): change-invoice
  // (an issued document can't change), tax-invoice-cancel (a tax invoice is
  // credited with a credit invoice) and proforma-invoice-cancel (a quote or a
  // deal invoice is closed, not credited). The page lists them as Morning's
  // pages; they are not official sources, so they aren't listed here.
  '/templates/price-quote-form-template': {
    topic: 'tax',
    status: 'checked',
    checkedOn: '2026-11-07',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק החוזים (חלק כללי), התשל״ג-1973: s.2 (an offer shows the will to contract and is definite enough to be accepted), s.3(ב) (an offer that fixes a time for acceptance cannot be withdrawn once it reaches the offeree), s.4(1) (it lapses when rejected or when the time for acceptance passes), s.6(ב) (a term that silence is acceptance has no effect), s.8(א) (acceptance within the time set, or within a reasonable time), s.9 (a late acceptance is a new offer), s.11 (acceptance with an addition, limit or change is a new offer) and s.25(ב1) (where a contract is open to more than one reading and one party had the advantage in drafting it, the reading against that party is preferred). Read again on Wikisource\'s consolidated copy, revision 2974735, on 21.11 (unofficial, since Nevo is a host agents no longer read); every rule above matches',
        url: 'https://www.nevo.co.il/law_html/law00/71888.htm',
        edition: 'נוסח עדכני ליום 07.01.2026',
        readOn: '2026-11-06',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הצרכן, התשמ"א-1981: s.17ד (a consumer is quoted only the total price), s.14ג(א) (what a dealer discloses before a distance sale, starting with the dealer\'s name, identity number and address) and s.14ג(ג) (the consumer may cancel within 14 days, on the conditions the section sets). Read again on Wikisource\'s consolidated copy, revision 3099046, on 21.11 (unofficial, since Nevo is a host agents no longer read); every rule above matches',
        url: 'https://www.nevo.co.il/law_html/law00/70305.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-06',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.3א (the "גורם מעצב" who relies on the other party\'s electronic signature must prove that party signed; not for a certified signature). Read again on Wikisource\'s consolidated copy, revision 3085795, on 21.11 (unofficial, since Nevo is a host agents no longer read); every rule above matches',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-06',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הפרטיות, התשמ"א-1981: s.11 (the notice to a person asked for personal data: a legal duty or consent and the result of refusing, the purpose, the controller\'s name and contact details, the recipients and why, and the rights of access and correction). Read again on Wikisource\'s consolidated copy, revision 3088217, on 21.11 (unofficial, since Nevo is a host agents no longer read); every rule above matches',
        url: 'https://www.nevo.co.il/law_html/law00/71631.htm',
        edition: 'נוסח עדכני ליום 11.10.2026',
        readOn: '2026-11-06',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'היסטוריית שיעורי מס ערך מוסף: "1.1.25 עלה המע"מ ל-18%"',
        url: 'https://www.gov.il/he/pages/vat-history',
        edition: 'עודכן 26.12.2024',
        readOn: '2026-11-06',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'הוראת פרשנות 01/2025, העלאת שיעור המע"מ מ-17% ל-18%: under צו מס ערך מוסף (שיעור המס על עסקה ועל יבוא טובין) (תיקון), התשפ"ד-2024, the rate is 18% from 1 January 2025',
        url: 'https://www.gov.il/BlobFolder/dynamiccollectorresultitem/represent-info-051224-2/he/vat_represent-info-051224-2.pdf',
        edition: '5.12.2024',
        readOn: '2026-11-06',
      },
      {
        authority: 'הכנסת (מאגר החקיקה)',
        title: 'חוק מס ערך מוסף, התשל"ו-1975: s.31(3) (among the transactions exempt from tax, "עסקאות של עוסק פטור", except a sale of real estate, or of equipment that isn\'t real estate whose input tax was deducted when it was bought), quoted in the exempt dealer\'s example. The text was read on Wikisource (its /wiki/ page, last edited 9.7.2026). The page links the Knesset\'s law page for readers; its latest publication was checked in the Knesset\'s OData (KNS_IsraelLaw 2001068) on 7.11.2026. Read again on Wikisource, revision 3023702, on 21.11; the page now links that copy',
        url: 'https://main.knesset.gov.il/Activity/Legislation/Laws/Pages/LawPrimary.aspx?lawitemid=2001068',
        edition: 'פרסום אחרון ברשומות 31.3.2026 (מאגר החקיקה של הכנסת); the text read in Wikisource\'s consolidated copy, with amendments up to ס"ח תשפ"ו 405',
        readOn: '2026-11-07',
      },
    ],
  },
  '/templates/product-return-and-exchange-form-template': {
    topic: 'legal',
    status: 'pending',
    reason: 'Not yet compared with its sources under the scorecard. 2 claims still need verification. No official source recorded yet.',
    sources: [],
  },
  '/templates/rental-agreement-form-template': {
    topic: 'rental',
    status: 'checked',
    checkedOn: '2026-11-04',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק השכירות והשאילה, התשל"א-1971 (ss. 25א–25טו and the Second Schedule)',
        url: 'https://www.nevo.co.il/law_html/law00/5149.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-04',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001 (ss. 2, 3, 3א)',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-04',
      },
    ],
  },
  '/templates/rental-enquiry-application-form-template': {
    topic: 'rental',
    status: 'no-claims',
    checkedOn: '2026-11-04',
    checkedBy: 'agent',
    note: 'A form for collecting enquiries about one rental property before there is a contract: what it collects, what it deliberately does not ask for (ID, payslips, family status and the like) and what it does not do (no approval, no screening, no contract).',
    sources: [],
  },
  '/templates/rental-extension-addendum-form-template': {
    topic: 'rental',
    status: 'checked',
    checkedOn: '2026-11-04',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001 (s. 3(א))',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-04',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק השכירות והשאילה, התשל"א-1971 (ss. 25י, 25יב, 25טו)',
        url: 'https://www.nevo.co.il/law_html/law00/5149.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-04',
      },
      {
        authority: 'הכנסת',
        title: 'חוק הערבות, התשכ"ז-1967, as published (s. 5(ב))',
        url: 'https://fs.knesset.gov.il/6/law/6_lsr_209115.pdf',
        edition: 'ספר החוקים התשכ"ז, עמ\' 46; s. 5 not amended since',
        readOn: '2026-11-04',
      },
    ],
  },
  '/templates/rental-property-condition-inspection-form-template': {
    topic: 'rental',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק השכירות והשאילה, התשל"א-1971 (s. 25ג and the Second Schedule, items 3 and 7; s. 25טו)',
        url: 'https://www.nevo.co.il/law_html/law00/5149.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-04',
      },
    ],
  },
  '/templates/residents-meeting-protocol-form-template': {
    topic: 'legal',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק המקרקעין, התשכ"ט-1969 (ss. 58, 62, 64, 71-73, 77א-77ג; the standard bylaws in the Schedule, ss. 1, 5-16)',
        url: 'https://www.nevo.co.il/law_html/law00/72897.htm',
        edition: 'נוסח עדכני ליום 08.07.2024',
        readOn: '2026-11-05',
      },
    ],
  },
  // Compared on 2026-11-06, when the alumni scholarship merged into this page:
  // it now tells a committee that adds income questions what the notice before
  // them has to say.
  '/templates/scholarship-application-form-template': {
    topic: 'privacy',
    status: 'checked',
    checkedOn: '2026-11-06',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הפרטיות, התשמ"א-1981: s.11 as amended, the notice to a person asked for personal data (a legal duty or consent and the result of not consenting, the purpose, the controller\'s name and contact details, the recipients and the purpose of passing the data on, and the rights of access and correction)',
        url: 'https://www.nevo.co.il/law_html/law00/71631.htm',
        edition: 'נוסח עדכני ליום 11.10.2026',
        readOn: '2026-11-06',
      },
      {
        authority: 'הכנסת',
        title: 'חוק הגנת הפרטיות (תיקון מס\' 13), התשפ"ד-2024: s.8 amends s.11 (adds "ומהי תוצאת אי־ההסכמה", (2א) and (4))',
        url: 'https://fs.knesset.gov.il/25/law/25_lsr_4810658.pdf',
        edition: 'ספר החוקים 3287, 14.8.2024, in force 14.8.2025',
        readOn: '2026-11-06',
      },
    ],
  },
  // Written and compared on 2026-11-10. The licence section and its FAQ answer
  // were compared with the law as published in ספר החוקים on the Knesset's
  // site (below); the page also links Nevo's consolidated text for readers.
  // Until 2026-11-14 the page also relayed three Ministry of Labor pages on
  // www.gov.il (its guide, the licence request service and the contractor
  // database). www.gov.il refused the scripted reads of 2026-11-10, and the
  // pages came only through web_fetch and through gov.il's content API sent
  // with gov.il's own Origin and Referer, so they were not permitted reads
  // (docs/seo/official-forms/hosts.md). On 2026-11-14 the page dropped what
  // only those pages said (that the ministry issues the licence, the
  // database and the service page), and this record dropped them; the
  // licence rule now rests on sections 10א and 10ב as read below.
  // The non-solicitation, insurance and employer-employee notes state no
  // rule: they say the template doesn't decide those questions, and the tax
  // certificates link to the vendor registration page instead of being
  // explained here.
  '/templates/subcontractor-agreement-form-template': {
    topic: 'employment',
    status: 'checked',
    checkedOn: '2026-11-14',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'הכנסת (רשומות, ספר החוקים)',
        title: 'חוק ההתייעלות הכלכלית (תיקוני חקיקה ליישום התכנית הכלכלית לשנים 2009 ו-2010), התשס"ט-2009, s.136 (חוק העסקת עובדים על ידי קבלני כוח אדם, תיקון מס\' 6), pp.244 to 246: s.1 adds "קבלן שירות" (one whose business is giving a service in a field of the second schedule, through its employees, at another\'s), s.10א (the licensing provisions apply to a service contractor; the Minister may exclude types of contractors or services) and the second schedule (1. שמירה ואבטחה, 2. ניקיון); s.137, in force 1.1.2010',
        url: 'https://fs.knesset.gov.il/18/law/18_lsr_301061.pdf#page=90',
        edition: 'ספר החוקים 2203, 23.7.2009',
        readOn: '2026-11-10',
      },
      {
        authority: 'הכנסת (רשומות, ספר החוקים)',
        title: 'חוק העסקת עובדים על ידי קבלני כוח אדם (תיקון מס\' 8), התשע"א-2011, p.979: adds s.10ב, (א) no one receives a service from a service contractor or engages it for one unless it holds a licence and gave them a copy, (ב) not an individual receiving it other than for a business, a profession or a public service; s.3, in force 1.1.2012',
        url: 'https://fs.knesset.gov.il/18/law/18_lsr_300961.pdf',
        edition: 'ספר החוקים 2305, 20.7.2011',
        readOn: '2026-11-10',
      },
      {
        authority: 'הכנסת (רשומות, ספר החוקים)',
        title: 'חוק למניעת הסתננות ולהבטחת יציאתם של מסתננים מישראל (תיקוני חקיקה והוראות שעה) (תיקון), התשע"ז-2017 (תיקון מס\' 11), p.327: replaces the end of s.10ב(א); a service contractor still has to hold a licence and give a copy of it',
        url: 'https://fs.knesset.gov.il/20/law/20_lsr_366894.pdf',
        edition: 'ספר החוקים 2595, 10.1.2017',
        readOn: '2026-11-10',
      },
      {
        authority: 'הכנסת',
        title: 'KNS_IsraelLaw 2000487, חוק העסקת עובדים על ידי קבלני כוח אדם, התשנ"ו-1996: in force, latest publication 7.1.2019 (תיקון מס\' 12, ספר החוקים 2774, p.153, which adds s.9א on crane operators and leaves the sections above as they were)',
        url: 'https://knesset.gov.il/Odata/ParliamentInfo.svc/KNS_IsraelLaw(2000487)',
        edition: 'LatestPublicationDate 2019-01-07',
        readOn: '2026-11-10',
      },
    ],
  },
  // Written on 2026-11-25 (gap templates batch). Under the 2026-11-21 P06
  // decision ("Law texts: Wikisource") the page relays no law: the laws were
  // read only in Wikisource's consolidated copies, as background, so the page
  // states no legal rule and ships 'no-claims'
  // (docs/seo/decision-log/2026-11-25-gap-templates.md).
  '/templates/annual-activity-registration-form-template': {
    topic: 'signature-validity',
    status: 'no-claims',
    checkedOn: '2026-11-25',
    checkedBy: 'agent',
    sources: [],
    note: 'A yearly registration form for classes, clubs and youth programs with the organiser\'s own rules, a read acknowledgement and a drawn signature. The page covers how the form, its logic, the PDF, the responses table, duplication, re-filling and the optional signing round work, and the signed-documents quota per plan, all checked in the code. It states no rule of law, cites no law or section and links none: the privacy notice and the rules are placeholders the organiser fills in, and the page says Formy does not verify the signer\'s identity, is not a certifying authority and issues no electronic certificate, does not characterise the signature\'s legal weight, and sends the wording, the rules and both-parents questions to the organiser\'s legal adviser.',
  },
  // Written on 2026-11-25. Under the 2026-11-21 P06 decision ("Law texts:
  // Wikisource") the page relays no law: the Electronic Signature Law was read
  // only in Wikisource's consolidated copy as background, and nothing from it
  // is on the page. It describes the product and sends legal questions to a
  // lawyer.
  '/templates/two-party-agreement-form-template': {
    topic: 'signature-validity',
    status: 'no-claims',
    checkedOn: '2026-11-25',
    checkedBy: 'agent',
    note: 'A general agreement between a business and one other party: the business writes the terms in text blocks (headings and placeholders, no ready-made clauses), the other party fills in their details and signs, and the business signs after them in a signing round; prefilling per counterparty, the signed PDF, what Formy records with a signature (time, IP address, browser, a fingerprint of the answers, the signing log) and what it does not do (not a certifying authority, issues no certificate, does not verify identity or authority to sign, gives no legal advice, promises no validity). It states no rule of law, quotes no statute and does not characterise the signature\'s legal weight; the legal weight of a signature, documents that may need another way of signing, and the terms themselves go to a lawyer.',
    sources: [],
  },
  // Written on 2026-11-25. Under the 2026-11-21 P06 decision ("Law texts:
  // Wikisource") the page relays no law: the Electronic Signature Law was read
  // only in Wikisource's consolidated copy as background, and nothing from it
  // is on the page. It describes the product and sends legal questions to a
  // lawyer.
  '/templates/contract-addendum-form-template': {
    topic: 'signature-validity',
    status: 'no-claims',
    checkedOn: '2026-11-25',
    checkedBy: 'agent',
    note: 'An addendum to an agreement already signed: it names the original agreement, its date and the parties, the business writes only the sections that change or are added (placeholders, no clause text) and the effective date, the other party signs and the business signs after them in a signing round; prefilling per counterparty, the signed PDF and the signing-completion certificate, and what it does not do (not a certifying authority, issues no certificate, does not identify the signer, does not read the original agreement or link to it, gives no legal advice, promises no validity). It states no rule of law, quotes no statute and does not characterise the signature\'s legal weight; what the original agreement requires of a change, and the weight of the signed addendum, go to the reader\'s agreement and a lawyer.',
    sources: [],
  },
  // Compared on 2026-11-06, when the account closure request template merged
  // into this page and brought the cancellation rules its record asked for.
  '/templates/subscription-cancellation-request-form-template': {
    topic: 'legal',
    status: 'checked',
    checkedOn: '2026-11-06',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הצרכן, התשמ"א-1981: s.14ט(א) (the ways a consumer may give notice of cancellation: orally by phone or at the place of business unless the law requires writing, registered mail, email, fax if the business has one, and online for a deal that can be made online), s.14ט(ב) (a dedicated, prominent cancellation link on the home page for a deal that can be made online), s.14ט(ג) (the notice gives the consumer\'s name and ID number) and s.13ד(ג) (a continuing transaction ends within three business days of the notice, six from posting for registered mail, unless the consumer names a later date; supply and charging stop then)',
        url: 'https://www.nevo.co.il/law_html/law00/70305.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-06',
      },
    ],
  },
  // 2026-11-12, lane F (official forms; batch W-letters). Every rule on the
  // page was compared in Wikisource's consolidated texts, which are
  // unofficial. The page links each section with the date it was read, and
  // says once that the text is not the official one. National Insurance's
  // claim page, its claim form (בל/1500) and form בל/1514 were read that day.
  // The page links the official texts, link only, in its note on the text
  // read: the four laws' entries in the national legislation database (the
  // links their Wikisource pages print in their title boxes) and the two
  // Nevo texts, which #termination-letter-severance also links. Nobody read
  // them for these sections, so they carry no readOn. The 1983 regulations
  // have no official link (their Wikisource page names none), so they appear
  // only in reason. The Tax Authority's form 161 page is linked for readers;
  // no claim rests on it, so it is not a source.
  '/templates/termination-letter-template': {
    topic: 'employment',
    status: 'pending',
    reason: 'On 2026-11-12 every rule on the page was compared with Wikisource\'s consolidated texts, which are unofficial: the Notice Law (חוק הודעה מוקדמת לפיטורים ולהתפטרות), ss.1, 2, 3, 4, 5, 6(א), 7(א), 8, 10, 12 and 13(ב), revision oldid=2967527; the Women\'s Work Law, s.9(א), (ג)(1), (1א), (2), (3), (ה) and (ז), oldid=3084933; the Discharged Soldiers (Return to Work) Law, s.41א(א1), (ב), (ג), (ה) and s.41א2(א), (ב), (ה), (ח), oldid=3087095; the Severance Pay Law, ss.1(א), 9, 11(א), 12(א) and 14, oldid=3008085, with regs 1-2 of the 1983 wage-earner regulations, oldid=2928355; the Wage Protection Law, ss.1, 9, 12 and 20, oldid=2966245; and the Income Tax Ordinance, ss.9(7א)(א), 120א, 120ב(א) and 120ב(ה), oldid=3080806. The National Insurance paragraph and FAQ 3\'s National Insurance sentence were compared that day with the claim page, the claim form (בל/1500) and form בל/1514 below. The 13,750 NIS ceiling for 2024-2027 rests on the editorial note on s.9(7א) in Wikisource\'s text and on the freeze in s.120ב(ה)(1); the dates of the temporary provision in s.41א2(ה) rest on an editorial note; s.41א2(ה)(3)(ג) breaks off in Wikisource\'s text. The severance calculator\'s sentence on tax above the ceiling and the form 161 options, and the glossary\'s definition of form 161, were not compared with a source. The official texts still await a person\'s read.',
    sources: [
      {
        authority: 'הכנסת (מאגר החקיקה)',
        title: 'חוק הודעה מוקדמת לפיטורים ולהתפטרות, התשס"א-2001: ss.1, 2, 3, 4, 5, 6(א), 7(א), 8, 10, 12 and 13(ב) (notice in writing and what it states; the notice periods; the notice period without work; pay for notice not given; the written confirmation at the end of employment). The law\'s entry in the national legislation database, as its Wikisource page links it; not yet read',
        url: 'https://main.knesset.gov.il/apps/legislation/main/laws/2000283',
      },
      {
        authority: 'הכנסת (מאגר החקיקה)',
        title: 'חוק עבודת נשים, התשי"ד-1954: s.9(א), (ג)(1), (1א), (2), (3), (ה) and (ז) (dismissal in pregnancy, in the birth-and-parenting period and the 60 days after, and during fertility treatment; the notice count; the non-renewal of a fixed-term contract). The law\'s entry in the national legislation database, as its Wikisource page links it; not yet read',
        url: 'https://main.knesset.gov.il/apps/legislation/main/laws/2001135',
      },
      {
        authority: 'הכנסת (מאגר החקיקה)',
        title: 'חוק החיילים המשוחררים (החזרה לעבודה), התש"ט-1949: s.41א(א1), (ב), (ג), (ה) and s.41א2(א), (ב), (ה), (ח) (dismissal because of, during and after reserve service; the notice count; the non-renewal of a fixed-term contract; the protection for a reservist\'s spouse or the other parent, and its temporary provision). The law\'s entry in the national legislation database, as its Wikisource page links it; not yet read',
        url: 'https://main.knesset.gov.il/apps/legislation/main/laws/2000302',
      },
      {
        authority: 'הכנסת (מאגר החקיקה)',
        title: 'חוק פיצויי פיטורים, התשכ"ג-1963: ss.1(א), 9, 11(א), 12(א) and 14 (who is entitled; the end of a fixed-term contract; a resignation that counts as dismissal; the rate for a monthly-salaried employee; fund payments in place of severance). The law\'s entry in the national legislation database, as its Wikisource page links it; not yet read',
        url: 'https://main.knesset.gov.il/apps/legislation/main/laws/2001162',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת השכר, התשי"ח-1958: s.1 ("שכר מולן", "היום הקובע"), s.9 (monthly pay at the end of the month), s.12 (the last wage) and s.20(א), (ב), (ה) (severance: the due date; delayed after 15 days; linkage on days 16-30; linkage plus 20% a month after day 30; the provident-fund exception)',
        url: 'https://www.nevo.co.il/law_html/law01/090_001.htm',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'פקודת מס הכנסה [נוסח חדש]: s.9(7א)(א)(1)-(2) (the exemption on a retirement grant, up to a ceiling per year of work), s.120א ("הנחות סוציאליות") and s.120ב(א), (ה) (indexation every 1 January; none on 1 January 2025-2027; again on 1 January 2028)',
        url: 'https://www.nevo.co.il/law_html/law00/84255.htm',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'איך מגישים תביעה? - אבטלה: listed with no condition, the employer\'s confirmation of the reason and the date work stopped, signed and stamped; if the employer did not transmit form 100 (the wage data), the employer\'s confirmation of the period of employment and the wages',
        url: 'https://www.btl.gov.il/benefits/Unemployment/Pages/submit.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'תביעה לדמי אבטלה, בל/1500 (PDF): a letter on stopping work only when the employer did not transmit form 100 and cannot; the employer\'s confirmation of the period of employment and the wages is pages 5 and 6 of the form or a separate form, בל/1514',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/Documents/t1500.pdf',
        edition: 'בל/1500 (05.2026)',
        readOn: '2026-11-12',
      },
      {
        authority: NATIONAL_INSURANCE,
        title: 'אישור המעסיק על תקופת ההעסקה ועל השכר, בל/1514 (PDF): the edition linked from the page',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/Documents/t1514.pdf',
        edition: 'בל/1514 (11.2017)',
        readOn: '2026-11-12',
      },
    ],
  },
  // Compared on 2026-11-06. The laws' texts were read in Wikisource's
  // consolidated copies (/wiki/, which its robots.txt allows), and each one's
  // latest publication in the Knesset's legislation database (OData), whose
  // law pages the page now links. Wikisource's amendment lists reach that
  // publication for every law but the Labour Laws Enforcement Law, where
  // Wikisource is newer (ס"ח התשפ"ו, 539) and the Knesset record was last
  // updated on 15.9.2025. The withholding regulations have no Knesset page,
  // so the page names them with their gazette references and links the
  // Wikisource text it was compared with. The Tax Authority's certificate
  // service is linked for readers; its details (how many payees, when its
  // output is evidence, how often to check) wait for a browser read and the
  // page states none of them.
  // Compared again on 2026-11-07 (batch A8, docs/seo/decision-log/
  // 2026-11-07-helpful-content-a8-follow-ups.md): which payers the
  // regulations cover now comes from the payments order they point to (reg 1),
  // read in Wikisource's /wiki/ copy that day, with its latest amendment
  // checked in the Knesset's OData. Like the regulations, the order has no
  // Knesset page, so the page names it and links the copy it was read in. The
  // sole trader's details, the business-number help text and the bank-change
  // warning no longer state what no source said.
  '/templates/vendor-registration-form-template': {
    topic: 'tax',
    status: 'checked',
    checkedOn: '2026-11-07',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'הכנסת (מאגר החקיקה)',
        title: 'תקנות מס הכנסה (ניכוי מתשלומים בעד שירותים או נכסים), התשל"ז-1977, ק"ת 3695, עמ\' 1385: reg 1 ("תשלומים בעד שירותים או נכסים" as the payments order (צו מס הכנסה (קביעת תשלומים בעד שירותים או נכסים כהכנסה)) defines them), reg 2(א) (a payer deducts 20% from payments for services or assets, except payments up to the amount in s.2(ב) of the Public Bodies Transactions Law), reg 2(ב) (30% from a recipient who has not shown that he keeps books and files his returns), reg 3 (the assessing officer may allow a lower rate in writing) and reg 6 (by 20 March the payer gives each recipient form 0857 for the previous tax year). The record read is the latest amendment, (תיקון), התשע"ט-2018; the text was compared in Wikisource\'s consolidated copy, whose amendment list ends at ק"ת התשע"ט, 1308',
        url: 'https://knesset.gov.il/OdataV4/ParliamentInfo/KNS_SecondaryLaw(2154454)',
        edition: 'ק"ת 8104, עמ\' 1308, 7.11.2018 (התיקון האחרון במאגר החקיקה של הכנסת)',
        readOn: '2026-11-06',
      },
      {
        authority: 'הכנסת (מאגר החקיקה)',
        title: 'צו מס הכנסה (קביעת תשלומים בעד שירותים או נכסים כהכנסה), התשל"ז-1977, ק"ת 3695, עמ\' 1384: s.1, "תשלומים בעד שירותים או נכסים" are sums the payers it lists pay for services, assets or both; among them the State, a local authority, whoever must keep double-entry books and whoever\'s turnover exceeded the amount in Schedule A (תוספת א׳). The record read is the latest amendment with a publication date, (תיקון), התש"ף-2020; the text was compared in Wikisource\'s consolidated copy (its /wiki/ page, last edited 15.1.2026), whose amendment list ends at ק"ת התש"ף, 468',
        url: 'https://knesset.gov.il/OdataV4/ParliamentInfo/KNS_SecondaryLaw(2084271)',
        edition: 'ק"ת 8336, עמ\' 468, 29.1.2020 (the latest amendment with a publication date in the Knesset\'s legislation database; its records named (תיקון), התשע"ח-2017 and (תיקון), התשע"ט-2018 carry no publication details)',
        readOn: '2026-11-07',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת הפרטיות, התשמ"א-1981: s.3 ("אדם" does not include a corporation; "מידע בעל רגישות מיוחדת" includes a person\'s financial activity) and s.11 (the notice to a person asked for personal data: a legal duty or consent and the result of refusing, the purpose, the controller\'s name and contact details, the recipients and why, and the rights of access and correction)',
        url: 'https://www.nevo.co.il/law_html/law00/71631.htm',
        edition: 'נוסח עדכני ליום 11.10.2026',
        readOn: '2026-11-06',
      },
      {
        authority: 'הכנסת (מאגר החקיקה)',
        title: 'חוק התקשורת (בזק ושידורים), התשמ"ב-1982: s.30א, "דבר פרסומת" is a message sent commercially to encourage buying a product or service or spending money in another way, so orders and payment updates to a supplier are not advertising',
        url: 'https://main.knesset.gov.il/Activity/Legislation/Laws/Pages/LawPrimary.aspx?lawitemid=2000002',
        edition: 'פרסום אחרון ברשומות 28.7.2026 (מאגר החקיקה של הכנסת); compared in Wikisource\'s consolidated copy',
        readOn: '2026-11-06',
      },
      {
        authority: 'הכנסת (מאגר החקיקה)',
        title: 'חוק עסקאות גופים ציבוריים, התשל"ו-1976: s.1 ("גוף ציבורי": the state, a budgeted body, a public institution, a public company traded on the stock exchange, and a body that one of the last three controls), s.2 (a certificate from an authorised official (פקיד מורשה), an accountant or a tax adviser that the supplier keeps the books it must keep and reports its income and transactions; a small deal is exempt, at an amount published in Reshumot), s.2ב (for the state and a budgeted body only: an affidavit on convictions under the Foreign Workers and Minimum Wage laws, and for guarding, cleaning or catering also the labour laws in the third schedule of the Labour Laws Enforcement Law) and s.2ב1 (an affidavit on fair representation of people with disabilities; a supplier with 100 or more employees also undertakes to approach the director-general of the Labour ministry)',
        url: 'https://main.knesset.gov.il/Activity/Legislation/Laws/Pages/LawPrimary.aspx?lawitemid=2001149',
        edition: 'פרסום אחרון ברשומות 16.8.2016 (מאגר החקיקה של הכנסת); compared in Wikisource\'s consolidated copy, whose amendment list ends at ס"ח התשע"ו, 1230',
        readOn: '2026-11-06',
      },
      {
        authority: 'הכנסת (רשומות, ספר החוקים)',
        title: 'חוק עסקאות גופים ציבוריים (תיקון מס\' 11), התשע"ו-2016, which added s.2ב1',
        url: 'https://fs.knesset.gov.il/20/law/20_lsr_348682.pdf',
        edition: 'ספר החוקים 2580, עמ\' 1230, 16.8.2016',
        readOn: '2026-11-06',
      },
      {
        authority: 'הכנסת (מאגר החקיקה)',
        title: 'חוק להגברת האכיפה של דיני העבודה, התשע"ב-2011: the first schedule\'s "שירות" (guarding and security, cleaning, and catering served to the orderer\'s employees) and the third schedule\'s labour laws',
        url: 'https://main.knesset.gov.il/Activity/Legislation/Laws/Pages/LawPrimary.aspx?lawitemid=2000722',
        edition: 'פרסום אחרון במאגר החקיקה של הכנסת 30.1.2025; compared in Wikisource\'s consolidated copy, whose amendment list ends at ס"ח התשפ"ו, 539',
        readOn: '2026-11-06',
      },
      {
        authority: 'הכנסת (מאגר החקיקה)',
        title: 'פקודת הראיות [נוסח חדש], התשל"א-1971: s.15, a written affidavit is valid evidence when the declarant was warned to tell the truth, on pain of the penalties in law; a judge, a religious judge, a state attorney, a lawyer or another person the section names gives the warning and certifies it on the affidavit. The Public Bodies Transactions Law gives "תצהיר בכתב" the meaning it has in this part of the Ordinance',
        url: 'https://main.knesset.gov.il/Activity/Legislation/Laws/Pages/LawPrimary.aspx?lawitemid=2000920',
        edition: 'פרסום אחרון ברשומות 10.7.2022 (מאגר החקיקה של הכנסת); compared in Wikisource\'s consolidated copy',
        readOn: '2026-11-06',
      },
    ],
  },
  // Compared on 2026-11-06, when the alumni volunteer sign-up merged into this
  // page and brought the check for roles with minors. Both Knesset texts were
  // read against the current consolidated text of sections 1 and 3, where every
  // point below still stands.
  // Compared again on 2026-11-12 (lane F, official forms, batch B1;
  // docs/seo/decision-log/2026-11-12-official-forms-btl.md). The wording of
  // ss.1, 3 and 13 was compared with Wikisource's consolidated text (oldid
  // 2924538; unofficial, so it is not listed below, which takes official hosts
  // only); neither Knesset PDF was re-read. The page now quotes s.3(א) and s.13
  // and states s.3(ד) and s.3(ה) in full. Whether the date in s.13, from which
  // s.3 applies to women, was ever set awaits a person's read of the official
  // text: the page quotes s.13 and says nothing either way. National
  // Insurance's volunteer pages and forms 252 and 253 were read on 2026-11-12,
  // and the page dates the wartime sentence it quotes.
  '/templates/volunteer-application-form-template': {
    topic: 'legal',
    status: 'checked',
    checkedOn: '2026-11-12',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'הכנסת (רשומות, ספר החוקים)',
        title: 'חוק למניעת העסקה של עברייני מין במוסד המכוון למתן שירות לקטינים, התשס"א-2001: s.1, "בגיר" is 18 or over, "עבודה" includes volunteering that allows regular contact with minors, and "מוסד" includes a school, a kindergarten, a youth movement, a youth culture and sports centre, a summer camp and a boarding school; s.3(א), an adult is not taken on before a police confirmation that nothing bars it; s.3(ד), the adult requests it with a certificate from the institution, or the institution requests it under the adult\'s power of attorney; s.3(ה), the confirmation is one issued in the year before the taking on',
        url: 'https://fs.knesset.gov.il/15/law/15_lsr_300405.pdf',
        edition: 'ס"ח התשס"א, עמ\' 509, נתקבל בכנסת 25.7.2001',
        readOn: '2026-11-06',
      },
      {
        authority: 'הכנסת (רשומות, ספר החוקים)',
        title: 'חוק למניעת העסקה של עברייני מין במוסד המכוון למתן שירות לקטינים (תיקון מס\' 2), התשס"ה-2005: renames the law "חוק למניעת העסקה של עברייני מין במוסדות מסוימים" and extends "עבודה" and "מוסד" to people with an intellectual or developmental disability',
        url: 'https://fs.knesset.gov.il/16/law/16_lsr_299659.pdf',
        edition: 'נתקבל בכנסת 10.1.2005',
        readOn: '2026-11-06',
      },
      {
        authority: 'הביטוח הלאומי',
        title: 'למי הסמכות להפנות מתנדבים: the bodies that may refer volunteers (a government ministry, National Insurance, a local authority, the Zionist Organisation, the Jewish Agency and any public body the Minister of Labour approved); the referring body fills in the volunteer referral before the volunteering starts; the referral is valid for one year at most; and the wartime sentence "בעקבות המלחמה, אינכם צריכים למלא טופס הפנייה לרישום מתנדב, וביטוח המתנדבים ייכנס לתוקף מרגע שבוצע רישום מראש"',
        url: 'https://www.btl.gov.il/benefits/Volunteer_Rights/Pages/%D7%9C%D7%9E%D7%99%20%D7%94%D7%A1%D7%9E%D7%9B%D7%95%D7%AA%20%D7%9C%D7%94%D7%A4%D7%A0%D7%95%D7%AA%20%D7%9E%D7%AA%D7%A0%D7%93%D7%91%D7%99%D7%9D.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: 'הביטוח הלאומי',
        title: 'הפניה למתנדב (PDF): the referring body\'s signed referral, given under chapter 13 (פרק יג\') of the National Insurance Law, which insures such volunteers "בדומה לביטוח החל על נפגעי עבודה"',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/Documents/T252.pdf',
        edition: 'בל/252 (12.2009)',
        readOn: '2026-11-12',
      },
      {
        authority: 'הביטוח הלאומי',
        title: 'הגשת בקשה לקבלת אישור כגוף ציבורי: a non-profit body that meets the conditions, among them at least 250 volunteers a year, applies to be approved as a public body that may refer volunteers, and National Insurance forwards the application to the Minister of Labour for approval',
        url: 'https://www.btl.gov.il/benefits/Volunteer_Rights/Pages/%D7%94%D7%92%D7%A9%D7%AA%20%D7%91%D7%A7%D7%A9%D7%94%20%D7%9C%D7%A7%D7%91%D7%9C%D7%AA%20%D7%90%D7%99%D7%A9%D7%95%D7%A8%20%D7%9B%D7%92%D7%95%D7%A3%20%D7%A6%D7%99%D7%91%D7%95%D7%A8%D7%99.aspx',
        readOn: '2026-11-12',
      },
      {
        authority: 'הביטוח הלאומי',
        title: 'בקשה לקבלת אישור כגוף ציבורי המוסמך להפנות מתנדבים לעניין פרק י"ג לחוק הביטוח הלאומי (PDF): the application form the page links',
        url: 'https://www.btl.gov.il/%D7%98%D7%A4%D7%A1%D7%99%D7%9D%20%D7%95%D7%90%D7%99%D7%A9%D7%95%D7%A8%D7%99%D7%9D/Documents/t253.pdf',
        edition: 'בל/253 (09.2024)',
        readOn: '2026-11-12',
      },
    ],
  },
  // Compared on 2026-11-05 with ss.3(א), 3(ב) and 3א of the Electronic
  // Signature Law, and with ss.1, 3 and 8 of the Contract for Work Law, which
  // the page now cites on a defect found after the work is handed over.
  '/templates/work-completion-confirmation-form-template': {
    topic: 'signature-validity',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s.3(א) (a signature\'s admissibility is not denied only because it is electronic), s.3(ב) (only a secure signature makes the message prima facie evidence that it was not changed and was signed with the identified means; a certified one also that its holder signed) and s.3א (the "גורם מעצב" must prove the other party signed; it applies whatever the contract says, and not to a certified signature)',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני ליום 30.09.2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת (רשומות, ספר החוקים)',
        title: 'חוק חוזה קבלנות, התשל"ד-1974: s.1 (a contract to do work or give a service for pay, the contractor not being the customer\'s employee), s.3 (the customer notifies the contractor of a defect a reasonable time after finding it or when he should have, and gives him a fair chance to fix it; otherwise he cannot rely on it unless the contractor knew of it) and s.8(א) (the law yields to special provisions of another law and to a contrary intent of the agreement). The law does not mention a completion confirmation, and the consolidated text on Wikisource lists no amendment since this publication',
        url: 'https://fs.knesset.gov.il/8/law/8_lsr_208384.pdf',
        edition: 'ס"ח תשל"ד עמ׳ 110 (1974)',
        readOn: '2026-11-05',
      },
    ],
  },
  // Rated not YMYL by the 2026-11 audit. It now states the employer's
  // hours-register duty and what the State's standard construction contract
  // says about the site diary, taken over from /blog/work-log-guide.
  '/templates/work-log-form-template': {
    topic: 'employment',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק שעות עבודה ומנוחה, התשי"א-1951 (s. 25(א), (א1))',
        url: 'https://www.nevo.co.il/law_html/law01/P225_001.htm',
        edition: 'נוסח עדכני ליום 18.09.2023',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק הגנת השכר, התשי"ח-1958 (ss. 24, 26ב and the Schedule, item 4)',
        url: 'https://www.nevo.co.il/law_html/law01/090_001.htm',
        edition: 'נוסח עדכני ליום 07.11.2025',
        readOn: '2026-11-05',
      },
      {
        authority: 'gov.il',
        title: 'משרד העבודה: חובת רישום שעות עבודה ומנוחה שבועית (who the duty applies to)',
        url: 'https://www.gov.il/he/pages/work-hours-documentation',
        edition: 'פורסם 18.01.2021',
        readOn: '2026-11-05',
      },
      {
        authority: 'gov.il',
        title: 'חוזה מדף 3210 של החשב הכללי לביצוע מבנה על ידי קבלן (s. 2, the work diary), as published by the Ministry of Defense',
        url: 'https://www.online.mod.gov.il/online2016/Documents/General/Binuy/Contract3210.pdf',
        edition: 'נוסח התשע"ח, אפריל 2019',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'תקנות הבטיחות בעבודה (עבודות בניה), התשמ"ח-1988 (reg. 1, "פנקס כללי")',
        url: 'https://www.nevo.co.il/law_html/law00/74821.htm',
        edition: 'נוסח עדכני ליום 16.10.2026',
        readOn: '2026-11-05',
      },
    ],
  },
  '/terms-conditions': {
    topic: 'legal',
    status: 'pending',
    reason: 'Not yet compared with its sources under the scorecard. The 2026-11 audit found 1 wrong or outdated claim (verdicts.json). No official source recorded yet.',
    sources: [],
  },
  // 2026-11-21, lane K (helpful content package P01). The hub states no rule
  // of its own and repeats only figures its tools' pages state (form 116's 47%):
  // it says which rule each tool follows and links the tool. The 2026-11 audit's wrong claim (the signature checker's card) was
  // fixed on 2026-11-13. What stays open is the electronic signature law's
  // official text, which no agent may read (docs/seo/official-forms/hosts.md).
  '/tools': {
    topic: 'signature-validity',
    status: 'pending',
    reason: 'On 2026-11-21 every line of the hub was compared with the tool page it describes; the hub states no rule of its own and repeats only figures its tools\' pages state (the 47% of form 116\'s calculator), and the signature checker\'s card no longer overstates the check (fixed 2026-11-13). The link to the electronic signature law is on /features/digital-signature, whose official text still awaits a person\'s read.',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
      },
    ],
  },
  // 2026-11-21, lane K (helpful content package P01): the page's VAT rules
  // were compared with Wikisource's consolidated texts, which are unofficial.
  '/tools/price-quote-generator': {
    topic: 'tax',
    status: 'pending',
    reason: 'Since 2026-11-21 the page cites its VAT rules from Wikisource\'s consolidated texts, which are unofficial: the VAT Law at revision oldid=3023702 (s.2 on who sets the rate, s.6 on a rise after the deal, s.30 on the zero rate, s.31(3) on an exempt dealer) and the rate order at revision oldid=2925592 (s.1, 18%). Wikisource carries no amending order, so the start date 1 January 2025 and the rate history keep their 2026-11-05 read of the Tax Authority\'s page and the two amending orders until 2027-02-03; a person\'s read of the official texts is due 2027-01-15.',
    sources: [
      {
        authority: 'רשות המסים',
        title: 'היסטוריית שיעורי מס ערך מוסף: 18% from 1 January 2025, 17% from 1 October 2015',
        url: 'https://www.gov.il/he/pages/vat-history',
        edition: 'updated 26.12.2024',
        readOn: '2026-11-05',
      },
    ],
  },
  // The 2026-11 audit rated the page not YMYL, but its section on the law
  // states rules (ss. 1, 2, 3, 3א and the First Schedule), so it is sourced.
  // The page lists the same sources from data/seo/signature-tools.js.
  '/tools/signature-maker': {
    topic: 'signature-validity',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: ss. 1 (the three kinds of electronic signature), 2, 3, 3א and the First Schedule',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני נכון ליום 30-09-2026',
        readOn: '2026-11-05',
      },
      {
        authority: 'הכנסת',
        title: 'Electronic Signature Law, Amendment 3, ספר החוקים 2696, 28.2.2018, p. 212: the current s. 2, s. 3א and the First Schedule',
        url: 'https://fs.knesset.gov.il/20/law/20_lsr_491449.pdf',
        edition: 'Amendment 3 (התשע"ח-2018), as published',
        readOn: '2026-11-05',
      },
    ],
  },
  // The page cites the two gov.il pages for how to verify a PDF signed in a
  // government online form and a Sign&Verify .signed file, and s. 1 of the law
  // for the terms "secure" and "certified"; it states no other rule. The page
  // lists the same sources from data/seo/signature-tools.js.
  '/tools/signature-verification': {
    topic: 'signature-validity',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: 'gov.il (מערך הדיגיטל הלאומי)',
        title: 'חתימה דיגיטלית: verifying a PDF signed in a government online form in the PDF reader, and installing the certificates when Acrobat Reader shows "Unknown"',
        url: 'https://www.gov.il/he/pages/digital_signature',
        edition: 'נהלים והנחיות, published 14.08.2016',
        readOn: '2026-11-05',
      },
      {
        authority: 'gov.il (מוקד מענה ממשלתי מרכזי)',
        title: 'פתרון תקלות בהתקנה, with the attached manual "מדריך לחתימה על קבצים בתוכנת החתימה Sign and Verify" (Sign&Verify 4.0): Windows 10 and 11, the XmlDSig profile, the .signed file and the verification option',
        url: 'https://www.gov.il/he/pages/solving_install_problems',
        edition: 'updated 20.04.2023; manual for version 4.0',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'חוק חתימה אלקטרונית, התשס"א-2001: s. 1, the definitions of a secure and a certified electronic signature',
        url: 'https://www.nevo.co.il/law_html/law00/72042.htm',
        edition: 'נוסח עדכני נכון ליום 30-09-2026',
        readOn: '2026-11-05',
      },
    ],
  },
  // The calculator, its tests and the page share lib/tools/tax-credit-points.js;
  // test/unit/tax-credit-points-calculator.test.ts checks these URLs against it.
  '/tools/tax-credit-points-calculator': {
    topic: 'tax',
    status: 'checked',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    sources: [
      {
        authority: TAX_AUTHORITY,
        title: 'מדריך הטבות במס להורים עם ילדים קטנים: the table "סיכום נקודות זיכוי ילדים לשנים 2026-2024", its notes and the 242 ₪ point value for 2024 to 2026',
        url: 'https://www.gov.il/he/pages/tax-benefits-for-parents-with-small-children',
        edition: 'עודכן 11.05.2026',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'לוח עזר לחישוב מס הכנסה ממשכורת ושכר עבודה 2026 (PDF): chapter ג (242 ₪ a month), the freeze of the indexed amounts for 2025 to 2027 and the temporary order for olim and veteran returning residents',
        url: 'https://www.gov.il/BlobFolder/generalpage/income-tax-monthly-deductions-booklet/he/generalInformation_income-tax-monthly-deductions-booklet_monthly-deductions-booklet-2026.pdf',
        edition: 'מעודכן לאפריל 2026, reissued after the law of 31.3.2026',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'טופס 101 (PDF): part ח, items 1 to 16, and the explanatory notes',
        url: 'https://www.gov.il/BlobFolder/service/itc101/he/Service_Pages_Income_tax_annual-report-2024_itc101.pdf',
        edition: 'מעודכן ל-11.2025',
        readOn: '2026-11-05',
      },
      {
        authority: 'נבו (מאגר החקיקה)',
        title: 'פקודת מס הכנסה [נוסח חדש], ss. 33א, 34, 35, 36, 36א, 37, 39א, 39ב, 40, 40א, 40ב and 45',
        url: 'https://www.nevo.co.il/law_html/law00/84255.htm',
        edition: 'נוסח עדכני ליום 27.09.2026',
        readOn: '2026-11-05',
      },
      {
        authority: TAX_AUTHORITY,
        title: 'דע זכויותיך וחובותיך 2025 (PDF): new immigrants (54 or 42 months), discharged soldiers and the point at 16 to 18',
        url: 'https://www.gov.il/BlobFolder/generalpage/income-tax-guide-knowyourright/he/Guides_IncomeTax_da-2025.pdf',
        edition: '2025 edition (page updated 05.07.2026)',
        readOn: '2026-11-05',
      },
    ],
  },
  '/tools/work-hours-calculator': {
    topic: 'employment',
    status: 'pending',
    reason: 'Rewritten in helpful content package P01 (2026-11-21): the wrong worked example is gone, the timesheet counts the short day and the 42-hour week, and known-answer tests cover it. Sections 1, 2, 3, 16, 17, 20 and 30 of the Hours of Work and Rest Law were compared with Wikisource (revision 3024233), which is not an official host. The 42-hour week, its 8.6 and 7.6 hour days and the night worker\'s 58 hours rest on Kol Zchut\'s account of the 2017 extension order, read 2026-11-04 and good until 2027-02-02; a person\'s read of the order is due 2027-01-15.',
    sources: [],
  },
  '/videos/digital-health-declaration': {
    topic: 'health',
    status: 'no-claims',
    checkedOn: '2026-11-05',
    checkedBy: 'agent',
    note: 'A screen recording of a parent health declaration for a class or a summer camp in Formy (open the template, add a required signature field, publish, the parent fills in and signs from a phone) and how the product handles it: the signed-document quota per plan, the protected questionnaire from Basic, and auto-deletion that skips signed declarations. It states no health rule and no legal requirement.',
    sources: [],
  },
  '/videos/signing-round-rental-agreement': {
    topic: 'rental',
    status: 'no-claims',
    checkedOn: '2026-11-04',
    checkedBy: 'agent',
    note: 'A screen recording of a signing round on a rental agreement in Formy (the landlord fills in and signs, the tenant signs from a link) and how the round works: recipients, participant limits per plan, reminders and link expiry.',
    sources: [],
  },
})

export const DATED_TITLES = Object.freeze({
  '/blog/form-101-explained': {
    year: '2026',
    basis: 'The 2026 tax year: the value of a point is chapter ג of the 2026 deductions booklet (242 ₪ a month, updated April 2026), the children\'s points are the Tax Authority\'s table for 2024 to 2026 (updated 11.05.2026), and the booklet notes that form 101 was updated for tax year 2026.',
    checkedOn: '2026-11-06',
  },
  '/blog/form-116-explained': {
    year: '2026',
    basis: 'The 2026 tax year: the two-employer example uses the monthly brackets of the 2026 deductions booklet (updated April 2026), and the page states the validity of 2026 coordination approvals and the 2026 section 44 income ceilings.',
    checkedOn: '2026-11-05',
  },
  '/templates/form-1346': {
    year: '2025',
    basis: 'The 2025 tax year: the page links the Tax Authority\'s 1346 forms for the 2025 annual report (income tax and VAT, updated 1.2026) and the 2025 positions lists (published 30.12.2025), and the title names the form for that year.',
    checkedOn: '2026-11-05',
  },
  '/templates/form-116': {
    year: '2026',
    basis: 'The 2026 tax year: the calculator and its worked example use the monthly brackets of the 2026 deductions booklet (updated April 2026), and the page states the validity of 2026 coordination approvals and the 2026 section 44 income ceilings.',
    checkedOn: '2026-11-05',
  },
  '/tools/tax-credit-points-calculator': {
    year: '2026',
    basis: 'The 2026 tax year: the value of a point is chapter ג of the 2026 deductions booklet (242 ₪ a month, updated April 2026), and the children\'s points are the Tax Authority\'s table for 2024 to 2026 (updated 11.05.2026).',
    checkedOn: '2026-11-05',
  },
})

export const getYmylPage = path => (typeof path === 'string' && Object.hasOwn(YMYL_PAGES, path) ? YMYL_PAGES[path] : null)

export const ymylPendingPaths = () => Object.entries(YMYL_PAGES)
  .filter(([, entry]) => entry.status === 'pending')
  .map(([path]) => path)
  .sort()
