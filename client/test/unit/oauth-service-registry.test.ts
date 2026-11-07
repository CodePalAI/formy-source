import { describe, expect, it, vi } from 'vitest'
import { computed, ref } from 'vue'

/**
 * `useOAuth().services` serves two surfaces that pull in opposite directions,
 * and getting the split wrong breaks one or the other:
 *
 *  - ConnectionModal renders it as connectable account tiles. Every tile posts
 *    `intent: 'integration'`, so a sign-in-only provider here is a tile that
 *    always fails with a 400 — and ConnectionModal never clears its loading
 *    state on failure, so the modal is left spinning behind the error toast.
 *  - Connections looks entries up by name to put an icon and a title on rows
 *    that already exist in `oauth_providers`. Facebook writes such a row on
 *    every sign-in, so an entry missing from here binds
 *    `<Icon :name="undefined">`, which Nuxt Icon dereferences without a guard
 *    and takes the whole Connections tab down.
 *
 * Deleting Facebook outright fixed the first and caused the second. The
 * `auth_only` flag is what lets both be right at once, so both halves are
 * pinned here.
 */

const flags: Record<string, unknown> = {
  'services.google.auth': true,
  'services.facebook.auth': true,
  'services.apple.auth': true,
  'payments.enabled': true,
  'services.telegram.bot_id': true,
}

vi.mock('~/composables/useFeatureFlag', () => ({
  useFeatureFlagRef: (path: string, fallback: unknown) => (
    computed(() => (path in flags ? flags[path] : fallback))
  ),
}))

vi.mock('@tanstack/vue-query', () => ({
  useQueryClient: () => ({
    setQueryData: vi.fn(),
    getQueryData: vi.fn(),
    invalidateQueries: vi.fn(),
    removeQueries: vi.fn(),
    fetchQuery: vi.fn(),
  }),
  useQuery: vi.fn(),
  useMutation: vi.fn(),
}))

vi.mock('~/api/oauth', () => ({ oauthApi: {} }))

vi.stubGlobal('computed', computed)
vi.stubGlobal('ref', ref)
vi.stubGlobal('onMounted', vi.fn())
vi.stubGlobal('useAlert', () => ({ error: vi.fn(), success: vi.fn() }))

const { useOAuth } = await import('../../composables/query/useOAuth.js')

describe('oauth service registry', () => {
  it('describes every provider that can appear in a connections row', () => {
    const { getService } = useOAuth()

    // Every value OAuthProviderService::getDatabaseProvider() can write.
    for (const provider of ['google', 'facebook', 'apple', 'stripe', 'telegram']) {
      const entry = getService(provider)

      expect(entry, provider).toBeDefined()
      // Connections.vue binds these two directly. An undefined icon is not a
      // blank cell — Nuxt Icon dereferences `name` unguarded and takes the
      // whole tab down.
      expect(entry.icon, provider).toBeTruthy()
      expect(entry.title, provider).toBeTruthy()
    }
  })

  it('labels a row with the brand name rather than the slug', () => {
    expect(useOAuth().getService('facebook').title).toBe('Facebook')
    expect(useOAuth().getService('apple').title).toBe('Apple')
    expect(useOAuth().getService('google').title).toBe('Google')
  })

  it('keeps sign-in-only providers out of the connectable tiles', () => {
    const { connectableServices } = useOAuth()

    expect(connectableServices.value.map((service: any) => service.name))
      .not.toContain('facebook')
    expect(connectableServices.value.map((service: any) => service.name))
      .not.toContain('apple')
    // The genuine integrations are untouched.
    expect(connectableServices.value.map((service: any) => service.name))
      .toEqual(['google', 'stripe', 'telegram'])
  })

  it('marks the split explicitly rather than by omission', () => {
    const { services } = useOAuth()

    const authOnly = services.value
      .filter((service: any) => service.auth_only)
      .map((service: any) => service.name)

    expect(authOnly).toEqual(['facebook', 'apple'])
  })
})
