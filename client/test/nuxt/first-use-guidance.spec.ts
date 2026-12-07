import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import OnboardingChecklist from '../../components/pages/home/OnboardingChecklist.vue'
import SharePage from '../../pages/forms/[slug]/show/share.vue'

const state = vi.hoisted(() => ({
  mutate: vi.fn(), setQueryData: vi.fn(), success: vi.fn(), log: vi.fn(),
  user: { email_verified_at: '2026-09-01' } as { email_verified_at: string | null },
  signed: { state: null as string | null, trialOffered: false },
  confirmPublish: vi.fn(),
  notePublished: vi.fn(),
}))
mockNuxtImport('useCookie', () => (_name, options) => ref(options?.default?.()))
mockNuxtImport('useAuth', () => () => ({ user: () => ({ data: ref(state.user) }) }))
mockNuxtImport('useForms', () => () => ({ togglePublish: () => ({ isPending: ref(false), mutateAsync: state.mutate }) }))
mockNuxtImport('useAmplitude', () => () => ({ logEvent: state.log }))
mockNuxtImport('useAlert', () => () => ({ success: state.success }))
mockNuxtImport('useOpnSeoMeta', () => () => {})
vi.mock('@tanstack/vue-query', async original => ({
  ...await original<typeof import('@tanstack/vue-query')>(),
  useQueryClient: () => ({ setQueryData: state.setQueryData }),
}))
vi.mock('~/components/pages/forms/show/UrlFormPrefill.vue', () => ({ default: { template: '<div />' } }))
vi.mock('~/components/pages/forms/show/AdvancedFormUrlSettingsPopover.vue', () => ({ default: { template: '<div />' } }))
vi.mock('~/components/pages/forms/show/EmbedFormAsPopupModal.vue', () => ({ default: { template: '<div />' } }))
vi.mock('~/components/pages/forms/show/EmbedCode.vue', () => ({ default: { template: '<div />' } }))
vi.mock('~/components/pages/forms/show/FormQrCode.vue', () => ({ default: { template: '<div />' } }))
vi.mock('~/components/pages/forms/show/SocialShareButton.vue', () => ({ default: { template: '<div />' } }))
vi.mock('~/components/open/forms/components/CopyContent.vue', () => ({ default: { template: '<div />' } }))
// Each has its own spec (onboarding-first-run); here they only take their place on the page.
vi.mock('~/components/pages/forms/show/ShareResponseEmailNote.vue', () => ({ default: { template: '<p data-testid="share-response-email-note-stub" />' } }))
vi.mock('~/components/pages/forms/show/SharePhoneAsk.vue', () => ({ default: { template: '<section data-testid="share-phone-ask-stub" />' } }))
// Its own behaviour is covered by home-screen-shortcut.spec.ts; here, only
// when the share page offers it and which link it is handed.
vi.mock('~/components/pages/forms/show/FormHomeScreenShortcut.vue', () => ({
  default: {
    props: ['form', 'shareUrl'],
    template: '<section data-testid="share-home-screen" :data-share-url="shareUrl" />',
  },
}))
// Their own behaviour is covered by plan-trial-offer.spec.ts and
// plan-trial-notice.spec.ts; here, only where the share page puts them.
vi.mock('~/components/dashboard/PlanTrialOfferCard.vue', () => ({
  default: {
    props: ['form', 'surface'],
    template: '<div data-testid="plan-trial-offer-slot" :data-surface="surface" :data-form-id="form && form.id" />',
  },
}))
vi.mock('~/components/dashboard/PlanTrialNotice.vue', () => ({
  default: { template: '<div data-testid="plan-trial-notice-slot" />' },
}))
// The signed-document balance: what it says is covered by
// signed-allowance-notice.spec.ts; here, where the share page puts it and how
// it steps in front of "published and active" and the publish button.
vi.mock('~/components/dashboard/SignedAllowanceNotice.vue', () => ({
  default: {
    props: ['form', 'variant', 'surface'],
    template: '<div :data-testid="variant === \'hero\' ? \'signed-allowance-hero-slot\' : \'signed-allowance-notice-slot\'" />',
  },
}))
vi.mock('~/composables/useSignedAllowance', async () => {
  const { computed } = await import('vue')
  return {
    useSignedAllowance: () => ({
      workspace: computed(() => ({ id: 7 })),
      state: computed(() => state.signed.state),
      trialOffered: computed(() => state.signed.trialOffered),
    }),
    useSignedPublishGuard: () => ({ confirmPublish: state.confirmPublish }),
    useSignedAllowanceConsequence: () => ({ notePublished: state.notePublished }),
  }
})

const stubs = {
  UIcon: true,
  UButton: {
    props: ['to', 'label', 'loading', 'disabled'],
    emits: ['click'],
    template: '<a v-if="to" :href="to"><slot>{{ label }}</slot></a><button v-else :disabled="disabled || loading" @click="$emit(\'click\')"><slot>{{ label }}</slot></button>',
  },
  NuxtLink: { props: ['to'], template: '<a :data-to="JSON.stringify(to)"><slot /></a>' },
  EmbedCode: true, FormQrCode: true, UrlFormPrefill: true, RegenerateFormLink: true,
  AdvancedFormUrlSettingsPopover: true, SocialShareButton: true, EmbedFormAsPopupModal: true, CopyContent: true,
}
const form = { id: 123, slug: 'synthetic', visibility: 'public', share_url: 'http://localhost/forms/synthetic', properties: [] }
const globals = { stubs, mocks: { $t: key => key } }
// A draft's one publish action, on the ready-to-send card.
const publishButton = wrapper => wrapper.get('[data-testid="share-ready-publish"]')

beforeEach(() => {
  vi.clearAllMocks()
  state.user = { email_verified_at: '2026-09-01' }
  state.signed = { state: null, trialOffered: false }
  state.confirmPublish.mockResolvedValue('publish')
  vi.stubGlobal('useI18n', () => ({ t: key => key, locale: ref('he') }))
})

afterEach(() => vi.unstubAllGlobals())

describe('actionable workspace checklist without inventing activation', () => {
  it('offers a published-form chooser and does not mark a click as a response', async () => {
    const wrapper = mount(OnboardingChecklist, {
      props: { counts: { all: 1, public: 1, draft: 0 }, stats: { submissions: 0 } }, global: globals,
    })
    await wrapper.get('[data-testid="onboarding-collect-action"]').trigger('click')
    expect(wrapper.emitted('show-public')).toEqual([[]])
    expect(wrapper.get('[role="progressbar"]').attributes('aria-valuenow')).toBe('2')
    await wrapper.setProps({ stats: { submissions: 1 } })
    expect(wrapper.find('[data-testid="dashboard-onboarding"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('does not suggest filling an unpublished form', () => {
    const wrapper = mount(OnboardingChecklist, {
      props: { counts: { all: 1, public: 0, draft: 1 }, stats: { submissions: 0 } }, global: globals,
    })
    expect(wrapper.find('[data-testid="onboarding-collect-action"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('dashboard.onboarding.steps.collect_hint')
    wrapper.unmount()
  })
})

describe('share page first-use and honest publication states', () => {
  it('offers a separate plain public owner-entry link, not auto-submit or private data transfer', () => {
    const wrapper = mount(SharePage, { props: { form }, global: globals })
    expect(wrapper.get('[data-testid="share-owner-entry-link"]').attributes('href')).toBe(form.share_url)
    expect(wrapper.get('[data-testid="share-owner-entry-link"]').attributes('target')).toBe('_blank')
    expect(wrapper.get('[data-testid="share-owner-entry"]').text()).toContain('רשומה חדשה')
    expect(state.mutate).not.toHaveBeenCalled()
    expect(state.log).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it.each(['draft', 'closed'])('does not offer new owner records on a %s form', visibility => {
    const wrapper = mount(SharePage, { props: { form: { ...form, visibility } }, global: globals })
    expect(wrapper.find('[data-testid="share-owner-entry"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('offers saving a live form to the phone, with the link as shared', () => {
    const wrapper = mount(SharePage, { props: { form }, global: globals })
    expect(wrapper.get('[data-testid="share-home-screen"]').attributes('data-share-url')).toBe(form.share_url)
    wrapper.unmount()
  })

  it.each(['draft', 'closed'])('does not offer saving a %s form to the phone', visibility => {
    const wrapper = mount(SharePage, { props: { form: { ...form, visibility } }, global: globals })
    expect(wrapper.find('[data-testid="share-home-screen"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it.each(['is_closed', 'max_number_of_submissions_reached'])('respects the server %s flag on a public form', flag => {
    const wrapper = mount(SharePage, { props: { form: { ...form, [flag]: true } }, global: globals })
    expect(wrapper.find('[data-testid="share-owner-entry"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="share-home-screen"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('הטופס לא מקבל תגובות חדשות')
    expect(wrapper.text()).not.toContain('הטופס פורסם ופעיל')
    wrapper.unmount()
  })

  it('asks about the signature-form trial for the form on screen, between its status and its link', async () => {
    const wrapper = mount(SharePage, { props: { form }, global: globals })
    await flushPromises()

    const offer = wrapper.get('[data-testid="plan-trial-offer-slot"]')
    expect(offer.attributes('data-surface')).toBe('share_page')
    expect(offer.attributes('data-form-id')).toBe('123')
    const html = wrapper.html()
    expect(html.indexOf('plan-trial-notice-slot')).toBeLessThan(html.indexOf('plan-trial-offer-slot'))
    expect(html.indexOf('plan-trial-offer-slot')).toBeLessThan(html.indexOf('share-owner-entry'))
    wrapper.unmount()
  })

  it('asks an unverified author for the code in place, and does not publish until it is confirmed', async () => {
    state.user = { email_verified_at: null }
    const wrapper = mount(SharePage, { props: { form: { ...form, visibility: 'draft' } }, global: globals })
    expect(wrapper.get('[data-testid="share-ready-verify-note"]').text()).toContain('forms.share.ready.verify_note')
    await publishButton(wrapper).trigger('click')
    await flushPromises()
    expect(state.confirmPublish).not.toHaveBeenCalled()
    expect(state.mutate).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('shows failed and soft-blocked requests without claiming publication', async () => {
    const wrapper = mount(SharePage, { props: { form: { ...form, visibility: 'draft' } }, global: globals })
    state.mutate.mockRejectedValueOnce(new Error('Network unavailable'))
    await publishButton(wrapper).trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="share-publish-error"]').text()).toBeTruthy()
    expect(state.success).not.toHaveBeenCalled()
    expect(state.log).not.toHaveBeenCalled()
    state.mutate.mockResolvedValueOnce({ ...form, visibility: 'draft', plan_limit_warning: { code: 'active_forms_soft' } })
    await publishButton(wrapper).trigger('click')
    await flushPromises()
    expect(state.success).not.toHaveBeenCalled()
    expect(state.log).toHaveBeenCalledExactlyOnceWith('form_publish_blocked', { blocked_reason: 'active_form_limit' })
    await wrapper.setProps({ form: { ...form, id: 124, slug: 'another-synthetic', visibility: 'draft' } })
    expect(wrapper.find('[data-testid="share-publish-error"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('does not turn a malformed successful response into a publication or a confirmed draft block', async () => {
    const wrapper = mount(SharePage, { props: { form: { ...form, visibility: 'draft' } }, global: globals })
    state.mutate.mockResolvedValueOnce({})
    await publishButton(wrapper).trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-testid="share-publish-error"]').text()).toContain('לא ניתן היה לאשר')
    expect(state.success).not.toHaveBeenCalled()
    expect(state.log).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('does not call a live form nobody can sign "published and active"', () => {
    state.signed.state = 'exhausted'
    const wrapper = mount(SharePage, { props: { form }, global: globals })

    expect(wrapper.find('[data-testid="signed-allowance-hero-slot"]').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('הטופס פורסם ופעיל')
    // The hero says it; the line below would only repeat it.
    expect(wrapper.find('[data-testid="signed-allowance-notice-slot"]').exists()).toBe(false)
    // Still live: the link and the rest of sharing stay.
    expect(wrapper.find('[data-testid="share-owner-entry"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('states the balance under the status while signatures are still accepted', async () => {
    state.signed.state = 'ok'
    const wrapper = mount(SharePage, { props: { form }, global: globals })
    await flushPromises()

    expect(wrapper.text()).toContain('הטופס פורסם ופעיל')
    expect(wrapper.find('[data-testid="signed-allowance-notice-slot"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('steps the trial card back while the balance notice itself offers the trial', async () => {
    state.signed = { state: 'low', trialOffered: true }
    const wrapper = mount(SharePage, { props: { form }, global: globals })
    await flushPromises()

    expect(wrapper.find('[data-testid="plan-trial-offer-slot"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('asks about the balance before publishing, and leaves the draft when the author does not publish', async () => {
    const draft = { ...form, visibility: 'draft' }
    state.confirmPublish.mockResolvedValueOnce('cancel')
    const wrapper = mount(SharePage, { props: { form: draft }, global: globals })

    await publishButton(wrapper).trigger('click')
    await flushPromises()

    expect(state.confirmPublish).toHaveBeenCalledWith(expect.objectContaining({ form: draft, workspace: { id: 7 }, surface: 'share_page' }))
    expect(state.mutate).not.toHaveBeenCalled()

    const published = { ...form }
    Object.defineProperty(published, 'signedAllowance', { value: { state: 'ok' }, enumerable: false })
    state.mutate.mockResolvedValueOnce(published)
    await publishButton(wrapper).trigger('click')
    await flushPromises()

    expect(state.mutate).toHaveBeenCalledOnce()
    expect(state.notePublished).toHaveBeenCalledWith(123)
    wrapper.unmount()
  })
})


describe('share page keeps the first step in front and folds the rest', () => {
  const sections = ['owner-entry', 'home-screen', 'personal-links', 'embed']
  const isShown = el => (el.element as HTMLElement).style.display !== 'none'

  beforeEach(() => localStorage.clear())

  it('leads with the link, WhatsApp and QR code, before any other option', async () => {
    const wrapper = mount(SharePage, { props: { form }, global: globals })
    await flushPromises()
    const html = wrapper.html()
    expect(html).toContain('forms.share.whatsapp_cta')
    expect(html.indexOf('forms.share.whatsapp_cta')).toBeLessThan(html.indexOf('data-testid="share-more"'))
    expect(wrapper.get('[data-testid="share-more"]').text()).not.toContain('forms.share.whatsapp_cta')
    wrapper.unmount()
  })

  it('folds every secondary section behind a labelled, connected disclosure button', async () => {
    const wrapper = mount(SharePage, { props: { form }, global: globals })
    await flushPromises()
    for (const key of sections) {
      const toggle = wrapper.get(`[data-testid="share-more-${key}-toggle"]`)
      const panel = wrapper.get(`[data-testid="share-more-${key}-panel"]`)
      expect(toggle.element.tagName).toBe('BUTTON')
      expect(toggle.attributes('type')).toBe('button')
      expect(toggle.attributes('aria-expanded')).toBe('false')
      expect(toggle.attributes('aria-controls')).toBe(panel.attributes('id'))
      expect(panel.attributes('aria-labelledby')).toBe(toggle.attributes('id'))
      expect(isShown(panel)).toBe(false)
    }
    // Folded, not removed: the tools are still there to be unfolded.
    expect(wrapper.find('[data-testid="share-owner-entry-link"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="share-home-screen"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('unfolds a section on click and remembers it on the next visit', async () => {
    const wrapper = mount(SharePage, { props: { form }, global: globals })
    await flushPromises()
    await wrapper.get('[data-testid="share-more-embed-toggle"]').trigger('click')
    expect(wrapper.get('[data-testid="share-more-embed-toggle"]').attributes('aria-expanded')).toBe('true')
    expect(isShown(wrapper.get('[data-testid="share-more-embed-panel"]'))).toBe(true)
    expect(isShown(wrapper.get('[data-testid="share-more-owner-entry-panel"]'))).toBe(false)
    wrapper.unmount()

    const again = mount(SharePage, { props: { form }, global: globals })
    await flushPromises()
    expect(again.get('[data-testid="share-more-embed-toggle"]').attributes('aria-expanded')).toBe('true')
    expect(again.get('[data-testid="share-more-home-screen-toggle"]').attributes('aria-expanded')).toBe('false')
    again.unmount()
  })

  it('still offers personal links and embedding on a closed form, and nothing extra on a draft', async () => {
    const closed = mount(SharePage, { props: { form: { ...form, visibility: 'closed' } }, global: globals })
    await flushPromises()
    expect(closed.find('[data-testid="share-more-personal-links-toggle"]').exists()).toBe(true)
    expect(closed.find('[data-testid="share-more-embed-toggle"]').exists()).toBe(true)
    closed.unmount()

    const draft = mount(SharePage, { props: { form: { ...form, visibility: 'draft' } }, global: globals })
    expect(draft.find('[data-testid="share-more"]').exists()).toBe(false)
    draft.unmount()
  })
})
