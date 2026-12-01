import { computed, ref } from 'vue'
import { vi } from 'vitest'

vi.mock('~/middleware/auth', () => ({
  default: () => {},
}))

vi.mock('~/middleware/auth.js', () => ({
  default: () => {},
}))

globalThis.useAuthStore = () => ({
  token: null,
  admin_token: null,
  isImpersonating: false,
  initStore: vi.fn(),
  clearToken: vi.fn(),
  clearTokens: vi.fn(),
  updateUser: vi.fn(),
})

globalThis.useQueryClient = () => ({
  getQueryData: vi.fn(),
  clear: vi.fn(),
})

globalThis.useAuth = () => ({
  user: () => ({ suspense: vi.fn() }),
})

globalThis.useWorkspaces = () => ({
  list: () => ({ suspense: vi.fn() }),
})

globalThis.useOverlay = () => ({
  create: () => ({
    open: vi.fn(),
    close: vi.fn(),
  }),
})

globalThis.useRoute = () => ({
  query: {},
})

globalThis.useRouter = () => ({
  replace: vi.fn(),
  push: vi.fn(),
})

globalThis.useRouteQuery = () => ref(null)

globalThis.useIsAuthenticated = () => ({
  isAuthenticated: computed(() => false),
})

globalThis.useCurrentActor = () => ({
  isAuthenticated: computed(() => false),
  isLocalActorMode: computed(() => false),
  token: computed(() => null),
  user: computed(() => null),
  initStoreFromCookies: vi.fn(),
})

globalThis.useGtm = () => ({
  enable: vi.fn(),
  trackEvent: vi.fn(),
})

globalThis.navigateTo = vi.fn()

globalThis.useCookie = () => ({
  value: null,
})

/**
 * `useI18n` is auto-imported in the app, but `nuxt.config.ts` drops every module
 * — `@nuxtjs/i18n` included — when `VITEST` is set, so components resolve it off
 * the global scope instead. Specs have been stubbing it one by one
 * (`vi.stubGlobal('useI18n', …)` in the admin suites); without a stub a
 * `<script setup>` component that calls it throws `ReferenceError` during setup,
 * which surfaces as an unrelated render crash on the *next* binding the template
 * touches. Registering the default here keeps that failure mode out of every
 * spec that mounts a translated component. Specs that need a richer i18n
 * (locale switching, real messages) still override it locally.
 *
 * Keys are echoed rather than translated, matching the `global.mocks.$t`
 * convention the component specs already use for template strings.
 */
globalThis.useI18n = () => ({
  locale: ref('he'),
  t: (key: string) => key,
})

/**
 * The nonprofit / student discount status is a vue-query query, and the
 * specs mount the checkout, plan modal, billing settings and pricing page
 * without the vue-query plugin. By default it reads as "not offered", so those
 * screens render exactly as they did before the discount existed; the specs
 * that exercise the discount mock it themselves.
 */
vi.mock('~/composables/query/useDiscountEligibility', () => ({
  DISCOUNT_ELIGIBILITY_QUERY_KEY: ['billing', 'discount-request'],
  useDiscountEligibility: () => ({
    eligibility: ref(null),
    view: computed(() => ({
      state: 'hidden',
      canSubmit: false,
      percent: 50,
      type: null,
      organization: null,
      reason: null,
      submittedAt: null,
      decidedAt: null,
      subscriptionState: 'none',
      subscriptionDiscounted: false,
    })),
    isLoading: ref(false),
    isError: ref(false),
    refetch: vi.fn(),
    submit: { mutateAsync: vi.fn(), isPending: ref(false) },
    withdraw: { mutateAsync: vi.fn(), isPending: ref(false) },
  }),
}))

/**
 * A partner's member discount offer, the plan modal's other vue-query query.
 * By default there is none; the specs that exercise it mock it themselves.
 */
vi.mock('~/composables/query/usePartnerDiscountOffer', () => ({
  usePartnerDiscountOffer: () => ({ offer: computed(() => null) }),
}))

/**
 * With no modules loaded (see `useI18n` above), Nuxt UI, the icon module and
 * i18n's `<i18n-t>` are never registered, and an app mounted with
 * `@vue/test-utils` has no `<RouterLink>`.
 * A spec that renders them gets Vue's "Failed to resolve component" warning on
 * every render, while the component renders as a plain element with its
 * default slot, which the specs rely on. Those warnings were about 9,000 of the
 * suite's 172,000 output lines, each one sent from the worker to Vitest's main
 * process. They are dropped here, inside the worker. Every other warning,
 * including an unresolved component of the app's own, still prints.
 */
const UNREGISTERED_UNDER_VITEST = /^\[Vue warn\]: Failed to resolve component: (?:U[A-Z][A-Za-z]*|Icon|RouterLink|i18n-t)(?:\n|$)/
const QUIET_WARN = Symbol.for('formy.test.quietUnregisteredComponents')

if (!(console.warn as { [QUIET_WARN]?: true })[QUIET_WARN]) {
  const warn = console.warn.bind(console)
  const quietWarn = (...args: unknown[]) => {
    if (typeof args[0] === 'string' && UNREGISTERED_UNDER_VITEST.test(args[0])) return
    warn(...args)
  }
  Object.defineProperty(quietWarn, QUIET_WARN, { value: true })
  console.warn = quietWarn
}
