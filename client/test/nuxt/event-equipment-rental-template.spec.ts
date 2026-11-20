// @vitest-environment nuxt
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { getTemplatePageFallback, localizeTemplateForLocale, warmTemplateQueries } from '../support/template-content.js'
import { useTemplates } from '~/composables/query/useTemplates'

const api = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('~/api/templates', () => ({ templatesApi: api }))

const slug = 'event-equipment-rental-form-template'

beforeAll(() => warmTemplateQueries(slug))

const base = getTemplatePageFallback(slug)
const FIELD_COUNT = 70

const fieldById = (fields, id) => fields.find(field => field.id === id)
const optionIds = field => (field.select || field.multi_select).options.map(option => option.id)

describe('event equipment rental', () => {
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
      expect(field.id.startsWith('rental-')).toBe(true)
      if (field.type === 'select' || field.type === 'multi_select') {
        const options = (field.select || field.multi_select).options
        expect(options.length).toBeGreaterThanOrEqual(3)
        expect(new Set(options.map(option => option.id)).size).toBe(options.length)
        for (const option of options) expect(option.name).toMatch(/[\u0590-\u05ff]/)
      }
    }

    // Radio options are driven by their visible label in the real journey, so a
    // repeated label anywhere in the form would make that selection ambiguous.
    const allLabels = fields
      .filter(field => field.type === 'select' || field.type === 'multi_select')
      .flatMap(field => (field.select || field.multi_select).options.map(option => option.name))
    expect(new Set(allLabels).size).toBe(allLabels.length)

    // A rental record nobody can act on later is worthless: what was hired, how
    // much of it, for when, to where, and the terms put to the customer.
    for (const id of [
      'rental-record-reference',
      'rental-record-stage',
      'rental-record-date',
      'rental-supplier-name',
      'rental-customer-name',
      'rental-customer-type',
      'rental-item-category',
      'rental-item-description',
      'rental-item-quantity',
      'rental-item-unit',
      'rental-condition-at-handover-out',
      'rental-start-date',
      'rental-end-date',
      'rental-event-type',
      'rental-event-address',
      'rental-logistics-mode',
      'rental-currency',
      'rental-deposit-status',
      'rental-return-terms',
      'rental-damage-process',
      'rental-cancellation-terms',
      'rental-customer-decision',
      'rental-recording-acknowledgement',
    ]) {
      expect(fieldById(fields, id).required).toBe(true)
    }

    // "Not agreed yet" and "not known" stay first-class recordable answers, so a
    // supplier is never pushed into inventing a price, a decision or an outcome.
    const unknowns = {
      'rental-logistics-mode': 'logistics-not-agreed',
      'rental-event-type': 'event-unknown',
      'rental-deposit-status': 'deposit-unknown',
      'rental-customer-decision': 'decision-not-presented',
      'rental-condition-at-handover-out': 'condition-out-unknown',
    }
    for (const [id, option] of Object.entries(unknowns)) {
      expect(fieldById(fields, id).required).toBe(true)
      expect(optionIds(fieldById(fields, id))).toContain(option)
    }

    // Everything that belongs to a later stage stays optional, because one form
    // cannot make a field mandatory for only some of its four record stages.
    for (const id of [
      'rental-linked-record-reference',
      'rental-price-amount',
      'rental-price-basis',
      'rental-price-vat',
      'rental-deposit-amount',
      'rental-payment-status',
      'rental-customer-decision-date',
      'rental-customer-decision-notes',
      'rental-handover-date',
      'rental-handover-quantity',
      'rental-handover-receiver-name',
      'rental-return-date',
      'rental-returned-quantity',
      'rental-missing-quantity',
      'rental-return-condition',
      'rental-damage-description',
      'rental-damage-dispute',
      'rental-damage-claim-amount',
      'rental-return-receiver-name',
      'rental-late-return-terms',
      'rental-additional-items',
      'rental-accessories',
    ]) {
      expect(fieldById(fields, id).required).toBe(false)
    }
    expect(fields.filter(field => field.type === 'date').every(field => !field.prefill_today)).toBe(true)

    // A free, unsigned, upload-free path must remain usable end to end.
    expect(fields.filter(field => field.type === 'files').every(field => field.required === false)).toBe(true)
    expect(fields.filter(field => field.type === 'signature').every(field => field.required === false)).toBe(true)
    expect(fields.filter(field => field.required).length).toBeLessThan(FIELD_COUNT)

    // An ordered quantity of zero is not a rental, but a handover, a return and
    // a shortfall of zero are all real and must stay recordable.
    expect(fieldById(fields, 'rental-item-quantity').min_value).toBe(1)
    for (const id of [
      'rental-handover-quantity',
      'rental-returned-quantity',
      'rental-missing-quantity',
      'rental-price-amount',
      'rental-deposit-amount',
      'rental-damage-claim-amount',
    ]) {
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
      expect(result.types).toEqual(['legal_forms', 'order_forms'])
      expect(result.industries).toEqual(['event_planning_forms', 'services_forms'])
      expect(result.related_templates).toContain('rental-agreement-form-template')
      expect(result.description).toContain('RENT-DEMO-801')
    }
    finally {
      wrapper.unmount()
      client.clear()
    }
  })

  it('separates a request, accepted terms, an actual handover and a return', () => {
    const localized = localizeTemplateForLocale(base, 'he')
    const fields = localized.structure.properties
    const ids = fields.map(field => field.id)

    // The four stages are one required field in this exact order, and they are
    // what stop a request from reading as an agreement or as delivered goods.
    const stage = fieldById(fields, 'rental-record-stage')
    expect(stage.required).toBe(true)
    expect(optionIds(stage)).toEqual(['stage-request', 'stage-terms', 'stage-handover', 'stage-return'])
    expect(stage.help).toContain('אין בטופס עריכה של רשומה קיימת')
    expect(fieldById(fields, 'rental-record-reference').help).toContain('כל ארבע הרשומות')
    expect(fieldById(fields, 'rental-linked-record-reference').help).toContain('אינו מאחזר')

    // Unsigned terms never appear as a completed agreement: acceptance is an
    // explicit choice, and "not presented" is the honest default state.
    const decision = fieldById(fields, 'rental-customer-decision')
    expect(optionIds(decision)).toEqual([
      'decision-not-presented',
      'decision-pending',
      'decision-accepted',
      'decision-changes-requested',
      'decision-declined',
    ])

    // The neighbours own premises tenancy, a venue enquiry, internal custody and
    // a priced quote. This template starts where all four stop.
    for (const id of [
      'rental-item-quantity',
      'rental-handover-quantity',
      'rental-returned-quantity',
      'rental-return-terms',
      'rental-damage-process',
    ]) {
      expect(fieldById(fields, id)).toBeDefined()
    }
    // Monthly tenancy, guest headcount and VAT arithmetic belong to neighbours.
    for (const foreignConcern of ['monthly-rent', 'landlord', 'tenant', 'property-', 'guest-count', 'vat-amount', 'subtotal', 'total-including']) {
      expect(ids.some(id => id.includes(foreignConcern))).toBe(false)
    }

    // Excluded by the ticket boundaries: no stock, no money movement, no netting
    // off a deposit, no warranty waiver and no imported foreign-law boilerplate.
    for (const banned of ['availability', 'in-stock', 'stock-', 'inventory-level', 'reserve', 'deposit-capture', 'deposit-refund', 'auto-deduct', 'deduction', 'warranty-waiver', 'ucc', 'governing-law', 'password']) {
      expect(ids.some(id => id.includes(banned))).toBe(false)
    }
    expect(fields.map(field => field.type)).not.toContain('password')

    // Availability is never implied, and a deposit is never taken, returned or
    // netted: the status list simply has no automatic-deduction state to pick.
    const depositStatus = fieldById(fields, 'rental-deposit-status')
    expect(optionIds(depositStatus)).toEqual([
      'deposit-none',
      'deposit-agreed-not-collected',
      'deposit-collected',
      'deposit-collected-partial',
      'deposit-returned',
      'deposit-returned-partial',
      'deposit-unknown',
    ])
    expect(depositStatus.help).toContain('אינו מקזז')
    expect(fieldById(fields, 'rental-deposit-amount').help).toContain('אינו גובה פיקדון')
    expect(fieldById(fields, 'rental-damage-claim-amount').help).toContain('ולא ניכוי שבוצע')
    expect(fieldById(fields, 'rental-price-vat').help).toContain('אינו מחשב מע"מ')
    expect(fieldById(fields, 'rental-cancellation-terms').help).toContain('אינו מחשב דמי ביטול')

    // Quantities are counted by a person: nothing is derived and no shortfall is
    // computed, so a partial return cannot silently become an accusation.
    expect(fieldById(fields, 'rental-missing-quantity').help).toContain('אינו מחשב אותו')
    expect(fieldById(fields, 'rental-handover-quantity').help).toContain('אינו מתריע על פער')
    expect(fieldById(fields, 'rental-item-quantity').help).toContain('אינו מחשב ביניהן הפרש')

    // A disagreement is recorded from both sides rather than resolved, and a
    // disputed return is a first-class outcome.
    const dispute = fieldById(fields, 'rental-damage-dispute')
    expect(optionIds(dispute)).toContain('dispute-responsibility')
    expect(dispute.help).toContain('אינה מכריעה')
    expect(optionIds(fieldById(fields, 'rental-return-condition'))).toContain('return-damage-disputed')
    expect(optionIds(fieldById(fields, 'rental-return-condition'))).toContain('return-partial-good')

    // The condition at issue is the baseline any later damage claim is measured
    // against, and admitting it was never checked stays an available answer.
    expect(optionIds(fieldById(fields, 'rental-condition-at-handover-out'))).toContain('condition-out-not-checked')
    expect(fieldById(fields, 'rental-condition-at-handover-out').help).toContain('נקודת ההשוואה')

    // There is no supported repeating item grid, so the free-text list is
    // honestly labelled as description rather than as tracked stock.
    expect(fieldById(fields, 'rental-additional-items').help).toContain('אינו מנהל אותם כמלאי')

    // Nothing is validated about the customer, and no reminder is promised.
    expect(fieldById(fields, 'rental-customer-id').help).toContain('אינו מאמת')
    expect(fieldById(fields, 'rental-customer-email').help).toContain('אינו שולח לו תזכורת החזרה')
    expect(fieldById(fields, 'rental-end-date').help).toContain('אינו מתריע')

    // The recorder actively confirms what the record is not.
    const acknowledgement = fieldById(fields, 'rental-recording-acknowledgement')
    expect(acknowledgement.type).toBe('checkbox')
    expect(acknowledgement.required).toBe(true)
    expect(acknowledgement.help).toContain('אינה הסכם')

    // The success screen describes a saved record and denies every booking,
    // stock, money and legal claim the ticket rules out.
    const submitted = localized.structure.submitted_text
    expect(submitted).toContain('אינה הזמנה מאושרת')
    expect(submitted).toContain('אינה שריון ציוד')
    expect(submitted).toContain('אינה בדיקת זמינות במלאי')
    expect(submitted).toContain('אינה הסכם השכרה')
    expect(submitted).toContain('אינה מקזזת נזק')
    expect(submitted).toContain('עורך דין בישראל')
    expect(submitted).not.toMatch(/ההזמנה אושרה|הציוד שוריין|ההסכם נחתם|הפיקדון הוחזר בהצלחה/)
    expect(localized.structure.description).toContain('אינו בודק זמינות ציוד')

    // The declared limits stay on the page rather than only in the success text.
    expect(localized.description).toContain('אינו מנהל מלאי')
    expect(localized.description).toContain('אינו גובה כסף')
    expect(localized.description).toContain('אינו מקזז נזק מהפיקדון')
    expect(localized.description).toContain('אינו מבטיח אכיפות משפטית')
    expect(localized.description).toContain('עורך דין בישראל')
    const promiseScope = [localized.description, localized.short_description, localized.structure.submitted_text].join(' ')
    expect(promiseScope).not.toMatch(/(?<!אינו |אינה |ואינו |ואינה |אין בו |אין )מבטיח|מובטח|אכיף משפטית|מאושר משפטית/)
    // The FAQ may quote the claim in its question, but must deny it in the answer.
    for (const marker of ['הטופס בודק אם הציוד פנוי', 'הטופס גובה את הפיקדון']) {
      const entry = localized.questions.find(question => question.question.includes(marker))
      expect(entry).toBeDefined()
      expect(entry.answer).toMatch(/^לא\./)
    }

    // Plan-gated capabilities are labelled where they are offered, using the
    // limits that api/config/plans.php actually enforces on Free.
    for (const id of ['rental-terms-attachment', 'rental-handover-photos', 'rental-return-photos']) {
      expect(fieldById(fields, id).help).toContain('אינה זמינה במסלול Free')
    }
    expect(fieldById(fields, 'rental-customer-signature').help).toContain('5 רשומות חתומות בחודש קלנדרי')
    expect(fieldById(fields, 'rental-customer-signature').help).toContain('אינה אימות זהות מוסמך')
    expect(fieldById(fields, 'rental-supplier-signature').help).toContain('אינה הופכת רשומה להסכם')

    // SEO copy stays truthful and inside the audited desktop SERP budget.
    expect(localized.seo_description).toContain('השכרת')
    expect(localized.seo_description.length).toBeLessThanOrEqual(160)
    expect(localized.seo_title.length).toBeLessThanOrEqual(60)

    // Neighbours with a different job are linked, not duplicated.
    for (const neighbour of [
      'rental-agreement-form-template',
      'venue-rental-request-form-template',
      'price-quote-form-template',
      'employee-equipment-handover-form-template',
    ]) {
      expect(localized.description).toContain(`/templates/${neighbour}`)
    }
  })
})
