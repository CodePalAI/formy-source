import { describe, expect, it } from 'vitest'
import { getTemplatePageFallback, localizeTemplateForLocale, ownTemplateContentHe } from '../support/template-content.js'

const slug = 'pet-adoption-application-form-template'
const fallback = getTemplatePageFallback(slug)
const properties = fallback.structure.properties
const byId = Object.fromEntries(properties.map(field => [field.id, field]))
const optionNames = id => (byId[id].select ?? byId[id].multi_select).options.map(option => option.name)
const body = `${fallback.description} ${fallback.questions.map(entry => entry.answer).join(' ')}`
const allHelp = properties.map(field => `${field.help ?? ''} ${field.content ?? ''}`).join(' ')
const marketing = `${fallback.short_description} ${fallback.h1} ${fallback.seo_description}`

describe('pet adoption application template defaults', () => {
  it('scores nothing and rejects nobody automatically', () => {
    // The whole point of the ticket: no field carries a weight, a formula or a
    // pass mark, so no answer can silently disqualify an applicant.
    for (const field of properties) {
      expect(field.formula).toBeUndefined()
      expect(field.score).toBeUndefined()
      expect(field.type).not.toBe('computed')
    }
    expect(properties.filter(field => field.type === 'computed')).toHaveLength(0)
    expect(byId['pa-decision-note'].content).toContain(
      '<strong>אין ניקוד, אין סף עובר ואין תשובה שפוסלת אוטומטית.</strong>',
    )
    expect(body).toMatch(/אין בטופס חישוב, אין סף עובר ואין תשובה שמסמנת מועמד כלא מתאים/)
    // The affirmative promise is banned everywhere; the copy only ever denies it.
    for (const phrase of ['ניקוד התאמה', 'ציון התאמה', 'אישור אוטומטי', 'דחייה אוטומטית']) {
      expect(marketing).not.toMatch(new RegExp(`(?<!אין |אינו |אינה |ללא )${phrase}`))
    }
  })

  it('leaves an explicit place to explain a constraint instead of being filtered out', () => {
    const constraints = byId['pa-constraints']
    expect(constraints).toMatchObject({ type: 'text', required: false, multi_lines: true })
    expect(constraints.help).toMatch(/אין תשובה שנחשבת "רעה" כאן/)
    // The three answers most likely to read as disqualifying each say in their
    // own help text that they are not.
    expect(byId['pa-home-type'].help).toContain('<strong>דירה ללא חצר אינה פסילה</strong>')
    expect(byId['pa-experience'].help).toContain('<strong>ניסיון ראשון אינו פסילה.</strong>')
    expect(optionNames('pa-experience')[0]).toBe('זו הפעם הראשונה')
    expect(optionNames('pa-hours-alone')).toContain('יותר מ-8 שעות')
    expect(byId['pa-decision-note'].content).toMatch(/אילוץ שנאמר מראש הוא בסיס לשיחה/)
  })

  it('ties the application to one identified animal so the shelter can match it', () => {
    expect(byId['pa-animal-reference']).toMatchObject({ type: 'text', required: true })
    expect(byId['pa-animal-reference'].help).toMatch(/שם, מספר שבב או מספר מודעה/)
    // "Not chosen yet" is a real answer rather than a forced fake reference.
    expect(byId['pa-animal-reference'].help).toMatch(/כתבו "טרם נבחר"/)
    expect(byId['pa-animal-species']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('pa-animal-species')).toContain('עדיין לא בחרנו')
    // One record per animal: there is no repeating-section mechanism to lean on.
    expect(fallback.structure.re_fillable).toBe(true)
    expect(byId['pa-record-note'].content).toMatch(/לבקשה על בעל חיים נוסף מלאו רשומה נפרדת/)
    expect(body).toMatch(/אין בטופס מנגנון של שורות חוזרות, ורשומה אחת מתארת בקשה אחת/)
  })

  it('arranges the conversation instead of promising the animal', () => {
    expect(byId['pa-contact-availability']).toMatchObject({ type: 'multi_select', required: true })
    expect(optionNames('pa-contact-availability').length).toBeGreaterThanOrEqual(4)
    expect(byId['pa-contact-method']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('pa-contact-method')).toEqual(['שיחת טלפון', 'הודעת ווטסאפ', 'אימייל'])
    expect(byId['pa-timing']).toMatchObject({ type: 'select', required: true })
    expect(byId['pa-timing'].help).toContain('<strong>אין כאן קביעת מועד ואין שריון של בעל החיים.</strong>')
    // The success screen describes the saved record, not an approval.
    const submitted = fallback.structure.submitted_text
    expect(submitted).toContain(
      '<strong>שמירת הבקשה אינה אישור אימוץ, אינה שריון של בעל החיים ואינה קביעת מועד.</strong>',
    )
    expect(submitted).toMatch(/ביקור בית, הסכם אימוץ והעברה בפועל נעשים בנפרד ואחר כך/)
    expect(submitted).not.toMatch(/(?<!אינה )אושר/)
  })

  it('asks about permission to keep pets without demanding a document', () => {
    expect(byId['pa-tenure']).toMatchObject({ type: 'select', required: true })
    expect(byId['pa-pet-permission']).toMatchObject({ type: 'select', required: true })
    // "I have not asked yet" and "I do not know" are selectable truths, so the
    // applicant is never pushed into inventing an approval.
    expect(optionNames('pa-pet-permission')).toEqual(expect.arrayContaining([
      'עוד לא שאלתי את בעל הדירה',
      'לא ידוע לי מה המצב',
    ]))
    expect(byId['pa-pet-permission'].help).toContain(
      '<strong>אין לצרף חוזה שכירות או מסמך אחר</strong>',
    )
  })

  it('collects no identity, financial or uploaded documents at all', () => {
    const forbiddenTypes = new Set(['files', 'file', 'signature', 'payment'])
    for (const field of properties) {
      expect(forbiddenTypes.has(field.type)).toBe(false)
      expect(field.name).not.toMatch(/(תעודת זהות|תלוש|חשבון בנק|כרטיס אשראי|הכנסה|חוזה שכירות)/)
    }
    expect(byId['pa-intro'].content).toContain(
      '<strong>אין להעלות או להקליד תעודת זהות, תלוש שכר, פרטי חשבון בנק או מסמך בנקאי באף שדה.</strong>',
    )
    // The cost question is welfare framing, explicitly not an income check.
    expect(byId['pa-cost-awareness']).toMatchObject({ type: 'select', required: true })
    expect(byId['pa-cost-awareness'].help).toContain(
      '<strong>אין בטופס שאלה על שכר ואין לצרף אסמכתה כספית.</strong>',
    )
    expect(body).toMatch(/אין תשלום, אין דרישת תרומה ואין התחייבות כספית/)
  })

  it('makes an empty answer different from "no pets at all"', () => {
    const pets = byId['pa-current-pets']
    expect(pets).toMatchObject({ type: 'multi_select', required: true })
    // A required multi_select with an explicit "none" option is the only way
    // "we have no animals" is stored as a stated fact rather than a blank.
    expect(optionNames('pa-current-pets')[0]).toBe('אין כרגע בעלי חיים בבית')
    expect(pets.help).toMatch(/שדה ריק אינו אותו דבר כמו "אין"/)
    expect(byId['pa-current-pets-details']).toMatchObject({
      type: 'text', required: false, multi_lines: true,
    })
    expect(byId['pa-current-pets-details'].help).toMatch(/עיקור או סירוס, מצב חיסונים/)
  })

  it('records the real daily care arrangement rather than a good impression', () => {
    expect(byId['pa-hours-alone']).toMatchObject({ type: 'select', required: true })
    expect(byId['pa-care-arrangement']).toMatchObject({
      type: 'text', required: true, multi_lines: true,
    })
    expect(byId['pa-care-arrangement'].help).toMatch(/תשובה של שורה אחת מספיקה, כל עוד היא אמיתית/)
    expect(byId['pa-experience-details'].help).toMatch(/תיאור כן עוזר יותר מרושם טוב/)
  })

  it('treats the veterinary question as planning and never as diagnosis', () => {
    expect(byId['pa-vet-plan']).toMatchObject({ type: 'select', required: true })
    expect(optionNames('pa-vet-plan')).toContain('עוד לא חשבנו על זה')
    expect(byId['pa-vet-plan'].help).toContain(
      '<strong>הטופס אינו מספק אבחון ואינו ממליץ על טיפול.</strong>',
    )
    expect(byId['pa-vet-name']).toMatchObject({ type: 'text', required: false })
    expect(body).toMatch(/אין בו אבחון, אין המלצת טיפול ואין הצהרה על מצבו הרפואי/)
  })

  it('signs nothing and creates no adoption agreement on submission', () => {
    expect(properties.filter(field => field.type === 'signature')).toHaveLength(0)
    const consent = byId['pa-consent']
    expect(consent).toMatchObject({ type: 'checkbox', required: true })
    // The only checkbox is a narrow data-handling consent, not an agreement.
    expect(consent.help).toMatch(/אין בכך הסכמה לפרסום, למסירת הפרטים לגורם אחר או לחתימה על הסכם אימוץ/)
    expect(body).toMatch(/אין בשליחה חתימה, אין הסכם ואין התחייבות משפטית של אף צד/)
    expect(body).toMatch(/חתימה דיגיטלית קיימת במוצר כשדה נפרד בכל התוכניות/)
    expect(body).toMatch(/עד 5 מסמכים חתומים בחודש/)
  })

  it('leaves every field unanswered for the applicant', () => {
    for (const field of properties) {
      expect(field.value).toBeUndefined()
      if (field.type === 'checkbox') expect(field.value).not.toBe(true)
      if (field.type === 'date') expect(field.prefill_today).toBe(false)
    }
  })

  it('exposes stable ids, supported types and complete option sets', () => {
    const supported = new Set(['nf-text', 'text', 'select', 'multi_select', 'email', 'phone_number', 'checkbox'])
    const ids = new Set()
    for (const field of properties) {
      expect(field.id.startsWith('pa-')).toBe(true)
      expect(ids.has(field.id)).toBe(false)
      ids.add(field.id)
      expect(supported.has(field.type)).toBe(true)
      const options = (field.select ?? field.multi_select)?.options
      if (options) {
        expect(options.length).toBeGreaterThanOrEqual(3)
        const optionIds = new Set()
        for (const option of options) {
          expect(option.id).toMatch(/^pa-/)
          expect(optionIds.has(option.id)).toBe(false)
          optionIds.add(option.id)
          expect(option.name.trim()).toBe(option.name)
          expect(option.name.length).toBeGreaterThan(0)
        }
      }
    }
    expect(properties).toHaveLength(29)
    expect(properties.filter(field => field.required === true)).toHaveLength(20)
    expect(properties.filter(field => field.type === 'nf-text')).toHaveLength(3)
    expect(fallback.structure.presentation_style).toBe('classic')
    expect(fallback.structure.layout_rtl).toBe(true)
  })

  it('sits in the existing taxonomy and separates itself from its neighbours', () => {
    expect(fallback.types).toEqual(['application_forms', 'questionnaire_templates'])
    expect(fallback.industries).toEqual(['animal_shelter_forms', 'veterinary_service_forms'])
    expect(fallback.related_templates).toEqual([
      'volunteer-application-form-template',
      'beneficiary-assistance-application-form-template',
      'membership-registration-template',
    ])
    expect(body).toMatch(/טופס גיוס מתנדבים מגייס אנשים לעבודה בעמותה/)
    expect(body).toMatch(/טופס בקשת סיוע מיועד לאדם שמבקש סיוע לעצמו/)
    expect(body).toMatch(/טופס הרשמת חברים רושם אדם כחבר בארגון/)
  })

  it('ships a Hebrew entry in its content file', () => {
    expect(ownTemplateContentHe[slug], `${slug} has a Hebrew entry in its content file`).toBeTruthy()
    const localized = localizeTemplateForLocale({ slug, structure: { properties: [] } }, 'he')
    expect(localized.structure.properties).toHaveLength(29)
    const localizedById = Object.fromEntries(localized.structure.properties.map(field => [field.id, field]))
    // Localization must not turn the stated "none" option or the consent box
    // into something optional or drop their option ids.
    expect(localizedById['pa-current-pets']).toMatchObject({ type: 'multi_select', required: true })
    expect(localizedById['pa-current-pets'].multi_select.options[0].id).toBe('pa-current-pets-1')
    expect(localizedById['pa-consent']).toMatchObject({ type: 'checkbox', required: true })
  })

  it('keeps the public page copy usable and within the SEO budgets', () => {
    expect(fallback.short_description.length).toBeGreaterThan(80)
    expect(fallback.seo_title).toContain('Formy')
    expect(fallback.seo_title.length).toBeLessThanOrEqual(60)
    expect(fallback.seo_description.length).toBeLessThanOrEqual(160)
    expect(fallback.questions.length).toBeGreaterThanOrEqual(5)
    for (const entry of fallback.questions) {
      expect(entry.question.length).toBeGreaterThan(10)
      expect(entry.answer.length).toBeGreaterThan(80)
    }
    expect(fallback.image_url).toBe('/img/templates/photo-1601397922721-4326ae07bbc5.jpg')
    expect(fallback.publicly_listed).toBe(true)
    expect(allHelp.length).toBeGreaterThan(1500)
  })
})
