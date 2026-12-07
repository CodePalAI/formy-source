// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, shallowMount } from '@vue/test-utils'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { SelectContent, SelectItem, SelectItemText, SelectRoot, SelectTrigger, SelectValue, SelectViewport } from 'reka-ui'
import { computed, defineComponent, h, nextTick, reactive, ref } from 'vue'

const state = vi.hoisted(() => {
  const formData = { name: '' } as Record<string, unknown>
  const makeRef = <T,>(value: T) => ({ __v_isRef: true, value })
  return {
    formData,
    submit: vi.fn(),
    restart: vi.fn(),
    clearConsent: vi.fn(),
    setConsent: vi.fn(),
    getConsentPayload: vi.fn(),
    sha256Hex: vi.fn(),
    evidenceApi: {
      serviceStatus: vi.fn(),
      admission: vi.fn(),
      copies: { get: vi.fn(), package: vi.fn(), certificate: vi.fn(), email: vi.fn() },
      submission: { get: vi.fn(), package: vi.fn(), certificate: vi.fn(), copyLinks: vi.fn(), cancel: vi.fn() },
      admin: {
        status: vi.fn(), requests: vi.fn(), changes: vi.fn(), holds: vi.fn(), notices: vi.fn(), incidentNotice: vi.fn(), audit: vi.fn(), securityKeys: vi.fn(),
        retryRequest: vi.fn(), clearNotice: vi.fn(), approveChange: vi.fn(), executeChange: vi.fn(), pause: vi.fn(), placeHold: vi.fn(), postNotice: vi.fn(), markIncidentSent: vi.fn(), createChange: vi.fn(), cancelChange: vi.fn(), deleteSecurityKey: vi.fn(),
      },
    },
    withStepUp: vi.fn((purpose: string, payload: unknown, action: (body: unknown) => Promise<unknown>) => action({ ...(payload as Record<string, unknown>), step_up_id: 'step-1' })),
    registerSecurityKey: vi.fn(),
    openUserSettings: vi.fn(),
    alert: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), confirm: vi.fn((_message: string, onSuccess: () => unknown) => onSuccess()) },
    route: { name: 'forms-slug', path: '/forms/protected', fullPath: '/forms/protected', query: {} as Record<string, string> },
    routerReplace: vi.fn(),
    workingForm: makeRef<any>(null),
    workspace: makeRef<any>({ id: 1, settings: {} }),
  }
})

vi.mock('~/api/evidence.js', () => ({ evidenceApi: state.evidenceApi }))
vi.mock('~/api/evidence', () => ({ evidenceApi: state.evidenceApi }))
vi.mock('@simplewebauthn/browser', () => ({ startAuthentication: vi.fn(), startRegistration: vi.fn() }))
vi.mock('~/composables/useAdminStepUp.js', () => ({ useAdminStepUp: () => ({ withStepUp: state.withStepUp, registerSecurityKey: state.registerSecurityKey }) }))
vi.mock('~/composables/useAppModals', () => ({ useAppModals: () => ({ openUserSettings: state.openUserSettings }) }))
vi.mock('~/composables/query/useWorkspaces.js', () => ({ useWorkspaces: () => ({ invalidateAll: vi.fn() }) }))
vi.mock('~/composables/query/useWorkspaces', () => ({ useWorkspaces: () => ({ invalidateAll: vi.fn() }) }))
vi.mock('~/composables/query/forms/useFormIntegrations.js', () => ({ useFormIntegrations: () => ({ list: () => ({ data: ref([]), isPending: ref(false) }) }) }))
vi.mock('~/composables/query/forms/useFormIntegrations', () => ({ useFormIntegrations: () => ({ list: () => ({ data: ref([]), isPending: ref(false) }) }) }))
vi.mock('~/lib/forms/composables/useSignatureCeremony.js', () => {
  const key = Symbol('signature')
  return {
    SIGNATURE_CEREMONY_KEY: key,
    createSignatureDisclosure: () => ({ text: 'disclosure text', version: 'v1', paragraphs: ['Disclosure'] }),
    sha256Hex: state.sha256Hex,
    useSignatureCeremony: () => ({
      requireIdentity: ref(false), hasIdentity: ref(true), hasConsent: ref(false),
      configure: vi.fn(), record: vi.fn(), clearConsent: state.clearConsent, setConsent: state.setConsent,
      getConsentPayload: state.getConsentPayload, getAuditEvents: () => [], getIdentityPayload: () => null,
    }),
  }
})
vi.mock('~/lib/forms/composables/useFormManager', () => ({
  useFormManager: () => ({
    state: reactive({ isProcessing: false, isUploading: false }),
    strategy: ref({ display: {}, admin: {} }),
    structure: ref(null),
    initialize: vi.fn().mockResolvedValue(undefined),
    updateConfig: vi.fn(),
    form: { data: () => ({ ...state.formData }), errors: { all: () => ({}) } },
    submittedAnswers: () => ({ ...state.formData }),
    submit: state.submit,
    restart: state.restart,
  }),
}))
vi.mock('~/components/open/forms/OpenForm.vue', () => ({ default: { name: 'OpenForm', props: ['submissionError'], emits: ['submit'], template: '<form data-testid="open-form"><template v-if="$slots.alerts"><slot name="alerts" /></template><template v-else><input data-testid="answer" v-model="formData.name" /><slot name="before-submit" /><p v-if="submissionError" data-submission-error>{{ submissionError }}</p><button type="button" data-testid="default-submit" @click="$emit(\'submit\')">Submit</button></template></form>', setup: () => ({ formData: state.formData }) } }))
vi.mock('~/components/open/forms/OpenFormFocused.vue', () => ({ default: { name: 'OpenFormFocused', props: ['submissionError'], emits: ['submit'], template: '<form data-testid="focused-form"><template v-if="$slots.alerts"><slot name="alerts" /></template><template v-else><div data-testid="focused-captcha">captcha</div><slot name="before-submit" /><p v-if="submissionError" data-submission-error>{{ submissionError }}</p><button type="button" data-testid="default-submit" @click="$emit(\'submit\')">Submit</button></template></form>' } }))
vi.mock('~/components/forms/heavy/CodeInput.client.vue', () => ({ default: { props: ['form', 'name'], template: '<input :data-testid="name" :value="form[name]" @input="form[name] = $event.target.value" />' } }))
vi.mock('~/components/evidence/PublicEvidenceNotice.vue', () => ({ default: { props: ['modelValue', 'capacityError'], emits: ['update:modelValue'], template: '<div data-testid="evidence-notice"><label><input data-testid="capacity" type="checkbox" :checked="modelValue" @change="$emit(\'update:modelValue\', $event.target.checked)">capacity</label><p v-if="capacityError" data-testid="capacity-error">{{ capacityError }}</p></div>' } }))

mockNuxtImport('useRoute', () => () => state.route)
mockNuxtImport('useRouter', () => () => ({ replace: state.routerReplace }))
mockNuxtImport('useFeatureFlag', () => () => false)
mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: ref({ id: 999 }) }) }))
mockNuxtImport('useCurrentWorkspace', () => () => ({ current: state.workspace }))
mockNuxtImport('useAlert', () => () => state.alert)

vi.mock('vue-i18n', async (importOriginal) => ({
  ...await importOriginal<typeof import('vue-i18n')>(),
  useI18n: () => ({ t: (key: string, params?: Record<string, unknown>) => params?.seconds ? `${key}:${params.seconds}` : key, locale: ref('en') }),
}))

const commonStubs = {
  VTransition: { template: '<div><slot /></div>' }, FirstSubmissionModal: true, FormSuccessPage: true, FormCleanings: true,
  UAlert: { props: ['title', 'description'], template: '<section data-testid="u-alert"><h3>{{ title }}</h3><p>{{ description }}</p><slot /><slot name="actions" /></section>' },
  UButton: { props: ['label', 'disabled'], emits: ['click'], template: '<button :disabled="disabled" @click="$emit(\'click\')">{{ label }}<slot /></button>' },
  UBadge: { template: '<span><slot /></span>' }, USkeleton: true, NuxtLink: { template: '<a><slot /></a>' }, I18nT: { template: '<p><slot name="tag" /></p>' }, 'i18n-t': { template: '<p><slot name="tag" /></p>' },
}

// @ts-expect-error SFC import transformed by Nuxt Vitest
import OpenCompleteForm from '~/components/open/forms/OpenCompleteForm.vue'
// @ts-expect-error SFC import transformed by Nuxt Vitest
import SignatureInput from '~/components/forms/heavy/SignatureInput.vue'
// @ts-expect-error SFC import transformed by Nuxt Vitest
import EvidenceCopyPanel from '~/components/evidence/EvidenceCopyPanel.vue'
// @ts-expect-error SFC import transformed by Nuxt Vitest
import FormCustomCode from '~/components/open/forms/components/form-components/FormCustomCode.vue'
// @ts-expect-error SFC import transformed by Nuxt Vitest
import WorkspaceCustomCode from '~/components/workspaces/settings/CustomCode.vue'
// @ts-expect-error SFC import transformed by Nuxt Vitest
import FormSubmissionSettings from '~/components/open/forms/components/form-components/FormSubmissionSettings.vue'
// @ts-expect-error SFC import transformed by Nuxt Vitest
import AdminSigningService from '~/pages/admin/signing-service.vue'
// @ts-expect-error SFC import transformed by Nuxt Vitest
import SubmissionEvidencePanel from '~/components/evidence/SubmissionEvidencePanel.vue'
import { SIGNATURE_CEREMONY_KEY } from '~/lib/forms/composables/useSignatureCeremony.js'
import { KEPT_ANSWERS_KEY } from '~/lib/forms/typed-before-load.js'

function protectedForm(overrides: Record<string, unknown> = {}) {
  return { id: 1, slug: 'protected', title: 'Protected', properties: [], presentation_style: 'classic', evidence: { profile: 'protected', availability: 'available', binding: 'bind-1', capacity_statement: 'I can sign' }, ...overrides }
}
function mountOpen(form = protectedForm()) {
  return mountSuspended(OpenCompleteForm, { attachTo: document.body, props: { form }, global: { stubs: commonStubs } })
}
async function submitOpen(wrapper: any) {
  await wrapper.get('[data-testid="default-submit"]').trigger('click')
  await flushPromises()
}

beforeEach(() => {
  vi.useRealTimers()
  state.formData.name = ''
  state.submit.mockReset().mockResolvedValue({ submission_id: 'sub-1' })
  state.clearConsent.mockReset()
  state.setConsent.mockReset()
  state.getConsentPayload.mockReset().mockReturnValue({ accepted: true, disclosure_hash: 'hash' })
  state.sha256Hex.mockReset().mockResolvedValue('hash')
  state.evidenceApi.serviceStatus.mockReset().mockResolvedValue({ notice: { message: 'paused message' } })
  state.evidenceApi.admission.mockReset().mockResolvedValue({ profile: 'standard', reasons: [], eligible_for_opt_in: true })
  for (const fn of Object.values(state.evidenceApi.copies)) fn.mockReset?.()
  for (const fn of Object.values(state.evidenceApi.submission)) fn.mockReset?.()
  for (const fn of Object.values(state.evidenceApi.admin)) fn.mockReset?.().mockResolvedValue?.({})
  state.evidenceApi.admin.status.mockResolvedValue({ viewer: { role: 'admin' }, readiness: { ok: true, checks: [] }, plane: { state: 'running', inventory: {}, keys: [] } })
  state.evidenceApi.admin.requests.mockResolvedValue({ data: [] })
  state.evidenceApi.admin.changes.mockResolvedValue([])
  state.evidenceApi.admin.holds.mockResolvedValue([])
  state.evidenceApi.admin.notices.mockResolvedValue([])
  state.evidenceApi.admin.incidentNotice.mockResolvedValue({ body: 'incident' })
  state.evidenceApi.admin.audit.mockResolvedValue({ app: { data: [] } })
  state.evidenceApi.admin.securityKeys.mockResolvedValue([])
  state.withStepUp.mockClear()
  state.openUserSettings.mockReset()
  state.alert.confirm.mockReset().mockImplementation((_message: string, onSuccess: () => unknown) => onSuccess())
  state.alert.error.mockReset()
  state.alert.success.mockReset()
  state.alert.warning.mockReset()
  state.workingForm.value = { id: 1, properties: [], signing_document_type: 'agreement', errors: { has: vi.fn(() => false), any: vi.fn(() => null), set: vi.fn(), clear: vi.fn() } }
  state.workspace.value = { id: 1, settings: {}, is_pro: true }
  vi.stubGlobal('useWorkingFormStore', () => ({ content: state.workingForm, isCustomCodeAllowed: true, showCustomCodeDisabledAlert: vi.fn(), setStructureService: vi.fn() }))
  vi.stubGlobal('storeToRefs', (store: any) => ({ content: store.content }))
  vi.stubGlobal('useI18n', () => ({ t: (key: string, params?: Record<string, unknown>) => params?.seconds ? `${key}:${params.seconds}` : key, locale: ref('en') }))
  vi.stubGlobal('useOpnSeoMeta', vi.fn())
  vi.stubGlobal('useCrisp', () => ({ openAndShowChat: vi.fn() }))
  vi.stubGlobal('usePlanFeatureGate', () => ({ isAllowed: ref(true), minimumPlanLabel: ref('Pro'), requestUpgrade: vi.fn() }))
  vi.stubGlobal('useFeatureFlag', () => false)
  vi.stubGlobal('defineShortcuts', vi.fn())
  vi.stubGlobal('useWorkspaces', () => ({ invalidateAll: vi.fn() }))
  vi.stubGlobal('useFormIntegrations', () => ({ list: () => ({ data: ref([]), isPending: ref(false) }) }))
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('OpenCompleteForm protected evidence', () => {
  it('emits refetch, keeps answers and shows review message on evidence_form_changed', async () => {
    state.submit.mockRejectedValueOnce({ response: { status: 409 }, data: { code: 'evidence_form_changed', message: 'review again' } })
    const wrapper = await mountOpen()
    await wrapper.get('[data-testid="answer"]').setValue('typed answer')
    await wrapper.get('[data-testid="capacity"]').setValue(true)
    await submitOpen(wrapper)
    expect(wrapper.emitted('evidence-form-changed')).toBeTruthy()
    expect((wrapper.get('[data-testid="answer"]').element as HTMLInputElement).value).toBe('typed answer')
    expect(wrapper.text()).toContain('review again')
  })

  it('shows protected entry point and capacity validation errors', async () => {
    state.submit.mockRejectedValueOnce({ response: { status: 422 }, data: { code: 'protected_entry_point_inactive', message: 'inactive' } })
    const wrapper = await mountOpen()
    await wrapper.get('[data-testid="capacity"]').setValue(true)
    await submitOpen(wrapper)
    expect(wrapper.text()).toContain('inactive')

    state.submit.mockRejectedValueOnce({ response: { status: 422 }, data: { errors: { 'evidence.capacity_acknowledged': ['capacity required'] } } })
    await submitOpen(wrapper)
    expect(wrapper.text()).toContain('capacity required')
  })

  it('clears signature consent and shows consent validation near the checkbox', async () => {
    state.submit.mockRejectedValueOnce({ response: { status: 422 }, data: { errors: { 'signature_consent.accepted': ['accept again'] } } })
    const wrapper = await mountOpen()
    await wrapper.get('[data-testid="capacity"]').setValue(true)
    await submitOpen(wrapper)
    expect(state.clearConsent).toHaveBeenCalled()
    expect(wrapper.text()).toContain('accept again')
    expect(wrapper.text()).toContain('evidence.signature_consent_accept_again')
  })

  it('blocks retry countdown until it reaches zero', async () => {
    vi.useFakeTimers()
    state.submit.mockRejectedValueOnce({ response: { status: 503 }, data: { code: 'evidence_unavailable', retry_after: 2, message: 'try later' } })
    const wrapper = await mountOpen()
    await wrapper.get('[data-testid="capacity"]').setValue(true)
    await submitOpen(wrapper)
    expect(wrapper.get('[data-testid="evidence-retry-countdown"]').text()).toContain('2')
    await submitOpen(wrapper)
    expect(state.submit).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2000)
    state.submit.mockResolvedValueOnce({ submission_id: 'ok' })
    await submitOpen(wrapper)
    expect(state.submit).toHaveBeenCalledTimes(2)
  })

  it('renders paused and framed alerts without submitting', async () => {
    const paused = await mountOpen(protectedForm({ evidence: { profile: 'protected', availability: 'paused' } }))
    expect(paused.find('[data-testid="evidence-paused-state"]').exists()).toBe(true)
    expect(state.submit).not.toHaveBeenCalled()

    const originalTop = Object.getOwnPropertyDescriptor(window, 'top')
    Object.defineProperty(window, 'top', { configurable: true, get: () => ({}) })
    const framed = await mountOpen()
    await flushPromises()
    expect(framed.find('[data-testid="evidence-framed-state"]').exists()).toBe(true)
    expect(framed.find('[data-testid="answer"]').exists()).toBe(false)
    if (originalTop) Object.defineProperty(window, 'top', originalTop)
  })

  it('keeps the standard submit button and focused captcha block unchanged', async () => {
    const wrapper = await mountOpen({ id: 2, slug: 'standard', title: 'Standard', properties: [], presentation_style: 'focused' })
    expect(wrapper.find('[data-testid="default-submit"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="focused-captcha"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="evidence-notice"]').exists()).toBe(false)
  })

  // Keeping what was typed before the code loaded is a courtesy: a form
  // manager that exposes no config must still get a mounted, working form.
  it('mounts the live form when typing kept from a failed load is waiting', async () => {
    const path = window.location.pathname
    sessionStorage.setItem(KEPT_ANSWERS_KEY, JSON.stringify({ path, at: Date.now(), answers: { name: 'kept' } }))
    try {
      const wrapper = await mountOpen()
      expect(wrapper.find('[data-testid="answer"]').exists()).toBe(true)
      expect(sessionStorage.getItem(KEPT_ANSWERS_KEY)).toBeNull()
    } finally {
      sessionStorage.removeItem(KEPT_ANSWERS_KEY)
    }
  })
})

describe('SignatureInput protected disclosure hash', () => {
  function mountSignature(required: boolean) {
    const ceremony = { requireIdentity: ref(false), hasIdentity: ref(true), hasConsent: ref(false), record: vi.fn(), setConsent: state.setConsent }
    return mount(SignatureInput, {
      props: { form: reactive({ sig: null, errors: { set: vi.fn(), clear: vi.fn(), has: vi.fn(() => false) } }), name: 'sig' },
      global: { mocks: { $t: (key: string) => key }, provide: { signatureConsentError: ref(''), evidenceRequiresDisclosureHash: ref(required), [SIGNATURE_CEREMONY_KEY as symbol]: ceremony }, stubs: { InputWrapper: { template: '<div><slot /><slot name="bottom_after_help" /><slot name="error" /></div>' }, VueSignaturePad: true, SignerIdentityVerification: true, Loader: true, UploadedFile: true } } as any,
    })
  }

  it('blocks protected consent when the disclosure hash is null', async () => {
    state.sha256Hex.mockResolvedValueOnce(null)
    const wrapper = mountSignature(true)
    await wrapper.get('input[type="checkbox"]').setValue(true)
    await flushPromises()
    expect(state.setConsent).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('evidence.signature_consent_hash_required')
  })

  it('allows standard consent with a null disclosure hash', async () => {
    state.sha256Hex.mockResolvedValueOnce(null)
    const wrapper = mountSignature(false)
    await wrapper.get('input[type="checkbox"]').setValue(true)
    await flushPromises()
    expect(state.setConsent).toHaveBeenCalledWith(expect.objectContaining({ disclosureHash: null }))
  })
})

describe('EvidenceCopyPanel polling', () => {
  it('polls pending to ready, renders errors and stops on unmount', async () => {
    vi.useFakeTimers()
    state.evidenceApi.copies.get.mockResolvedValueOnce({ status: 'processing', profile: 'protected', files: {} }).mockResolvedValueOnce({ status: 'completed', profile: 'protected', files: { package: true } })
    const wrapper = await mountSuspended(EvidenceCopyPanel, { props: { token: 'copy-token' }, global: { stubs: commonStubs } })
    await flushPromises()
    expect(wrapper.text()).toContain('evidence.status.pending')
    await vi.advanceTimersByTimeAsync(2000)
    await flushPromises()
    expect(wrapper.text()).toContain('evidence.status.completed')
    wrapper.unmount()
    await vi.advanceTimersByTimeAsync(10000)
    expect(state.evidenceApi.copies.get).toHaveBeenCalledTimes(2)

    state.evidenceApi.copies.get.mockReset().mockRejectedValueOnce({ data: { message: 'copy failed' } })
    const failed = await mountSuspended(EvidenceCopyPanel, { props: { token: 'bad' }, global: { stubs: commonStubs } })
    await flushPromises()
    expect(failed.text()).toContain('copy failed')
  })
})

const settingsStubs = {
  ...commonStubs,
  UIcon: true,
  VForm: { template: '<form><slot /></form>' }, SettingsTabHeader: true, SettingsSection: { template: '<section><slot name="badge" /><slot name="description" /><slot /></section>' }, ProTag: true, PlanFeatureGate: { template: '<div><slot /></div>' }, CodeInput: { props: ['form', 'name'], template: '<input :data-testid="name" :value="form[name]" @input="form[name] = $event.target.value" />' },
  SelectInput: true, FlatSelectInput: true, ToggleSwitchInput: true, TextInput: true, ColorInput: true, SettingsReveal: { props: ['show'], template: '<div v-if="show"><slot /></div>' }, SettingsStatusBadge: true, FormEndingRules: true, FormDocumentSettings: true, SigningFlowBuilder: true, EvidenceAdmissionBlock: true,
}

describe('custom-code notices and confirmation', () => {
  const settingsErrors = () => ({ has: vi.fn(() => false), any: vi.fn(() => null), set: vi.fn(), clear: vi.fn() })
  const mountOptions = () => ({ global: { mocks: { $t: (key: string) => key }, stubs: settingsStubs } })
  const offerProtectedSigning = () => { state.workspace.value = { id: 1, settings: {}, is_pro: true, protected_signing_offered: true } }

  it('hides every notice and skips the admission request while protected signing is not offered', async () => {
    state.workingForm.value = { id: 1, properties: [], errors: settingsErrors() }
    expect(mount(FormCustomCode, mountOptions()).text()).not.toContain('evidence.custom_code_notice.title')
    expect(mount(WorkspaceCustomCode, mountOptions()).text()).not.toContain('evidence.custom_code_notice.title')
    const submission = shallowMount(FormSubmissionSettings, mountOptions())
    await flushPromises()
    expect(submission.text()).not.toContain('evidence.custom_code_notice.title')
    expect(submission.findComponent({ name: 'EvidenceAdmissionBlock' }).exists()).toBe(false)
    expect(state.evidenceApi.admission).not.toHaveBeenCalled()
  })

  it('renders persistent notices in form, workspace and submission settings once offered', async () => {
    offerProtectedSigning()
    state.workingForm.value = { id: 1, properties: [], errors: settingsErrors() }
    expect(mount(FormCustomCode, mountOptions()).text()).toContain('evidence.custom_code_notice.title')
    expect(mount(WorkspaceCustomCode, mountOptions()).text()).toContain('evidence.custom_code_notice.title')
    const submission = shallowMount(FormSubmissionSettings, mountOptions())
    await flushPromises()
    expect(submission.text()).toContain('evidence.custom_code_notice.title')
    expect(state.evidenceApi.admission).toHaveBeenCalledTimes(1)
    expect(state.evidenceApi.admission).toHaveBeenCalledWith(1)
  })

  it('keeps the controls on a form already opted in after the offer ends', async () => {
    state.workingForm.value = { id: 1, properties: [], signing_evidence_profile: 'protected', errors: settingsErrors() }
    const submission = shallowMount(FormSubmissionSettings, mountOptions())
    await flushPromises()
    expect(submission.text()).toContain('evidence.custom_code_notice.title')
    expect(state.evidenceApi.admission).toHaveBeenCalledTimes(1)
  })

  function mountCustomCode(answers: unknown[]) {
    const open = vi.fn(() => Promise.resolve(answers.shift()))
    vi.stubGlobal('useOverlay', () => ({ create: () => ({ open }) }))
    return { wrapper: mount(FormCustomCode, mountOptions()), open }
  }
  const signingForm = (overrides: Record<string, unknown> = {}) => ({
    id: 1, properties: [{ type: 'signature' }], signing_evidence_profile: 'protected', custom_code: '', custom_css: '', errors: {}, ...overrides,
  })
  const editorValue = (wrapper: any, name: string) => (wrapper.get(`[data-testid="${name}"]`).element as HTMLInputElement).value

  it('asks once before code starts running on an opted-in signing form', async () => {
    offerProtectedSigning()
    state.workingForm.value = signingForm()
    const { wrapper, open } = mountCustomCode([false, true])

    await wrapper.get('[data-testid="custom_css"]').setValue('body { color: red }')
    await flushPromises()
    expect(open).toHaveBeenCalledTimes(1)
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ message: 'evidence.custom_code_notice.confirm' }))
    expect(state.workingForm.value.custom_css).toBe('')
    expect(editorValue(wrapper, 'custom_css')).toBe('')

    await wrapper.get('[data-testid="custom_css"]').setValue('body { color: blue }')
    await flushPromises()
    expect(open).toHaveBeenCalledTimes(2)
    expect(state.workingForm.value.custom_css).toBe('body { color: blue }')

    await wrapper.get('[data-testid="custom_css"]').setValue('body { color: green }')
    await flushPromises()
    expect(open).toHaveBeenCalledTimes(2)
    expect(state.workingForm.value.custom_css).toBe('body { color: green }')
  })

  it('holds keystrokes typed while the question is open until it is answered', async () => {
    state.workingForm.value = signingForm({ custom_domain: 'forms.example.test' })
    let answer: (value: boolean) => void = () => {}
    const open = vi.fn(() => new Promise<boolean>((resolve) => { answer = resolve }))
    vi.stubGlobal('useOverlay', () => ({ create: () => ({ open }) }))
    const wrapper = mount(FormCustomCode, mountOptions())

    await wrapper.get('[data-testid="custom_code"]').setValue('<script>a')
    await wrapper.get('[data-testid="custom_code"]').setValue('<script>ab')
    expect(open).toHaveBeenCalledTimes(1)
    expect(state.workingForm.value.custom_code).toBe('')
    answer(true)
    await flushPromises()
    expect(state.workingForm.value.custom_code).toBe('<script>ab')
  })

  it('saves without asking when the edit leaves signing protection unchanged', async () => {
    const cases: Array<Record<string, unknown>> = [
      { signing_evidence_profile: 'standard' },
      { properties: [] },
      { custom_css: 'p { margin: 0 }' },
    ]
    for (const overrides of cases) {
      state.workingForm.value = signingForm(overrides)
      const { wrapper, open } = mountCustomCode([])
      await wrapper.get('[data-testid="custom_css"]').setValue('body { color: red }')
      await flushPromises()
      expect(open, JSON.stringify(overrides)).not.toHaveBeenCalled()
      expect(state.workingForm.value.custom_css).toBe('body { color: red }')
      wrapper.unmount()
    }

    // Workspace CSS already moves the form to standard evidence.
    state.workspace.value = { id: 1, settings: { custom_css: 'h1 { color: red }' }, is_pro: true }
    state.workingForm.value = signingForm()
    const workspaceCss = mountCustomCode([])
    await workspaceCss.wrapper.get('[data-testid="custom_css"]').setValue('body { color: red }')
    expect(workspaceCss.open).not.toHaveBeenCalled()
    workspaceCss.wrapper.unmount()

    // Hosted forms without a custom domain never run custom JavaScript.
    state.workspace.value = { id: 1, settings: {}, is_pro: true }
    state.workingForm.value = signingForm()
    const hostedJs = mountCustomCode([])
    await hostedJs.wrapper.get('[data-testid="custom_code"]').setValue('<script>ok</script>')
    await flushPromises()
    expect(hostedJs.open).not.toHaveBeenCalled()
    expect(state.workingForm.value.custom_code).toBe('<script>ok</script>')
  })

  it('asks before custom JavaScript on a form served from a custom domain', async () => {
    state.workingForm.value = signingForm({ custom_domain: 'forms.example.test' })
    const { wrapper, open } = mountCustomCode([false])
    await wrapper.get('[data-testid="custom_code"]').setValue('<script>blocked</script>')
    await flushPromises()
    expect(open).toHaveBeenCalledTimes(1)
    expect(state.workingForm.value.custom_code).toBe('')
    expect(editorValue(wrapper, 'custom_code')).toBe('')
  })
})

describe('SubmissionEvidencePanel visibility', () => {
  const panel = (wrapper: any) => wrapper.find('[data-testid="submission-evidence-panel"]')
  const mountPanel = (props: Record<string, unknown> = {}) => mount(SubmissionEvidencePanel, { props: { formId: 1, submissionId: 7, ...props }, global: { stubs: commonStubs } })
  const deferred = () => {
    let resolve: (value: unknown) => void = () => {}
    const promise = new Promise((done) => { resolve = done })
    return { promise, resolve: (value: unknown) => resolve(value) }
  }

  it('renders nothing for a standard submission, even while it loads', async () => {
    const response = deferred()
    state.evidenceApi.submission.get.mockReturnValueOnce(response.promise)
    const wrapper = mountPanel()
    expect(panel(wrapper).exists()).toBe(false)
    response.resolve({ profile: 'standard' })
    await flushPromises()
    expect(panel(wrapper).exists()).toBe(false)
    expect(wrapper.text()).not.toContain('evidence.submission.copy_links')
  })

  it('renders protected evidence on any form', async () => {
    state.evidenceApi.submission.get.mockResolvedValueOnce({ profile: 'protected', status: 'completed', request_id: 'req-7', files: { package: true } })
    const wrapper = mountPanel()
    await flushPromises()
    expect(panel(wrapper).exists()).toBe(true)
    expect(wrapper.text()).toContain('req-7')
    expect(wrapper.text()).toContain('evidence.submission.copy_links')
  })

  it('shows loading and failures only where protected evidence is expected', async () => {
    const response = deferred()
    state.evidenceApi.submission.get.mockReturnValueOnce(response.promise)
    const expected = mountPanel({ expected: true })
    expect(panel(expected).exists()).toBe(true)
    response.resolve({ profile: 'standard' })
    await flushPromises()
    expect(panel(expected).exists()).toBe(false)

    state.evidenceApi.submission.get.mockRejectedValue(new Error('offline'))
    const quiet = mountPanel()
    await flushPromises()
    expect(panel(quiet).exists()).toBe(false)
    const failed = mountPanel({ expected: true })
    await flushPromises()
    expect(failed.text()).toContain('evidence.submission.load_failed')
  })

  it('never shows one submission evidence under another', async () => {
    const slowOld = deferred()
    state.evidenceApi.submission.get
      .mockResolvedValueOnce({ profile: 'protected', status: 'completed', request_id: 'req-7' })
      .mockReturnValueOnce(slowOld.promise)
      .mockResolvedValueOnce({ profile: 'standard' })
    const wrapper = mountPanel()
    await flushPromises()
    expect(wrapper.text()).toContain('req-7')

    await wrapper.setProps({ submissionId: 8 })
    expect(wrapper.text()).not.toContain('req-7')
    await wrapper.setProps({ submissionId: 9 })
    await flushPromises()
    slowOld.resolve({ profile: 'protected', status: 'completed', request_id: 'req-8' })
    await flushPromises()
    expect(panel(wrapper).exists()).toBe(false)
    expect(wrapper.text()).not.toContain('req-8')
  })
})

describe('admin signing service mounted page', () => {
  const adminStubs = { ...commonStubs, UInput: { props: ['modelValue'], emits: ['update:modelValue'], template: '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />' }, UTextarea: { props: ['modelValue'], emits: ['update:modelValue'], template: '<textarea :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />' }, USelect: { props: ['modelValue', 'items'], emits: ['update:modelValue'], template: '<select :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value)"><option v-for="item in items" :key="item.value" :value="item.value">{{ item.label }}</option></select>' }, UFormField: { props: ['label', 'error'], template: '<label>{{ label }}<slot />{{ error }}</label>' } }
  async function mountAdmin() {
    const wrapper = await mountSuspended(AdminSigningService, { global: { stubs: adminStubs } })
    await flushPromises()
    return wrapper
  }

  // The nuxt project drops @nuxt/ui, and the native <select> stub accepts any
  // value. USelect renders each item through reka-ui's SelectItem, which throws
  // on an empty-string value and takes the whole tab down, so mirror that here.
  const RekaSelect = defineComponent({
    props: { modelValue: { type: [String, Number], default: undefined }, items: { type: Array, default: () => [] } },
    emits: ['update:modelValue'],
    setup(props, { emit }) {
      return () => h(SelectRoot, { 'modelValue': props.modelValue, 'onUpdate:modelValue': (value: unknown) => emit('update:modelValue', value) }, {
        default: () => [
          h(SelectTrigger, null, { default: () => h(SelectValue) }),
          h(SelectContent, null, { default: () => h(SelectViewport, null, { default: () => (props.items as Array<{ label: string, value: string }>).map(item => h(SelectItem, { key: item.value, value: item.value }, { default: () => h(SelectItemText, null, { default: () => item.label }) })) }) }),
        ],
      })
    },
  })

  it('renders every select through reka-ui and loads requests of every status by default', async () => {
    const errors: unknown[] = []
    const wrapper = await mountSuspended(AdminSigningService, { global: { stubs: { ...adminStubs, USelect: RekaSelect }, config: { errorHandler: (error: unknown) => { errors.push(error) } } } })
    await flushPromises()
    expect(errors).toEqual([])
    expect(wrapper.text()).toContain('admin.signing_service.requests.title')
    expect(wrapper.text()).toContain('admin.signing_service.security_keys.register')
    expect(state.evidenceApi.admin.requests).toHaveBeenCalledWith({ status: '', workspace_id: '' })
  })

  it('registers a security key only once a name and password are typed, then clears both', async () => {
    state.registerSecurityKey.mockResolvedValueOnce({ id: 'key-2' })
    const wrapper = await mountAdmin()
    const card = wrapper.get('[data-testid="security-keys-card"]')
    const register = () => card.findAll('button').find(button => button.text().includes('admin.signing_service.security_keys.register'))!
    const [name, password] = card.findAll('input')
    expect(register().attributes('disabled')).toBeDefined()
    await name.setValue('Ops key')
    expect(register().attributes('disabled')).toBeDefined()
    await password.setValue('secret')
    expect(register().attributes('disabled')).toBeUndefined()
    await register().trigger('click')
    await flushPromises()
    expect(state.registerSecurityKey).toHaveBeenCalledWith({ name: 'Ops key', password: 'secret' })
    expect((name.element as HTMLInputElement).value).toBe('')
    expect((password.element as HTMLInputElement).value).toBe('')
  })

  it('shows why a security key registration was refused and keeps what was typed', async () => {
    const key = 'admin.signing_service.security_keys.errors.two_factor_required'
    state.registerSecurityKey.mockRejectedValueOnce(Object.assign(new Error(key), { i18nKey: key }))
    const wrapper = await mountAdmin()
    const card = wrapper.get('[data-testid="security-keys-card"]')
    const [name, password] = card.findAll('input')
    await name.setValue('Ops key')
    await password.setValue('secret')
    await card.findAll('button').find(button => button.text().includes('admin.signing_service.security_keys.register'))!.trigger('click')
    await flushPromises()
    expect(state.alert.error).toHaveBeenCalledWith(key)
    expect((name.element as HTMLInputElement).value).toBe('Ops key')
  })

  // Account settings are a dialog opened by ?user-settings=<tab>; there is no
  // /settings/security page, so a link there landed on the 404 page.
  it('opens the account security tab in place, where two-factor authentication is turned on', async () => {
    const wrapper = await mountAdmin()
    await wrapper.get('[data-testid="security-keys-card"] [data-testid="open-security-settings"]').trigger('click')
    expect(state.openUserSettings).toHaveBeenCalledWith('security')
  })

  it('shows when and by whom each audited action happened, and the plane control log', async () => {
    state.evidenceApi.admin.audit.mockResolvedValue({
      app: { data: [{ id: 7, created_at: '2026-09-24T12:34:38.000000Z', actor_name: 'Ops Admin', action: 'evidence.security_key.store', status: 'failure' }] },
      plane: [{ at: '2026-09-24T11:06:34.280Z', action: 'pause', actor: '{"id":"user:1","role":"owner","display":"Plane Operator"}', from_state: 'running', to_state: 'paused', epoch: 1, reason_code: 'drill', note_digest: null }],
    })
    const wrapper = await mountAdmin()
    const card = wrapper.get('[data-testid="audit-card"]')
    const [appTable, planeTable] = card.findAll('table')
    const appCells = appTable.findAll('tbody td').map(cell => cell.text())
    expect(appCells[0]).toContain('2026')
    expect(appCells.slice(1)).toEqual(['Ops Admin', 'evidence.security_key.store', 'failure'])
    const planeCells = planeTable.findAll('tbody td').map(cell => cell.text())
    expect(planeCells[0]).toContain('2026')
    expect(planeCells.slice(1)).toEqual(['Plane Operator', 'pause', 'paused', 'drill'])
    expect(card.text()).not.toContain('admin.signing_service.audit.plane_unreachable')
  })

  it('says so when the plane control log cannot be read', async () => {
    state.evidenceApi.admin.audit.mockResolvedValue({ app: { data: [] }, plane: [], plane_error: 'plane_unreachable' })
    const wrapper = await mountAdmin()
    expect(wrapper.get('[data-testid="audit-card"]').text()).toContain('admin.signing_service.audit.plane_unreachable')
  })

  it('shows only the newest plane control entries and says how many there are', async () => {
    const plane = Array.from({ length: 25 }, (_, i) => ({ at: `2026-09-24T11:${String(i).padStart(2, '0')}:00.000Z`, action: 'deletion', actor: null, from_state: 'running', to_state: 'running', reason_code: `reason_${i}` }))
    state.evidenceApi.admin.audit.mockResolvedValue({ app: { data: [] }, plane })
    const wrapper = await mountAdmin()
    const card = wrapper.get('[data-testid="audit-card"]')
    const planeRows = card.findAll('table')[1].findAll('tbody tr')
    expect(planeRows).toHaveLength(20)
    expect(planeRows[0].text()).toContain('reason_24')
    expect(card.text()).not.toContain('reason_4')
    expect(card.text()).toContain('admin.signing_service.audit.plane_truncated')
  })

  it('emergency viewer sees only allowed actions plus key registration', async () => {
    state.evidenceApi.admin.status.mockResolvedValueOnce({ viewer: { role: 'emergency' }, readiness: { ok: false, checks: [] }, plane: { state: 'paused', inventory: {}, keys: [] } })
    const wrapper = await mountAdmin()
    expect(wrapper.find('[data-testid="pause-button"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('admin.signing_service.notices.post')
    expect(wrapper.text()).toContain('admin.signing_service.incident.mark_sent')
    expect(wrapper.text()).toContain('admin.signing_service.security_keys.register')
    expect(wrapper.find('[data-testid="resume-button"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('admin.signing_service.requests.title')
    expect(wrapper.text()).not.toContain('admin.signing_service.holds.title')
    expect(wrapper.text()).not.toContain('admin.signing_service.changes.title')
    expect(wrapper.text()).not.toContain('admin.signing_service.audit.title')
    expect(wrapper.text()).not.toContain('admin.signing_service.security_keys.delete')
    await wrapper.get('[data-testid="security-keys-card"] [data-testid="open-security-settings"]').trigger('click')
    expect(state.openUserSettings).toHaveBeenCalledWith('security')
  })

  it('uses id-scoped payloads for step-up protected row actions', async () => {
    state.evidenceApi.admin.requests.mockResolvedValue({ data: [{ id: 'req-1', status: 'attention_required' }] })
    state.evidenceApi.admin.notices.mockResolvedValue([{ id: 'notice-1', level: 'info' }])
    state.evidenceApi.admin.securityKeys.mockResolvedValue([{ id: 'key-1', name: 'Key' }])
    state.evidenceApi.admin.changes.mockResolvedValue([{ id: 'chg-1', status: 'proposed', action: 'policy_change', payload_digest: 'digest-1', approvals: [], required_approvals: 1 }, { id: 'chg-2', status: 'approved', action: 'policy_change', payload_digest: 'digest-2', approvals: [{ user_id: 1, at: 'x' }], required_approvals: 1 }])
    const wrapper = await mountAdmin()
    for (const label of ['admin.signing_service.requests.retry', 'admin.signing_service.notices.clear', 'admin.signing_service.security_keys.delete', 'admin.signing_service.changes.approve', 'admin.signing_service.changes.execute']) {
      const button = wrapper.findAll('button').find(button => button.text().includes(label))
      expect(button, label).toBeTruthy()
      await button!.trigger('click')
      await flushPromises()
    }
    expect(state.withStepUp).toHaveBeenCalledWith('retry', { id: 'req-1' }, expect.any(Function))
    expect(state.withStepUp).toHaveBeenCalledWith('notice.clear', { id: 'notice-1' }, expect.any(Function))
    expect(state.withStepUp).toHaveBeenCalledWith('security_key.delete', { id: 'key-1' }, expect.any(Function))
    expect(state.withStepUp).toHaveBeenCalledWith('change.approve', { id: 'chg-1', payload_digest: 'digest-1' }, expect.any(Function))
    expect(state.withStepUp).toHaveBeenCalledWith('change.execute', { id: 'chg-2', payload_digest: 'digest-2' }, expect.any(Function))
  })

  it('gates execute by not_before, enables emergency changes, shows the operator resume command while paused, and limits hold scopes', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
    state.evidenceApi.admin.status.mockResolvedValueOnce({ viewer: { role: 'admin' }, readiness: { ok: false, checks: [] }, plane: { state: 'running', inventory: {}, keys: [] } })
    state.evidenceApi.admin.changes.mockResolvedValue([
      { id: 'future', status: 'approved', action: 'policy_change', payload_digest: 'd1', approvals: [], required_approvals: 1, not_before: '2026-01-01T00:00:02Z' },
      { id: 'emergency', status: 'approved', action: 'policy_change', payload_digest: 'd2', approvals: [], required_approvals: 1, not_before: '2026-01-01T00:00:02Z', emergency_reason: 'urgent documented reason' },
    ])
    const wrapper = await mountAdmin()
    const executeButtons = () => wrapper.findAll('button').filter(button => button.text().includes('admin.signing_service.changes.execute'))
    expect(executeButtons()[0].attributes('disabled')).toBeDefined()
    expect(executeButtons()[1].attributes('disabled')).toBeUndefined()
    await vi.advanceTimersByTimeAsync(2500)
    await nextTick()
    expect(executeButtons()[0].attributes('disabled')).toBeUndefined()
    expect(wrapper.findAll('select').some(select => select.text().includes('Form'))).toBe(false)
    expect(wrapper.text()).toContain('0/1')

    expect(wrapper.find('[data-testid="resume-button"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="resume-operator"]').exists()).toBe(false)
    vi.useRealTimers()

    const paused = (environment?: string) => ({ environment, viewer: { role: 'admin', can: { resume: true } }, readiness: { ok: true, checks: [{ key: 'plane', ok: true }] }, plane: { state: 'paused', inventory: {}, keys: [] } })
    state.evidenceApi.admin.status.mockResolvedValueOnce(paused('production'))
    const production = await mountAdmin()
    expect(production.find('[data-testid="resume-button"]').exists()).toBe(false)
    expect(production.find('[data-testid="resume-remediation"]').exists()).toBe(false)
    expect(production.get('[data-testid="resume-operator"]').text()).toContain('admin.signing_service.control.operator_title')
    expect(production.get('[data-testid="resume-command"]').text()).toBe('scripts/evidence-operator.sh production resume')
    expect(production.text()).toContain('admin.signing_service.control.steps.operator.todo')

    state.evidenceApi.admin.status.mockResolvedValueOnce(paused())
    const unknown = await mountAdmin()
    expect(unknown.get('[data-testid="resume-command"]').text()).toBe('scripts/evidence-operator.sh <staging|production> resume')
    expect(state.evidenceApi.admin).not.toHaveProperty('resume')
  })

  it('offers no hold release in the console and shows the operator command for active holds', async () => {
    state.evidenceApi.admin.status.mockResolvedValueOnce({ environment: 'staging', viewer: { role: 'admin' }, readiness: { ok: true, checks: [] }, plane: { state: 'running', inventory: {}, keys: [] } })
    state.evidenceApi.admin.holds.mockResolvedValue([
      { id: 'hold-active-1', scope_type: 'workspace', scope_ref: '42', reason_code: 'litigation', placed_at: '2026-10-01T00:00:00Z', released_at: null },
      { id: 'hold-released-1', scope_type: 'workspace', scope_ref: '43', reason_code: 'litigation', placed_at: '2026-09-01T00:00:00Z', released_at: '2026-09-02T00:00:00Z' },
    ])
    const wrapper = await mountAdmin()
    const holds = wrapper.get('[data-testid="hold-release-hint"]')
    expect(holds.text()).toContain('admin.signing_service.holds.release_hint')
    expect(holds.get('code').text()).toBe('scripts/evidence-operator.sh staging release-hold <hold-id>')
    expect(wrapper.text()).toContain('hold-active-1')
    expect(wrapper.text()).not.toContain('hold-released-1')
    expect(wrapper.html()).not.toContain('release_hold')
    expect(wrapper.text()).not.toContain('admin.signing_service.changes.hold')
  })

  it('lists what needs an operator and jumps to the section that resolves it', async () => {
    state.evidenceApi.admin.status.mockResolvedValueOnce({ viewer: { role: 'admin' }, readiness: { ok: true, checks: [] }, plane: { state: 'running', inventory: {}, keys: [] }, attention_required: 2 })
    state.evidenceApi.admin.securityKeys.mockResolvedValue([])
    const wrapper = await mountAdmin()
    const queue = wrapper.get('[data-testid="signing-attention-queue"]')
    expect(queue.text()).toContain('admin.signing_service.queue.items.security_key.title')
    expect(queue.text()).not.toContain('admin.signing_service.queue.all_clear')
  })

  it('prepares the incident notice only when asked, because every draft is audited', async () => {
    const wrapper = await mountAdmin()
    expect(state.evidenceApi.admin.incidentNotice).not.toHaveBeenCalled()
    await wrapper.get('[data-testid="incident-prepare"]').trigger('click')
    await flushPromises()
    expect(state.evidenceApi.admin.incidentNotice).toHaveBeenCalledTimes(1)
  })

  it('renders approvals from arrays as count over required approvals', async () => {
    state.evidenceApi.admin.changes.mockResolvedValueOnce([{ id: 'chg', status: 'approved', action: 'policy_change', payload_digest: 'digest', approvals: [{ user_id: 1, at: 'x' }], required_approvals: 1 }])
    const wrapper = await mountAdmin()
    expect(wrapper.text()).toContain('1/1')
  })
})
