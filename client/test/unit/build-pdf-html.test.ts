import { createHash } from 'node:crypto'
// Formy PDF feature — vitest sanity check for the pure HTML builder.
// Confirms the extracted `buildPdfHtml` produces a self-contained HTML
// document with the expected structural anchors so downstream changes
// to the renderer surface as a test failure rather than a silent
// regression in the iframe-print or Browsershot output.

import { describe, it, expect } from 'vitest'

import { buildPdfHtml, escapeHtml, PDF_PRINT_STYLES } from '../../lib/forms/pdf/buildPdfHtml.js'
import { hasBrowsershotUnsafeContent } from '../../lib/forms/pdf/browsershotSafeHtml.js'
import aiRichText from '../fixtures/ai-rich-text.json'

const t = (key, params = {}) => {
  if (key === 'editor.preview.pdf.page_counter') {
    return `Page ${params.page} of ${params.total}`
  }
  // Echo the key for everything else; tests only assert presence of
  // structural markers, not localised copy.
  return key
}

// Scope assertions to the rendered body: the inlined stylesheet also mentions
// the class names we assert on.
const bodyOf = (html) => html.slice(html.indexOf('<body>'))

// Everything the document renders *except* the repagination bootstrap. The
// document ends with one trusted `<script>` — a constant, inlined copy of
// `measuredPagination.js` that no form data ever reaches — so XSS assertions
// have to look at the region user content is actually written into, or they
// would be permanently satisfied by our own script and stop guarding anything.
const renderedRegion = (html) => {
  const body = bodyOf(html)
  const script = body.indexOf('<script>')
  return script === -1 ? body : body.slice(0, script)
}

const footerCounters = (html) =>
  [...renderedRegion(html).matchAll(/<span class="pdf-page__footer-pages">([^<]*)<\/span>/g)].map((m) => m[1])

const fakeDocument = ({ isRtl = false, isSubmission = false } = {}) => ({
  title: 'My form',
  description: '',
  fingerprint: 'abc123',
  isRtl,
  isSubmission,
  submittedAt: isSubmission ? '2024-01-15T10:00:00Z' : null,
  pages: [
    [
      { renderType: 'section', name: 'Personal info' },
      {
        renderType: 'default',
        rawType: 'text',
        name: 'Full name',
        widthHint: 'half',
        required: true,
        answer: isSubmission ? 'Jane Doe' : null,
      },
    ],
  ],
})

describe('PDF event timestamps', () => {
  it.each([false, true])('isolates zoned submission stamps in markup, not the value (RTL: %s)', isRtl => {
    const document = fakeDocument({ isSubmission: true, isRtl })
    const zoned = buildPdfHtml(document, { t })
    const legacy = buildPdfHtml({ ...document, submittedAt: '2024-01-15 10:00:00' }, { t })
    const stamp = bodyOf(zoned).match(/<span class="pdf-page__meta-submitted" dir="auto">([^<]*)<\/span>/)?.[1]
    expect(stamp).toMatch(/GMT|UTC|[A-Z]{2,5}$/)
    expect(stamp).not.toMatch(/[\u2066-\u2069]/)
    expect(bodyOf(legacy)).toBe(bodyOf(zoned))
  })

  it.each([false, true])('isolates localized certificate timestamps without forcing their direction (RTL: %s)', isRtl => {
    const html = bodyOf(buildPdfHtml({
      ...fakeDocument({ isSubmission: true, isRtl }),
      signatureEvidence: { signedAt: '2024-01-15T10:00:00Z' },
    }, { t }))
    const stamp = html.match(/label_signed_at<\/dt><dd class="pdf-certificate__value" dir="auto">([^<]*)<\/dd>/)?.[1]
    expect(stamp).toMatch(/GMT|UTC|[A-Z]{2,5}$/)
    expect(stamp).not.toMatch(/[\u2066-\u2069]/)
  })

  it.each([null, 'not-a-time'])('never substitutes today for a missing or invalid recorded timestamp', submittedAt => {
    const html = bodyOf(buildPdfHtml({ ...fakeDocument({ isSubmission: true }), submittedAt }, { t }))
    expect(html).toContain('class="pdf-page__meta-submitted" dir="auto">—</span>')
    expect(html).not.toContain('Invalid Date')
  })
})

it('keeps the AI rich-text table in the exported HTML instead of flattening it', () => {
  const doc = {
    ...fakeDocument({ isRtl: true }),
    pages: [[{
      renderType: 'static', rawType: 'nf-text', name: 'פירוט', content: aiRichText.html,
    }]],
  }
  const html = buildPdfHtml(doc, { t })

  expect(renderedRegion(html)).toContain(aiRichText.html.replaceAll('<br />', '<br>'))
})

// Browsershot refuses to render a document containing `file:/`, `view-source`,
// or a local-host `//` reference — anywhere, including inside a comment. The
// inlined copy of `measuredPagination.js` once carried exactly that in a JSDoc
// line about Browsershot's own temp file, and every server-side render failed
// with `HtmlIsNotAllowedToContainFile` until it was escaped. The property under
// test is the one production depends on: the finished document is renderable.
describe('browsershot renderability', () => {
  it('emits a document Browsershot will accept', () => {
    expect(hasBrowsershotUnsafeContent(buildPdfHtml(fakeDocument(), { t }))).toBe(false)
  })

  it('keeps the inlined pagination script free of trigger tokens', () => {
    const html = buildPdfHtml(fakeDocument(), { t })
    const script = html.slice(html.indexOf('<script>'))

    expect(script).not.toMatch(/file:[/\\]/i)
    expect(hasBrowsershotUnsafeContent(script)).toBe(false)
    // Still the real module, not a stub that happens to pass.
    expect(script).toContain('data-pdf-paginated')
  })

  it('leaves the inlined pagination script parseable', () => {
    // Token checks alone would not have caught an escape that defused the
    // string but broke the syntax — rewriting the `//` of a line comment, say.
    // A parse error here is silent in production: the script never runs, the
    // `data-pdf-paginated` signal never fires, and Browsershot burns its
    // pagination timeout twice before falling back to the server estimate.
    const html = buildPdfHtml(fakeDocument(), { t })
    const script = html.slice(html.indexOf('<script>') + '<script>'.length, html.indexOf('</script>'))

    // Parsed, not run: the module touches `document` on load.
    // eslint-disable-next-line no-new-func
    expect(() => new Function(script)).not.toThrow()
  })

  it('survives a respondent answering with a local file path', () => {
    // A tenant pasting `file:///C:/…` into a text field would otherwise take
    // down the whole PDF for that submission, silently and permanently.
    const doc = fakeDocument({ isSubmission: true })
    doc.title = 'view-source:report'
    doc.pages = [[{
      renderType: 'default',
      rawType: 'text',
      name: 'Where is the deed?',
      answer: 'file:///C:/Users/dayar/deed.pdf and //localhost:8080/copy',
    }]]

    const html = buildPdfHtml(doc, { t })

    expect(hasBrowsershotUnsafeContent(html)).toBe(false)
    // Neutralised, not censored: the answer still reads the same to a human.
    expect(html.replace(/\u200B/g, '')).toContain('file:///C:/Users/dayar/deed.pdf')
  })
})

describe('buildPdfHtml', () => {
  it('produces a self-contained HTML document', () => {
    const html = buildPdfHtml(fakeDocument(), { t })

    expect(html.startsWith('<!doctype html>')).toBe(true)
    expect(html).toContain('<style>')
    // Inlined stylesheet identity: the `pdf-document` class hook is
    // the structural seam relied upon by both Browsershot and the
    // browser iframe path.
    expect(html).toContain('class="pdf-document"')
    // The page counter slot must be filled in (proves `t` is wired).
    expect(html).toContain('Page 1 of 1')
  })

  it('flags rtl direction when requested', () => {
    const html = buildPdfHtml(fakeDocument({ isRtl: true }), { t })
    expect(html).toMatch(/<html[^>]*lang="he"[^>]*dir="rtl"/)
    expect(html).toMatch(/dir="rtl">[\s\S]*<section class="pdf-page"/)
  })

  it('renders submission badge and answer when submission data is present', () => {
    const html = buildPdfHtml(fakeDocument({ isSubmission: true }), { t })
    expect(html).toContain('pdf-page__meta-badge')
    expect(html).toContain('Jane Doe')
  })

  it('renders signature files from the FormSubmissionResource payload', () => {
    const doc = {
      ...fakeDocument({ isSubmission: true }),
      pages: [[{
        renderType: 'signature',
        rawType: 'signature',
        name: 'Customer signature',
        answer: [{
          file_name: 'signature.png',
          file_url: 'https://api.formy.test/signature.png?expires=1&signature=abc',
        }],
      }]],
    }

    const html = buildPdfHtml(doc, { t })

    expect(html).toContain('class="pdf-block__signature-image"')
    expect(html).toContain('src="https://api.formy.test/signature.png?expires=1&amp;signature=abc"')
    expect(html).not.toContain('<div class="pdf-block__signature-line"></div>')
  })

  it('renders uploaded PDF signatures as files instead of broken images', () => {
    const doc = {
      ...fakeDocument({ isSubmission: true }),
      pages: [[{
        renderType: 'signature',
        rawType: 'signature',
        name: 'Customer signature',
        answer: [{
          file_name: 'signed-document.pdf',
          file_url: 'https://api.formy.test/signed-document.pdf?expires=1',
        }],
      }]],
    }

    const html = buildPdfHtml(doc, { t })

    expect(html).toContain('class="pdf-block__signature-file"')
    expect(html).toContain('signed-document.pdf')
    expect(html).not.toContain('class="pdf-block__signature-image"')
    expect(html).not.toContain('<div class="pdf-block__signature-line"></div>')
  })

  it('omits the signature certificate when there is no evidence', () => {
    const html = buildPdfHtml(fakeDocument({ isSubmission: true }), { t })
    // The class selector always lives in the inlined stylesheet; assert on
    // the rendered <section> element instead, whatever attributes follow.
    expect(html).not.toContain('<section class="pdf-page pdf-page--certificate')
  })

  it('appends a signature certificate page when evidence is present', () => {
    const doc = {
      ...fakeDocument({ isSubmission: true }),
      signatureEvidence: {
        signedAt: '2024-01-15T10:00:00Z',
        submittedAt: '2024-01-15T10:01:00Z',
        documentHash: 'a'.repeat(64),
        hashAlgorithm: 'sha256',
        ipAddress: '203.0.113.7',
        userAgent: 'Mozilla/5.0 (iPhone)',
        reference: 'SUB-123',
      },
    }
    const html = buildPdfHtml(doc, { t })

    // Certificate page is appended as the final section.
    expect(html).toContain('pdf-page--certificate')
    expect(html.lastIndexOf('pdf-page--certificate'))
      .toBeGreaterThan(html.lastIndexOf('<section class="pdf-page">'))
    // Evidence values surface on the page.
    expect(html).toContain('a'.repeat(64))
    expect(html).toContain('203.0.113.7')
    expect(html).toContain('SUB-123')
    expect(html).toContain('Mozilla/5.0 (iPhone)')
    // Certificate i18n keys are wired (echoed by the fake translator).
    expect(html).toContain('editor.preview.pdf.certificate.title')
    expect(html).toContain('editor.preview.pdf.certificate.legal_note')
  })

  it('counts the certificate as the last page of the file', () => {
    // A phone's PDF viewer said "1 מתוך 3" while the footer said "עמוד 1 מתוך 2".
    const base = fakeDocument({ isSubmission: true })
    const doc = {
      ...base,
      pages: [base.pages[0], base.pages[0]],
      signatureEvidence: { signedAt: '2024-01-15T10:00:00Z', documentHash: 'a'.repeat(64) },
    }

    expect(footerCounters(buildPdfHtml(doc, { t }))).toEqual(['Page 1 of 3', 'Page 2 of 3', 'Page 3 of 3'])
  })

  it('counts only the content pages when there is no certificate', () => {
    const base = fakeDocument({ isSubmission: true })
    const doc = { ...base, pages: [base.pages[0], base.pages[0]] }

    expect(footerCounters(buildPdfHtml(doc, { t }))).toEqual(['Page 1 of 2', 'Page 2 of 2'])
  })

  it('renders the consent row and audit timeline on the certificate', () => {
    const doc = {
      ...fakeDocument({ isSubmission: true }),
      verifyUrl: 'https://formy.co.il/verify?ref=SUB-1',
      signatureEvidence: {
        signedAt: '2024-01-15T10:00:00Z',
        documentHash: 'a'.repeat(64),
        hashAlgorithm: 'sha256',
        consent: {
          accepted: true,
          version: 'he-v1',
          recordedAt: '2024-01-15T09:59:00Z',
          disclosureHash: 'b'.repeat(64),
        },
        identity: {
          email: 'signer@example.com',
          method: 'email_otp',
          verifiedAt: '2024-01-15T09:58:00Z',
        },
        auditTrail: {
          eventCount: 2,
          chainTip: 'c'.repeat(64),
          algorithm: 'sha256',
          events: [
            { type: 'form_opened', at: '2024-01-15T09:58:00Z' },
            { type: 'signature_drawn', at: '2024-01-15T10:00:00Z' },
          ],
        },
      },
    }
    const html = buildPdfHtml(doc, { t })

    // Consent row label + version surface.
    expect(html).toContain('editor.preview.pdf.certificate.label_consent')
    expect(html).toContain('he-v1')
    // Verified identity row surfaces the email.
    expect(html).toContain('editor.preview.pdf.certificate.label_identity')
    expect(html).toContain('signer@example.com')
    // Verification URL is printed for the certificate holder.
    expect(html).toContain('editor.preview.pdf.certificate.verify_note')
    expect(html).toContain('https://formy.co.il/verify?ref=SUB-1')
    // Audit timeline block renders as a real element (the bare class also
    // lives in the inlined stylesheet, so assert on the opening tag).
    expect(html).toContain('<div class="pdf-certificate__audit">')
    expect(html).toContain('editor.preview.pdf.certificate.label_audit')
    // The echo translator has no event copy, so the renderer falls back to the
    // raw step type — assert that fallback text is present.
    expect(html).toContain('form_opened')
    expect(html).toContain('signature_drawn')
  })

  it('omits the audit timeline when there is no trail', () => {
    const doc = {
      ...fakeDocument({ isSubmission: true }),
      signatureEvidence: {
        signedAt: '2024-01-15T10:00:00Z',
        documentHash: 'a'.repeat(64),
        consent: null,
        auditTrail: null,
      },
    }
    const html = buildPdfHtml(doc, { t })
    expect(html).toContain('pdf-page--certificate')
    expect(html).not.toContain('<div class="pdf-certificate__audit">')
    expect(html).not.toContain('editor.preview.pdf.certificate.label_audit')
    expect(html).not.toContain('editor.preview.pdf.certificate.label_consent')
  })

  it('appends escaped annual-report signing path evidence only when present', () => {
    const normal = buildPdfHtml({
      ...fakeDocument({ isSubmission: true }),
      signatureEvidence: { signedAt: '2026-01-01T00:00:00Z', documentHash: 'a'.repeat(64) },
    }, { t })
    expect(normal).not.toContain('editor.preview.pdf.certificate.signing_path.title')

    const html = buildPdfHtml({
      ...fakeDocument({ isRtl: true, isSubmission: true }),
      signatureEvidence: {
        signedAt: '2026-01-01T00:00:00Z',
        documentHash: 'a'.repeat(64),
        annualReport: {
          document: {
            fileName: '<report>.pdf',
            sha256: 'b'.repeat(64),
            pageCount: 12,
            createdAt: '2026-01-01T00:00:00Z',
            createdBy: { name: '<יוצר>', email: 'creator@example.test' },
          },
          sender: { name: 'דנה', email: 'sender@example.test', office: 'משרד', sentAt: '2026-01-01T00:01:00Z', ip: '203.0.113.8' },
          signer: { name: 'ישראל', email: 'signer@example.test' },
          initialIdentification: { method: 'in_person', attestedAt: '2026-01-01T00:02:00Z' },
          identityVerification: { methods: ['email_otp'], verifiedAt: '2026-01-01T00:03:00Z' },
          readConfirmation: { sha256: 'c'.repeat(64), confirmedAt: '2026-01-01T00:04:00Z' },
          eventLog: {
            chainTip: 'd'.repeat(64),
            events: [{ type: 'request_created', actor: 'representative', at: '2026-01-01T00:00:00Z', ip: '198.51.100.9' }],
          },
        },
      },
    }, { t })

    expect(html).toContain('editor.preview.pdf.certificate.signing_path.title')
    expect(html).toContain('&lt;report&gt;.pdf')
    expect(html).toContain('&lt;יוצר&gt;')
    expect(html).toContain('dir="ltr">203.0.113.8</dd>')
    expect(html).toContain('<span dir="ltr">198.51.100.9</span>')
    expect(html).toContain('request_created')
    expect(html).toContain('d'.repeat(64))
  })

  it('throws when the pages array is missing', () => {
    expect(() => buildPdfHtml({ title: 'x' }, { t })).toThrow(/pages array/)
  })

  it('throws when the translator is not a function', () => {
    expect(() => buildPdfHtml(fakeDocument(), {})).toThrow(/translator/)
  })

  it('exposes the inlined stylesheet for SSR consumers', () => {
    expect(typeof PDF_PRINT_STYLES).toBe('string')
    expect(PDF_PRINT_STYLES).toContain('.pdf-document')
  })

  it('escapes html-special characters', () => {
    expect(escapeHtml('<script>"&\'')).toBe('&lt;script&gt;&quot;&amp;&#39;')
  })
})

describe('buildPdfHtml form branding', () => {
  const brandedDocument = () => ({
    ...fakeDocument(),
    logo: 'https://cdn.formy.test/logo.png',
    cover: 'https://cdn.formy.test/cover.jpg',
  })

  it('renders the cover and logo inside the first-page header', () => {
    const body = bodyOf(buildPdfHtml(brandedDocument(), { t }))
    expect(body).toContain('<div class="pdf-page__brand">')
    expect(body).toContain('<img class="pdf-page__cover" src="https://cdn.formy.test/cover.jpg"')
    expect(body).toContain('<img class="pdf-page__logo" src="https://cdn.formy.test/logo.png"')
    // Branding sits above the title, inside the header rule.
    expect(body.indexOf('pdf-page__brand')).toBeLessThan(body.indexOf('pdf-page__title'))
    expect(PDF_PRINT_STYLES).toContain('.pdf-page__logo')
  })

  it('omits the branding wrapper entirely when the form has no logo or cover', () => {
    expect(bodyOf(buildPdfHtml(fakeDocument(), { t }))).not.toContain('pdf-page__brand')
  })
})

describe('buildPdfHtml help text', () => {
  const withHelp = (help) => ({
    ...fakeDocument(),
    pages: [[{ renderType: 'default', rawType: 'text', name: 'Reason', help }]],
  })

  it('renders rich-text help as markup instead of literal tags', () => {
    const html = buildPdfHtml(withHelp('<p>Explain <strong>why</strong>.</p>'), { t })
    expect(html).toContain('<div class="pdf-block__help"><p>Explain <strong>why</strong>.</p></div>')
    expect(html).not.toContain('&lt;p&gt;')
  })

  it('strips unsafe markup from help text', () => {
    const html = buildPdfHtml(withHelp('<p>ok</p><script>alert(1)</script>'), { t })
    expect(renderedRegion(html)).not.toContain('<script>')
    expect(html).toContain('<p>ok</p>')
  })

  /*
    The XSS assertions above deliberately exempt one region: the repagination
    bootstrap at the end of the body. These pin that exemption shut, so it can
    never quietly widen into "scripts are fine in the PDF document".
  */
  it('emits exactly one script, and it carries no form data', () => {
    const html = buildPdfHtml(withHelp('<p>ok</p><script>alert(1)</script>'), { t })

    // Nothing executable before the bootstrap...
    expect(renderedRegion(html)).not.toContain('<script')
    // ...and nothing after it but the closing tags.
    expect(html.slice(html.lastIndexOf('</script>') + '</script>'.length).trim())
      .toBe('</body>\n</html>')

    const script = html.slice(html.indexOf('<script>') + '<script>'.length, html.lastIndexOf('</script>'))
    // The one script is a constant module source, identical for every form.
    expect(script).toContain('function packRowsIntoPages')
    expect(script).not.toContain('alert(1)')
    expect(script).not.toContain('My form')
  })

  /*
    Owner text that a sanitizer which removes pieces without reading the result
    again would turn into live markup. Every sink in the document (field help,
    section help, static blocks, the description) must print it as text.
  */
  const MARKER = 'onerror=document.body.prepend(String.fromCharCode(88))'
  const PAYLOADS = [
    `&lt;&lt;x&gt;img src=x ${MARKER}&gt;`,
    `<p>hi</p><<x>img src=x ${MARKER}>`,
    `&lt;img src=x ${MARKER} `,
    '&lt;&lt;x&gt;iframe src=/etc/os-release&gt;',
    `<<x><y>img src=x ${MARKER}>`,
    '<scr<x>ipt>document.title=1</scr<x>ipt>',
  ]

  it.each(PAYLOADS)('prints owner text as text in every sink: %s', (payload) => {
    const html = buildPdfHtml({
      ...fakeDocument(),
      description: payload,
      pages: [[
        { renderType: 'default', rawType: 'text', name: 'Reason', help: payload },
        { renderType: 'section', rawType: 'nf-text', name: 'Section', help: payload, content: payload },
        { renderType: 'static', rawType: 'nf-text', name: 'Static', content: payload },
      ]],
    }, { t })
    const region = renderedRegion(html)
    expect(region).not.toMatch(/<(?:img|iframe|script|svg|object|embed)\b/i)
    expect(region).not.toMatch(/<[^>]*\son[a-z]+\s*=/i)
  })

  it('puts its content security policy first in <head>, pinned to its one script', () => {
    const html = buildPdfHtml(withHelp('plain'), { t })
    const head = html.slice(html.indexOf('<head>') + '<head>'.length, html.indexOf('</head>')).trim()
    expect(head.startsWith('<meta http-equiv="Content-Security-Policy"')).toBe(true)
    const policy = head.match(/content="([^"]+)"/)![1]
    expect(policy).toContain("default-src 'none'")
    expect(policy).toContain("frame-src 'none'")
    expect(policy).toContain("object-src 'none'")
    expect(policy).toContain("base-uri 'none'")
    expect(policy).not.toContain('unsafe-eval')
    expect(policy).not.toMatch(/script-src[^;]*unsafe-inline/)
    const script = html.slice(html.indexOf('<script>') + '<script>'.length, html.lastIndexOf('</script>'))
    const digest = createHash('sha256').update(script, 'utf8').digest('base64')
    expect(policy).toContain(`script-src 'sha256-${digest}'`)
  })

  it('pins the print variant to its own script as well', () => {
    const html = buildPdfHtml(withHelp('plain'), { t, printWhenReady: true })
    const script = html.slice(html.indexOf('<script>') + '<script>'.length, html.lastIndexOf('</script>'))
    expect(script).toContain('formy-pdf-print-done')
    expect(html).toContain(`'sha256-${createHash('sha256').update(script, 'utf8').digest('base64')}'`)
  })

  it('neutralises a </script> sequence inside the inlined module source', () => {
    // The module is inlined verbatim; an unescaped `</script>` anywhere in it
    // would terminate the tag early and dump the rest as markup.
    const html = buildPdfHtml(withHelp('plain'), { t })
    const script = html.slice(html.indexOf('<script>') + '<script>'.length, html.lastIndexOf('</script>'))
    expect(script).not.toMatch(/<\/script/i)
  })

  it('renders plain help text unchanged', () => {
    const html = buildPdfHtml(withHelp('Just plain help.'), { t })
    expect(html).toContain('<div class="pdf-block__help">Just plain help.</div>')
  })
})

// Regression guard for bidirectional text. `dir="ltr"` is only correct for
// strings that are structurally Latin in every locale. Anything localized or
// user-supplied must use `dir="auto"` so the UA resolves direction from the
// first strong character — otherwise Hebrew stamps, filenames and currency
// render scrambled inside the RTL document.
describe('buildPdfHtml bidirectional text', () => {
  const rtlBody = (doc) => bodyOf(buildPdfHtml(doc, { t }))

  const evidenceDoc = () => ({
    ...fakeDocument({ isRtl: true, isSubmission: true }),
    verifyUrl: 'https://formy.co.il/verify?ref=abc123',
    signatureEvidence: {
      reference: 'abc123',
      signedAt: '2026-07-30T09:28:00Z',
      submittedAt: '2026-07-30T09:30:00Z',
      ipAddress: '203.0.113.42',
      userAgent: 'Mozilla/5.0',
      documentHash: 'a3f1'.repeat(16),
      identity: { email: 'jordan@northstar.example', verifiedAt: '2026-07-30T09:20:00Z' },
      consent: { version: 'v2', recordedAt: '2026-07-30T09:21:00Z' },
      auditTrail: { eventCount: 1, events: [{ type: 'signature_drawn', at: '2026-07-30T09:28:00Z' }] },
    },
  })

  it('never forces LTR on a localized certificate timestamp', () => {
    const html = rtlBody(evidenceDoc())
    expect(html).toContain('class="pdf-certificate__audit-time" dir="auto"')
    expect(html).not.toContain('class="pdf-certificate__audit-time" dir="ltr"')
  })

  it('lets the header submission stamp resolve its own direction', () => {
    expect(rtlBody(evidenceDoc())).not.toContain('class="pdf-page__meta-submitted">')
    expect(rtlBody(evidenceDoc())).toContain('pdf-page__meta-submitted" dir="auto"')
  })

  it('isolates only the Latin atoms inside composite certificate rows', () => {
    const html = rtlBody(evidenceDoc())
    // The email keeps its own LTR run; the surrounding <dd> stays `auto` so a
    // Hebrew verification stamp beside it is not dragged out of order.
    expect(html).toContain('dir="auto"><span dir="ltr">jordan@northstar.example</span> · ')
    expect(html).toContain('<span dir="ltr">v2</span>')
  })

  it('keeps structurally-Latin certificate evidence explicitly LTR', () => {
    const html = rtlBody(evidenceDoc())
    expect(html).toContain('dir="ltr">203.0.113.42</dd>')
    expect(html).toContain('class="pdf-certificate__hash-value" dir="ltr"')
  })

  it('isolates only the date skeleton in the signature caption, not its label', () => {
    const doc = fakeDocument({ isRtl: true })
    doc.pages = [[{ renderType: 'signature', rawType: 'signature', name: 'חתימה' }]]
    const html = rtlBody(doc)
    expect(html).toContain('<span dir="ltr">____ / ____ / ________</span>')
    expect(html).not.toContain('dir="ltr">editor.preview.pdf.date_label')
  })

  it('lets uploaded filenames resolve their own direction', () => {
    const doc = fakeDocument({ isRtl: true, isSubmission: true })
    doc.pages = [[{ renderType: 'file', rawType: 'files', name: 'קבצים', answer: ['חתימה.png'] }]]
    const html = rtlBody(doc)
    expect(html).toContain('class="pdf-block__file-label" dir="auto"')
  })

  it('drops Latin letter-spacing and monospace from localized RTL stamps', () => {
    expect(PDF_PRINT_STYLES).toContain(".pdf-document[dir='rtl'] .pdf-page__meta-submitted")
    expect(PDF_PRINT_STYLES).toContain(".pdf-document[dir='rtl'] .pdf-page__footer-title")
    expect(PDF_PRINT_STYLES).toContain(".pdf-document[dir='rtl'] .pdf-certificate__label")
  })
})

// Author- and respondent-supplied text may run counter to the document
// direction (an English answer in a Hebrew form). Without `dir="auto"` the
// RTL paragraph pulls trailing neutrals to the wrong side — "Urgent!" prints
// as "!Urgent". Verified against real Chrome bidi output before pinning here.
describe('buildPdfHtml mixed-direction user content', () => {
  const rtlDoc = (blocks) => ({ ...fakeDocument({ isRtl: true, isSubmission: true }), pages: [blocks] })

  it('isolates the answer on a default inline field', () => {
    const html = bodyOf(buildPdfHtml(rtlDoc([
      { renderType: 'default', rawType: 'text', name: 'הערות', answer: 'Urgent!' },
    ]), { t }))
    expect(html).toContain('<span dir="auto">Urgent!</span>')
  })

  it('isolates field labels, so an English label keeps its trailing punctuation', () => {
    const html = bodyOf(buildPdfHtml(rtlDoc([
      { renderType: 'default', rawType: 'text', name: 'Model no. (v2)' },
    ]), { t }))
    expect(html).toContain('<span dir="auto">Model no. (v2)</span>')
  })

  // Unknown statuses are printed verbatim from the payment provider, so this is
  // third-party text landing inside a Hebrew document.
  it('isolates the payment status, which falls back to a raw provider string', () => {
    const html = bodyOf(buildPdfHtml(rtlDoc([
      { renderType: 'payment', rawType: 'payment', name: 'תשלום', paymentStatus: 'needs_action!' },
    ]), { t }))
    expect(html).toContain('<span dir="auto">needs_action!</span>')
  })

  it('isolates choice options, textarea answers and matrix headers', () => {
    const html = bodyOf(buildPdfHtml(rtlDoc([
      { renderType: 'choice', rawType: 'select', name: 'סטטוס', options: [{ name: 'Approved!' }] },
      { renderType: 'textarea', rawType: 'textarea', name: 'סיכום', answer: 'Ship it!' },
      { renderType: 'matrix', rawType: 'matrix', name: 'מטריצה', rows: ['Row A (1)'], columns: ['Yes!'] },
    ]), { t }))
    expect(html).toContain('<span dir="auto">Approved!</span>')
    expect(html).toContain('<span dir="auto">Ship it!</span>')
    expect(html).toContain('<th><span dir="auto">Yes!</span></th>')
    expect(html).toContain('<th scope="row"><span dir="auto">Row A (1)</span></th>')
  })

  it('keeps the isolation span inside the block so text-align is untouched', () => {
    // `dir` also resolves `text-align: start`, so putting it on the <th>
    // itself would left-align an English header inside a Hebrew table.
    const html = bodyOf(buildPdfHtml(rtlDoc([
      { renderType: 'matrix', rawType: 'matrix', name: 'מ', rows: ['R'], columns: ['C'] },
    ]), { t }))
    expect(html).not.toContain('<th dir="auto"')
    expect(html).not.toContain('<th scope="row" dir="auto"')
  })

  it('does not double-wrap type-gated LTR fields', () => {
    const html = bodyOf(buildPdfHtml(rtlDoc([
      { renderType: 'default', rawType: 'email', name: 'אימייל', answer: 'a@b.example', isLtrValue: true },
    ]), { t }))
    expect(html).toContain('dir="ltr">a@b.example</span>')
    expect(html).not.toContain('dir="ltr"><span dir="auto"')
  })

  it('still escapes user content routed through the isolation helpers', () => {
    const html = bodyOf(buildPdfHtml(rtlDoc([
      { renderType: 'default', rawType: 'text', name: '<img src=x onerror=alert(1)>', answer: '"><script>alert(2)</script>' },
    ]), { t }))
    expect(renderedRegion(html)).not.toContain('<script>')
    expect(html).not.toContain('<img src=x')
    expect(html).toContain('&lt;img src=x')
  })

  // Formy has no `textarea` field type — a multi-line input is
  // `type: 'text'` + `multi_lines: true`. When such a field was rendered as an
  // inline `label ______` row, a newline in the answer grew the answer box and
  // dragged the writing rule off its label, wrecking the row (and its
  // neighbour's alignment) on every Hebrew service report.
  it('stacks a multi-line answer instead of running it along an inline rule', () => {
    const html = bodyOf(buildPdfHtml(rtlDoc([
      { renderType: 'textarea', rawType: 'text', name: 'סיבת הקריאה', answer: 'שורה ראשונה\nsecond line\nשורה שלישית', labelLayout: 'stacked' },
    ]), { t }))

    expect(html).toContain('pdf-block__label--stacked')
    expect(html).toContain('pdf-block__lines')
    // Each physical line resolves its own direction.
    expect(html).toContain('<span class="pdf-block__answer-line" dir="auto">שורה ראשונה</span>')
    expect(html).toContain('<span class="pdf-block__answer-line" dir="auto">second line</span>')
    expect(html).toContain('<span class="pdf-block__answer-line" dir="auto">שורה שלישית</span>')
  })

  it('leaves a single-line answer in one isolating span', () => {
    const html = bodyOf(buildPdfHtml(rtlDoc([
      { renderType: 'textarea', rawType: 'text', name: 'הערות', answer: 'שורה אחת' },
    ]), { t }))

    expect(html).toContain('<span dir="auto">שורה אחת</span>')
    expect(html).not.toContain('pdf-block__answer-line')
  })

  it('normalizes CRLF so a Windows-typed answer is not split on stray carriage returns', () => {
    const html = bodyOf(buildPdfHtml(rtlDoc([
      { renderType: 'textarea', rawType: 'text', name: 'הערות', answer: 'ראשון\r\nשני' },
    ]), { t }))

    expect(html).toContain('<span class="pdf-block__answer-line" dir="auto">ראשון</span>')
    expect(html).toContain('<span class="pdf-block__answer-line" dir="auto">שני</span>')
    expect(html).not.toContain('\r')
  })

  it('gives a stacked inline label its own line above the writing rule', () => {
    const html = bodyOf(buildPdfHtml(rtlDoc([
      { renderType: 'default', rawType: 'text', name: 'תיאור העבודה, חומרים וכלים', labelLayout: 'stacked' },
      { renderType: 'default', rawType: 'text', name: 'תפקיד', labelLayout: 'inline' },
    ]), { t }))

    expect(html).toContain('<p class="pdf-block__label pdf-block__label--wrap">')
    expect(html).toContain('<p class="pdf-block__label">')
  })

  it('emits a grid span class on every field block', () => {
    const html = bodyOf(buildPdfHtml(rtlDoc([
      { renderType: 'default', rawType: 'text', name: 'א', widthHint: 'inline' },
      { renderType: 'textarea', rawType: 'text', name: 'ב', widthHint: 'full' },
      { renderType: 'default', rawType: 'text', name: 'ג', widthHint: 'inline', widthFraction: 1 / 3 },
    ]), { t }))

    expect(html).toContain('class="pdf-block pdf-block--span-6"')
    expect(html).toContain('class="pdf-block pdf-block--span-12"')
    expect(html).toContain('class="pdf-block pdf-block--span-4"')
    // The old flex-basis width modifiers must be gone from the markup.
    expect(html).not.toContain('pdf-block--full')
    expect(html).not.toContain('pdf-block--w-')
  })

  it('escapes the Latin atoms embedded in composite certificate rows', () => {
    const doc = { ...fakeDocument({ isRtl: true, isSubmission: true }),
      signatureEvidence: { reference: 'r1', identity: { email: '<script>x</script>@e.example', verifiedAt: '2026-07-30T09:20:00Z' } } }
    const html = bodyOf(buildPdfHtml(doc, { t }))
    expect(html).not.toContain('<script>x</script>')
    expect(html).toContain('&lt;script&gt;')
  })
})

describe('buildPdfHtml date skeletons', () => {
  const dateDocument = (block) => ({
    title: 'My form',
    description: '',
    fingerprint: 'abc123',
    isRtl: true,
    isSubmission: false,
    submittedAt: null,
    pages: [[{ renderType: 'date', name: 'When', ...block }]],
  })

  const skeletonOf = (html) => {
    const body = bodyOf(html)
    const island = body.slice(body.indexOf('pdf-block__date"'))
    return island.slice(0, island.indexOf('</span>\n</span>') + 15)
  }

  it('gives an unanswered hours-only field somewhere to write a time', () => {
    // Not `__ / __ / ____`: a `time_only` field cannot store a date, so a blank
    // printable form asking for one misleads the respondent.
    const skeleton = skeletonOf(buildPdfHtml(dateDocument({ timeOnly: true }), { t }))

    expect(skeleton).toContain('<span class="pdf-block__date-sep">:</span>')
    expect(skeleton).not.toContain('<span class="pdf-block__date-sep">/</span>')
    expect(skeleton).not.toContain('pdf-block__date-cell--year')
    expect(skeleton.match(/pdf-block__date-cell/g)).toHaveLength(2)
  })

  it('still draws three date boxes for an ordinary unanswered date field', () => {
    const skeleton = skeletonOf(buildPdfHtml(dateDocument({}), { t }))

    expect(skeleton.match(/pdf-block__date-sep">\/</g)).toHaveLength(2)
    expect(skeleton).toContain('pdf-block__date-cell--year')
    expect(skeleton).not.toContain('pdf-block__date-sep">:<')
  })

  it('prints an answered hours-only field as the time alone', () => {
    const html = buildPdfHtml(
      dateDocument({ timeOnly: true, timeFormat: '24', answer: '14:30' }),
      { t },
    )

    expect(bodyOf(html)).toContain('<span class="pdf-block__date">14:30</span>')
    expect(bodyOf(html)).not.toContain('pdf-block__date-cell')
  })
})

// The respondent's emailed PDF is the only copy of their submission they get.
// Photos they attached have to be visible in it, not silently dropped or
// reduced to an unclickable filename.
describe('buildPdfHtml — uploaded files', () => {
  const signedUrl = 'https://api.formy.test/open/forms/1/submissions/file/site.jpg?expires=1&signature=a%3Db'

  const withFileBlock = (answer) => bodyOf(buildPdfHtml({
    ...fakeDocument({ isSubmission: true }),
    pages: [[{
      renderType: 'file',
      rawType: 'files',
      name: 'צירוף תמונות מהשטח',
      widthHint: 'full',
      answer,
    }]],
  }, { t }))

  it('embeds an attached photo in the document', () => {
    const body = withFileBlock([{ file_url: signedUrl, file_name: 'site.jpg' }])
    expect(body).toContain('pdf-block__file-gallery')
    expect(body).toContain('class="pdf-block__file-image"')
    expect(body).toContain(escapeHtml(signedUrl))
  })

  it('escapes the signed URL so its query survives as an attribute', () => {
    const body = withFileBlock([{ file_url: signedUrl, file_name: 'site.jpg' }])
    expect(body).toContain('&amp;signature=')
    expect(body).not.toContain('?expires=1&signature')
  })

  it('prints the photo without a filename caption under it', () => {
    // The name is a storage detail; whoever reads the report wants the photo,
    // and the label above the gallery already says what the photos are of. It
    // survives as `alt` so a photo that fails to load still says what it was.
    const body = withFileBlock([{ file_url: signedUrl, file_name: 'site.jpg' }])
    expect(body).not.toContain('figcaption')
    expect(body).toContain('alt="site.jpg"')
  })

  it('halves each figure so a multi-photo gallery lays out two per row', () => {
    const single = withFileBlock([{ file_url: signedUrl, file_name: 'a.jpg' }])
    const pair = withFileBlock([
      { file_url: signedUrl, file_name: 'a.jpg' },
      { file_url: signedUrl, file_name: 'b.jpg' },
    ])
    expect(single).not.toContain('pdf-block__file-figure--split')
    expect(pair).toContain('pdf-block__file-figure--split')
  })

  it('lists an unprintable upload by name rather than as a broken image', () => {
    const body = withFileBlock([{ file_url: signedUrl, file_name: 'quote.pdf' }])
    expect(body).toContain('pdf-block__file-label')
    expect(body).not.toContain('class="pdf-block__file-image"')
  })

  it('keeps photos and documents together in one block', () => {
    const body = withFileBlock([
      { file_url: signedUrl, file_name: 'site.jpg' },
      { file_url: signedUrl, file_name: 'quote.pdf' },
    ])
    expect(body).toContain('class="pdf-block__file-image"')
    expect(body).toContain('pdf-block__file-label')
  })

  it('never lets an embedded photo split across a page break', () => {
    expect(PDF_PRINT_STYLES).toContain('.pdf-block__file-figure')
    expect(PDF_PRINT_STYLES).toMatch(/break-inside:\s*avoid/)
  })
})

// Reported by a customer: the alignment buttons in the field panel "do
// nothing". They did work — in the web preview. The PDF pipeline never read
// `align`, so the PDF preview, the "Download PDF" print and every emailed copy
// printed the block at the document direction whatever the author picked.
describe('authored block alignment', () => {
  const withAlignedBlock = (block) => {
    const doc = fakeDocument()
    doc.pages = [[block]]
    return renderedRegion(buildPdfHtml(doc, { t }))
  }

  it('marks a centred text block so the stylesheet can move it', () => {
    const body = withAlignedBlock({
      renderType: 'static',
      rawType: 'nf-text',
      name: 'Terms',
      content: '<p>Agreed between the parties</p>',
      align: 'center',
    })

    expect(body).toContain('pdf-block--align-center')
    expect(body).toContain('Agreed between the parties')
  })

  it('carries alignment onto a media figure, which text-align alone cannot move', () => {
    const body = withAlignedBlock({
      renderType: 'image',
      rawType: 'nf-image',
      name: 'Logo',
      imageSrc: 'https://example.test/logo.png',
      align: 'left',
    })

    expect(body).toContain('pdf-block--align-left')
    expect(body).toContain('pdf-block__media')
  })

  it('emits nothing for a block the author never aligned', () => {
    // No class means the block keeps inheriting the document's own direction,
    // which is what leaves every existing PDF untouched by this feature.
    const body = withAlignedBlock({
      renderType: 'static',
      rawType: 'nf-text',
      name: 'Terms',
      content: '<p>Agreed between the parties</p>',
    })

    expect(body).not.toContain('pdf-block--align-')
  })
})

// Reported by a customer: "I added an image with a signature and the word
// 'תמונה' shows underneath it — which switch turns that off?" There was no
// switch, and there should not need to be one. The string is the block's
// *editor* name: the field panel labels it "block name", it is required, and
// `blocks_types.json` seeds it with `default_block_name: "תמונה"`. The web
// renderer has only ever used it as `alt`; the PDF pipeline was alone in
// printing it, so an author saw a clean form on screen and a stray caption on
// paper without ever being offered the choice.
describe('image block caption', () => {
  const withImageBlock = (block) => {
    const doc = fakeDocument()
    doc.pages = [[{ renderType: 'image', rawType: 'nf-image', ...block }]]
    return renderedRegion(buildPdfHtml(doc, { t }))
  }

  it('prints the image with nothing written underneath it', () => {
    const body = withImageBlock({
      name: 'תמונה',
      imageSrc: 'https://example.test/signature.png',
    })

    expect(body).toContain('pdf-block__media-image')
    expect(body).not.toContain('figcaption')
    expect(body).not.toContain('pdf-block__media-caption')
  })

  it('keeps the name as alt text, for a screen reader and a broken image', () => {
    const body = withImageBlock({
      name: 'חתימת המוסד',
      imageSrc: 'https://example.test/signature.png',
    })

    expect(body).toContain('alt="חתימת המוסד"')
  })

  it('drops a renamed caption too, not just the default wording', () => {
    // The fix is not a filter on the word "תמונה". Whatever the author typed,
    // they were never told it would be printed, so none of it is a caption.
    const body = withImageBlock({
      name: 'Company logo',
      imageSrc: 'https://example.test/logo.png',
    })

    expect(body).not.toContain('>Company logo<')
    expect(body).not.toContain('figcaption')
  })

  it('leaves the empty-image placeholder uncaptioned as well', () => {
    const body = withImageBlock({ name: 'תמונה' })

    expect(body).toContain('pdf-block__media-placeholder')
    expect(body).not.toContain('figcaption')
  })
})

// Three settings the editor has always offered but the PDF pipeline used to
// ignore outright, in the same way it once ignored `align`: the author changed
// them, the web form obeyed, and paper did not.
describe('authored label and help settings', () => {
  const render = (block) => {
    const doc = fakeDocument()
    doc.pages = [[block]]
    return renderedRegion(buildPdfHtml(doc, { t }))
  }

  const textBlock = (overrides = {}) => ({
    renderType: 'default',
    rawType: 'text',
    name: 'Full name',
    help: '<p>As it appears on your ID</p>',
    helpPosition: 'below_input',
    ...overrides,
  })

  it('prints the label of an ordinary field', () => {
    expect(render(textBlock())).toContain('Full name')
  })

  it('drops the label when the author hid the field name', () => {
    const body = render(textBlock({ hideName: true }))

    expect(body).not.toContain('Full name')
    // The field itself survives — only its caption goes.
    expect(body).toContain('pdf-block__line')
  })

  it('drops a hidden stacked label without dropping the field body', () => {
    const body = render({
      renderType: 'choice',
      rawType: 'select',
      name: 'Preferred contact',
      hideName: true,
      options: [{ name: 'Email', value: 'email' }],
    })

    expect(body).not.toContain('Preferred contact')
    expect(body).toContain('Email')
  })

  it('puts help below the input by default', () => {
    const body = render(textBlock())
    const help = body.indexOf('As it appears on your ID')
    const line = body.indexOf('pdf-block__line')

    expect(help).toBeGreaterThan(-1)
    expect(help).toBeGreaterThan(line)
  })

  it('moves help above the input when the author asked for it', () => {
    const body = render(textBlock({ helpPosition: 'above_input' }))
    const help = body.indexOf('As it appears on your ID')
    const line = body.indexOf('pdf-block__line')

    expect(help).toBeGreaterThan(-1)
    expect(help).toBeLessThan(line)
  })

  it('honours help placement on a stacked field too', () => {
    const above = render({
      renderType: 'textarea',
      rawType: 'text',
      name: 'Notes',
      help: '<p>Anything else</p>',
      helpPosition: 'above_input',
    })
    const below = render({
      renderType: 'textarea',
      rawType: 'text',
      name: 'Notes',
      help: '<p>Anything else</p>',
      helpPosition: 'below_input',
    })

    expect(above.indexOf('Anything else')).toBeLessThan(above.indexOf('pdf-block__lines'))
    expect(below.indexOf('Anything else')).toBeGreaterThan(below.indexOf('pdf-block__lines'))
  })

  it('prints help for a signature field, which used to swallow it', () => {
    const body = render({
      renderType: 'signature',
      rawType: 'signature',
      name: 'Signature',
      help: '<p>Sign inside the box</p>',
      helpPosition: 'below_input',
    })

    expect(body).toContain('Sign inside the box')
  })

  it('renders each help slot only once', () => {
    const body = render(textBlock())

    expect(body.split('pdf-block__help').length - 1).toBe(1)
  })
})

describe('scale endpoint captions', () => {
  const renderScale = (overrides = {}) => {
    const doc = fakeDocument()
    doc.pages = [[{
      renderType: 'scale',
      rawType: 'scale',
      name: 'How satisfied are you?',
      scaleMin: 1,
      scaleMax: 5,
      scaleStep: 1,
      ...overrides,
    }]]
    return renderedRegion(buildPdfHtml(doc, { t }))
  }

  it('names both ends of the scale so a printed pill row is answerable', () => {
    const body = renderScale({ minLabel: 'לא מרוצה בכלל', maxLabel: 'מרוצה מאוד' })

    expect(body).toContain('pdf-block__scale-endpoints')
    expect(body).toContain('לא מרוצה בכלל')
    expect(body).toContain('מרוצה מאוד')
  })

  it('keeps the captions in the same LTR track as the numbers they annotate', () => {
    const body = renderScale({ minLabel: 'Low', maxLabel: 'High' })
    const endpoints = body.slice(body.indexOf('pdf-block__scale-endpoints'))

    // The pills read low-to-high left-to-right even in a Hebrew document, so
    // the captions must share that direction or they would swap ends.
    expect(endpoints).toContain('dir="ltr"')
    expect(endpoints.indexOf('Low')).toBeLessThan(endpoints.indexOf('High'))
  })

  it('renders one caption when only one end is named', () => {
    const body = renderScale({ minLabel: 'Low' })

    expect(body).toContain('pdf-block__scale-endpoints')
    expect(body).toContain('Low')
  })

  it('emits nothing when the author named neither end', () => {
    expect(renderScale()).not.toContain('pdf-block__scale-endpoints')
  })

  it('prints a fractional scale as written, through its top value, and marks the answer', () => {
    // Summing 0.1 printed `1.2000000000000002`, never reached 2, and so could
    // not mark a respondent who had chosen 1.3.
    const body = renderScale({ scaleMin: 1, scaleMax: 2, scaleStep: 0.1, answer: 1.3 })
    const pills = [...body.matchAll(/pdf-block__scale-pill[^>]*>([^<]*)</g)].map(match => match[1])

    expect(pills).toEqual(['1', '1.1', '1.2', '1.3', '1.4', '1.5', '1.6', '1.7', '1.8', '1.9', '2'])
    expect(body).toMatch(/pdf-block__scale-pill pdf-block__scale-pill--active">1\.3</)
  })

  it('escapes caption text', () => {
    const body = renderScale({ minLabel: '<script>alert(1)</script>' })

    expect(body).not.toContain('<script>alert(1)</script>')
    expect(body).toContain('&lt;script&gt;')
  })
})
