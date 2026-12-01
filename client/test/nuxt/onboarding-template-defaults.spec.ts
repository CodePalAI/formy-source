// @vitest-environment nuxt
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import content from '~/data/templates/content/employee-onboarding-form-template.json'
import { initForm } from '~/composables/forms/initForm.js'
import { useTemplates } from '~/composables/query/useTemplates'
import { buildCreateFormData } from '~/lib/forms/createFlow.js'
import { isFormyOwned } from '~/lib/templates/formy-owned.js'
import { templateContentFileError } from '~/lib/templates/template-content-files.mjs'
import { localizeTemplateForLocale, warmTemplateQueries } from '../support/template-content.js'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('~/api/templates', () => ({ templatesApi: api }))

const SLUG = 'employee-onboarding-form-template'
const template = content.template
const structure = template.structure

type Option = { id: string, name: string }
type Condition = { identifier: string, value: { operator: string, value?: unknown, property_meta: { id: string, type: string } } }
type Field = {
  id: string, type: string, name: string, required?: boolean, hidden?: boolean, help?: string, content?: string,
  without_dropdown?: boolean, select?: { options: Option[] },
  logic?: { conditions: { operatorIdentifier: string, children: Condition[] }, actions: string[] },
}
const fields = structure.properties as Field[]
const byId = (id: string) => fields.find(field => field.id === id)!
const inputs = fields.filter(field => !field.type.startsWith('nf-'))
const plain = (html: string) => html.replace(/<[^>]+>/g, ' ')
// Every text the new hire can see in the form, the closing and thank-you texts included.
const formTexts = () => fields.flatMap(field => [field.name, field.help, field.content].filter(Boolean) as string[])
  .concat([structure.submitted_text, structure.closed_text, structure.max_submissions_reached_text])

// The Formy-original form (revamped 2026-10-14), in the order the new hire meets it. The logic keys on
// these ids, and the page, its FAQ and the template video describe these blocks, so changing one is a
// deliberate edit of all of them.
const FIELDS = [
  ['eon-welcome', 'nf-text'],
  ['eon-first-name', 'text'],
  ['eon-last-name', 'text'],
  ['eon-mobile-phone', 'phone_number'],
  ['eon-email', 'email'],
  ['eon-role', 'text'],
  ['eon-start-date', 'date'],
  ['eon-age', 'select'],
  ['eon-minor-note', 'nf-text'],
  ['eon-page-pay', 'nf-page-break'],
  ['eon-pay-heading', 'nf-text'],
  ['eon-bank-name', 'text'],
  ['eon-bank-branch', 'text'],
  ['eon-bank-account', 'text'],
  ['eon-pension', 'select'],
  ['eon-pension-fund', 'text'],
  ['eon-page-first-day', 'nf-page-break'],
  ['eon-first-day-heading', 'nf-text'],
  ['eon-emergency-name', 'text'],
  ['eon-emergency-phone', 'phone_number'],
  ['eon-first-day-needs', 'text'],
  ['eon-privacy-notice', 'nf-text'],
]

const REQUIRED = [
  'eon-first-name', 'eon-last-name', 'eon-mobile-phone', 'eon-role', 'eon-age',
  'eon-bank-name', 'eon-bank-branch', 'eon-bank-account', 'eon-pension',
]

const wrappers: ReturnType<typeof mount>[] = []
const clients: QueryClient[] = []

beforeAll(() => warmTemplateQueries(SLUG))

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  clients.splice(0).forEach(client => client.clear())
  api.get.mockReset()
})

describe('employee onboarding template, as its owned file defines it', () => {
  it('is a valid Formy-owned content file', () => {
    expect(templateContentFileError(content, SLUG)).toBeNull()
    expect(isFormyOwned(content)).toBe(true)
    expect(content).toMatchObject({ schema: 1, origin: 'formy', replaced: 'upstream_proxy' })
    expect(content.revamped_at).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(template).toMatchObject({ id: `fallback-${SLUG}`, slug: SLUG })
  })

  it('keeps every block id and type in order, within what a Free form takes', () => {
    expect(fields.map(field => [field.id, field.type])).toEqual(FIELDS)
    expect(fields.every(field => typeof field.name === 'string' && field.name.length > 0)).toBe(true)
    // Nothing gated or out of scope: no signature, upload or payment block.
    expect(fields.some(field => ['signature', 'files', 'payment'].includes(field.type))).toBe(false)
    // Free takes at most 30 non-nf fields per form (FACTS.md); this form has 15.
    expect(inputs.length).toBeLessThanOrEqual(30)
  })

  it('pins the settings that the page and the privacy notice describe', () => {
    expect(structure).toMatchObject({
      language: 'he',
      layout_rtl: true,
      // Three short pages with a "הבא" button: classic, whatever style the owner last used.
      presentation_style: 'classic',
      // initForm defaults auto_save to true. A draft would keep bank details in the browser and restore
      // them, unprompted, to the next person who opens the link on a shared office computer.
      auto_save: false,
      // Partial submissions would send unsent answers, bank details included, to the server and open
      // the same browser storage, so the template pins them off instead of relying on the column default.
      enable_partial_submissions: false,
      // The page describes the bar, so the key is explicit (same as the default).
      show_progress_bar: true,
      // An internal hiring link that collects bank details stays out of search results.
      can_be_indexed: false,
      // One hire, one submission; the next hire opens the link again.
      re_fillable: false,
      // No "עריכת תגובה" button after sending: on a shared office computer the next person could reopen
      // the last hire's answers and change the bank details, and the page promises one response per fill-in.
      editable_submissions: false,
      use_captcha: false,
      max_submissions_count: null,
      redirect_url: null,
    })
    // The page's sentences about those settings, which change together with them.
    expect(template.description).toContain('התבנית מבקשת ממנועי החיפוש לא להציג את הטופס בתוצאות')
    expect(template.description).toContain('השמירה האוטומטית כבויה בתבנית')
    expect(template.description).toContain('ומד ההתקדמות בראש העמוד מראה כמה משאלות החובה כבר נענו')
  })

  it('requires only what payroll and the first day cannot do without, as the page counts it', () => {
    expect(fields.filter(field => field.required).map(field => field.id)).toEqual(REQUIRED)
    // The page states both numbers; a field added or made required changes them.
    expect(inputs).toHaveLength(15)
    expect(template.description).toContain('בטופס 15 שאלות, ותשע מהן חובה')
    // Optional on purpose; the page marks the email and the start date "(לא חובה)".
    for (const id of ['eon-email', 'eon-start-date', 'eon-emergency-name', 'eon-first-day-needs']) {
      expect(byId(id).required, id).toBeFalsy()
      expect(byId(id).hidden, id).toBeFalsy()
    }
  })

  it('shows and requires the follow-up questions only when an answer calls for them', () => {
    const age = byId('eon-age').select!.options
    const pension = byId('eon-pension').select!.options
    expect(age).toHaveLength(2)
    expect(pension).toHaveLength(3)
    // One-tap choices on screen (a radiogroup), not a dropdown.
    expect(byId('eon-age').without_dropdown).toBe(true)
    expect(byId('eon-pension').without_dropdown).toBe(true)
    const when = (identifier: string, type: string, operator: string, value: unknown) => ({
      operatorIdentifier: 'and',
      children: [{ identifier, value: { operator, property_meta: { id: identifier, type }, value } }],
    })
    // The under-18 note (the Youth Labor Law's medical approval) appears only for the second answer.
    expect(byId('eon-minor-note')).toMatchObject({ hidden: true })
    expect(byId('eon-minor-note').logic).toEqual({
      conditions: when('eon-age', 'select', 'equals', age[1].name), actions: ['show-block'],
    })
    // The fund's name stays on screen and is required only of a hire who names a fund. A question that
    // logic hides keeps whatever was typed before, and that stale answer reaches the export payroll gets;
    // a PDF also drops a field hidden by default. So no question is hidden, only the under-18 note.
    expect(byId('eon-pension-fund')).toMatchObject({ required: false })
    expect(byId('eon-pension-fund').hidden).toBeFalsy()
    expect(byId('eon-pension-fund').help).toMatch(/^אם עניתם שיש לכם קרן,.*אחרת השאירו ריק\.$/)
    expect(byId('eon-pension-fund').logic).toEqual({
      conditions: when('eon-pension', 'select', 'equals', pension[0].name), actions: ['require-answer'],
    })
    expect(inputs.filter(field => field.hidden).map(field => field.id)).toEqual([])
    // An emergency contact is optional, but a name without a number is no use.
    expect(byId('eon-emergency-phone')).toMatchObject({ required: false })
    expect(byId('eon-emergency-phone').hidden).toBeFalsy()
    expect(byId('eon-emergency-phone').logic).toEqual({
      conditions: when('eon-emergency-name', 'text', 'is_not_empty', true), actions: ['require-answer'],
    })
    // Every condition names an earlier field and, for a choice, one of its options by its exact name.
    for (const field of fields.filter(entry => entry.logic)) {
      for (const condition of field.logic!.conditions.children) {
        const source = byId(condition.identifier)
        expect(source, field.id).toBeTruthy()
        expect(fields.indexOf(source)).toBeLessThan(fields.indexOf(field))
        if (source.select) expect(source.select.options.map(option => option.name)).toContain(condition.value.value)
      }
    }
    for (const field of fields.filter(entry => entry.select)) {
      for (const option of field.select!.options) expect(option.id.startsWith(`${field.id}-`), option.id).toBe(true)
    }
    // The page quotes answers by their exact names (מי שעונה "עדיין לא"). Every quote in a passage that quotes
    // an answer is still a choice in the form, and the two answers that call for a follow-up are among them,
    // so renaming a choice fails here instead of leaving the page quoting a choice the form no longer has.
    const choices = [...age, ...pension].map(option => option.name)
    const quoted = [template.description, ...template.questions.map(faq => faq.answer)]
      .flatMap(html => html.split(/<\/?(?:p|li|ul|ol|h2)\b[^>]*>/))
      .map(passage => plain(passage))
      .filter(passage => /(?:עונה|ענו|בחרו) "/.test(passage))
      .flatMap(passage => [...passage.matchAll(/"([^"]+)"/g)].map(match => match[1]))
    expect(quoted.filter(name => !choices.includes(name))).toEqual([])
    expect(quoted).toEqual(expect.arrayContaining([age[1].name, pension[0].name]))
  })

  it('splits the form into three short pages, each opening with its own heading', () => {
    const breaks = fields.flatMap((field, index) => (field.type === 'nf-page-break' ? [index] : []))
    expect(breaks).toHaveLength(2)
    expect(template.description).toContain('שלושה עמודים קצרים')
    const pages = [fields.slice(0, breaks[0]), fields.slice(breaks[0] + 1, breaks[1]), fields.slice(breaks[1] + 1)]
    for (const page of pages) {
      expect(page[0].type).toBe('nf-text')
      expect(page[0].content).toMatch(/^<h2>[^<]+<\/h2>/)
    }
    // The page quotes the second and third pages' headings.
    for (const page of pages.slice(1)) {
      expect(template.description).toContain(`"${page[0].content!.match(/^<h2>([^<]+)<\/h2>/)![1]}"`)
    }
    expect(pages.map(page => page.filter(field => !field.type.startsWith('nf-')).length)).toEqual([7, 5, 3])
    // The privacy notice closes the last page, right above the submit button.
    expect(fields.at(-1)!.id).toBe('eon-privacy-notice')
    // The public renderer keeps the form title as the page's only h1.
    expect(fields.some(field => (field.content || '').includes('<h1'))).toBe(false)
  })

  it('leaves the business-specific details to the owner, as brackets the page lists', () => {
    const brackets = new Set(formTexts().flatMap(text => text.match(/\[[^\]]+\]/g) || []))
    expect(brackets.size).toBe(5)
    // Each one is in the page's list of what to fill in before sending the link.
    for (const bracket of brackets) expect(template.description).toContain(`<strong>${bracket}</strong>`)
    // The business's name is in the heading the new hire sees first.
    expect(byId('eon-welcome').content).toMatch(/^<h2>[^<[]*\[[^\]]+\][^<]*<\/h2>/)
    // Privacy Protection Law s.11: who gets the details and whom to ask, filled in by the owner.
    const notice = byId('eon-privacy-notice').content!
    expect((notice.match(/\[[^\]]+\]/g) || []).length).toBeGreaterThanOrEqual(3)
    expect(notice).toContain('בכוכבית')
    // s.11 also asks what the details are for: the emergency contact is a purpose of its own.
    expect(notice).toContain('ולהתקשר למי שציינתם במקרה חירום')
  })

  it('says only what happens after sending, with no brackets where nobody edits the text', () => {
    for (const text of [structure.submitted_text, structure.closed_text, structure.max_submissions_reached_text]) {
      expect(text).toBeTruthy()
      expect(text).not.toContain('[')
    }
    // An email copy to the respondent is a paid feature the template does not turn on, and nothing here
    // schedules the first day.
    expect(plain(structure.submitted_text)).not.toMatch(/מייל|עותק|לפני היום הראשון/)
    expect(plain(structure.submitted_text)).toContain('טופס 101')
    for (const text of [structure.closed_text, structure.max_submissions_reached_text]) {
      expect(plain(text)).toContain('פנו אלינו')
    }
  })

  it('leaves to Form 101 what Form 101 collects, and promises no pension timing', () => {
    // ID number, birth date, address, family status and health fund belong to Form 101.
    for (const field of inputs) {
      expect(field.name, field.id).not.toMatch(/זהות|כתובת|לידה|מצב משפחתי|קופת חולים/)
    }
    expect(inputs.filter(field => field.type === 'date').map(field => field.id)).toEqual(['eon-start-date'])
    expect(template.description).toContain('href="/templates/form-101"')
    // Filling Form 101 by computer needs an approved system, which Formy is not; the page says so.
    expect(template.description).toContain('Formy אינה מערכת מאושרת למילוי ממוחשב של טופס 101')
    expect(byId('eon-first-day-needs').help).toContain('אין צורך לכתוב כאן מידע רפואי')
    // When pension deposits start depends on the employee's history and the extension order, so the
    // page and the form never name a month.
    const prose = [
      template.description, template.short_description, template.seo_description, template.h1,
      JSON.stringify(template.questions), ...formTexts(),
    ].join(' ')
    expect(prose).not.toMatch(/מהחודש הראשון|מהיום הראשון/)
  })

  // The shared HR specs (hr-onboarding-intent, hr-onboarding-solution) pin the old page's wording. Their
  // intent, checked on this page's own copy.
  it('tells the employer what it does not do and where the rest of onboarding lives', () => {
    const description = template.description
    const page = [description, ...template.questions.map(faq => `${faq.question} ${faq.answer}`)].join(' ')
    // No signature, and every fill-in stays a response of its own.
    expect(description).toContain('אין בה חתימה')
    expect(description).toContain('כל מילוי נשמר כתגובה נפרדת')
    // Who sees the answers, and the two settings that keep bank details out of mailboxes and old responses.
    expect(description).toContain('את התשובות רואה מי שיש לו גישה לתגובות של הטופס בסביבת העבודה שלכם')
    expect(description).toContain('"כלול נתוני טופס"')
    expect(description).toContain('"מחיקה אוטומטית של תגובות ישנות"')
    // The jobs this form leaves out link to the pages that do them.
    for (const path of [
      '/templates/form-101', '/templates/industries/human_resources_forms',
      '/templates/employment-agreement-form-template', '/templates/hr-policy-acknowledgment-form-template',
      '/templates/employment-confirmation-letter-template', '/templates/work-log-form-template',
    ]) expect(description, path).toContain(`href="${path}"`)
    // Every section has an anchor of its own, none of them the old page's, and an in-page link lands on one.
    const ids = [...description.matchAll(/<h2 id="([^"]+)"/g)].map(match => match[1])
    expect(ids).toHaveLength((description.match(/<h2[\s>]/g) || []).length)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every(id => id.startsWith('new-hire-'))).toBe(true)
    for (const [, id] of description.matchAll(/href="#([^"]+)"/g)) expect(ids, id).toContain(id)
    // Each paid feature the page mentions names its plan, and the plans are one link away.
    expect(page).toContain('דורשת מסלול לייט ומעלה')
    expect(page).toContain('"שאלון מוגן" זמין ממסלול בייסיק')
    expect(description).toContain('href="/pricing"')
    // Bulk send exists from לייט, so the page never says Formy can't send the link.
    expect(page).toContain('במסלול לייט ומעלה (לא בתקופת הניסיון) אפשר לשלוח את הטופס גם מתוך Formy')
    expect(page).not.toMatch(/Formy לא שולחת|לא שולחת אותו בשבילכם/)
    // Promises the old page made and this one doesn't.
    expect(page).not.toMatch(/תיק העובד הדיגיטלי|בקישור אחד|ברוב המקרים מומלץ לאסוף/)
  })
})

describe('employee onboarding template on its page and in a new form', () => {
  // What the API proxied for the slug before Formy owned it.
  const upstream = {
    id: 4242,
    slug: SLUG,
    name: 'Employee onboarding',
    creator_id: null,
    structure: { auto_save: true, properties: [{ id: 'legacy-full-name', type: 'text', name: 'Full name', required: true }] },
  }
  const pageTransform = (entry, { localize }) => (entry?.publicly_listed === false ? entry : localize(entry))

  it.each([
    ['an older record', () => api.get.mockResolvedValue(structuredClone(upstream))],
    ['an outage', () => api.get.mockRejectedValue({ statusCode: 503 })],
    ['a 404', () => api.get.mockRejectedValue({ statusCode: 404 })],
  ])('renders its file through %s, and a new form keeps its settings', async (_answer, answer) => {
    answer()
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
    clients.push(client)
    const wrapper = mount(defineComponent({
      setup: () => ({ detail: useTemplates().detail(SLUG, { transform: pageTransform }) }),
      template: '<div />',
    }), { global: { plugins: [[VueQueryPlugin, { queryClient: client }]] } })
    wrappers.push(wrapper)
    const detail = (wrapper.vm as any).detail
    await vi.waitFor(() => expect(detail.isSuccess.value).toBe(true))
    const record = detail.data.value
    expect(isFormyOwned(record)).toBe(true)
    expect(record.structure).toEqual(structure)
    expect(record.description).toBe(template.description)
    expect(JSON.stringify(record)).not.toContain('legacy-full-name')

    // As pages/forms/create/index.vue starts a form from a template, for an owner whose last style was
    // focused: the initForm defaults, then the template's structure over them.
    const draft = buildCreateFormData({
      baseFormData: initForm({ title: 'טופס חדש', visibility: 'draft' }, false).data(),
      structure: record.structure,
      sourceTemplate: SLUG,
      presentationStyle: 'focused',
      preserveStructureStyle: true,
      seedImage: false,
    })
    expect(draft).toMatchObject({
      auto_save: false,
      enable_partial_submissions: false,
      can_be_indexed: false,
      show_progress_bar: true,
      presentation_style: 'classic',
      re_fillable: false,
      editable_submissions: false,
      submit_button_text: structure.submit_button_text,
      layout_rtl: true,
      language: 'he',
    })
    expect(draft.properties.map(field => field.id)).toEqual(FIELDS.map(([id]) => id))
    expect(draft.properties.filter(field => field.required).map(field => field.id)).toEqual(REQUIRED)
    expect(draft.template_source).toEqual({ contract: 'template-origin-v1', slug: SLUG })
  })

  it('localizes to its own record, whatever record it is handed', () => {
    const before = JSON.stringify(upstream)
    const localized = localizeTemplateForLocale(structuredClone(upstream))
    expect(localized.structure).toEqual(structure)
    expect(localized.name).toBe(template.name)
    expect(localizeTemplateForLocale(localized)).toEqual(localized)
    expect(JSON.stringify(upstream)).toBe(before)
  })
})
