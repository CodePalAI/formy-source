import { describe, expect, it } from 'vitest'
import {
  IN_APP_BROWSER_BOOT_SCRIPT,
  detectInAppBrowser,
  externalBrowserHref,
  orderProvidersFor,
} from '../../lib/auth/in-app-browser.js'
import { suggestEmailCorrection } from '../../lib/auth/email-typo.js'
import { formatPhoneInput, phoneForDisplay, phoneForSubmission, phoneFormatState } from '../../lib/auth/phone.js'
import { STAGE_FALLBACK, sampleValueFor, stageFromTemplate } from '../../lib/auth/stage-demo.js'

const UA = {
  safari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  chromeIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/128.0.6613.98 Mobile/15E148 Safari/604.1',
  chromeAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.6613.127 Mobile Safari/537.36',
  facebookIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/470.0.0.43.109;FBBV/612345678;FBDV/iPhone14,5;FBMD/iPhone;FBSN/iOS;FBSV/17.5;FBSS/3;FBID/phone;FBLC/he_IL;FBOP/5]',
  facebookAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/128.0.6613.127 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/479.0.0.47.109;]',
  instagram: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.3.25.97 (iPhone14,5; iOS 17_5; he_IL; he; scale=3.00; 1170x2532; 593473342)',
  tiktok: 'Mozilla/5.0 (Linux; Android 13; SM-A536B; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0 Mobile Safari/537.36 trill_340302 BytedanceWebview/d8a21c6',
  desktop: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
}

describe('in-app browser detection', () => {
  it.each([
    ['safari', UA.safari],
    ['chrome on iOS', UA.chromeIos],
    ['chrome on Android', UA.chromeAndroid],
    ['desktop', UA.desktop],
  ])('leaves a real browser alone: %s', (_name, ua) => {
    expect(detectInAppBrowser(ua)).toMatchObject({ embedded: false, family: null })
  })

  it.each([
    [UA.facebookIos, 'facebook', 'ios'],
    [UA.facebookAndroid, 'facebook', 'android'],
    [UA.instagram, 'instagram', 'ios'],
  ])('recognises Meta\'s apps: %s', (ua, app, platform) => {
    expect(detectInAppBrowser(ua)).toEqual({ embedded: true, family: 'meta', app, platform })
  })

  it('recognises other app webviews', () => {
    expect(detectInAppBrowser(UA.tiktok)).toMatchObject({ embedded: true, family: 'other', app: 'tiktok', platform: 'android' })
  })

  it('agrees with the pre-paint boot script, which reuses the same patterns', () => {
    const run = (ua: string) => {
      const attributes: Record<string, string> = {}
      const document = { documentElement: { setAttribute: (key: string, value: string) => { attributes[key] = value } } }
      new Function('navigator', 'document', IN_APP_BROWSER_BOOT_SCRIPT)({ userAgent: ua }, document)
      return attributes['data-iab'] ?? null
    }

    for (const ua of Object.values(UA)) {
      expect(run(ua)).toBe(detectInAppBrowser(ua).family)
    }
  })

  it('puts Google last in a webview and leads with Facebook inside Meta\'s apps', () => {
    const providers = ['google', 'apple', 'facebook']

    expect(orderProvidersFor(providers, { family: null })).toEqual(providers)
    expect(orderProvidersFor(providers, { family: 'meta' })).toEqual(['facebook', 'apple', 'google'])
    expect(orderProvidersFor(providers, { family: 'other' })).toEqual(['apple', 'facebook', 'google'])
    expect(orderProvidersFor(['google', 'facebook'], { family: 'other' })).toEqual(['facebook', 'google'])
  })

  it('hands Android an intent link to the default browser and keeps the page and its query', () => {
    const href = externalBrowserHref('https://formy.co.il/register?template=rental&ref=fb_ad#x', 'android')

    expect(href).toBe('intent://formy.co.il/register?template=rental&ref=fb_ad#x#Intent;scheme=https;action=android.intent.action.VIEW;S.browser_fallback_url=https%3A%2F%2Fformy.co.il%2Fregister%3Ftemplate%3Drental%26ref%3Dfb_ad%23x;end')
    expect(externalBrowserHref('https://formy.co.il/register', 'ios')).toBeNull()
    expect(externalBrowserHref('javascript:alert(1)', 'android')).toBeNull()
  })
})

describe('email typo suggestions', () => {
  it.each([
    ['noa@gmial.com', 'noa@gmail.com'],
    ['noa@gamil.com', 'noa@gmail.com'],
    ['noa@gmail.con', 'noa@gmail.com'],
    ['noa@gmail.co.il', 'noa@gmail.com'],
    ['noa@gmailcom', 'noa@gmail.com'],
    ['dana@wala.co.il', 'dana@walla.co.il'],
    ['dana@walla.co.li', 'dana@walla.co.il'],
    ['dana@hotmial.com', 'dana@hotmail.com'],
    ['dana@outlok.com', 'dana@outlook.com'],
    ['dana@yaho.com', 'dana@yahoo.com'],
    ['dana@icloud.co', 'dana@icloud.com'],
    ['dana@012.net', 'dana@012.net.il'],
    ['dana@bezeqint.co.il', 'dana@bezeqint.net'],
    ['dana@netvison.net.il', 'dana@netvision.net.il'],
  ])('offers %s as %s', (typed, expected) => {
    expect(suggestEmailCorrection(typed)).toBe(expected)
  })

  it.each([
    'noa@gmail.com',
    'dana@walla.com',
    'dana@walla.co.il',
    'dana@hotmail.co.il',
    'dana@013.net.il',
    'office@aviram-studio.co.il',
    'me@me.com',
    'x7k2pqab9d@privaterelay.appleid.com',
    'not-an-email',
    '',
  ])('leaves %s alone', (typed) => {
    expect(suggestEmailCorrection(typed)).toBeNull()
  })
})

describe('phone helpers', () => {
  it('formats an Israeli mobile as it is typed', () => {
    expect(formatPhoneInput('0547182290')).toBe('054-718-2290')
    expect(formatPhoneInput('054')).toBe('054')
  })

  it('reads 00 as an international prefix', () => {
    expect(formatPhoneInput('00972547182290')).toBe('+972 54 718 2290')
    expect(phoneForSubmission('00972547182290')).toBe('+972547182290')
  })

  it('submits E.164 when the number parses, otherwise exactly what was typed', () => {
    expect(phoneForSubmission('054-718-2290')).toBe('+972547182290')
    expect(phoneForSubmission('+44 7911 123456')).toBe('+447911123456')
    expect(phoneForSubmission('  ')).toBeNull()
    expect(phoneForSubmission('abc')).toBe('abc')
  })

  it('checks the shape only', () => {
    expect(phoneFormatState('')).toBe('empty')
    expect(phoneFormatState('054-718-2290')).toBe('valid')
    expect(phoneFormatState('+44 7911 123456')).toBe('valid')
    expect(phoneFormatState('12345')).toBe('invalid')
    expect(phoneFormatState('054-71x')).toBe('invalid')
  })

  it('shows a stored Israeli number the way people dial it', () => {
    expect(phoneForDisplay('+972547182290')).toBe('054-718-2290')
    expect(phoneForDisplay('+447911123456')).toBe('+44 7911 123456')
  })
})

describe('stage demo', () => {
  it('falls back to the public rental agreement', () => {
    expect(STAGE_FALLBACK.title).toBe('הסכם שכירות')
    expect(STAGE_FALLBACK.fields).toHaveLength(3)
    expect(STAGE_FALLBACK.signature).toBe('חתימת השוכר')
  })

  it.each([
    [{ type: 'text', name: 'מספר זהות' }],
    [{ type: 'text', name: 'מספר כרטיס אשראי' }],
    [{ type: 'date', name: 'תאריך' }],
    [{ type: 'files', name: 'מסמכים' }],
  ])('never fakes a sensitive or stale value: %o', (field) => {
    expect(sampleValueFor(field)).toBeNull()
  })

  it('needs a Hebrew template with at least two believable fields', () => {
    expect(stageFromTemplate({ name: 'Price Quote', structure: { title: 'Price Quote', properties: [{ type: 'text', name: 'Customer Name' }] } })).toBeNull()
    expect(stageFromTemplate({ name: 'יומן', structure: { properties: [{ type: 'date', name: 'תאריך' }] } })).toBeNull()
  })

  it('skips hidden fields and says "sent" when the template has no signature', () => {
    const stage = stageFromTemplate({
      name: 'תבנית יומן עבודה',
      structure: {
        title: 'טופס יומן עבודה',
        submit_button_text: 'Submit',
        properties: [
          { type: 'text', name: 'שם העובד', hidden: true },
          { type: 'text', name: 'שם הלקוח' },
          { type: 'phone_number', name: 'טלפון' },
        ],
      },
    })

    expect(stage).toEqual({
      title: 'טופס יומן עבודה',
      fields: [
        { label: 'שם הלקוח', value: 'נועה אבירם', ltr: false },
        { label: 'טלפון', value: '050-123-4567', ltr: true },
      ],
      signature: null,
      submitLabel: 'שליחה',
    })
  })
})
