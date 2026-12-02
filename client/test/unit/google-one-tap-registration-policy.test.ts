import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { computed, ref, unref } from 'vue'

const source = readFileSync(
  resolve(__dirname, '../../components/vendor/GoogleOneTap.vue'),
  'utf8',
)

;(globalThis as any).computed = computed
;(globalThis as any).unref = unref

const flags: Record<string, unknown> = {}

;(globalThis as any).useFeatureFlagRef = (path: string, fallback: unknown) => (
  computed(() => (path in flags ? flags[path] : fallback))
)

const { useSocialAuth } = await import('../../composables/useSocialAuth.js')

describe('Google One Tap registration policy', () => {
  /**
   * This used to assert that the file contained the string
   * `canSignUpWithGoogle`. When `useSocialAuth` was generalised to serve
   * Facebook as well, those helpers went away — and the test kept passing,
   * because the stale caller it was matching was itself the bug. Every auth
   * page then threw `canSignUpWithGoogle is not a function` during setup.
   *
   * So pin the contract rather than the spelling: whatever One Tap takes from
   * the composable has to be something the composable actually returns.
   */
  it('only destructures things useSocialAuth actually returns', () => {
    const destructured = source.match(/const \{([^}]*)\}\s*=\s*useSocialAuth\(\)/)

    expect(destructured).not.toBeNull()

    const requested = destructured![1]
      .split(',')
      .map(name => name.split(':')[0].trim())
      .filter(Boolean)

    expect(requested.length).toBeGreaterThan(0)
    expect(Object.keys(useSocialAuth())).toEqual(expect.arrayContaining(requested))
  })

  /**
   * One Tap is Google's own widget. Now that the composable answers for several
   * providers, "a provider is available" is no longer the same question as
   * "Google is available" — a deployment with only Facebook configured must not
   * render a Google prompt.
   */
  it('asks specifically about Google, not about social sign-in in general', () => {
    expect(source).toMatch(/includes\(['"]google['"]\)/)
  })

  it('treats only a non-empty string as an invite token', () => {
    expect(source).toMatch(
      /typeof route\.query\.invite_token === 'string' && route\.query\.invite_token\.length > 0/,
    )
  })

  /**
   * Signing in must not depend on whether registration is open: an existing
   * account has to stay reachable on an instance that has since closed
   * sign-ups. The two contexts therefore resolve from different lists.
   */
  it('keeps sign-in independent from whether registration is open', () => {
    expect(source).toContain("providersFor('login')")
    expect(source).toContain("providersFor('register', hasInvite)")
    expect(source).toMatch(/context === 'signup'\s*\?\s*googleSignUp\.value\s*:\s*googleSignIn\.value/)
  })

  /**
   * The prompt is Google's widget, so a deployment that configured only
   * Facebook must not get one. Under the old Google-only composable this was
   * true by construction; now it is a property that has to hold.
   */
  it('is inert on a deployment that has configured only Facebook', () => {
    Object.keys(flags).forEach(key => delete flags[key])
    Object.assign(flags, {
      self_hosted: false,
      'services.google.auth': false,
      'services.facebook.auth': true,
    })

    const { providersFor } = useSocialAuth()

    expect(providersFor('login').value).toEqual(['facebook'])
    expect(providersFor('login').value).not.toContain('google')
    expect(providersFor('register', ref(true)).value).not.toContain('google')
  })

  it('offers the prompt once Google itself is configured', () => {
    Object.keys(flags).forEach(key => delete flags[key])
    Object.assign(flags, {
      self_hosted: false,
      'services.google.auth': true,
      'services.facebook.auth': false,
    })

    expect(useSocialAuth().providersFor('login').value).toContain('google')
  })

  /**
   * Sign-in must not depend on registration being open, and an invite is its
   * own permission — the two properties the `signup` branch above rides on.
   */
  it('keeps the Google prompt reachable on an instance that closed sign-ups', () => {
    Object.keys(flags).forEach(key => delete flags[key])
    Object.assign(flags, {
      self_hosted: true,
      allow_public_registration: false,
      'services.google.auth': true,
    })

    const { providersFor } = useSocialAuth()
    const invited = ref(false)

    expect(providersFor('login').value).toContain('google')
    expect(providersFor('register', invited).value).toEqual([])
    invited.value = true
    expect(providersFor('register', invited).value).toContain('google')
  })
})
