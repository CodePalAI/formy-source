// @vitest-environment nuxt
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { getTemplatePageFallback, localizeTemplateForLocale, warmTemplateQueries } from '../support/template-content.js'
import { useTemplates } from '~/composables/query/useTemplates'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix'
import page from '../../data/templates/pages/form-6101.json'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('~/api/templates', () => ({ templatesApi: api }))

const slug = 'form-6101'
const PREFIX = 'f6101-'
// PlanPolicy::fieldCount skips every nf- block.
const FREE_FIELD_LIMIT = FALLBACK_PLAN_MATRIX.tiers.free.limits.fields_per_form
const COUNTED_FIELDS = 27
const OPEN = 'לפתוח תיק עצמאי'
const UPDATE = 'לעדכן פרטים בתיק קיים'
const CLOSE = 'לסגור את תיק העצמאי'
// The page's h2 ids, in order. The hub's cards link three of them.
const SECTION_IDS = [
  'form-6101-which-route',
  'form-6101-contents',
  'form-6101-example',
  'form-6101-advances',
  'form-6101-standing-order',
  'form-6101-penalties',
  'form-6101-changes-closing',
  'form-6101-mistakes',
  'form-6101-accountant',
  'form-6101-formy',
]

beforeAll(() => warmTemplateQueries(slug))

const base = getTemplatePageFallback(slug)

const byId = (fields, id) => fields.find(field => field.id === `${PREFIX}${id}`)
const optionNames = field => field.select.options.map(option => option.name)
const conditionValues = field => field.logic.conditions.children.map(child => [child.identifier, child.value.value])

describe('form 6101 preparation questionnaire', () => {
  it('stays within the Free plan as PlanPolicy counts fields', () => {
    const fields = localizeTemplateForLocale(base, 'he').structure.properties
    const ids = fields.map(field => field.id)

    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every(id => id.startsWith(PREFIX))).toBe(true)
    // A field must never take an anchor the hub links to.
    expect(ids.filter(id => SECTION_IDS.includes(id))).toEqual([])

    const counted = fields.filter(field => !field.type.startsWith('nf-'))
    expect(counted).toHaveLength(COUNTED_FIELDS)
    expect(counted.length).toBeLessThanOrEqual(FREE_FIELD_LIMIT)
    expect(fields.filter(field => field.type === 'nf-page-break')).toHaveLength(4)
    for (const field of counted) {
      expect(['text', 'select', 'phone_number', 'email', 'date', 'number', 'checkbox']).toContain(field.type)
      expect(typeof field.required).toBe('boolean')
      expect(field.name).toMatch(/[\u0590-\u05ff]/)
    }
  })

  it('asks for no upload, signature, payment or bank detail', () => {
    const fields = base.structure.properties
    expect(fields.filter(field => ['files', 'signature', 'payment'].includes(field.type))).toEqual([])
    expect(fields.filter(field => /payment/i.test(field.type))).toEqual([])

    const asked = fields
      .filter(field => !field.type.startsWith('nf-'))
      .map(field => `${field.name} ${field.help || ''} ${field.placeholder || ''}`)
      .join('\n')
    expect(asked).not.toMatch(/חשבון בנק|מספר חשבון|סניף הבנק|כרטיס אשראי|מספר כרטיס|IBAN/)
  })

  it('says on the first screen and after sending that it files nothing', () => {
    const [first] = base.structure.properties
    expect(first.type).toBe('nf-text')
    expect(first.content).toContain('אינו מגיש דבר לביטוח הלאומי')
    expect(first.content).toContain('אינו הטופס של הביטוח הלאומי')
    expect(base.structure.submitted_text).toContain('זו אינה הגשה לביטוח הלאומי')
    expect(base.structure.layout_rtl).toBe(true)
    expect(base.structure.auto_save).toBe(false)
  })

  it('keeps the ID number optional and ends with a typed name and one acknowledgment', () => {
    const fields = base.structure.properties

    const idNumber = byId(fields, 'id-number')
    // A text field keeps a leading zero; a number field would drop it.
    expect(idNumber).toMatchObject({ type: 'text', required: false, max_char_limit: 9 })
    expect(idNumber.help).toContain('אפשר להשאיר ריק')

    expect(byId(fields, 'typed-name')).toMatchObject({ type: 'text', required: true, name: 'אישור בשם מלא' })
    expect(byId(fields, 'typed-name').help).toContain('זו אינה חתימה')
    expect(byId(fields, 'files-nothing-ack')).toMatchObject({
      type: 'checkbox', required: true, name: 'הבנתי שהשאלון אינו מגיש דבר לביטוח הלאומי',
    })

    const counted = fields.filter(field => !field.type.startsWith('nf-')).map(field => field.id)
    expect(counted.slice(-2)).toEqual([`${PREFIX}typed-name`, `${PREFIX}files-nothing-ack`])
    expect(fields.filter(field => field.type === 'checkbox')).toHaveLength(1)
  })

  it('shows the opening, update and closing questions only to who chose them', () => {
    const fields = base.structure.properties
    const job = `${PREFIX}job`

    expect(byId(fields, 'job')).toMatchObject({ type: 'select', required: true })
    expect(optionNames(byId(fields, 'job'))).toEqual([OPEN, UPDATE, CLOSE])

    expect(conditionValues(byId(fields, 'start-date'))).toEqual([[job, OPEN]])
    expect(conditionValues(byId(fields, 'change-details'))).toEqual([[job, UPDATE]])
    expect(conditionValues(byId(fields, 'end-date'))).toEqual([[job, CLOSE]])
    for (const id of ['start-date', 'change-details', 'end-date']) {
      expect(byId(fields, id).logic.actions).toEqual(['show-block', 'require-answer'])
    }
    expect(conditionValues(byId(fields, 'deductions-file'))).toEqual([[`${PREFIX}stopped-employing`, 'כן']])

    // Only answers open the hidden fields, and a hidden field is never required by itself.
    for (const field of fields.filter(field => field.hidden)) {
      expect(field.logic.actions[0]).toBe('show-block')
      if (field.type !== 'nf-text') expect(field.required).toBe(false)
    }
  })
})

describe('form 6101 page', () => {
  it('links the sections the page navigation and the steps name', () => {
    const description = base.description

    expect(page.page_sections.map(section => section.id)).toEqual(SECTION_IDS)
    const positions = SECTION_IDS.map(id => description.indexOf(`<h2 id="${id}"`))
    expect(positions.every(position => position >= 0)).toBe(true)
    expect([...positions].sort((a, b) => a - b)).toEqual(positions)

    expect(page.howto.steps.length).toBeGreaterThanOrEqual(3)
    expect(page.howto.steps.length).toBeLessThanOrEqual(6)
    for (const step of page.howto.steps) expect(SECTION_IDS).toContain(step.section)
  })

  it('cites only National Insurance pages, each read on 12 November 2026', () => {
    expect(page.sources.length).toBeGreaterThan(0)
    for (const source of page.sources) {
      expect(source.url.startsWith('https://www.btl.gov.il/')).toBe(true)
      expect(source.accessed).toBe('2026-11-12')
      expect(source.publisher).toBe('הביטוח הלאומי')
    }
    const urls = page.sources.map(source => source.url)
    expect(new Set(urls).size).toBe(urls.length)

    expect(page.official_source.url.startsWith('https://www.btl.gov.il/')).toBe(true)
    expect(page.official_source.publisher).toBe('הביטוח הלאומי')
    // No online_service: the hero offers National Insurance's PDF and then Formy's
    // questionnaire, as on the form 250 and 5329 pages. The online form and the
    // joint opening are plain links in the text, never dated.
    expect(page).not.toHaveProperty('online_service')
    const onlineForm = 'href="https://govforms.gov.il/mw/forms/T6101@btl.gov.il"'
    const jointOpening = 'href="https://www.gov.il/he/service/request-open-exempt-dealer-via-internet"'
    const section = id => base.description.split(/(?=<h2 )/).find(part => part.startsWith(`<h2 id="${id}"`))
    expect(section('form-6101-which-route')).toContain(onlineForm)
    expect(section('form-6101-which-route')).toContain(jointOpening)
    expect(section('form-6101-changes-closing')).toContain(onlineForm)
    const answers = base.questions.map(item => item.answer).join('\n')
    expect(answers).toContain(onlineForm)
    expect(answers).toContain(jointOpening)
    expect(`${base.description}\n${answers}`).not.toMatch(/(T6101@btl\.gov\.il|request-open-exempt-dealer-via-internet)">[^<]*<\/a>\s*\(נקרא/)

    // No author field: the byline comes from the page component, and the brief records the author.
    for (const data of [base, page]) {
      expect(data).not.toHaveProperty('author')
      expect(data).not.toHaveProperty('byline')
    }

    // The download is the template's field, and it is National Insurance's own file.
    expect(page).not.toHaveProperty('download_url')
    expect(page).not.toHaveProperty('download_label')
    expect(base.download_url.startsWith('https://www.btl.gov.il/')).toBe(true)
    expect(base.download_url.endsWith('/T6101.pdf')).toBe(true)
    expect(base.download_label).toBe('הורדת טופס 6101 PDF מאתר הביטוח הלאומי')

    // The button names the questionnaire, and the body names the button the page shows.
    expect(page).not.toHaveProperty('fill_cta_label')
    expect(base.fill_cta_label).toBe('יצירת שאלון הכנה לטופס 6101 ב-Formy')
    expect(base.description).toContain(`לוחצים "${base.fill_cta_label}"`)
    expect(base.description).not.toContain('"שימוש בתבנית"')
  })

  it.each(['api', 'fallback'])('resolves the actual detail query through %s', async (source) => {
    if (source === 'fallback') api.get.mockRejectedValue({ statusCode: 404 })
    else api.get.mockResolvedValue(base)
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const Harness = defineComponent({
      setup: () => ({ detail: useTemplates().detail(slug, {
        transform: value => localizeTemplateForLocale(value, 'he'),
      }) }),
      template: '<div />',
    })
    const wrapper = mount(Harness, { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } })
    try {
      await vi.waitFor(() => expect(wrapper.vm.detail.isSuccess.value).toBe(true))
      const result = wrapper.vm.detail.data.value
      expect(result.slug).toBe(slug)
      expect(result.name).toBe('שאלון הכנה לטופס 6101 (דין וחשבון רב שנתי)')
      expect(result.structure.properties.map(field => field.id)).toEqual(base.structure.properties.map(field => field.id))
      expect(result.types).toEqual(['report_forms', 'registration_forms'])
      expect(result.industries).toEqual(['financial_forms'])
      expect(result.related_templates[0]).toBe('form-5329')
    }
    finally {
      wrapper.unmount()
      client.clear()
    }
  })
})
