import { describe, expect, it } from 'vitest'
import { localizeTemplateForLocale, ownTemplateContentHe } from '../support/template-content.js'
import { isOwnedTemplateSlug } from '../support/template-ownership.js'

const catalog = ownTemplateContentHe

// Technical projections of the frozen September 5, 2026 public API schemas.
// The expected rows refer to semantic source indexes, never translated positions.
// They hold the Hebrew overlay on the API's fields: an owned template is its
// own file, merges no API fields, and is checked by its own spec.
const allDefinitions = [
  {
    slug: 'garbage-collection-form-template',
    base: [
      ['01465ba9-4992-4136-adf1-8be53bf5d484', 'Title', 'nf-text'],
      ['7380290a-3e94-44f5-b8b1-5cd9a6b7b6d9', "What's your full name?", 'text', true],
      ['5a5700ec-3269-4a70-a3c1-69c1182917fa', 'Type of Garbage', 'select', true, { without_dropdown: true, select: { options: [
        { name: 'Organic Waste', value: 'organic' }, { name: 'Recyclable Waste', value: 'recyclable' },
        { name: 'Hazardous Waste', value: 'hazardous' }, { name: 'Other', value: 'other' },
      ] } }],
      ['9c88aba2-f637-478c-bae6-c8837633a622', 'Preferred collection date', 'date', true],
      ['b504c529-3596-44f2-ae5f-0309464825a9', 'Preferred collection time', 'select', true, { without_dropdown: true, select: { options: [
        { name: 'Morning (8AM - 12PM)', value: 'morning' }, { name: 'Afternoon (12PM - 4PM)', value: 'afternoon' },
        { name: 'Evening (4PM - 8PM)', value: 'evening' },
      ] } }],
      ['e479a399-75c8-4522-bbe4-4ba058b6d230', 'Additional information', 'text', false, {
        multi_lines: true, generates_uuid: false, max_char_limit: '500', hide_field_name: false, show_char_limit: false,
      }],
    ],
    rows: [
      [0, 'כותרת הטופס', 'nf-text', false],
      [1, 'שם מלא', 'text', true],
      [2, 'סוג הפסולת', 'select', true],
      [3, 'תאריך פינוי מועדף', 'date', true],
      [4, 'חלון זמן מועדף לפינוי', 'select', true],
      [5, 'פרטים נוספים', 'text', false],
      ['garbage-collection-address', 'כתובת לפינוי', 'text', false, { multi_lines: true }],
      ['garbage-collection-phone', 'טלפון ליצירת קשר', 'phone_number', false],
    ],
  },
  {
    slug: 'gaming-tournament-registration-form-template',
    base: [
      ['cafc0d7f-e30e-4723-bd2b-b35a13558761', 'Title', 'nf-text'],
      ['a0ea7282-52b1-4271-bda0-1e5ec76b4dcd', 'Full Name', 'text', true],
      ['c67e1e22-dff4-4917-8d50-ca83b227b01e', 'Email', 'email', true],
      ['5fcce25c-3a5a-47c5-aa41-bd9c9b924798', 'Phone Number', 'phone_number', true],
      ['2d77e093-a4b2-4f0e-84a6-6c25c3bb2512', 'Date of Birth', 'date', true],
      ['d4b57f5b-1475-4ea4-950e-dc6ad6a6c243', 'Gender', 'select', true, { without_dropdown: true, select: { options: [
        { name: 'Male', value: 'male' }, { name: 'Female', value: 'female' }, { name: 'Other', value: 'other' },
      ] } }],
      ['d2fec4a0-7bba-4880-a1cb-dbb153252e90', 'Country', 'text', true],
      ['f99ed93b-f44d-49ac-a08f-410026f50354', 'In-game Name', 'text', true],
      ['34e98887-194d-4a66-bd90-19181de3509b', 'Game', 'text', true],
      ['60931b03-5953-48af-80fe-010792fc7260', 'Team Name', 'text', true],
      ['7223d8e0-3a57-432f-be45-e9ae63527ff1', 'Team Members', 'text', true, { multi_lines: true }],
      ['09126f2c-a304-43ac-b77e-a9db46d438d4', 'Agree to Terms', 'checkbox', true],
    ],
    rows: [
      [0, 'כותרת הטופס', 'nf-text', false],
      [1, 'שם מלא', 'text', true],
      [2, 'כתובת אימייל', 'email', true],
      [3, 'מספר טלפון', 'phone_number', true],
      [4, 'תאריך לידה', 'date', true],
      [5, 'מגדר', 'select', true],
      [6, 'מדינה', 'text', true],
      [7, 'שם במשחק', 'text', true],
      [8, 'המשחק', 'text', true],
      ['gaming-tournament-platform', 'פלטפורמה', 'select', false],
      ['gaming-tournament-discord', 'מזהה דיסקורד', 'text', false],
      ['gaming-tournament-rank', 'דרגה / טיר נוכחי', 'text', false],
      [9, 'שם הקבוצה', 'text', true],
      [10, 'חברי הקבוצה', 'text', true],
      ['gaming-tournament-guardian-approval', 'אישור הורה/אפוטרופוס (לנרשמים מתחת לגיל 18)', 'checkbox', false],
      [11, 'אני מאשר/ת את תקנון הטורניר וכללי ההגינות', 'checkbox', true],
    ],
  },
  {
    slug: 'student-absence-reporting-form-template',
    base: [
      ['5d78f870-e057-4a7e-a9fa-4a10075ca32a', 'Title', 'nf-text'],
      ['8a14e3a1-7bb0-42f8-a7b4-8e83c66f477d', 'Student Name', 'text', true],
      ['d0f537b6-b522-4259-bfd9-401d28d7bdb5', 'Student ID', 'text', true],
      ['96727fb9-1718-4fdf-ae84-631521ca07e7', 'Date of Absence', 'date', true],
      ['75839dbd-7ef0-4ac7-b2f5-30a92b6673c2', 'Reason for Absence', 'select', true, { without_dropdown: true, select: { options: [
        { name: 'Sick', value: 'sick' }, { name: 'Family Emergency', value: 'emergency' },
        { name: 'Personal', value: 'personal' }, { name: 'Other', value: 'other' },
      ] } }],
      ['7f1c378e-37da-4385-be87-b317726c2b3b', 'Additional Comments', 'text', false],
    ],
    rows: [
      [0, 'כותרת הטופס', 'nf-text', false],
      [1, 'שם התלמיד/ה', 'text', true],
      [2, 'מספר תלמיד/ה', 'text', true],
      [3, 'תאריך ההיעדרות', 'date', true],
      [4, 'סיבת ההיעדרות', 'select', true],
      [5, 'הערות נוספות', 'text', false],
      ['student-absence-details', 'פרטים נוספים', 'text', false, { multi_lines: true }],
    ],
  },
  {
    slug: 'field-trip-permission-slip-form-template',
    base: [
      ['a8ffa739-fb14-4092-bf7c-bde080d2506f', 'Title', 'nf-text'],
      ['522af98b-c263-42a0-850f-56ab901e46d6', 'Student Name', 'text', true],
      ['99160ab9-2cda-4d8c-be89-42299b7b1748', 'Grade', 'number', true],
      ['fe615f91-b969-48fc-b29c-850d70178c81', 'Parent Email', 'email', true],
      ['f797025b-1f0f-4e49-8143-7d7f3daf07f8', 'Emergency Contact', 'text', true],
      ['dc554f22-3d97-47a0-8656-5f06b89d168b', 'Medical Conditions', 'text', false],
      ['4302fc84-d497-4a01-81bf-006d7f1215a4', 'Permission', 'select', true, { prefill: null, without_dropdown: true, select: { options: [
        { name: 'Yes', value: 'yes' }, { name: 'No', value: 'no' },
      ] } }],
      ['b2558dc2-9286-40da-abe1-761a0a2dd6c1', 'Signature', 'signature', true],
    ],
    rows: [
      [0, 'פתיח', 'nf-text', false],
      [1, 'שם התלמיד/ה', 'text', true],
      [2, 'כיתה', 'text', true],
      ['field-trip-school', 'שם בית הספר או המסגרת', 'text', false],
      ['field-trip-destination', 'יעד הטיול', 'text', false],
      ['field-trip-date', 'תאריך הטיול', 'date', false],
      ['field-trip-guardian-name', 'שם הורה / אפוטרופוס', 'text', false],
      ['field-trip-relationship', 'קרבה לתלמיד/ה', 'text', false],
      [3, 'אימייל הורה / אפוטרופוס', 'email', true],
      [4, 'איש קשר ראשון לשעת חירום', 'text', true],
      ['field-trip-second-emergency-contact', 'איש קשר שני לשעת חירום', 'text', false],
      [5, 'מידע רפואי והצהרת בריאות', 'text', false],
      ['field-trip-swimming-permission', 'הסכמת רחצה', 'select', false],
      ['field-trip-photo-permission', 'הסכמה לצילום ולפרסום', 'select', false],
      [6, 'אישור השתתפות', 'select', true],
      [7, 'חתימת הורה / אפוטרופוס', 'signature', true],
    ],
  },
  {
    slug: 'parent-teacher-conference-request-form-template',
    base: [
      ['abfad904-dfd5-4dd2-bf17-26f3ce1c574a', 'Title', 'nf-text'],
      ['6c7658d1-5674-40c6-8ea2-d4dacd314dd0', "Parent's Name", 'text', true],
      ['fe34be1a-873a-4aa0-ae70-70af930653ff', "Student's Name", 'text', true],
      ['df5be11e-5e6c-4fff-ab32-52c76c26df19', 'Email', 'email', true],
      ['ed46d53e-f71e-41c1-8044-29a73455f5af', 'Phone Number', 'phone_number', true],
      ['71ec88fd-3a00-4dce-997b-92f820dcdd33', 'Preferred Date', 'date', true],
      ['bde6953b-cdf8-441e-8339-e852e8bebfd0', 'Preferred Time', 'select', true, { select: { options: [
        { name: '8:00 AM', value: '8:00 AM' }, { name: '9:00 AM', value: '9:00 AM' },
        { name: '10:00 AM', value: '10:00 AM' }, { name: '11:00 AM', value: '11:00 AM' },
        { name: '1:00 PM', value: '1:00 PM' }, { name: '2:00 PM', value: '2:00 PM' },
        { name: '3:00 PM', value: '3:00 PM' }, { name: '4:00 PM', value: '4:00 PM' },
      ] } }],
      ['0edde09d-5cfd-4c57-95c1-3d0b2912e03d', 'Reason for Conference', 'text', true, { multi_lines: true }],
    ],
    rows: [
      [0, 'כותרת הטופס', 'nf-text', false],
      [1, 'שם ההורה או האפוטרופוס', 'text', true],
      [2, 'שם התלמיד/ה והכיתה', 'text', true],
      ['parent-teacher-teacher', 'שם המורה או המקצוע', 'text', false],
      [3, 'כתובת אימייל', 'email', true],
      [4, 'מספר טלפון', 'phone_number', true],
      ['parent-teacher-meeting-format', 'אופן הפגישה', 'select', false],
      [5, 'תאריך מועדף לפגישה', 'date', true],
      [6, 'שעה מועדפת', 'select', true],
      ['parent-teacher-alternate-time', 'מועד חלופי (רשות)', 'text', false],
      [7, 'נושא או סיבת הפגישה', 'text', true],
    ],
  },
  {
    slug: 'alumni-travel-interest-survey-template',
    base: [
      ['fd1682a7-bee4-4cbe-93fa-65b887ceea10', 'Title', 'nf-text'],
      ['ff819112-9a48-484a-9e45-e21443795eeb', 'Full Name', 'text', true],
      ['b97b1332-06f0-4efa-878c-46c8179624fb', 'Email', 'email', true],
      ['1ca5f362-04ad-49f3-baec-b02055bfa18e', 'Interest Level', 'select', true, { without_dropdown: true, select: { options: [
        { name: 'Not Interested', value: 'not_interested' }, { name: 'Somewhat Interested', value: 'somewhat_interested' },
        { name: 'Very Interested', value: 'very_interested' },
      ] } }],
      ['0c901260-ceef-4187-8f65-5fac79df6dff', 'Desired Destination', 'text', false],
      ['c5eeb0c9-a8af-4cd2-aff4-836df0d537b1', 'Preferred Travel Dates', 'text', false],
      ['6529b243-0d65-471c-b3c3-9d5d29e7754a', 'Comments', 'text', false, { multi_lines: true }],
    ],
    rows: [
      [0, 'פתיח הטופס', 'nf-text', false],
      [1, 'שם מלא', 'text', true],
      [2, 'אימייל', 'email', true],
      [3, 'רמת העניין', 'select', true],
      [4, 'יעד מועדף', 'text', false],
      ['alumni-travel-style', 'סגנון הטיול המועדף', 'select', false],
      ['alumni-travel-duration', 'אורך הטיול המועדף', 'select', false],
      [5, 'תאריכי נסיעה מועדפים', 'text', false],
      ['alumni-travel-budget', 'טווח תקציב משוער לאדם', 'select', false],
      ['alumni-travel-companions', 'עם מי תרצו לנסוע', 'select', false],
      ['alumni-travel-deposit-interest', 'נכונות להפקיד מקדמה לשמירת מקום', 'select', false],
      ['alumni-travel-accessibility', 'צרכים מיוחדים או נגישות', 'text', false, { multi_lines: true }],
      [6, 'הערות נוספות', 'text', false],
    ],
  },
  {
    slug: 'customer-feedback-and-survey-form-template',
    base: [
      ['0a8ecf6e-742c-41f8-8d37-590a3cb033e2', 'Title', 'nf-text'],
      ['59ba8ce0-b915-4bec-80fa-acfabe45db52', 'Name', 'text', true],
      ['8e3d329e-036e-4c33-9aa4-7e42c8719cd0', 'Email', 'email', true],
      ['706be18d-5475-4cbb-95b8-4bdb34926ad6', 'Phone Number', 'phone_number', false],
      ['4b597537-1ab7-47d7-8997-d3c15583d643', 'Overall Experience', 'number', true, { is_rating: true, rating_max_value: 5 }],
      ['949b8407-1b69-451e-9455-26201506603b', 'How likely are you to recommend us to a friend?', 'select', true, { select: { options: [
        { name: '1 - Not Likely', value: 1 }, { name: '2', value: 2 }, { name: '3', value: 3 },
        { name: '4', value: 4 }, { name: '5 - Very Likely', value: 5 },
      ] } }],
      ['d4b95d5f-ab10-4294-83b5-95757b5ccfe0', 'What did you like the most about our service?', 'text', true],
      ['4f4d6f54-62f0-4020-b197-482c47063132', 'What can we improve?', 'text', true],
      ['82bc6765-1fea-455c-93df-a71e0559dfd4', 'Attachments', 'files'],
    ],
    rows: [
      [0, 'כותרת הטופס', 'nf-text', false],
      [1, 'שם מלא', 'text', true],
      [2, 'אימייל', 'email', true],
      [3, 'מספר טלפון', 'phone_number', false],
      ['4b597537-1ab7-47d7-8997-d3c15583d643', 'עד כמה היית מרוצה מהחוויה הכוללת?', 'select', true],
      ['949b8407-1b69-451e-9455-26201506603b', 'עד כמה סביר שתמליץ/י עלינו לחבר או לחברה?', 'scale', true, { scale_min_value: 0, scale_max_value: 10 }],
      ['feedback-service-aspects', 'איך היית מדרג/ת את ההיבטים האלה בשירות?', 'matrix', false],
      [6, 'מה הכי אהבת בשירות שלנו?', 'text', true],
      [7, 'מה לדעתך כדאי לנו לשפר?', 'text', true],
      [8, 'קבצים מצורפים', 'files', false],
    ],
  },
]

function upstreamTemplate(definition) {
  return {
    slug: definition.slug,
    structure: {
      properties: definition.base.map(([id, name, type, required, extra]) => ({
        id, name, type,
        ...(type !== 'nf-text' ? { hidden: false } : {}),
        ...(required !== undefined ? { required } : {}),
        ...extra,
      })),
    },
  }
}

function expectedFields(definition) {
  return definition.rows.map(([source, name, type, required, extra]) => ({
    ...(typeof source === 'number' ? definition.base[source][4] : {}),
    id: typeof source === 'number' ? definition.base[source][0] : source,
    name, type, required, hidden: false, ...extra,
  }))
}

const definitions = allDefinitions.filter(definition => !isOwnedTemplateSlug(definition.slug))
const legacy = (slug: string) => it.runIf(!isOwnedTemplateSlug(slug))
const localize = template => localizeTemplateForLocale(template, 'he')

function expectFields(template, definition) {
  const fields = template.structure.properties
  expect(template.structure).toMatchObject({ language: 'he', layout_rtl: true })
  expect(fields).toHaveLength(definition.rows.length)
  expect(new Set(fields.map(field => field.id)).size).toBe(fields.length)
  expectedFields(definition).forEach((expected, index) => {
    const { select, ...technical } = expected
    const field = fields[index]
    expect(field, `${definition.slug}: ${expected.name}`).toMatchObject(technical)
    if (field.type === 'select') {
      const declared = catalog[definition.slug].structure.properties[index]
      const labels = (declared.select?.options || declared.options).map(option => option.name)
      expect(field.select.options.map(option => option.name)).toEqual(labels)
      expect(field.select.options.length).toBeGreaterThan(0)
      expect(field.select.options.every(option => typeof option.id === 'string' && option.id.length > 0)).toBe(true)
      expect(new Set(field.select.options.map(option => option.id)).size).toBe(field.select.options.length)
      expect(typeof field.without_dropdown).toBe('boolean')
      if (select) {
        expect(field.select.options.map(option => option.value)).toEqual(select.options.map(option => option.value))
      }
    } else {
      expect(field.select).toBeUndefined()
    }
    if (field.type !== 'number') expect(field.is_rating).toBeUndefined()
  })
  return fields
}

describe.each(definitions)('$slug complete semantic field schema', (definition) => {
  it.each(['real API', 'no base', 'empty base', 'legacy base', 'reordered base'])('retains every field with %s', (source) => {
    const template = source === 'no base' ? { slug: definition.slug } : upstreamTemplate(definition)
    if (source === 'empty base') template.structure.properties = []
    if (source === 'legacy base') template.structure.properties = [{ id: 'legacy-rating', type: 'number', is_rating: true }]
    if (source === 'reordered base') template.structure.properties.reverse()
    const before = JSON.stringify(template)
    expectFields(localize(template), definition)
    expect(JSON.stringify(template)).toBe(before)
  })

  it('keeps the same technical fields without a base and through repeated localization', () => {
    const withoutBase = localize({ slug: definition.slug })
    const once = localize(upstreamTemplate(definition))
    const twice = localize(once)
    for (const template of [withoutBase, once, twice]) expectFields(template, definition)
    // A matching base adds harmless empty grid/option containers on a later pass.
    expect(twice).toMatchObject(once)
    expect(localize(twice)).toEqual(twice)
    expect(localize(withoutBase)).toMatchObject(withoutBase)
  })

  it('preserves every authored copy value and keeps each original ID on its semantic question', () => {
    const fields = expectFields(localize(upstreamTemplate(definition)), definition)
    catalog[definition.slug].structure.properties.forEach((declared, index) => {
      for (const key of ['name', 'help', 'placeholder', 'align', 'content']) {
        if (declared[key] !== undefined) expect(fields[index][key]).toEqual(declared[key])
      }
    })
    const originalIds = definition.base.map(field => field[0])
    expect(fields.filter(field => originalIds.includes(field.id))).toHaveLength(originalIds.length)
    expect(fields.filter(field => !originalIds.includes(field.id)).every(field => !field.required)).toBe(true)
  })
})

legacy('field-trip-permission-slip-form-template')('retains a real required guardian signature and optional medical information without a shifted parent-name select', () => {
  const fields = localize({ slug: 'field-trip-permission-slip-form-template' }).structure.properties
  expect(fields.find(field => field.name === 'חתימת הורה / אפוטרופוס'))
    .toMatchObject({ id: 'b2558dc2-9286-40da-abe1-761a0a2dd6c1', type: 'signature', required: true })
  expect(fields.find(field => field.name === 'שם הורה / אפוטרופוס')).toMatchObject({ type: 'text' })
  expect(fields.find(field => field.name === 'כיתה')).toMatchObject({ type: 'text', placeholder: "למשל: ה'2" })
  expect(fields.find(field => field.name === 'מידע רפואי והצהרת בריאות')).toMatchObject({ type: 'text', required: false })
  expect(fields.filter(field => field.type === 'signature')).toHaveLength(1)
  expect(fields.find(field => field.name === 'אישור השתתפות').select.options.map(option => option.value)).toEqual(['yes', 'no'])
  expect(fields.find(field => field.name === 'הסכמת רחצה').select.options.map(option => option.name))
    .toEqual(['מאשר/ת רחצה', 'איני מאשר/ת רחצה', 'לא רלוונטי לטיול זה'])
  expect(fields.find(field => field.name === 'הסכמה לצילום ולפרסום').select.options.map(option => option.name))
    .toEqual(['מאשר/ת', 'איני מאשר/ת'])
})

legacy('gaming-tournament-registration-form-template')('keeps original gaming terms required and new guardian acknowledgment optional without inventing age enforcement', () => {
  const fields = localize({ slug: 'gaming-tournament-registration-form-template' }).structure.properties
  expect(fields.find(field => field.id === '09126f2c-a304-43ac-b77e-a9db46d438d4')).toMatchObject({
    type: 'checkbox', required: true, name: 'אני מאשר/ת את תקנון הטורניר וכללי ההגינות',
  })
  expect(fields.find(field => field.id === 'gaming-tournament-guardian-approval')).toMatchObject({
    type: 'checkbox', required: false, hidden: false,
  })
  expect(fields.find(field => field.id === 'gaming-tournament-rank')).toMatchObject({ type: 'text' })
  expect(fields.some(field => field.type === 'signature')).toBe(false)
})

legacy('customer-feedback-and-survey-form-template')('labels the satisfaction answers and asks the recommendation question from 0 to 10, as NPS needs', () => {
  const definition = allDefinitions.find(entry => entry.slug === 'customer-feedback-and-survey-form-template')
  for (const template of [{ slug: definition.slug }, upstreamTemplate(definition)]) {
    const fields = localize(template).structure.properties
    expect(fields[4]).toMatchObject({ type: 'select', without_dropdown: true })
    expect(fields[4].is_rating).toBeUndefined()
    expect(fields[4].rating_max_value).toBeUndefined()
    expect(fields[4].select.options.map(option => option.name))
      .toEqual(['מרוצה מאוד', 'מרוצה', 'ניטרלי/ת', 'לא מרוצה', 'לא מרוצה בכלל'])
    expect(fields[5]).toMatchObject({
      type: 'scale', scale_min_value: 0, scale_max_value: 10, scale_step_value: 1,
      min_label: 'בכלל לא סביר', max_label: 'סביר מאוד',
    })
    expect(fields[5].select).toBeUndefined()
    expect(fields[5].without_dropdown).toBeUndefined()
    expect(fields[6]).toMatchObject({ type: 'matrix', rows: ['זמינות', 'מקצועיות', 'זמן טיפול'] })
  }
})

legacy('alumni-travel-interest-survey-template')('preserves the authored alumni duration and budget ranges without adding a payment commitment', () => {
  const fields = localize({ slug: 'alumni-travel-interest-survey-template' }).structure.properties
  expect(fields.find(field => field.id === 'alumni-travel-duration').select.options.map(option => option.name))
    .toEqual(['סוף שבוע (2-3 ימים)', 'טיול קצר (4-6 ימים)', 'טיול ארוך (7-10 ימים)', 'מעל 10 ימים'])
  expect(fields.find(field => field.id === 'alumni-travel-budget').select.options.map(option => option.name))
    .toEqual(['עד 5,000 ₪', '5,000-10,000 ₪', '10,000-15,000 ₪', 'מעל 15,000 ₪'])
  expect(fields.find(field => field.id === 'alumni-travel-deposit-interest')).toMatchObject({ type: 'select', required: false })
  expect(fields.find(field => field.id === 'c5eeb0c9-a8af-4cd2-aff4-836df0d537b1')).toMatchObject({ type: 'text' })
})
