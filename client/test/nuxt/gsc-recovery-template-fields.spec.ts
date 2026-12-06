// @vitest-environment nuxt
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent, reactive, ref } from 'vue'
import { createPinia, setActivePinia, storeToRefs } from 'pinia'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { localCatalogRecords, localizeTemplateForLocale, getLocalTemplatesForIndustry, getTemplatePageFallback, ownTemplateContentHe, warmTemplateQueries } from '../support/template-content.js'
import { isOwnedTemplateSlug } from '../support/template-ownership.js'
import { useTemplates } from '~/composables/query/useTemplates'
import { projectTemplateCard } from '~/lib/templates/template-localization'
import { buildCreateFormData } from '~/lib/forms/createFlow'
import { resolvePostAuthDestination } from '~/lib/auth/post-auth-destination'
import { FALLBACK_PLAN_MATRIX } from '~/lib/billing/plan-matrix'
import { useWorkingFormStore } from '~/stores/working_form'
import BlockRenderer from '~/components/open/forms/BlockRenderer.vue'
import TextInput from '~/components/forms/core/TextInput.vue'
import TextAreaInput from '~/components/forms/core/TextAreaInput.vue'
import CheckboxInput from '~/components/forms/core/CheckboxInput.vue'
import FlatSelectInput from '~/components/forms/core/FlatSelectInput.vue'
import blockTypes from '~/data/blocks_types.json'
import templateTypes from '~/data/forms/templates/types.json'
import templateIndustries from '~/data/forms/templates/industries.json'
import healthDeclarationPage from '~/data/templates/pages/health-declaration-form-template.json'

const api = vi.hoisted(() => ({ get: vi.fn(), list: vi.fn() }))
const state = vi.hoisted(() => ({
  user: { value: null as null | { id: number } },
  route: {
    name: 'forms-create', params: {}, query: {} as Record<string, string>,
    path: '/forms/create', fullPath: '/forms/create',
  },
}))
vi.mock('~/api/templates', () => ({ templatesApi: api }))
vi.mock('~/components/open/forms/components/FormEditor.vue', () => ({
  __esModule: true,
  default: { name: 'FormEditor', template: '<div data-editor />' },
}))
mockNuxtImport('useRoute', () => () => state.route)
mockNuxtImport('useRouter', () => () => ({ push: vi.fn(), options: { history: { state: {} } } }))
mockNuxtImport('useAuth', () => () => ({
  user: () => ({ data: state.user }),
  acknowledgeCreationWelcome: () => ({ mutate: vi.fn() }),
}))
mockNuxtImport('useCurrentWorkspace', () => () => ({
  current: ref({ id: 7, features: { file_upload: false, partial_submissions: false } }),
}))
mockNuxtImport('useWorkspaces', () => () => ({ invalidateAll: vi.fn() }))
mockNuxtImport('useForms', () => () => ({
  detail: () => ({ data: ref(null), isLoading: ref(false), error: ref(null) }),
}))
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('useAlert', () => () => ({ success: vi.fn(), error: vi.fn() }))
mockNuxtImport('useAmplitude', () => () => ({ logEvent: vi.fn() }))
mockNuxtImport('useConfetti', () => () => ({ play: vi.fn(), stop: vi.fn() }))

import CreatePage from '~/pages/forms/create/index.vue'

const slugs = ['health-declaration-form-template', 'form-135'] as const

beforeAll(() => warmTemplateQueries([...slugs], { cards: true }))

type Slug = typeof slugs[number]
// Overlaying the Hebrew fields by identity on a reordered base applies only
// while a template is legacy: a Formy-owned file is the whole record. That
// case runs only then; the catalog, detail and content cases run for both.
const legacy = (slug: Slug) => it.runIf(!isOwnedTemplateSlug(slug))
type Row = [suffix: string, type: string, required: boolean]
const definitions: Record<Slug, { prefix: string, rows: Row[], faqCount: number }> = {
  'health-declaration-form-template': {
    prefix: 'activity-health-',
    faqCount: 11,
    rows: [
      ['intro', 'nf-text', false],
      ['organizer-notice', 'nf-text', false],
      ['activity-name', 'text', true],
      ['activity-dates', 'text', true],
      ['group', 'text', false],
      ['participant-name', 'text', true],
      ['age-group', 'select', false],
      ['declarant-role', 'select', true],
      ['declarant-phone', 'phone_number', true],
      ['declarant-email', 'email', false],
      ['emergency-name', 'text', true],
      ['emergency-relation', 'text', false],
      ['emergency-phone', 'phone_number', true],
      ['restrictions', 'text', false],
      ['allergies', 'text', false],
      ['support-needs', 'text', false],
      ['private-follow-up', 'select', true],
      ['contact-preference', 'text', false],
      ['read-confirmation', 'checkbox', true],
      ['declarant-name', 'text', true],
      ['declaration-date', 'date', true],
    ],
  },
  'form-135': {
    prefix: 'form-135-',
    faqCount: 9,
    rows: [
      ['intro', 'nf-text', false],
      ['recipient-notice', 'nf-text', false],
      ['refund-tax-year', 'number', true],
      ['suitability', 'select', true],
      ['income-sources', 'multi_select', true],
      ['income-notes', 'text', false],
      ['spouse-context', 'select', true],
      ['spouse-income', 'multi_select', false],
      ['spouse-notes', 'text', false],
      ['documents-notice', 'nf-text', false],
      ['documents-106', 'select', false],
      ['documents-other-income', 'select', false],
      ['documents-benefits', 'select', false],
      ['documents-insurance', 'select', false],
      ['documents-161', 'select', false],
      ['documents-reliefs', 'select', false],
      ['documents-bank', 'select', false],
      ['contact-name', 'text', true],
      ['contact-email', 'email', true],
      ['contact-phone', 'phone_number', false],
      ['notes', 'text', false],
      ['preparation-acknowledgment', 'checkbox', true],
    ],
  },
}
const overrides = ownTemplateContentHe
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))
const optionsOf = field => field[field.type]?.options || []
const localize = template => localizeTemplateForLocale(template, 'he')
const wrappers: ReturnType<typeof mount>[] = []
const clients: QueryClient[] = []
let pinia: ReturnType<typeof createPinia>

function seededTemplate(slug: Slug) {
  const row = localCatalogRecords().find(entry => entry.slug === slug)
  expect(row, `${slug} must be in the local catalog the insert-only seed migration seeds`).toBeDefined()
  // These are public house records in production, not creator-owned templates
  // that would bypass the Hebrew overlay and hide a missing localization entry.
  return { ...clone(row), id: 9100 + slugs.indexOf(slug), creator_id: null, from_prod: false, publicly_listed: true }
}

function assertFields(slug: Slug, fields) {
  const { prefix, rows } = definitions[slug]
  expect(fields.map(field => [field.id, field.type, field.required]))
    .toEqual(rows.map(([id, type, required]) => [`${prefix}${id}`, type, required]))
  const ids = fields.map(field => field.id)
  expect(new Set(ids).size).toBe(fields.length)
  const optionIds: string[] = []
  for (const field of fields) {
    expect(blockTypes[field.type]?.available_in, field.id).toContain('classic')
    expect(field.name, field.id).toMatch(/[\u0590-\u05ff]/)
    expect(field.hidden, field.id).toBe(false)
    expect(field.value, field.id).toBeUndefined()
    expect(field.default_value, field.id).toBeUndefined()
    expect(field.prefill ?? null, field.id).toBeNull()
    expect(field.prefill_today, field.id).not.toBe(true)
    if (field.type === 'date') expect(field.with_time).toBe(false)
    if (!['select', 'multi_select'].includes(field.type)) continue
    const options = optionsOf(field)
    expect(options.length, field.id).toBeGreaterThan(1)
    expect(new Set(options.map(option => option.name)).size, field.id).toBe(options.length)
    expect(field[field.type === 'select' ? 'multi_select' : 'select'], field.id).toBeUndefined()
    for (const option of options) {
      expect(option.id, field.id).toMatch(new RegExp(`^${prefix}`))
      expect(option.name, option.id).toMatch(/[\u0590-\u05ff]/)
      optionIds.push(option.id)
    }
  }
  expect(new Set([...ids, ...optionIds]).size).toBe(ids.length + optionIds.length)
}

function assertPrivacyDefaults(structure) {
  expect(structure).toMatchObject({
    presentation_style: 'classic', language: 'he', layout_rtl: true,
    auto_save: false, enable_partial_submissions: false,
  })
  expect(structure.signing_flow_enabled).not.toBe(true)
  expect(structure.properties.length).toBeLessThanOrEqual(FALLBACK_PLAN_MATRIX.tiers.free.limits.fields_per_form)
  for (const field of structure.properties) {
    expect(['files', 'signature', 'payment', 'computed', 'nf-code']).not.toContain(field.type)
    expect(field.file_upload).not.toBe(true)
    expect(field.secret_input).not.toBe(true)
    expect(field.name).not.toMatch(/מספר (זהות|תעודה|חשבון)|תעודת זהות|דרכון|סכום הכנסה|אבחנה/)
  }
}

function mountQuery(setup) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
  const wrapper = mount(defineComponent({ setup, template: '<div />' }), {
    global: { plugins: [[VueQueryPlugin, { queryClient: client }]] },
  })
  clients.push(client)
  wrappers.push(wrapper)
  return wrapper.vm.query
}

function detailQuery(slug: Slug, directCreate: boolean) {
  return mountQuery(() => ({
    query: useTemplates().detail(() => slug, {
      transform: directCreate
        ? template => Promise.resolve(localizeTemplateForLocale(template, 'he'))
        : localize,
    }),
  }))
}

function renderInputs(slug: Slug) {
  const structure = localize(getTemplatePageFallback(slug)).structure
  const fields = structure.properties.filter(field =>
    ['text', 'email', 'number', 'checkbox', 'nf-text'].includes(field.type) || field.without_dropdown)
  const answers = reactive<Record<string, unknown>>(Object.fromEntries(
    fields.map(field => [field.id, field.type === 'checkbox' ? false : field.type === 'multi_select' ? [] : '']),
  ))
  const formManager = { form: answers, config: ref(structure), strategy: ref({}), darkMode: ref(false) }
  const wrapper = mount(defineComponent({
    components: { BlockRenderer },
    setup: () => ({ fields, structure, formManager }),
    template: '<div :dir="structure.layout_rtl ? \'rtl\' : \'ltr\'"><BlockRenderer v-for="field in fields" :key="field.id" :block="field" :form-manager="formManager" /></div>',
  }), {
    global: {
      plugins: [pinia],
      components: { TextInput, TextAreaInput, CheckboxInput, FlatSelectInput },
      mocks: { $t: (key: string) => key },
      stubs: {
        InputWrapper: { props: ['label'], template: '<div><label>{{ label }}</label><slot /></div>' },
        InputLabel: { props: ['label'], template: '<label>{{ label }}</label>' },
        InputHelp: true, UIcon: true, UButton: true, USkeleton: true,
        UTooltip: { template: '<div><slot /></div>' },
      },
    },
  })
  wrappers.push(wrapper)
  return { wrapper, answers }
}

beforeEach(() => {
  vi.clearAllMocks()
  api.get.mockReset()
  api.list.mockReset()
  pinia = createPinia()
  setActivePinia(pinia)
  state.user = ref(null)
  state.route = reactive({ name: 'forms-create', params: {}, query: {}, path: '/forms/create', fullPath: '/forms/create' })
  vi.stubGlobal('useWorkingFormStore', useWorkingFormStore)
  vi.stubGlobal('storeToRefs', storeToRefs)
  vi.stubGlobal('useAppStore', () => ({ quickRegisterModal: false }))
  vi.stubGlobal('useI18n', () => ({ t: (key: string) => key, locale: ref('he') }))
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  clients.splice(0).forEach(client => client.clear())
  useWorkingFormStore().reset()
  vi.unstubAllGlobals()
})

describe.each(slugs)('%s catalog, localization and creation', (slug) => {
  it.each(['fallback', 'seed'])('retains complete fields and FAQs from a production-like %s record', (source) => {
    const base = source === 'seed' ? seededTemplate(slug) : clone(getTemplatePageFallback(slug))
    const before = JSON.stringify(base)
    const localized = localize(base)
    assertFields(slug, localized.structure.properties)
    assertPrivacyDefaults(localized.structure)
    expect(localized.name).toBe(getTemplatePageFallback(slug).name)
    expect(localized.h1).toBe(getTemplatePageFallback(slug).h1)
    expect(localized.description).toBe(base.description)
    expect(localized.short_description).toBe(base.short_description)
    expect(localized.structure).toEqual(base.structure)
    expect(localized.questions).toHaveLength(definitions[slug].faqCount)
    // The Hebrew layer's FAQ, which a fallback carries too. health-declaration's
    // page file sets the FAQ its page shows, and its Hebrew layer carries the
    // same questions, so the API's readers get what the page shows.
    expect(overrides[slug].questions).toEqual(localized.questions)
    expect(getTemplatePageFallback(slug).questions).toEqual(overrides[slug].questions)
    if (slug === 'health-declaration-form-template') expect(overrides[slug].questions).toEqual(healthDeclarationPage.questions)
    expect(localize({ ...base, questions: [] }).questions).toEqual(localized.questions)
    expect(localize(localized)).toEqual(localized)
    expect(JSON.stringify(base)).toBe(before)
  })

  legacy(slug)('inherits Hebrew fields by their authored identity, not positional translations', () => {
    const base = clone(getTemplatePageFallback(slug))
    base.structure.properties.reverse()
    const localized = localize(base)
    expect(localized.structure.properties).toEqual(base.structure.properties)
    assertFields(slug, [...localized.structure.properties].reverse())
  })

  it('uses existing taxonomy and real related templates', () => {
    const template = getTemplatePageFallback(slug)
    for (const type of template.types) expect(templateTypes[type]).toBeDefined()
    for (const industry of template.industries) {
      expect(templateIndustries[industry]).toBeDefined()
      expect(getLocalTemplatesForIndustry(industry).some(entry => entry.slug === slug)).toBe(true)
    }
    for (const related of template.related_templates) {
      expect(related).not.toBe(slug)
      expect(localize(getTemplatePageFallback(related)), related).toBeTruthy()
    }
  })

  // The gallery lists cards: the card fields of the template's localized
  // record. The record itself, with its fields and FAQs, comes from detail().
  it.each(['api', 'local'])('appears exactly once as its localized gallery card from %s catalog data', async (source) => {
    const record = source === 'api' ? seededTemplate(slug) : clone(getTemplatePageFallback(slug))
    api.list.mockResolvedValue(source === 'api' ? [record] : [])
    const params = { summary: true, public_only: true }
    const query = mountQuery(() => ({ query: useTemplates().list({ params, localize: 'card' }) }))
    await vi.waitFor(() => expect(query.isSuccess.value).toBe(true))
    const matches = query.data.value.filter(entry => entry.slug === slug)
    expect(matches).toHaveLength(1)
    const { local_only: localOnly, ...card } = matches[0]
    // An owned template's card is built from its file, in place of the API's row.
    expect(localOnly).toBe(source === 'local' || isOwnedTemplateSlug(slug) ? true : undefined)
    expect(card).toEqual(projectTemplateCard(localize(record)))
    expect(card.name).toBe(getTemplatePageFallback(slug).name)
    expect(api.list).toHaveBeenCalledWith(params)
  })

  for (const directCreate of [false, true]) {
    it.each(['api', 'empty-api-structure', 'fallback'])(`keeps the actual detail transform (direct-create=${directCreate}) with %s`, async (source) => {
      if (source === 'fallback') api.get.mockRejectedValue({ statusCode: 404 })
      else {
        const record = seededTemplate(slug)
        if (source === 'empty-api-structure') record.structure = { properties: [] }
        api.get.mockResolvedValue(record)
      }
      const query = detailQuery(slug, directCreate)
      await vi.waitFor(() => expect(query.isSuccess.value).toBe(true))
      expect(api.get).toHaveBeenCalledWith(slug, {})
      assertFields(slug, query.data.value.structure.properties)
      assertPrivacyDefaults(query.data.value.structure)
      expect(query.data.value.questions).toEqual(overrides[slug].questions)
      const created = buildCreateFormData({
        baseFormData: { visibility: 'draft', auto_save: true, enable_partial_submissions: true },
        structure: clone(query.data.value.structure),
        sourceTemplate: slug, preserveStructureStyle: true, seedImage: false,
      })
      assertFields(slug, created.properties)
      assertPrivacyDefaults(created)
      expect(created.template_source).toEqual({ contract: 'template-origin-v1', slug })
      expect(created.visibility).toBe('draft')
      expect(created.description).toBe(getTemplatePageFallback(slug).structure.description)
      expect(created.submitted_text).toBe(getTemplatePageFallback(slug).structure.submitted_text)
    })
  }

  it.each(['api', 'fallback'])('applies the selected template in the real post-auth create page from %s', async (source) => {
    const destination = resolvePostAuthDestination({ isNewUser: true, template: slug })
    expect(destination).toEqual({ name: 'forms-create', query: { template: slug } })
    state.user.value = { id: 42 }
    state.route.query = destination.query
    state.route.fullPath = `/forms/create?template=${slug}`
    if (source === 'api') api.get.mockResolvedValue(seededTemplate(slug))
    else api.get.mockRejectedValue({ statusCode: 404 })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })
    const wrapper = mount(CreatePage, {
      global: {
        plugins: [pinia, [VueQueryPlugin, { queryClient: client }]],
        mocks: { $t: (key: string) => key },
        stubs: {
          NuxtLink: { template: '<a><slot /></a>' },
          Icon: true, UIcon: true, Loader: true, UAlert: true, USkeleton: true,
          FormImportModal: true, CreateFormAiComposer: true, AiClarificationReview: true,
          PlanStrippedFeaturesNotice: true,
          OnboardingSignupSourceCard: true,
          UButton: { props: ['label'], template: '<button>{{ label }}<slot /></button>' },
        },
      },
    })
    clients.push(client)
    wrappers.push(wrapper)
    await vi.waitFor(() => {
      expect(wrapper.get('[data-testid="create-method-predefined"]').element.disabled).toBe(false)
      expect(wrapper.text()).toContain(getTemplatePageFallback(slug).name)
    })
    expect(useWorkingFormStore().content).toBeNull()
    expect(wrapper.find('[data-editor]').exists()).toBe(false)
    await wrapper.get('[data-testid="create-method-predefined"]').trigger('click')
    await flushPromises()
    const form = useWorkingFormStore().content.data()
    assertFields(slug, form.properties)
    assertPrivacyDefaults(form)
    expect(form.template_source).toEqual({ contract: 'template-origin-v1', slug })
    expect(form.submitted_text).toBe(getTemplatePageFallback(slug).structure.submitted_text)
    expect(wrapper.find('[data-editor]').exists()).toBe(true)
  })
})

describe('activity declaration boundaries and rendered answers', () => {
  const slug: Slug = 'health-declaration-form-template'

  it('allows self, parent or guardian declarations without forcing sensitive disclosures', () => {
    const template = localize(getTemplatePageFallback(slug))
    const fields = Object.fromEntries(template.structure.properties.map(field => [field.id, field]))
    expect(optionsOf(fields['activity-health-declarant-role']).map(option => option.id)).toEqual([
      'activity-health-role-self', 'activity-health-role-parent', 'activity-health-role-guardian',
    ])
    for (const suffix of ['restrictions', 'allergies', 'support-needs']) {
      expect(fields[`activity-health-${suffix}`]).toMatchObject({ type: 'text', multi_lines: true, required: false })
    }
    expect(optionsOf(fields['activity-health-private-follow-up']).at(-1).name).toContain('לפני מסירת פרטים')
    expect(fields['activity-health-declarant-name']).toMatchObject({ type: 'text', required: true, multi_lines: false })
    expect(fields['activity-health-declarant-name'].help).toContain('לא חתימה אלקטרונית מאושרת או מאובטחת')
    expect(fields['activity-health-intro'].content).toContain('אין בו אישור רפואי')
    expect(template.structure.submitted_text).toContain('אישור קבלה בלבד')
    expect(template.structure.submitted_text).toContain('לא התקבלה החלטה אוטומטית')
    expect(template.structure.submitted_text).toContain('אינו קביעת כשירות או אישור השתתפות')
    expect(template.description).toContain('אינו הטופס הרשמי של מערכת החינוך')
    expect(template.industries).toEqual(['education_forms', 'entertainment_forms'])
  })

  it('renders Hebrew roles, private follow-up, optional text and a typed acknowledgment', async () => {
    const { wrapper, answers } = renderInputs(slug)
    expect(wrapper.attributes('dir')).toBe('rtl')
    expect(wrapper.text()).toContain('אין בו אישור רפואי')
    const roles = wrapper.get('[id="activity-health-declarant-role"]').findAll('[role="radio"]')
    expect(roles).toHaveLength(3)
    await roles[1].trigger('click')
    expect(answers['activity-health-declarant-role']).toBe('אני הורה של המשתתף או המשתתפת')
    const privateOptions = wrapper.get('[id="activity-health-private-follow-up"]').findAll('[role="radio"]')
    await privateOptions[2].trigger('click')
    expect(answers['activity-health-private-follow-up']).toContain('לפני מסירת פרטים נוספים')
    for (const suffix of ['restrictions', 'allergies', 'support-needs']) {
      const field = wrapper.get(`textarea[name="activity-health-${suffix}"]`)
      expect(field.attributes('required')).toBeUndefined()
      expect(answers[`activity-health-${suffix}`]).toBe('')
    }
    const name = wrapper.get('input[name="activity-health-declarant-name"]')
    expect(name.attributes('type')).toBe('text')
    await name.setValue('הורה לדוגמה')
    expect(answers['activity-health-declarant-name']).toBe('הורה לדוגמה')
    const acknowledgment = wrapper.get('input[name="activity-health-read-confirmation"]')
    expect(acknowledgment.element.checked).toBe(false)
    expect(acknowledgment.attributes('required')).toBeDefined()
    await acknowledgment.setValue(true)
    expect(answers['activity-health-read-confirmation']).toBe(true)
    expect(wrapper.find('canvas').exists()).toBe(false)
    expect(wrapper.find('input[type="file"]').exists()).toBe(false)
  })
})

describe('Form 135 preparation boundaries and rendered answers', () => {
  const slug: Slug = 'form-135'

  it('organizes year-specific preparation and document availability without financial identifiers', () => {
    const template = localize(getTemplatePageFallback(slug))
    const fields = Object.fromEntries(template.structure.properties.map(field => [field.id, field]))
    expect(fields['form-135-refund-tax-year']).toMatchObject({ type: 'number', required: true })
    expect(template.structure.properties.filter(field => field.type === 'number').map(field => field.id)).toEqual(['form-135-refund-tax-year'])
    expect(optionsOf(fields['form-135-suitability']).at(-1).id).toBe('form-135-suitability-unsure')
    expect(fields['form-135-spouse-income'].required).toBe(false)
    expect(fields['form-135-spouse-notes'].required).toBe(false)
    for (const category of ['106', 'other-income', 'benefits', 'insurance', '161', 'reliefs', 'bank']) {
      const field = fields[`form-135-documents-${category}`]
      expect(field).toMatchObject({ type: 'select', required: false })
      expect(optionsOf(field).some(option => option.id.endsWith('-not-applicable'))).toBe(true)
      expect(optionsOf(field).some(option => option.id.endsWith('-unsure'))).toBe(true)
    }
    expect(fields['form-135-documents-reliefs'].help).toContain('אין לתאר מצב רפואי')
    expect(fields['form-135-documents-bank'].help).toContain('אין לכתוב כאן מספר חשבון')
    expect(template.structure.description).toContain('שאלון הכנה פרטי ב-Formy')
    expect(fields['form-135-intro'].content).toContain('לא טופס 135 הרשמי')
    expect(fields['form-135-preparation-acknowledgment'].help).toContain('אינה הגשה לרשות המסים')
    for (const denial of ['לא הוגשה בקשה לרשות המסים', 'לא נקבעה זכאות', 'לא אושר החזר']) {
      expect(template.structure.submitted_text).toContain(denial)
    }
    expect(template.fill_cta_label).toBe('יצירת שאלון הכנה פרטי ב-Formy')
    expect(template.description).toContain('טופס 1301')
    expect(template.description).toContain('עד שש שנים לאחר שנת המס')
  })

  it('starts with no tax year and records uncertainty rather than deciding eligibility', async () => {
    const { wrapper, answers } = renderInputs(slug)
    expect(wrapper.attributes('dir')).toBe('rtl')
    expect(wrapper.text()).toContain('לא טופס 135 הרשמי')
    const year = wrapper.get('input[name="form-135-refund-tax-year"]')
    expect(year.element.value).toBe('')
    expect(year.attributes('required')).toBeDefined()
    await year.setValue('2024')
    expect(answers['form-135-refund-tax-year']).toBe('2024')
    const suitability = wrapper.get('[id="form-135-suitability"]').findAll('[role="radio"]')
    await suitability[2].trigger('click')
    expect(answers['form-135-suitability']).toContain('אינני בטוח/ה')
    const incomes = wrapper.get('[id="form-135-income-sources"]').findAll('[role="checkbox"]')
    expect(incomes).toHaveLength(10)
    await incomes[0].trigger('click')
    expect(answers['form-135-income-sources']).toEqual(['שכר מעבודה אצל מעסיק אחד או יותר'])
    await wrapper.get('textarea[name="form-135-notes"]').setValue('חסר אישור אחד; אבקש לברר מה נדרש.')
    expect(answers['form-135-notes']).toContain('אבקש לברר')
    const acknowledgment = wrapper.get('input[name="form-135-preparation-acknowledgment"]')
    expect(acknowledgment.element.checked).toBe(false)
    await acknowledgment.setValue(true)
    expect(answers['form-135-preparation-acknowledgment']).toBe(true)
    expect(answers['form-135-refund-tax-year']).toBe('2024')
    expect(wrapper.find('canvas').exists()).toBe(false)
    expect(wrapper.find('input[type="file"]').exists()).toBe(false)
  })
})
