import { describe, expect, it } from 'vitest'
import content from '~/data/templates/content/firearms-health-declaration-form-template.json'
import { isFormyOwned } from '~/lib/templates/formy-owned.js'
import { templateContentFileError } from '~/lib/templates/template-content-files.mjs'
import { TEMPLATE_FIELD_OVERRIDES } from '~/lib/templates/template-page-override.js'
import { validateTemplatePageOverride } from '~/lib/templates/template-page-validation.js'

const SLUG = 'firearms-health-declaration-form-template'
const template = content.template
const structure = template.structure
const fields = structure.properties
const byId = id => fields.find(field => field.id === id)

// The Formy-original form (revamped 2026-10-14): a range's pre-training form, in the order the trainee
// meets it. It collects no health data. The official declaration is the licensing division's PDF, signed
// by a doctor; this form only makes sure the right documents reach the range on the day.
const FIELDS = [
  ['fhd-intro', 'nf-text'],
  ['fhd-full-name', 'text'],
  ['fhd-id-number', 'text'],
  ['fhd-mobile', 'phone_number'],
  ['fhd-email', 'email'],
  ['fhd-training-type', 'select'],
  ['fhd-training-date', 'date'],
  ['fhd-licence-number', 'text'],
  ['fhd-security-company', 'text'],
  ['fhd-declaration-status', 'select'],
  ['fhd-docs-initial', 'nf-text'],
  ['fhd-docs-refresher', 'nf-text'],
  ['fhd-docs-renewal', 'nf-text'],
  ['fhd-docs-guard', 'nf-text'],
  ['fhd-documents-commitment', 'checkbox'],
  ['fhd-accessibility', 'text'],
  ['fhd-fitness-commitment', 'checkbox'],
  ['fhd-truth', 'checkbox'],
  ['fhd-privacy-notice', 'nf-text'],
  ['fhd-marketing-consent', 'checkbox'],
]

const INITIAL = 'הכשרה ראשונה לרישיון חדש (רגילה או מקוצרת)'
const YEAR_TWO = 'רענון בשנה השנייה של רישיון פרטי'
const RENEWAL = 'רענון לחידוש רישיון פרטי'
const GUARDS = 'רענון למאבטחים'

const typeIs = value => ({
  identifier: 'fhd-training-type',
  value: { operator: 'equals', value, property_meta: { id: 'fhd-training-type', type: 'select' } },
})
const onlyWhen = (value, actions) => ({
  conditions: { operatorIdentifier: 'and', children: [typeIs(value)] },
  actions,
})

describe('firearms health declaration template', () => {
  it('is a valid Formy-owned content file', () => {
    expect(templateContentFileError(content, SLUG)).toBeNull()
    expect(isFormyOwned(content)).toBe(true)
    expect(content).toMatchObject({ schema: 1, origin: 'formy', replaced: 'formy_db' })
    expect(template.slug).toBe(SLUG)
    // The page's links to the official declaration render from these two template fields.
    expect(template.download_url).toBe('https://www.gov.il/BlobFolder/service/issue_firearms_license_to_a_private_individual/he/services_health-declaration-2021.pdf')
    expect(template.download_label).toContain('gov.il')
  })

  it('holds its page copy to the rules a page override file must pass', () => {
    // The description and FAQ answers render through v-html under the page's only <h1>, and no shared
    // guard runs the override rules on a content file, so this test does.
    const copy = Object.fromEntries(TEMPLATE_FIELD_OVERRIDES.filter(key => key in template).map(key => [key, template[key]]))
    expect(Object.keys(copy)).toEqual(expect.arrayContaining(['seo_title', 'seo_description', 'h1', 'description', 'questions']))
    expect(validateTemplatePageOverride({ schema: 1, slug: SLUG, ...copy }, { slug: SLUG }).errors).toEqual([])
  })

  it('keeps every field id and type, with nothing extra', () => {
    expect(fields.map(field => [field.id, field.type])).toEqual(FIELDS)
    expect(fields.every(field => typeof field.name === 'string' && field.name.length > 0)).toBe(true)
    // Option ids carry their field's id; logic compares option names, so the ids are free to say what they are.
    expect(byId('fhd-training-type').select.options.map(option => option.id)).toEqual([
      'fhd-training-type-initial',
      'fhd-training-type-refresher',
      'fhd-training-type-renewal',
      'fhd-training-type-guard',
    ])
    expect(byId('fhd-declaration-status').select.options.map(option => option.id)).toEqual([
      'fhd-declaration-status-copy',
      'fhd-declaration-status-officer',
    ])
    // No signature: the doctor signs the division's own PDF, which no form can replace.
    expect(fields.some(field => ['signature', 'files', 'payment'].includes(field.type))).toBe(false)
  })

  it('pins the settings a shared desk tablet depends on', () => {
    expect(structure).toMatchObject({
      language: 'he',
      layout_rtl: true,
      // Each document list and its commitment have to be read on one screen.
      presentation_style: 'classic',
      // initForm defaults auto_save to true; a draft would show the next trainee the last one's ID number.
      auto_save: false,
      enable_partial_submissions: false,
      // The thank-you screen would offer the previous trainee's declaration for editing.
      editable_submissions: false,
      can_be_indexed: false,
      // One trainee per declaration; the next one starts with the re-fill button.
      re_fillable: true,
      re_fill_button_text: 'מילוי הצהרה נוספת',
      submit_button_text: 'שליחת ההצהרה',
      max_submissions_count: null,
      use_captcha: false,
      redirect_url: null,
      uppercase_labels: false,
    })
    // Left to the owner on purpose (design.md §2.1): "שאלון מוגן" is gated from Basic, a retention window
    // would also delete the marketing-consent evidence, and the thank-you PDF is off unless enabled.
    for (const key of ['privacy_preset', 'pdf_settings', 'closes_at', 'password']) {
      expect(structure, key).not.toHaveProperty(key)
    }
    expect(Object.keys(structure).filter(key => key.startsWith('submission_retention'))).toEqual([])
  })

  it('asks who is training and when, and nothing medical', () => {
    expect(fields.filter(field => field.required).map(field => field.id)).toEqual([
      'fhd-full-name',
      'fhd-id-number',
      'fhd-mobile',
      'fhd-training-type',
      'fhd-training-date',
      'fhd-fitness-commitment',
      'fhd-truth',
    ])
    expect(byId('fhd-email').required).toBe(false)
    expect(byId('fhd-id-number')).toMatchObject({ max_char_limit: 9 })
    expect(byId('fhd-training-date')).toMatchObject({ disable_past_dates: true })
    // Four one-tap choices (FlatSelectInput), in the order a range sees them.
    expect(byId('fhd-training-type')).toMatchObject({ without_dropdown: true })
    expect(byId('fhd-training-type').select.options.map(option => option.name)).toEqual([INITIAL, YEAR_TWO, RENEWAL, GUARDS])
    // Health data is special-category data; the doctor, the licensing officer and the MoH judge fitness.
    expect(byId('fhd-intro').content).toContain('אין לכתוב כאן מידע רפואי')
    expect(byId('fhd-accessibility')).toMatchObject({ multi_lines: true, required: false })
    expect(byId('fhd-accessibility').help).toContain('אין צורך לפרט מצב רפואי')
  })

  it('reads every condition off the training type, which is always shown and required', () => {
    // Logic-hidden answers are not cleared on submit, so a condition on a conditional field could act on a
    // stale value. The training type is never hidden.
    expect(byId('fhd-training-type')).toMatchObject({ required: true })
    expect(byId('fhd-training-type').hidden).toBeFalsy()
    expect(byId('fhd-training-type').logic).toBeFalsy()
    const options = byId('fhd-training-type').select.options.map(option => option.name)
    const conditional = fields.filter(field => field.logic)
    expect(conditional.length).toBeGreaterThan(0)
    for (const field of conditional) {
      for (const child of field.logic.conditions.children) {
        expect(child.identifier, field.id).toBe('fhd-training-type')
        if (child.value.operator === 'equals') {
          expect(options, field.id).toContain(child.value.value)
        }
      }
    }
  })

  it('shows each training type its own fields and document list', () => {
    expect(byId('fhd-licence-number').logic).toEqual({
      conditions: { operatorIdentifier: 'or', children: [typeIs(YEAR_TWO), typeIs(RENEWAL), typeIs(GUARDS)] },
      actions: ['show-block', 'require-answer'],
    })
    expect(byId('fhd-security-company').logic).toEqual(onlyWhen(GUARDS, ['show-block']))
    expect(byId('fhd-declaration-status').logic).toEqual(onlyWhen(INITIAL, ['show-block', 'require-answer']))
    expect(byId('fhd-docs-initial').logic).toEqual(onlyWhen(INITIAL, ['show-block']))
    expect(byId('fhd-docs-refresher').logic).toEqual(onlyWhen(YEAR_TWO, ['show-block']))
    expect(byId('fhd-docs-renewal').logic).toEqual(onlyWhen(RENEWAL, ['show-block']))
    expect(byId('fhd-docs-guard').logic).toEqual(onlyWhen(GUARDS, ['show-block']))
    // is_not_empty needs `value: true`; the API rejects a null value with a 422.
    expect(byId('fhd-documents-commitment').logic).toEqual({
      conditions: {
        operatorIdentifier: 'and',
        children: [{
          identifier: 'fhd-training-type',
          value: { operator: 'is_not_empty', value: true, property_meta: { id: 'fhd-training-type', type: 'select' } },
        }],
      },
      actions: ['show-block', 'require-answer'],
    })
    for (const id of [
      'fhd-licence-number',
      'fhd-security-company',
      'fhd-declaration-status',
      'fhd-docs-initial',
      'fhd-docs-refresher',
      'fhd-docs-renewal',
      'fhd-docs-guard',
      'fhd-documents-commitment',
    ]) {
      expect(byId(id).hidden, id).toBe(true)
      expect(byId(id).required, id).toBeFalsy()
    }
    // There is no "not signed yet" option: initial training follows the conditional approval, which
    // already needed the signed declaration.
    expect(byId('fhd-declaration-status').select.options).toHaveLength(2)
  })

  it('leaves the range\'s details to the owner, as brackets in the form', () => {
    // The public form keeps its title in a screen-reader-only h1, so the visible name is this heading.
    expect(byId('fhd-intro').content).toMatch(/^<h2>[^<]*\[שם המטווח\][^<]*<\/h2>/)
    const notice = byId('fhd-privacy-notice').content
    for (const bracket of ['[שם המטווח]', '[טלפון או אימייל של המטווח]']) {
      expect(notice).toContain(bracket)
    }
    // Communications Law s.30A: a separate, unticked consent that names the sender, after the notice.
    const consent = byId('fhd-marketing-consent')
    expect(consent.name).toContain('[שם המטווח]')
    expect(consent.required).toBe(false)
    expect(consent).not.toHaveProperty('prefill')
    const ids = fields.map(field => field.id)
    expect(ids.indexOf('fhd-privacy-notice')).toBeLessThan(ids.indexOf('fhd-marketing-consent'))
  })

  it('says only what Formy does after a declaration, and how to see the list again', () => {
    // The thank-you shows the moment the trainee submits: nothing has been checked, approved or sent yet.
    expect(structure.submitted_text).toContain('ההצהרה לפני ההכשרה התקבלה')
    expect(structure.submitted_text).not.toMatch(/PDF|מייל|נשלח|חתימ|אושר|אישור/)
    // The document list is logic-revealed, so it leaves the screen on submit, and Free sends the trainee no
    // copy. The form says so before sending, and the thank-you says where the list is.
    expect(byId('fhd-documents-commitment').help).toContain('כדאי לצלם אותה')
    expect(structure.submitted_text).toContain('המסמכים שהופיעו ברשימה לסוג ההכשרה שבחרתם')
    expect(structure.submitted_text).toContain('כדי לראות את הרשימה שוב, פתחו את הטופס ובחרו את סוג ההכשרה')
    // These texts show when nobody is watching the form, so they carry no brackets to forget.
    for (const text of [structure.submitted_text, structure.closed_text, structure.max_submissions_reached_text]) {
      expect(text).toBeTruthy()
      expect(text).not.toContain('[')
    }
  })

  it('tells the trainee where each detail goes', () => {
    // Training regs reg. 4(ו): the range's register holds these details and is open to a licensing officer
    // only; 4(ז): they are entered in the authority's training system. Privacy Protection Law s.11.
    const notice = byId('fhd-privacy-notice').content
    for (const fact of [
      'השם, מספר הזהות, מספר הרישיון, סוג ההכשרה, מועדה ותוצאותיה',
      'שפתוח לעיון פקיד רישוי בלבד',
      'מוזנים במערכת ההכשרות של הרשות המוסמכת',
    ]) {
      expect(notice, fact).toContain(fact)
    }
    // The page describes the same notice, so the two cannot drift apart.
    expect(template.description).toContain('שפתוח לעיון פקיד רישוי בלבד')
    expect(template.description).toContain('השם, מספר הזהות, מספר הרישיון, סוג ההכשרה, מועדה ותוצאותיה')
    // The optional email says what it is for: marketing needs the separate s.30A consent.
    expect(byId('fhd-email').help).toContain('רק אם תסמנו את ההסכמה בסוף הטופס')
  })

  it('never presents itself as the official declaration or a way to sign it', () => {
    // The legacy page sold a digital, doctor-signed declaration and a signed PDF to attach to the
    // application. The scan covers the whole template, so the claim cannot come back through any field.
    const everything = JSON.stringify(template)
    for (const claim of [
      'סל הבריאות',
      'חותמים דיגיטלית',
      'חתימה דיגיטלית',
      'PDF חתום',
      'למילוי ולחתימת רופא',
      'firearms-hd-',
    ]) {
      expect(everything, claim).not.toContain(claim)
    }
    for (const limit of [
      'זו לא הצהרת הבריאות הרשמית ולא גרסה דיגיטלית שלה',
      'מספר הזהות והרישיון לא נבדקים בטופס',
      'התבנית לא שולחת תזכורות אוטומטיות',
    ]) {
      expect(template.description, limit).toContain(limit)
    }
    const free = template.questions.find(question => question.question.includes('בחינם'))
    expect(free.answer).toContain('"שאלון מוגן" זמין במסלול Basic ומעלה')
  })
})
