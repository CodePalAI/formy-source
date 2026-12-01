import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, nextTick, type PropType } from 'vue'
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import GuestAiConverter from '../../components/landing/GuestAiConverter.vue'
import { GUEST_CONVERTER } from '../../data/seo/paper-form-to-digital.js'
enableAutoUnmount(afterEach)

/*
 * The no-signup converter widget, as a keyboard and screen-reader user meets
 * it: every control has a visible label and its instructions, a refused
 * submit moves focus to the first problem, progress is announced politely,
 * a refusal or failure as an alert, and the finished form arrives read-only
 * with focus on its heading. Saving it goes through sign-up or login and back
 * to the claim.
 */

const guestApi = vi.hoisted(() => ({
  status: vi.fn(),
  generate: vi.fn(),
  get: vi.fn(),
  claim: vi.fn(),
}))
const captcha = vi.hoisted(() => ({ solved: true }))
const navigation = vi.hoisted(() => ({ navigateTo: vi.fn(), cookie: { value: null as string | null } }))

vi.mock('~/api/forms', () => ({ formsApi: { aiGuest: guestApi } }))
vi.mock('~/components/forms/heavy/components/CaptchaInput.vue', () => ({
  default: defineComponent({
    name: 'CaptchaInput',
    props: { form: { type: Object, required: true }, siteKey: { type: String, default: null }, size: { type: String, default: 'normal' } },
    setup(props) {
      if (captcha.solved) props.form['g-recaptcha-response'] = 'solved'
      return () => h('div', { 'data-testid': 'captcha', 'data-size': props.size })
    },
  }),
}))
vi.mock('~/components/open/forms/OpenCompleteForm.vue', () => ({
  // Loaded through defineAsyncComponent, which unwraps `default` only from a
  // module it recognises as one.
  __esModule: true,
  default: defineComponent({
    name: 'OpenCompleteForm',
    props: { form: { type: Object, default: null }, mode: { type: String, default: '' } },
    // Renders the caller's send button where the real renderer would.
    setup: (props, { slots }) => () => h('div', { 'data-testid': 'preview-form', 'data-mode': props.mode }, [
      props.form?.title,
      slots['submit-btn']?.({ loading: false }),
    ]),
  }),
}))
mockNuxtImport('useCurrentActor', () => () => ({
  isAuthenticated: computed(() => false),
  isLocalActorMode: computed(() => false),
}))
mockNuxtImport('navigateTo', () => navigation.navigateTo)
mockNuxtImport('useCookie', () => () => navigation.cookie)

const LinkStub = defineComponent({
  name: 'NuxtLink',
  props: { to: { type: [String, Object] as PropType<string | { name?: string }>, default: '' } },
  setup: (props, { slots }) => () => h('a', { href: typeof props.to === 'string' ? props.to : `/${props.to.name}` }, slots.default?.()),
})

// Nuxt UI's button, as the native button it renders (OpenFormButton draws one).
const ButtonStub = defineComponent({
  name: 'UButton',
  inheritAttrs: false,
  setup: (_props, { attrs, slots }) => () => h('button', attrs, slots.default?.()),
})

const TOKEN = `fgc_${'b'.repeat(43)}`

beforeEach(() => {
  Object.values(guestApi).forEach((mock) => mock.mockReset())
  navigation.navigateTo.mockReset()
  navigation.cookie.value = null
  captcha.solved = true
  guestApi.status.mockResolvedValue({
    enabled: true,
    reason: null,
    consent_version: '2026-10-17',
    limits: { max_bytes: 5 * 1024 * 1024, max_pages: 3 },
    claim_minutes: 60,
    captcha: { provider: 'recaptcha', site_key: 'site-key' },
  })
})

async function mountWidget() {
  const wrapper = mount(GuestAiConverter, {
    attachTo: document.body,
    global: { stubs: { NuxtLink: LinkStub, UButton: ButtonStub } },
  })
  await flushPromises()
  return wrapper
}

/**
 * White text sits on the gradient that keeps it at 4.5:1 or more along the
 * whole sweep (css/app.css): on the plain one it falls to 3.6:1 mid-button
 * and 2.4:1 at the cyan end.
 */
function expectReadableGradients(wrapper: ReturnType<typeof mount>) {
  const onGradient = wrapper.findAll('.text-white').filter((element) => element.classes().some((name) => name.startsWith('bg-brand-gradient')))
  expect(onGradient.length).toBeGreaterThan(0)
  for (const element of onGradient) expect(element.classes()).toContain('bg-brand-gradient-strong')
}

function chooseFile(wrapper: ReturnType<typeof mount>, file: File) {
  const input = wrapper.get('input[type="file"]')
  Object.defineProperty(input.element, 'files', { configurable: true, value: [file] })
  return input.trigger('change')
}

describe('the no-signup converter widget', () => {
  it('labels every control and ties its instructions to it', async () => {
    const wrapper = await mountWidget()
    const file = wrapper.get('input[type="file"]')
    const consent = wrapper.get('input[type="checkbox"]')

    for (const control of [file, consent]) {
      const id = control.attributes('id')!
      expect(wrapper.get(`label[for="${id}"]`).text().length).toBeGreaterThan(0)
      expect(control.attributes('aria-describedby')).toContain(`${id}-hint`)
      expect(wrapper.find(`#${id}-hint`).exists()).toBe(true)
      expect(control.attributes('required')).toBeDefined()
    }
    expect(wrapper.get(`label[for="${consent.attributes('id')}"]`).text()).toBe(GUEST_CONVERTER.consentLabel)
    expect(wrapper.get('form').attributes('novalidate')).toBeDefined()
    expect(wrapper.get('button[type="submit"]').text()).toBe(GUEST_CONVERTER.submit)
    expect(wrapper.find('a[href="/privacy-policy#guest-ai"]').exists()).toBe(true)
    expectReadableGradients(wrapper)
  })

  it('moves focus to the first problem and says what it is', async () => {
    captcha.solved = false
    const wrapper = await mountWidget()

    await wrapper.get('form').trigger('submit')
    const file = wrapper.get('input[type="file"]')
    expect(document.activeElement).toBe(file.element)
    expect(file.attributes('aria-invalid')).toBe('true')
    expect(file.attributes('aria-describedby')).toContain(`${file.attributes('id')}-error`)
    expect(wrapper.text()).toContain(GUEST_CONVERTER.needsFile)

    await chooseFile(wrapper, new File(['%PDF'], 'form.pdf', { type: 'application/pdf' }))
    await wrapper.get('form').trigger('submit')
    expect(document.activeElement).toBe(wrapper.get('input[type="checkbox"]').element)
    expect(wrapper.text()).toContain(GUEST_CONVERTER.needsConsent)

    await wrapper.get('input[type="checkbox"]').setValue(true)
    await wrapper.get('form').trigger('submit')
    // Google's widget is in another document, so focus goes to the named
    // region around it, which says what is missing and the way around it.
    const region = wrapper.get('[role="group"]')
    const description = region.attributes('aria-describedby')!.split(' ').map((id) => document.getElementById(id)?.textContent?.trim())
    expect(document.activeElement).toBe(region.element)
    expect(region.attributes('aria-label')).toBe(GUEST_CONVERTER.captchaLabel)
    expect(description[0]).toBe(GUEST_CONVERTER.needsCaptcha)
    expect(description[1]).toContain(GUEST_CONVERTER.captchaAlternative)
    expect(guestApi.generate).not.toHaveBeenCalled()
  })

  it('asks for the reCAPTCHA size that fits, so a narrow screen never scrolls sideways', async () => {
    const wrapper = await mountWidget()

    expect(wrapper.get('[data-testid="captcha"]').attributes('data-size')).toBe('auto')
  })

  it('keeps focus in the widget while the file uploads, and announces the work', async () => {
    let accept: (value: unknown) => void = () => {}
    guestApi.generate.mockReturnValue(new Promise((resolve) => { accept = resolve }))
    const wrapper = await mountWidget()

    await chooseFile(wrapper, new File(['%PDF'], 'form.pdf', { type: 'application/pdf' }))
    await wrapper.get('input[type="checkbox"]').setValue(true)
    ;(wrapper.get('button[type="submit"]').element as HTMLButtonElement).focus()
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    // The submit button went with the form; focus is on what replaced it.
    expect(wrapper.find('form').exists()).toBe(false)
    expect(wrapper.get('[role="status"]').text()).toContain(GUEST_CONVERTER.uploading)
    expect(document.activeElement).toBe(wrapper.get('[role="status"]').element)

    accept({ capability: TOKEN, claimable_until: '2099-01-01T00:00:00Z' })
    await flushPromises()
    expect(wrapper.get('[role="status"]').text()).toContain(GUEST_CONVERTER.working)
    expect(document.activeElement).toBe(wrapper.get('[role="status"]').element)
  })

  it('moves focus to the pause notice when a submit finds the converter paused', async () => {
    guestApi.generate.mockRejectedValue(Object.assign(new Error('paused'), {
      status: 503,
      data: { reason: 'paused', message: GUEST_CONVERTER.paused },
    }))
    const wrapper = await mountWidget()

    await chooseFile(wrapper, new File(['%PDF'], 'form.pdf', { type: 'application/pdf' }))
    await wrapper.get('input[type="checkbox"]').setValue(true)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    await nextTick()

    const notice = wrapper.get('[role="status"]')
    expect(wrapper.find('form').exists()).toBe(false)
    expect(notice.text()).toBe(GUEST_CONVERTER.paused)
    expect(document.activeElement).toBe(notice.element)
  })

  it('refuses a file it will not take before uploading it', async () => {
    const wrapper = await mountWidget()

    await chooseFile(wrapper, new File(['x'], 'form.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }))
    await wrapper.get('input[type="checkbox"]').setValue(true)
    await wrapper.get('form').trigger('submit')

    expect(wrapper.text()).toContain(GUEST_CONVERTER.wrongType)
    expect(guestApi.generate).not.toHaveBeenCalled()
  })

  it('announces the work, then shows the form read-only with focus on its heading, and saves it through sign-up', async () => {
    vi.useFakeTimers()
    guestApi.generate.mockResolvedValue({ capability: TOKEN, claimable_until: '2099-01-01T00:00:00Z' })
    guestApi.get.mockResolvedValue({ status: 'completed', result: { title: 'טופס הרשמה', properties: [] } })
    const wrapper = await mountWidget()

    await chooseFile(wrapper, new File(['%PDF'], 'form.pdf', { type: 'application/pdf' }))
    await wrapper.get('input[type="checkbox"]').setValue(true)
    await wrapper.get('form').trigger('submit')
    await flushPromises()

    expect(wrapper.get('[role="status"]').text()).toContain(GUEST_CONVERTER.working)

    await vi.advanceTimersByTimeAsync(4000)
    await flushPromises()
    await nextTick()

    const heading = wrapper.get('h3')
    expect(heading.text()).toBe(GUEST_CONVERTER.readyHeading)
    expect(document.activeElement).toBe(heading.element)
    expect(wrapper.get('[role="group"]').attributes('aria-label')).toBe(GUEST_CONVERTER.readyHeading)
    expect(wrapper.get('[data-testid="preview-form"]').attributes('data-mode')).toBe('read_only')

    // The note says nothing can be sent from here, so the form's send button
    // is shown switched off, and says why.
    const send = wrapper.get('[data-testid="preview-form"] button')
    const describedBy = send.attributes('aria-describedby')!.split(' ').map((id) => document.getElementById(id)?.textContent?.trim())
    expect(send.attributes('disabled')).toBeDefined()
    expect(send.attributes('type')).toBe('button')
    expect(describedBy).toEqual([GUEST_CONVERTER.previewSendNote, GUEST_CONVERTER.readyNote])
    expect(wrapper.findAll('[data-testid="preview-form"] button:not([disabled])')).toHaveLength(0)
    // With nothing inside it to focus, the scrolling preview takes focus
    // itself, so a keyboard can scroll it.
    expect(wrapper.get('[data-testid="guest-ai-preview"]').attributes('tabindex')).toBe('0')

    const save = wrapper.findAll('button').find((button) => button.text() === GUEST_CONVERTER.saveNew)!
    expectReadableGradients(wrapper)
    await save.trigger('click')
    expect(navigation.cookie.value).toBe('/forms/create?from=guest-ai')
    expect(navigation.navigateTo).toHaveBeenCalledWith({ name: 'register', query: { ref: 'features_paper_form_guest_save' } })
    vi.useRealTimers()
  })

  it('announces a refusal as an alert, focused, and points past a limit to an account', async () => {
    guestApi.generate.mockRejectedValue(Object.assign(new Error('limit'), {
      status: 429,
      data: { reason: 'device_limit', message: 'בלי הרשמה אפשר להמיר עד 2 טפסים ביום.' },
    }))
    const wrapper = await mountWidget()

    await chooseFile(wrapper, new File(['%PDF'], 'form.pdf', { type: 'application/pdf' }))
    await wrapper.get('input[type="checkbox"]').setValue(true)
    await wrapper.get('form').trigger('submit')
    await flushPromises()
    await nextTick()

    const alert = wrapper.get('[role="alert"]')
    expect(alert.text()).toContain('בלי הרשמה אפשר להמיר עד 2 טפסים ביום.')
    expect(alert.find('a').exists()).toBe(true)
    expect(document.activeElement).toBe(alert.element)
  })

  it('stays honest when the converter is paused', async () => {
    guestApi.status.mockResolvedValue({ enabled: false, reason: 'paused' })
    const wrapper = await mountWidget()

    expect(wrapper.find('form').exists()).toBe(false)
    expect(wrapper.text()).toContain(GUEST_CONVERTER.paused)
    expectReadableGradients(wrapper)
    // Paused on arrival: nothing to move focus away from.
    expect(document.activeElement).toBe(document.body)
  })
})
