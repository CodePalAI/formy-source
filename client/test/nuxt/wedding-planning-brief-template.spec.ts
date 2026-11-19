// @vitest-environment nuxt
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { getTemplatePageFallback, localizeTemplateForLocale, warmTemplateQueries } from '../support/template-content.js'
import { useTemplates } from '~/composables/query/useTemplates'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('~/api/templates', () => ({ templatesApi: api }))

const slug = 'wedding-planning-brief-form-template'

beforeAll(() => warmTemplateQueries(slug))

const base = getTemplatePageFallback(slug)
const FIELD_COUNT = 35

const fieldById = (fields, id) => fields.find(field => field.id === id)
const optionIds = field => (field.select || field.multi_select).options.map(option => option.id)

describe('wedding planning brief', () => {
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
      expect(['text', 'email', 'phone_number', 'select', 'date', 'number', 'files', 'multi_select', 'signature'])
        .toContain(field.type)
      expect(typeof field.required).toBe('boolean')
      expect(field.hidden).not.toBe(true)
      expect(field.name).toMatch(/[\u0590-\u05ff]/)
      expect(field.id.startsWith('wedding-')).toBe(true)
      if (field.type === 'select' || field.type === 'multi_select') {
        const options = (field.select || field.multi_select).options
        expect(options.length).toBeGreaterThanOrEqual(2)
        expect(new Set(options.map(option => option.id)).size).toBe(options.length)
        for (const option of options) expect(option.name).toMatch(/[\u0590-\u05ff]/)
      }
    }

    // Booked suppliers and still-open categories are two separate fields sharing
    // one option vocabulary. Merged, a planner cannot tell a signed vendor from
    // a wish, which is the whole point of this brief.
    const booked = fieldById(fields, 'wedding-booked-vendor-categories')
    const open = fieldById(fields, 'wedding-open-vendor-categories')
    expect(booked.id).not.toBe(open.id)
    expect(optionIds(booked)).toEqual(optionIds(open))
    expect(booked.type).toBe('multi_select')
    expect(open.type).toBe('multi_select')

    // What the couple asks for and what has actually been agreed are separate
    // required fields, so a request is never recorded as accepted scope.
    expect(fieldById(fields, 'wedding-requested-planner-services').required).toBe(true)
    expect(fieldById(fields, 'wedding-engagement-status').required).toBe(true)
    expect(optionIds(fieldById(fields, 'wedding-engagement-status'))).toEqual([
      'engagement-none',
      'engagement-intro-call',
      'engagement-proposal-received',
      'engagement-partial-signed',
      'engagement-signed',
    ])

    // "Not decided yet" must be a first-class recordable answer, and the
    // dependent detail fields must stay optional so it can actually be used.
    expect(optionIds(fieldById(fields, 'wedding-date-status'))).toContain('date-undecided')
    expect(optionIds(fieldById(fields, 'wedding-venue-status'))).toContain('venue-searching')
    expect(optionIds(fieldById(fields, 'wedding-budget-status'))).toContain('budget-undecided')
    expect(fieldById(fields, 'wedding-target-date').required).toBe(false)
    expect(fieldById(fields, 'wedding-venue-name').required).toBe(false)
    expect(fieldById(fields, 'wedding-budget-range').required).toBe(false)
    expect(fields.filter(field => field.type === 'date').every(field => !field.prefill_today)).toBe(true)

    // A free, unsigned, upload-free path must remain usable end to end.
    expect(fieldById(fields, 'wedding-brief-confirmation').required).toBe(false)
    expect(fields.filter(field => field.type === 'files').every(field => field.required === false)).toBe(true)
    expect(fields.filter(field => field.required).length).toBeLessThan(FIELD_COUNT)
    expect(fieldById(fields, 'wedding-guest-count-estimate').min_value).toBe(0)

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
      expect(result.types).toEqual(['questionnaire_templates', 'proposal_forms'])
      expect(result.industries).toEqual(['event_planning_forms'])
      expect(result.related_templates).toContain('venue-rental-request-form-template')
      expect(result.description).toContain('WED-DEMO-202')
    }
    finally {
      wrapper.unmount()
      client.clear()
    }
  })

  it('collects a planning brief rather than booking a single supplier', () => {
    const localized = localizeTemplateForLocale(base, 'he')
    const fields = localized.structure.properties
    const ids = fields.map(field => field.id)

    // The single-supplier booking neighbours already own arrival/return times
    // and per-artist booking terms. This template must not become a copy.
    for (const bookingOnlyField of ['start-time', 'end-time', 'artist-name', 'stage', 'deposit', 'payment']) {
      expect(ids.some(id => id.includes(bookingOnlyField))).toBe(false)
    }
    // The fields that make it a coordination brief are all present.
    for (const id of [
      'wedding-booked-vendor-categories',
      'wedding-open-vendor-categories',
      'wedding-engagement-status',
      'wedding-priorities',
      'wedding-additional-decision-makers',
    ]) {
      expect(fieldById(fields, id)).toBeDefined()
    }

    // Excluded by the ticket: no marriage documents, no religious or medical
    // detail, and no identified guest list. Guests stay a number.
    for (const banned of ['religion', 'kosher', 'medical', 'health', 'id-number', 'passport', 'guest-list', 'guest-name', 'seating']) {
      expect(ids.some(id => id.includes(banned))).toBe(false)
    }
    expect(fieldById(fields, 'wedding-guest-count-estimate').type).toBe('number')
    expect(fieldById(fields, 'wedding-guest-access-needs').help).toContain('אין לרשום כאן פרטים רפואיים')

    // A stored brief must never be presented as a booking or a contract.
    expect(localized.structure.submitted_text).toContain('אינה שריון תאריך')
    expect(localized.structure.submitted_text).toMatch(/אינה הזמנת מקום או ספק/)
    expect(localized.structure.submitted_text).not.toMatch(/הוזמן|נשריין|אושר התקציב|נחתם בהצלחה/)
    expect(localized.structure.description).toContain('אינה הזמנת ספק')

    // The declared limits stay on the page, and every promise verb outside the
    // FAQ must remain negated rather than merely mentioned.
    expect(localized.description).toContain('אינו משריין תאריך')
    expect(localized.description).toContain('אינו מחשב תקציב')
    expect(localized.description).toContain('אינה חוזה הפקה')
    const promiseScope = [localized.description, localized.short_description, localized.structure.submitted_text].join(' ')
    expect(promiseScope).not.toMatch(/(?<!אינו |אינה |ואינו |ואינה |אין בו |אין )מבטיח|מובטח|נשריין עבורכם/)
    // The FAQ is allowed to quote the question, but must answer it with a denial.
    const promiseAnswer = localized.questions.find(entry => entry.question.includes('מבטיחה'))
    expect(promiseAnswer.answer).toMatch(/^לא\./)
    expect(promiseAnswer.answer).toContain('אינה משריינת תאריך')

    // Plan-gated capabilities are labelled where they are offered.
    expect(fieldById(fields, 'wedding-inspiration-files').help).toContain('אינה זמינה במסלול Free')
    expect(fieldById(fields, 'wedding-brief-confirmation').help).toContain('אינה הסכם הפקה')

    // SEO copy stays truthful and inside the audited desktop SERP budget.
    expect(localized.seo_description).toContain('ספקים')
    expect(localized.seo_description.length).toBeLessThanOrEqual(160)
    expect(localized.seo_title.length).toBeLessThanOrEqual(60)

    // Neighbours with a different job are linked, not duplicated.
    expect(localized.description).toContain('/templates/venue-rental-request-form-template')
    expect(localized.description).toContain('/templates/artist-booking-inquiry-form-template')
    expect(localized.description).toContain('/templates/client-inquiry-service-request-form-template')
    expect(localized.description).toContain('/templates/event-sponsorship-proposal-form-template')
  })
})
