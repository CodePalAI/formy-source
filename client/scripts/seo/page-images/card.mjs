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

// Long names get a smaller size, so every headline fits in three lines.
export function headlineSize(text) {
  const length = String(text || '').length
  if (length <= 16) return 72
  if (length <= 26) return 62
  if (length <= 40) return 54
  return 46
}

// Phrases a headline never breaks inside. A number also stays with the word
// before it ("טופס 116", "מס 2026"), so a balanced wrap breaks between ideas.
const KEEP_TOGETHER = Object.freeze(['תיאום מס', 'נקודות זיכוי', 'מס הכנסה', 'ביטוח לאומי', 'עורכי דין', 'ועד בית', 'שעות נוספות'])

export function keepTogether(text) {
  let result = String(text || '').replace(/(\S) (\d[\d.,/-]*)(?=\s|$|[,.:;!?])/g, '$1\u00A0$2')
  for (const phrase of KEEP_TOGETHER) result = result.replaceAll(phrase, phrase.replace(' ', '\u00A0'))
  return result
}

const pngDataUrl = buffer => `data:image/png;base64,${Buffer.from(buffer).toString('base64')}`

/**
 * A card's HTML. `shot` is a phone capture (PNG at 2x of 390 CSS px) shown
 * on the reading-end side, or null for a card of words alone.
 */
export function cardHtml({ kicker, headline, sub, footer = 'formy.co.il', accent = 'brand', shot = null }) {
  const { width, height } = PAGE_CARD_SIZE
  const size = headlineSize(headline)
  const chip = accent === 'gov'
    ? 'background:#fbbf24;color:#1c1917;'
    : 'background:rgba(255,255,255,0.16);color:#ffffff;box-shadow:inset 0 0 0 1px rgba(255,255,255,0.28);'
  return `<!doctype html>
<html lang="he" dir="rtl">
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
    inset-inline-start: 72px;
    width: ${shot ? 600 : 1000}px;
    display: flex;
    flex-direction: column;
  }
  .brand { display: flex; align-items: center; gap: 14px; font-weight: 700; font-size: 38px; letter-spacing: -0.01em; direction: ltr; align-self: flex-start; }
  .brand svg { width: 40px; height: 42px; }
  .kicker { align-self: flex-start; margin-top: 44px; padding: 10px 22px; border-radius: 999px; font-size: 28px; font-weight: 600; line-height: 1.2; ${chip} }
  h1 { margin-top: 26px; font-size: ${size}px; line-height: 1.12; font-weight: 800; letter-spacing: -0.015em; text-wrap: balance; overflow-wrap: anywhere;
    display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .sub { margin-top: 22px; font-size: 28px; line-height: 1.35; font-weight: 400; color: #dbe7ff; }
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
  .phone img { display: block; width: 100%; height: auto; }
</style>
</head>
<body>
  <div class="text">
    <div class="brand"><svg viewBox="-6 0 132 128" aria-hidden="true"><path fill="#fff" d="${ASTERISK}"/></svg>Formy</div>
    ${kicker ? `<div class="kicker">${escapeHtml(kicker)}</div>` : ''}
    <h1>${escapeHtml(keepTogether(headline))}</h1>
    ${sub ? `<p class="sub">${escapeHtml(sub)}</p>` : ''}
    <div class="footer">${escapeHtml(footer)}</div>
  </div>
  ${shot ? `<div class="phone"><img alt="" src="${pngDataUrl(shot)}"></div>` : ''}
</body>
</html>`
}

/** Renders a card's HTML to a 1200×630 PNG. */
export async function renderCard(browser, html) {
  const page = await browser.newPage({ viewport: { width: PAGE_CARD_SIZE.width, height: PAGE_CARD_SIZE.height }, deviceScaleFactor: 1 })
  try {
    await page.setContent(html, { waitUntil: 'load' })
    await page.evaluate(() => document.fonts.ready)
    const fontOk = await page.evaluate(() => document.fonts.check('800 40px Rubik'))
    if (!fontOk) throw new Error('the card font did not load')
    const overflow = await page.evaluate(() => {
      const heading = document.querySelector('h1')
      return heading.scrollHeight > heading.clientHeight + 2
    })
    if (overflow) throw new Error('the card headline does not fit')
    return await page.screenshot({ type: 'png', clip: { x: 0, y: 0, ...PAGE_CARD_SIZE } })
  } finally {
    await page.close()
  }
}
