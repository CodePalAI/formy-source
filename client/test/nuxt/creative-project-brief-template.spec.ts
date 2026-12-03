// @vitest-environment nuxt
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { getTemplatePageFallback, localizeTemplateForLocale, warmTemplateQueries } from '../support/template-content.js'
import { useTemplates } from '~/composables/query/useTemplates'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('~/api/templates', () => ({ templatesApi: api }))

const slug = 'creative-project-brief-form-template'

beforeAll(() => warmTemplateQueries(slug))

const base = getTemplatePageFallback(slug)
const FIELD_COUNT = 43

const fieldById = (fields, id) => fields.find(field => field.id === id)
const optionIds = field => (field.select || field.multi_select).options.map(option => option.id)

describe('creative project brief', () => {
  it.each(['original', 'absent', 'reordered'])('keeps complete stable fields with %s source properties', (source) => {
    const properties = source === 'absent'
      ? undefined
      : source === 'reordered' ? [...base.structure.properties].reverse() : base.structure.properties
    const localized = localizeTemplateForLocale({
      ...base, structure: { ...base.structure, properties },
    }, 'he')
    const fields = localized.structure.properties

    expect(fields).toHaveLength(FIELD_COUNT)
    expect(fields.map(field => field.id)).toEqual(base.structure.properties.map(field => field.id))
    expect(new Set(fields.map(field => field.id)).size).toBe(FIELD_COUNT)

    for (const field of fields) {
      expect(['text', 'email', 'select', 'date', 'number', 'files', 'multi_select', 'signature', 'nf-text'])
        .toContain(field.type)
      expect(typeof field.required).toBe('boolean')
      expect(field.hidden).not.toBe(true)
      expect(field.name).toMatch(/[\u0590-\u05ff]/)
      expect(field.id.startsWith('creative-')).toBe(true)
      if (field.type === 'select' || field.type === 'multi_select') {
        const options = (field.select || field.multi_select).options
        expect(options.length).toBeGreaterThanOrEqual(2)
        expect(new Set(options.map(option => option.id)).size).toBe(options.length)
        for (const option of options) expect(option.name).toMatch(/[\u0590-\u05ff]/)
      }
    }

    // The four things a designer must be able to read off a copied form's real
    // output. If any of these becomes optional the template stops doing its job.
    for (const id of ['creative-audience-primary', 'creative-core-message', 'creative-deliverables', 'creative-approver-status']) {
      expect(fieldById(fields, id).required).toBe(true)
    }
    expect(fieldById(fields, 'creative-business-objective').required).toBe(true)

    // What has already been agreed and what is merely being requested are two
    // separate fields, so a new ask is never read back as committed scope.
    const agreed = fieldById(fields, 'creative-scope-agreement-status')
    const requested = fieldById(fields, 'creative-deliverables')
    expect(agreed.id).not.toBe(requested.id)
    expect(agreed.required).toBe(true)
    expect(optionIds(agreed)).toEqual([
      'scope-request-only',
      'scope-partially-agreed',
      'scope-agreed-pending-brief',
    ])
    expect(fieldById(fields, 'creative-agreed-scope-notes').required).toBe(false)

    // "Not known yet" is a first-class recordable answer everywhere it matters,
    // and every dependent detail field stays optional so it can actually be used.
    const unknowns = {
      'creative-approver-status': 'approver-undecided',
      'creative-audience-maturity': 'audience-unknown',
      'creative-format-status': 'format-unknown',
      'creative-copy-status': 'copy-not-written',
      'creative-assets-status': 'assets-unknown',
      'creative-deadline-status': 'deadline-undecided',
      'creative-rights-declaration': 'rights-not-checked',
    }
    for (const [id, option] of Object.entries(unknowns)) {
      expect(fieldById(fields, id).required).toBe(true)
      expect(optionIds(fieldById(fields, id))).toContain(option)
    }
    for (const id of ['creative-approver-name', 'creative-approver-email', 'creative-format-details', 'creative-target-date', 'creative-brand-guidelines-link']) {
      expect(fieldById(fields, id).required).toBe(false)
    }
    expect(fields.filter(field => field.type === 'date').every(field => !field.prefill_today)).toBe(true)

    // A free, unsigned, upload-free path must remain usable end to end.
    expect(fieldById(fields, 'creative-brief-confirmation').required).toBe(false)
    expect(fields.filter(field => field.type === 'files').every(field => field.required === false)).toBe(true)
    expect(fields.filter(field => field.required).length).toBeLessThan(FIELD_COUNT)
    expect(fieldById(fields, 'creative-deliverable-quantity').min_value).toBe(0)

    const repeated = localizeTemplateForLocale(localized, 'he').structure.properties
    expect(repeated).toHaveLength(FIELD_COUNT)
    expect(repeated).toEqual(base.structure.properties.map(field => expect.objectContaining(field)))
    expect(localized.structure.layout_rtl).toBe(true)
    expect(localized.structure.auto_save).toBe(false)
    expect(localized.structure.enable_partial_submissions).toBe(false)
  })

  it.each(['api', 'missing-properties', 'fallback'])('resolves the actual detail query through %s', async (source) => {
    if (source === 'fallback') api.get.mockRejectedValue({ statusCode: 404 })
    else {
      api.get.mockResolvedValue({
        ...base,
        structure: source === 'missing-properties' ? {} : base.structure,
      })
    }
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
      expect(result.structure.properties.map(field => field.id)).toEqual(base.structure.properties.map(field => field.id))
      expect(result.types).toEqual(['content_forms', 'questionnaire_templates'])
      expect(result.industries).toEqual(['marketing_forms', 'seo_forms'])
      expect(result.related_templates).toContain('client-inquiry-service-request-form-template')
      expect(result.description).toContain('CRB-DEMO-302')
    }
    finally {
      wrapper.unmount()
      client.clear()
    }
  })

  it('produces a production brief rather than another service enquiry', () => {
    const localized = localizeTemplateForLocale(base, 'he')
    const fields = localized.structure.properties
    const ids = fields.map(field => field.id)

    // The neighbours already own the pre-decision enquiry: service type, rough
    // budget, urgency, how-did-you-hear. This template starts after that.
    for (const enquiryOnlyField of ['urgency', 'how-heard', 'lead-source', 'service-type', 'preferred-contact']) {
      expect(ids.some(id => id.includes(enquiryOnlyField))).toBe(false)
    }
    // The fields that make it a production brief are all present.
    for (const id of [
      'creative-business-objective',
      'creative-audience-primary',
      'creative-core-message',
      'creative-deliverables',
      'creative-channels',
      'creative-rights-declaration',
      'creative-approver-status',
    ]) {
      expect(fieldById(fields, id)).toBeDefined()
    }

    // Excluded by the ticket boundaries: no credentials, no automated estimate
    // field, and no pretence of a rights check.
    for (const banned of ['password', 'api-key', 'credit-card', 'estimate-total', 'auto-quote', 'rights-verified']) {
      expect(ids.some(id => id.includes(banned))).toBe(false)
    }
    expect(fields.map(field => field.type)).not.toContain('password')
    expect(fieldById(fields, 'creative-rights-declaration').name).toContain('הצהרת')
    expect(fieldById(fields, 'creative-reference-links').help).toContain('אינו אישור להעתיק')

    // A stored brief must never be presented as a quote, an agreed scope or an
    // approved creative direction.
    const submitted = localized.structure.submitted_text
    expect(submitted).toContain('אינה הצעת מחיר')
    expect(submitted).toContain('אינה אישור היקף עבודה')
    expect(submitted).toContain('אינה אישור כיוון עיצובי')
    expect(submitted).toContain('אינה בדיקה של זכויות שימוש')
    expect(submitted).not.toMatch(/אושר הכיוון|ההיקף אושר|ההצעה נשלחה|העיצוב הופק/)
    expect(localized.structure.description).toContain('אינו הצעת מחיר')

    // The declared limits stay on the page, and every promise verb outside the
    // FAQ questions must remain negated rather than merely mentioned.
    expect(localized.description).toContain('אינו מחשב הצעת מחיר')
    expect(localized.description).toContain('אינו מייצר עיצוב')
    expect(localized.description).toContain('אינו מאמת זכויות שימוש')
    const promiseScope = [localized.description, localized.short_description, localized.structure.submitted_text].join(' ')
    expect(promiseScope).not.toMatch(/(?<!אינו |אינה |ואינו |ואינה |אין בו |אין )מבטיח|מובטח|מאומת/)
    // The FAQ may quote the promise in its question, but must deny it in the answer.
    for (const marker of ['מאשרת את היקף העבודה', 'בודק שיש לנו זכויות שימוש']) {
      const entry = localized.questions.find(question => question.question.includes(marker))
      expect(entry).toBeDefined()
      expect(entry.answer).toMatch(/^לא\./)
    }

    // Plan-gated capabilities are labelled where they are offered.
    expect(fieldById(fields, 'creative-assets-upload').help).toContain('אינה זמינה במסלול החינמי')
    expect(fieldById(fields, 'creative-brief-confirmation').help).toContain('אינה הסכם')

    // SEO copy stays truthful and inside the audited desktop SERP budget.
    expect(localized.seo_description).toContain('קהל')
    expect(localized.seo_description.length).toBeLessThanOrEqual(160)
    expect(localized.seo_title.length).toBeLessThanOrEqual(60)

    // Neighbours with a different job are linked, not duplicated.
    expect(localized.description).toContain('/templates/client-inquiry-service-request-form-template')
    expect(localized.description).toContain('/templates/sales-lead-capture-form-template')
    expect(localized.description).toContain('/templates/customer-onboarding-form-template')
  })
})
