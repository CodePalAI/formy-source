import { describe, expect, it } from 'vitest'
import content from '~/data/templates/content/building-committee-receipt-template.json'
import { isFormyOwned } from '~/lib/templates/formy-owned.js'
import { templateContentFileError } from '~/lib/templates/template-content-files.mjs'
import { buildAuthIntention, parseAuthIntention } from '~/lib/auth/template-intent.js'
import { resolvePostAuthDestination } from '~/lib/auth/post-auth-destination.js'
import { buildPdfDocument } from '~/lib/forms/pdf/PdfDocumentModel.js'
import { buildPdfHtml } from '~/lib/forms/pdf/buildPdfHtml.js'
import { logicHiddenFieldIds, visibleSubmittedAnswers } from '~/lib/forms/logic-hidden-answers.js'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix.js'
import he from '../../i18n/lang/he.json'

const SLUG = 'building-committee-receipt-template'
const template = content.template
const structure = template.structure
const fields: Array<Record<string, any>> = structure.properties
const byId = (id: string) => fields.find(field => field.id === id)
const faq = (question: string) => template.questions.find(item => item.question === question)?.answer ?? ''

// The Formy-original receipt (revamped 2026-10-14), in the order the treasurer meets it. The duplicate
// guard and the cheque logic key on these ids, and the page, its FAQ and the template video describe
// these fields, so changing one should be a deliberate edit.
const FIELDS = [
  ['bcr-guide', 'nf-text'],
  ['bcr-issuer', 'nf-text'],
  ['bcr-receipt-number', 'text'],
  ['bcr-payment-date', 'date'],
  ['bcr-payer-name', 'text'],
  ['bcr-apartment', 'text'],
  ['bcr-payment-kind', 'select'],
  ['bcr-covers', 'text'],
  ['bcr-amount', 'number'],
  ['bcr-method', 'select'],
  ['bcr-cheque-details', 'text'],
  ['bcr-received-by', 'text'],
  ['bcr-internal-note', 'text'],
  ['bcr-privacy-notice', 'nf-text'],
]

describe('building committee receipt template', () => {
  it('is a valid Formy-owned content file', () => {
    expect(templateContentFileError(content, SLUG)).toBeNull()
    expect(isFormyOwned(content)).toBe(true)
    expect(content).toMatchObject({ schema: 1, origin: 'formy', replaced: 'formy_db' })
    expect(template.slug).toBe(SLUG)
  })

  it('keeps every field id and type, with nothing extra', () => {
    expect(fields.map(field => [field.id, field.type])).toEqual(FIELDS)
    expect(fields.every(field => typeof field.name === 'string' && field.name.length > 0)).toBe(true)
    // No signature, so a receipt never counts toward the 5 signed documents a month (FAQ "התבנית חינמית?").
    expect(fields.some(field => ['signature', 'files', 'payment'].includes(field.type))).toBe(false)
  })

  it('pins the settings a treasurer issuing receipts on one phone depends on', () => {
    expect(structure).toMatchObject({
      language: 'he',
      layout_rtl: true,
      presentation_style: 'classic',
      // initForm defaults auto_save to true; a restored draft would print the last receipt's payer on the next one.
      auto_save: false,
      // One receipt per payment; "קבלה חדשה" opens the next one.
      re_fillable: true,
      re_fill_button_text: 'קבלה חדשה',
      submit_button_text: 'הפקת קבלה',
      use_captcha: false,
      // The page's setup step relies on this: residents' payments stay out of search engines.
      can_be_indexed: false,
      // "no limit on receipts" on the page.
      max_submissions_count: null,
      // The receipt is the thank-you page's PDF and the owner's email copy carries it. The PDF evaluates the cheque
      // rule, so a cheque receipt prints its details; hidden answers stay off, since an owner's edit is stored as entered.
      pdf_settings: { enabled: true, show_on_thank_you: true, attach_to_owner_email: true, include_hidden_fields: false },
    })
  })

  it('requires what a receipt must say, prefills today and remembers who received the money', () => {
    expect(fields.filter(field => field.required).map(field => field.id)).toEqual([
      'bcr-receipt-number', 'bcr-payment-date', 'bcr-payer-name', 'bcr-apartment',
      'bcr-payment-kind', 'bcr-covers', 'bcr-amount', 'bcr-method', 'bcr-received-by',
    ])
    expect(byId('bcr-payment-date')).toMatchObject({ prefill_today: true, disable_future_dates: true })
    expect(byId('bcr-amount')).toMatchObject({ min_value: 1 })
    // The server checks a number with `numeric` and `min:1`, and nothing turns a decimal comma into a point,
    // so every example the help gives has to pass as written.
    const amountExamples = String(byId('bcr-amount')?.help ?? '').match(/\d[\d.,]*\d|\d/g) ?? []
    expect(amountExamples.length).toBeGreaterThan(0)
    for (const example of amountExamples) {
      expect(/^\d+(\.\d+)?$/.test(example) && Number(example) >= 1, example).toBe(true)
    }
    expect(byId('bcr-received-by')).toMatchObject({ remember_on_device: true })
    expect(byId('bcr-received-by')?.help).toContain('"זכירת הערך במכשיר הזה"')
    for (const id of ['bcr-payment-kind', 'bcr-method']) {
      expect(byId(id), id).toMatchObject({ without_dropdown: true, allow_other: true, other_label: 'אחר' })
    }
    expect(byId('bcr-method')?.select.options.map((option: { id: string }) => option.id)).toEqual([
      'bcr-method-cash', 'bcr-method-cheque', 'bcr-method-transfer',
      'bcr-method-standing-order', 'bcr-method-bit', 'bcr-method-paybox',
    ])
  })

  it('refuses a receipt number that is already in the table, with the message the page quotes', () => {
    const number = byId('bcr-receipt-number')
    expect(number?.validation?.error_conditions).toEqual({
      conditions: {
        operatorIdentifier: 'and',
        children: [{
          identifier: 'bcr-receipt-number',
          value: {
            operator: 'does_not_exist_in_submissions',
            value: true,
            property_meta: { id: 'bcr-receipt-number', type: 'text' },
          },
        }],
      },
      actions: [],
    })
    const message = number?.validation?.error_message ?? ''
    const firstSentence = message.split('.')[0]
    expect(firstSentence).toBe('המספר הזה כבר נרשם בקבלה קודמת')
    expect(template.description).toContain(`"${firstSentence}"`)
  })

  it('asks for the cheque details only when the method is a cheque, and then requires them', () => {
    expect(byId('bcr-cheque-details')).toMatchObject({ hidden: true, required: false, multi_lines: true })
    const chequeOption = byId('bcr-method')?.select.options.find((option: { id: string }) => option.id === 'bcr-method-cheque')
    expect(byId('bcr-cheque-details')?.logic).toEqual({
      conditions: {
        operatorIdentifier: 'and',
        children: [{
          identifier: 'bcr-method',
          value: { operator: 'equals', value: chequeOption?.name, property_meta: { id: 'bcr-method', type: 'select' } },
        }],
      },
      actions: ['show-block', 'require-answer'],
    })
    expect(chequeOption?.name).toBe("צ'ק")
  })

  it('keeps the guide and the internal note off the receipt, and the brackets the page tells you to fill', () => {
    expect(fields.filter(field => field.pdf_display_mode === 'web_only').map(field => field.id))
      .toEqual(['bcr-guide', 'bcr-internal-note'])
    expect(byId('bcr-issuer')?.content).toContain('[רחוב, מספר בית ועיר]')
    expect(byId('bcr-privacy-notice')?.content).toContain('[טלפון או מייל של הוועד]')
    for (const bracket of ['"[רחוב, מספר בית ועיר]"', '"[טלפון או מייל של הוועד]"']) {
      expect(template.description).toContain(bracket)
    }
    // Closing texts show when nobody is checking the form, so they carry no brackets to forget.
    for (const text of [structure.closed_text, structure.max_submissions_reached_text]) {
      expect(text).toBeTruthy()
      expect(text).not.toContain('[')
    }
  })

  it('names the receipt on the thank-you page and promises no delivery the form does not make', () => {
    for (const id of ['bcr-receipt-number', 'bcr-amount', 'bcr-payer-name', 'bcr-apartment']) {
      expect(structure.submitted_text).toContain(`mention-field-id="${id}"`)
    }
    expect(structure.submitted_text).toContain('"הורדת התגובה כ-PDF"')
    expect(structure.submitted_text).not.toMatch(/נשלחה|נשלח אל|במייל|בווטסאפ/)
  })

  it('states what the template does not do instead of selling it', () => {
    expect(faq('האם זו חשבונית מס או קבלה של עוסק?').startsWith('לא.')).toBe(true)
    for (const limit of [
      'הטופס לא שולח את הקבלה לדייר בעצמו',
      'הסיכום מראה כמה שולם, לא כמה עוד חייבים',
      'זמין במסלול Lite ומעלה',
    ]) {
      expect(template.description).toContain(limit)
    }
    expect(faq('התבנית חינמית?')).toContain('מספור אוטומטי דורש מסלול Lite ומעלה')
    const prose = [template.description, template.short_description, template.seo_description, JSON.stringify(template.questions)].join(' ')
    expect(prose).not.toMatch(/מוכרת למס|אסמכתא לכל דבר|חשבונית מס כדין|תזכורת אוטומטית|נשלחת לדייר אוטומטית/)
  })

  it('describes monthly dues, numbering, copies and totals in the product\'s own words and plans', () => {
    const label = (key: string) => key.split('.').reduce<any>((node, part) => node?.[part], he)
    // Each label the page quotes, as the product shows it.
    for (const key of [
      'forms.show.nav.batch_fill', 'forms.show.nav.submissions', 'forms.show.nav.summary',
      'batch_fill.toolbar.no_response_since', 'batch_fill.shared.title', 'batch_fill.bar.check_and_create',
      'batch_fill.strip.download_zip', 'editor.field_options.group_advanced',
      'editor.field_options.generates_auto_increment_id', 'editor.field_options.auto_number.next_label',
      'editor.field_options.auto_number.save', 'editor.field_options.auto_number.digits_label',
      'editor.field_options.auto_number.new_series', 'editor.field_options.pdf_display.title',
      'editor.field_options.pdf_display.mode_web_only', 'editor.field_panel.submission_copy.title',
      'forms.stats.summary.sum', 'forms.stats.summary.breakdown_label', 'forms.stats.summary.breakdown_month',
    ]) {
      expect(typeof label(key), key).toBe('string')
      expect(template.description, key).toContain(`"${label(key)}"`)
    }
    // An automatic receipt number hides its field, and still prints on the receipt by
    // itself; "רק בטופס" is what keeps it off. Pinned to the PDF model, not just the words.
    expect(template.description).toContain('והמספר מודפס בקבלה מעצמו, בלי הגדרה נוספת')
    expect(faq('איך ממספרים קבלות של ועד בית?')).toContain('המספר מודפס בקבלה מעצמו')
    expect(JSON.stringify([template.description, template.questions])).not.toContain('רק ב-PDF')
    const printedIds = (pdfDisplayMode?: string) => {
      const form = structuredClone(structure)
      const field = form.properties.find((candidate: { id: string }) => candidate.id === 'bcr-receipt-number')
      // As turning on "מספר רץ אוטומטי" leaves it (FieldOptions sets `hidden`).
      Object.assign(field, { generates_auto_increment_id: true, hidden: true }, pdfDisplayMode ? { pdf_display_mode: pdfDisplayMode } : {})
      const doc = buildPdfDocument(form, {
        submission: { id: 31010, data: { 'bcr-receipt-number': 'QA-001044' } },
        includeHiddenFields: form.pdf_settings?.include_hidden_fields === true,
        isRtl: true,
      })
      return doc.pages.flat().map((block: { id: string }) => block.id)
    }
    expect(structure.pdf_settings?.include_hidden_fields).toBe(false)
    expect(printedIds()).toContain('bcr-receipt-number')
    expect(printedIds('web_only')).not.toContain('bcr-receipt-number')
    for (const path of ['/help/batch-fill-from-a-list', '/help/continue-receipt-numbering', '/help/summary-totals-and-breakdown']) {
      expect(template.description).toContain(`href="${path}"`)
    }
    // Batch fill (sold on bulk send's plan feature), automatic numbering and the
    // email copy start at Lite; the summary is free.
    const { tiers } = FALLBACK_PLAN_MATRIX
    for (const feature of ['bulk_send', 'generated_ids', 'email_advanced_recipients']) {
      expect(tiers.free.features[feature], feature).toBe(false)
      expect(tiers.lite.features[feature], feature).toBe(true)
    }
    expect(tiers.free.features.response_summary).toBe(true)
    expect(template.description).toContain('מילוי מרוכז זמין במסלול Lite ומעלה, לא בתקופת הניסיון')
    expect(template.description).toContain('הסיכום זמין בכל המסלולים, כולל החינמי')
    expect(faq('אפשר להפיק קבלות על דמי ועד לכל הדיירים בבת אחת?').startsWith('כן, במסלול Lite ומעלה.')).toBe(true)
    expect(faq('אפשר לשלוח לדייר את הקבלה במייל?')).toContain('"שליחת עותק מהטופס"')
    // The breakdown shows ten groups; a building with more apartments sums per apartment in the export.
    expect(template.description).toContain('עד 10 הקבוצות הגדולות')
  })

  it('keeps the selected template through the existing auth intent', () => {
    const intention = buildAuthIntention(`/register?template=${SLUG}`)
    const selection = parseAuthIntention(intention)
    expect(selection.template).toBe(SLUG)
    // post-auth-destination.js has no JSDoc, so strict tsc infers `template?: null` from its defaults.
    const resolveDestination = resolvePostAuthDestination as unknown as (selection: object) => unknown
    expect(resolveDestination(selection)).toEqual({
      name: 'forms-create', query: { template: SLUG },
    })
    expect(resolveDestination({ ...selection, isNewUser: true })).toEqual({
      name: 'forms-create', query: { template: SLUG },
    })
  })
})

describe('building committee receipt document-model specimens (not delivered PDFs)', () => {
  it('prints two independent receipts, the cheque details only on the cheque receipt and nothing web-only', () => {
    const specimens = [
      {
        id: 31001,
        values: {
          'bcr-receipt-number': 'TEST-142',
          'bcr-payment-date': '2027-01-05',
          'bcr-payer-name': 'משלמת בדיקה א',
          'bcr-apartment': '7',
          'bcr-payment-kind': 'דמי ועד שוטפים',
          'bcr-covers': 'ינואר עד מרץ לבדיקה',
          'bcr-amount': 450,
          'bcr-method': "צ'ק",
          'bcr-cheque-details': 'צ׳ק בדיקה 1001, פירעון לבדיקה',
          'bcr-received-by': 'גזברית בדיקה א',
          'bcr-internal-note': 'הערה פנימית לבדיקה א',
        },
      },
      {
        id: 31002,
        values: {
          'bcr-receipt-number': 'TEST-143',
          'bcr-payment-date': '2027-01-06',
          'bcr-payer-name': 'משלם בדיקה ב',
          'bcr-apartment': '12',
          'bcr-payment-kind': 'גבייה מיוחדת',
          'bcr-covers': 'שיפוץ לבדיקה',
          'bcr-amount': 900,
          'bcr-method': 'מזומן',
          'bcr-received-by': 'גזבר בדיקה ב',
        },
      },
    ]

    const outputs = specimens.map((specimen) => {
      const form = structuredClone(structure)
      const before = JSON.stringify(form)
      // As usePdfExport's exportSubmission and the server renderer read it.
      const doc = buildPdfDocument(form, {
        submission: { id: specimen.id, data: specimen.values },
        includeHiddenFields: form.pdf_settings?.include_hidden_fields === true,
        isRtl: true,
      })
      const blocks = doc.pages.flat()
      const html = buildPdfHtml(doc, { t: (key: string) => key })
      const body = html.slice(html.indexOf('<body>'), html.indexOf('<script>'))

      expect(doc.isRtl).toBe(true)
      // design D13: the PDF prints the form's title over every receipt, so no block repeats it.
      const printedTitle = body.match(/class="pdf-page__title">(.*?)<\/p>/)?.[1]?.replace(/<[^>]+>/g, '')
      expect(printedTitle).toBe('קבלה על תשלום לוועד הבית')
      expect(doc.submissionId).toBe(specimen.id)
      expect(doc.signatureEvidence).toBeNull()
      const ids = blocks.map((block: { id: string }) => block.id)
      expect(ids).not.toContain('bcr-guide')
      expect(ids).not.toContain('bcr-internal-note')
      expect(ids).toContain('bcr-issuer')
      expect(ids).toContain('bcr-privacy-notice')
      for (const id of ['bcr-receipt-number', 'bcr-payer-name', 'bcr-apartment', 'bcr-covers', 'bcr-received-by']) {
        const value = specimen.values[id as keyof typeof specimen.values]
        expect(blocks.find((block: { id: string }) => block.id === id)?.answer, id).toBe(value)
        expect(body, id).toContain(String(value))
      }
      expect(body).toContain(String(specimen.values['bcr-amount']))
      expect(body).not.toContain('הערה פנימית לבדיקה')
      expect(JSON.stringify(form)).toBe(before)
      return { body, blocks }
    })

    const [cheque, cash] = outputs
    expect(cheque.blocks.find((block: { id: string }) => block.id === 'bcr-cheque-details')?.answer)
      .toBe(specimens[0].values['bcr-cheque-details'])
    expect(cheque.body).toContain(specimens[0].values['bcr-cheque-details'])
    expect(cash.blocks.some((block: { id: string }) => block.id === 'bcr-cheque-details')).toBe(false)
    for (const value of ['TEST-142', 'משלמת בדיקה א', 'גזברית בדיקה א', 'ינואר עד מרץ לבדיקה']) {
      expect(cash.body).not.toContain(value)
    }
    for (const value of ['TEST-143', 'משלם בדיקה ב', 'גזבר בדיקה ב', 'שיפוץ לבדיקה']) {
      expect(cheque.body).not.toContain(value)
    }
  })

  it('drops cheque details typed before the method changed to cash, from the stored response and the receipt', () => {
    // The treasurer chose צ'ק, typed the details, then switched to מזומן; the browser still sends what was typed.
    const cash = {
      'bcr-receipt-number': 'TEST-144',
      'bcr-payment-date': '2027-01-07',
      'bcr-payer-name': 'משלמת בדיקה ג',
      'bcr-apartment': '3',
      'bcr-payment-kind': 'דמי ועד שוטפים',
      'bcr-covers': 'אפריל לבדיקה',
      'bcr-amount': 150,
      'bcr-method': 'מזומן',
      'bcr-cheque-details': 'צ׳ק בדיקה 1003, נשאר מהבחירה הקודמת',
      'bcr-received-by': 'גזברית בדיקה ג',
    }
    const { 'bcr-cheque-details': leftover, ...visible } = cash
    const byOptionId = { ...cash, 'bcr-method': 'bcr-method-cash' }
    const cheque = { ...cash, 'bcr-method': "צ'ק" }

    // The stored response and the thank-you page keep only the answers the rules left visible
    // (the server's LogicHiddenAnswers; the shared parity fixture keeps this client mirror in step with it).
    expect([...logicHiddenFieldIds(fields, cash)]).toEqual(['bcr-cheque-details'])
    expect(visibleSubmittedAnswers(fields, cash)).toEqual(visible)
    expect(visibleSubmittedAnswers(fields, byOptionId)).toEqual({ ...visible, 'bcr-method': 'bcr-method-cash' })
    expect(visibleSubmittedAnswers(fields, cheque)).toBe(cheque)

    // An owner's edit is stored as entered, so the receipt itself has to evaluate the rule on what is stored.
    const receipt = (data: Record<string, unknown>) => {
      const form = structuredClone(structure)
      const doc = buildPdfDocument(form, {
        submission: { id: 31003, data },
        includeHiddenFields: form.pdf_settings?.include_hidden_fields === true,
        isRtl: true,
      })
      const html = buildPdfHtml(doc, { t: (key: string) => key })
      return {
        ids: doc.pages.flat().map((block: { id: string }) => block.id),
        body: html.slice(html.indexOf('<body>'), html.indexOf('<script>')),
      }
    }
    for (const data of [cash, byOptionId]) {
      const edited = receipt(data)
      expect(edited.ids).not.toContain('bcr-cheque-details')
      expect(edited.body).not.toContain(leftover)
      expect(edited.body).toContain('TEST-144')
    }
    const printed = receipt(cheque)
    expect(printed.ids).toContain('bcr-cheque-details')
    expect(printed.body).toContain(leftover)
  })
})
