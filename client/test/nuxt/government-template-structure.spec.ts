// @vitest-environment nuxt
import { createHash } from 'node:crypto'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { computed, defineComponent, reactive, ref, unref } from 'vue'
import { formyOrganizationRef } from '../../lib/seo/global-jsonld.js'
import { createPinia } from 'pinia'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { compileScript, parse } from '@vue/compiler-sfc'
import templatePageFallbacks, { localCatalogRecords, localizeTemplateForLocale, ownTemplateContentHe, warmTemplateQueries } from '../support/template-content.js'
import { isOwnedTemplateSlug } from '../support/template-ownership.js'
import { useTemplates } from '~/composables/query/useTemplates'
import { buildCreateFormData } from '~/lib/forms/createFlow'
import BlockRenderer from '~/components/open/forms/BlockRenderer.vue'
import TextInput from '~/components/forms/core/TextInput.vue'
import TextAreaInput from '~/components/forms/core/TextAreaInput.vue'
import CheckboxInput from '~/components/forms/core/CheckboxInput.vue'
import { blogPosts } from '~/data/seo/blog-posts'
import routeSource from '~/pages/templates/[slug].vue?raw'

const api = vi.hoisted(() => ({ get: vi.fn(), list: vi.fn() }))
vi.mock('~/api/templates', () => ({ templatesApi: api }))
vi.stubGlobal('useWorkingFormStore', () => ({ openSettingsForField: vi.fn() }))

// The rows the API seeds for these templates.
const seedCatalog = localCatalogRecords()

type Slug = 'form-101' | 'form-5329'
type Row = [idSuffix: string, type: string, name: string]
type Field = {
  id: string
  type: string
  name: string
  required?: boolean
  hidden?: boolean
  multi_lines?: boolean
  multiple?: boolean
  with_time?: boolean
  help?: string
  placeholder?: string
  content?: string
  next_btn_text?: string
  previous_btn_text?: string
  select?: { options: Array<{ id: string; name: string }> }
  multi_select?: { options: Array<{ id: string; name: string }> }
}
const rows: Record<Slug, Row[]> = {
  'form-101': [
    ['header', 'nf-text', 'כותרת הטופס'],
    ['tax-year', 'number', 'שנת המס'],
    ['completion-reason', 'select', 'סיבת מילוי הטופס'],
    ['employer-section', 'nf-text', 'פרטי המעסיק'],
    ['employer-name', 'text', 'שם המעסיק'],
    ['employer-withholding-number', 'text', 'מספר תיק ניכויים'],
    ['employer-address', 'text', 'כתובת המעסיק'],
    ['employer-phone', 'phone_number', 'טלפון המעסיק'],
    ['employee-page-break', 'nf-page-break', 'מעבר לפרטי העובד'],
    ['employee-section', 'nf-text', 'פרטי העובד/ת'],
    ['first-name', 'text', 'שם פרטי'],
    ['last-name', 'text', 'שם משפחה'],
    ['id-number', 'text', 'מספר זהות'],
    ['birth-date', 'date', 'תאריך לידה'],
    ['marital-status', 'select', 'מצב משפחתי'],
    ['residency', 'select', 'תושבות'],
    ['email', 'email', 'אימייל'],
    ['phone', 'phone_number', 'טלפון נייד'],
    ['address', 'text', 'כתובת מגורים'],
    ['family-page-break', 'nf-page-break', 'מעבר להכנסות ומשפחה'],
    ['family-section', 'nf-text', 'ילדים והכנסות'],
    ['has-children', 'checkbox', 'יש לי ילדים שטרם מלאו להם 19 בשנת המס'],
    ['children', 'text', 'פרטי הילדים'],
    ['employment-start', 'date', 'תאריך תחילת העבודה או קבלת הקצבה'],
    ['income-type', 'select', 'סוג ההכנסה ממעסיק זה'],
    ['additional-income-sources', 'select', 'הכנסות נוספות'],
    ['additional-income', 'text', 'פירוט הכנסות נוספות'],
    ['spouse-details', 'text', 'פרטי בן/בת זוג'],
    ['reliefs-page-break', 'nf-page-break', 'מעבר להקלות ותיאום מס'],
    ['reliefs-section', 'nf-text', 'הקלות, שינויים ותיאום מס'],
    ['changes', 'text', 'שינויים במהלך השנה'],
    ['tax-reliefs', 'text', 'בקשה לפטור או זיכוי ממס'],
    ['request-tax-coordination', 'checkbox', 'אני מבקש/ת תיאום מס עבור הכנסה נוספת'],
    ['tax-coordination-details', 'text', 'פירוט לבקשת תיאום מס'],
    ['attachment-files', 'files', 'צירוף מסמכים'],
    ['declaration-page-break', 'nf-page-break', 'מעבר להצהרה'],
    ['declaration', 'nf-text', 'הצהרה'],
    ['fill-date', 'date', 'תאריך מילוי הטופס'],
    ['signature', 'text', 'אישור בשם מלא'],
  ],
  'form-5329': [
    ['header', 'nf-text', 'כותרת הטופס'],
    ['report-reason', 'select', 'למה ממלאים את הטופס'],
    ['identity-page-break', 'nf-page-break', 'מעבר לפרטים המזהים'],
    ['identity-section', 'nf-text', 'פרטים מזהים'],
    ['id-number', 'text', 'מספר זהות'],
    ['last-name', 'text', 'שם משפחה'],
    ['first-name', 'text', 'שם פרטי'],
    ['father-name', 'text', 'שם האב'],
    ['mother-name', 'text', 'שם האם'],
    ['phone', 'phone_number', 'מספר טלפון נייד'],
    ['email', 'email', 'דוא"ל'],
    ['address', 'text', 'כתובת מגורים, כולל מיקוד'],
    ['mailing-address', 'text', 'כתובת למשלוח דואר'],
    ['marital-status', 'select', 'מצב משפחתי'],
    ['children-count', 'number', 'מספר ילדים מתחת לגיל 19'],
    ['residency', 'select', 'תושבות'],
    ['registered-spouse', 'select', 'בן הזוג הרשום (לזוג נשוי)'],
    ['spouse-page-break', 'nf-page-break', 'מעבר לפרטי בן/בת הזוג'],
    ['spouse-section', 'nf-text', 'פרטים מזהים של בן/בת הזוג'],
    ['spouse-id-number', 'text', 'מספר זהות של בן/בת הזוג'],
    ['spouse-last-name', 'text', 'שם משפחה של בן/בת הזוג'],
    ['spouse-first-name', 'text', 'שם פרטי של בן/בת הזוג'],
    ['spouse-father-name', 'text', 'שם האב של בן/בת הזוג'],
    ['spouse-mother-name', 'text', 'שם האם של בן/בת הזוג'],
    ['spouse-residency', 'select', 'תושבות בן/בת הזוג'],
    ['business-page-break', 'nf-page-break', 'מעבר לעסק'],
    ['business-section', 'nf-text', 'עצמאי'],
    ['business-manager', 'select', 'העסק מנוהל על ידי'],
    ['estimated-turnover', 'number', 'מחזור עסקי משוער (ש"ח)'],
    ['small-business', 'checkbox', 'בעל עסק קטן'],
    ['business-name', 'text', 'שם העסק'],
    ['business-opening-date', 'date', 'תאריך פתיחת העסק'],
    ['vat-number', 'text', 'מספר עוסק במע"מ'],
    ['business-withholding-file', 'text', 'מספר תיק ניכויים של העסק'],
    ['occupation', 'text', 'תיאור העיסוק'],
    ['business-address', 'text', 'כתובת העסק'],
    ['business-phone', 'phone_number', 'טלפון העסק'],
    ['business-rental', 'text', 'שכירות העסק'],
    ['storage', 'text', 'מחסן'],
    ['weekly-hours', 'number', 'שעות עבודה בממוצע בשבוע'],
    ['monthly-income', 'number', 'הכנסה חודשית ממוצעת (ש"ח)'],
    ['withholding-page-break', 'nf-page-break', 'מעבר לתיק ניכויים'],
    ['withholding-section', 'nf-text', 'פרטים לצורך פתיחת תיק ניכויים'],
    ['withholding-start-date', 'date', 'תאריך תחילת פעילות בניכויים'],
    ['employer-status', 'select', 'מעסיק/ה עובדים?'],
    ['employees-count', 'number', 'מספר העובדים'],
    ['estimated-102', 'number', 'חיוב 102 משוער (ש"ח)'],
    ['suppliers-count', 'number', 'מספר נותני שירותים או ספקים'],
    ['withholding-activity', 'select', 'בלי עובדים: סוג הפעילות'],
    ['holdings-page-break', 'nf-page-break', 'מעבר למניות ושותפויות'],
    ['holdings-section', 'nf-text', 'בעל מניות או שותף'],
    ['holdings', 'text', 'מניות ושותפויות'],
    ['salary-page-break', 'nf-page-break', 'מעבר לעבודה כשכיר/ה'],
    ['salary-section', 'nf-text', 'שכיר'],
    ['employer-1-name', 'text', 'שם המעסיק'],
    ['employer-1-address', 'text', 'כתובת המעסיק'],
    ['employer-1-start-year', 'number', 'שנת התחלה אצל המעסיק'],
    ['employer-1-income', 'number', 'סך ההכנסות מהמעסיק בשנה הקודמת (ש"ח)'],
    ['employer-2-name', 'text', 'שם המעסיק השני (אם יש)'],
    ['employer-2-address', 'text', 'כתובת המעסיק השני'],
    ['employer-2-start-year', 'number', 'שנת התחלה אצל המעסיק השני'],
    ['employer-2-income', 'number', 'סך ההכנסות מהמעסיק השני בשנה הקודמת (ש"ח)'],
    ['spouse-employers', 'text', 'המעסיקים של בן/בת הזוג'],
    ['assets-page-break', 'nf-page-break', 'מעבר לנדל"ן ולכלי רכב'],
    ['assets-section', 'nf-text', 'נדל"ן וכלי רכב'],
    ['real-estate', 'text', 'נדל"ן'],
    ['vehicles', 'text', 'כלי רכב'],
    ['notes-page-break', 'nf-page-break', 'מעבר להערות ולמסמכים'],
    ['notes-section', 'nf-text', 'הערות ומסמכים'],
    ['notes', 'text', 'עיסוקים בשנתיים האחרונות ומקורות הכנסה אחרים'],
    ['attachment-files', 'files', 'מסמכים לצירוף'],
    ['declaration-page-break', 'nf-page-break', 'מעבר לאישור'],
    ['declaration', 'nf-text', 'אישור הפרטים'],
    ['bank-partners', 'text', 'שותפים לחשבון הבנק (אם יש)'],
    ['fill-date', 'date', 'תאריך מילוי השאלון'],
    ['declaration-acknowledged', 'checkbox', 'אישור הצהרה'],
    ['signature', 'text', 'אישור בשם מלא'],
  ],
}
const required: Record<Slug, string[]> = {
  'form-101': ['first-name', 'last-name', 'id-number', 'email', 'signature'],
  'form-5329': ['id-number', 'last-name', 'first-name', 'declaration-acknowledged', 'signature'],
}
const multiline: Record<Slug, string[]> = {
  'form-101': ['children', 'additional-income', 'spouse-details', 'changes', 'tax-reliefs', 'tax-coordination-details'],
  'form-5329': ['business-rental', 'storage', 'holdings', 'spouse-employers', 'real-estate', 'vehicles', 'notes'],
}
const slugs = Object.keys(rows) as Slug[]
// Overlaying the Hebrew fields on a compact, absent, reordered or relabelled
// base applies only while a template is legacy: a Formy-owned file is the
// whole record. Those cases run only then; the list, detail and content
// cases run for both.
const legacy = (slug: Slug) => it.runIf(!isOwnedTemplateSlug(slug))

// The list cases load the card index; warm it here so the first one does not
// time out on a cold import.
beforeAll(() => warmTemplateQueries(slugs, { cards: true }))

const overrides = ownTemplateContentHe
// Re-pinned 2026-10-17 (SEO #30) for one deliberate change: the typed-name
// field's label became "אישור בשם מלא", as in forms 116, 119, 250, 501, 1345 and 1346.
// form-5329 re-pinned 2026-11-06 (A5): the questionnaire now follows the official
// form's sections א to ט (edition 8.2017), with no tax-year or foreign-asset fields.
const copyHashes: Record<Slug, string> = {
  'form-101': 'aa7737b80fbc7a80c1376379f25c429fd98280040eb262ff2d24b89355c3633d',
  'form-5329': 'bb3a7302d752aaff7534a31641a9980e11572cbc99d427870cbda99ae99246c8',
}
// A numeric field each questionnaire renders, with a value to type into it.
const numericField: Record<Slug, [idSuffix: string, value: string]> = {
  'form-101': ['tax-year', '2026'],
  'form-5329': ['children-count', '2'],
}
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))
const wrappers: ReturnType<typeof mount>[] = []
const clients: QueryClient[] = []

function assertFields(slug: Slug, fields: Field[]) {
  expect(fields.map(p => [p.id, p.type, p.name])).toEqual(rows[slug].map(([id, type, name]) => [`${slug}-${id}`, type, name]))
  expect(new Set(fields.map(p => p.id)).size).toBe(fields.length)
  expect(fields.every(p => typeof p.required === 'boolean' && p.hidden === false)).toBe(true)
  expect(fields.filter(p => p.required).map(p => p.id)).toEqual(required[slug].map(id => `${slug}-${id}`))
  expect(fields.filter(p => p.multi_lines).map(p => p.id)).toEqual(multiline[slug].map(id => `${slug}-${id}`))
  expect(fields.filter(p => p.type === 'signature')).toEqual([])
  expect(fields.find(p => p.id === `${slug}-signature`)).toMatchObject({
    type: 'text', required: true, multi_lines: false, help: expect.stringContaining('הקלדת שם'),
  })
  expect(fields.find(p => p.type === 'files')).toMatchObject({ type: 'files', multiple: true, required: false })
  for (const p of fields) {
    if (p.type === 'date') expect(p.with_time).toBe(false)
    if (p.type !== 'select' && p.type !== 'multi_select') continue
    const options = p[p.type]?.options || []
    expect(options.length, p.id).toBeGreaterThan(1)
    expect(options.every(o => typeof o.id === 'string' && o.id.length > 0 && o.name.length > 0), p.id).toBe(true)
    expect(new Set(options.map(o => o.id)).size, p.id).toBe(options.length)
  }
}

function mountDetail(slug: Slug, directCreate: boolean) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
  const wrapper = mount(defineComponent({
    setup() {
      return { query: useTemplates().detail(() => slug, {
        // Match the page's synchronous transform and the create route's lazy transform.
        transform: directCreate
          ? template => Promise.resolve(localizeTemplateForLocale(template, 'he'))
          : template => localizeTemplateForLocale(template, 'he'),
      }) }
    },
    template: '<div />',
  }), { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } })
  wrappers.push(wrapper)
  clients.push(client)
  return wrapper.vm.query
}

beforeEach(() => vi.clearAllMocks())
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  clients.splice(0).forEach(client => client.clear())
})

describe('detailed government preparation questionnaires', () => {
  it.each(slugs)('authors all detailed %s rows independently of the base', (slug) => {
    assertFields(slug, overrides[slug].structure.properties)
  })

  it.each(slugs)('preserves every authored %s prompt and option, except corrected signing help', (slug) => {
    const fields: Field[] = overrides[slug].structure.properties
    const copy = fields.map((p, index) => ({
      name: p.name, help: index === fields.length - 1 ? undefined : p.help,
      placeholder: p.placeholder, content: p.content, next_btn_text: p.next_btn_text,
      previous_btn_text: p.previous_btn_text, options: (p.select || p.multi_select)?.options?.map(o => o.name),
    }))
    expect(createHash('sha256').update(JSON.stringify(copy)).digest('hex')).toBe(copyHashes[slug])
  })

  for (const slug of slugs) {
    it.each(['api', 'local'])('localizes the actual list query for ' + slug + ' from %s catalog data', async (source) => {
      api.list.mockResolvedValue(source === 'api' ? clone(seedCatalog.filter(entry => entry.slug === slug)) : [])
      const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
      const wrapper = mount(defineComponent({
        setup() {
          return { query: useTemplates().list({ params: { public_only: true } }) }
        },
        template: '<div />',
      }), { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } })
      wrappers.push(wrapper)
      clients.push(client)
      await vi.waitFor(() => expect(wrapper.vm.query.isSuccess.value).toBe(true))
      const matches = wrapper.vm.query.data.value.filter(template => template.slug === slug)
      expect(matches).toHaveLength(1)
      assertFields(slug, localizeTemplateForLocale(matches[0], 'he').structure.properties)
      expect(api.list).toHaveBeenCalledWith({ public_only: true })
    })

    legacy(slug).each(['compact', 'seed', 'absent', 'reordered', 'legacy'] as const)(
      `localizes ${slug} against a %s base without positional inheritance`, (variant) => {
        const base = clone(templatePageFallbacks[slug])
        const seed = seedCatalog.find(entry => entry.slug === slug)!
        const variants = {
          compact: base,
          seed,
          absent: { slug },
          reordered: { ...base, structure: { ...base.structure, properties: [...base.structure.properties].reverse() } },
          legacy: { ...base, structure: { ...base.structure, properties: base.structure.properties.map(p => ({ ...p, id: `legacy-${p.id}` })) } },
        }
        const localized = localizeTemplateForLocale(clone(variants[variant]), 'he')
        assertFields(slug, localized.structure.properties)
        expect(localized.structure).toMatchObject({ language: 'he', layout_rtl: true })
        expect(localized.structure.description).toContain('הכנה')
        expect(localized.structure.submitted_text).toContain('בנפרד')
      },
    )

    for (const directCreate of [false, true]) {
      it.each(['api', 'fallback'])(`uses actual detail query (${slug}, direct-create=${directCreate}, %s)`, async (source) => {
        if (source === 'api') api.get.mockResolvedValue(clone(seedCatalog.find(entry => entry.slug === slug)))
        else api.get.mockRejectedValue({ statusCode: 404 })
        const query = mountDetail(slug, directCreate)
        await vi.waitFor(() => expect(query.isSuccess.value).toBe(true))
        expect(api.get).toHaveBeenCalledWith(slug, {})
        assertFields(slug, query.data.value.structure.properties)
        if (directCreate) {
          const form = buildCreateFormData({
            baseFormData: { visibility: 'draft' },
            structure: clone(query.data.value.structure),
            sourceTemplate: slug, preserveStructureStyle: true, seedImage: false,
          })
          assertFields(slug, form.properties)
          expect(form.template_source.slug).toBe(slug)
          expect(form.visibility).toBe('draft')
        }
      })
    }
  }

  it.each(slugs)('renders actual %s preparation inputs and records a typed name, not a signature pad', async (slug) => {
    const structure = localizeTemplateForLocale(templatePageFallbacks[slug], 'he').structure
    const [numericId, numericValue] = numericField[slug]
    const suffixes = [numericId, 'id-number', 'signature', ...multiline[slug],
      ...(slug === 'form-101' ? ['employer-name'] : ['declaration-acknowledged'])]
    const fields: Field[] = structure.properties.filter(p => suffixes.some(id => p.id === `${slug}-${id}`))
    const answers = reactive<Record<string, unknown>>(Object.fromEntries(fields.map(p => [p.id, p.type === 'checkbox' ? false : ''])))
    const formManager = { form: answers, config: ref({ ...structure, presentation_style: 'classic' }), strategy: ref({}), darkMode: ref(false) }
    const wrapper = mount(defineComponent({
      components: { BlockRenderer },
      setup: () => ({ fields, formManager }),
      template: '<div><BlockRenderer v-for="field in fields" :key="field.id" :block="field" :form-manager="formManager" /></div>',
    }), {
      global: {
        plugins: [createPinia()],
        components: { TextInput, TextAreaInput, CheckboxInput },
        stubs: {
          InputWrapper: { template: '<div><slot /></div>' },
          InputLabel: { props: ['label'], template: '<label>{{ label }}</label>' },
          InputHelp: true, UIcon: true, UButton: true, UTooltip: true, USkeleton: true,
        },
      },
    })
    wrappers.push(wrapper)
    const numeric = wrapper.get(`input[name="${slug}-${numericId}"]`)
    expect(numeric.attributes('inputmode')).toBe('decimal')
    expect(numeric.attributes('pattern')).toBe('-?[0-9]*[.,]?[0-9]*')
    await numeric.setValue(numericValue)
    expect(answers[`${slug}-${numericId}`]).toBe(numericValue)
    const identity = wrapper.get(`input[name="${slug}-id-number"]`)
    expect(identity.attributes('type')).toBe('text')
    await identity.setValue('001234567')
    expect(answers[`${slug}-id-number`]).toBe('001234567')
    const name = wrapper.get(`input[name="${slug}-signature"]`)
    expect(name.attributes('type')).toBe('text')
    await name.setValue('שם לדוגמה')
    expect(answers[`${slug}-signature`]).toBe('שם לדוגמה')
    for (const id of multiline[slug]) {
      await wrapper.get(`textarea[name="${slug}-${id}"]`).setValue('פרטים לדוגמה\nשורה נוספת')
      expect(answers[`${slug}-${id}`]).toBe('פרטים לדוגמה\nשורה נוספת')
    }
    if (slug === 'form-5329') {
      const checkbox = wrapper.get(`input[name="${slug}-declaration-acknowledged"]`)
      expect(checkbox.attributes('type')).toBe('checkbox')
      expect(checkbox.attributes('required')).toBeDefined()
      await checkbox.setValue(true)
      expect(answers[`${slug}-declaration-acknowledged`]).toBe(true)
    }
    expect(wrapper.find('canvas').exists()).toBe(false)
    expect(wrapper.findComponent({ name: 'SignatureInput' }).exists()).toBe(false)
  })

  it('does not reuse option IDs for a different marital state or income category', () => {
    const fields101: Field[] = localizeTemplateForLocale(templatePageFallbacks['form-101'], 'he').structure.properties
    const fields5329: Field[] = localizeTemplateForLocale(templatePageFallbacks['form-5329'], 'he').structure.properties
    expect(fields101.find(p => p.id === 'form-101-marital-status')?.select?.options).toEqual([
      { id: 'm1', name: 'רווק/ה' }, { id: 'm2', name: 'נשוי/אה' }, { id: 'm3', name: 'גרוש/ה' },
      { id: 'm4', name: 'אלמן/ה' }, { id: 'm-separated', name: 'פרוד/ה' },
    ])
    expect(fields5329.find(p => p.id === 'form-5329-marital-status')?.select?.options).toEqual([
      { id: 'm1', name: 'רווק/ה' }, { id: 'm2', name: 'נשוי/אה' }, { id: 'm3', name: 'גרוש/ה' },
      { id: 'm4', name: 'אלמן/ה' }, { id: 'm-separated', name: 'פרוד/ה' },
    ])
    expect(fields101.find(p => p.id === 'form-101-income-type')?.select?.options).toEqual([
      { id: 'i1', name: 'משכורת חודשית' }, { id: 'i-daily', name: 'שכר יומי' },
      { id: 'i2', name: 'משכורת נוספת' }, { id: 'i3', name: 'קצבה' }, { id: 'i5', name: 'אחר' },
    ])
  })

  it('keeps5329 preparation copy consistent across localized, fallback and schema surfaces', () => {
    const localized = localizeTemplateForLocale(templatePageFallbacks['form-5329'], 'he')
    const descriptor = parse(routeSource).descriptor
    const statements = compileScript(descriptor, { id: 'government-preparation' }).scriptSetupAst || []
    const names = ['form5329HowToJsonLd', 'form5329ServiceJsonLd', 'form5329PageSections']
    const bindings = names.map(name => {
      const node = statements.find(statement => statement.type === 'VariableDeclaration'
        && statement.declarations.some(entry => entry.id.type === 'Identifier' && entry.id.name === name))
      if (!node || node.start == null || node.end == null) throw new Error(`Missing ${name}`)
      return descriptor.scriptSetup!.content.slice(node.start, node.end)
    })
    const schemas = new Function('computed', 'unref', 'isForm5329Template', 'templateCanonicalUrl', 'seoOrigin', 'formyOrganizationRef',
      `${bindings.join('\n')}; return [${names.map(name => `unref(${name})`).join(',')}]`,
    )(computed, unref, ref(true), ref('https://formy.co.il/templates/form-5329'), ref('https://formy.co.il'), formyOrganizationRef)
    // The form 5329 explainer was merged into this page on 2026-11-06
    // (docs/seo/decision-log/2026-11-06-helpful-content-forms-250-and-5329.md).
    expect(blogPosts.some(post => post.slug === 'form-5329-explained')).toBe(false)
    for (const value of [localized, templatePageFallbacks['form-5329'], ...schemas]) {
      expect(JSON.stringify(value)).not.toMatch(/חתימה דיגיטלית|עם הכנסות, נכסים וחתימה|וחתמו על ההצהרה|עם חתימה ו-PDF/)
    }
    expect(schemas[0].step.at(-1).text).toContain('ההמשך הרשמי נפרד מ-Formy')
    const serviceSection = schemas[2].find(section => section.id === '#form-5329-pdf-download')
    expect(serviceSection.description).toContain('עמוד השירות')
    expect(serviceSection.description).not.toContain('קישור ישיר')
    expect(localized.description).toContain('הקלדת שם')
    expect(localized.download_url).toBe('https://www.gov.il/he/service/itc5329')
    // An owned file leaves an unset field out rather than null.
    expect(localized.fill_cta_url ?? null).toBeNull()
    expect(localizeTemplateForLocale(templatePageFallbacks['form-101'], 'he').fill_cta_url)
      .toBe('/templates/industries/human_resources_forms')
  })

  it('describes the5329 official service as a web page, not verified PDF bytes or a Formy government service', () => {
    const descriptor = parse(routeSource).descriptor
    const source = descriptor.scriptSetup!.content
    const statements = compileScript(descriptor, { id: 'government-service-link' }).scriptSetupAst || []
    const declaration = statements.find(node => node.type === 'VariableDeclaration'
      && node.declarations.some(entry => entry.id.type === 'Identifier' && entry.id.name === 'templateCreativeWorkJsonLd'))
    if (!declaration || declaration.start == null || declaration.end == null) throw new Error('Missing CreativeWork binding')
    const binding = source.slice(declaration.start, declaration.end)
    const start = binding.indexOf('if (isForm5329Template.value)')
    const end = binding.indexOf('if (isCourseEvaluationTemplate.value)', start)
    if (start < 0 || end < 0) throw new Error('Missing5329 CreativeWork branch')
    const official = overrides['form-5329'].download_url
    const schema = new Function('isForm5329Template', 'baseSchema', 'withTaxYear', 'form5329SeoKeywords',
      'templateDownloadAbsoluteUrl', 'templateDownloadLabel', 'templateFillCtaLabel', 'templateCanonicalUrl',
      binding.slice(start, end),
    )(ref(true), {}, (text: string) => text, [], ref(official), ref('מקור רשמי'), ref('שאלון הכנה'), ref('/templates/form-5329'))
    expect(schema['@type']).not.toContain('GovernmentService')
    expect(schema.subjectOf).toEqual({ '@type': 'WebPage', name: 'עמוד השירות הרשמי לטופס 5329', url: official })
    expect(schema.encoding).toBeUndefined()
    expect(schema.potentialAction.map(action => action['@type'])).toEqual(['ViewAction', 'CreateAction'])
    expect(JSON.stringify(schema)).not.toContain('application/pdf')
  })
})
