// Formy PDF feature — guards the server-side translator used by the
// Browsershot render path (`server/routes/__pdf/render.post.ts`).
//
// Regression context: the translator used to read `client/i18n/lang/*.json`
// from disk via `node:fs`. The production client image copies only the Nitro
// build output (`docker/Dockerfile.client`), so that directory does not exist
// at runtime — every lookup missed and emailed PDFs shipped raw
// `editor.preview.pdf.*` keys to end users. The bundles are now statically
// imported; these tests fail if that regresses or if a locale file is added
// without registering it.

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, it, expect } from 'vitest'

import { buildPdfHtml } from '../../lib/forms/pdf/buildPdfHtml.js'
import { buildPdfTranslator, isSupportedLocale } from '../../server/utils/pdfI18n'
import { PDF_LOCALE_BUNDLES } from '../../server/utils/pdfLocaleBundles'

const langDir = join(process.cwd(), 'i18n', 'lang')

const localeFiles = readdirSync(langDir)
  .filter(name => name.endsWith('.json'))
  .map(name => name.replace(/\.json$/, ''))

// Every `t('...')` literal consumed by the renderer, harvested from source so
// a newly added key cannot silently resolve to itself.
const rendererKeys = (() => {
  const source = readFileSync(join(process.cwd(), 'lib', 'forms', 'pdf', 'buildPdfHtml.js'), 'utf8')
  const matches = source.matchAll(/t\(\s*'(editor\.preview\.pdf\.[a-z0-9_.]+)'/gi)
  return [...new Set([...matches].map(match => match[1]))]
})()

const certificateDocument = {
  title: '[עותק אדמין] טופס יומן עבודה',
  description: '',
  fingerprint: 'R2WOBN',
  isRtl: true,
  isSubmission: true,
  submittedAt: '2026-07-29T13:54:00Z',
  verifyUrl: 'https://formy.co.il/verify?ref=f6671afa',
  pages: [
    [
      { renderType: 'section', name: 'יומן עבודה' },
      { renderType: 'default', rawType: 'text', name: 'שם העובד', required: true, answer: 'ישראל' },
      { renderType: 'signature', name: 'חתימת העובד', required: true, answer: null },
    ],
  ],
  signatureEvidence: {
    reference: 'f6671afa-4ba8-4f6c-abf3-542bc60637ec',
    signedAt: '2026-07-29T13:54:00Z',
    submittedAt: '2026-07-29T13:54:00Z',
    ipAddress: '79.177.149.165',
    userAgent: 'Mozilla/5.0',
    documentHash: '2db9d9bedd5241ee597a54389a61eb40c5613918d6f564a788369780091f5a69',
    hashAlgorithm: 'SHA256',
    consent: { version: 'he-v1', recordedAt: '2026-07-29T13:54:00Z' },
    auditTrail: {
      eventCount: 5,
      events: [
        { type: 'form_opened', at: '2026-07-29T13:54:00Z' },
        { type: 'disclosure_shown', at: '2026-07-29T13:54:00Z' },
        { type: 'consent_accepted', at: '2026-07-29T13:54:00Z' },
        { type: 'signature_drawn', at: '2026-07-29T13:54:00Z' },
        { type: 'submission_confirmed', at: '2026-07-29T13:54:00Z' },
      ],
    },
  },
}

describe('pdf locale bundles', () => {
  it('registers every file in i18n/lang', () => {
    expect(localeFiles.length).toBeGreaterThan(0)
    expect(Object.keys(PDF_LOCALE_BUNDLES).sort()).toEqual([...localeFiles].sort())
  })

  it('exposes bundles as parsed objects, not empty stubs', () => {
    expect(Object.keys(PDF_LOCALE_BUNDLES.en).length).toBeGreaterThan(0)
    expect(Object.keys(PDF_LOCALE_BUNDLES.he).length).toBeGreaterThan(0)
  })

  it('bundles the messages instead of reading them from disk at runtime', () => {
    // The production image ships only `.output/`, so any runtime filesystem
    // read of `i18n/lang` resolves nothing and leaks raw keys into the PDF.
    for (const file of ['pdfI18n.ts', 'pdfLocaleBundles.ts']) {
      const source = readFileSync(join(process.cwd(), 'server', 'utils', file), 'utf8')
      expect(source).not.toMatch(/readFileSync|node:fs/)
    }
  })

  it('reports supported locales from the registered bundles', () => {
    expect(isSupportedLocale('he')).toBe(true)
    expect(isSupportedLocale('en')).toBe(true)
    expect(isSupportedLocale('klingon')).toBe(false)
  })
})

describe('buildPdfTranslator', () => {
  it.each(['he', 'en'])('resolves every renderer key for %s', (locale) => {
    const t = buildPdfTranslator(locale)
    expect(rendererKeys.length).toBeGreaterThan(10)
    const unresolved = rendererKeys.filter(key => t(key) === key)
    expect(unresolved).toEqual([])
  })

  it('resolves audit-trail event labels used by the certificate page', () => {
    const t = buildPdfTranslator('he')
    for (const event of ['form_opened', 'disclosure_shown', 'consent_accepted', 'signature_drawn', 'submission_confirmed']) {
      const key = `editor.preview.pdf.certificate.events.${event}`
      expect(t(key)).not.toBe(key)
    }
  })

  it('falls back to English for locales without pdf copy', () => {
    const t = buildPdfTranslator('fr')
    const key = 'editor.preview.pdf.certificate.title'
    expect(t(key)).toBe(buildPdfTranslator('en')(key))
  })

  it('falls back to English for unknown locales', () => {
    const key = 'editor.preview.pdf.submission_badge'
    expect(buildPdfTranslator('klingon')(key)).toBe(buildPdfTranslator('en')(key))
  })

  it('interpolates named params', () => {
    const t = buildPdfTranslator('en')
    expect(t('editor.preview.pdf.page_counter', { page: 1, total: 2 })).toMatch(/1[\s\S]*2/)
  })
})

describe('rendered PDF html', () => {
  it.each(['he', 'en'])('never leaks a raw translation key for %s', (locale) => {
    const html = buildPdfHtml(certificateDocument, { t: buildPdfTranslator(locale) })
    expect(html).not.toMatch(/editor\.preview\.pdf\./)
  })
})
