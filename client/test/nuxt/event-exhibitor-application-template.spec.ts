// @vitest-environment nuxt
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { getTemplatePageFallback, localizeTemplateForLocale, warmTemplateQueries } from '../support/template-content.js'
import { useTemplates } from '~/composables/query/useTemplates'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('~/api/templates', () => ({ templatesApi: api }))

const slug = 'event-exhibitor-application-form-template'

beforeAll(() => warmTemplateQueries(slug))

const base = getTemplatePageFallback(slug)
const FIELD_COUNT = 52

const fieldById = (fields, id) => fields.find(field => field.id === id)
const optionIds = field => (field.select || field.multi_select).options.map(option => option.id)

describe('event exhibitor application', () => {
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
      expect(['text', 'email', 'select', 'date', 'number', 'files', 'multi_select', 'signature', 'checkbox', 'phone_number', 'nf-text'])
        .toContain(field.type)
      expect(typeof field.required).toBe('boolean')
      expect(field.hidden).not.toBe(true)
      expect(field.name).toMatch(/[\u0590-\u05ff]/)
      expect(field.id.startsWith('exhibitor-')).toBe(true)
      if (field.type === 'select' || field.type === 'multi_select') {
        const options = (field.select || field.multi_select).options
        expect(options.length).toBeGreaterThanOrEqual(2)
        expect(new Set(options.map(option => option.id)).size).toBe(options.length)
        for (const option of options) expect(option.name).toMatch(/[\u0590-\u05ff]/)
      }
    }

    // Radio options are driven by their visible label in the real journey, so a
    // repeated label across the form would make that selection ambiguous.
    const radioLabels = fields
      .filter(field => field.type === 'select' && field.without_dropdown)
      .flatMap(field => field.select.options.map(option => option.name))
    expect(new Set(radioLabels).size).toBe(radioLabels.length)

    // An organizer cannot judge fit, capacity or day-of logistics without these.
    for (const id of [
      'exhibitor-offering-description',
      'exhibitor-activity-type',
      'exhibitor-booth-size-preference',
      'exhibitor-booth-type',
      'exhibitor-power-needed',
      'exhibitor-setup-window',
      'exhibitor-teardown-timing',
      'exhibitor-onsite-contact-name',
      'exhibitor-onsite-contact-phone',
    ]) {
      expect(fieldById(fields, id).required).toBe(true)
    }

    // "Not known yet" is a first-class recordable answer on every required
    // decision field, and each dependent detail field stays optional so the
    // applicant is never pushed into inventing a number.
    const unknowns = {
      'exhibitor-previous-participation': 'participation-unknown',
      'exhibitor-restricted-items': 'restricted-unsure',
      'exhibitor-booth-type': 'booth-type-undecided',
      'exhibitor-power-needed': 'power-unknown',
      'exhibitor-internet-needed': 'internet-unknown',
      'exhibitor-water-needed': 'water-unknown',
      'exhibitor-insurance-declaration': 'insurance-unknown',
      'exhibitor-permits-declaration': 'permits-unknown',
      'exhibitor-terms-version': 'terms-not-received',
    }
    for (const [id, option] of Object.entries(unknowns)) {
      expect(fieldById(fields, id).required).toBe(true)
      expect(optionIds(fieldById(fields, id))).toContain(option)
    }
    for (const id of [
      'exhibitor-power-load-watts',
      'exhibitor-power-equipment',
      'exhibitor-booth-area-sqm',
      'exhibitor-restricted-note',
      'exhibitor-food-note',
      'exhibitor-location-preference',
      'exhibitor-adjacency-request',
      'exhibitor-setup-duration-hours',
    ]) {
      expect(fieldById(fields, id).required).toBe(false)
    }
    expect(fields.filter(field => field.type === 'date').every(field => !field.prefill_today)).toBe(true)

    // A free, unsigned, upload-free path must remain usable end to end, and no
    // count or area can be recorded as negative.
    expect(fields.filter(field => field.type === 'files').every(field => field.required === false)).toBe(true)
    expect(fields.filter(field => field.type === 'signature').every(field => field.required === false)).toBe(true)
    expect(fields.filter(field => field.required).length).toBeLessThan(FIELD_COUNT)
    for (const id of ['exhibitor-booth-area-sqm', 'exhibitor-staff-count', 'exhibitor-setup-duration-hours', 'exhibitor-power-load-watts']) {
      expect(fieldById(fields, id).min_value).toBe(0)
    }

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
      expect(result.types).toEqual(['application_forms', 'registration_forms'])
      expect(result.industries).toEqual(['event_forms', 'event_planning_forms'])
      expect(result.related_templates).toContain('vendor-registration-form-template')
      expect(result.description).toContain('EXH-DEMO-402')
    }
    finally {
      wrapper.unmount()
      client.clear()
    }
  })

  it('records a pending booth request rather than an allocation', () => {
    const localized = localizeTemplateForLocale(base, 'he')
    const fields = localized.structure.properties
    const ids = fields.map(field => field.id)

    // The neighbours own supplier onboarding, guest registration, sponsorship
    // and whole-venue hire. This template starts where all four stop.
    for (const id of [
      'exhibitor-offering-description',
      'exhibitor-booth-size-preference',
      'exhibitor-power-needed',
      'exhibitor-setup-window',
      'exhibitor-teardown-timing',
      'exhibitor-onsite-contact-name',
    ]) {
      expect(fieldById(fields, id)).toBeDefined()
    }
    // Sponsorship tiers, guest headcount and whole-venue hire belong elsewhere.
    for (const foreignConcern of ['sponsorship-package', 'guest-count', 'ticket-', 'venue-rental', 'attendee-']) {
      expect(ids.some(id => id.includes(foreignConcern))).toBe(false)
    }

    // Excluded by the ticket boundaries: no allocation, no availability check,
    // no payment, no certification and no credentials.
    for (const banned of ['booth-number', 'booth-assigned', 'floorplan', 'availability', 'payment', 'invoice', 'price', 'password', 'credit-card', 'permit-verified', 'insurance-verified']) {
      expect(ids.some(id => id.includes(banned))).toBe(false)
    }
    expect(fields.map(field => field.type)).not.toContain('password')

    // Requested capacity and utilities are requests, and the copy says so on
    // the fields that an applicant is most likely to read as a commitment.
    expect(fieldById(fields, 'exhibitor-booth-area-sqm').help).toContain('אין במספר הזה שריון שטח')
    expect(fieldById(fields, 'exhibitor-power-load-watts').help).toContain('אינו אישור חיבור')
    expect(fieldById(fields, 'exhibitor-adjacency-request').help).toContain('בקשה בלבד')
    expect(fieldById(fields, 'exhibitor-event-date').help).toContain('אינו קובע תאריך')
    expect(fieldById(fields, 'exhibitor-staff-count').help).toContain('נקבעת בהודעת ההקצאה')

    // Insurance, permits and food handling are applicant declarations only, and
    // documents must never become a blanket business-licence upload.
    expect(fieldById(fields, 'exhibitor-food-note').help).toContain('אינה רישיון')
    expect(fieldById(fields, 'exhibitor-documents').help).toContain('אין להעלות רישיון עסק')
    expect(fieldById(fields, 'exhibitor-business-number').help).toContain('אין בטופס בדיקת תקפות')

    // The applicant must actively confirm the pending state before sending.
    const acknowledgement = fieldById(fields, 'exhibitor-pending-acknowledgement')
    expect(acknowledgement.type).toBe('checkbox')
    expect(acknowledgement.required).toBe(true)
    expect(acknowledgement.help).toContain('עד להודעת הקצאה')

    // The success screen must describe a pending application, never an assigned
    // booth, a reserved location or an approved utility connection.
    const submitted = localized.structure.submitted_text
    expect(submitted).toContain('ממתינה לבדיקת המפיק ואינה מאושרת')
    expect(submitted).toContain('אינה הקצאת דוכן')
    expect(submitted).toContain('אינה שריון מיקום או שטח')
    expect(submitted).toContain('אינה אישור חשמל או תשתית')
    expect(submitted).toContain('אינה אישור רישוי או בטיחות')
    expect(submitted).not.toMatch(/הדוכן אושר|המיקום שוריין|החשמל אושר|הבקשה אושרה/)
    expect(localized.structure.description).toContain('ההקצאה נמסרת בנפרד')

    // The declared limits stay on the page, and every promise verb outside the
    // FAQ questions must remain negated rather than merely mentioned.
    expect(localized.description).toContain('אינו משבץ דוכן')
    expect(localized.description).toContain('אינו בודק זמינות')
    expect(localized.description).toContain('אינו מאמת ביטוח')
    expect(localized.description).toContain('אינו מבטיח סודיות בין מציגים מתחרים')
    const promiseScope = [localized.description, localized.short_description, localized.structure.submitted_text].join(' ')
    expect(promiseScope).not.toMatch(/(?<!אינו |אינה |ואינו |ואינה |אין בו |אין )מבטיח|מובטח|מאומת/)
    // The FAQ may quote the promise in its question, but must deny it in the answer.
    for (const marker of ['מבטיחה דוכן', 'בודק ביטוח']) {
      const entry = localized.questions.find(question => question.question.includes(marker))
      expect(entry).toBeDefined()
      expect(entry.answer).toMatch(/^לא\./)
    }

    // Plan-gated capabilities are labelled where they are offered.
    expect(fieldById(fields, 'exhibitor-documents').help).toContain('אינה זמינה במסלול Free')
    expect(fieldById(fields, 'exhibitor-signature').help).toContain('5 בחודש קלנדרי ב-Free')

    // SEO copy stays truthful and inside the audited desktop SERP budget.
    expect(localized.seo_description).toContain('דוכן')
    expect(localized.seo_description.length).toBeLessThanOrEqual(160)
    expect(localized.seo_title.length).toBeLessThanOrEqual(60)

    // Neighbours with a different job are linked, not duplicated.
    for (const neighbour of [
      'vendor-registration-form-template',
      'business-event-registration-form-template',
      'event-sponsorship-proposal-form-template',
      'venue-rental-request-form-template',
    ]) {
      expect(localized.description).toContain(`/templates/${neighbour}`)
    }
  })
})
