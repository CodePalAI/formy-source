/**
 * Finding where a contract wants the hire's details.
 *
 * An organisation uploads its own contract files; each has blanks beside
 * labels such as "שם העובד/ת: ________" or "שכר לשעה". Reading the PDF's text
 * layer in the browser, this proposes a Spot for each label it recognises:
 * over the run of underscores (or dots) on the same line when there is one,
 * otherwise a box just past the label in its reading direction (to the label's
 * left in Hebrew). HR checks and moves the boxes in the spot mapper; nothing
 * here is final.
 *
 * A Spot is `{ key, label, page, x, y, w, h }` with x/y/w/h as fractions of
 * the page (0–1, origin top-left), the shape the API stores.
 *
 * `detectSpots()` is pure (text boxes in, Spots out) and covered by unit tests;
 * `detectContractSpots()` reads a PDF with pdf.js, which is loaded on demand.
 */

export const SPOT_FIELDS = ['full_name', 'id_number', 'role', 'hourly_rate', 'start_date', 'site', 'org_name', 'today']

/**
 * The labels, most specific first: "תאריך תחילת העבודה" must be taken as the
 * start date before "העבודה" can suggest a workplace, and a bare "שם" counts
 * only when nothing else follows it ("שם:"), so "שם המעסיק" is left alone.
 */
export const SPOT_LABELS = [
  { key: 'id_number', regex: /מספר\s+(?:ה)?זהות|תעודת\s+זהות|(?:^|[^א-ת])ת\s?["״'׳.]\s?ז(?![א-ת])\.?/ },
  { key: 'start_date', regex: /תאריך\s+(?:ה)?תחילת(?:\s+(?:ה)?עבודה)?|תחילת\s+(?:ה)?עבודה/ },
  { key: 'hourly_rate', regex: /שכר\s+(?:ה)?שעתי|שכר\s+לשעה|תעריף(?:\s+(?:ה)?שעתי|\s+לשעה)?|(?:^|\s)שכר(?=\s*[:：])/ },
  { key: 'site', regex: /מקום\s+(?:ה)?עבודה|(?:^|[\s(])(?:אתר|גן)(?=\s*[:：]|\s*$)/ },
  { key: 'role', regex: /תפקיד/ },
  { key: 'full_name', regex: /שם\s*(?:ה)?עובד(?:\/ת|ת)?|שם\s+מלא|(?:^|[\s(])שם(?=\s*[:：]|\s*$)/ },
]

const HEBREW = /[\u0590-\u05FF]/
const BLANK_RUN = /_{3,}|\.{4,}|…{2,}/
const BLANK_ONLY = /^[\s_.…:]*(?:_{3,}|\.{4,}|…{2,})[\s_.…:]*$/

/** Default size of a proposed box: about a fifth of the page wide, a line and a half high. */
const DEFAULT_WIDTH = 0.22
const LINE_FACTOR = 1.5

function round(value) {
  return Math.round(value * 10_000) / 10_000
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value))
}

function reversed(text) {
  return Array.from(text).reverse().join('')
}

function directionOf(item) {
  if (item.dir === 'rtl' || item.dir === 'ltr') return item.dir
  return HEBREW.test(item.str) ? 'rtl' : 'ltr'
}

/**
 * The horizontal extent of characters [start, end) inside a text run, in page
 * units, by proportion of characters: good enough to find a blank that shares
 * a run with its label.
 */
function slice(item, start, end, dir) {
  const length = Math.max(1, Array.from(item.str).length)
  const from = start / length
  const to = end / length
  if (dir === 'rtl') {
    return { left: item.x + item.w * (1 - to), right: item.x + item.w * (1 - from) }
  }
  return { left: item.x + item.w * from, right: item.x + item.w * to }
}

/** Text boxes of one page grouped into lines, top to bottom. */
export function groupLines(items) {
  const sorted = items
    .filter((item) => item && typeof item.str === 'string' && item.str.trim() !== '' && item.w > 0)
    .map((item) => ({ ...item, h: item.h > 0 ? item.h : 10 }))
    .sort((a, b) => (a.y + a.h / 2) - (b.y + b.h / 2))
  const lines = []
  for (const item of sorted) {
    const center = item.y + item.h / 2
    const line = lines.find((l) => Math.abs(l.center - center) <= Math.max(l.height, item.h) * 0.6)
    if (line) {
      line.items.push(item)
      line.top = Math.min(line.top, item.y)
      line.bottom = Math.max(line.bottom, item.y + item.h)
      line.height = Math.max(line.height, item.h)
    } else {
      lines.push({ center, top: item.y, bottom: item.y + item.h, height: item.h, items: [item] })
    }
  }
  return lines
}

/** Where a label matches in a run, in logical order, whether the run is stored logically or visually. */
function findLabel(item, regex) {
  const text = item.str
  const direct = text.match(regex)
  if (direct) return { text, match: direct, visual: false }
  const flipped = reversed(text)
  const other = flipped.match(regex)
  if (other) return { text: flipped, match: other, visual: true }
  return null
}

function cleanLabel(text) {
  return text.replace(/[:：]/g, '').replace(/^[\s(]+/, '').replace(/\s+/g, ' ').trim()
}

/**
 * Proposes one Spot per recognised label, in reading order (page by page, top
 * to bottom), the first occurrence of each field winning.
 *
 * @param {Array<{page?: number, width: number, height: number, items: Array<{str: string, x: number, y: number, w: number, h: number, dir?: string}>}>} pages
 *   text runs as boxes in page units, origin top-left
 * @param {{ fields?: string[] }} [options]
 * @returns {Array<{key: string, label: string, page: number, x: number, y: number, w: number, h: number}>}
 */
export function detectSpots(pages = [], { fields = SPOT_FIELDS } = {}) {
  const wanted = SPOT_LABELS.filter((label) => fields.includes(label.key))
  const found = new Map()

  pages.forEach((page, pageIndex) => {
    const width = Number(page?.width) || 0
    const height = Number(page?.height) || 0
    if (!width || !height) return
    const pageNumber = Number(page.page ?? page.number ?? pageIndex + 1)

    for (const line of groupLines(page.items ?? [])) {
      for (const item of line.items) {
        for (const { key, regex } of wanted) {
          if (found.has(key)) continue
          const hit = findLabel(item, regex)
          if (!hit) continue

          // A run stored in visual order reads backwards: flip the reading direction too.
          const dir = hit.visual ? (directionOf(item) === 'rtl' ? 'ltr' : 'rtl') : directionOf(item)
          const lead = hit.match[0].search(/[^\s(]/)
          const start = hit.match.index + Math.max(0, lead)
          const end = hit.match.index + hit.match[0].length
          // The label's own punctuation ("שם:") belongs to the label, not the blank.
          const after = end + hit.text.slice(end).match(/^[\s:：]*/)[0].length
          const labelBox = slice({ ...item, str: hit.text }, start, after, dir)

          let box = null

          // 1. A blank in the same run, after the label.
          const rest = hit.text.slice(after)
          const blank = rest.match(BLANK_RUN)
          if (blank) {
            const from = after + blank.index
            box = slice({ ...item, str: hit.text }, from, from + blank[0].length, dir)
          }

          // 2. The nearest blank run on the same line, past the label in reading order.
          if (!box) {
            const tolerance = item.h
            const candidates = line.items.filter((other) => other !== item && BLANK_ONLY.test(other.str))
              .filter((other) => (dir === 'rtl'
                ? other.x + other.w <= labelBox.left + tolerance
                : other.x >= labelBox.right - tolerance))
              .sort((a, b) => (dir === 'rtl'
                ? (b.x + b.w) - (a.x + a.w)
                : a.x - b.x))
            const next = candidates[0]
            if (next && Math.abs((dir === 'rtl' ? labelBox.left - (next.x + next.w) : next.x - labelBox.right)) < width * 0.4) {
              box = { left: next.x, right: next.x + next.w }
            }
          }

          // 3. A box of its own, just past the label.
          if (!box) {
            const gap = width * 0.01
            const span = width * DEFAULT_WIDTH
            box = dir === 'rtl'
              ? { left: labelBox.left - gap - span, right: labelBox.left - gap }
              : { left: labelBox.right + gap, right: labelBox.right + gap + span }
          }

          const boxHeight = line.height * LINE_FACTOR
          const top = line.top - (boxHeight - line.height) / 2
          const w = clamp((box.right - box.left) / width, 0.02, 1)
          const h = clamp(boxHeight / height, 0.005, 1)

          found.set(key, {
            key,
            label: cleanLabel(hit.match[0]),
            page: pageNumber,
            x: round(clamp(box.left / width, 0, 1 - w)),
            y: round(clamp(top / height, 0, 1 - h)),
            w: round(w),
            h: round(h),
          })
        }
      }
    }
  })

  return SPOT_FIELDS.filter((key) => found.has(key)).map((key) => found.get(key))
}

let pdfJsPromise = null

/** pdf.js, loaded once and only when a contract is read. */
export function loadPdfJs() {
  if (!pdfJsPromise) {
    pdfJsPromise = Promise.all([
      import('pdfjs-dist/build/pdf.mjs'),
      import('pdfjs-dist/build/pdf.worker.mjs?url'),
    ]).then(([pdfjs, worker]) => {
      if (!pdfjs.GlobalWorkerOptions.workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = worker.default
      return pdfjs
    }).catch((error) => {
      pdfJsPromise = null
      throw error
    })
  }
  return pdfJsPromise
}

function toArrayBuffer(source) {
  if (source instanceof ArrayBuffer) return Promise.resolve(source)
  if (source && typeof source.arrayBuffer === 'function') return source.arrayBuffer()
  return Promise.reject(new TypeError('unsupported_source'))
}

export function isPdf(file) {
  const name = String(file?.name ?? '').toLowerCase()
  return file?.type === 'application/pdf' || name.endsWith('.pdf')
}

/**
 * A PDF's text layer as boxes per page (page units at scale 1, origin
 * top-left), the input `detectSpots()` expects.
 */
export function readPdfTextLayout(source, { maxPages = 20 } = {}) {
  return Promise.all([loadPdfJs(), toArrayBuffer(source)])
    .then(([pdfjs, data]) => pdfjs.getDocument({ data: new Uint8Array(data) }).promise.then((doc) => ({ pdfjs, doc })))
    .then(({ pdfjs, doc }) => {
      const count = Math.min(doc.numPages, maxPages)
      const pages = []
      let chain = Promise.resolve()
      for (let number = 1; number <= count; number++) {
        chain = chain
          .then(() => doc.getPage(number))
          .then((page) => {
            const viewport = page.getViewport({ scale: 1 })
            return page.getTextContent().then((content) => {
              const items = content.items
                .filter((item) => typeof item.str === 'string')
                .map((item) => {
                  const tx = pdfjs.Util.transform(viewport.transform, item.transform)
                  const fontHeight = Math.hypot(tx[2], tx[3]) || item.height || 10
                  return {
                    str: item.str,
                    x: tx[4],
                    y: tx[5] - fontHeight,
                    w: (item.width || 0) * viewport.scale,
                    h: fontHeight,
                    dir: item.dir,
                  }
                })
              pages.push({ page: number, width: viewport.width, height: viewport.height, items })
              page.cleanup?.()
            })
          })
      }
      return chain.then(() => {
        doc.destroy?.()
        return pages
      })
    })
}

/** Spot proposals for a contract file; an empty list for anything but a readable PDF. */
export function detectContractSpots(file, options = {}) {
  if (!isPdf(file)) return Promise.resolve([])
  return readPdfTextLayout(file, options)
    .then((pages) => detectSpots(pages, options))
    .catch(() => [])
}
