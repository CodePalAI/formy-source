// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { computed, ref, watch } from 'vue'
import { createPinia, setActivePinia, storeToRefs } from 'pinia'
import { useWorkingFormStore } from '~/stores/working_form.js'

const requestUpgrade = vi.fn()
const isAllowed = ref(true)
const workspace = ref<Record<string, unknown> | null>({ custom_domains: [] })

// Nuxt compiles auto-imports into real module imports, so these have to be
// module mocks rather than globals — the panel reaches the workspace query
// through `usePlanFeatureGate`, which is not mountable without a Nuxt app.
vi.mock('~/composables/usePlanFeatureGate', () => ({
  usePlanFeatureGate: () => ({
    isAllowed,
    requestUpgrade,
    minimumPlanFamily: computed(() => 'lite'),
    minimumPlanLabel: computed(() => 'Lite'),
    guard: (action: () => void) => action(),
  }),
}))

vi.mock('~/composables/query/useCurrentWorkspace.js', () => ({
  useCurrentWorkspace: () => ({ current: workspace, currentId: computed(() => 1) }),
}))

vi.mock('~/composables/useCrisp', () => ({
  useCrisp: () => ({ isEnabled: false, openHelpdeskArticle: vi.fn() }),
}))

vi.mock('~/composables/useAlert', () => ({
  useAlert: () => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }),
}))

vi.mock('~/composables/useFeatureFlag.js', () => ({
  useFeatureFlag: () => false,
  useFeatureFlagRef: () => ref(false),
}))

const globals = globalThis as unknown as Record<string, unknown>
globals.useWorkingFormStore = useWorkingFormStore
globals.storeToRefs = storeToRefs
globals.computed = computed
globals.ref = ref
globals.watch = watch
globals.useI18n = () => ({ t: (key: string) => key, locale: ref('he') })

// @ts-expect-error Vue SFC imports do not carry TypeScript declarations here.
import FormCustomSeo from '../../components/open/forms/components/form-components/FormCustomSeo.vue'

const passthrough = (tag = 'div') => ({ template: `<${tag}><slot /></${tag}>` })

const stubs = {
  VForm: passthrough('form'),
  ProTag: { template: '<span />' },
  UButton: { template: '<button type="button" />' },
  UIcon: { template: '<i />' },
  SeoPreview: { template: '<div class="seo-preview" />' },
  // Keep the `#help` slot so the character meters still render — that slot is
  // where this panel wires `measureField` into the UI.
  TextInput: { props: ['modelValue'], template: '<div><input /><slot name="help" /></div>' },
  TextAreaInput: { props: ['modelValue'], template: '<div><textarea /><slot name="help" /></div>' },
  ImageInput: { props: ['modelValue'], template: '<div class="image-input" />' },
  // Rendered transitively by the real inputs that VTU does not swap out.
  UModal: { template: '<div />' },
  UTabs: { template: '<div />' },
  Icon: { template: '<i />' },
  SelectInput: { props: ['modelValue'], template: '<div />' },
  ToggleSwitchInput: passthrough('label'),
}

const mountPanel = (form: Record<string, unknown> = {}) => {
  const store = useWorkingFormStore()
  store.set(form)

  const wrapper = mount(FormCustomSeo, {
    global: {
      stubs,
      // Any input that renders for real still reaches for the global `$t`.
      mocks: { $t: (key: string) => key },
    },
  })

  return { wrapper, form: store.content as Record<string, any> }
}

describe('FormCustomSeo', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    isAllowed.value = true
    workspace.value = { custom_domains: [] }
    requestUpgrade.mockClear()
  })

  it.each([
    ['missing', undefined],
    ['null', null],
    // PHP serialises an empty JSON object as `[]`, which used to break every
    // `v-model="form.seo_meta.page_title"` binding in this panel.
    ['legacy array', []],
  ])('normalizes %s seo_meta before the first render', (_label, seoMeta) => {
    const payload: Record<string, unknown> = { title: 'טופס' }
    if (seoMeta !== undefined) payload.seo_meta = seoMeta

    const { wrapper, form } = mountPanel(payload)

    expect(wrapper.exists()).toBe(true)
    expect(form.seo_meta).toEqual({
      page_title: null,
      page_description: null,
      page_thumbnail: null,
      page_favicon: null,
    })
  })

  it('keeps values that are already set', () => {
    const { form } = mountPanel({
      title: 'טופס',
      seo_meta: { page_title: 'כותרת', page_thumbnail: 'https://cdn.test/og.png' },
    })

    expect(form.seo_meta.page_title).toBe('כותרת')
    expect(form.seo_meta.page_thumbnail).toBe('https://cdn.test/og.png')
    expect(form.seo_meta.page_description).toBeNull()
  })

  it('drops a custom domain the workspace no longer owns', () => {
    const { form } = mountPanel({ title: 'טופס', custom_domain: 'gone.example.test' })

    expect(form.custom_domain).toBeNull()
  })

  it('renders the readiness score and one chip per check', () => {
    const { wrapper } = mountPanel({ title: 'טופס', can_be_indexed: true })

    expect(wrapper.text()).toContain('0%')
    expect(wrapper.findAll('[data-seo-check]').map(node => node.attributes('data-seo-check')))
      .toEqual(['title', 'description', 'thumbnail', 'favicon', 'indexable'])
  })

  it('scores a fully configured form at 100%', () => {
    const { wrapper } = mountPanel({
      title: 'טופס',
      can_be_indexed: true,
      seo_meta: {
        page_title: 'כ'.repeat(45),
        page_description: 'ת'.repeat(140),
        page_thumbnail: 'https://cdn.test/og.png',
        page_favicon: 'https://cdn.test/favicon.png',
      },
    })

    expect(wrapper.text()).toContain('100%')
  })

  it('keeps readiness and paid field previews visible for free workspaces', () => {
    isAllowed.value = false
    const { wrapper } = mountPanel({ title: 'טופס' })

    expect(wrapper.text()).toContain('editor.form_settings.seo.readiness_title')
    expect(wrapper.findAll('[inert]')).toHaveLength(4)
    expect(wrapper.find('[data-seo-check="indexable"]').exists()).toBe(true)
  })

  it('grades the title meter against the recommended budget', () => {
    const { wrapper } = mountPanel({
      title: 'טופס',
      seo_meta: { page_title: 'כ'.repeat(45), page_description: null },
    })

    expect(wrapper.text()).toContain('editor.form_settings.seo.meter.title.good')
    expect(wrapper.text()).toContain('editor.form_settings.seo.meter.description.empty')
  })

  it('names the real fallback in the description empty state', () => {
    const withFormDescription = mountPanel({ title: 'טופס', description: '<p>תיאור</p>' })
    expect(withFormDescription.wrapper.text())
      .toContain('editor.form_settings.seo.meter.description.empty')

    // Without one, a branded form's share card carries the short Formy credit…
    setActivePinia(createPinia())
    const branded = mountPanel({ title: 'טופס' })
    expect(branded.wrapper.text())
      .toContain('editor.form_settings.seo.meter.description.empty_branding_credit')

    // …and a white-label form's ships with no description line at all.
    setActivePinia(createPinia())
    const whiteLabel = mountPanel({ title: 'טופס', no_branding: true })
    expect(whiteLabel.wrapper.text())
      .toContain('editor.form_settings.seo.meter.description.empty_no_fallback')
  })

  it('flags a title past the truncation point', () => {
    const { wrapper } = mountPanel({
      title: 'טופס',
      seo_meta: { page_title: 'כ'.repeat(90) },
    })

    expect(wrapper.text()).toContain('editor.form_settings.seo.meter.title.long')
    expect(wrapper.find('[data-seo-check="title"]').attributes('data-seo-check-status')).toBe('warn')
  })
})
