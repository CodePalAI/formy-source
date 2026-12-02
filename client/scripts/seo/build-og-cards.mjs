#!/usr/bin/env node
// build-og-cards.mjs — render every branded Open Graph card in
// client/data/seo/og-card-definitions.js to client/public/img/og/<id>.jpg (1200x630).
//
//   npm run seo:og:cards            # render all cards
//   node scripts/seo/build-og-cards.mjs form-101 digital-signature   # subset
//   npm run seo:og:fingerprint      # version existing JPG bytes; do not render
//   npm run seo:og:check            # read-only committed-asset integrity check
//
// Requires (same toolchain as scripts/build-og-card.sh):
//   - librsvg     (rsvg-convert)   brew install librsvg
//   - imagemagick (magick)          brew install imagemagick
//
// The SVG is built programmatically so the brand background, RTL Hebrew
// composition and per-theme motif stay in one tested place. Commit the
// regenerated JPGs, new fingerprinted copies and generated digest map alongside
// any catalog change. Keep older fingerprints for cached previews.

import { execFileSync, execSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { OG_CARDS, OG_CARD_WIDTH, OG_CARD_HEIGHT } from '../../data/seo/og-card-definitions.js'
import { fingerprintOgCards } from './fingerprint-og-cards.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const CLIENT_ROOT = resolve(__dirname, '../..')
const OUT_DIR = join(CLIENT_ROOT, 'public', 'img', 'og')

const W = OG_CARD_WIDTH
const H = OG_CARD_HEIGHT

// Brand palette (mirrors client/css/tokens.css). Background gradient matches
// the existing /img/social-preview.svg so the cards read as one family.
const BRAND = {
  grad0: '#1f3a85', // brand-800
  grad1: '#1e4fd0', // brand-600
  grad2: '#2563eb', // brand-500
  brand50: '#dbe7ff',
}

const THEME = {
  gov: { accent: '#fbbf24' }, // amber — official/forms
  signature: { accent: '#5eead4' }, // teal — signing suite
  brand: { accent: '#4f98ff' }, // brand-400 — neutral
}

const FONT_SANS = "Rubik, Heebo, 'Helvetica Neue', Arial, sans-serif"
const FONT_HE = "Rubik, Heebo, 'Arial Hebrew', Arial, sans-serif"

const escapeXml = (value) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')

// Rough advance width for an RTL Hebrew run; only used to size the eyebrow
// pill, so an estimate is fine. Narrow glyphs (space, middot, punctuation)
// count for less than full-width letters.
const estimateTextWidth = (text, fontSize) => {
  let units = 0
  for (const ch of String(text)) {
    if (ch === ' ') units += 0.32
    else if ('·.,/|'.includes(ch)) units += 0.34
    else if (/[0-9]/.test(ch)) units += 0.56
    else units += 0.6
  }
  return units * fontSize
}

const RIGHT = W - 80 // right content margin (RTL anchor)
const LEFT = 80 // left content margin

const backgroundLayers = () => `
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  <rect width="${W}" height="${H}" fill="url(#halo)"/>
  <rect width="${W}" height="${H}" fill="url(#grid)"/>`

// Asterisk glyph (matches /img/logo-96.png) + Formy wordmark, top-left.
const brandMark = () => `
  <g transform="translate(80, 74)" fill="#ffffff" fill-opacity="0.96">
    <path d="M60 0 C68 0 75 6 76 14 L78 42 L100 26 C107 21 117 23 121 30 C125 38 123 47 116 51 L94 64 L116 77 C123 82 125 91 121 98 C117 105 107 107 100 102 L78 86 L76 114 C75 122 68 128 60 128 C52 128 45 122 44 114 L42 86 L20 102 C13 107 3 105 -1 98 C-5 91 -3 82 4 77 L26 64 L4 51 C-3 47 -5 38 -1 30 C3 23 13 21 20 26 L42 42 L44 14 C45 6 52 0 60 0 Z"/>
  </g>
  <text x="228" y="166" font-family="${FONT_SANS}" font-size="64" font-weight="700"
        fill="#ffffff" letter-spacing="-1.2">Formy</text>`

// Eyebrow chip: a translucent rounded pill anchored top-right with an accent
// dot. Width is estimated from the copy (kept short in the manifest).
const eyebrowChip = (text, accent) => {
  const fontSize = 28
  const padX = 26
  const dotR = 9
  const gap = 16
  const textW = estimateTextWidth(text, fontSize)
  const pillW = Math.round(textW + dotR * 2 + gap + padX * 2)
  const pillH = 52
  const pillY = 96
  const pillX = RIGHT - pillW
  const dotCx = RIGHT - padX - dotR
  const textX = dotCx - dotR - gap
  const baseline = pillY + pillH / 2 + fontSize / 2 - 6
  return `
  <g>
    <rect x="${pillX}" y="${pillY}" width="${pillW}" height="${pillH}" rx="26"
          fill="#ffffff" fill-opacity="0.12" stroke="#ffffff" stroke-opacity="0.22" stroke-width="1"/>
    <circle cx="${dotCx}" cy="${pillY + pillH / 2}" r="${dotR}" fill="${accent}"/>
    <text x="${textX}" y="${baseline}" font-family="${FONT_HE}" font-size="${fontSize}"
          font-weight="600" fill="#ffffff" direction="rtl" text-anchor="start" xml:lang="he">${escapeXml(text)}</text>
  </g>`
}

// Decorative gov form-number watermark, low-opacity, lower-left, behind copy.
const govWatermark = (value) => {
  if (!value) return ''
  const digits = String(value).length
  const fontSize = digits >= 4 ? 232 : 300
  return `
  <text x="56" y="498" font-family="${FONT_SANS}" font-size="${fontSize}" font-weight="800"
        fill="#ffffff" fill-opacity="0.06" letter-spacing="-6">${escapeXml(value)}</text>`
}

// Flowing signature-stroke motif for the signing suite, lower-left.
const signatureMotif = (accent) => `
  <g fill="none" stroke="${accent}" stroke-opacity="0.5" stroke-width="6"
     stroke-linecap="round" stroke-linejoin="round">
    <path d="M 92 470 C 150 392 196 540 250 466 C 292 408 270 470 318 452
             C 372 432 338 528 286 512 C 360 470 452 420 540 472"/>
    <path d="M 96 512 C 250 548 426 544 566 506" stroke-opacity="0.34" stroke-width="5"/>
  </g>`

const headlineBlock = (lines) => {
  const safe = (lines || []).filter(Boolean)
  const fontSize = 78
  const lineH = 90
  // Vertically center the 1-2 line headline around y=372 within the mid band.
  const startBaseline = safe.length >= 2 ? 332 : 372
  return safe
    .map(
      (line, i) =>
        `<text x="${RIGHT}" y="${startBaseline + i * lineH}" font-family="${FONT_HE}" font-size="${fontSize}"
          font-weight="700" fill="#ffffff" direction="rtl" text-anchor="start" xml:lang="he">${escapeXml(line)}</text>`,
    )
    .join('\n  ')
}

const subBlock = (sub) =>
  sub
    ? `<text x="${RIGHT}" y="486" font-family="${FONT_HE}" font-size="33" font-weight="500"
        fill="${BRAND.brand50}" direction="rtl" text-anchor="start" xml:lang="he">${escapeXml(sub)}</text>`
    : ''

// A card may name its own footer line; the family default stays as it was.
const DEFAULT_FOOTER = 'מערכת טפסים ישראלית · ללא קוד'

const footerBlock = (footer = DEFAULT_FOOTER) => `
  <line x1="${LEFT}" y1="528" x2="${RIGHT}" y2="528" stroke="#ffffff" stroke-opacity="0.18" stroke-width="1"/>
  <text x="${LEFT}" y="582" font-family="${FONT_SANS}" font-size="30" font-weight="500"
        fill="#ffffff" fill-opacity="0.92" letter-spacing="0.5">formy.co.il</text>
  <text x="${RIGHT}" y="582" font-family="${FONT_HE}" font-size="26" font-weight="500"
        fill="#ffffff" fill-opacity="0.78" text-anchor="end" xml:lang="he">${escapeXml(footer)}</text>`

const renderCardSvg = (card) => {
  const theme = THEME[card.theme] || THEME.brand
  const motif =
    card.theme === 'gov'
      ? govWatermark(card.watermark)
      : card.theme === 'signature'
        ? signatureMotif(theme.accent)
        : ''
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${BRAND.grad0}"/>
      <stop offset="55%" stop-color="${BRAND.grad1}"/>
      <stop offset="100%" stop-color="${BRAND.grad2}"/>
    </linearGradient>
    <radialGradient id="halo" cx="20%" cy="30%" r="60%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.18"/>
      <stop offset="60%" stop-color="#ffffff" stop-opacity="0.04"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
    <pattern id="grid" x="0" y="0" width="48" height="48" patternUnits="userSpaceOnUse">
      <path d="M 48 0 L 0 0 0 48" fill="none" stroke="#ffffff" stroke-opacity="0.05" stroke-width="1"/>
    </pattern>
  </defs>
  ${backgroundLayers()}
  ${motif}
  ${brandMark()}
  ${card.eyebrow ? eyebrowChip(card.eyebrow, theme.accent) : ''}
  ${headlineBlock(card.headline)}
  ${subBlock(card.sub)}
  ${footerBlock(card.footer)}
</svg>`
}

const which = (bin) => {
  try {
    execSync(`command -v ${bin}`, { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

const main = () => {
  for (const bin of ['rsvg-convert', 'magick']) {
    if (!which(bin)) {
      console.error(`error: required binary '${bin}' not on PATH (try: brew install librsvg imagemagick)`)
      process.exit(1)
    }
  }

  const only = process.argv.slice(2)
  const cards = only.length ? OG_CARDS.filter((c) => only.includes(c.id)) : OG_CARDS
  if (!cards.length) {
    console.error(`no matching cards for: ${only.join(', ')}`)
    process.exit(1)
  }

  mkdirSync(OUT_DIR, { recursive: true })
  const work = mkdtempSync(join(tmpdir(), 'formy-og-'))

  let ok = 0
  for (const card of cards) {
    const svgPath = join(work, `${card.id}.svg`)
    const pngPath = join(work, `${card.id}.png`)
    const jpgPath = join(OUT_DIR, `${card.id}.jpg`)
    writeFileSync(svgPath, renderCardSvg(card), 'utf8')
    execFileSync('rsvg-convert', ['-w', String(W), '-h', String(H), svgPath, '-o', pngPath])
    execFileSync('magick', [pngPath, '-quality', '86', '-strip', '-interlace', 'JPEG', jpgPath])
    if (!existsSync(jpgPath)) {
      console.error(`error: failed to write ${jpgPath}`)
      process.exit(1)
    }
    const dims = execFileSync('magick', ['identify', '-format', '%wx%h %b', jpgPath]).toString().trim()
    console.log(`  wrote img/og/${card.id}.jpg  ${dims}`)
    ok += 1
  }

  rmSync(work, { recursive: true, force: true })
  fingerprintOgCards()
  console.log(`\n${ok} card(s) rendered to ${OUT_DIR}`)
}

main()
