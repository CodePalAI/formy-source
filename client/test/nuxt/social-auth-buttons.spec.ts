import { describe, it, expect, afterEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { computed, nextTick, ref } from 'vue'
import SocialAuthButtons from '~/components/pages/auth/components/SocialAuthButtons.vue'

/**
 * The social buttons own the group: every provider's button, the one "or"
 * divider and, inside an app's webview, the way out to a real browser for
 * Google. Consent is not theirs any more; the register form shows one line
 * for every method under its action.
 */

const flags: Record<string, unknown> = {}

// Mocked as a module rather than a global: Nuxt resolves auto-imports to real
// imports at build time, so vi.stubGlobal never gets a look in and the real
// composable answers `false` for everything.
vi.mock('~/composables/useFeatureFlag', () => ({
    useFeatureFlagRef: (path: string, fallback: unknown) => (
        computed(() => (path in flags ? flags[path] : fallback))
    ),
    useFeatureFlag: (path: string, fallback: unknown) => (path in flags ? flags[path] : fallback),
}))

const browser = ref({ embedded: false, family: null as string | null, app: null as string | null, platform: 'other' })
vi.mock('~/composables/useInAppBrowser', () => ({
    useInAppBrowser: () => browser,
    currentInAppBrowser: () => browser.value,
}))

function stubEnvironment(configured: Record<string, boolean>) {
    Object.keys(flags).forEach(key => delete flags[key])
    Object.assign(flags, {
        self_hosted: false,
        allow_public_registration: true,
        'services.google.auth': configured.google ?? false,
        'services.apple.auth': configured.apple ?? false,
        'services.facebook.auth': configured.facebook ?? false,
    })
    browser.value = { embedded: false, family: null, app: null, platform: 'other' }

    vi.stubGlobal('useI18n', () => ({
        t: (key: string, params?: Record<string, unknown>) => (params ? `${key}${JSON.stringify(params)}` : key),
        locale: ref('he'),
    }))
}

const ALL = { google: true, apple: true, facebook: true }

const mountButtons = (props = {}) => mount(SocialAuthButtons, {
    props,
    global: {
        stubs: {
            UIcon: { props: ['name'], template: '<i class="mark" :data-icon="name" />' },
        },
    },
})

const buttons = (wrapper: ReturnType<typeof mountButtons>) => wrapper.findAll('button.social-auth-button')

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('social auth buttons', () => {
    it.each([false, true])('renders nothing when no provider is configured (compact=%s)', (compact) => {
        stubEnvironment({})

        expect(mountButtons({ compact }).html()).toBe('<!--v-if-->')
    })

    it.each([false, true])('offers Google, Apple and Facebook as labelled, non-submit buttons (compact=%s)', (compact) => {
        stubEnvironment(ALL)

        const rendered = buttons(mountButtons({ compact }))

        expect(rendered.map(button => button.attributes('data-provider'))).toEqual(['google', 'apple', 'facebook'])
        expect(rendered.every(button => button.attributes('type') === 'button')).toBe(true)
        expect(rendered.map(button => button.text())).toEqual([
            'auth.login_oauth.google',
            'auth.login_oauth.apple',
            'auth.login_oauth.facebook',
        ])
    })

    /**
     * Production had Google at 432x48 and Facebook stepped down to a 187x44
     * "secondary". Every provider now shares one class and one geometry; no
     * provider can be marked as the lesser option.
     */
    it('gives every provider the same button', () => {
        stubEnvironment(ALL)

        const rendered = buttons(mountButtons({ mode: 'register' }))

        expect(new Set(rendered.map(button => button.classes().join(' '))).size).toBe(1)
        expect(rendered.some(button => button.attributes('data-social-secondary') !== undefined)).toBe(false)
    })

    it('draws exactly one divider however many providers there are', () => {
        stubEnvironment(ALL)

        expect(mountButtons().findAll('.social-auth-divider')).toHaveLength(1)
    })

    it('leaves consent to the form, so no provider asks for it on its own', () => {
        stubEnvironment(ALL)

        const wrapper = mountButtons({ mode: 'register' })

        expect(wrapper.text()).not.toContain('terms')
        expect(wrapper.findAll('a')).toHaveLength(0)
    })

    it('names the action the visitor is taking', () => {
        stubEnvironment(ALL)

        const labels = buttons(mountButtons({ mode: 'register' })).map(button => button.text())

        expect(labels).toEqual([
            'auth.login_oauth.google_register',
            'auth.login_oauth.apple_register',
            'auth.login_oauth.facebook_register',
        ])
    })

    it.each([false, true])('reports which provider was chosen, as a popup outside a webview (compact=%s)', async (compact) => {
        stubEnvironment(ALL)

        const wrapper = mountButtons({ compact })
        await buttons(wrapper)[1].trigger('click')

        expect(wrapper.emitted('select')).toEqual([['apple', { redirect: false }]])
    })

    /**
     * Two popups racing for one callback is a real way to end up with a
     * duplicate account, so an in-flight provider locks the whole group, but
     * only the button that was actually pressed shows the spinner.
     */
    it.each([false, true])('spins the selected provider and locks the rest (compact=%s)', (compact) => {
        stubEnvironment(ALL)

        const rendered = buttons(mountButtons({ loading: 'facebook', compact }))

        expect(rendered.map(button => button.attributes('aria-busy') ?? 'false')).toEqual(['false', 'false', 'true'])
        expect(rendered[2].find('.social-auth-spinner').exists()).toBe(true)
        expect(rendered.every(button => button.attributes('disabled') !== undefined)).toBe(true)
    })

    it('stays out of the way on surfaces that must not offer social sign-in', () => {
        stubEnvironment(ALL)

        expect(mountButtons({ available: false }).html()).toBe('<!--v-if-->')
    })

    it('withholds sign-up from an uninvited visitor when registration is closed', () => {
        stubEnvironment(ALL)
        flags.self_hosted = true
        flags.allow_public_registration = false

        expect(mountButtons({ mode: 'register' }).html()).toBe('<!--v-if-->')
        expect(buttons(mountButtons({ mode: 'register', hasInvite: true }))).toHaveLength(3)
        // Signing *in* stays reachable: closing sign-ups must not lock out the
        // people who already joined.
        expect(buttons(mountButtons())).toHaveLength(3)
    })

    it('carries each provider\'s own mark', () => {
        stubEnvironment(ALL)

        const icons = buttons(mountButtons()).map(button => button.get('.mark').attributes('data-icon'))

        expect(icons).toEqual(['i-opnform-google-g', 'i-opnform-apple-logo', 'i-opnform-simple-icons-facebook'])
    })

    it('tells an invited visitor to share their email with Apple', () => {
        stubEnvironment(ALL)

        expect(mountButtons({ mode: 'register', hasInvite: true }).text()).toContain('auth.register.apple_invite_hint')
        expect(mountButtons({ mode: 'register' }).text()).not.toContain('apple_invite_hint')
        stubEnvironment({ google: true, facebook: true })
        expect(mountButtons({ mode: 'register', hasInvite: true }).text()).not.toContain('apple_invite_hint')
    })

    describe('inside an app\'s webview', () => {
        it('leads with the methods that work there and puts Google last', async () => {
            stubEnvironment(ALL)
            browser.value = { embedded: true, family: 'meta', app: 'facebook', platform: 'ios' }

            const wrapper = mountButtons({ mode: 'register' })
            await nextTick()

            expect(buttons(wrapper).map(button => button.attributes('data-provider'))).toEqual(['facebook', 'apple', 'google'])
        })

        it('runs the working providers as a full-page redirect', async () => {
            stubEnvironment(ALL)
            browser.value = { embedded: true, family: 'other', app: 'tiktok', platform: 'android' }

            const wrapper = mountButtons({ mode: 'register' })
            await nextTick()
            await wrapper.get('button[data-provider="apple"]').trigger('click')

            expect(wrapper.emitted('select')).toEqual([['apple', { redirect: true }]])
        })

        it('turns Google into a way out to the browser instead of a dead end', async () => {
            stubEnvironment(ALL)
            browser.value = { embedded: true, family: 'meta', app: 'instagram', platform: 'ios' }

            const wrapper = mountButtons({ mode: 'register' })
            await nextTick()
            const google = wrapper.get('button[data-provider="google"]')
            expect(google.attributes('aria-expanded')).toBe('false')

            await google.trigger('click')

            expect(wrapper.emitted('select')).toBeUndefined()
            expect(wrapper.emitted('escape')).toEqual([[{ action: 'shown', app: 'instagram' }]])
            const panel = wrapper.get('.social-auth-escape')
            expect(panel.attributes('role')).toBe('region')
            expect(google.attributes('aria-controls')).toBe(panel.attributes('id'))
            expect(panel.text()).toContain('auth.iab.title_register')
            expect(panel.text()).toContain('"app":"Instagram"')
            // iOS has no reliable way to open Safari, so the page offers the link.
            expect(panel.text()).toContain('auth.iab.copy_link')
        })
    })
})
