import { describe, expect, it, vi } from 'vitest'
import { getTemplatePageFallback, localizeTemplateForLocale } from '../support/template-content.js'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('~/api/templates', () => ({ templatesApi: api }))

const slug = 'photo-video-publication-consent-form-template'
const base = getTemplatePageFallback(slug)
const FIELD_COUNT = 60

const USE_IDS = [
  'consent-use-website',
  'consent-use-social-organic',
  'consent-use-paid-ads',
  'consent-use-print',
  'consent-use-portfolio',
  'consent-use-press-third-party',
  'consent-use-internal',
]

const fieldById = (fields, id) => fields.find(field => field.id === id)
const optionIds = field => field[field.type].options.map(option => option.id)

describe('photo and video publication consent', () => {
  it.each(['original', 'absent', 'reordered'])('keeps complete stable fields with %s source properties', (source) => {
    const properties = source === 'absent'
      ? undefined
      : source === 'reordered' ? [...base.structure.properties].reverse() : base.structure.properties
    const localized = localizeTemplateForLocale({
      ...base, structure: { ...base.structure, properties },
    }, 'he')
    const fields = localized.structure.properties
    const ids = fields.map(field => field.id)

    expect(fields).toHaveLength(FIELD_COUNT)
    expect(ids).toEqual(base.structure.properties.map(field => field.id))
    expect(new Set(ids).size).toBe(FIELD_COUNT)

    for (const field of fields) {
      expect(['text', 'email', 'select', 'date', 'files', 'multi_select', 'signature', 'checkbox', 'phone_number', 'nf-text'])
        .toContain(field.type)
      expect(typeof field.required).toBe('boolean')
      expect(field.hidden).not.toBe(true)
      expect(field.name).toMatch(/[\u0590-\u05ff]/)
      expect(field.id.startsWith('consent-')).toBe(true)
      if (field.type === 'select' || field.type === 'multi_select') {
        // The renderer reads options from the key that matches the field type.
        // A multi_select whose options sit under `select` renders an empty,
        // unusable list, so the key has to match exactly rather than either way.
        expect(Object.keys(field)).toContain(field.type)
        expect(field[field.type === 'select' ? 'multi_select' : 'select']).toBeUndefined()
        const options = field[field.type].options
        expect(options.length).toBeGreaterThanOrEqual(3)
        expect(new Set(options.map(option => option.id)).size).toBe(options.length)
        // Within a single field a repeated label would make the choice ambiguous.
        expect(new Set(options.map(option => option.name)).size).toBe(options.length)
        for (const option of options) expect(option.name).toMatch(/[\u0590-\u05ff]/)
      }
    }

    // The seven per-use questions deliberately share one answer vocabulary, so
    // the real journey must address them by field rather than by label alone.
    // Every other option label in the form stays globally unique.
    const others = fields.filter(field => !USE_IDS.includes(field.id))
    const otherLabels = others
      .filter(field => field.type === 'select' || field.type === 'multi_select')
      .flatMap(field => field[field.type].options.map(option => option.name))
    const repeated = [...new Set(otherLabels.filter((label, index) => otherLabels.indexOf(label) !== index))]
    expect(repeated).toEqual(['לא נכלל בבקשה'])

    // A consent record nobody can rely on later is worthless: who is asking,
    // about which media, for what purpose, for how long, and how to withdraw.
    for (const id of [
      'consent-record-reference',
      'consent-record-stage',
      'consent-record-date',
      'consent-organizer-name',
      'consent-organizer-email',
      'consent-project-name',
      'consent-project-description',
      'consent-participant-name',
      'consent-participant-adult-status',
      'consent-media-session-reference',
      'consent-media-description',
      'consent-media-kinds',
      'consent-purpose-category',
      'consent-purpose-details',
      'consent-name-publication',
      'consent-tagging',
      'consent-editing',
      'consent-duration-basis',
      'consent-participant-decision',
      'consent-withdrawal-contact',
      'consent-withdrawal-instructions',
      'consent-recording-acknowledgement',
      ...USE_IDS,
    ]) {
      expect(fieldById(fields, id).required).toBe(true)
    }

    // Each optional use is stated individually. There is no aggregate approval
    // field anywhere, which is precisely what lets someone allow the website
    // and refuse social media in the same record.
    expect(ids.filter(id => id.startsWith('consent-use-') && id !== 'consent-use-restrictions')).toEqual(USE_IDS)
    for (const id of USE_IDS) {
      const field = fieldById(fields, id)
      expect(field.type).toBe('select')
      // Not-requested first, approved last: nothing that reads as consent can
      // be the resting state, and there is no pre-selected value at all.
      expect(optionIds(field)).toEqual([
        'use-not-requested',
        'use-declined',
        'use-approved-limited',
        'use-approved',
      ])
      expect(field.value).toBeUndefined()
      expect(field.default_value).toBeUndefined()
    }
    for (const aggregate of ['consent-use-all', 'consent-all-uses', 'consent-blanket', 'consent-general-approval']) {
      expect(ids).not.toContain(aggregate)
    }

    // Declining is a recorded answer, not an abandoned form.
    const decision = fieldById(fields, 'consent-participant-decision')
    expect(optionIds(decision)).toEqual([
      'decision-not-presented',
      'decision-pending',
      'decision-declined-all',
      'decision-changes-requested',
      'decision-approved-partial',
      'decision-approved-all',
    ])

    // The only mandatory checkbox is a comprehension acknowledgement. If it ever
    // became a consent checkbox, a full refusal could not be saved at all.
    const checkboxes = fields.filter(field => field.type === 'checkbox')
    expect(checkboxes.map(field => field.id)).toEqual(['consent-recording-acknowledgement'])
    const acknowledgement = checkboxes[0]
    expect(acknowledgement.required).toBe(true)
    expect(acknowledgement.name).toBe('אני מאשר או מאשרת שהבנתי מה הרשומה הזו אינה')
    expect(acknowledgement.help).toContain('אינו הסכמה לפרסום')
    expect(acknowledgement.help).toContain('ניתן לשמור רשומה שבה כל השימושים נדחו')
    for (const forbidden of ['מסכים לפרסום', 'מאשר את הפרסום', 'הסכמה גורפת']) {
      expect(acknowledgement.name).not.toContain(forbidden)
    }

    // No blanket perpetual consent is offered anywhere, pre-checked or not.
    const duration = fieldById(fields, 'consent-duration-basis')
    expect(optionIds(duration)).toEqual([
      'duration-not-agreed',
      'duration-single-project',
      'duration-fixed-period',
      'duration-until-withdrawn',
    ])
    const durationLabels = duration.select.options.map(option => option.name).join(' ')
    expect(durationLabels).not.toContain('ללא הגבלת זמן')
    expect(durationLabels).not.toContain('לצמיתות')
    expect(fieldById(fields, 'consent-duration-end-date').required).toBe(false)

    // Name, tagging and editing are separate permissions from the image itself.
    expect(optionIds(fieldById(fields, 'consent-name-publication'))).toEqual([
      'name-not-requested',
      'name-none',
      'name-first-only',
      'name-role-only',
      'name-full',
    ])
    expect(optionIds(fieldById(fields, 'consent-tagging'))).toEqual([
      'tag-not-requested',
      'tag-declined',
      'tag-approved',
    ])
    expect(optionIds(fieldById(fields, 'consent-editing'))).toEqual([
      'edit-not-requested',
      'edit-declined',
      'edit-cosmetic-only',
      'edit-approved',
    ])

    // Withdrawal is a recorded request with an explicit contact and no promised
    // effect. Nothing in the form takes content down.
    expect(optionIds(fieldById(fields, 'consent-withdrawal-request-status'))).toEqual([
      'withdrawal-none',
      'withdrawal-full',
      'withdrawal-partial',
      'withdrawal-handled',
    ])
    expect(fieldById(fields, 'consent-withdrawal-instructions').help).toContain('אינה אוטומטית')
    expect(fieldById(fields, 'consent-withdrawal-instructions').help).toContain('עשוי להישאר זמין')
    expect(fieldById(fields, 'consent-withdrawal-response').help).toContain('אינו מוחק פוסטים')
    expect(fieldById(fields, 'consent-organizer-email').help).toContain('אינו שולח אליה הודעה אוטומטית')

    // Adults only, and the form never claims to have verified age or guardianship.
    const adult = fieldById(fields, 'consent-participant-adult-status')
    expect(optionIds(adult)).toEqual(['adult-not-stated', 'adult-confirmed', 'adult-under-18'])
    expect(adult.help).toContain('אינו מאמת גיל')
    expect(adult.help).toContain('אינו מתאים לתיעוד הסכמה של קטין')
    for (const guardianConcern of ['guardian', 'parent-', 'minor-', 'student-', 'class-']) {
      expect(ids.some(id => id.includes(guardianConcern))).toBe(false)
    }

    // Excluded by the ticket boundaries: no rights transfer, no takedown engine,
    // no promised withdrawal effect, no payment and no medical disclosure.
    for (const banned of ['copyright-transfer', 'rights-assignment', 'exclusive-license', 'takedown-execute', 'auto-remove', 'removal-guarantee', 'payment', 'invoice', 'medical', 'password']) {
      expect(ids.some(id => id.includes(banned))).toBe(false)
    }
    expect(fields.map(field => field.type)).not.toContain('password')

    // The neighbours own a school outing slip, a medical-records release and an
    // alumni content submission. None of them asks channel-specific permission.
    for (const foreignConcern of ['field-trip', 'destination', 'emergency-contact', 'swimming', 'provider-address', 'graduation-year', 'story-']) {
      expect(ids.some(id => id.includes(foreignConcern))).toBe(false)
    }

    // Purpose, channels and duration are all visible on the record itself.
    for (const id of ['consent-purpose-details', 'consent-media-description', 'consent-use-restrictions', 'consent-decision-notes']) {
      expect(fieldById(fields, id)).toBeDefined()
    }

    // The success screen denies every claim the ticket rules out and states
    // plainly that a refusal was saved.
    const submitted = localized.structure.submitted_text
    expect(submitted).toContain('סירוב לפרסום נשמר כתשובה מלאה ותקפה')
    expect(submitted).toContain('אינה מעבירה זכויות יוצרים')
    expect(submitted).toContain('אינה מסירה תוכן שכבר פורסם')
    expect(submitted).toContain('אינה מבטיחה שבקשת ביטול תועיל')
    expect(submitted).toContain('אינה מאמתת גיל או אפוטרופסות')
    expect(submitted).toContain('עורך דין בישראל')
    expect(submitted).not.toMatch(/ההסכמה ניתנה|הזכויות הועברו|התמונות הוסרו|הפרסום אושר סופית/)
    expect(localized.structure.description).toContain('אינו מעביר זכויות יוצרים')

    // The declared limits stay on the page rather than only in the success text.
    expect(localized.description).toContain('אינו מעביר זכויות יוצרים')
    expect(localized.description).toContain('אינו מסיר תוכן שכבר פורסם')
    expect(localized.description).toContain('אינו מבטיח שביטול יועיל')
    expect(localized.description).toContain('אינו מאמת גיל ואינו מאמת אפוטרופסות')
    expect(localized.description).toContain('עורך דין בישראל')
    const promiseScope = [localized.description, localized.short_description, localized.structure.submitted_text].join(' ')
    expect(promiseScope).not.toMatch(/(?<!אינו |אינה |ואינו |ואינה |אין בו |אין )מבטיח|מובטח|אכיף משפטית|מאושר משפטית/)
    // The FAQ may quote the claim in its question, but must deny it in the answer.
    for (const marker of ['הטופס מעביר לנו את זכויות היוצרים', 'התמונות יורדו']) {
      const entry = localized.questions.find(question => question.question.includes(marker))
      expect(entry).toBeDefined()
      expect(entry.answer).toMatch(/^לא/)
    }

    // Plan-gated capabilities are labelled where they are offered, using the
    // limits that api/config/plans.php actually enforces on Free.
    expect(fieldById(fields, 'consent-media-attachment').help).toContain('אינה זמינה במסלול Free')
    expect(fieldById(fields, 'consent-participant-signature').help).toContain('5 רשומות חתומות בחודש קלנדרי')
    expect(fieldById(fields, 'consent-participant-signature').help).toContain('אינה אימות זהות מוסמך')
    expect(fieldById(fields, 'consent-participant-signature').help).toContain('רשומת סירוב אינה דורשת חתימה')
    // Free also caps fields per form, so the copy must not promise the whole
    // template fits on Free just because no required field is plan-gated. The
    // cap counts every field but the nf-* blocks (PlanPolicy::fieldCount).
    const planFields = fields.filter(field => !field.type.startsWith('nf-')).length
    expect(localized.description).toContain('אף שדה חובה בטופס אינו תלוי ביכולת בתשלום')
    expect(localized.description).toContain(`מסלול Free מוגבל ל-${FALLBACK_PLAN_MATRIX.tiers.free.limits.fields_per_form} שדות בטופס`)
    expect(localized.description).toContain(`עם ${planFields} השדות שבה, דורשת מסלול Lite ומעלה`)

    // SEO copy stays truthful and inside the audited desktop SERP budget.
    expect(localized.seo_description).toContain('פרסום')
    expect(localized.seo_description.length).toBeLessThanOrEqual(160)
    expect(localized.seo_title.length).toBeLessThanOrEqual(60)

    // Neighbours with a different job are linked, not duplicated.
    for (const neighbour of [
      'field-trip-permission-slip-form-template',
      'alumni-testimonial-submission-form-template',
    ]) {
      expect(localized.description).toContain(`/templates/${neighbour}`)
    }
  })

  it('keeps taxonomy and neighbour links stable', () => {
    const localized = localizeTemplateForLocale(base, 'he')
    expect(localized.types).toEqual(['consent_forms', 'authorization_forms'])
    expect(localized.industries).toEqual(['photography_forms', 'marketing_forms'])
    expect(localized.related_templates).toEqual([
      'field-trip-permission-slip-form-template',
      'alumni-testimonial-submission-form-template',
    ])
    expect(localized.image_url).toBe('/img/templates/photo-1621091465247-8427d9307cd2.jpg')
    expect(localized.h1).toContain('הסכמה לפרסום')
  })
})
