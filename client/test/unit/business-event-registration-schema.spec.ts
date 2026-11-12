import { describe, expect, it } from 'vitest'
import content from '~/data/templates/content/business-event-registration-form-template.json'
import { isFormyOwned } from '~/lib/templates/formy-owned.js'
import { templateContentFileError } from '~/lib/templates/template-content-files.mjs'
import { TEMPLATE_FIELD_OVERRIDES } from '~/lib/templates/template-page-override.js'
import { validateTemplatePageOverride } from '~/lib/templates/template-page-validation.js'

const SLUG = 'business-event-registration-form-template'
const template = content.template
const structure = template.structure
const fields = structure.properties
const byId = id => fields.find(field => field.id === id)

// The Formy-original form (revamped 2026-10-14), in the order the attendee meets it. The car-plate
// logic keys on these ids, and the page, its FAQ and the template video describe these fields, so
// changing one should be a deliberate edit.
const FIELDS = [
  ['ber-event-details', 'nf-text'],
  ['ber-full-name', 'text'],
  ['ber-email', 'email'],
  ['ber-mobile-phone', 'phone_number'],
  ['ber-organization', 'text'],
  ['ber-job-title', 'text'],
  ['ber-dietary', 'select'],
  ['ber-accessibility', 'text'],
  ['ber-parking', 'checkbox'],
  ['ber-car-plate', 'text'],
  ['ber-notes', 'text'],
  ['ber-privacy-notice', 'nf-text'],
  ['ber-marketing-consent', 'checkbox'],
]

describe('business event registration template', () => {
  it('is a valid Formy-owned content file', () => {
    expect(templateContentFileError(content, SLUG)).toBeNull()
    expect(isFormyOwned(content)).toBe(true)
    expect(content).toMatchObject({ schema: 1, origin: 'formy', replaced: 'upstream_proxy' })
    expect(template.slug).toBe(SLUG)
  })

  it('holds its page copy to the rules a page override file must pass', () => {
    // The page shows these fields in the slots an override fills, the description and FAQ answers through
    // v-html under the page's only <h1>. No shared guard runs these rules on a content file, so this
    // test does: no <h1> or scripts in the HTML, plain-text headings, and the title and meta budgets.
    const copy = Object.fromEntries(TEMPLATE_FIELD_OVERRIDES.filter(key => key in template).map(key => [key, template[key]]))
    expect(Object.keys(copy)).toEqual(expect.arrayContaining(['seo_title', 'seo_description', 'h1', 'description', 'questions']))
    expect(validateTemplatePageOverride({ schema: 1, slug: SLUG, ...copy }, { slug: SLUG }).errors).toEqual([])
  })

  it('keeps every field id and type, with nothing extra', () => {
    expect(fields.map(field => [field.id, field.type])).toEqual(FIELDS)
    expect(fields.every(field => typeof field.name === 'string' && field.name.length > 0)).toBe(true)
    expect(fields.some(field => ['signature', 'files', 'payment'].includes(field.type))).toBe(false)
  })

  it('pins the settings a shared registration desk depends on', () => {
    expect(structure).toMatchObject({
      language: 'he',
      layout_rtl: true,
      // The event details sit on top and the privacy notice comes before the consent box: one page.
      presentation_style: 'classic',
      // initForm defaults auto_save to true; a saved draft would greet the next person at the same device.
      auto_save: false,
      // Partial submissions also keep unsent answers in the browser (usePendingSubmission stores them when
      // either setting is on), so the template pins it off rather than leaning on the column default.
      enable_partial_submissions: false,
      // One participant per registration; colleagues register with the re-fill button.
      re_fillable: true,
      re_fill_button_text: 'הרשמה נוספת',
      // Test submissions count toward a limit, so the organiser sets it once testing is done.
      max_submissions_count: null,
    })
  })

  it('requires only name, email and diet', () => {
    // Name and email identify the registration. Diet is required because a blank is ambiguous for the
    // caterer, and "ללא העדפה מיוחדת" comes first so it costs one tap.
    expect(fields.filter(field => field.required).map(field => field.id))
      .toEqual(['ber-full-name', 'ber-email', 'ber-dietary'])
    expect(byId('ber-dietary').select.options[0].name).toBe('ללא העדפה מיוחדת')
    // All six options on screen as one-tap choices (FlatSelectInput, role="radiogroup"), not a dropdown.
    expect(byId('ber-dietary').without_dropdown).toBe(true)
    expect(byId('ber-dietary').select.options).toHaveLength(6)
    // Optional by decision (design.md §3, review r1 item 3): the phone is only for an urgent day-of
    // update, and its help says so; freelancers, students and job-seekers attend business events too,
    // so a required organisation would fill the badge list with "אין". An organiser who prints badges
    // makes it required in the editor.
    for (const id of ['ber-mobile-phone', 'ber-organization', 'ber-job-title']) {
      expect(byId(id).required, id).toBe(false)
      expect(byId(id).hidden, id).toBeFalsy()
    }
  })

  it('asks for the car plate only from attendees who need parking, and then requires it', () => {
    expect(byId('ber-car-plate')).toMatchObject({ hidden: true, required: false })
    expect(byId('ber-car-plate').logic).toEqual({
      conditions: {
        operatorIdentifier: 'and',
        children: [{
          identifier: 'ber-parking',
          value: { operator: 'is_checked', property_meta: { id: 'ber-parking', type: 'checkbox' } },
        }],
      },
      actions: ['show-block', 'require-answer'],
    })
  })

  it('gives accessibility needs room and puts the privacy notice before an optional consent', () => {
    expect(byId('ber-accessibility')).toMatchObject({ multi_lines: true, required: false })
    const ids = fields.map(field => field.id)
    expect(ids.indexOf('ber-privacy-notice')).toBeLessThan(ids.indexOf('ber-marketing-consent'))
    expect(byId('ber-marketing-consent').required).toBe(false)
    // Privacy law s.11: who receives the details and whom to ask, as brackets the organiser fills in.
    const notice = byId('ber-privacy-notice').content
    for (const bracket of ['[שם הארגון]', '[הנהלת המקום ולספק הכיבוד]', '[מייל או טלפון]']) {
      expect(notice).toContain(bracket)
    }
  })

  it('leaves the event details to the organiser, as brackets in the form', () => {
    const details = byId('ber-event-details')
    // The public renderer keeps the form title in a screen-reader-only h1, so the event's name the
    // attendee sees is this visible heading, which opens the form.
    expect(details.content).toMatch(/^<h2>[^<]*\[שם האירוע\][^<]*<\/h2>/)
    expect(details.content).toContain('[יום ותאריך]')
    expect(details.content).toContain('[שם המקום וכתובת מלאה]')
    // The confirmation names what the attendee registered for, as well as when and where.
    expect(structure.submitted_text).toContain('[שם האירוע]')
  })

  it('says only what Formy does after a registration', () => {
    // The thank-you shows after every submission, limit or not. An email copy to the attendee is a
    // Lite+ feature, and Formy issues no tickets, takes no payment here and reserves no seat. Nor is the
    // registration "approved": the message shows on submit, before the organiser has seen anything.
    expect(structure.submitted_text).not.toMatch(/מייל|כרטיס|תשלום|שמור|שריון|אושרה/)
    // Closing texts appear when nobody is checking the form, so they carry no brackets to forget.
    for (const text of [structure.closed_text, structure.max_submissions_reached_text]) {
      expect(text).toBeTruthy()
      expect(text).not.toContain('[')
    }
    // A full event tells earlier registrants their registration is kept, not that a seat is: Formy stores
    // registrations and has no seats to hold.
    expect(structure.max_submissions_reached_text).toContain('ההרשמה שלכם שמורה')
    expect(structure.max_submissions_reached_text).not.toMatch(/המקום שלכם|מקום שמור/)
    const tickets = template.questions.find(question => question.question.includes('כרטיס'))
    expect(tickets.answer.startsWith('לא דרך Formy.')).toBe(true)
  })

  it('does not promise a seat, tickets, payment, reminders or calendar sync anywhere on the page', () => {
    // The old form's spec pinned the same honesty. The upstream copy had sold capacity management that
    // the product never had, and a limit only closes the form; it holds no seats. The scan covers the
    // whole template, so a claim cannot come back through a field nobody thought to list.
    const everything = JSON.stringify(template)
    for (const claim of [
      'מקום שמור',
      'מקומכם שמור',
      'המקום שלכם',
      'שריון מקום',
      // Main's spec keeps these three upstream claims out of the old form,
      'לנהל תפוסה',
      'ולהיערך טוב יותר לתקשורת, ללוגיסטיקה ולתפוסה',
      'מיילי אישור ותזכורת אוטומטיים',
      // and these two are the journey's page checks: a confirmation email the template does not set up,
      // and the shared-device sentence review r2 removed (fix 1).
      'נשלח אליכם אימייל אישור',
      'לא משאיר את הפרטים שלו למי שבא אחריו',
    ]) {
      expect(everything, claim).not.toContain(claim)
    }
    // The limit counts registrations, and each registration is one participant.
    expect(template.description).toContain('ולכן המגבלה שווה למספר המקומות שיש לכם')
    for (const limit of [
      'Formy לא מנפיקה לנרשמים כרטיס או קוד QR',
      'בתבנית אין שדה תשלום, מפת מושבים או רשימת המתנה',
      'אין תזכורת אוטומטית לפני המועד',
      'האירוע לא נוסף אוטומטית ליומן של הנרשמים',
    ]) {
      expect(template.description, limit).toContain(limit)
    }
  })
})
