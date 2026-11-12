import { describe, expect, it } from 'vitest'
import { CREDENTIAL_PATH_PREFIXES, isCredentialPath } from '../../lib/privacy/credential-routes.js'
import { publicFormUrlCarriesAnswers, scrubCredentialUrlString, scrubCredentialUrls } from '../../lib/privacy/scrub-credential-urls.js'

describe('credential route detection', () => {
  it('recognizes the protected evidence copy page', () => {
    expect(isCredentialPath('/evidence/copies/copy-token')).toBe(true)
    expect(isCredentialPath('https://formy.co/evidence/copies/copy-token?x=1')).toBe(true)
    expect(isCredentialPath('/evidence/copies')).toBe(false)
  })

  it('matches regardless of case, as the router does', () => {
    expect(isCredentialPath('/Evidence/Copies/copy-token')).toBe(true)
    expect(isCredentialPath('/SIGNING/sign-token')).toBe(true)
    expect(isCredentialPath('/Signing-instructions')).toBe(false)
  })

  it('treats a signed email link as a credential page', () => {
    expect(isCredentialPath('/email/unsubscribe?email=a%40b.co&category=lifecycle&signature=abc')).toBe(true)
    expect(isCredentialPath('https://formy.co/settings/notifications?email=a%40b.co&signature=abc#topics')).toBe(true)
    expect(isCredentialPath('/settings/notifications')).toBe(false)
    expect(isCredentialPath('/pricing?plan=lite&note=signature')).toBe(false)
  })
})

describe('credential URL scrubber', () => {
  it.each(CREDENTIAL_PATH_PREFIXES)('redacts browser and API path tokens for %s', (prefix) => {
    const browser = `${prefix}live-secret/next`
    const api = `/api${prefix}live-secret/next`

    expect(scrubCredentialUrlString(browser)).toBe(`${prefix}[redacted]/next`)
    expect(scrubCredentialUrlString(api)).toBe(`/api${prefix}[redacted]/next`)
  })

  it('redacts credential paths inside full URLs and descriptions', () => {
    const value = 'GET https://formy.co/api/evidence/copies/copy-secret/package failed'

    expect(scrubCredentialUrlString(value)).toBe('GET https://formy.co/api/evidence/copies/[redacted]/package failed')
  })

  it('redacts configured query credentials wherever the url appears', () => {
    const value = 'https://formy.co/search?q=ok&token=secret&signature=private-signature#frag'

    expect(scrubCredentialUrlString(value))
      .toContain('q=ok')
      .not.toContain('secret')
      .not.toContain('private-signature')
  })

  it('walks nested event data without mutating the original', () => {
    const original = {
      request: { url: 'https://formy.co/evidence/copies/copy-secret' },
      breadcrumbs: [{ data: { url: '/api/signing/sign-secret/submit' } }],
      spans: ['POST /password/reset/reset-secret'],
    }

    const scrubbed = scrubCredentialUrls(original)

    expect(JSON.stringify(scrubbed)).not.toContain('copy-secret')
    expect(JSON.stringify(scrubbed)).not.toContain('sign-secret')
    expect(JSON.stringify(scrubbed)).not.toContain('reset-secret')
    expect(JSON.stringify(original)).toContain('copy-secret')
  })

  it('keeps class instances intact instead of flattening them', () => {
    const when = new Date('2026-09-23T10:00:00Z')
    const error = new Error('boom')
    const scrubbed = scrubCredentialUrls({ data: { when, error, url: '/signing/sign-secret' } })

    expect(scrubbed.data.when).toBe(when)
    expect(scrubbed.data.error).toBe(error)
    expect(scrubbed.data.url).toBe('/signing/[redacted]')
  })

  it('leaves unrelated paths alone', () => {
    expect(scrubCredentialUrlString('https://formy.co/templates/contact?tokenless=true'))
      .toBe('https://formy.co/templates/contact?tokenless=true')
    expect(scrubCredentialUrlString('https://formy.co/forms/contact/show/submissions?page=2'))
      .toBe('https://formy.co/forms/contact/show/submissions?page=2')
  })

  it('tells a public form link that carries answers from one that only carries a campaign', () => {
    expect(publicFormUrlCarriesAnswers('https://formy.co/forms/lease?name=%D7%93%D7%A0%D7%94')).toBe(true)
    expect(publicFormUrlCarriesAnswers('https://formy.co/forms/lease?invite=inv-token&utm_source=sms')).toBe(true)
    expect(publicFormUrlCarriesAnswers('https://formy.co/forms/lease?utm_source=whatsapp&ref=bulk')).toBe(false)
    expect(publicFormUrlCarriesAnswers('https://formy.co/forms/lease')).toBe(false)
    expect(publicFormUrlCarriesAnswers('https://formy.co/forms/lease/show/submissions?page=2')).toBe(false)
  })

  it('treats an emailed "continue later" link as one that carries answers, and keeps its key out', () => {
    const token = 'Ab3d'.repeat(10)
    expect(publicFormUrlCarriesAnswers(`https://formy.co/forms/lease#resume=${token}`)).toBe(true)
    expect(publicFormUrlCarriesAnswers(`/forms/lease?utm_source=email#resume=${token}`)).toBe(true)
    expect(publicFormUrlCarriesAnswers('https://formy.co/forms/lease#fields')).toBe(false)

    expect(scrubCredentialUrlString(`https://formy.co/forms/lease?utm_source=email#resume=${token}`))
      .toBe('https://formy.co/forms/lease?utm_source=email#resume=[redacted]')
    expect(scrubCredentialUrlString(`next=https%3A%2F%2Fformy.co%2Fforms%2Flease%23resume%3D${token}`))
      .toBe('next=https%3A%2F%2Fformy.co%2Fforms%2Flease%23resume%3D[redacted]')
    // The navigation breadcrumb the form page's own clean-up leaves behind.
    const breadcrumb = scrubCredentialUrls({ category: 'navigation', data: { from: `/forms/lease#resume=${token}`, to: '/forms/lease' } })
    expect(JSON.stringify(breadcrumb)).not.toContain(token)
    expect(breadcrumb.data.from).toBe('/forms/lease#resume=[redacted]')
  })

  it('keeps answers carried by a public form link out of the report', () => {
    const value = 'https://formy.co/forms/lease-renewal?utm_source=whatsapp&invite=inv-secret'
      + '&3f2a9c1e-0b7d-4e55-9c1a-2b3c4d5e6f70=%D7%93%D7%A0%D7%94&phone=0501234567&ref=bulk#fields'

    const scrubbed = scrubCredentialUrlString(value)
    expect(scrubbed).toBe('https://formy.co/forms/lease-renewal?utm_source=whatsapp&invite=[redacted]'
      + '&3f2a9c1e-0b7d-4e55-9c1a-2b3c4d5e6f70=[redacted]&phone=[redacted]&ref=bulk#fields')
    expect(scrubCredentialUrls({ request: { url: '/forms/lease-renewal?submission_id=edit-secret' } }).request.url)
      .toBe('/forms/lease-renewal?submission_id=[redacted]')
  })
})
