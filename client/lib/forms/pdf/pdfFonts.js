/**
 * The @font-face rules a PDF document embeds.
 *
 * Every font a document draws ships with the app (public/fonts/pdf, listed in
 * pdfFontManifest.generated.js) and is inlined into the document as a data:
 * URL, so neither renderer fetches a font: the server-side Chromium is not
 * allowed to (its request allowlist only admits images), and the print
 * iframe is sandboxed with an opaque origin that could not read the app's
 * own font files anyway.
 *
 * The faces are Google Fonts' own rules for the same files, in the same
 * order, so Chromium picks the same face for every character it did when the
 * document linked Google's stylesheet. A document embeds the base families
 * (pdfFontSpecs.js) plus the form's own font, when it chose one.
 *
 * Each file is checked against its SHA-256 from the manifest before it is
 * embedded. A file that does not match (a proxy or an SPA fallback answering
 * with HTML, a truncated download) fails the server render loudly instead
 * of printing a document in a fallback face. The browser print fallback
 * reports it and prints in the system fonts (withSystemFontFallback).
 */

import { PDF_FONT_FAMILIES, PDF_FONT_FILES } from './pdfFontManifest.generated.js'
import { BASE_PDF_FONT_FAMILIES } from './pdfFontSpecs.js'

export class PdfFontError extends Error {
  constructor(message) {
    super(message)
    this.name = 'PdfFontError'
  }
}

/** The families a document draws: the base ones, then the form's own. */
export const pdfFontFamiliesFor = (doc) => {
  const families = BASE_PDF_FONT_FAMILIES.map(spec => spec.family)
  const own = doc?.font?.family
  if (own && !families.includes(own)) families.push(own)
  for (const family of families) {
    if (!PDF_FONT_FAMILIES[family]) throw new PdfFontError(`The PDF font "${family}" is not bundled.`)
  }
  return families
}

/** The bundled files those families use, each once, in rule order. */
export const pdfFontFiles = (families) => [...new Set(
  families.flatMap(family => PDF_FONT_FAMILIES[family].faces.map(face => face.file)),
)]

/**
 * The @font-face rules for `families`, each file inlined from
 * `dataUriByFile[file]` (a `data:font/woff2;base64,...` URL).
 */
export const pdfFontFaceCss = (families, dataUriByFile) => families.flatMap((family) => {
  const { faces } = PDF_FONT_FAMILIES[family]
  return faces.map((face) => {
    const src = dataUriByFile[face.file]
    if (!src) throw new PdfFontError(`The PDF font file ${face.file} was not loaded.`)
    return `@font-face{font-family:'${family}';font-style:${face.style};font-weight:${face.weight};font-display:${face.display};src:url(${src}) format('woff2');unicode-range:${face.unicodeRange};}`
  })
}).join('\n')

const toBytes = (data) => {
  if (data instanceof Uint8Array) return data
  if (data instanceof ArrayBuffer) return new Uint8Array(data)
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
  throw new PdfFontError('A PDF font file was read as something other than bytes.')
}

const hex = (buffer) => Array.from(new Uint8Array(buffer), byte => byte.toString(16).padStart(2, '0')).join('')

const base64 = (bytes) => {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

/** The file as a data: URL, once its bytes match the manifest. */
export const pdfFontDataUri = async (file, data) => {
  const expected = PDF_FONT_FILES[file]
  if (!expected) throw new PdfFontError(`The PDF font file ${file} is not bundled.`)
  const bytes = toBytes(data)
  const digest = hex(await globalThis.crypto.subtle.digest('SHA-256', bytes))
  if (bytes.byteLength !== expected.bytes || digest !== expected.sha256) {
    throw new PdfFontError(`The PDF font file ${file} does not match the bundled font (${bytes.byteLength} bytes, sha256 ${digest}).`)
  }
  return `data:font/woff2;base64,${base64(bytes)}`
}

/**
 * Build a loader that returns a document's @font-face CSS, reading each
 * bundled file through `readFont(file)` (its path under public/fonts/pdf) at
 * most once. A failed read is not remembered, so the next document retries.
 *
 * @param {(file: string) => Promise<Uint8Array|ArrayBuffer>} readFont
 * @returns {(doc: object) => Promise<string>}
 */
export const createPdfFontLoader = (readFont) => {
  const cache = new Map()
  const dataUri = (file) => {
    if (!cache.has(file)) {
      const pending = Promise.resolve()
        .then(() => readFont(file))
        .then(data => pdfFontDataUri(file, data))
      pending.catch(() => cache.delete(file))
      cache.set(file, pending)
    }
    return cache.get(file)
  }

  return async (doc) => {
    const families = pdfFontFamiliesFor(doc)
    const files = pdfFontFiles(families)
    const uris = await Promise.all(files.map(dataUri))
    return pdfFontFaceCss(families, Object.fromEntries(files.map((file, i) => [file, uris[i]])))
  }
}

/**
 * For the browser print fallback only: a loader that never fails. When a font
 * cannot be fetched (a CDN or CORS failure) or no longer matches the manifest,
 * `onFailure(error)` is told and the document gets no embedded faces, so it
 * prints in the system fonts rather than not at all. The server renderer
 * keeps the strict loader: there a wrong face fails the render.
 *
 * @param {(doc: object) => Promise<string>} loadFonts from createPdfFontLoader
 * @param {(error: unknown) => void} onFailure
 * @returns {(doc: object) => Promise<string>}
 */
export const withSystemFontFallback = (loadFonts, onFailure) => doc => Promise.resolve()
  .then(() => loadFonts(doc))
  .catch((error) => {
    try { onFailure(error) } catch { /* reporting must not cost the print */ }
    return ''
  })
