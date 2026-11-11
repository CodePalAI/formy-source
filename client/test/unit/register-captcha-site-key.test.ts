import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

/**
 * The sign-up outage: the API held RE_CAPTCHA_SECRET_KEY and so demanded a
 * token from every registration, while this page decided whether to draw the
 * widget from NUXT_PUBLIC_RE_CAPTCHA_SITE_KEY — a separate variable on a
 * separate container that production leaves empty. No widget was ever
 * rendered, so no token could be produced, and every sign-up was rejected
 * with "complete the CAPTCHA" next to no CAPTCHA.
 *
 * The site key must therefore come from the API, which is the only place that
 * knows which secret it verifies against. Public forms get it via
 * `FormResource.captcha_site_keys`; registration has no form payload, so it
 * reads the same keys from the feature-flags endpoint it already loads before
 * authentication.
 *
 * Asserted against the source rather than a render because the meaningful
 * failure is reading the wrong config source — a mounted test would need the
 * runtime config stubbed, and stubbing is exactly what would hide it.
 */
const source = readFileSync(
  resolve(
    __dirname,
    '../../components/pages/auth/components/RegisterForm.vue'
  ),
  'utf8'
)

describe('register form captcha site key', () => {
  it('takes the site key from the API rather than the client env alone', () => {
    expect(source).toContain("useFeatureFlagRef('services.captcha_site_keys'")
    expect(source).toMatch(
      /apiCaptchaSiteKeys\.value\?\.recaptcha\s*\|\|\s*runtimeConfig\.public\.reCaptchaSiteKey/
    )
  })

  it('hands the resolved key to the captcha widget', () => {
    const tag = source.slice(
      source.indexOf('<CaptchaInput'),
      source.indexOf('/>', source.indexOf('<CaptchaInput'))
    )

    expect(tag).toContain(':site-key="reCaptchaSiteKey"')
  })

  it('keeps the client env var as a fallback for deployments that set it', () => {
    expect(source).toContain('runtimeConfig.public.reCaptchaSiteKey')
  })

  it('does not crash resetting a captcha unmounted by the post-signup redirect', () => {
    expect(source).toContain('captcha.value?.reset()')
  })
})
