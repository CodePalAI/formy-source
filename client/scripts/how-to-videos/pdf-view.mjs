// The response PDF on screen (the `showPdf` step): the file the product
// generated for that submission, rasterised at capture resolution and shown
// the way a phone shows a downloaded PDF: the pages on a calm grey ground,
// scrolled to the signatures, which then get a money focus.
//
// Headless Chromium has no PDF viewer, so the viewer is drawn into the page
// that was on screen (an overlay); the pages in it are the real PDF, never a
// mock. Poppler (pdftoppm, pdftohtml, pdfinfo) reads the file.

import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { wait } from './recorder.mjs'

const poppler = (tool, args, opts = {}) => {
  const result = spawnSync(tool, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts })
  if (result.error?.code === 'ENOENT') throw new Error(`${tool} is not installed (brew install poppler)`)
  if (result.status !== 0) throw new Error(`${tool} failed: ${String(result.stderr || '').slice(0, 400)}`)
  return result.stdout
}

export function pdfInfo(file) {
  const text = poppler('pdfinfo', ['-enc', 'UTF-8', file])
  const field = (name) => text.match(new RegExp(`^${name}:\\s*(.*)$`, 'm'))?.[1]?.trim() || ''
  const size = field('Page size').match(/([\d.]+) x ([\d.]+)/)
  return { title: field('Title'), pages: Number(field('Pages')) || 0, width: size ? Number(size[1]) : 595, height: size ? Number(size[2]) : 842 }
}

// --- where things are on the pages ------------------------------------------

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
const decode = (text) => text
  .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
  .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
  .replace(/&([a-z]+);/gi, (all, name) => ENTITIES[name.toLowerCase()] ?? all)
const attrs = (tag) => Object.fromEntries([...tag.matchAll(/(\w+)="([^"]*)"/g)].map(([, k, v]) => [k, v]))
const box = (a) => ({ x: Number(a.left), y: Number(a.top), w: Number(a.width), h: Number(a.height) })

// Letters and digits only: what a label and the PDF's text have in common
// whatever the punctuation, spacing or bidi order.
export const letters = (text) => String(text ?? '').replace(/[^\p{L}\p{N}]/gu, '')
const reversed = (text) => [...text].reverse().join('')

// Whether a blank element sits between two elements of a line (pdftohtml
// writes each space as an element of its own, sometimes only 1 pt wide).
const blankBetween = (a, b, spaces) => spaces.some((s) => {
  const mid = s.x + s.w / 2
  return mid > a.x + a.w / 2 && mid < b.x + b.w / 2 && Math.abs(s.y + s.h / 2 - (a.y + a.h / 2)) <= Math.max(3, a.h * 0.35)
})

// The line's words as written: pdftohtml can split one word into abutting
// elements ("ת", "/", "יארחאה" for "האחראי/ת"), so elements with no blank
// element or clear gap between them are one word.
function joinedTokens(line, spaces) {
  let text = ''
  line.words.forEach((word, i) => {
    const prev = line.words[i - 1]
    if (prev && (blankBetween(prev, word, spaces) || word.x - (prev.x + prev.w) > Math.max(1.5, prev.h * 0.3))) text += ' '
    text += word.text
  })
  return text.split(/\s+/).map(letters).filter(Boolean)
}

// Words on one row that sit close together are one line; a two-column layout
// has two lines on the same row. `spaces` are the blank elements, which only
// mark where words end.
function groupLines(words, spaces = []) {
  const rows = []
  for (const word of [...words].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const mid = word.y + word.h / 2
    let row = rows.find((r) => Math.abs(r.mid - mid) <= Math.max(3, word.h * 0.35))
    if (!row) rows.push(row = { mid, words: [] })
    row.words.push(word)
  }
  const lines = []
  for (const row of rows) {
    let line = null
    for (const word of row.words.sort((a, b) => a.x - b.x)) {
      if (line && word.x - (line.x + line.w) <= Math.max(6, word.h * 0.9)) {
        const right = Math.max(line.x + line.w, word.x + word.w)
        const bottom = Math.max(line.y + line.h, word.y + word.h)
        line.x = Math.min(line.x, word.x)
        line.y = Math.min(line.y, word.y)
        line.w = right - line.x
        line.h = bottom - line.y
        line.words.push(word)
      } else {
        lines.push(line = { x: word.x, y: word.y, w: word.w, h: word.h, words: [word] })
      }
    }
  }
  for (const line of lines) {
    line.tokens = line.words.flatMap((word) => word.text.split(/\s+/)).map(letters).filter(Boolean)
    line.joined = joinedTokens(line, spaces)
    line.text = line.words.map((word) => word.text).join('').replace(/\s+/g, ' ').trim()
  }
  return lines.sort((a, b) => a.y - b.y || b.x - a.x)
}

// pdftohtml -xml: pages with their images and lines of text, in PDF points
// from the page's top left.
export function parsePdfXml(xml) {
  const pages = []
  for (const [, tag, body] of xml.matchAll(/<page\b([^>]*)>([\s\S]*?)<\/page>/g)) {
    const page = attrs(tag)
    const images = [...body.matchAll(/<image\b([^>]*)\/?>/g)].map(([, a]) => box(attrs(a)))
    const elements = [...body.matchAll(/<text\b([^>]*)>([\s\S]*?)<\/text>/g)]
      .map(([, a, inner]) => ({ ...box(attrs(a)), text: decode(inner.replace(/<[^>]+>/g, '')) }))
    const words = elements.filter((word) => word.text.trim() && word.w > 0)
    const spaces = elements.filter((word) => !word.text.trim())
    pages.push({ number: Number(page.number), width: Number(page.width), height: Number(page.height), images, lines: groupLines(words, spaces) })
  }
  return pages
}

export function pdfLayout(file) {
  const dir = mkdtempSync(join(tmpdir(), 'how-to-pdf-'))
  try {
    poppler('pdftohtml', ['-xml', '-q', '-nodrm', '-zoom', '1', file, join(dir, 'layout')])
    return parsePdfXml(readFileSync(join(dir, 'layout.xml'), 'utf8'))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// The line that is a field's label: every word of the label on one line, in
// either reading order (pdftohtml writes Hebrew words in visual order), with
// the fewest other words. Long labels match on their first words. Each
// element's own words are tried first; a label with a word that pdftohtml
// split into abutting elements ("העובד/ת") is then looked for with those
// elements joined, so a label found the first way is found as it always was.
export function findLabel(pages, label) {
  const wanted = String(label).split(/\s+/).map(letters).filter(Boolean)
  if (!wanted.length) return null
  const head = wanted.slice(0, 5)
  return bestLabelLine(pages, head, 'tokens') ?? bestLabelLine(pages, head, 'joined')
}

function bestLabelLine(pages, head, key) {
  let best = null
  for (const page of pages) {
    for (const line of page.lines) {
      const tokens = line[key] || []
      const have = new Set(tokens.flatMap((token) => [token, reversed(token)]))
      if (!head.every((word) => have.has(word))) continue
      const extra = tokens.length - head.length
      if (!best || extra < best.extra) best = { page: page.number, line, extra }
    }
  }
  return best
}

const union = (boxes) => {
  const x = Math.min(...boxes.map((b) => b.x))
  const y = Math.min(...boxes.map((b) => b.y))
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y }
}
const pad = (b, p) => ({ x: b.x - p, y: b.y - p, w: b.w + 2 * p, h: b.h + 2 * p })

// What the PDF shows for a field, as { page, box } in points: a signature is
// its label and the signature image under it (and the caption line below);
// any other field is its label and the line(s) with the answer under it.
export function locateField(pages, property) {
  const found = findLabel(pages, property.name)
  if (!found) return null
  const page = pages.find((p) => p.number === found.page)
  const label = found.line
  const below = (b) => b.y >= label.y - 2
  const near = (b) => b.x < label.x + label.w + 24 && b.x + b.w > label.x - 320
  if (property.type === 'signature') {
    const image = page.images.filter((img) => below(img) && img.y - (label.y + label.h) < 150 && near(img))
      .sort((a, b) => a.y - b.y)[0]
    // The label at the foot of a page, the signature at the top of the next.
    if (!image && page.height - label.y < 180) {
      const next = pages.find((p) => p.number === page.number + 1)
      const top = next?.images.filter((img) => img.y < 160 && near(img)).sort((a, b) => a.y - b.y)[0]
      if (top) return { page: page.number, box: pad(label, 6), next: { page: next.number, box: pad(top, 6) }, label: property.name }
    }
    if (!image) return { page: page.number, box: pad(label, 6), label: property.name, missing: 'image' }
    const caption = page.lines.find((line) => line.y >= image.y + image.h - 2 && line.y - (image.y + image.h) < 26 && near(line))
    return { page: page.number, box: pad(union([label, image, ...(caption ? [caption] : [])]), 8), label: property.name }
  }
  const answer = page.lines.filter((line) => line !== label && line.y > label.y + label.h * 0.5 && line.y - (label.y + label.h) < 30
    && line.x < label.x + label.w + 8 && line.x + line.w > label.x - 260).slice(0, 2)
  return { page: page.number, box: pad(union([label, ...answer]), 6), label: property.name }
}

// The pictures a respondent attached (an uploaded photo or scan), as one box
// in points on the first page that has any: embedded images at least `min` pt
// both ways, after `after` ({ page, y }: the upload field's label) when given,
// that are no signature (`exclude`: the signature fields' boxes).
export function locateImages(pages, { min = 60, exclude = [], after = null } = {}) {
  const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  for (const page of pages) {
    if (after && page.number < after.page) continue
    const skip = exclude.filter((t) => t.page === page.number)
    const images = page.images.filter((img) => img.w >= min && img.h >= min
      && !(after && page.number === after.page && img.y < after.y - 2)
      && !skip.some((t) => overlaps(t.box, img)))
    if (images.length) return { page: page.number, box: pad(union(images), 8), count: images.length }
  }
  return null
}

// Rasterises every page to exactly `width` device pixels wide.
export function rasterize(file, dir, width) {
  poppler('pdftoppm', ['-png', '-scale-to-x', String(Math.round(width)), '-scale-to-y', '-1', file, join(dir, 'page')])
  return readdirSync(dir)
    .filter((name) => /^page-\d+\.png$/.test(name))
    .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]))
    .map((name) => join(dir, name))
}

// Every page at print resolution, as `<prefix>-<n>.png` in `dir` (n from 1,
// unpadded). Returns the file names in page order.
export function rasterizePages(file, dir, { dpi = 300, prefix = 'pdf-page' } = {}) {
  const tmp = mkdtempSync(join(dir, '.pages-'))
  try {
    poppler('pdftoppm', ['-r', String(dpi), '-png', file, join(tmp, 'p')])
    const names = []
    for (const name of readdirSync(tmp)) {
      const n = Number(name.match(/^p-(\d+)\.png$/)?.[1])
      if (!n) continue
      names[n - 1] = `${prefix}-${n}.png`
      renameSync(join(tmp, name), join(dir, names[n - 1]))
    }
    return names.filter(Boolean)
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
}

export const PDF_PAGES = ['auto', 'first', 'last']
export const validPdfPage = (page) => page === undefined || PDF_PAGES.includes(page) || (Number.isInteger(page) && page > 0)

// The page a PDF still shows: a number, 'first', 'last', or 'auto' (the
// default): the page that holds the most of the form's signatures (the later
// one on a tie), else page 1. `layout` is pdfLayout()'s pages.
export function pickPdfPage(page, { pages, layout = [], properties = [] }) {
  if (page === 'first') return 1
  if (page === 'last') return pages
  if (Number.isInteger(page)) {
    if (page > pages) throw new Error(`page ${page}: the PDF has ${pages} page${pages === 1 ? '' : 's'}`)
    return page
  }
  const counts = new Map()
  for (const property of properties.filter((p) => p.type === 'signature')) {
    const at = locateField(layout, property)
    if (!at || at.missing) continue
    const n = at.next ? at.next.page : at.page
    counts.set(n, (counts.get(n) || 0) + 1)
  }
  let best = 1
  let most = 0
  for (const [n, count] of counts) {
    if (count > most || (count === most && n > best)) [best, most] = [n, count]
  }
  return Math.min(best, Math.max(1, pages))
}

// --- the viewer ---------------------------------------------------------------

// Phone: the pages full-bleed under a slim title bar, as a phone opens a PDF.
// A raw phone capture (viewport.screen) is already the screen below the status
// bar; a full-screen one keeps the bar below the status bar's safe area
// (safeTop), where the video's phone frame draws its camera island, so the
// island never covers the file's name.
// Desktop: one centred column, as a desktop browser shows one.
export function viewerLayout(kind, viewport) {
  if (kind === 'phone') return { safeTop: viewport.screen ? 0 : 47, bar: 52, padX: 12, padTop: 12, gap: 12, pageWidth: viewport.width - 24 }
  return { safeTop: 0, bar: 56, padX: 0, padTop: 28, gap: 20, pageWidth: Math.min(760, viewport.width - 220) }
}

async function mountViewer(page, { images, title, layout, pages }) {
  await page.evaluate(async ({ images, title, layout, pages }) => {
    document.getElementById('__rec_pdf')?.remove()
    const root = document.createElement('div')
    root.id = '__rec_pdf'
    root.dir = 'rtl'
    const style = document.createElement('style')
    style.textContent = `
      #__rec_pdf { position: fixed; inset: 0; z-index: 2147483000; display: flex; flex-direction: column;
        background: #eceef2; font-family: Rubik, Heebo, system-ui, sans-serif; color: #0f172a;
        transform: translateY(100%); transition: transform 420ms cubic-bezier(0.32, 0.72, 0, 1); }
      #__rec_pdf.open { transform: translateY(0); }
      #__rec_pdf header { flex: none; box-sizing: border-box; height: ${layout.safeTop + layout.bar}px; display: flex; align-items: center; justify-content: center; gap: 8px;
        padding: ${layout.safeTop}px 56px 0; background: #fff; border-bottom: 1px solid rgba(15, 23, 42, 0.08); }
      #__rec_pdf header span { font-size: 15px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      #__rec_pdf header svg { flex: none; }
      #__rec_pdf .scroller { flex: 1; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: none;
        padding: ${layout.padTop}px ${layout.padX}px 32px; }
      #__rec_pdf .scroller::-webkit-scrollbar { display: none; }
      #__rec_pdf img { display: block; width: ${layout.pageWidth}px; margin: 0 auto ${layout.gap}px; background: #fff;
        box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08), 0 6px 18px rgba(15, 23, 42, 0.07); }
      #__rec_pdf .count { position: absolute; top: ${layout.safeTop + layout.bar + 12}px; inset-inline-start: 14px; padding: 4px 10px; border-radius: 999px;
        background: rgba(15, 23, 42, 0.72); color: #fff; font-size: 13px; font-weight: 500; font-variant-numeric: tabular-nums; }`
    root.append(style)
    const header = document.createElement('header')
    header.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#dc2626" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/></svg>'
    const name = document.createElement('span')
    name.textContent = title
    header.append(name)
    root.append(header)
    const scroller = document.createElement('div')
    scroller.className = 'scroller'
    for (const [i, src] of images.entries()) {
      const img = document.createElement('img')
      img.src = src
      img.alt = ''
      img.style.height = `${(layout.pageWidth * pages[i].height) / pages[i].width}px`
      scroller.append(img)
    }
    root.append(scroller)
    const count = document.createElement('div')
    count.className = 'count'
    root.append(count)
    const total = images.length
    const update = () => {
      const mid = scroller.getBoundingClientRect().top + scroller.clientHeight / 2
      const imgs = [...scroller.querySelectorAll('img')]
      const at = imgs.findIndex((img) => img.getBoundingClientRect().bottom + layout.gap / 2 >= mid)
      count.textContent = `${(at < 0 ? total - 1 : at) + 1} מתוך ${total}`
    }
    update()
    scroller.addEventListener('scroll', update, { passive: true })
    document.documentElement.append(root)
    await Promise.all([...scroller.querySelectorAll('img')].map((img) => img.decode().catch(() => {})))
  }, { images, title, layout, pages })
}

// Viewport boxes (CSS px) of PDF boxes (points), as the viewer shows them now.
const viewportBoxes = (page, targets) => page.evaluate((targets) => {
  const imgs = [...document.querySelectorAll('#__rec_pdf .scroller img')]
  const scroller = document.querySelector('#__rec_pdf .scroller')
  const out = targets.map(({ page: n, box, width }) => {
    const rect = imgs[n - 1].getBoundingClientRect()
    const k = rect.width / width
    return { x: rect.left + box.x * k, y: rect.top + box.y * k, width: box.w * k, height: box.h * k }
  })
  const view = scroller.getBoundingClientRect()
  return { boxes: out, view: { top: view.top, height: view.height }, scrollTop: scroller.scrollTop, maxScroll: scroller.scrollHeight - scroller.clientHeight }
}, targets)

// Before the viewer opens (mounted off screen, but laid out): scrolls it at
// once so the targets' centre sits at `at` of its view, as far as the
// document goes. Returns the scrollTop set.
export const prescrollPdf = (page, targets, at = PDF_AT) => page.evaluate(({ targets, at }) => {
  const scroller = document.querySelector('#__rec_pdf .scroller')
  const imgs = [...scroller.querySelectorAll('img')]
  // rects, not offsets: the closed viewer's translate moves both alike
  const base = scroller.getBoundingClientRect().top - scroller.scrollTop
  const spans = targets.map(({ page: n, box, width }) => {
    const rect = imgs[n - 1].getBoundingClientRect()
    const k = rect.width / width
    const top = rect.top - base + box.y * k
    return [top, top + box.h * k]
  })
  const mid = (Math.min(...spans.map(([a]) => a)) + Math.max(...spans.map(([, b]) => b))) / 2
  scroller.scrollTop = Math.max(0, Math.min(scroller.scrollHeight - scroller.clientHeight, Math.round(mid - scroller.clientHeight * at)))
  scroller.dispatchEvent(new Event('scroll'))
  return scroller.scrollTop
}, { targets, at })

const unionRect = (rects) => {
  const x = Math.min(...rects.map((r) => r.x))
  const y = Math.min(...rects.map((r) => r.y))
  return { x, y, width: Math.max(...rects.map((r) => r.x + r.width)) - x, height: Math.max(...rects.map((r) => r.y + r.height)) - y }
}

// Where the focus's centre sits in the viewer's view, from its top.
export const PDF_AT = 0.46
// The viewer's scrolling box (Segment.scrollWithin).
export const PDF_SCROLLER = '#__rec_pdf .scroller'
export const IMAGES_LABEL = 'הקבצים המצורפים'

// Mounts the viewer (still off screen) with `file`'s pages and finds `fields`
// (form properties) on them; with `images`, the pictures attached to the
// first of `uploads` (the form's file fields), never the `signatures`.
export async function presentPdf(s, { file, workDir, title, fields = [], images: withImages = false, uploads = [], signatures = [] }) {
  const info = pdfInfo(file)
  const layout = viewerLayout(s.kind, s.viewport)
  const dpr = await s.page.evaluate(() => window.devicePixelRatio)
  const pngs = rasterize(file, workDir, layout.pageWidth * dpr)
  const pages = pdfLayout(file)
  const images = pngs.map((png) => `data:image/png;base64,${readFileSync(png).toString('base64')}`)
  const found = fields.map((property) => ({ property, at: locateField(pages, property) }))
  const missing = found.filter((f) => !f.at).map((f) => f.property.name)
  const targets = found.filter((f) => f.at).flatMap(({ at, property }) => [at, ...(at.next ? [at.next] : [])]
    .map((t) => ({ page: t.page, box: t.box, width: pages[t.page - 1]?.width || info.width, field: property.name, signature: property.type === 'signature' })))
  let attached = null
  if (withImages) {
    const exclude = signatures.map((property) => locateField(pages, property)).filter(Boolean).flatMap((at) => [at, ...(at.next ? [at.next] : [])])
    const anchor = uploads.map((property) => ({ property, found: findLabel(pages, property.name) })).filter((u) => u.found)
      .sort((a, b) => a.found.page - b.found.page || a.found.line.y - b.found.line.y)[0]
    attached = (anchor && locateImages(pages, { exclude, after: { page: anchor.found.page, y: anchor.found.line.y } })) || locateImages(pages, { exclude })
    if (attached) targets.push({ page: attached.page, box: attached.box, width: pages[attached.page - 1]?.width || info.width, field: anchor?.property.name || IMAGES_LABEL, images: attached.count })
    else missing.push('images')
  }
  if (missing.length) console.warn(`  ! not found in the PDF: ${missing.join(', ')}`)
  await mountViewer(s.page, { images, title: title || info.title || 'PDF', layout, pages: pages.length ? pages : pngs.map(() => info) })
  return { info, pages, layout, targets, found, missing, attached }
}

// Targets close enough to share the screen are one focus, else one per field
// (a signature split over a page break stays one).
export async function pdfGroups(page, targets) {
  if (!targets.length) return []
  const { boxes, view } = await viewportBoxes(page, targets)
  if (unionRect(boxes).height <= view.height * 0.62) return [targets]
  const groups = []
  for (const t of targets) {
    const same = groups.find((g) => g[0].field && g[0].field === t.field)
    if (same) same.push(t)
    else groups.push([t])
  }
  return groups
}

// The viewer slides in (a document is read, not pointed at: the pointer
// leaves first).
export async function openPdfViewer(s) {
  await s.beforeAction()
  await s.hidePointer()
  const open = s.log({ type: 'pdfOpen' })
  await s.page.evaluate(() => document.getElementById('__rec_pdf').classList.add('open'))
  await wait(460)
  open.end = Math.round(s.now() * 1000) / 1000
  s.afterAction()
}

// What a focus on these targets is called: the step's label, else the field's
// name, else "the signatures" or the names together.
export function groupLabel(group, label) {
  if (label) return label
  const names = [...new Set(group.map((t) => t.field).filter(Boolean))]
  if (names.length === 1) return names[0]
  if (names.length && group.every((t) => t.signature)) return 'החתימות'
  return names.join(' · ')
}

// The beat on screen after the viewer is mounted: it slides in (unless it is
// open already: showPdf open: 'focus' opens it inside the cut), holds (top
// ms: on the first page, or on the focus it opened on), scrolls calmly to the
// targets (as far as the document goes), settles, and focuses them.
export async function walkPdf(s, { targets, label, top = 1200, hold = 2600, kind = 'money', open = true, at = PDF_AT }) {
  if (open) await openPdfViewer(s)
  await wait(top)
  const groups = await pdfGroups(s.page, targets)
  if (!groups.length) {
    // Nothing to point at: a calm look further into the document.
    const { view, scrollTop } = await viewportBoxes(s.page, [])
    await scrollWithin(s, scrollTop + view.height * 0.55)
    return []
  }
  const focused = []
  for (const group of groups) {
    const { boxes, view, scrollTop, maxScroll } = await viewportBoxes(s.page, group)
    const rect = unionRect(boxes)
    const to = Math.max(0, Math.min(maxScroll, scrollTop + rect.y + rect.height / 2 - (view.top + view.height * at)))
    if (Math.abs(to - scrollTop) > 12) await scrollWithin(s, to)
    // Settled before measuring: the camera moves in on a still page.
    await wait(450)
    const settled = unionRect((await viewportBoxes(s.page, group)).boxes)
    const event = await s.focusBox(settled, { label: groupLabel(group, label), kind })
    if (event) focused.push(event)
    await wait(hold)
  }
  return focused
}

// The viewer's calm scroll to scrollTop `to`: a cubic in-out glide whose time
// grows with the distance, logged as a scroll within 'pdf' (Segment.scrollWithin:
// stepped frame by frame in a raw recording).
export async function scrollWithin(s, to) {
  const from = await s.page.evaluate((selector) => document.querySelector(selector).scrollTop, PDF_SCROLLER)
  const ms = Math.round(Math.min(3400, Math.max(1300, 650 + Math.abs(to - from) * 1.5)))
  return s.scrollWithin(PDF_SCROLLER, to, { ms, ease: 'cubic', within: 'pdf' })
}
