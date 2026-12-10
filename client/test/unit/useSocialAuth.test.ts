import { beforeEach, describe, expect, it } from 'vitest'
import { computed, ref, unref } from 'vue'

const flags = ref<Record<string, unknown>>({})

function getFlag(path: string, fallback: unknown) {
  const value = path.split('.').reduce<unknown>((current, key) => {
    if (!current || typeof current !== 'object') return undefined
    return (current as Record<string, unknown>)[key]
  }, flags.value)

  return value ?? fallback
}

;(globalThis as any).computed = computed
;(globalThis as any).unref = unref
;(globalThis as any).useFeatureFlagRef = (path: string, fallback: unknown) => (
  computed(() => getFlag(path, fallback))
)

const { useSocialAuth, SOCIAL_AUTH_PROVIDERS } = await import('../../composables/useSocialAuth.js')

describe('social auth availability', () => {
  beforeEach(() => {
    flags.value = {}
  })

  it('offers every provider the deployment has credentials for', () => {
    flags.value = {
      self_hosted: true,
      allow_public_registration: true,
      services: { google: { auth: true }, facebook: { auth: true } },
    }

    expect(useSocialAuth().providersFor('login').value).toEqual(['google', 'facebook'])
  })

  it('offers only the providers that are configured', () => {
    flags.value = {
      self_hosted: true,
      allow_public_registration: true,
      services: { google: { auth: false }, facebook: { auth: true } },
    }

    expect(useSocialAuth().providersFor('login').value).toEqual(['facebook'])
  })

  it('keeps sign-in available on a self-hosted deployment when a provider is configured', () => {
    flags.value = {
      self_hosted: true,
      allow_public_registration: false,
      services: { google: { auth: true }, facebook: { auth: true } },
    }

    expect(useSocialAuth().providersFor('login').value).toEqual(['google', 'facebook'])
  })

  it('allows public sign-up on the hosted Formy deployment shape', () => {
    flags.value = {
      self_hosted: true,
      allow_public_registration: true,
      services: { google: { auth: true }, facebook: { auth: true } },
    }

    expect(useSocialAuth().providersFor('register').value).toEqual(['google', 'facebook'])
  })

  it('blocks uninvited sign-up on a closed self-hosted deployment', () => {
    flags.value = {
      self_hosted: true,
      allow_public_registration: false,
      services: { google: { auth: true }, facebook: { auth: true } },
    }

    expect(useSocialAuth().providersFor('register').value).toEqual([])
  })

  it('allows an invited sign-up on a closed self-hosted deployment', () => {
    flags.value = {
      self_hosted: true,
      allow_public_registration: false,
      services: { google: { auth: true }, facebook: { auth: true } },
    }
    const hasInvite = ref(false)
    const allowed = useSocialAuth().providersFor('register', hasInvite)

    expect(allowed.value).toEqual([])
    hasInvite.value = true
    expect(allowed.value).toEqual(['google', 'facebook'])
  })

  /**
   * The asymmetry a production outage was made of: closing registration must
   * not lock out the people who already joined.
   */
  it('keeps sign-in open on an instance that has closed sign-ups', () => {
    flags.value = {
      self_hosted: true,
      allow_public_registration: false,
      services: { facebook: { auth: true } },
    }
    const socialAuth = useSocialAuth()

    expect(socialAuth.providersFor('login').value).toEqual(['facebook'])
    expect(socialAuth.providersFor('register').value).toEqual([])
  })

  it('keeps every entry point hidden when no credentials are present', () => {
    flags.value = {
      self_hosted: false,
      allow_public_registration: true,
      services: { google: { auth: false }, facebook: { auth: false } },
    }
    const socialAuth = useSocialAuth()

    expect(socialAuth.providersFor('login').value).toEqual([])
    expect(socialAuth.providersFor('register', ref(true)).value).toEqual([])
  })

  it('reacts when feature flags are refreshed without remounting', () => {
    flags.value = {
      self_hosted: true,
      allow_public_registration: false,
      services: { google: { auth: false }, facebook: { auth: false } },
    }
    const available = useSocialAuth().providersFor('login')

    expect(available.value).toEqual([])
    flags.value = {
      self_hosted: true,
      allow_public_registration: false,
      services: { google: { auth: true }, facebook: { auth: true } },
    }
    expect(available.value).toEqual(['google', 'facebook'])
  })

  it('offers the providers in a stable order', () => {
    flags.value = {
      self_hosted: false,
      services: { google: { auth: true }, facebook: { auth: true } },
    }

    expect(useSocialAuth().providersFor('login').value).toEqual(['google', 'facebook'])
  })

  it('reads each provider from the feature flag the API publishes', () => {
    expect(SOCIAL_AUTH_PROVIDERS.map((provider: { flag: string }) => provider.flag)).toEqual([
      'services.google.auth',
      'services.apple.auth',
      'services.facebook.auth',
    ])
  })

  it('offers Apple between Google and Facebook once its credentials are published', () => {
    flags.value = {
      self_hosted: false,
      services: { google: { auth: true }, apple: { auth: true }, facebook: { auth: true } },
    }

    expect(useSocialAuth().providersFor('register').value).toEqual(['google', 'apple', 'facebook'])
  })

  it('keeps Apple dark until the API says it is configured', () => {
    flags.value = {
      self_hosted: false,
      services: { google: { auth: true }, apple: { auth: false }, facebook: { auth: true } },
    }

    expect(useSocialAuth().providersFor('login').value).toEqual(['google', 'facebook'])
  })
})

/**
 * Nuxt Icon builds its client bundle by scanning `.vue` and `.json` files for
 * icon names (see `icon.clientBundle.scan` in nuxt.config.ts). A name held in a
 * `.js` module is therefore never found, and the glyph has to be fetched from
 * `/_nuxt_icon` after paint — on the login page, which is the one place that
 * cannot afford it.
 *
 * That is not hypothetical: moving the provider registry out of the old
 * GoogleAuthButton.vue silently dropped `devicon:google` from the bundle. This
 * pins the marks to a file the scanner actually reads.
 */
describe('brand marks stay bundle-scannable', () => {
  // The vendors' own artwork: Google's G and Apple's logo file live in the
  // `opnform` custom collection (client/public/icons), and so does Facebook's
  // "f", Simple Icons' mark copied there.
  const MARKS: Record<string, string> = {
    google: 'i-opnform-google-g',
    apple: 'i-opnform-apple-logo',
    facebook: 'i-opnform-simple-icons-facebook',
  }

  it('spells each provider mark out as a literal inside the component', async () => {
    const { readFileSync } = await import('node:fs')
    const { fileURLToPath } = await import('node:url')

    const source = readFileSync(
      fileURLToPath(new URL('../../components/pages/auth/components/SocialAuthButtons.vue', import.meta.url)),
      'utf8',
    )

    for (const provider of SOCIAL_AUTH_PROVIDERS as Array<{ name: string }>) {
      expect(MARKS[provider.name], provider.name).toBeDefined()
      expect(source).toContain(`name="${MARKS[provider.name]}"`)
    }
  })

  it('ships the custom artwork the marks point at', async () => {
    const { existsSync } = await import('node:fs')
    const { fileURLToPath } = await import('node:url')

    for (const file of ['google-g.svg', 'apple-logo.svg']) {
      expect(existsSync(fileURLToPath(new URL(`../../public/icons/${file}`, import.meta.url))), file).toBe(true)
    }
  })
})
