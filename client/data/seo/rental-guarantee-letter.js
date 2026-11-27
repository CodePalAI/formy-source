// Single source of truth for the כתב ערבות לחוזה שכירות (a personal guarantee for the
// obligations of a residential tenant) legal text.
//
// Two consumers share this module, and they MUST stay in lockstep:
//   1. components/tools/RentalGuaranteeLetter.vue — the generator on
//      /blog/rental-guarantor-guide that fills the נוסח and offers Word / print / copy.
//   2. scripts/seo/build-rental-guarantee-pdf.mjs — renders the BLANK state to the
//      committed static files public/files/rental-guarantee-letter.pdf and .doc, the
//      downloads that 'כתב ערבות לשכירות', 'נוסח כתב ערבות' and 'כתב ערבות לדוגמה' ask for.
//
// test/unit/rental-guarantee-letter-contract.test.ts hashes buildPlainText(emptyForm()) and
// compares the committed .doc byte for byte, so the files cannot drift from the text.
//
// SSR NOTE: the component is NOT wrapped in <ClientOnly>, so everything here must be
// deterministic on an empty form: no Date, no browser API, and no Intl lookup unless the
// caller actually supplied a value.
//
// LEGAL SOURCES (read 2026-11-04):
//   חוק הערבות, התשכ"ז-1967, as published (ס"ח התשכ"ז עמ' 46,
//   https://fs.knesset.gov.il/6/law/6_lsr_209115.pdf). The Knesset's binding list for the
//   law (IsraelLawID 2000489) has four amending laws since; none touches ss. 3, 4, 5, 8, 13.
//   - ס' 3: a guarantee is created by the guarantor's undertaking once the creditor is told
//     of it, so the letter carries one signature, the guarantor's.
//   - ס' 4(ג): a guarantee whose scope is limited binds only within the limits, hence the
//     list of covered obligations and the cap.
//   - ס' 5(ב): a later agreement between debtor and creditor that increases the debt does
//     not change the guarantor's obligation, hence the period clause: an extension or a
//     rise binds the guarantor only if he signs it.
//   - ס' 8: the creditor may not demand from the guarantor before demanding from the
//     debtor, save the cases the section lists. The demand clause mirrors the section and
//     waives nothing.
//   - ס' 13: co-guarantors are jointly and severally liable within their common scope,
//     which is why the generator writes one letter per guarantor, each with its own cap.
//   חוק השכירות והשאילה, התשל"א-1971, ס' 25י(ב) (נבו, נוסח עדכני ליום 30.09.2026): the cap
//   covers securities "הכרוכה בהוצאה כספית לשוכר" (cash, a bank guarantee, a guarantee from a
//   licensed provider). A personal guarantee costs the tenant nothing, so the generator asks
//   for an agreed cap and never computes the statutory one.
// The ערב יחיד protections (chapter ב, first added in 1992 and replaced by
// חוק הערבות (תיקון מס' 2), התשנ"ח-1997, https://fs.knesset.gov.il/14/law/14_lsr_211444.pdf)
// apply only where the creditor lends in the ordinary course of business (ss. 18–19,
// "נושה"), not to a private landlord, so the letter does not cite them.
// Quoting statute is permitted: חוק זכות יוצרים, התשס"ח-2007 ס' 6.

export const DOC_TITLE = 'כתב ערבות לחוזה שכירות'
export const DOC_SUBTITLE = 'ערבות אישית לחיובי השוכר בחוזה שכירות למגורים'

// A blank line the reader fills by hand when a field is left empty, so the generated
// file doubles as a printable form.
export const BLANK = '____________'

export const OBLIGATIONS = Object.freeze([
  {
    id: 'coverRent',
    label: 'דמי השכירות',
    clause: 'דמי השכירות',
  },
  {
    id: 'coverCharges',
    label: 'תשלומים שוטפים: ארנונה, מים, חשמל, גז וועד בית',
    clause: 'התשלומים השוטפים שהשוכר חב בהם לפי חוזה השכירות, כגון ארנונה, מים, חשמל, גז ותשלומים לוועד הבית',
  },
  {
    id: 'coverRepairs',
    label: 'תיקון נזקים שהשוכר אחראי להם',
    clause: 'תיקון ליקויים ונזקים בדירה שהשוכר אחראי להם לפי חוזה השכירות, או עלות התיקון',
  },
  {
    id: 'coverVacating',
    label: 'פינוי הדירה בתום השכירות',
    clause: 'הסכומים שהשוכר יחויב בהם לפי חוזה השכירות אם לא יפנה את הדירה וישיב אותה למשכיר בתום תקופת השכירות',
  },
])

export const PERIOD_OPTIONS = Object.freeze([
  { id: 'lease', label: 'תקופת השכירות בלבד' },
  { id: 'extensions', label: 'גם הארכות לפי החוזה' },
  { id: 'blank', label: 'להשאיר למילוי ביד' },
])

export const emptyForm = () => ({
  guarantorName: '',
  guarantorId: '',
  guarantorAddress: '',
  guarantorPhone: '',
  landlordName: '',
  landlordId: '',
  tenantName: '',
  tenantId: '',
  propertyAddress: '',
  contractDate: '',
  leaseStart: '',
  leaseEnd: '',
  coverRent: true,
  coverCharges: true,
  coverRepairs: true,
  coverVacating: true,
  capAmount: '',
  period: 'lease',
  demandDeadline: '',
  signDate: '',
})

const formatDateHe = (value) => {
  if (!value) return ''
  try {
    return new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(value))
  } catch {
    return value
  }
}

const formatILS = (value) => {
  const n = Number(value)
  if (!Number.isFinite(n) || n <= 0) return ''
  return new Intl.NumberFormat('he-IL', { maximumFractionDigits: 2 }).format(n)
}

const filled = (value) => (String(value ?? '').trim() ? String(value).trim() : BLANK)
const filledDate = (value) => (value ? formatDateHe(value) : BLANK)
const filledAmount = (value) => (formatILS(value) || BLANK)

const ITEM_LETTERS = ['א', 'ב', 'ג', 'ד']

export const buildSigners = () => ['חתימת הערב']

export const buildClauses = (form) => {
  const out = []

  out.push(
    `אני הח"מ, ${filled(form.guarantorName)}, ת.ז. ${filled(form.guarantorId)}, מען: ${filled(form.guarantorAddress)}, ` +
    `טלפון: ${filled(form.guarantorPhone)} (להלן: "הערב"), נותן/ת כתב ערבות זה לטובת ${filled(form.landlordName)}, ` +
    `ת.ז. / ח.פ. ${filled(form.landlordId)} (להלן: "המשכיר"), להבטחת חיובי ${filled(form.tenantName)}, ` +
    `ת.ז. ${filled(form.tenantId)} (להלן: "השוכר"), לפי חוזה השכירות שנחתם ביום ${filledDate(form.contractDate)} ` +
    `בנוגע לדירה שבכתובת ${filled(form.propertyAddress)} (להלן: "חוזה השכירות").`,
  )

  out.push('קראתי את חוזה השכירות וקיבלתי העתק ממנו.')

  const covered = OBLIGATIONS.filter((o) => form[o.id])
  out.push(
    covered.length
      ? `אני ערב/ה לחיובים האלה של השוכר לפי חוזה השכירות: ${covered.map((o, i) => `(${ITEM_LETTERS[i]}) ${o.clause}`).join('; ')}.`
      : `אני ערב/ה לחיובים האלה של השוכר לפי חוזה השכירות: ${BLANK}.`,
  )

  out.push(
    `אחריותי לפי כתב ערבות זה מוגבלת לסכום כולל של ${filledAmount(form.capAmount)} ש"ח, לכל החיובים שבסעיף 3 יחד, ` +
    'לרבות ריבית, הפרשי הצמדה והוצאות.',
  )

  const term = `מיום ${filledDate(form.leaseStart)} עד יום ${filledDate(form.leaseEnd)}`
  out.push(
    form.period === 'extensions'
      ? `הערבות חלה על חיובי השוכר בתקופת השכירות, ${term}, וגם בהארכה של תקופת השכירות לפי חוזה השכירות, ובלבד ` +
        'שאחריותי הכוללת לא תעלה על הסכום שבסעיף 4. שינוי בחוזה השכירות שמגדיל את חיובי השוכר, כמו העלאת דמי ' +
        'השכירות, יחייב אותי רק אם אחתום עליו.'
      : form.period === 'blank'
        ? `הערבות חלה על חיובי השוכר בתקופה: ${BLANK}.`
        : `הערבות חלה על חיובי השוכר בתקופת השכירות, ${term}. הארכה של תקופת השכירות, ושינוי בחוזה השכירות ` +
          'שמגדיל את חיובי השוכר, יחייבו אותי רק אם אחתום עליהם.',
  )

  out.push(
    'המשכיר לא ידרוש ממני לקיים חיוב לפי כתב ערבות זה לפני שדרש את קיומו מהשוכר, אלא במקרים שבהם סעיף 8 לחוק ' +
    'הערבות, התשכ"ז-1967, מתיר זאת. דרישה ממני תהיה בכתב ותפרט את החיוב שלא קוים ואת הסכום הנדרש.',
  )

  out.push(
    `דרישה לפי כתב ערבות זה תימסר לי עד יום ${filledDate(form.demandDeadline)}. דרישה שנמסרה עד אותו יום ` +
    'תמשיך לחייב אותי גם אחריו.',
  )

  out.push(`ולראיה באתי על החתום ביום ${filledDate(form.signDate)}:`)

  return out
}

export const buildPreviewBody = (form) => {
  const clauses = buildClauses(form)
  return clauses.map((c, i) => (i === clauses.length - 1 ? c : `${i + 1}. ${c}`)).join('\n\n')
}

// The signing date is part of the closing line, so the signature block has no date of its own.
export const buildPlainText = (form) => `${DOC_TITLE}\n\n${buildPreviewBody(form)}\n\n` +
  buildSigners(form).map((s) => `${s}: ${BLANK}`).join('\n\n')

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;')

const DOC_STYLE = `
  @page { size: A4; margin: 20mm; }
  body { font-family: 'Rubik','Heebo','Assistant','Arial',sans-serif; color: #1f2937; line-height: 1.8; font-size: 12pt; }
  h1 { font-size: 17pt; text-align: center; margin: 0 0 4px; color: #111827; }
  .sub { text-align: center; font-size: 10pt; color: #6b7280; margin: 0 0 22px; }
  ol.clauses { padding-inline-start: 20px; margin: 0; }
  ol.clauses li { margin-bottom: 10px; }
  p.closing { margin-top: 18px; font-weight: 700; }
  table.signs { width: 50%; margin-top: 26px; border-collapse: collapse; }
  .sign-cell { padding: 0 12px; vertical-align: top; font-size: 10pt; color: #6b7280; }
  .sign-line { border-bottom: 1px solid #4b5563; height: 34px; }
  .note { margin-top: 26px; border-top: 1px solid #e5e7eb; padding-top: 10px; font-size: 9pt; color: #9ca3af; text-align: center; }
`

// mode: 'word'  → a .doc-friendly document with no chrome (Word/Docs/LibreOffice open it)
//       'print' → a screen document that opens the print dialog for "save as PDF"
//       'pdf'   → the exact page headless Chrome prints to public/files/*.pdf
export const buildDocHtml = (form, { mode = 'print' } = {}) => {
  const clauses = buildClauses(form)
  const body = clauses.slice(0, -1)
  const closing = clauses[clauses.length - 1]
  const clausesHtml = `<ol class="clauses">${body.map((c) => `<li>${escapeHtml(c).replace(/\n/g, '<br>')}</li>`).join('')}</ol>` +
    `<p class="closing">${escapeHtml(closing)}</p>`
  const signaturesHtml = buildSigners(form)
    .map((s) => `<td class="sign-cell"><div class="sign-line"></div><span>${escapeHtml(s)}</span></td>`)
    .join('')
  const isWord = mode === 'word'
  const isPrint = mode === 'print'

  return `<!doctype html>
<html lang="he" dir="rtl"${isWord ? ' xmlns:w="urn:schemas-microsoft-com:office:word"' : ''}>
<head>
<meta charset="utf-8">
<title>${escapeHtml(DOC_TITLE)}</title>
<style>${DOC_STYLE}${isPrint ? `
  body { background: #f3f4f6; }
  .doc { max-width: 820px; margin: 18px auto; background: #fff; padding: 34px 38px; box-shadow: 0 1px 8px rgba(0,0,0,.08); }
  .toolbar { background: #111827; color: #fff; padding: 12px 16px; display: flex; align-items: center; justify-content: space-between; gap: 12px; font-size: 14px; }
  .toolbar button { background: #1e4fd0; color: #fff; border: 0; border-radius: 8px; padding: 9px 16px; font: inherit; font-weight: 700; cursor: pointer; }
  @media print { body { background: #fff; } .toolbar { display: none; } .doc { margin: 0; box-shadow: none; padding: 0; max-width: none; } }
` : ''}</style>
</head>
<body${isPrint ? ' onload="window.focus();window.print();"' : ''}>
${isPrint ? `<div class="toolbar"><span>בחרו &quot;שמירה כ-PDF&quot; כיעד ההדפסה כדי לשמור את כתב הערבות כקובץ.</span><button type="button" onclick="window.print()">הדפסה / שמירה כ-PDF</button></div>` : ''}
<div class="doc">
  <h1>${escapeHtml(DOC_TITLE)}</h1>
  <p class="sub">${escapeHtml(DOC_SUBTITLE)}</p>
  ${clausesHtml}
  <table class="signs"><tr>${signaturesHtml}</tr></table>
  <p class="note">הנוסח כללי ואינו מהווה ייעוץ משפטי · נוצר בחינם ב-Formy</p>
</div>
</body>
</html>`
}

// The committed static artefacts, rendered from the blank form by
// scripts/seo/build-rental-guarantee-pdf.mjs.
export const RENTAL_GUARANTEE_PDF_PATH = '/files/rental-guarantee-letter.pdf'
export const RENTAL_GUARANTEE_PDF_DOWNLOAD_NAME = 'כתב-ערבות-לחוזה-שכירות.pdf'
export const RENTAL_GUARANTEE_WORD_PATH = '/files/rental-guarantee-letter.doc'
export const RENTAL_GUARANTEE_WORD_DOWNLOAD_NAME = 'כתב-ערבות-לחוזה-שכירות.doc'

// Byte-for-byte what the generator's "הורדה כ-Word" saves for an empty form (the BOM
// keeps Word from guessing a legacy Hebrew code page).
export const buildBlankWordFile = () => `\uFEFF${buildDocHtml(emptyForm(), { mode: 'word' })}`
