#!/usr/bin/env node
// Export docs/compliance/ita-remote-signing-spec-he.md to the PDF sent to the
// Israel Tax Authority with Form 125. Hebrew, right-to-left, A4, with the
// screenshots of the appendix embedded. Needs only the client's Playwright.
//
//   node scripts/compliance/export-ita-spec.mjs
//
// The Markdown subset is the one the specification uses: front matter (skipped),
// headings, paragraphs, bulleted and numbered lists, pipe tables, block quotes,
// horizontal rules, standalone images, bold, inline code and links.
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const SOURCE = path.join(ROOT, 'docs/compliance/ita-remote-signing-spec-he.md')
const TARGET = path.join(ROOT, 'docs/compliance/ita-remote-signing-spec-he.pdf')
const require = createRequire(path.join(ROOT, 'client/package.json'))
const { chromium } = require('playwright')

const escape = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function inline(text) {
  let html = escape(text)
  html = html.replace(/\\\*/g, '&#42;')
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>')
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  html = html.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>')
  html = html.replace(/(^|[\s(])(https:\/\/[^\s<)]+)/g, '$1<a href="$2" dir="ltr">$2</a>')
  return html
}

function render(markdown) {
  const lines = markdown.replace(/^---\n[\s\S]*?\n---\n/, '').split('\n')
  const out = []
  let paragraph = []
  let list = null
  const closeParagraph = () => {
    if (paragraph.length) out.push(`<p>${inline(paragraph.join(' '))}</p>`)
    paragraph = []
  }
  const closeList = () => {
    if (list) out.push(`</${list}>`)
    list = null
  }
  const flush = () => {
    closeParagraph()
    closeList()
  }
  const cells = row => row.replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map(cell => cell.trim())

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim()
    let match
    if (!trimmed) {
      flush()
    } else if ((match = /^(#{1,4})\s+(.*)$/.exec(trimmed))) {
      flush()
      out.push(`<h${match[1].length}>${inline(match[2])}</h${match[1].length}>`)
    } else if (/^---+$/.test(trimmed)) {
      flush()
      out.push('<hr>')
    } else if ((match = /^!\[([^\]]*)\]\(([^)]+)\)$/.exec(trimmed))) {
      flush()
      out.push(`<figure><img src="${escape(match[2])}" alt="${escape(match[1])}"><figcaption>${inline(match[1])}</figcaption></figure>`)
    } else if (trimmed.startsWith('|')) {
      flush()
      const rows = []
      while (i < lines.length && lines[i].trim().startsWith('|')) rows.push(lines[i++].trim())
      i--
      const [head, ...rest] = rows.filter(row => !/^\|[\s|:-]+\|$/.test(row))
      const headCells = cells(head)
      out.push('<table>')
      if (headCells.some(Boolean)) {
        out.push(`<thead><tr>${headCells.map(cell => `<th>${inline(cell)}</th>`).join('')}</tr></thead>`)
      }
      out.push(`<tbody>${rest.map(row => `<tr>${cells(row).map(cell => `<td>${inline(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table>`)
    } else if ((match = /^>\s?(.*)$/.exec(trimmed))) {
      flush()
      out.push(`<blockquote>${inline(match[1])}</blockquote>`)
    } else if ((match = /^(\d+)\.\s+(.*)$/.exec(trimmed)) || (match = /^[-*]\s+(.*)$/.exec(trimmed))) {
      const ordered = /^\d+\./.test(trimmed)
      const tag = ordered ? 'ol' : 'ul'
      closeParagraph()
      if (list !== tag) {
        closeList()
        out.push(`<${tag}>`)
        list = tag
      }
      out.push(`<li>${inline(ordered ? match[2] : match[1])}</li>`)
    } else {
      closeList()
      paragraph.push(trimmed)
    }
  }
  flush()
  return out.join('\n')
}

const font = readFileSync(path.join(ROOT, 'client/public/fonts/rubik/Rubik-VariableFont_wght.ttf')).toString('base64')
const html = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><title>מסמך אפיון — Formy</title><style>
@font-face { font-family: SpecRubik; src: url(data:font/ttf;base64,${font}) format('truetype'); font-weight: 300 900; }
body { font-family: SpecRubik, sans-serif; color: #1f2933; font-size: 10.5pt; line-height: 1.6; }
h1 { font-size: 19pt; color: #0b2545; margin: 0 0 6mm; line-height: 1.3; }
h2 { font-size: 14pt; color: #0b2545; border-bottom: 1px solid #d0d7de; padding-bottom: 1.5mm; margin: 8mm 0 3mm; break-after: avoid; }
h3 { font-size: 12pt; margin: 6mm 0 2mm; }
p { margin: 0 0 3mm; }
a { color: #1d4ed8; text-decoration: none; }
code { font-family: Menlo, monospace; font-size: 9pt; background: #f3f4f6; padding: 0 1mm; direction: ltr; unicode-bidi: isolate; }
table { width: 100%; border-collapse: collapse; margin: 2mm 0 5mm; font-size: 9.5pt; }
th, td { border: 1px solid #d0d7de; padding: 1.6mm 2mm; vertical-align: top; text-align: start; }
th { background: #f1f5f9; }
tr { break-inside: avoid; }
td:first-child { white-space: nowrap; font-weight: 600; }
ul, ol { margin: 0 0 3mm; padding-inline-start: 6mm; }
li { margin-bottom: 1.2mm; }
hr { border: 0; border-top: 1px solid #d0d7de; margin: 5mm 0; }
blockquote { margin: 0 0 3mm; padding: 2mm 4mm; border-inline-start: 3px solid #93c5fd; background: #eff6ff; }
figure { margin: 4mm 0 6mm; break-inside: avoid; text-align: center; }
figure img { max-width: 100%; max-height: 205mm; border: 1px solid #d0d7de; border-radius: 2mm; }
figcaption { font-size: 9.5pt; color: #4b5563; margin-top: 1.5mm; }
</style></head><body>${render(readFileSync(SOURCE, 'utf8'))}</body></html>`

// Next to the source, so the screenshots' relative paths resolve.
const scratch = path.join(path.dirname(SOURCE), '.ita-remote-signing-spec-he.html')
writeFileSync(scratch, html)
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  await page.goto(pathToFileURL(scratch).href, { waitUntil: 'load' })
  const pdf = await page.pdf({
    format: 'A4',
    printBackground: true,
    displayHeaderFooter: true,
    headerTemplate: '<div></div>',
    footerTemplate: '<div style="width:100%;font-size:8px;color:#6b7280;text-align:center;font-family:sans-serif;" dir="rtl">Formy (פורמי) · מסמך אפיון לחתימה מרחוק על הדוח השנתי · <span class="pageNumber"></span>/<span class="totalPages"></span></div>',
    margin: { top: '18mm', bottom: '20mm', left: '16mm', right: '16mm' },
  })
  writeFileSync(TARGET, pdf)
  console.log(`Wrote ${path.relative(ROOT, TARGET)} (${pdf.length} bytes)`)
} finally {
  await browser.close()
  unlinkSync(scratch)
}
