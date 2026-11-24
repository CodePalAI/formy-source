/**
 * The development stand-in for a workspace's templates, as C's API is
 * specified (files/templates-contract): Word files analysed into labelled
 * parts with a suggested content region, a quick builder with a live
 * preview, a sample form in any template, and the usual management.
 * Pages are drawn as SVG data URLs.
 */
import { pageSvg } from './pages.js'

const WIDTH = 595
const HEIGHT = 842
const ANALYSE_MS = 3200

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]))
}

function svgUrl(svg) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

function nowIso() {
  return new Date().toISOString()
}

let counter = 1
function nextId(prefix) {
  counter += 1
  return `${prefix}-${Date.now().toString(36)}-${counter}`
}

function makeError(status, message, extra = {}) {
  const error = new Error(message)
  error.status = status
  error.statusCode = status
  error.data = { message, ...extra }
  return error
}

/** A page with a letterhead, an optional body (bars) and a footer. */
export function templatePageSvg({ orgName = '', lines = [], footer = '', declaration = '', logoUrl = null, body = 'bars', title = '', page = 1, pages = 1 } = {}) {
  const head = [
    logoUrl ? `<image href="${esc(logoUrl)}" x="480" y="22" width="56" height="56" preserveAspectRatio="xMidYMid meet"/>` : '<rect x="488" y="26" width="46" height="46" rx="23" fill="#dbeafe" stroke="#93c5fd"/>',
    `<text x="470" y="44" text-anchor="end" font-size="15" font-weight="700">${esc(orgName || 'שם הארגון')}</text>`,
    ...lines.slice(0, 3).map((line, index) => `<text x="470" y="${62 + index * 14}" text-anchor="end" font-size="10" fill="#4b5563">${esc(line)}</text>`),
    '<line x1="60" y1="104" x2="535" y2="104" stroke="#9ca3af"/>',
  ].join('')
  const middle = body === 'sample'
    ? [
        `<text x="297" y="140" text-anchor="middle" font-size="16" font-weight="700">${esc(title || 'טופס לדוגמה')}</text>`,
        '<rect x="60" y="160" width="475" height="24" fill="#f3f4f6"/><text x="525" y="177" text-anchor="end" font-size="11" font-weight="700">פרטי המבקש</text>',
        ...[0, 1, 2].map(row => `<rect x="${60 + row * 160}" y="196" width="150" height="34" fill="none" stroke="#d1d5db"/>`),
        '<rect x="60" y="250" width="475" height="24" fill="#f3f4f6"/><text x="525" y="267" text-anchor="end" font-size="11" font-weight="700">פרטי הבקשה</text>',
        '<rect x="60" y="286" width="475" height="90" fill="none" stroke="#d1d5db"/>',
      ].join('')
    : [140, 168, 196, 224, 252, 300, 328, 356].map((y, index) => `<rect x="${index % 3 === 2 ? 200 : 60}" y="${y}" width="${index % 3 === 2 ? 335 : 475}" height="8" rx="4" fill="#e5e7eb"/>`).join('')
  const decl = declaration
    ? `<rect x="60" y="640" width="475" height="62" fill="none" stroke="#6b7280"/><text x="525" y="660" text-anchor="end" font-size="11" font-weight="700">הצהרה</text><text x="525" y="680" text-anchor="end" font-size="9">${esc(declaration.slice(0, 90))}</text>`
    : ''
  const signatures = '<line x1="330" y1="740" x2="520" y2="740" stroke="#111827"/><text x="520" y="754" text-anchor="end" font-size="9">חתימה</text><line x1="75" y1="740" x2="265" y2="740" stroke="#111827"/><text x="265" y="754" text-anchor="end" font-size="9">תאריך</text>'
  const foot = `<line x1="60" y1="790" x2="535" y2="790" stroke="#d1d5db"/><text x="535" y="808" text-anchor="end" font-size="9" fill="#4b5563">${esc(footer || '')}</text><text x="60" y="808" text-anchor="start" font-size="9" fill="#4b5563">עמוד ${page} מתוך ${pages}</text>`
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}"><rect width="${WIDTH}" height="${HEIGHT}" fill="#fff"/><g font-family="Arial, sans-serif" fill="#111827">${head}${middle}${decl}${signatures}${foot}</g></svg>`)
}

function box(x, y, w, h) {
  return { x: x / WIDTH, y: y / HEIGHT, w: w / WIDTH, h: h / HEIGHT }
}

/** A part as C's API sends it (R4): what the engine read, and who said what it is. */
function readPart(id, kind, page, partBox) {
  return { id, kind, page, box: partBox, kind_source: 'engine', engine_kind: kind, applied: true }
}

/** What the analysis of a Word letterhead finds, labelled the way the API labels it. */
function analysedParts() {
  return [
    readPart('p-header', 'header', 1, box(56, 16, 483, 92)),
    readPart('p-fixed', 'fixed_text', 1, box(56, 128, 483, 140)),
    readPart('p-body', 'fixed_text', 1, box(56, 290, 483, 330)),
    readPart('p-declaration', 'declaration', 1, box(56, 636, 483, 70)),
    readPart('p-signatures', 'signatures', 1, box(56, 726, 483, 34)),
    readPart('p-footer', 'footer', 1, box(56, 786, 483, 30)),
  ]
}

/**
 * A whole form uploaded as a template (the demo's clerk's sheet): a logo
 * header, a title, a checklist and details read as fixed text, and the
 * footer's contact table read into the body. No good place for the form.
 */
function fullFormParts() {
  const lines = Array.from({ length: 12 }, (_, index) => readPart(`p-line-${index + 1}`, 'fixed_text', 1, box(56, 150 + index * 38, 483, 22)))
  return [
    readPart('p-header', 'header', 1, box(56, 16, 483, 60)),
    readPart('p-title', 'title', 1, box(56, 100, 483, 26)),
    ...lines,
    readPart('p-contacts', 'fixed_text', 1, box(56, 640, 483, 120)),
    readPart('p-footer', 'footer', 1, box(56, 786, 483, 30)),
  ]
}

/**
 * A whole form whose letterhead (an emblem and the office's name) is printed
 * at the top of its body, the Word header an empty strip (engine 0.5.3.9 marks
 * it `letterhead`, and its body area starts under it): 02-welfare, 06-appraisers.
 */
function letterheadInBodyParts() {
  const bars = [140, 168, 196, 224, 252, 300, 328, 356].map((y, index) => readPart(`p-line-${index + 1}`, 'fixed_text', 1, box(index % 3 === 2 ? 200 : 60, y - 4, index % 3 === 2 ? 335 : 475, 16)))
  return [
    readPart('p-header', 'header', 1, box(56, 4, 483, 8)),
    { ...readPart('p-letterhead', 'fixed_text', 1, box(56, 16, 483, 92)), letterhead: true },
    ...bars,
    readPart('p-declaration', 'declaration', 1, box(56, 636, 483, 70)),
    readPart('p-signatures', 'signatures', 1, box(56, 726, 483, 34)),
    readPart('p-footer', 'footer', 1, box(56, 786, 483, 30)),
  ].map(part => ({ ...part, roles: ['header', 'footer'].includes(part.kind) ? [] : ['declaration', 'signatures', 'fixed_text', 'ignore'] }))
}

const FULL_FORM_WARNINGS = [
  { code: 'footer_inside_body', text_he: 'טבלת הטלפונים בתחתית העמוד נקראה כחלק מגוף הטופס. אם היא חלק מהכותרת התחתונה, סמנו אותה כך.', part_id: 'p-contacts', action: 'pick_part' },
  { code: 'form_code_not_placed', text_he: 'לא מצאנו בקובץ מקום למספר הטופס, ולכן הוא לא יודפס.', part_id: null, action: 'none' },
]

/** How the stand-in's Word file looks: its organisation, two lines under it, a footer and a declaration. */
const WORD_LOOK = { orgName: 'המחלקה לשירותי הציבור', lines: ['אגף הטפסים', 'טלפון: 03-0000000'], footer: 'כל הזכויות שמורות · טופס לדוגמה', declaration: 'אני מצהיר/ה כי כל הפרטים שמסרתי נכונים ומלאים.' }

function wordPages(template) {
  return [{ page: 1, width: WIDTH, height: HEIGHT, url: templatePageSvg({ ...WORD_LOOK, orgName: template._org ?? WORD_LOOK.orgName }) }]
}

const GENDER_NOTE = 'הטופס מנוסח בלשון זכר מטעמי נוחות בלבד, והוא מיועד לנשים ולגברים כאחד.'
const FONT_STACKS = {
  times: "'Times New Roman', Times, serif",
  arial: 'Arial, Helvetica, sans-serif',
}

/** A colour mixed toward white: the accent's quiet tint for a section's title bar. */
function tint(hex, amount) {
  const value = /^#[0-9a-f]{6}$/i.test(hex ?? '') ? hex : '#374151'
  const channel = index => parseInt(value.slice(1 + index * 2, 3 + index * 2), 16)
  const mix = index => Math.round(channel(index) + (255 - channel(index)) * amount).toString(16).padStart(2, '0')
  return `#${mix(0)}${mix(1)}${mix(2)}`
}

/**
 * A builder template's page, drawn the way the engine draws it (A's
 * 0.5.3.3): the letterhead in one of three layouts, the stamps, an accent,
 * sections framed or open and numbered ❶ or 1., the declaration and
 * signatures, and the footer's page count, form number and notes. Returns
 * the page and where each part sits, as the preview answers.
 */
function builderPage(fields = {}, body = 'bars') {
  const layout = ['classic', 'split', 'centered'].includes(fields.header_layout) ? fields.header_layout : 'classic'
  // No accent is the engine's own black
  const accent = /^#[0-9a-f]{6}$/i.test(fields.accent ?? '') ? fields.accent : '#111827'
  const logoSize = { small: 38, medium: 54, large: 72 }[fields.logo_size] ?? 54
  const font = FONT_STACKS[fields.font] ?? FONT_STACKS.arial
  const stamps = fields.receipt_stamp !== false
  const scan = fields.scan_box !== false
  const genderNote = fields.gender_note !== false
  const orgName = fields.org_name_he || 'שם הארגון'
  const lines = (Array.isArray(fields.lines) ? fields.lines : []).filter(Boolean).slice(0, 3)
  // A band taken from a file prints at the text's width, in place of the built one (A's 0.5.3.4)
  const headerImage = fields._headerImage?.url ? fields._headerImage : null
  const footerImage = fields._footerImage?.url ? fields._footerImage : null
  const bandHeight = (image, most) => Math.min(most, Math.round(475 * (image.aspect || 0.18)))
  const logo = (x, y, size) => (fields._logoUrl
    ? `<image href="${esc(fields._logoUrl)}" x="${x}" y="${y}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid meet"/>`
    : `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${size / 2}" fill="${tint(accent, 0.86)}" stroke="${tint(accent, 0.55)}"/>`)
  const stampBoxes = (x, y) => [
    stamps ? `<rect x="${x}" y="${y}" width="112" height="44" rx="3" fill="none" stroke="#9ca3af" stroke-dasharray="4 3"/><text x="${x + 56}" y="${y + 26}" text-anchor="middle" font-size="9" fill="#6b7280">חותמת קבלה</text>` : '',
    scan ? `<rect x="${x}" y="${y + (stamps ? 50 : 0)}" width="112" height="22" rx="3" fill="#f3f4f6" stroke="#d1d5db"/><text x="${x + 56}" y="${y + (stamps ? 65 : 15)}" text-anchor="middle" font-size="8" fill="#4b5563">לשימוש פנימי (סריקה)</text>` : '',
  ].join('')

  let head = ''
  let headBottom = 116
  if (headerImage) {
    const height = bandHeight(headerImage, 150)
    head += `<image href="${esc(headerImage.url)}" x="60" y="24" width="475" height="${height}" preserveAspectRatio="xMidYMid meet"/>`
    headBottom = 24 + height + 8
  } else if (layout === 'centered') {
    const top = 22
    head += logo(297 - logoSize / 2, top, logoSize)
    const nameY = top + logoSize + 20
    head += `<text x="297" y="${nameY}" text-anchor="middle" font-size="16" font-weight="700" fill="#111827">${esc(orgName)}</text>`
    lines.forEach((line, index) => { head += `<text x="297" y="${nameY + 16 + index * 13}" text-anchor="middle" font-size="10" fill="#4b5563">${esc(line)}</text>` })
    head += stampBoxes(60, 24)
    headBottom = Math.max(nameY + 16 + lines.length * 13, stamps || scan ? 100 : 0) + 6
  } else if (layout === 'split') {
    head += logo(60, 24, logoSize)
    head += `<text x="535" y="44" text-anchor="start" font-size="16" font-weight="700" fill="#111827">${esc(orgName)}</text>`
    lines.forEach((line, index) => { head += `<text x="535" y="${62 + index * 13}" text-anchor="start" font-size="10" fill="#4b5563">${esc(line)}</text>` })
    head += stampBoxes(60 + logoSize + 16, 24)
    headBottom = Math.max(24 + logoSize, 62 + lines.length * 13, stamps || scan ? 100 : 0) + 10
  } else {
    head += logo(535 - logoSize, 24, logoSize)
    const textX = 535 - logoSize - 12
    head += `<text x="${textX}" y="44" text-anchor="start" font-size="16" font-weight="700" fill="#111827">${esc(orgName)}</text>`
    lines.forEach((line, index) => { head += `<text x="${textX}" y="${62 + index * 13}" text-anchor="start" font-size="10" fill="#4b5563">${esc(line)}</text>` })
    head += stampBoxes(60, 24)
    headBottom = Math.max(24 + logoSize, 62 + lines.length * 13, stamps || scan ? 100 : 0) + 10
  }
  if (!headerImage) head += `<line x1="60" y1="${headBottom}" x2="535" y2="${headBottom}" stroke="${accent}" stroke-width="1.5"/>`

  const number = n => (fields.numbering === 'plain'
    ? `<text x="525" y="0" text-anchor="start" font-size="12" font-weight="700" fill="${accent}">${n}.</text>`
    : `<circle cx="518" cy="-4" r="8" fill="${accent}"/><text x="518" y="0" text-anchor="middle" font-size="10" font-weight="700" fill="#fff">${n}</text>`)
  const section = (n, title, y, height, rows) => {
    const frame = fields.section_boxes ? `<rect x="60" y="${y - 18}" width="475" height="${height}" rx="6" fill="none" stroke="#d1d5db"/>` : `<line x1="60" y1="${y + 8}" x2="535" y2="${y + 8}" stroke="${tint(accent, 0.6)}"/>`
    const label = `<g transform="translate(0 ${y})">${number(n)}<text x="${fields.numbering === 'plain' ? 505 : 503}" y="0" text-anchor="start" font-size="12" font-weight="700" fill="#111827">${esc(title)}</text></g>`
    return frame + label + rows
  }
  const fieldRow = (y, count) => Array.from({ length: count }, (_, index) => `<rect x="${375 - index * 157}" y="${y}" width="150" height="28" rx="3" fill="#fff" stroke="#d1d5db"/>`).join('')
  const top = headBottom + 40
  const middle = body === 'sample'
    ? `<text x="297" y="${top - 6}" text-anchor="middle" font-size="16" font-weight="700" fill="#111827">טופס לדוגמה</text>` + section(1, 'פרטי המבקש', top + 30, 96, fieldRow(top + 44, 3) + fieldRow(top + 80, 2)) + section(2, 'פרטי הבקשה', top + 140, 120, `<rect x="72" y="${top + 154}" width="451" height="80" rx="3" fill="#fff" stroke="#d1d5db"/>`)
    : section(1, 'פרטי המבקש', top, 96, fieldRow(top + 14, 3) + fieldRow(top + 50, 2)) + section(2, 'פרטי הבקשה', top + 112, 120, [0, 1, 2].map(row => `<rect x="${row === 2 ? 200 : 72}" y="${top + 128 + row * 22}" width="${row === 2 ? 323 : 451}" height="8" rx="4" fill="#e5e7eb"/>`).join(''))
  const bodyBottom = top + (body === 'sample' ? 262 : 234)

  const declarationText = fields.declaration_he || (genderNote ? 'אני מצהיר כי כל הפרטים שמסרתי בטופס זה נכונים ומלאים.' : 'אני מצהיר/ה כי כל הפרטים שמסרתי בטופס זה נכונים ומלאים.')
  const declY = 618
  const declaration = `<text x="535" y="${declY}" text-anchor="start" font-size="11" font-weight="700" fill="${accent}">הצהרה</text><text x="535" y="${declY + 18}" text-anchor="start" font-size="10" fill="#111827">${esc(declarationText.slice(0, 96))}</text>`
  const signY = 700
  const signatures = fields.applicant_signature === false
    ? `<line x1="335" y1="${signY}" x2="535" y2="${signY}" stroke="#111827"/><text x="535" y="${signY + 14}" text-anchor="start" font-size="9" fill="#4b5563">תאריך</text>`
    : `<line x1="335" y1="${signY}" x2="535" y2="${signY}" stroke="#111827"/><text x="535" y="${signY + 14}" text-anchor="start" font-size="9" fill="#4b5563">חתימת המבקש</text><line x1="60" y1="${signY}" x2="260" y2="${signY}" stroke="#111827"/><text x="260" y="${signY + 14}" text-anchor="start" font-size="9" fill="#4b5563">תאריך</text>`

  const footImageHeight = footerImage ? bandHeight(footerImage, 80) : 0
  const footTop = footerImage ? 806 - footImageHeight - 4 : 776
  // A footer from a file has its own words: the note and the footer text are not printed over it
  const footParts = footerImage
    ? [
        `<image href="${esc(footerImage.url)}" x="60" y="${806 - footImageHeight}" width="475" height="${footImageHeight}" preserveAspectRatio="xMidYMid meet"/>`,
        fields.form_number !== false ? `<text x="535" y="822" text-anchor="start" font-size="9" fill="#374151">${esc(`${fields.form_code_prefix ? `${fields.form_code_prefix} ` : ''}123 (10.2026)`)}</text>` : '',
        fields.page_numbers !== false ? `<text x="60" y="822" text-anchor="end" font-size="9" fill="#374151">עמוד 1 מתוך ${fields._pages ?? 1}</text>` : '',
      ]
    : [
    `<line x1="60" y1="${footTop}" x2="535" y2="${footTop}" stroke="${tint(accent, 0.5)}"/>`,
    genderNote ? `<text x="297" y="${footTop + 15}" text-anchor="middle" font-size="8" fill="#4b5563">${GENDER_NOTE}</text>` : '',
    fields.form_number !== false ? `<text x="535" y="${footTop + 31}" text-anchor="start" font-size="9" fill="#374151">${esc(`${fields.form_code_prefix ? `${fields.form_code_prefix} ` : ''}123 (10.2026)`)}</text>` : '',
    fields.footer_he ? `<text x="297" y="${footTop + 31}" text-anchor="middle" font-size="9" fill="#4b5563">${esc(fields.footer_he.slice(0, 70))}</text>` : '',
    fields.page_numbers !== false ? `<text x="60" y="${footTop + 31}" text-anchor="end" font-size="9" fill="#374151">עמוד 1 מתוך ${fields._pages ?? 1}</text>` : '',
  ]
  const footBottom = footerImage ? 826 : footTop + 38

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}"><rect width="${WIDTH}" height="${HEIGHT}" fill="#fff"/><g font-family="${esc(font)}" fill="#111827" direction="rtl">${head}${middle}${declaration}${signatures}${footParts.join('')}</g></svg>`
  return {
    url: svgUrl(svg),
    parts: [
      { kind: 'header', page: 1, box: box(56, 16, 483, headBottom - 12) },
      { kind: 'body', page: 1, box: box(56, headBottom + 10, 483, bodyBottom - headBottom - 6) },
      { kind: 'declaration', page: 1, box: box(56, declY - 16, 483, 30) },
      { kind: 'signatures', page: 1, box: box(56, signY - 22, 483, 40) },
      { kind: 'footer', page: 1, box: box(56, footTop - 4, 483, footBottom - footTop + 4) },
    ],
  }
}

function quickPage(fields = {}, body = 'bars') {
  return builderPage(fields, body).url
}

/** A template as the API sends it: the stand-in's own bookkeeping (keys starting with "_") left out. */
function publicTemplate(template) {
  const shown = Object.fromEntries(Object.entries(template).filter(([key]) => !key.startsWith('_')))
  // The builder's fields as the API sends them (`quick`), only for a template the builder made.
  const fields = template.kind === 'quick' && template._fields?.org_name_he !== undefined ? template._fields : null
  const quick = fields
    ? {
        org_name_he: fields.org_name_he ?? '',
        logo_asset_id: fields.logo_asset_id ?? null,
        logo_url: fields._logoUrl ?? null,
        logo_alt_he: fields.logo_alt_he ?? null,
        lines: Array.isArray(fields.lines) ? fields.lines : [],
        footer_he: fields.footer_he ?? '',
        declaration_he: fields.declaration_he ?? '',
        page_size: 'A4',
        // The builder's look (A's 0.5.3.3 settings), as C returns them
        ...Object.fromEntries(['preset', 'header_layout', 'logo_size', 'receipt_stamp', 'scan_box', 'accent', 'font', 'numbering', 'section_boxes', 'applicant_signature', 'page_numbers', 'form_number', 'form_code_prefix', 'gender_note'].filter(key => fields[key] !== undefined).map(key => [key, fields[key]])),
        // Bands taken from a file (R3), as C returns them: the asset, its URL and the source's name
        header_image_asset_id: fields.header_image_asset_id ?? null,
        header_image_url: fields._headerImage?.url ?? null,
        header_image_name: fields.header_image_asset_id ? fields.header_image_name ?? '' : '',
        footer_image_asset_id: fields.footer_image_asset_id ?? null,
        footer_image_url: fields._footerImage?.url ?? null,
        footer_image_name: fields.footer_image_asset_id ? fields.footer_image_name ?? '' : '',
      }
    : null
  return { ...shown, name: shown.name_he, legacy: template.legacy === true, has_base_docx: template.kind === 'word' && template.status === 'ready', quick, source_format: shown.source_format ?? null }
}

/** The keys a template has in the list, as C's API sends it (`StudioTemplateResource`, without `detail()`). */
const SUMMARY_KEYS = ['id', 'name_he', 'name', 'kind', 'legacy', 'is_default', 'status', 'thumbnail_url', 'description', 'has_base_docx', 'settings', 'created_at', 'updated_at']

function summaryTemplate(template) {
  const shown = publicTemplate(template)
  return Object.fromEntries(SUMMARY_KEYS.map(key => [key, shown[key] ?? (key === 'settings' ? {} : null)]))
}

function settle(template) {
  if (template.status === 'analyzing' && Date.now() >= template._readyAt) {
    if (/שגיאה|error/i.test(template.name_he)) {
      template.status = 'failed'
      // As the API says it since 1325ee8d5: the next step only, under the page's own title
      template.error_he = 'נסו לשמור את הקובץ שוב כ-DOCX ולהעלות אותו מחדש.'
    } else {
      template.status = 'ready'
      template.pages = wordPages(template)
      // A file named "ללא חלקים" is read into its pages only, as every Word file is until the engine's analysis ships.
      const unanalysed = /ללא חלקים/.test(template.name_he)
      // A whole form (a file named "טופס מלא" or "דף עזר"): its body is to be replaced, and no place is suggested.
      // "סמל בגוף": a whole form with its letterhead printed at the top of the body (0.5.3.9's `letterhead`).
      const letterheadInBody = /סמל בגוף/.test(template.name_he)
      const fullForm = letterheadInBody || /טופס מלא|דף עזר/.test(template.name_he)
      template.parts = unanalysed ? [] : (letterheadInBody ? letterheadInBodyParts() : (fullForm ? fullFormParts() : analysedParts()))
      template.layout = unanalysed ? null : (fullForm ? 'full_form' : 'letterhead')
      template.warnings = letterheadInBody ? [] : (fullForm ? structuredClone(FULL_FORM_WARNINGS) : [])
      // The engine's body area: under the letterhead, above the footer
      if (letterheadInBody) template.body_area = { page: 1, box: box(56, 112, 483, 670) }
      template.suggested_region = unanalysed || fullForm ? null : { page: 1, box: box(56, 128, 483, 492) }
      template.content_region = template.content_region ?? null
      template.thumbnail_url = template.pages[0].url
    }
  }
  return template
}

// --- Headers from an existing file (R3) -------------------------------------------

const IMAGE_KEYS = ['header_image_asset_id', 'footer_image_asset_id', 'header_image_name', 'footer_image_name']
const ANALYZE_MS = 2600
const IMPORT_MAX_BYTES = 15 * 1024 * 1024

function delay(ms, value) {
  return new Promise(resolve => setTimeout(() => resolve(value), ms))
}

/** The bands' images for a page drawn by the stand-in: the asset's URL and its shape. */
function bandImages(state, fields) {
  const image = (id) => {
    const url = id ? state.assets?.get(id) : null
    return url ? { url, aspect: state.assetAspects?.get(id) ?? 0.18 } : null
  }
  return { _headerImage: image(fields?.header_image_asset_id), _footerImage: image(fields?.footer_image_asset_id) }
}

function importKindOf(name = '', type = '') {
  if (/\.pdf$/i.test(name) || type === 'application/pdf') return 'pdf'
  if (/\.docx?$/i.test(name) || /msword|wordprocessingml/.test(type)) return 'word'
  if (/\.(png|jpe?g)$/i.test(name) || /^image\/(png|jpeg)$/.test(type)) return 'image'
  return null
}

function imageSize(url) {
  if (typeof Image === 'undefined') return Promise.resolve({ width: 1200, height: 220 })
  return new Promise((resolve) => {
    const image = new Image()
    image.onload = () => resolve({ width: image.naturalWidth || 1200, height: image.naturalHeight || 220 })
    image.onerror = () => resolve({ width: 1200, height: 220 })
    image.src = url
  })
}

/**
 * A source's page as the engine renders it. A file stands in as an
 * organisation's form with its letterhead and footer (one named "ללא תחתית"
 * has none); a library form is its own page; an image is itself.
 */
function sourcePage(source, page) {
  if (source.kind === 'image') {
    source.imageUrl = source.imageUrl ?? dataUrlOf(source.file)
    return Promise.resolve(source.imageUrl).then(url => imageSize(url).then(size => ({ url, ...size })))
  }
  const doc = source.doc
  const url = pageSvg({
    title: doc ? doc.title : source.name.replace(/\.[^.]+$/, ''),
    code: doc ? doc.form_code : '100',
    version: doc ? doc.version_label : '10.2026',
    oldName: doc ? Boolean(doc.health?.old_name?.total) : false,
    oldLogo: doc ? doc.health?.old_logo === true : false,
    whatsapp: !source.noFooter,
    fax: false,
    page,
    pages: source.pageCount,
    seed: doc ? doc.id : source.name,
    lang: doc?.language ?? 'he',
  })
  return Promise.resolve({ url, width: WIDTH, height: HEIGHT })
}

function analyzeSource(state, body) {
  state.importSources = state.importSources ?? new Map()
  const get = key => (typeof body?.get === 'function' ? body.get(key) : body?.[key])
  const file = fileOf(body)
  const asked = Math.max(1, Number(get('page')) || 1)
  let source = null
  if (file) {
    const name = String(file.name ?? 'קובץ')
    const kind = importKindOf(name, String(file.type ?? ''))
    if (!kind) throw makeError(422, 'אפשר להעלות PDF, Word או תמונה (PNG או JPG)')
    if (Number(file.size) > IMPORT_MAX_BYTES) throw makeError(422, 'הקובץ גדול מ-15MB')
    source = { id: nextId('src'), name, kind, file, pageCount: kind === 'image' ? 1 : kind === 'word' ? 2 : 3, noFooter: /ללא תחתית|no.?footer/i.test(name) }
    state.importSources.set(source.id, source)
  } else if (get('source_id')) {
    source = state.importSources.get(String(get('source_id')))
    if (!source) throw makeError(404, 'הקובץ כבר לא זמין. בחרו אותו שוב.')
  } else if (get('document_id')) {
    const doc = (state.documents ?? []).find(entry => entry.id === String(get('document_id')))
    if (!doc) throw makeError(404, 'הטופס לא נמצא בספרייה.')
    source = { id: nextId('src'), name: doc.title, kind: 'pdf', doc, pageCount: Math.max(1, Number(doc.page_count) || 1), noFooter: false }
    state.importSources.set(source.id, source)
  } else {
    throw makeError(422, 'בחרו קובץ או טופס מהספרייה.')
  }
  const page = Math.min(asked, source.pageCount)
  return delay(ANALYZE_MS).then(() => {
    if (safeFail('import')) throw makeError(422, 'לא הצלחנו לקרוא את הקובץ. נסו קובץ אחר.')
    return sourcePage(source, page)
  }).then(({ url, width, height }) => {
    // A strip of an image is one band; a page-shaped image is read like a scan
    const strip = source.kind === 'image' && height / width <= 0.6
    return {
      source_id: source.id,
      name: source.name,
      kind: source.kind,
      page,
      page_count: source.pageCount,
      page_url: url,
      width,
      height,
      header: strip ? { y0: 0, y1: 1, confidence: 1 } : { y0: 0, y1: source.kind === 'image' ? 0.125 : 0.093, confidence: 0.86 },
      footer: strip || source.noFooter ? null : { y0: source.kind === 'image' ? 0.915 : 0.928, y1: 1, confidence: 0.74 },
      // What would be taken out (a page with text): its form code at the top, its numbers at the foot, a library form's title
      removal_candidates: source.kind === 'image'
        ? []
        : [
            { kind: 'form_code', text: 'בל/100', page_box: { x: 0.1, y: 0.04, w: 0.1, h: 0.02 } },
            ...(source.doc ? [{ kind: 'title', text: source.doc.title, page_box: { x: 0.3, y: 0.135, w: 0.4, h: 0.02 } }] : []),
            ...(source.noFooter ? [] : [{ kind: 'page_number', text: `עמוד ${page} מתוך ${source.pageCount}`, page_box: { x: 0.1, y: 0.958, w: 0.15, h: 0.015 } }]),
          ],
    }
  })
}

function cropSource(state, body) {
  const source = state.importSources?.get(String(body?.source_id ?? ''))
  if (!source) throw makeError(404, 'הקובץ כבר לא זמין. בחרו אותו שוב.')
  const page = Math.min(Math.max(1, Number(body?.page) || 1), source.pageCount)
  state.assets = state.assets ?? new Map()
  state.assetAspects = state.assetAspects ?? new Map()
  return sourcePage(source, page).then(({ url, width, height }) => {
    const out = {}
    ;['header', 'footer'].forEach((which) => {
      const band = body?.[which]
      if (!band) {
        out[which] = null
        return
      }
      const y0 = Math.max(0, Math.min(1, Number(band.y0) || 0))
      const y1 = Math.max(y0, Math.min(1, Number(band.y1) || 0))
      const top = y0 * height
      const tall = Math.max(1, (y1 - y0) * height)
      // A page with a text layer loses its own numbers (whited out); a scan keeps everything
      const removed = source.kind === 'image' || body?.keep_numbers
        ? []
        : which === 'header' ? [{ kind: 'form_code', box: { x: 0.08, y: 0.25, w: 0.12, h: 0.3 } }, ...(source.doc ? [{ kind: 'title', text: source.doc.title, box: { x: 0.2, y: 0.7, w: 0.6, h: 0.25 } }] : [])] : [{ kind: 'page_number', box: { x: 0.08, y: 0.6, w: 0.18, h: 0.3 } }, { kind: 'form_code', box: { x: 0.75, y: 0.6, w: 0.18, h: 0.3 } }, { kind: 'version_date', box: { x: 0.85, y: 0.6, w: 0.1, h: 0.3 } }]
      const whiteout = removed.length
        ? (which === 'header' ? '<rect x="55" y="28" width="90" height="20" fill="#fff"/>' : '<rect x="55" y="802" width="140" height="18" fill="#fff"/><rect x="420" y="802" width="125" height="18" fill="#fff"/>')
        : ''
      const cropUrl = source.kind === 'image' && y0 === 0 && y1 === 1
        ? url
        : svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 ${top} ${width} ${tall}" width="${width}" height="${tall}"><image href="${esc(url)}" width="${width}" height="${height}"/>${whiteout}</svg>`)
      const assetId = nextId('asset')
      state.assets.set(assetId, cropUrl)
      state.assetAspects.set(assetId, tall / width)
      out[which] = { asset_id: assetId, url: cropUrl, removed }
    })
    return delay(700, out)
  })
}

/**
 * The stand-in's reading of a description: the organisation up to the first
 * comma, the other parts as lines, what follows "בתחתית" as the footer's
 * text, and a style named in words.
 */
function describeTemplate(body) {
  const text = String(body?.text ?? '').trim()
  if (!text) throw makeError(422, 'כתבו כמה מילים על הכותרות.')
  return delay(1400).then(() => {
    if (safeFail('describe')) throw makeError(503, 'לא הצלחנו להבין את התיאור כרגע. נסו שוב.')
    const fields = {}
    const footer = text.match(/בתחתית\s*[:-]?\s*["״“”]?([^"״“”]+)["״“”]?/)
    if (footer) fields.footer_he = footer[1].trim()
    const parts = text.replace(/^למשל:\s*/, '').split(/[,\n]/).map(part => part.trim()).filter(Boolean)
    const [org, ...rest] = parts
    // Words about the look are the style's, never the organisation's name
    if (org && !/בתחתית|סגנון|צבע/.test(org)) fields.org_name_he = org
    const lines = rest.filter(part => !/בתחתית/.test(part))
    if (lines.length) fields.lines = lines.slice(0, 3)
    // A style named in words is the answer's preset, outside the fields
    const preset = /מודרני/.test(text) ? 'modern' : /מינימלי|נקי/.test(text) ? 'minimal' : /רשמי/.test(text) ? 'formal' : null
    if (/בלי צבע|בשחור/.test(text)) fields.accent = null
    if (/חותמת/.test(text)) fields.receipt_stamp = true
    return { ...(preset ? { preset } : {}), fields, summary_he: '' }
  })
}

/** A failure asked for in this browser (`formy:studio-mock-fail`), to see an error state. */
function safeFail(kind) {
  try {
    return globalThis.localStorage?.getItem('formy:studio-mock-fail') === kind
  } catch {
    return false
  }
}

/**
 * Templates read by the real engine, mapped as C's API maps them, set in
 * this browser's storage (`formy:studio-mock-templates`, a JSON array of
 * template resources) to check the editor against real analyses.
 */
function storedTemplates() {
  try {
    const value = JSON.parse(globalThis.localStorage?.getItem('formy:studio-mock-templates') ?? '[]')
    return Array.isArray(value) ? value.filter(entry => entry && entry.id) : []
  } catch {
    return []
  }
}

export function seedTemplates(legacy = []) {
  return [...legacy.map((entry, index) => ({
    id: entry.id,
    name_he: entry.name,
    description: entry.description,
    kind: 'quick',
    is_default: index === 0,
    status: 'ready',
    thumbnail_url: entry.thumbnail_url,
    created_at: nowIso(),
    updated_at: nowIso(),
    pages: [{ page: 1, width: WIDTH, height: HEIGHT, url: entry.thumbnail_url }],
    parts: [],
    content_region: null,
    suggested_region: null,
    error_he: null,
    // An organisation's own template from before kinds: its settings are its own, not the builder's fields.
    settings: {},
    legacy: true,
  })), ...storedTemplates()]
}

function find(state, id) {
  const template = state.templates.find(entry => entry.id === id)
  if (!template) throw makeError(404, 'התבנית לא נמצאה')
  return settle(template)
}

function dataUrlOf(file) {
  if (typeof Blob === 'undefined' || !(file instanceof Blob) || typeof file.arrayBuffer !== 'function') return Promise.resolve(templatePageSvg({ orgName: 'לוגו' }))
  return file.arrayBuffer().then((buffer) => {
    let binary = ''
    new Uint8Array(buffer).forEach((byte) => {
      binary += String.fromCharCode(byte)
    })
    return `data:${file.type || 'image/png'};base64,${btoa(binary)}`
  })
}

function fileOf(body) {
  return typeof body?.get === 'function' ? body.get('file') : body?.file
}

/** Routes `templates/…` for the stand-in: `parts` after the workspace, e.g. ['templates', 'word']. */
export function routeTemplates(state, method, parts, body = {}) {
  const [, id, third] = parts
  state.templates.forEach(settle)
  if (method === 'GET' && !id) return { data: state.templates.map(summaryTemplate) }
  if (method === 'POST' && id === 'word') {
    const file = fileOf(body)
    if (!file) throw makeError(422, 'בחרו קובץ Word.', { errors: { file: ['בחרו קובץ Word.'] } })
    const fileName = String(file.name ?? 'תבנית')
    if (!/\.(docx?|DOCX?)$/.test(fileName)) throw makeError(422, 'אפשר להעלות רק קובץ Word (DOC או DOCX).', { errors: { file: ['אפשר להעלות רק קובץ Word (DOC או DOCX).'] } })
    const nameHe = (typeof body?.get === 'function' ? body.get('name_he') : body?.name_he) || fileName.replace(/\.[^.]+$/, '')
    const template = { id: nextId('tpl'), name_he: nameHe, kind: 'word', source_format: /\.doc$/i.test(fileName) ? 'doc' : 'docx', is_default: false, status: 'analyzing', thumbnail_url: null, created_at: nowIso(), updated_at: nowIso(), pages: [], parts: [], content_region: null, suggested_region: null, error_he: null, _readyAt: Date.now() + ANALYSE_MS }
    state.templates.push(template)
    return { template: publicTemplate(template) }
  }
  if (method === 'POST' && id === 'import' && third === 'analyze') return analyzeSource(state, body)
  if (method === 'POST' && id === 'import' && third === 'crop') return cropSource(state, body)
  if (method === 'POST' && id === 'quick' && third === 'describe') return describeTemplate(body)
  if (method === 'POST' && id === 'quick' && third === 'preview') {
    if (safeFail('preview')) throw makeError(503, 'לא הצלחנו להציג את העמוד כרגע.', { pages: [] })
    // A long declaration runs the sample onto a second page, as the engine would
    const count = String(body?.declaration_he ?? '').length > 600 ? 2 : 1
    const drawn = builderPage({ ...body, _pages: count, _logoUrl: state.assets?.get(body?.logo_asset_id), ...bandImages(state, body) })
    const pages = Array.from({ length: count }, (_, index) => ({ page: index + 1, url: drawn.url, width: WIDTH, height: HEIGHT }))
    // The stand-in has «תיאור במילים» on (`formy:studio-mock-fail` = "describe-off" turns it off)
    return { pages, parts: drawn.parts, describe_available: !safeFail('describe-off') }
  }
  if (method === 'POST' && id === 'quick' && !third) {
    const nameHe = String(body?.name_he ?? '').trim()
    if (!nameHe) throw makeError(422, 'תנו לתבנית שם.', { errors: { name_he: ['תנו לתבנית שם.'] } })
    const fields = { ...body, _logoUrl: state.assets?.get(body?.logo_asset_id), ...bandImages(state, body) }
    const url = quickPage(fields)
    const template = { id: nextId('tpl'), name_he: nameHe, kind: 'quick', is_default: state.templates.length === 0, status: 'ready', thumbnail_url: url, created_at: nowIso(), updated_at: nowIso(), pages: [{ page: 1, width: WIDTH, height: HEIGHT, url }], parts: [], content_region: null, suggested_region: null, error_he: null, _fields: fields }
    state.templates.push(template)
    return { template: publicTemplate(template) }
  }
  if (method === 'POST' && id === 'assets') {
    const file = fileOf(body)
    if (!file) throw makeError(422, 'בחרו קובץ תמונה.')
    const assetId = nextId('asset')
    state.assets = state.assets ?? new Map()
    // A data URL, which a page drawn as an SVG image can show (a blob URL it cannot).
    return dataUrlOf(file).then((url) => {
      state.assets.set(assetId, url)
      return { asset_id: assetId, url }
    })
  }
  if (!id) throw makeError(404, 'נתיב התבניות לא קיים')
  const template = find(state, id)
  if (method === 'GET' && !third) return { template: publicTemplate(template) }
  if (method === 'PATCH' && !third) {
    if (body?.name_he !== undefined) {
      const nameHe = String(body.name_he).trim()
      if (!nameHe) throw makeError(422, 'תנו לתבנית שם.', { errors: { name_he: ['תנו לתבנית שם.'] } })
      template.name_he = nameHe
    }
    if (body && 'content_region' in body) {
      if (template.kind !== 'word') throw makeError(422, 'אפשר לבחור אזור לתוכן רק בתבנית מקובץ Word.', { errors: { content_region: ['אפשר לבחור אזור לתוכן רק בתבנית מקובץ Word.'] } })
      if (template.status === 'analyzing') throw makeError(409, 'התבנית עדיין בעיבוד. נסו שוב בעוד רגע.')
      if (body.content_region === null) {
        // Back to the region suggested.
        template.content_region = null
      } else {
        const region = body.content_region.part_id
          ? template.parts.find(part => part.id === body.content_region.part_id)
          : body.content_region
        if (!region?.box) throw makeError(422, 'האזור שנבחר לא נמצא בתבנית.', { errors: { content_region: ['האזור שנבחר לא נמצא בתבנית.'] } })
        // As C's API (R4): an area thinner than a line of text is no area
        if (!body.content_region.part_id && Number(region.box.h) < 0.02) throw makeError(422, 'האזור שסימנתם צר מדי. גררו מסגרת גבוהה יותר.', { errors: { content_region: ['האזור שסימנתם צר מדי. גררו מסגרת גבוהה יותר.'] } })
        template.content_region = { page: region.page, box: region.box }
      }
    }
    // What a part is, said by the person (R4): stored, and back to the engine's reading when the same.
    // Leaving a block out, or moving a body block into a header or footer, waits for the engine: saved, and said.
    if (Array.isArray(body?.parts)) {
      const roles = ['header', 'footer', 'declaration', 'signatures', 'fixed_text', 'ignore']
      for (const change of body.parts) {
        const part = template.parts.find(entry => entry.id === change?.id)
        if (!part || !roles.includes(change.kind)) continue
        part.kind = change.kind
        part.kind_source = change.kind === part.engine_kind ? 'engine' : 'person'
        const needsEngine = change.kind === 'ignore' || (['header', 'footer'].includes(change.kind) && !['header', 'footer'].includes(part.engine_kind))
        part.applied = !(needsEngine && safeFail('parts-not-applied'))
      }
      const waiting = template.parts.some(part => part.applied === false)
      template.warnings = (template.warnings ?? []).filter(warning => warning.code !== 'part_not_applied')
      if (waiting) template.warnings.push({ code: 'part_not_applied', text_he: 'הסימון נשמר; הוא ייכנס לתוקף בעדכון הבא.', part_id: null, action: 'none' })
    }
    if (body?.is_default === true) state.templates.forEach((entry) => { entry.is_default = entry.id === template.id })
    if (template.kind === 'quick' && ['org_name_he', 'lines', 'footer_he', 'declaration_he', 'logo_asset_id', 'header_layout', 'logo_size', 'receipt_stamp', 'scan_box', 'accent', 'font', 'numbering', 'section_boxes', 'applicant_signature', 'page_numbers', 'form_number', 'form_code_prefix', 'gender_note', 'preset', ...IMAGE_KEYS].some(key => body?.[key] !== undefined)) {
      const logoUrl = 'logo_asset_id' in body ? (body.logo_asset_id ? state.assets?.get(body.logo_asset_id) ?? null : null) : template._fields?._logoUrl
      const merged = { ...template._fields, ...body }
      template._fields = { ...merged, _logoUrl: logoUrl, ...bandImages(state, merged) }
      template.pages = [{ page: 1, width: WIDTH, height: HEIGHT, url: quickPage(template._fields) }]
      template.thumbnail_url = template.pages[0].url
    }
    template.updated_at = nowIso()
    return { template: publicTemplate(template) }
  }
  if (method === 'POST' && third === 'test') {
    if (template.status === 'analyzing') throw makeError(409, 'התבנית עדיין בעיבוד. נסו שוב בעוד רגע.')
    // As C's API: a whole form is drawn in only where the person marked
    if (template.layout === 'full_form' && !template.content_region) {
      throw makeError(422, 'התבנית הזו היא טופס מלא. לפני שיוצרים בה טופס, סמנו בעמוד איפה יבוא הטופס החדש, או בחרו את כל הגוף שבין הכותרות.', { code: 'region_needed', action: 'mark_region' })
    }
    if (template.status === 'failed') throw makeError(422, 'לא הצלחנו להציג תצוגה מקדימה כרגע. נסו שוב בעוד רגע.')
    // As the API answers: where the engine drew what the form itself draws (`parts`): on its own page (a quick
    // template) and, from engine 0.5.3.16, in a Word template too, the form's body only (its title to its end)
    const sampleBody = [{ kind: 'body', page: 1, box: box(56, 124, 483, 258) }]
    if (template.kind === 'quick') {
      return { pages: [{ page: 1, url: quickPage(template._fields ?? { org_name_he: template.name_he }, 'sample') }], parts: sampleBody }
    }
    // A seeded template carrying the engine's own sample (a recorded real render, before 0.5.3.16) shows that, unframed
    if (Array.isArray(template._samplePages) && template._samplePages.length) return { pages: template._samplePages, parts: [] }
    // A Word template's sample is its own page, as the engine draws it: the file's header (or the logo and
    // details at the top of its body) and its footer exactly as they are, the sample form under them; its
    // declaration and signatures are the file's own, so no part (only what the form draws has one)
    const page = templatePageSvg({ ...WORD_LOOK, orgName: template._org ?? WORD_LOOK.orgName, body: 'sample' })
    return { pages: [{ page: 1, url: page }], parts: sampleBody }
  }
  if (method === 'POST' && third === 'duplicate') {
    const copy = { ...structuredClone({ ...template, _readyAt: undefined }), id: nextId('tpl'), name_he: `עותק של ${template.name_he}`, is_default: false, created_at: nowIso(), updated_at: nowIso() }
    state.templates.push(copy)
    return { template: publicTemplate(copy) }
  }
  if (method === 'POST' && third === 'file') {
    if (template.kind !== 'word') throw makeError(422, 'אפשר להחליף קובץ רק בתבנית מקובץ Word.')
    if (!fileOf(body)) throw makeError(422, 'בחרו קובץ Word.')
    Object.assign(template, { status: 'analyzing', pages: [], parts: [], suggested_region: null, content_region: null, error_he: null, _readyAt: Date.now() + ANALYSE_MS, updated_at: nowIso() })
    return { template: publicTemplate(template) }
  }
  if (method === 'DELETE' && !third) {
    if (state.templates.length <= 1) throw makeError(409, 'זו התבנית היחידה בסביבת העבודה, ולכן אי אפשר למחוק אותה.')
    const wasDefault = template.is_default
    state.templates = state.templates.filter(entry => entry.id !== template.id)
    if (wasDefault) {
      const newest = [...state.templates].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0]
      if (newest) newest.is_default = true
    }
    return null
  }
  throw makeError(404, 'נתיב התבניות לא קיים')
}
