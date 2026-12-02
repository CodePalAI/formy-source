import { describe, expect, it } from 'vitest'

import { readTemplateContentFiles } from '../../lib/templates/template-content-files.mjs'

/**
 * The three templates of the childcare hub (SEO + GEO plan item #28,
 * /templates/industries/childcare_forms). They collect data about young
 * children, two of them sensitive, so these tests hold the choices the field
 * integrity notes record (docs/seo/localized-template-field-integrity.mdx):
 * nothing is asked that the purpose does not need, no decision is made for
 * the parent, the forms work on Free as they are, and the copy keeps the
 * boundaries the Ministry of Education's directives draw.
 */

const SLUGS = {
  registration: 'childcare-registration-form-template',
  health: 'childcare-health-and-allergy-form-template',
  photo: 'childcare-photo-consent-form-template',
} as const

const files = readTemplateContentFiles()
const templateOf = (slug: string) => files.get(slug).template
const propertiesOf = (slug: string) => templateOf(slug).structure.properties
const byIdOf = (slug: string) => Object.fromEntries(propertiesOf(slug).map((property: any) => [property.id, property]))
const optionsOf = (field: any) => field?.[field.type]?.options ?? []
const optionNames = (field: any) => optionsOf(field).map((option: any) => option.name)
const isStructural = (property: any) => String(property.type).startsWith('nf-')
const proseOf = (slug: string) => {
  const template = templateOf(slug)
  return [
    template.short_description,
    template.seo_description,
    template.description,
    template.structure.description,
    template.structure.submitted_text,
    ...template.questions.map((item: any) => `${item.question} ${item.answer}`),
    ...template.structure.properties.map((property: any) => `${property.name} ${property.help ?? ''} ${property.content ?? ''}`),
  ].join(' ')
}

describe('the childcare hub templates', () => {
  it.each(Object.values(SLUGS))('%s is a Formy-owned template on the childcare hub', (slug) => {
    const file = files.get(slug)
    expect(file).toMatchObject({ schema: 1, origin: 'formy', replaced: 'local_only', revamped_at: '2026-10-17' })
    const template = templateOf(slug)
    expect(template.slug).toBe(slug)
    expect(template.industries).toContain('childcare_forms')
    expect(template.publicly_listed).toBe(true)
    for (const related of template.related_templates) expect(files.has(related), related).toBe(true)
  })

  it.each(Object.values(SLUGS))('%s keeps every field and choice individually addressable', (slug) => {
    const prefix = slug === SLUGS.registration ? 'reg-' : slug === SLUGS.health ? 'health-' : 'photo-'
    const properties = propertiesOf(slug)
    const ids = properties.map((property: any) => property.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every((id: string) => id.startsWith(prefix))).toBe(true)
    const optionIds: string[] = []
    for (const property of properties) {
      expect(String(property.name).trim(), property.id).not.toBe('')
      // Nothing is answered for the parent.
      expect(property.prefill, property.id).toBeUndefined()
      expect(property.prefill_today, property.id).not.toBe(true)
      expect(property.default, property.id).toBeUndefined()
      if (['select', 'multi_select'].includes(property.type)) {
        // The renderer reads field[field.type].options.
        expect(optionsOf(property).length, property.id).toBeGreaterThan(1)
        expect(property[property.type === 'select' ? 'multi_select' : 'select'], property.id).toBeUndefined()
        optionIds.push(...optionsOf(property).map((option: any) => option.id))
      }
    }
    expect(new Set(optionIds).size).toBe(optionIds.length)
  })

  it.each(Object.values(SLUGS))('%s works on Free as it is: no signature, upload or payment, under the field cap', (slug) => {
    const properties = propertiesOf(slug)
    const types = properties.map((property: any) => property.type)
    expect(types).not.toContain('signature')
    expect(types).not.toContain('files')
    expect(types).not.toContain('payment')
    const questions = properties.filter((property: any) => !isStructural(property)).length
    expect(questions).toBeLessThanOrEqual(30)
    // The copy states the count, so it must be the real one.
    const stated = new Set([...JSON.stringify(templateOf(slug)).matchAll(/(\d+) שאלות/g)].map((match) => Number(match[1])))
    expect([...stated]).toEqual([questions])
  })

  it.each(Object.values(SLUGS))('%s keeps no half-filled answers and no autosaved copy', (slug) => {
    const structure = templateOf(slug).structure
    expect(structure.auto_save).toBe(false)
    expect(structure.enable_partial_submissions).toBe(false)
    expect(structure.re_fillable).toBe(true)
    expect(structure.language).toBe('he')
    expect(structure.layout_rtl).toBe(true)
  })

  it.each(Object.values(SLUGS))('%s shows and requires a follow-up only on an answer its field offers', (slug) => {
    const byId = byIdOf(slug)
    // A hidden field without logic could never be answered; a hidden required one would block every submission.
    for (const property of propertiesOf(slug).filter((candidate: any) => candidate.hidden)) {
      expect(property.logic, property.id).toBeTruthy()
      expect(property.required ?? false, property.id).toBe(false)
    }
    for (const property of propertiesOf(slug).filter((candidate: any) => candidate.logic)) {
      expect(property.hidden, property.id).toBe(true)
      expect(property.required ?? false, property.id).toBe(false)
      expect(property.logic.actions).toEqual(['show-block', 'require-answer'])
      for (const condition of property.logic.conditions.children) {
        const source = byId[condition.identifier]
        expect(source, condition.identifier).toBeTruthy()
        expect(condition.value.property_meta).toEqual({ id: source.id, type: source.type })
        expect(optionNames(source), property.id).toContain(condition.value.value)
      }
    }
  })

  it.each(Object.values(SLUGS))('%s confirms by typed name, and says it is not a signature', (slug) => {
    const confirm = propertiesOf(slug).find((property: any) => property.id.endsWith('-confirm-name'))
    expect(confirm).toMatchObject({ type: 'text', required: true, name: 'אישור בשם מלא' })
    expect(confirm.help).toContain('זו אינה חתימה')
  })
})

describe('the registration request', () => {
  const byId = byIdOf(SLUGS.registration)
  const prose = proseOf(SLUGS.registration)

  it('asks for no identity number, address, card or medical detail', () => {
    const ids = Object.keys(byId).join(' ')
    expect(ids).not.toMatch(/identity|id-number|tz|address|card|bank|allergy-details|diagnos/)
    const labels = propertiesOf(SLUGS.registration).map((property: any) => property.name).join(' | ')
    expect(labels).not.toMatch(/תעודת זהות|ת"ז|כתובת מגורים|אשראי|חשבון בנק|אבחנה|תרופ/)
    // A third person's details are not needed before there is a place.
    expect(byId['reg-emergency-name'].required).toBe(false)
    expect(byId['reg-emergency-phone'].required).toBe(false)
  })

  it('asks about a food allergy only, and never for a kindergarten', () => {
    const allergy = byId['reg-food-allergy']
    expect(allergy).toMatchObject({ type: 'select', hidden: true, required: false })
    expect(optionNames(allergy)).toEqual(['לא ידוע לנו על אלרגיה למזון', 'כן, הילד אלרגי למזון', 'נעדיף לספר בשיחה'])
    expect(allergy.logic.conditions.operatorIdentifier).toBe('or')
    const opensFor = allergy.logic.conditions.children.map((child: any) => child.value.value)
    expect(opensFor).toEqual(['מעון יום או פעוטון', 'משפחתון', 'צהרון'])
    expect(opensFor).not.toContain('גן ילדים')
    // The only health question in the form.
    expect(propertiesOf(SLUGS.registration).filter((property: any) => /אלרג|רפוא|בריאות/.test(property.name))).toHaveLength(1)
  })

  it('takes no payment and reserves no place', () => {
    expect(byId['reg-payment-note'].content).toContain('אין תשלום בטופס הזה')
    expect(templateOf(SLUGS.registration).structure.submitted_text).toContain('אינה שיבוץ ואינה שומרת מקום')
    expect(prose).toContain('התשלומים כבויים ב-Formy')
    // Each gate in its own sentence: the redirect and the email copy are both Lite+.
    expect(prose).toContain('הפניה אוטומטית לעמוד התשלום מיד אחרי השליחה זמינה ממסלול לייט')
    expect(prose).toContain('עותק במייל להורה שמילא, עם PDF של מה שמילא, זמין ממסלול לייט')
  })

  it('sends official kindergarten registration to the local authority', () => {
    expect(prose).toContain('ברשות החינוך המקומית')
    expect(prose).toContain('הוא לא הרישום לגן ילדים רשמי')
  })
})

describe('the health and allergy information form', () => {
  const byId = byIdOf(SLUGS.health)
  const template = templateOf(SLUGS.health)
  const prose = proseOf(SLUGS.health)

  it('is for daycares, and sends a Ministry of Education kindergarten to the ministry’s declaration', () => {
    expect(template.name).toContain('למעון יום')
    expect(template.description).toContain('אין לדרוש מההורים כל הצהרה נוספת או כל מסמך רפואי אחר מלבד הצהרת הבריאות')
    expect(template.description).toContain('אל תשתמשו בתבנית הזו')
    const moeAnswer = template.questions.find((item: any) => item.question === 'אפשר להשתמש בטופס בגן ילדים של משרד החינוך?')
    // Directive 0382 also requires the doctor's signed document for a chronic condition.
    expect(moeAnswer.answer).toContain('מסמך רשמי מהרופא')
  })

  it('is not a medical approval and gives the staff no instruction', () => {
    expect(byId['health-intro'].content).toContain('הוא לא אישור רפואי')
    expect(byId['health-regular-medication'].help).toContain('בקשה לתיאום, לא הוראה לצוות')
    expect(prose).toContain('שדה ריק אינו הצהרה שאין אלרגיה או מגבלה')
  })

  it('opens the allergy details, the auto-injector and the medicine only when the answer needs them', () => {
    expect(byId['health-allergy-details'].logic.conditions.children[0].identifier).toBe('health-allergy-status')
    expect(byId['health-epinephrine'].logic.conditions.children[0].identifier).toBe('health-allergy-status')
    expect(byId['health-medication-details'].logic.conditions.children[0].identifier).toBe('health-regular-medication')
  })

  it('says who sees the answers in Formy and how long they stay', () => {
    expect(byId['health-privacy'].content).toContain('מי רואה')
    expect(byId['health-privacy'].content).toContain('כמה זמן נשמר')
    expect(prose).toContain('כל מי שחבר בסביבת העבודה רואה את הטפסים שבה')
    expect(prose).not.toMatch(/שרק הצוות (?:שמטפל|המטפל) (?:בילד )?רואה/)
    expect(prose).toContain('מחיקה אוטומטית של תגובות ישנות')
    expect(prose).toContain('כלול נתוני טופס')
    expect(prose).toContain('מידע בעל רגישות מיוחדת')
  })
})

describe('the photo consent', () => {
  const byId = byIdOf(SLUGS.photo)
  const uses = propertiesOf(SLUGS.photo).filter((property: any) => property.id.startsWith('photo-use-'))

  it('asks about every use separately, with refusal first and nothing chosen', () => {
    expect(uses.map((property: any) => property.id)).toEqual([
      'photo-use-child-file',
      'photo-use-parents-group',
      'photo-use-display',
      'photo-use-website',
      'photo-use-social',
      'photo-use-advertising',
      'photo-use-ai-edit',
      'photo-use-ai-generate',
      'photo-use-video',
    ])
    for (const use of uses) {
      expect(use).toMatchObject({ type: 'select', required: true })
      expect(optionNames(use)[0], use.id).toMatch(/^לא מאשרים/)
    }
  })

  it('asks no consent through a checkbox', () => {
    const checkboxes = propertiesOf(SLUGS.photo).filter((property: any) => property.type === 'checkbox')
    expect(checkboxes.map((property: any) => property.id)).toEqual(['photo-understanding-ack'])
    expect(byId['photo-understanding-ack'].help).toContain('זה אישור שקראתם, לא הסכמה')
  })

  it('asks the institution to name any AI tool, and never to prefill a child’s name in a link', () => {
    for (const id of ['photo-use-ai-edit', 'photo-use-ai-generate']) {
      expect(byId[id].help, id).toContain('באיזה כלי, של איזו חברה ולמה')
      expect(byId[id].help, id).toContain('מחקו את השאלה')
    }
    expect(templateOf(SLUGS.photo).description).toContain('אל תמלאו מראש בקישור את שם הילד')
  })

  it('tells parents a refusal costs nothing and a decision can change', () => {
    expect(byId['photo-intro'].content).toContain('אינה תנאי לקבלת הילד')
    expect(byId['photo-intro'].content).toContain('אפשר לשנות או לבטל אותה בכל עת')
    expect(optionNames(byId['photo-duration'])).not.toContain('לצמיתות')
    expect(templateOf(SLUGS.photo).description).toContain('הסכמת הורים מאושרת בכתב')
  })
})
