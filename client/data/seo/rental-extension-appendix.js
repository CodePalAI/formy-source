// Single source of truth for the נספח הארכת חוזה שכירות (lease-extension appendix)
// legal text.
//
// Two consumers share this module, and they MUST stay in lockstep:
//   1. components/tools/RentalExtensionAppendix.vue — the interactive generator that
//      fills the נוסח from the user's input and offers Word / print / copy.
//   2. scripts/seo/build-rental-extension-pdf.mjs — renders the BLANK state to the
//      committed static file public/files/rental-extension-appendix.pdf, which is the
//      one-click PDF download the page's best-converting queries actually ask for
//      ('טופס הארכת חוזה שכירות pdf', 'נספח הארכת חוזה שכירות pdf').
//
// Before this module the נוסח lived only inside the SFC, so a static PDF would have
// been a second, silently diverging copy of a legal document. test/unit/
// rental-extension-pdf-contract.test.ts hashes buildPlainText(emptyForm()) and fails
// the build if the text changes without the PDF being regenerated.
//
// SSR NOTE: the component is deliberately NOT wrapped in <ClientOnly>, so everything
// here must be deterministic on an empty form — no Date, no browser API, and no Intl
// lookup unless the caller actually supplied a value.
//
// LEGAL SOURCES (re-read 2026-11-04 against Nevo's consolidated text of
// חוק השכירות והשאילה, התשל"א-1971, נוסח עדכני ליום 30.09.2026; סימן ו' was added by
// חוק השכירות והשאילה (תיקון), התשע"ז-2017, ס"ח 2649 עמ' 1028):
//   - ס' 25יב(ב): landlord holding an extension option must tell the tenant whether he
//     is exercising it no later than 90 days before the term ends, and may exercise it
//     only if the contract set the extension terms in advance.
//   - ס' 25יב(ג): tenant holding the option must give notice no later than 60 days
//     before the term ends.
//   - ס' 25י(ב): for a residential lease, securities that cost the tenant money (cash,
//     a bank guarantee, or a guarantee from another provider such as an insurer) are
//     capped at the LOWER of the rent for one third of the lease term, or three months'
//     rent. A personal guarantor and a promissory note cost the tenant nothing and fall
//     outside the cap.
//   - חוק הערבות, התשכ"ז-1967 ס' 5(ב): an increase of the debt agreed between landlord
//     and tenant, such as a higher rent, does not change the guarantor's obligation.
//     Whether the original guarantee covers the extended term depends on its wording,
//     which is why the appendix offers a "חתימת הערב" line.
// Quoting the statute is unambiguously permitted — חוק זכות יוצרים, התשס"ח-2007 ס' 6
// withdraws copyright from laws and regulations (contrast data/seo/gov-form-sources.js,
// where administrative forms are NOT covered and must never be mirrored).

export const DOC_TITLE = 'נספח הארכת חוזה שכירות'
export const DOC_SUBTITLE = 'נספח לחוזה שכירות קיים'

// A blank line the reader fills by hand when a field is left empty, so the generated
// file doubles as a printable form — that is what the "להדפסה" searchers want.
export const BLANK = '____________'

export const RENT_UPDATE_OPTIONS = [
  { id: 'none', label: 'ללא עדכון' },
  { id: 'index', label: 'הצמדה למדד' },
  { id: 'custom', label: 'לפי סיכום בכתב' },
]

export const SECURITY_OPTIONS = [
  { id: 'continue', label: 'הבטוחות הקיימות ממשיכות לחול' },
  { id: 'replace', label: 'הבטוחות יוחלפו / יעודכנו' },
  { id: 'blank', label: 'להשאיר לבחירה בכתב יד' },
]

export const emptyForm = () => ({
  landlordName: '',
  landlordId: '',
  tenantName: '',
  tenantId: '',
  propertyAddress: '',
  originalContractDate: '',
  currentEndDate: '',
  extensionStartDate: '',
  extensionEndDate: '',
  monthlyRent: '',
  paymentDay: '',
  rentUpdate: 'none',
  indexName: '',
  securities: 'continue',
  includeGuarantor: false,
  includeOption: false,
  noticeDays: '',
  extraTerms: '',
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
const filledRent = (value) => (formatILS(value) || BLANK)

export const buildSigners = (form) => {
  const list = ['חתימת המשכיר', 'חתימת השוכר']
  if (form.includeGuarantor) list.push('חתימת הערב')
  return list
}

export const buildClauses = (form) => {
  const out = []

  out.push(
    `נספח זה נערך ונחתם ביום ${filledDate(form.signDate)} ומהווה חלק בלתי נפרד מחוזה השכירות שנחתם ביום ` +
    `${filledDate(form.originalContractDate)} בין ${filled(form.landlordName)}, ת.ז. / ח.פ. ${filled(form.landlordId)} ` +
    `(להלן: "המשכיר") לבין ${filled(form.tenantName)}, ת.ז. / ח.פ. ${filled(form.tenantId)} (להלן: "השוכר"), ` +
    `בנוגע לנכס שברחוב ${filled(form.propertyAddress)} (להלן: "החוזה המקורי" ו-"הנכס" בהתאמה).`,
  )

  out.push(
    `תקופת השכירות לפי החוזה המקורי מסתיימת ביום ${filledDate(form.currentEndDate)}. הצדדים מסכימים בזאת להאריך את ` +
    `תקופת השכירות בנכס, כך שתחל ביום ${filledDate(form.extensionStartDate)} ותסתיים ביום ${filledDate(form.extensionEndDate)} ` +
    '(להלן: "תקופת ההארכה").',
  )

  const rentSentence = `דמי השכירות בתקופת ההארכה יעמדו על סך ${filledRent(form.monthlyRent)} ש"ח לחודש, וישולמו על ידי השוכר ` +
    `${form.paymentDay?.trim() ? `ב${form.paymentDay.trim()}` : `ביום ${BLANK} בכל חודש`}, באותו אופן תשלום שנקבע בחוזה המקורי.`
  const updateSentence = form.rentUpdate === 'index'
    ? ` דמי השכירות יוצמדו ל${filled(form.indexName || 'מדד המחירים לצרכן')}, ביחס למדד הידוע במועד חתימת נספח זה.`
    : form.rentUpdate === 'custom'
      ? ' כל עדכון של דמי השכירות בתקופת ההארכה ייעשה בהסכמת שני הצדדים ובכתב בלבד.'
      : ' דמי השכירות לא יעודכנו במהלך תקופת ההארכה.'
  out.push(rentSentence + updateSentence)

  out.push(
    form.securities === 'replace'
      ? `הבטוחות שנמסרו על פי החוזה המקורי יוחלפו או יעודכנו לתקופת ההארכה כמפורט להלן: ${BLANK}. הבטוחות המעודכנות יימסרו למשכיר במועד חתימת נספח זה.`
      : form.securities === 'blank'
        ? `הבטוחות לתקופת ההארכה: ${BLANK}.`
        : 'כל הבטוחות שנמסרו על פי החוזה המקורי — לרבות פיקדון, שטר חוב, המחאת ביטחון או ערבות — ימשיכו לחול במלואן גם על תקופת ההארכה, ויוחזרו או ישוחררו בתום תקופת ההארכה בהתאם לתנאי החוזה המקורי.',
  )

  if (form.includeOption) {
    const days = String(form.noticeDays ?? '').trim() || BLANK
    out.push(
      `הצדדים רשאים להאריך את תקופת השכירות בתקופה נוספת בתנאים שיסוכמו ביניהם בכתב. צד המבקש לממש אופציה כאמור ` +
      `יודיע על כך לצד השני בכתב לפחות ${days} ימים לפני תום תקופת ההארכה.`,
    )
  }

  if (form.extraTerms) out.push(form.extraTerms)

  out.push('למעט השינויים המפורטים בנספח זה, כל יתר סעיפי החוזה המקורי, על נספחיו, נשארים בתוקף ללא שינוי ויחולו גם על תקופת ההארכה.')
  out.push('נספח זה ממצה את הסכמות הצדדים בעניין הארכת תקופת השכירות, וכל שינוי בו ייעשה בכתב ובחתימת שני הצדדים.')
  out.push('ולראיה באו הצדדים על החתום:')

  return out
}

export const buildPreviewBody = (form) => {
  const clauses = buildClauses(form)
  return clauses.map((c, i) => (i === clauses.length - 1 ? c : `${i + 1}. ${c}`)).join('\n\n')
}

export const buildPlainText = (form) => `${DOC_TITLE}\n\n${buildPreviewBody(form)}\n\n` +
  buildSigners(form).map((s) => `${s}: ${BLANK}    תאריך: ${BLANK}`).join('\n\n')

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;')

const DOC_STYLE = `
  @page { size: A4; margin: 20mm; }
  body { font-family: 'Rubik','Heebo','Assistant','Arial',sans-serif; color: #1f2937; line-height: 1.9; font-size: 12pt; }
  h1 { font-size: 17pt; text-align: center; margin: 0 0 4px; color: #111827; }
  .sub { text-align: center; font-size: 10pt; color: #6b7280; margin: 0 0 22px; }
  ol.clauses { padding-inline-start: 20px; margin: 0; }
  ol.clauses li { margin-bottom: 12px; text-align: justify; }
  p.closing { margin-top: 18px; font-weight: 700; }
  table.signs { width: 100%; margin-top: 26px; border-collapse: collapse; }
  .sign-cell { width: 33%; padding: 0 12px; vertical-align: top; font-size: 10pt; color: #6b7280; }
  .sign-line { border-bottom: 1px solid #4b5563; height: 34px; }
  .sign-date { height: 26px; margin-top: 14px; }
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
    .map((s) => `<td class="sign-cell"><div class="sign-line"></div><span>${escapeHtml(s)}</span><div class="sign-line sign-date"></div><span>תאריך</span></td>`)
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
${isPrint ? `<div class="toolbar"><span>בחרו &quot;שמירה כ-PDF&quot; כיעד ההדפסה כדי לשמור את הנספח כקובץ.</span><button type="button" onclick="window.print()">הדפסה / שמירה כ-PDF</button></div>` : ''}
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

// The committed static artefact. Kept next to the text it renders so a reader of this
// module can see that the file is generated, not hand-authored.
export const RENTAL_EXTENSION_PDF_PATH = '/files/rental-extension-appendix.pdf'
export const RENTAL_EXTENSION_PDF_DOWNLOAD_NAME = 'נספח-הארכת-חוזה-שכירות.pdf'

// The blank Word file, rendered from buildDocHtml(emptyForm(), { mode: 'word' }) by the
// same build script. 'נספח הארכת חוזה שכירות word' is the guide's top query, so the
// first screen offers it as a plain link rather than only behind the generator.
export const RENTAL_EXTENSION_WORD_PATH = '/files/rental-extension-appendix.doc'
export const RENTAL_EXTENSION_WORD_DOWNLOAD_NAME = 'נספח-הארכת-חוזה-שכירות.doc'

// Byte-for-byte what the generator's "הורדה כ-Word" saves for an empty form (the BOM
// keeps Word from guessing a legacy Hebrew code page).
export const buildBlankWordFile = () => `\uFEFF${buildDocHtml(emptyForm(), { mode: 'word' })}`

// The digital path: a public template built on the same clauses, where the landlord
// fills and signs and the tenant signs through a personal link. The ref uses the
// allowlisted `blog` family (api/app/Service/Acquisition/SignupRefAttribution.php);
// an unknown family such as `rental_` would be stored as `other_recorded`.
export const RENTAL_EXTENSION_SIGN_TEMPLATE_SLUG = 'rental-extension-addendum-form-template'
export const RENTAL_EXTENSION_SIGN_REFS = Object.freeze({
  hero: 'blog_rental_guide_sign',
  afterTool: 'blog_rental_guide_sign_after_tool',
})

export const rentalExtensionSignLink = (ref) => ({
  path: `/templates/${RENTAL_EXTENSION_SIGN_TEMPLATE_SLUG}`,
  state: { ref },
})

// Clauses the digital template must carry word for word, so the signed copy and the
// downloadable file never disagree on what stays in force.
export const SHARED_CLOSING_CLAUSES = Object.freeze([
  'למעט השינויים המפורטים בנספח זה, כל יתר סעיפי החוזה המקורי, על נספחיו, נשארים בתוקף ללא שינוי ויחולו גם על תקופת ההארכה.',
  'נספח זה ממצה את הסכמות הצדדים בעניין הארכת תקופת השכירות, וכל שינוי בו ייעשה בכתב ובחתימת שני הצדדים.',
])
export const SHARED_SECURITIES_CLAUSE = 'כל הבטוחות שנמסרו על פי החוזה המקורי — לרבות פיקדון, שטר חוב, המחאת ביטחון או ערבות — ימשיכו לחול במלואן גם על תקופת ההארכה, ויוחזרו או ישוחררו בתום תקופת ההארכה בהתאם לתנאי החוזה המקורי.'
