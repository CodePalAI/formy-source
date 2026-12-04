const WIDTH = 595
const HEIGHT = 842
const RIGHT = 535
const LEFT = 60

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function hashSeed(seed) {
  let value = 2166136261
  const text = String(seed ?? 'studio')
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index)
    value = Math.imul(value, 16777619)
  }
  return value >>> 0
}

function mulberry32(seed) {
  let value = seed >>> 0
  return function next() {
    value += 0x6d2b79f5
    let mixed = value
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1)
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61)
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296
  }
}

function bars(y, count, random) {
  return Array.from({ length: count }, (_, index) => {
    const width = 220 + Math.floor(random() * 190)
    const x = RIGHT - width
    return `<rect x="${x}" y="${y + index * 13}" width="${width}" height="5" fill="#d1d5db" rx="2"/>`
  }).join('')
}

function fieldCells(y, labels) {
  const cellWidth = 110
  return labels.map((label, index) => {
    const x = RIGHT - ((index + 1) * cellWidth)
    return `<rect x="${x}" y="${y}" width="${cellWidth}" height="38" fill="none" stroke="#9ca3af" stroke-width="1"/><text x="${x + cellWidth - 8}" y="${y + 14}" text-anchor="end" font-size="9" fill="#4b5563">${esc(label)}</text>`
  }).join('')
}

function emblem(oldLogo) {
  const color = oldLogo ? '#111827' : '#1d4ed8'
  const glyph = oldLogo
    ? '<path d="M21 13v23M13 19h16M16 27h10M19 13c-4 5-4 10 0 15M23 13c4 5 4 10 0 15" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/>'
    : '<path d="M13 26c7-10 16-10 23-2M15 34c8-7 17-7 24 0" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="27" cy="22" r="3" fill="#fff"/>'
  return `<circle cx="514" cy="42" r="24" fill="${color}"/>${glyph}`
}

function strings(lang) {
  if (lang === 'ar') {
    return {
      orgOld: 'مؤسسة التأمين الوطني',
      orgNew: 'التأمين الوطني',
      unit: 'قسم المخصصات',
      family: 'اسم العائلة',
      first: 'الاسم الشخصي',
      id: 'رقم الهوية',
      date: 'التاريخ',
      section: 'تفاصيل مقدم الطلب',
      declaration: 'تصريح',
      signature: 'توقيع',
      whatsapp: 'يمكن التواصل معنا أيضاً عبر واتساب: 050-0000000',
      fax: 'فاكس: 02-0000000',
    }
  }
  return {
    orgOld: 'המוסד לביטוח לאומי',
    orgNew: 'הביטוח הלאומי',
    unit: 'אגף הגמלאות',
    family: 'שם משפחה',
    first: 'שם פרטי',
    id: 'מספר זהות',
    date: 'תאריך',
    section: 'פרטי המבקש',
    declaration: 'הצהרה',
    signature: 'חתימה',
    whatsapp: 'ניתן לפנות אלינו גם בוואטסאפ: 050-0000000',
    fax: 'פקס: 02-0000000',
  }
}

function sectionSvg(number, y, title, labels, random) {
  return `<rect x="${LEFT}" y="${y}" width="475" height="122" fill="none" stroke="#6b7280" stroke-width="1"/>
    <rect x="${LEFT}" y="${y}" width="475" height="24" fill="#f3f4f6"/>
    <text x="${RIGHT - 10}" y="${y + 17}" text-anchor="end" font-size="12" font-weight="700">${number}. ${esc(title)}</text>
    ${fieldCells(y + 38, labels)}
    ${bars(y + 86, 2, random)}`
}

/** A line's box as the engine gives it: its glyphs, padded by 3 pt above and below. */
function lineBox(id, x, top, w, h) {
  return { id, x: x / WIDTH, y: (top - 3) / HEIGHT, w: w / WIDTH, h: (h + 6) / HEIGHT }
}

/**
 * The changed areas of a stand-in page, as the engine marks them: only what
 * the request changes, each on its own line of the page (the organisation's
 * name, the emblem, the fax line, the WhatsApp line, the printed version).
 */
export function pageBoxes(options = {}) {
  const boxes = []
  if (options.orgName) boxes.push(lineBox('org_name', 320, 27, 154, 14))
  if (options.emblem) boxes.push({ id: 'emblem', x: 490 / WIDTH, y: 18 / HEIGHT, w: 48 / WIDTH, h: 48 / HEIGHT })
  if (options.whatsapp) boxes.push(lineBox('whatsapp', 245, 784, 290, 11))
  else if (options.faxLine) boxes.push(lineBox('fax', RIGHT - 82, 784, 82, 11))
  if (options.version) boxes.push(lineBox('version', RIGHT - 78, 808, 78, 9))
  return boxes
}

export function pageSvg(options = {}) {
  const {
    title = 'טופס הביטוח הלאומי',
    code = '972',
    version = '04.2026',
    oldName = true,
    oldLogo = true,
    whatsapp = false,
    page = 1,
    pages = 1,
    seed = code,
    lang = 'he',
  } = options
  const random = mulberry32(hashSeed(`${seed}:${page}`))
  // Long titles shrink to stay on the page, as a typesetter would.
  const titleSize = Math.max(11, Math.min(19, Math.floor(820 / Math.max(1, String(title).length))))
  const text = strings(lang)
  const orgName = oldName ? text.orgOld : text.orgNew
  const sectionCount = 2 + Math.floor(random() * 2)
  const sections = Array.from({ length: sectionCount }, (_, index) => {
    const titles = [text.section, 'פרטי התביעה', 'פרטי חשבון בנק', text.declaration]
    return sectionSvg(index + 1, 178 + index * 132, titles[index] ?? text.section, [text.family, text.first, text.id, text.date], random)
  }).join('')
  const whatsappLine = whatsapp
    ? `<text x="${RIGHT}" y="792" text-anchor="end" font-size="10" fill="#111827">${esc(text.whatsapp)}</text>`
    : ''
  const faxLine = !whatsapp && options.fax !== false
    ? `<text x="${RIGHT}" y="792" text-anchor="end" font-size="10" fill="#111827">${esc(text.fax)}</text>`
    : ''
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}">
    <rect width="595" height="842" fill="#fff"/>
    <g font-family="Arial, sans-serif" fill="#111827">
      ${emblem(oldLogo)}
      <text x="474" y="38" text-anchor="end" font-size="15" font-weight="700">${esc(orgName)}</text>
      <text x="474" y="57" text-anchor="end" font-size="11">${esc(text.unit)}</text>
      <text x="${LEFT}" y="42" text-anchor="start" font-size="12" font-weight="700">בל/${esc(code)}</text>
      <text x="297" y="121" text-anchor="middle" font-size="${titleSize}" font-weight="700">${esc(title)}</text>
      <line x1="${LEFT}" y1="143" x2="${RIGHT}" y2="143" stroke="#9ca3af" stroke-width="1"/>
      ${sections}
      <rect x="${LEFT}" y="690" width="475" height="70" fill="none" stroke="#6b7280"/>
      <text x="${RIGHT - 10}" y="712" text-anchor="end" font-size="12" font-weight="700">${esc(text.declaration)}</text>
      ${bars(730, 2, random)}
      <line x1="330" y1="760" x2="510" y2="760" stroke="#111827"/>
      <text x="510" y="775" text-anchor="end" font-size="9">${esc(text.signature)}</text>
      ${whatsappLine}${faxLine}
      <text x="${LEFT}" y="815" text-anchor="start" font-size="9">עמוד ${page} מתוך ${pages}</text>
      <text x="${RIGHT}" y="815" text-anchor="end" font-size="9">בל/${esc(code)} (${esc(version)})</text>
    </g>
  </svg>`

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}
