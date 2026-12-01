// @vitest-environment nuxt
import { describe, expect, it, onTestFinished } from 'vitest'
import { mount } from '@vue/test-utils'
import PdfDocumentRenderer from '../../components/open/forms/components/form-components/PdfDocumentRenderer.vue'
import { buildPdfDocument } from '../../lib/forms/pdf/PdfDocumentModel.js'

/**
 * Companion to phone-input-renders.spec.ts, written for the same reason.
 *
 * The PDF preview gained measured pagination — an onMounted read of real
 * layout geometry, a repack, and a re-render. Every test around it checks the
 * *functions*: `measured-pagination.test.ts` packs rows, `pdf-renderer-parity`
 * greps the source for markup parity, `pdf-pagination.test.ts` drives real
 * Chromium over generated HTML. Not one of them mounts this .vue file, which
 * is precisely the hole that let `ui.countrySelectWidth is not a function`
 * reach production and 500 every public form with a phone field.
 *
 * So: mount it, with the shapes that actually occur, and assert it renders.
 * jsdom reports every element as zero-height, which also pins the property
 * that matters most for the measure-then-repack path — that a document which
 * measures as nothing degrades instead of throwing or emptying the preview.
 */

// Shaped after the customer form this work came from: many long rich-text
// blocks, an explicit page break, side-by-side half-width fields, and the
// phone field. 2,264 characters is the length of its longest block.
const form = {
  id: 257,
  slug: 'bgu-dorm-consent',
  title: 'הסכמה רשות לאיכסון סטודנט במעונות',
  properties: [
    { id: 'intro', type: 'nf-text', name: 'Intro', content: `<p>${'א'.repeat(2264)}</p>` },
    { id: 'name', type: 'text', name: 'שם ומשפחה', width: '1/2' },
    { id: 'date', type: 'date', name: 'תאריך', width: '1/2' },
    { id: 'phone', type: 'phone_number', name: 'טלפון נייד', width: '1/3' },
    { id: 'brk', type: 'nf-page-break', name: 'מעבר עמוד' },
    { id: 'terms', type: 'nf-text', name: 'Terms', content: `<p>${'ב'.repeat(1112)}</p>` },
    {
      id: 'choice',
      type: 'select',
      name: 'בחירה',
      select: { options: [{ id: '1', name: 'כן' }, { id: '2', name: 'לא' }] },
    },
    { id: 'multi', type: 'multi_select', name: 'ריבוי', multi_select: { options: [{ id: 'a', name: 'א' }] } },
    { id: 'sig', type: 'signature', name: 'חתימה' },
    { id: 'divider', type: 'nf-divider', name: 'קו' },
    { id: 'heading', type: 'nf-heading', name: 'כותרת', content: '<h2>כותרת</h2>' },
  ],
}

function mountRenderer(props: Record<string, unknown> = {}) {
  const document = buildPdfDocument(form, { isRtl: true, ...(props.buildOptions as object ?? {}) })
  delete props.buildOptions
  return mount(PdfDocumentRenderer, {
    props: { document, ...props },
    global: { mocks: { $t: (key: string) => key } },
  })
}

describe('PdfDocumentRenderer renders', () => {
  it('mounts a full multi-page document without throwing', () => {
    const wrapper = mountRenderer()
    expect(wrapper.exists()).toBe(true)
    expect(wrapper.html().length).toBeGreaterThan(0)
    wrapper.unmount()
  })

  // The export path and the respondent path both render every page at once.
  it('renders every page when pageIndex is null', () => {
    const wrapper = mountRenderer({ pageIndex: null })
    expect(wrapper.findAll('.pdf-page').length).toBeGreaterThan(0)
    wrapper.unmount()
  })

  // The editor shows one page at a time, and keeps the others offstage so they
  // stay measurable — so a page index must not remove them from the DOM.
  it('keeps offstage pages mounted when a single page is shown', () => {
    const all = mountRenderer({ pageIndex: null })
    const pageCount = all.findAll('.pdf-page').length
    all.unmount()

    const one = mountRenderer({ pageIndex: 0 })
    expect(one.findAll('.pdf-page').length).toBe(pageCount)
    one.unmount()
  })

  // Editor-only affordances. `editable` switches on click targets and the
  // block toolbar, which is a separate render path from the export.
  it('mounts in editable mode, with and without a selection', () => {
    const unselected = mountRenderer({ editable: true })
    expect(unselected.exists()).toBe(true)
    unselected.unmount()

    const selected = mountRenderer({ editable: true, selectedFieldId: 'name' })
    expect(selected.exists()).toBe(true)
    selected.unmount()
  })

  // A submission renders answers rather than empty inputs, through a
  // different branch of every block renderer.
  it('mounts a filled submission', () => {
    const wrapper = mountRenderer({
      buildOptions: {
        submission: { name: 'מקסים גרץ', date: '2026-09-01', phone: '+972547442237', choice: 'כן' },
      },
    })
    expect(wrapper.exists()).toBe(true)
    wrapper.unmount()
  })

  it.each(['http://api.formy.test', 'https://api.formy.test', ''])(
    'renders the stored signature image instead of its filename with the %s origin',
    (origin) => {
      const source = `${origin}/signed/signature.png?expires=1788624000&signature=test`
      const wrapper = mountRenderer({
        buildOptions: {
          submission: {
            data: { sig: [{ file_name: 'sign_8ef92c13-165e-4208-a45d-48d2de2ed943.png', file_url: source }] },
          },
        },
      })
      onTestFinished(() => wrapper.unmount())

      expect(wrapper.get('img.pdf-block__signature-image').attributes('src')).toBe(source)
      expect(wrapper.find('.pdf-block__signature-file').exists()).toBe(false)
    },
  )

  it.each([
    { file_name: 'signature.png', file_url: 'javascript:alert(1)' },
    { file_name: 'signed-document.pdf', file_url: 'http://api.formy.test/document.pdf' },
    { file_name: 'signature.png', file_url: '/signed/signature.png', mime_type: 'application/pdf' },
  ])('keeps the filename fallback for unsupported signature files: $file_name $file_url', (file) => {
    const wrapper = mountRenderer({
      buildOptions: { submission: { data: { sig: [file] } } },
    })
    onTestFinished(() => wrapper.unmount())

    expect(wrapper.find('img.pdf-block__signature-image').exists()).toBe(false)
    expect(wrapper.get('.pdf-block__signature-file').text()).toBe(file.file_name)
  })

  // Companion to the `image block caption` suite in build-pdf-html.test.ts.
  // The editor preview and the emailed PDF are separate engines, so the
  // customer-visible promise — an image block prints with nothing written
  // underneath it — has to be pinned on both.
  it('renders an image block with no caption under it', () => {
    const wrapper = mount(PdfDocumentRenderer, {
      props: {
        document: buildPdfDocument({
          title: 'T',
          properties: [{
            id: 'img',
            type: 'nf-image',
            name: 'תמונה',
            image_block: 'https://example.test/signature.png',
          }],
        }, { isRtl: true }),
      },
      global: { mocks: { $t: (key: string) => key } },
    })
    onTestFinished(() => wrapper.unmount())

    // The name survives where it was always meant to live.
    expect(wrapper.get('img.pdf-block__media-image').attributes('alt')).toBe('תמונה')
    expect(wrapper.find('figcaption').exists()).toBe(false)
    expect(wrapper.find('.pdf-block__media-caption').exists()).toBe(false)
  })

  // The degenerate inputs that reach this component from real data.
  it('mounts an empty form and a form of only layout blocks', () => {
    for (const properties of [[], [{ id: 'd', type: 'nf-divider', name: 'קו' }]]) {
      const wrapper = mount(PdfDocumentRenderer, {
        props: { document: buildPdfDocument({ title: 'T', properties }, { isRtl: true }) },
        global: { mocks: { $t: (key: string) => key } },
      })
      expect(wrapper.exists()).toBe(true)
      wrapper.unmount()
    }
  })
})

describe('PdfDocumentRenderer prints owner text as text', () => {
  const MARKER = 'onerror=document.body.prepend(String.fromCharCode(88))'
  const PAYLOADS = [
    `&lt;&lt;x&gt;img src=x ${MARKER}&gt;`,
    `<p>hi</p><<x>img src=x ${MARKER}>`,
    `&lt;img src=x ${MARKER} `,
    '&lt;&lt;x&gt;iframe src=/etc/os-release&gt;',
    `<<x><y>img src=x ${MARKER}>`,
  ]

  it.each(PAYLOADS)('renders no element beyond the allowlist for %s', (payload) => {
    const document = buildPdfDocument({
      id: 1,
      title: 'Owner text',
      description: payload,
      properties: [
        { id: 'a', type: 'text', name: 'Field', help: payload },
        { id: 'b', type: 'nf-text', name: 'Block', content: payload },
      ],
    }, { isRtl: true })
    const wrapper = mount(PdfDocumentRenderer, { props: { document }, global: { mocks: { $t: (key: string) => key } } })
    onTestFinished(() => wrapper.unmount())

    expect(wrapper.findAll('iframe, object, embed, script').length).toBe(0)
    for (const image of wrapper.findAll('img')) {
      expect(image.attributes('onerror')).toBeUndefined()
      expect(image.attributes('src')).not.toBe('x')
    }
  })
})
