// @vitest-environment nuxt
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { localizeTemplateForLocale, warmTemplateQueries } from '../support/template-content.js'
import { useTemplates } from '~/composables/query/useTemplates'
import { isOwnedTemplateSlug } from '../support/template-ownership.js'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('~/api/templates', () => ({ templatesApi: api }))

interface FieldDefinition {
  id: string
  type: string
  name: string
  required: boolean
}
interface TemplateDefinition {
  slug: string
  fields: FieldDefinition[]
  addedId: string | null
}
interface RawDefinition {
  slug: string
  fields: [string, string, string, boolean][]
  addedId: string | null
}

const allDefinitions: TemplateDefinition[] = ([
  {
    slug: 'price-quote-form-template',
    fields: [
      ['d1f2a3b4-0001-4c10-9d31-310000000001', 'nf-text', 'כותרת הטופס', false],
      ['d1f2a3b4-0002-4c10-9d31-310000000002', 'text', 'שם העסק / נותן השירות', true],
      ['d1f2a3b4-0003-4c10-9d31-310000000003', 'text', 'מספר עוסק מורשה / ח.פ.', false],
      ['d1f2a3b4-0004-4c10-9d31-310000000004', 'text', 'טלפון ואימייל ליצירת קשר', false],
      ['d1f2a3b4-0005-4c10-9d31-310000000005', 'text', 'מספר הצעת מחיר', false],
      ['d1f2a3b4-0006-4c10-9d31-310000000006', 'date', 'תאריך ההצעה', false],
      ['d1f2a3b4-0007-4c10-9d31-310000000007', 'date', 'ההצעה בתוקף עד', false],
      ['d1f2a3b4-0008-4c10-9d31-310000000008', 'text', 'לכבוד - שם הלקוח / החברה', true],
      ['d1f2a3b4-0009-4c10-9d31-310000000009', 'text', 'פרטי קשר של הלקוח', false],
      ['price-quote-customer-email', 'email', 'אימייל הלקוח', false],
      ['d1f2a3b4-0010-4c10-9d31-310000000010', 'text', 'תיאור המוצרים / השירותים', true],
      ['d1f2a3b4-0011-4c10-9d31-310000000011', 'number', 'כמות', false],
      ['d1f2a3b4-0012-4c10-9d31-310000000012', 'number', 'מחיר ליחידה לפני מע״מ (₪)', false],
      ['d1f2a3b4-0013-4c10-9d31-310000000013', 'number', 'סכום ביניים לפני מע״מ (₪)', false],
      ['d1f2a3b4-0014-4c10-9d31-310000000014', 'number', 'מע״מ (₪)', false],
      ['d1f2a3b4-0015-4c10-9d31-310000000015', 'number', 'סך הכול לתשלום כולל מע״מ (₪)', true],
      ['d1f2a3b4-0016-4c10-9d31-310000000016', 'select', 'תנאי תשלום', false],
      ['d1f2a3b4-0017-4c10-9d31-310000000017', 'text', 'תוקף ההצעה, אחריות והערות', false],
      ['d1f2a3b4-0018-4c10-9d31-310000000018', 'signature', 'חתימה וחותמת נותן השירות', false],
    ],
    addedId: 'price-quote-customer-email',
  },
  {
    slug: 'product-inquiry-and-quote-request-form-template',
    fields: [
      ['8d51c00b-b449-48e1-849d-bf52ab381330', 'nf-text', 'פתיח הטופס', false],
      ['da7e62f1-c7ba-4edf-9368-344b47207827', 'text', 'שם מלא', true],
      ['97c12666-fb05-4fcd-bbbb-92b902776922', 'email', 'אימייל', true],
      ['08727f0d-0683-482f-9c5a-460450f8e24c', 'phone_number', 'מספר טלפון', true],
      ['product-inquiry-customer-type', 'select', 'הפנייה היא בשם', true],
      ['product-inquiry-company', 'text', 'שם העסק או הארגון', false],
      ['product-inquiry-company-id', 'text', 'ח.פ. או מספר עוסק מורשה', false],
      ['product-inquiry-buyer-role', 'select', 'הרכישה מיועדת', false],
      ['product-inquiry-recurring', 'select', 'האם ההזמנה תחזור על עצמה?', false],
      ['d59a0e7d-6967-4a72-9a96-6a55d8097347', 'text', 'שם המוצר המבוקש', false],
      ['85817801-06d4-450c-bee0-602c9218daa9', 'number', 'כמות מבוקשת', false],
      ['product-inquiry-product-list', 'files', 'רשימת מוצרים או מפרט', false],
      ['product-inquiry-delivery-date', 'date', 'מועד אספקה נדרש', false],
      ['product-inquiry-delivery-address', 'text', 'כתובת אספקה', false],
      ['aa131da0-0c80-4447-989b-9dc531d0241d', 'text', 'פרטים נוספים', false],
    ],
    addedId: 'product-inquiry-delivery-address',
  },
  {
    slug: 'product-return-and-exchange-form-template',
    fields: [
      ['bb19cabc-7c6f-47b9-8bb4-daa445ee009d', 'nf-text', 'פתיחת הטופס', false],
      ['33c8527c-e1f6-47a0-885c-e066fce41345', 'number', 'מספר הזמנה', true],
      ['78aa5876-ca31-4bb8-983e-b9411aa40986', 'text', 'שם מלא', true],
      ['2b02c4ed-b450-4826-ab49-1d6c1dc33229', 'email', 'אימייל', true],
      ['product-return-contact-phone', 'phone_number', 'טלפון', false],
      ['9c0a020f-6ffe-4562-8cfd-348241369c84', 'select', 'סיבת ההחזרה או ההחלפה', true],
      ['product-return-requested-resolution', 'select', 'מה תרצו לקבל?', true],
      ['dbc3f0f7-6cc0-4e4d-bbe6-6145a5ceb4bb', 'text', 'שם המוצר', true],
      ['59ed013d-1c30-480b-b978-e24869a3d2dc', 'text', 'תיאור המוצר', true],
      ['ee50eaf6-5df7-4b7d-8087-80148228e1d1', 'text', 'כתובת למשלוח או איסוף', true],
      ['0808ea7c-4ced-4085-9aec-a993d1007ead', 'files', 'צילום המוצר', false],
      ['4248a974-9742-4eb1-8010-9d9e7e9d9ac6', 'text', 'הערות נוספות', false],
    ],
    addedId: 'product-return-contact-phone',
  },
  {
    slug: 'alumni-reunion-rsvp-and-information-form-template',
    fields: [
      ['7753be03-9809-4df5-99e6-9c83060894d2', 'nf-text', 'פתיחת הטופס', false],
      ['46aad624-2469-46fb-a6ee-deedeb8e3ff2', 'text', 'שם מלא', true],
      ['d4308d55-b9ec-4a6b-ae59-e8761c4ab1c3', 'email', 'אימייל', true],
      ['98e3d8f6-cc03-441e-b012-978fa761edd2', 'phone_number', 'מספר טלפון', true],
      ['reunion-graduation-year', 'number', 'שנת סיום', false],
      ['reunion-role', 'text', 'תפקיד או תחום עיסוק', false],
      ['reunion-workplace', 'text', 'מקום עבודה או ארגון', false],
      ['reunion-linkedin', 'url', 'פרופיל LinkedIn', false],
      ['d615653c-888f-46d3-aee9-7ce067d0cd06', 'text', 'כתובת מלאה', true],
      ['ece26bef-e180-460e-8b6c-27f474170ffe', 'number', 'מספר אורחים', true],
      ['09d9714b-6a26-4169-9021-2104ea15a3a6', 'multi_select', 'העדפות או מגבלות תזונה', false],
      ['9930ebdd-ef2d-466a-a49d-abf43a43c47a', 'text', 'בקשות מיוחדות', false],
      ['b943d536-23d1-4250-b97d-6ba3c04e1223', 'files', 'תמונה עדכנית', true],
      ['reunion-privacy-notice', 'nf-text', 'הודעת פרטיות', false],
      ['reunion-keep-details', 'checkbox', 'שמרו את הפרטים שלי להזמנות למפגשים הבאים ולעדכוני הבוגרים', false],
    ],
    addedId: 'reunion-role',
  },
  {
    slug: 'donation-form-template',
    fields: [
      ['ca364d30-08f4-4b41-ac26-05c50ae20b4b', 'nf-text', 'כותרת הטופס', false],
      ['c8847800-a65d-442c-bd97-26c32912b930', 'text', 'שם מלא', true],
      ['b03fdaf6-104b-4301-a886-63d98e643b4b', 'email', 'כתובת אימייל', true],
      ['donation-type', 'select', 'סוג התרומה', false],
      ['donation-sponsorship-subject', 'text', 'על מי או על מה החסות?', false],
      ['donation-sponsorship-duration', 'select', 'לכמה זמן?', false],
      ['2719e7d8-5c25-47c5-a5b3-41e267fc7926', 'select', 'סכום התרומה', true],
      ['ae24c7c9-897c-43fd-a318-5ec04bff1f10', 'text', 'סכום אחר', false],
      ['donation-purpose', 'select', 'מטרת התרומה', false],
      ['9bb57eb1-5c58-45cb-995b-2c8f1105c6cf', 'text', 'כתובת', false],
      ['ff171d00-55ee-4b19-86e1-89737dc299a4', 'text', 'יישוב', false],
      ['f4a26677-a895-44ae-8515-71b6c7ca0548', 'text', 'מיקוד', false],
      ['donation-id-number', 'text', 'מספר תעודת זהות', false],
    ],
    addedId: 'donation-type',
  },
  {
    slug: 'membership-registration-template',
    fields: [
      ['a3825bfa-fff4-4bf8-86da-83bc651ab616', 'nf-text', 'פתיחת הטופס', false],
      ['462a4b7b-d1d0-4b18-99f4-7e19579e6d4b', 'text', 'שם מלא', true],
      ['b6f67fa5-af4b-4735-8873-a7d3976d45e8', 'email', 'אימייל', true],
      ['a322c166-6ce2-44c6-941c-5835318db64a', 'phone_number', 'מספר טלפון', true],
      ['membership-graduation-year', 'number', 'שנת סיום', false],
      ['0ef370a0-8cc7-493e-97ed-f849b0b5a20f', 'select', 'סוג החברות', true],
      ['fa3f9843-1dd0-4b9f-8669-46d86995850d', 'text', 'כתובת', true],
      ['3529920b-28b0-4368-ade1-f60ec170cfdb', 'text', 'עיר', true],
      ['a9c228b9-cd70-498e-b366-1e17d2a8dce3', 'text', 'מיקוד', true],
      ['6cc79e9e-d98d-42df-bc16-33ebe050c94b', 'number', 'סכום דמי החבר', true],
      ['b4f6cc46-b6c8-4e0a-a884-f9fd9474afb4', 'text', 'הערות נוספות', false],
    ],
    addedId: 'membership-graduation-year',
  },
  {
    slug: 'newsletter-subscription-and-updates-preferences-template',
    fields: [
      ['886c9c71-e061-4045-bab5-e656e8144438', 'nf-text', 'כותרת הטופס', false],
      ['0fcabde6-e69a-45c3-a020-207013287ea6', 'text', 'איך קוראים לכם?', true],
      ['78044c28-90a0-4191-913a-beffad8e8ba7', 'email', 'אימייל', true],
      ['newsletter-graduation-year', 'number', 'שנת סיום', false],
      ['bd3a9fa1-ba45-491c-abca-e2a6c6e559fb', 'multi_select', 'אילו נושאים מעניינים אתכם?', true],
      ['babe021d-5c77-449f-a7be-6baaf2a45c14', 'select', 'באיזו שפה תרצו לקבל מאיתנו עדכונים?', true],
      ['78fd3030-6072-4fc1-ad5a-e189c13ed0fc', 'nf-page-break', 'מעבר עמוד', false],
      ['a90bfafc-4573-4864-b46b-1ff9dff66e38', 'nf-text', 'טקסט הסבר', false],
      ['307e6234-e94e-4d88-b5d0-aab7080be294', 'checkbox', 'האם תרצו לקבל ניוזלטר שבועי?', false],
      ['a76a1572-032b-4d5d-a72a-fd67c520c594', 'select', 'באיזה יום בשבוע הכי נוח לכם לקבל את הניוזלטר?', false],
      ['be4ecbf0-ae6a-4cc5-907c-fa117d8a5ed9', 'checkbox', 'האם תרצו לקבל עדכונים על מבצעים מיוחדים?', false],
      ['8c7e0b80-acc1-4c3c-b817-85389c9c907b', 'checkbox', 'האם תרצו לקבל עדכונים על השקות של מוצרים חדשים?', false],
      ['newsletter-marketing-consent', 'checkbox', 'אני מאשר/ת לקבל מכם במייל את הניוזלטר ועדכונים שיווקיים, לפי ההעדפות שסימנתי', true],
    ],
    addedId: 'newsletter-graduation-year',
  },
  {
    slug: 'scholarship-application-form-template',
    fields: [
      ['392a8d53-b7d5-47ac-80c7-3dfdd47ed001', 'nf-text', 'כותרת הטופס', false],
      ['scholarship-type', 'select', 'לאיזו מלגה אתם מגישים מועמדות?', true],
      ['74420d59-b5a0-49a8-9d84-5b7011671955', 'text', 'שם מלא', true],
      ['c795113a-0404-4fee-8bba-fa1c24c1fd9d', 'date', 'תאריך לידה', true],
      ['1b62f82d-9dec-4775-854c-fe3fba98ecc4', 'email', 'אימייל', true],
      ['f3c03844-4e36-497f-8014-cbcb13b592cf', 'phone_number', 'מספר טלפון', true],
      ['273b409f-e519-4b53-8862-260e3327c80c', 'text', 'מוסד לימודים נוכחי / אוניברסיטה', true],
      ['1adc1188-b78a-43e7-ab42-87056510742d', 'select', 'שנת לימודים', true],
      ['scholarship-graduation-year', 'number', 'שנת סיום', false],
      ['d3df27ad-7ac2-494d-966a-fac2e4780fe6', 'number', 'ממוצע ציונים', true],
      ['1c0fd715-8b85-4a1e-81c0-391a7da0309d', 'text', 'תחום לימודים / התמחות', true],
      ['9d0eedf8-bb70-4733-95ff-10d7ef9883c0', 'text', 'למה המלגה הזו מתאימה לכם?', true],
      ['0e265eff-ffd7-4649-a29e-62b829a63728', 'files', 'גיליון ציונים', false],
      ['4d08f798-9d3f-489a-a7d9-30461cb94402', 'checkbox', 'אני מאשר/ת שקראתי ואני מסכים/ה לתנאי ההגשה', true],
      ['3c82866f-8335-4ff8-833e-55c6d2745ca3', 'nf-page-break', 'מעבר לעמוד הבא', false],
      ['89561695-0cc1-4438-8ac2-d874a2e6a2b6', 'nf-text', 'מידע נוסף', false],
      ['06c0aada-fecc-4daf-9c28-afda3ccad505', 'files', 'מסמכים תומכים', false],
    ],
    addedId: 'scholarship-type',
  },
  {
    slug: 'volunteer-application-form-template',
    fields: [
      ['9d34487f-5ded-4849-9211-8f60dc64c200', 'nf-text', 'פתיחת הטופס', false],
      ['6574a06b-371a-44dc-a229-995b7fb00384', 'text', 'שם מלא', true],
      ['83a680a2-d617-4561-9d28-a86399fcadf8', 'email', 'אימייל', true],
      ['3121c44c-509e-47db-a490-1cfbf1455d68', 'phone_number', 'מספר טלפון', true],
      ['volunteer-age-group', 'select', 'גיל', true],
      ['volunteer-guardian-note', 'nf-text', 'הסכמת הורה', false],
      ['volunteer-guardian-name', 'text', 'שם ההורה או האפוטרופוס', false],
      ['volunteer-guardian-phone', 'phone_number', 'טלפון של ההורה או האפוטרופוס', false],
      ['volunteer-graduation-year', 'number', 'שנת סיום', false],
      ['7146294d-323c-4e09-aef0-40e520132c2a', 'multi_select', 'זמינות להתנדבות', true],
      ['volunteer-time-of-day', 'multi_select', 'באילו שעות ביום אתם פנויים?', true],
      ['volunteer-weekly-hours', 'select', 'כמה שעות בשבוע תוכלו להתנדב?', true],
      ['volunteer-commitment', 'select', 'לכמה זמן תוכלו להתחייב?', true],
      ['volunteer-skill-areas', 'multi_select', 'כישורים ותחומי תרומה', false],
      ['6bb6e7e9-0496-4602-92ab-a10e1b3973a7', 'text', 'ניסיון רלוונטי', false],
      ['07a8227c-7be9-47bb-8b30-ade5022e5844', 'text', 'למה תרצו להתנדב אצלנו?', true],
      ['volunteer-minors-contact', 'select', 'האם התפקיד שתרצו כולל קשר קבוע עם ילדים או בני נוער?', true],
      ['volunteer-minors-note', 'nf-text', 'אישור משטרה', false],
      ['d69ecdca-60dd-4e4a-972e-48d9459fee36', 'files', 'קורות חיים או מסמך רקע', false],
    ],
    addedId: 'volunteer-minors-contact',
  },
  {
    slug: 'alumni-testimonial-submission-form-template',
    fields: [
      ['47bd02f9-c6b1-469d-826f-9a7d35ae017d', 'nf-text', 'פתיח הטופס', false],
      ['959f0610-2335-43d7-82c4-721946e4cb63', 'text', 'שם מלא', true],
      ['bc130fca-6a6e-41d8-86f8-21df9342785b', 'email', 'אימייל', true],
      ['f6671f3f-87f4-41a2-9a81-2bb7bbcadc30', 'number', 'שנת סיום', true],
      ['0e2a1939-178d-4dc5-b56d-e63c0427a93d', 'text', 'ההמלצה שלכם', true],
      ['testimonial-story-text', 'text', 'הסיפור האישי שלכם', false],
      ['e341ed98-2ad0-4b35-8ab6-40812464838c', 'files', 'תמונה לצד ההמלצה', false],
      ['testimonial-photo-consent', 'checkbox', 'אני מאשר/ת לפרסם את התמונה שצירפתי לצד ההמלצה', false],
      ['testimonial-name-display', 'select', 'איך יופיע השם שלכם בפרסום?', true],
      ['testimonial-consent-note', 'nf-text', 'לפני הפרסום', false],
      ['testimonial-publish-consent', 'checkbox', 'אני מאשר/ת לפרסם את ההמלצה והסיפור ששלחתי באתר וברשתות החברתיות של המוסד', true],
    ],
    addedId: 'testimonial-publish-consent',
  },
] satisfies RawDefinition[]).map(definition => ({
  ...definition,
  fields: definition.fields.map(([id, type, name, required]) => ({ id, type, name, required })),
}))

// The Hebrew overlay on the API's fields: an owned template is its own file,
// merges no API fields, and is checked by its own spec.
const definitions = allDefinitions.filter(definition => !isOwnedTemplateSlug(definition.slug))
const legacy = (slug: string) => it.runIf(!isOwnedTemplateSlug(slug))

const wrappers: ReturnType<typeof mount>[] = []
const clients: QueryClient[] = []
const localize = template => localizeTemplateForLocale(template, 'he')

// These are the original public schema IDs/order, before Hebrew-only fields
// were inserted into positional translations. Copy must not shift field types.
function upstreamTemplate(definition: TemplateDefinition) {
  return {
    slug: definition.slug,
    structure: {
      properties: definition.fields.filter(field => field.id !== definition.addedId)
        .map(field => ({ ...field, name: `Original ${field.id}` })),
    },
  }
}

function expectFields(template, definition: TemplateDefinition) {
  expect(template.structure).toMatchObject({ layout_rtl: true, language: 'he' })
  expect(template.structure.properties).toHaveLength(definition.fields.length)
  expect(template.structure.properties).toMatchObject(definition.fields)
  expect(new Set(template.structure.properties.map(field => field.id)).size).toBe(definition.fields.length)
}

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  clients.splice(0).forEach(client => client.clear())
  api.get.mockReset()
})

beforeAll(() => warmTemplateQueries(definitions.map(definition => definition.slug)))

describe.each(definitions)('$slug localized field integrity', (definition) => {
  it.each(['upstream', 'absent', 'legacy', 'reordered'])('retains every prompt with %s base fields', (source) => {
    const base = upstreamTemplate(definition)
    const template = source === 'absent' ? { slug: definition.slug } : base
    if (source === 'legacy') base.structure.properties = [{ id: 'legacy', type: 'text', name: 'Legacy', required: false }]
    if (source === 'reordered') base.structure.properties.reverse()
    const before = JSON.stringify(template)
    expectFields(localize(template), definition)
    expect(JSON.stringify(template)).toBe(before)
  })

  it('preserves field identity and copy through repeated localization', () => {
    const once = localize(upstreamTemplate(definition))
    const twice = localize(once)
    expectFields(once, definition)
    expectFields(twice, definition)
    // Newly introduced IDs acquire the merger's empty grid/option containers
    // when they first have a matching base; their actual field schema is unchanged.
    expect(twice).toMatchObject(once)
    expect(localize(twice)).toEqual(twice)
  })

  it('preserves the typed definition through the real detail-query transform', async () => {
    api.get.mockResolvedValue(upstreamTemplate(definition))
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
    const wrapper = mount(defineComponent({
      setup: () => ({ detail: useTemplates().detail(definition.slug, { transform: localize }) }),
      template: '<div />',
    }), { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } })
    wrappers.push(wrapper)
    clients.push(client)
    await vi.waitFor(() => expect(wrapper.vm.detail.isSuccess.value).toBe(true))
    expectFields(wrapper.vm.detail.data.value, definition)
  })
})

legacy('product-return-and-exchange-form-template')('keeps return reasons and the requested resolution as complete stable single-select options, not a phone dropdown', () => {
  const fields = localize({ slug: 'product-return-and-exchange-form-template' }).structure.properties
  expect(fields.find(field => field.id === 'product-return-contact-phone')).toMatchObject({ type: 'phone_number' })
  expect(fields.find(field => field.id === '9c0a020f-6ffe-4562-8cfd-348241369c84')).toMatchObject({
    type: 'select', without_dropdown: true,
    select: { options: [
      { name: 'מוצר פגום', value: 'defective' },
      { name: 'נשלח פריט שגוי', value: 'wrong_item' },
      { name: 'שיניתי את דעתי', value: 'changed_mind' },
      { name: 'מידה או דגם לא מתאימים', value: 'wrong_size_or_model' },
      { name: 'אחר', value: 'other' },
    ] },
  })
  const resolution = fields.find(field => field.id === 'product-return-requested-resolution')
  expect(resolution).toMatchObject({
    type: 'select', required: true, without_dropdown: true,
    select: { options: [
      { name: 'החזר כספי', value: 'refund' },
      { name: 'החלפה במוצר אחר', value: 'exchange' },
      { name: 'זיכוי', value: 'store_credit' },
    ] },
  })
  expect(fields.indexOf(resolution)).toBe(fields.findIndex(field => field.id === '9c0a020f-6ffe-4562-8cfd-348241369c84') + 1)
})

legacy('alumni-reunion-rsvp-and-information-form-template')('asks for dietary needs as an optional multi-select, with name-tag details and an unticked keep-my-details box', () => {
  const fields = localize({ slug: 'alumni-reunion-rsvp-and-information-form-template' }).structure.properties
  expect(fields.find(field => field.id === '09d9714b-6a26-4169-9021-2104ea15a3a6')).toMatchObject({
    type: 'multi_select', required: false, without_dropdown: true,
    multi_select: { options: [
      { name: 'צמחוני' },
      { name: 'טבעוני' },
      { name: 'ללא גלוטן' },
      { name: 'אחר' },
    ] },
  })
  expect(fields.filter(field => ['reunion-role', 'reunion-workplace'].includes(field.id))
    .map(field => field.required)).toEqual([false, false])
  const keep = fields.find(field => field.id === 'reunion-keep-details')
  expect(keep).toMatchObject({ type: 'checkbox', required: false })
  expect(keep.default_value).toBeUndefined()
  expect(fields.find(field => field.id === 'reunion-privacy-notice').content)
    .toContain('יש לכם זכות לעיין בפרטים ולבקש לתקן אותם')
})

legacy('donation-form-template')('drops the US state field, keeps the receipt details optional and asks the sponsorship questions only for a sponsorship', () => {
  const ids = {
    address: '9bb57eb1-5c58-45cb-995b-2c8f1105c6cf',
    city: 'ff171d00-55ee-4b19-86e1-89737dc299a4',
    state: '920d039f-2e4d-40ad-971b-82746f90162e',
    zip: 'f4a26677-a895-44ae-8515-71b6c7ca0548',
  }
  const fields = localize({ slug: 'donation-form-template', structure: { properties: [
    { id: ids.address, type: 'text', name: 'Address', required: true },
    { id: ids.city, type: 'text', name: 'City', required: true },
    { id: ids.state, type: 'text', name: 'State', required: true },
    { id: ids.zip, type: 'text', name: 'Zip Code', required: true },
  ] } }).structure.properties
  const byId = Object.fromEntries(fields.map(field => [field.id, field]))
  expect(byId[ids.state]).toBeUndefined()
  expect([ids.address, ids.city, ids.zip, 'donation-id-number'].map(id => byId[id].required))
    .toEqual([false, false, false, false])
  const sponsorship = 'חסות חודשית על ילד או פרויקט'
  expect(byId['donation-type'].select.options.map(option => option.name)).toContain(sponsorship)
  for (const id of ['donation-sponsorship-subject', 'donation-sponsorship-duration']) {
    expect(byId[id].hidden, id).toBe(true)
    expect(byId[id].logic.conditions.children, id).toMatchObject([
      { identifier: 'donation-type', value: { operator: 'equals', value: sponsorship } },
    ])
  }
  expect(byId['donation-sponsorship-subject'].logic.actions).toEqual(['show-block', 'require-answer'])
  expect(byId['donation-sponsorship-duration'].logic.actions).toEqual(['show-block'])
})

legacy('membership-registration-template')('offers annual or lifetime membership, not the supporter and donor types, and drops the US state field', () => {
  const type = '0ef370a0-8cc7-493e-97ed-f849b0b5a20f'
  const state = 'f9a617f7-f940-44af-bb15-48a3d0781e8e'
  const fields = localize({ slug: 'membership-registration-template', structure: { properties: [
    { id: type, type: 'select', name: 'Membership Type', required: true, select: { options: [
      { name: 'Supporter', value: 'supporter' },
      { name: 'Donor', value: 'donor' },
    ] } },
    { id: state, type: 'text', name: 'State', required: true },
  ] } }).structure.properties
  expect(fields.find(field => field.id === type).select.options.map(option => option.name))
    .toEqual(['חברות שנתית', 'חברות לכל החיים'])
  expect(fields.find(field => field.id === state)).toBeUndefined()
})

legacy('newsletter-subscription-and-updates-preferences-template')('asks for consent in its own unticked box, makes the preferences optional and offers Hebrew and Sunday', () => {
  const ids = {
    language: 'babe021d-5c77-449f-a7be-6baaf2a45c14',
    day: 'a76a1572-032b-4d5d-a72a-fd67c520c594',
    weekly: '307e6234-e94e-4d88-b5d0-aab7080be294',
    promotions: 'be4ecbf0-ae6a-4cc5-907c-fa117d8a5ed9',
    launches: '8c7e0b80-acc1-4c3c-b817-85389c9c907b',
  }
  const fields = localize({ slug: 'newsletter-subscription-and-updates-preferences-template', structure: { properties: [
    { id: ids.weekly, type: 'checkbox', name: 'Weekly', required: true },
    { id: ids.promotions, type: 'checkbox', name: 'Promotions', required: true },
    { id: ids.launches, type: 'checkbox', name: 'Launches', required: true },
  ] } }).structure.properties
  const byId = Object.fromEntries(fields.map(field => [field.id, field]))
  expect([ids.weekly, ids.promotions, ids.launches].map(id => byId[id].required)).toEqual([false, false, false])
  expect(byId[ids.language].select.options.map(option => option.name)).toEqual(['עברית', 'ערבית', 'אנגלית', 'רוסית'])
  expect(byId[ids.day].select.options[0].name).toBe('יום ראשון')
  const consent = byId['newsletter-marketing-consent']
  expect(consent).toMatchObject({ type: 'checkbox', required: true })
  expect(consent.default_value).toBeUndefined()
  expect(fields.at(-1).id).toBe('newsletter-marketing-consent')
})

legacy('scholarship-application-form-template')('asks first which scholarship, as buttons, and keeps the graduation year optional', () => {
  const fields = localize({ slug: 'scholarship-application-form-template' }).structure.properties
  const type = fields[1]
  expect(type).toMatchObject({ id: 'scholarship-type', type: 'select', required: true, without_dropdown: true })
  expect(type.select.options.map(option => option.name)).toEqual(['מלגת הצטיינות', 'מלגת סיוע כלכלי', 'מלגת מנהיגות'])
  const year = fields.findIndex(field => field.id === '1adc1188-b78a-43e7-ab42-87056510742d')
  expect(fields[year + 1]).toMatchObject({ id: 'scholarship-graduation-year', type: 'number', required: false })
})

legacy('volunteer-application-form-template')('offers Sunday to Friday and shows the police confirmation note only for a role with minors', () => {
  const fields = localize({ slug: 'volunteer-application-form-template' }).structure.properties
  const byId = Object.fromEntries(fields.map(field => [field.id, field]))
  expect(byId['7146294d-323c-4e09-aef0-40e520132c2a'].multi_select.options.map(option => option.name))
    .toEqual(['יום ראשון', 'יום שני', 'יום שלישי', 'יום רביעי', 'יום חמישי', 'יום שישי'])
  expect(byId['volunteer-minors-contact'].select.options.map(option => option.name)).toEqual(['כן', 'לא'])
  const note = byId['volunteer-minors-note']
  expect(note.hidden).toBe(true)
  expect(note.logic.actions).toEqual(['show-block'])
  expect(note.logic.conditions.children).toEqual([expect.objectContaining({
    identifier: 'volunteer-minors-contact',
    value: expect.objectContaining({ operator: 'equals', value: 'כן' }),
  })])
})

legacy('volunteer-application-form-template')('asks the hours and the commitment, and a guardian\'s details only from an applicant under 18', () => {
  const fields = localize({ slug: 'volunteer-application-form-template' }).structure.properties
  const byId = Object.fromEntries(fields.map(field => [field.id, field]))
  expect(byId['volunteer-time-of-day'].multi_select.options.map(option => option.name)).toEqual(['בוקר', 'אחר הצהריים', 'ערב'])
  expect(byId['volunteer-weekly-hours'].select.options.map(option => option.name)).toEqual(['עד שעתיים', '3 עד 5 שעות', '6 שעות ומעלה'])
  expect(byId['volunteer-commitment'].select.options.map(option => option.name)).toEqual(['פעילות חד-פעמית', 'עד חצי שנה', 'חצי שנה עד שנה', 'שנה ומעלה'])
  expect(byId['volunteer-age-group'].select.options.map(option => option.name)).toEqual(['מתחת ל-18', '18 ומעלה'])
  const underEighteen = [expect.objectContaining({
    identifier: 'volunteer-age-group',
    value: expect.objectContaining({ operator: 'equals', value: 'מתחת ל-18' }),
  })]
  expect(byId['volunteer-guardian-note'].hidden).toBe(true)
  expect(byId['volunteer-guardian-note'].logic.actions).toEqual(['show-block'])
  expect(byId['volunteer-guardian-note'].logic.conditions.children).toEqual(underEighteen)
  for (const id of ['volunteer-guardian-name', 'volunteer-guardian-phone']) {
    expect(byId[id].hidden).toBe(true)
    expect(byId[id].required).toBe(false)
    expect(byId[id].logic.actions).toEqual(['show-block', 'require-answer'])
    expect(byId[id].logic.conditions.children).toEqual(underEighteen)
  }
})

legacy('alumni-testimonial-submission-form-template')('asks how the name appears, keeps the photo consent separate and ends on a required publish consent', () => {
  const fields = localize({ slug: 'alumni-testimonial-submission-form-template' }).structure.properties
  const byId = Object.fromEntries(fields.map(field => [field.id, field]))
  expect(byId['0e2a1939-178d-4dc5-b56d-e63c0427a93d']).toMatchObject({ multi_lines: true, placeholder: 'מה השתנה אצלכם אחרי התוכנית?' })
  expect(byId['testimonial-name-display']).toMatchObject({ type: 'select', required: true, without_dropdown: true })
  expect(byId['testimonial-name-display'].select.options.map(option => option.name)).toEqual(['שם מלא', 'שם פרטי בלבד', 'בלי שם'])
  for (const id of ['testimonial-photo-consent', 'testimonial-publish-consent']) {
    expect(byId[id].default_value, id).toBeUndefined()
  }
  expect(byId['testimonial-photo-consent']).toMatchObject({ type: 'checkbox', required: false })
  expect(byId['testimonial-consent-note'].content).toContain('[כתובת המייל של המוסד]')
  expect(fields.at(-1)).toMatchObject({ id: 'testimonial-publish-consent', type: 'checkbox', required: true })
})

legacy('product-inquiry-and-quote-request-form-template')('keeps delivery addresses and additional inquiry notes as separate text answers', () => {
  const fields = localize({ slug: 'product-inquiry-and-quote-request-form-template' }).structure.properties
  expect(fields.slice(-2)).toMatchObject([
    { id: 'product-inquiry-delivery-address', type: 'text', multi_lines: true },
    { id: 'aa131da0-0c80-4447-989b-9dc531d0241d', type: 'text', multi_lines: true, max_char_limit: '2000' },
  ])
})

legacy('price-quote-form-template')('retains the quote payment option values without a base and leaves customer routing unconfigured', () => {
  const quote = localize({ slug: 'price-quote-form-template' })
  expect(quote.structure.properties.find(field => field.type === 'select').select.options).toEqual([
    { name: 'שוטף + 30', value: 'net30' },
    { name: 'מזומן / מיידי', value: 'cash' },
    { name: 'מקדמה 50% והיתרה בסיום', value: 'advance' },
    { name: 'תשלום לפי אבני דרך', value: 'milestones' },
    { name: 'אחר / לפי סיכום', value: 'other' },
  ])
  expect(quote.structure.signing_flow_enabled).not.toBe(true)
  expect(quote.structure.properties.filter(field => field.type === 'email')).toEqual([
    expect.objectContaining({ id: 'price-quote-customer-email', required: false, hidden: false }),
  ])
})
