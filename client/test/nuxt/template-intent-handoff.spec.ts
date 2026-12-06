// @vitest-environment nuxt
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { nextTick, reactive, ref } from 'vue'
import { createPinia, setActivePinia, storeToRefs } from 'pinia'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { buildCreateFormData, createNavigationQuery, resolveCreateEntry, CREATE_START_METHODS } from '~/lib/forms/createFlow'
import { resolvePostAuthDestination } from '~/lib/auth/post-auth-destination'
import { useWorkingFormStore } from '~/stores/working_form'
import templatePageFallbacks from '../support/template-content.js'

const state = vi.hoisted(() => ({
  user: { value: null as null | { id: number } },
  route: { name: 'register', params: { provider: 'google' } as Record<string, string>, query: {} as Record<string, string>, fullPath: '/register' },
  navigate: vi.fn((_options: Record<string, unknown>) => Promise.resolve(true)),
  callback: vi.fn(),
  send: vi.fn(() => Promise.resolve(true)),
  alert: { success: vi.fn(), error: vi.fn() },
}))
const showModal = ref(false)
const pendingToken = ref<string | null>(null)
const templateResult = ref<{ slug: string, structure: { properties: object[] } } | null>(null)
const templateError = ref<Error | null>(null)

mockNuxtImport('useRoute', () => () => state.route)
mockNuxtImport('useRouter', () => () => ({ push: vi.fn(), options: { history: { state: {} } } }))
mockNuxtImport('useAlert', () => () => state.alert)
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('useAmplitude', () => () => ({ logEvent: vi.fn() }))
mockNuxtImport('useAuth', () => () => ({
  user: () => ({ data: state.user }),
  acknowledgeCreationWelcome: () => ({ mutate: vi.fn() }),
}))
mockNuxtImport('useConfetti', () => () => ({ play: vi.fn(), stop: vi.fn() }))
mockNuxtImport('useCurrentWorkspace', () => () => ({ current: ref({ id: 7, features: {} }) }))
mockNuxtImport('useWorkspaces', () => () => ({ invalidateAll: vi.fn() }))
mockNuxtImport('useForms', () => () => ({
  detail: () => ({ data: ref(null), isLoading: ref(false), error: ref(null) }),
}))
mockNuxtImport('useTemplates', () => () => ({
  detail: () => ({ data: templateResult, error: templateError, isSuccess: ref(true), isFetching: ref(false) }),
}))
vi.mock('@tanstack/vue-query', async (importOriginal) => ({
  ...await importOriginal<object>(),
  useQueryClient: () => ({ setQueryData: vi.fn() }),
}))
vi.mock('~/components/open/forms/components/FormEditor.vue', () => ({
  __esModule: true,
  default: { name: 'FormEditor', template: '<div data-editor />' },
}))
mockNuxtImport('useAuthFlow', () => () => ({
  showTwoFactorModal: showModal,
  pendingAuthToken: pendingToken,
  handleAuthSuccess: (response: { requires_2fa?: boolean }) => {
    showModal.value = Boolean(response.requires_2fa)
    pendingToken.value = response.requires_2fa ? 'synthetic-pending' : null
    return Promise.resolve()
  },
  handleTwoFactorError: (error: { data?: object }) => error.data,
  handleTwoFactorVerified: () => Promise.resolve({ isNewUser: false, source: 'google' }),
  handleTwoFactorCancel: vi.fn(),
}))
vi.mock('~/api/auth', () => ({ authApi: { oauth: { callback: (...args: unknown[]) => state.callback(...args) } } }))
vi.mock('~/composables/usePostAuthNavigation', () => ({ usePostAuthNavigation: () => ({ navigateAfterAuth: state.navigate }) }))
vi.mock('~/composables/useWindowMessage', () => ({
  WindowMessageTypes: { LOGIN_COMPLETE: 'login', OAUTH_PROVIDER_CONNECTED: 'provider' },
  useWindowMessage: () => ({ send: state.send, listen: vi.fn() }),
}))

import TemplatePageFooter from '~/components/pages/templates/TemplatePageFooter.vue'
import OAuthCallback from '~/pages/oauth/[provider]/callback.vue'
import CreatePage from '~/pages/forms/create/index.vue'
import GuestCreatePage from '~/pages/forms/create/guest.vue'

const globalOptions = {
  stubs: {
    NuxtLink: { props: ['to'], template: '<a :data-to="JSON.stringify(to)"><slot /></a>' },
    LandingContact: {
      props: ['ctaWithRef'],
      template: '<a data-contact :data-to="JSON.stringify(ctaWithRef(\'home_contact_cta\'))" />',
    },
    SiteFooter: true, Icon: true, UIcon: true, Loader: true, UAlert: true, USkeleton: true,
    CreateFormStartWorkspace: true, AiClarificationReview: true, PlanStrippedFeaturesNotice: true,
    OnboardingSignupSourceCard: true, CreateFormAiComposer: true,
    UButton: { props: ['label'], template: '<button>{{ label }}<slot /></button>' },
    AuthEntryScaffold: { template: '<div><slot /></div>' },
    TwoFactorVerificationModal: {
      name: 'TwoFactorVerificationModal',
      props: ['show', 'pendingAuthToken'], emits: ['verified', 'cancel'], template: '<div data-two-factor />',
    },
  },
  mocks: { $t: (key: string) => key },
}

beforeEach(() => {
  vi.clearAllMocks()
  setActivePinia(createPinia())
  vi.stubGlobal('useWorkingFormStore', useWorkingFormStore)
  vi.stubGlobal('storeToRefs', storeToRefs)
  vi.stubGlobal('useAppStore', () => ({ quickRegisterModal: false }))
  state.user.value = null
  state.route = reactive({ name: 'register', params: { provider: 'google' }, query: {}, fullPath: '/register' })
  templateResult.value = null
  templateError.value = null
  showModal.value = false
  pendingToken.value = null
  Object.defineProperty(window, 'opener', { configurable: true, value: null })
  state.send.mockResolvedValue(true)
  state.callback.mockResolvedValue({
    token: 'synthetic-token', new_user: true, is_invited: false,
    auth_intention: '/register?template=price-quote-form-template&ref=compare_jotform&plan=pro&yearly=true',
  })
})
afterEach(() => vi.restoreAllMocks())

describe('template handoff components', () => {
  it.each([false, true])('keeps footer and contact selection for authenticated=%s', async (authenticated) => {
    state.user.value = authenticated ? { id: 42 } : null
    const wrapper = mount(TemplatePageFooter, { props: { templateSlug: 'price-quote-form-template' }, global: globalOptions })
    await nextTick()
    const contact = JSON.parse(wrapper.get('[data-contact]').attributes('data-to'))
    expect(contact).toEqual({
      name: authenticated ? 'forms-create' : 'forms-create-guest',
      query: { template: 'price-quote-form-template', ref: 'home_contact_cta' },
    })
    expect(wrapper.findAll('a[data-to]').some(link => {
      const to = JSON.parse(link.attributes('data-to'))
      return to?.query?.template === 'price-quote-form-template' && to?.name === contact.name
    })).toBe(true)
    wrapper.unmount()
  })

  it('carries a comparison origin from a legacy welcome link into creation', () => {
    // The launchpad that used to build this link is gone; the contract it
    // encoded is not. A `/welcome?template=…&ref=compare_tally` link in the
    // wild still has to arrive at creation with both halves intact.
    expect(resolveCreateEntry(
      { template: 'price-quote-form-template', ref: 'compare_tally', from: 'welcome' },
      { aiAvailable: true, isAuthenticated: true },
    )).toMatchObject({
      template: 'price-quote-form-template',
      templateRef: 'compare_tally',
    })
  })

  it('builds the actual selected fields and discards stale source on another start', () => {
    const properties = [{ id: 'fixture-name', type: 'text', name: 'Synthetic name' }]
    const first = buildCreateFormData({
      baseFormData: { visibility: 'draft' }, structure: { properties },
      sourceTemplate: 'price-quote-form-template', sourceRef: 'compare_jotform',
    })
    expect(first.properties).toEqual(properties)
    expect(first).toMatchObject({
      language: 'he', layout_rtl: true,
      template_source: { contract: 'template-origin-v1', slug: 'price-quote-form-template', ref: 'compare_jotform' },
    })
    const second = buildCreateFormData({ structure: first, sourceTemplate: 'rental-agreement-form-template' })
    expect(second.template_source).toEqual({ contract: 'template-origin-v1', slug: 'rental-agreement-form-template' })
    expect(buildCreateFormData({ structure: first }).template_source).toEqual({ contract: 'template-origin-v1' })
    expect(buildCreateFormData({ structure: first, sourceTemplate: '../invalid' }).template_source)
      .toEqual({ contract: 'template-origin-v1', slug: null })
    // The template survives a change of method so that stepping back through
    // the wizard finds the row the visitor arrived on still selected; only the
    // hero handoff, which cannot be replayed, is dropped.
    expect(createNavigationQuery({ template: 'price-quote-form-template', from: 'welcome' }, CREATE_START_METHODS.AI))
      .toEqual({ base: 'ai', template: 'price-quote-form-template' })
    expect(createNavigationQuery({ template: 'price-quote-form-template' }, CREATE_START_METHODS.AI, { dropTemplate: true }))
      .toEqual({ base: 'ai' })
  })
})

describe('OAuth callback component', () => {
  it.each(['detached', 'no-ack'])('restores bounded template and paid context on %s completion', async (mode) => {
    if (mode === 'no-ack') {
      Object.defineProperty(window, 'opener', { configurable: true, value: { closed: false } })
      state.send.mockResolvedValue(false)
    }
    const close = vi.spyOn(window, 'close').mockImplementation(() => {})
    const wrapper = mount(OAuthCallback, { global: globalOptions })
    await flushPromises()
    expect(state.navigate).toHaveBeenCalledWith({
      isNewUser: true, isInvited: false, template: 'price-quote-form-template', templateRef: 'compare_jotform',
      checkoutPlan: 'pro', checkoutYearly: 'true',
    })

    expect(resolvePostAuthDestination(state.navigate.mock.calls[0][0])).toMatchObject({
      name: 'redirect-checkout', query: { plan: 'pro', yearly: 'true' },
    })
    expect(close).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('closes only after the opener acknowledges', async () => {
    Object.defineProperty(window, 'opener', { configurable: true, value: { closed: false } })
    const close = vi.spyOn(window, 'close').mockImplementation(() => {})
    const wrapper = mount(OAuthCallback, { global: globalOptions })
    await flushPromises()
    expect(close).toHaveBeenCalledOnce()
    expect(state.navigate).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('keeps template context through the two-factor modal', async () => {
    state.callback.mockRejectedValue({ data: {
      requires_2fa: true, pending_auth_token: 'synthetic-pending',
      auth_intention: '/register?template=price-quote-form-template&ref=compare_tally',
    } })
    const wrapper = mount(OAuthCallback, { global: globalOptions })
    await flushPromises()
    expect(state.navigate).not.toHaveBeenCalled()
    wrapper.getComponent({ name: 'TwoFactorVerificationModal' }).vm.$emit('verified', { token: 'synthetic' })
    await flushPromises()
    expect(state.navigate).toHaveBeenCalledWith({
      isNewUser: false, isInvited: false, template: 'price-quote-form-template', templateRef: 'compare_tally',
    })
    wrapper.unmount()
  })
})

const TEMPLATE_STRUCTURE = { properties: [{ id: 'synthetic-name', type: 'text', name: 'Synthetic name' }] }
const recoveryTemplateSlugs = ['health-declaration-form-template', 'form-135'] as const

describe('authenticated template initialization', () => {
  it.each(recoveryTemplateSlugs)('opens the actual %s fields with privacy-safe defaults', async (slug) => {
    const template = templatePageFallbacks[slug]
    state.user.value = { id: 42 }
    state.route.name = 'forms-create'
    state.route.query = { template: slug, ref: 'home_templates_cta' }
    templateResult.value = template

    const wrapper = mount(CreatePage, { global: globalOptions })
    await flushPromises()
    expect(useWorkingFormStore().content).toBeNull()
    await wrapper.get('[data-testid="create-method-predefined"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-editor]').exists()).toBe(true)
    expect(useWorkingFormStore().content.data()).toMatchObject({
      properties: template.structure.properties,
      language: 'he',
      layout_rtl: true,
      auto_save: false,
      enable_partial_submissions: false,
      template_source: { contract: 'template-origin-v1', slug, ref: 'home_templates_cta' },
    })
    wrapper.unmount()
  })

  /**
   * A template arrives as a proposal, not as a decision.
   *
   * Landing straight in the editor is what made a template link feel like a
   * trapdoor: the visitor pressed "use this template" on a marketing page and
   * the next thing they saw was a full form builder. The template now waits on
   * the method screen as one of the ways to start, and the editor opens when
   * they choose that row.
   */
  it('offers the arriving template on the method screen and applies it when chosen', async () => {
    state.route.name = 'forms-create'
    state.route.query = { template: 'price-quote-form-template', ref: 'compare_jotform' }
    templateResult.value = { slug: 'price-quote-form-template', structure: TEMPLATE_STRUCTURE }

    const wrapper = mount(CreatePage, { global: globalOptions })
    await flushPromises()

    expect(useWorkingFormStore().content).toBeNull()
    expect(wrapper.find('[data-editor]').exists()).toBe(false)

    const predefined = wrapper.find('[data-testid="create-method-predefined"]')
    // Reachable: the row is shut while the catalogue is still answering,
    // because the form it would open in that window is the contact starter
    // rather than the template that was asked for.
    expect(predefined.element.disabled).toBe(false)

    await predefined.trigger('click')
    await flushPromises()

    expect(useWorkingFormStore().content.data()).toMatchObject({
      properties: TEMPLATE_STRUCTURE.properties,
      template_source: { contract: 'template-origin-v1', slug: 'price-quote-form-template', ref: 'compare_jotform' },
    })
    expect(wrapper.find('[data-editor]').exists()).toBe(true)
    wrapper.unmount()
  })

  /**
   * A retired template costs its own row, not the whole screen.
   *
   * It used to replace the page with an error, which left someone who only
   * wanted to make a form with no way to make one. The method screen stays,
   * says the template could not be opened, and keeps every other route open.
   */
  it('keeps the method screen usable when the template cannot be loaded', async () => {
    state.route.name = 'forms-create'
    state.route.query = { template: 'expired-template' }
    templateError.value = new Error('template_unavailable')

    const wrapper = mount(CreatePage, { global: globalOptions })
    await flushPromises()

    expect(useWorkingFormStore().content).toBeNull()
    expect(wrapper.text()).toContain('forms.create.wizard.template_unavailable')
    expect(wrapper.text()).not.toContain('forms.create.start.error_title')
    expect(wrapper.find('[data-editor]').exists()).toBe(false)
    wrapper.unmount()
  })
})

describe('guest template initialization', () => {
  it.each(recoveryTemplateSlugs)('keeps the selected %s structure through guest creation', async (slug) => {
    const template = templatePageFallbacks[slug]
    state.route.name = 'forms-create-guest'
    state.route.query = { template: slug }
    templateResult.value = template
    const wrapper = mount(GuestCreatePage, { global: globalOptions })
    await flushPromises()

    expect(useWorkingFormStore().content.data()).toMatchObject({
      properties: template.structure.properties,
      auto_save: false,
      enable_partial_submissions: false,
      template_source: { contract: 'template-origin-v1', slug },
    })
    expect(wrapper.find('[data-editor]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('initializes the selected fields and source in the real working form', async () => {
    state.route.name = 'forms-create-guest'
    state.route.query = { template: 'price-quote-form-template', ref: 'compare_jotform' }
    templateResult.value = { slug: 'price-quote-form-template', structure: TEMPLATE_STRUCTURE }
    const wrapper = mount(GuestCreatePage, { global: globalOptions })
    await flushPromises()
    const form = useWorkingFormStore().content
    expect(form.data()).toMatchObject({
      properties: TEMPLATE_STRUCTURE.properties,
      template_source: { contract: 'template-origin-v1', slug: 'price-quote-form-template', ref: 'compare_jotform' },
    })
    expect(wrapper.find('[data-editor]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('does not silently create a blank form for an expired template', async () => {
    state.route.name = 'forms-create-guest'
    state.route.query = { template: 'expired-template' }
    templateError.value = new Error('template_unavailable')
    const wrapper = mount(GuestCreatePage, { global: globalOptions })
    await flushPromises()
    expect(useWorkingFormStore().content).toBeNull()
    expect(wrapper.text()).toContain('forms.create.start.error_title')
    expect(wrapper.find('[data-editor]').exists()).toBe(false)
    wrapper.unmount()
  })
})
