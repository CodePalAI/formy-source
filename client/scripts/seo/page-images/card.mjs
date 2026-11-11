// The share card of a page: 1200×630, in Formy's colours, rendered from HTML by
// Playwright with the site's own font (docs/seo/images/README.md, "Cards").
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { PAGE_CARD_SIZE } from '../../../lib/seo/page-images.js'
import { PUBLIC_DIR } from './lib.mjs'

// Inlined, so the card page (about:blank) needs no file access to load it.
const RUBIK = `data:font/woff2;base64,${readFileSync(join(PUBLIC_DIR, 'fonts/rubik/Rubik-VariableFont_wght.woff2')).toString('base64')}`

// The asterisk of Formy's logo (/img/logo-96.png), as drawn in /img/social-preview.svg.
const ASTERISK = 'M60 0 C68 0 75 6 76 14 L78 42 L100 26 C107 21 117 23 121 30 C125 38 123 47 116 51 L94 64 L116 77 C123 82 125 91 121 98 C117 105 107 107 100 102 L78 86 L76 114 C75 122 68 128 60 128 C52 128 45 122 44 114 L42 86 L20 102 C13 107 3 105 -1 98 C-5 91 -3 82 4 77 L26 64 L4 51 C-3 47 -5 38 -1 30 C3 23 13 21 20 26 L42 42 L44 14 C45 6 52 0 60 0 Z'

export const escapeHtml = value => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')

// Long names get a smaller size, so every headline fits in three lines. A
// card of words alone has the width for a step larger.
export function headlineSize(text, { bare = false } = {}) {
  const length = String(text || '').length
  const sizes = bare ? [84, 72, 62, 54] : [72, 62, 54, 46]
  if (length <= 16) return sizes[0]
  if (length <= 26) return sizes[1]
  if (length <= 40) return sizes[2]
  return sizes[3]
}

// Phrases a headline or sub never breaks inside: fixed terms, whose halves
// mean little apart ("שביעות רצון", "חוות דעת"), and names. Each is two
// words; a longer one is two overlapping pairs ("Adobe Acrobat", "Acrobat
// Sign"). The facts files keep every card's lines (`lines`), so a review
// reads the breaks as text and adds what it finds here. A number also stays
// with the word before it ("טופס 116", "מס 2026"), and a short word that leads
// into the next one stays with it, so no line ends on "על" or "the" and a
// balanced wrap breaks between ideas. Of two lead words in a row only the
// second binds, so a pair whose first word must not end a line ("לא רק",
// "עם כמה") is listed here too.
const KEEP_TOGETHER = Object.freeze([
  'תיאום מס', 'נקודות זיכוי', 'מס הכנסה', 'ביטוח לאומי', 'עורכי דין', 'ועד בית', 'שעות נוספות',
  'חשבונית מס', 'הטמעה באתר', 'התראת SMS', 'קישור אישי', 'אישור לקוח', 'על כל',
  'מקצה לקצה', 'הצעת מחיר', 'הצעת המחיר', 'חוזה שכירות', 'קביעת תור', 'מערכת חתימות', 'מערכות חתימה',
  'מערכת טפסים', 'תוכנית השותפים', 'שעות עבודה', 'עובד חדש', 'רכישת כרטיסים', 'יומן עבודה',
  'ראיון עזיבה', 'צרכי הדרכה', 'שביעות רצון', 'חוות דעת', 'אי התאמה', 'הערכה עצמית', 'הערכת ביצועים',
  'הערכת שווי', 'פיתוח קריירה', 'משאבי אנוש', 'אישור הגעה', 'אישור הורים', 'אישור עקרוני',
  'הצהרת בריאות', 'הסכם סודיות', 'טיפול רפואי', 'נקיטת עמדה', 'שאלון הכנה', 'ספר מחזור',
  'מודעת דרושים', 'עדכון פרטים', 'רישום אורחים', 'יידוע הורים', 'אסיפת דיירים', 'השתלמות מקצועית',
  'פרויקט בנייה', 'טורניר גיימינג', 'פרסום תמונות', 'איסוף מסמכים', 'הכנה לשיחת', 'שיחת המשך',
  'חתימה דיגיטלית', 'תיעוד החתימה', 'טופס דיגיטלי', 'טופס PDF', 'טפסי Formy', 'טפסי ההדפסה', 'מסמך מוכן',
  'שדה מחושב', 'לוגיקה מותנית', 'עוזר ה-AI', 'בקשה לתור', 'תאריך ושעה', 'לחותם אחד', 'PDF לכל',
  'רק אחרי', 'לא רק', 'עם כמה',
  'Adobe Acrobat', 'Acrobat Sign', 'field IDs',
  'Google Analytics', 'Google Drive', 'Google Forms', 'Google Sheets', 'Microsoft Forms', 'Zoho Forms', 'Zoho Sign',
])
const LEAD_WORDS = Object.freeze({
  he: ['על', 'של', 'את', 'עם', 'מה', 'ומה', 'כל', 'מכל', 'לכל', 'בכל', 'או', 'גם', 'לא', 'בין', 'אם', 'כי', 'איך', 'ואיך', 'מי', 'ומי', 'למי', 'מתי', 'ומתי', 'מול', 'עד', 'ועד', 'אל', 'לפני', 'אחרי', 'בלי', 'רק', 'כמה', 'דרך'],
  en: ['a', 'an', 'the', 'of', 'to', 'for', 'with', 'by', 'and', 'or', 'in', 'on'],
})
// Only the last of two lead words binds ("with the·SDK"), so no chain grows
// wider than a line.
const LEAD_WORD = Object.fromEntries(Object.entries(LEAD_WORDS)
  .map(([lang, words]) => [lang, new RegExp(`(?<=^|\\s)(${words.join('|')}) (?!(?:${words.join('|')})(?:\\s|$))(?=\\S)`, 'giu')]))

export function keepTogether(text, lang = 'he') {
  let result = String(text || '').replace(/(\S) (\d[\d.,/-]*)(?=\s|$|[,.:;!?])/g, '$1\u00A0$2')
  for (const phrase of KEEP_TOGETHER) result = result.replaceAll(phrase, phrase.replace(' ', '\u00A0'))
  return result.replace(LEAD_WORD[lang] || LEAD_WORD.he, '$1\u00A0')
}

// A hyphenated word ("filled-in", "ו-HTTPS") never breaks at its hyphen. The
// punctuation after it stays outside, so a colon break can still find ": ".
const HYPHENATED = /[^\s-]+(?:-[^\s:;,.!?"'-]+)+/gu

/** A headline or sub as HTML: escaped, with keepTogether's bonds and whole hyphenated words. */
export function cardText(text, lang = 'he') {
  const raw = keepTogether(text, lang)
  let html = ''
  let last = 0
  for (const match of raw.matchAll(HYPHENATED)) {
    html += `${escapeHtml(raw.slice(last, match.index))}<span class="nw">${escapeHtml(match[0])}</span>`
    last = match.index + match[0].length
  }
  return html + escapeHtml(raw.slice(last))
}

const pngDataUrl = buffer => `data:image/png;base64,${Buffer.from(buffer).toString('base64')}`

const MIME = { png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg' }

/** An image file's bytes as a data URL, so the card page loads nothing. */
export function imageDataUrl(buffer, format) {
  const type = MIME[String(format).toLowerCase()]
  if (!type) throw new Error(`no data URL type for ${format}`)
  return `data:${type};base64,${Buffer.from(buffer).toString('base64')}`
}

// Where each kind of visual sits, on the reading-end side of the card, and
// how wide that leaves the words. A wide screenshot sits in a panel, a tall
// one on a phone like a template's form, and code in a dark panel at most
// `width` wide (codeLayout narrows it to short code).
export const VISUAL_LAYOUT = Object.freeze({
  phones: { text: 528 },
  wide: { text: 508, width: 520, inset: 56 },
  tall: { text: 600 },
  code: { width: 540, inset: 56 },
})

// Two phones stand side by side, the first nearer the words and a little
// higher. Three stand in a cascade: the first in front, the others behind it
// toward the words and higher, so each shows the start of its lines (the
// right side in Hebrew) and its title.
const FAN = Object.freeze({
  2: [{ end: 262, top: 50, width: 255 }, { end: 14, top: 112, width: 255 }],
  3: [{ end: 0, top: 128, width: 240 }, { end: 140, top: 84, width: 225 }, { end: 290, top: 40, width: 210 }],
})

// The words of a card with no picture stop 308px from the far edge, clear of
// the mark, which reaches 290px in.
const BARE_TEXT_WIDTH = 820
// Where the words start, from the card's reading-start edge.
const TEXT_START = 72

const SURFACE_SHADOW = '0 30px 80px rgba(8, 20, 60, 0.45)'

function visualCss(visual, height) {
  if (visual.kind === 'phones') {
    return `
  .fan { position: absolute; inset-inline-end: 40px; top: 0; width: 520px; height: ${height}px; }
  .fan .device { position: absolute; border-radius: 28px 28px 0 0; background: #fff; overflow: hidden; border: 1px solid transparent;
    box-shadow: ${SURFACE_SHADOW}, 0 0 0 8px rgba(255, 255, 255, 0.14); }
  .fan .device img { display: block; width: 100%; height: auto; }`
  }
  if (visual.kind === 'wide') {
    const { width, inset } = VISUAL_LAYOUT.wide
    return `
  .panel { position: absolute; inset-inline-end: ${inset}px; top: ${Math.round((height - visual.height) / 2)}px; width: ${width}px; height: ${visual.height}px;
    border-radius: 18px; background: #fff; overflow: hidden; border: 1px solid transparent; box-shadow: ${SURFACE_SHADOW}, 0 0 0 6px rgba(255, 255, 255, 0.14); }
  .panel img { display: block; width: ${width}px; height: ${visual.height}px; }`
  }
  if (visual.kind === 'code') {
    const { inset } = VISUAL_LAYOUT.code
    const { size, width } = codeLayout(visual.code)
    return `
  .code { position: absolute; inset-inline-end: ${inset}px; top: 50%; transform: translateY(-50%); width: ${width}px; padding: 30px ${CODE_PADDING}px;
    border-radius: 18px; background: #0b1226; border: 1px solid transparent; box-shadow: ${SURFACE_SHADOW}, 0 0 0 6px rgba(255, 255, 255, 0.14); }
  .code pre { font-family: Menlo, 'DejaVu Sans Mono', monospace; font-size: ${size}px; line-height: 1.55; font-weight: 500; color: #e2e8f0; white-space: pre; direction: ltr; text-align: left; }`
  }
  return ''
}

// Code is set as large as its longest line and its line count allow, so a
// short excerpt stays legible where the card is shown small. Both monospace
// fonts advance 0.602em a character; at the smallest size the panel takes
// 42 characters a line and 12 lines, the limits the registry check enforces.
const CODE_PADDING = 28
const CODE_SIZES = Object.freeze([26, 24, 22, 20, 19])
const CODE_MAX_HEIGHT = 420
const MONO_ADVANCE = 0.602

export function codeFontSize(code) {
  const inner = VISUAL_LAYOUT.code.width - 2 * CODE_PADDING - 2
  const lines = String(code || '').split('\n')
  const longest = Math.max(...lines.map(line => line.length))
  const fits = size => longest * size * MONO_ADVANCE <= inner && lines.length * size * 1.55 <= CODE_MAX_HEIGHT
  return CODE_SIZES.find(fits) ?? CODE_SIZES[CODE_SIZES.length - 1]
}

// The panel narrows to short code, down to the width that leaves the words
// as wide as beside a phone, and the words take the room it frees.
const CODE_GAP = 44

export function codeLayout(code) {
  const size = codeFontSize(code)
  const longest = Math.max(...String(code || '').split('\n').map(line => line.length))
  const { width: widest, inset } = VISUAL_LAYOUT.code
  const narrowest = PAGE_CARD_SIZE.width - TEXT_START - inset - CODE_GAP - VISUAL_LAYOUT.tall.text
  const width = Math.min(widest, Math.max(narrowest, Math.ceil(longest * size * MONO_ADVANCE) + 2 * CODE_PADDING + 2))
  return { size, width, text: PAGE_CARD_SIZE.width - TEXT_START - inset - CODE_GAP - width }
}

function visualMarkup(visual) {
  if (visual.kind === 'phones') {
    const slots = FAN[visual.images.length]
    const devices = visual.images.map((src, index) => {
      const slot = slots[index]
      const style = `inset-inline-end:${slot.end}px;top:${slot.top}px;width:${slot.width}px;height:${PAGE_CARD_SIZE.height - slot.top + 40}px;z-index:${slots.length - index};`
      return `<div class="device" style="${style}"><img alt="" src="${src}"></div>`
    })
    return `<div class="fan">${devices.join('')}</div>`
  }
  if (visual.kind === 'wide') return `<div class="panel"><img alt="" src="${visual.images[0]}"></div>`
  if (visual.kind === 'tall') return `<div class="phone"><img alt="" src="${visual.images[0]}"></div>`
  if (visual.kind === 'code') return `<div class="code"><pre>${escapeHtml(visual.code)}</pre></div>`
  return ''
}

/**
 * A card's HTML. `shot` is a phone capture (PNG at 2x of 390 CSS px) shown
 * on the reading-end side, or null for a card of words alone. `visual` is
 * any other picture beside the words (`{ kind, images, height, code }`, see
 * VISUAL_LAYOUT); `lang: 'en'` lays the card out left to right.
 */
export function cardHtml({ kicker, headline, sub, footer = 'formy.co.il', accent = 'brand', shot = null, visual = null, lang = 'he' }) {
  const { width, height } = PAGE_CARD_SIZE
  // A card of words alone carries the logo's asterisk, large and faint, in
  // the corner a picture would take, clear of the words.
  const bare = !visual && !shot
  const size = headlineSize(headline, { bare })
  const textWidth = visual?.kind === 'code' ? codeLayout(visual.code).text
    : visual ? VISUAL_LAYOUT[visual.kind].text
      : shot ? VISUAL_LAYOUT.tall.text : BARE_TEXT_WIDTH
  const chip = accent === 'gov'
    ? 'background:#fbbf24;color:#1c1917;'
    : 'background:rgba(255,255,255,0.16);color:#ffffff;box-shadow:inset 0 0 0 1px rgba(255,255,255,0.28);'
  return `<!doctype html>
<html lang="${lang}" dir="${lang === 'he' ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8">
<style>
  @font-face { font-family: Rubik; src: url("${RUBIK}") format("woff2"); font-weight: 300 900; font-display: block; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: ${width}px; height: ${height}px; overflow: hidden; }
  body {
    font-family: Rubik, sans-serif;
    color: #fff;
    background:
      radial-gradient(900px 520px at 85% -10%, rgba(125, 211, 252, 0.22), transparent 60%),
      linear-gradient(135deg, #1f3a85 0%, #1e4fd0 58%, #2563eb 100%);
    position: relative;
    -webkit-font-smoothing: antialiased;
  }
  .text {
    position: absolute;
    inset-block: 56px 52px;
    inset-inline-start: ${TEXT_START}px;
    width: ${textWidth}px;
    display: flex;
    flex-direction: column;
  }
  .brand { display: flex; align-items: center; gap: 14px; font-weight: 700; font-size: 38px; letter-spacing: -0.01em; direction: ltr; align-self: flex-start; }
  .brand svg { width: 40px; height: 42px; }
  .kicker { align-self: flex-start; margin-top: 44px; padding: 10px 22px; border-radius: 999px; font-size: 28px; font-weight: 600; line-height: 1.2; ${chip} }
  h1 { margin-top: 26px; font-size: ${size}px; line-height: 1.12; font-weight: 800; letter-spacing: -0.015em; text-wrap: balance; overflow-wrap: anywhere;
    display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .sub { margin-top: 22px; font-size: 28px; line-height: 1.35; font-weight: 400; color: #dbe7ff; text-wrap: balance; }
  .nw { white-space: nowrap; }
  .footer { margin-top: auto; font-size: 26px; font-weight: 500; color: #dbe7ff; direction: ltr; align-self: flex-start; }
  .phone {
    position: absolute;
    inset-inline-end: 84px;
    top: 64px;
    width: 400px;
    height: ${height}px;
    border-radius: 32px 32px 0 0;
    background: #fff;
    overflow: hidden;
    box-shadow: 0 30px 80px rgba(8, 20, 60, 0.45), 0 0 0 8px rgba(255, 255, 255, 0.14);
  }
  .phone img { display: block; width: 100%; height: auto; }${visual ? visualCss(visual, height) : ''}${bare ? `
  .mark { position: absolute; inset-inline-end: -110px; bottom: -130px; width: 400px; height: 388px; opacity: 0.08; }` : ''}
</style>
</head>
<body>
  <div class="text">
    <div class="brand"><svg viewBox="-6 0 132 128" aria-hidden="true"><path fill="#fff" d="${ASTERISK}"/></svg>Formy</div>
    ${kicker ? `<div class="kicker">${escapeHtml(kicker)}</div>` : ''}
    <h1>${cardText(headline, lang)}</h1>
    ${sub ? `<p class="sub">${cardText(sub, lang)}</p>` : ''}
    <div class="footer">${escapeHtml(footer)}</div>
  </div>
  ${shot ? `<div class="phone"><img alt="" src="${pngDataUrl(shot)}"></div>` : ''}${visual ? visualMarkup(visual) : ''}${bare ? `
  <svg class="mark" viewBox="-6 0 132 128" aria-hidden="true"><path fill="#fff" d="${ASTERISK}"/></svg>` : ''}
</body>
</html>`
}

export const MIN_HEADLINE_SIZE = 40

/**
 * Renders a card's HTML to a 1200×630 PNG. A headline that does not fit in
 * three lines gets a smaller size, down to MIN_HEADLINE_SIZE; the words below
 * it have to fit above the footer too. No line of the headline or the sub
 * holds a single word, unless it is a headline's opening "...:" on a line of
 * its own; a card that cannot avoid one fails, so its words get shorter.
 * Returns the PNG and the lines the headline and the sub broke into, which
 * the facts file keeps so a review can read every card's breaks as text.
 */
export async function renderCard(browser, html) {
  const page = await browser.newPage({ viewport: { width: PAGE_CARD_SIZE.width, height: PAGE_CARD_SIZE.height }, deviceScaleFactor: 1 })
  try {
    await page.setContent(html, { waitUntil: 'load' })
    await page.evaluate(() => document.fonts.ready)
    const fontOk = await page.evaluate(() => document.fonts.check('800 40px Rubik'))
    if (!fontOk) throw new Error('the card font did not load')
    const { problem, lines } = await page.evaluate((minimum) => {
      const heading = document.querySelector('h1')
      const sub = document.querySelector('.sub')
      const text = document.querySelector('.text')
      const footer = document.querySelector('.footer')
      const fits = () => heading.scrollHeight <= heading.clientHeight + 2
        && heading.scrollWidth <= heading.clientWidth + 1
        && (!sub || sub.scrollWidth <= sub.clientWidth + 1)
        && (!footer || footer.getBoundingClientRect().bottom <= text.getBoundingClientRect().bottom + 1)
        && (!footer || !footer.previousElementSibling || footer.previousElementSibling.getBoundingClientRect().bottom <= footer.getBoundingClientRect().top - 16)
      // The words of each line an element shows: words are what ordinary
      // spaces separate, so a no-break space keeps a bound phrase one word.
      const lineWords = (element) => {
        const nodes = []
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
        let start = 0
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          nodes.push({ node, start })
          start += node.textContent.length
        }
        const whole = nodes.map(({ node }) => node.textContent).join('')
        const middle = (index) => {
          const { node, start: from } = nodes.findLast(entry => entry.start <= index)
          const range = document.createRange()
          range.setStart(node, index - from)
          range.setEnd(node, index - from + 1)
          const rect = [...range.getClientRects()].find(box => box.width > 0) || range.getBoundingClientRect()
          return rect.top + rect.height / 2
        }
        const step = parseFloat(getComputedStyle(element).lineHeight) / 2
        const lines = []
        for (const match of whole.matchAll(/[^ \t\r\n]+/g)) {
          const y = middle(match.index)
          const line = lines.find(entry => Math.abs(entry.y - y) < step)
          if (line) line.words.push(match[0])
          else lines.push({ y, words: [match[0]] })
        }
        return lines.sort((a, b) => a.y - b.y).map(line => line.words)
      }
      // A phrase bound with no-break spaces counts as its words: a line that
      // holds only "מקצה לקצה" holds two.
      const wordCount = words => words.reduce((sum, word) => sum + word.split('\u00A0').filter(Boolean).length, 0)
      const lonely = (element) => {
        const lines = lineWords(element)
        return lines.length > 1 && lines.some((words, index) => wordCount(words) === 1 && !(element === heading && index === 0 && words[0].endsWith(':')))
      }
      const lines = () => lineWords(heading).length
      // A headline that wraps anyway breaks after its colon when what follows
      // fits on one line, so each line holds one idea ("טופס 116:" over
      // "איך עושים תיאום מס"), at the largest size where it does. Otherwise it
      // wraps in balanced lines at the largest size that fits. The space
      // before the break hangs at the line's end, unseen.
      const markup = heading.innerHTML
      const colon = markup.indexOf(': ')
      if (colon > 0 && lines() > 1) {
        const broken = `${markup.slice(0, colon + 1)} <br>${markup.slice(colon + 2)}`
        let split = false
        for (let next = parseFloat(getComputedStyle(heading).fontSize); next >= minimum && !split; next -= 2) {
          heading.style.fontSize = `${next}px`
          heading.innerHTML = broken
          split = fits() && lines() === 2 && !lonely(heading)
        }
        if (!split) {
          heading.innerHTML = markup
          heading.style.fontSize = ''
        }
      }
      const largest = parseFloat(getComputedStyle(heading).fontSize)
      let size = largest
      while (!fits() && size > minimum) {
        size -= 2
        heading.style.fontSize = `${size}px`
      }
      if (!fits()) return { problem: 'the card headline does not fit' }
      // A word alone on a line: try the wrap that avoids one ("pretty"), then
      // smaller sizes, before giving up.
      const settle = (element, sizes) => {
        if (!lonely(element)) return true
        for (const next of sizes) {
          if (next !== null) element.style.fontSize = `${next}px`
          for (const wrap of ['balance', 'pretty']) {
            element.style.textWrap = wrap
            if (fits() && !lonely(element)) return true
          }
        }
        return false
      }
      const smaller = []
      for (let next = size - 2; next >= minimum; next -= 2) smaller.push(next)
      if (!settle(heading, [null, ...smaller])) return { problem: 'the card headline leaves a word alone on a line; shorten or reword it' }
      if (sub && !settle(sub, [null])) return { problem: 'the card sub leaves a word alone on a line; shorten or reword it' }
      const lineTexts = element => lineWords(element).map(words => words.join(' ').replaceAll('\u00A0', ' '))
      return { problem: null, lines: { headline: lineTexts(heading), ...(sub ? { sub: lineTexts(sub) } : {}) } }
    }, MIN_HEADLINE_SIZE)
    if (problem) throw new Error(problem)
    return { png: await page.screenshot({ type: 'png', clip: { x: 0, y: 0, ...PAGE_CARD_SIZE } }), lines }
  } finally {
    await page.close()
  }
}
