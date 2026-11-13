import { readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import consentLabels from '../../data/forms/sms-consent-labels.json'
import keywordMap from '../../data/seo/keyword-map.json'
import { SMS_MAX_MESSAGE_LENGTH, SMS_MAX_RECIPIENTS } from '../../lib/integrations/sms.js'
import { INDEXABLE_STATIC_MARKETING_PATHS } from '../../lib/seo/indexability-contract.js'

// /features/sms-notifications states numbers the product enforces in several
// places: the PHP integration, the client helper, the signing config and the
// deploy workflow. The page keeps its own copies (it must not import
// lib/integrations/sms.js, which pulls libphonenumber into a marketing page),
// so this file pins each copy to its source. If one of these fails, the
// product changed: re-verify the page, its claims ledger
// (docs/seo/briefs/features/sms-notifications.md) and
// docs/competitive/positioning-and-claims.md §3 before editing the number.

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')

const page = read('pages/features/sms-notifications.vue')
const smsSettingsPhp = read('../api/app/Service/Integrations/Sms/SmsIntegrationSettings.php')
const messagingConfig = read('../api/config/messaging.php')
const signingConfig = read('../api/config/signing.php')
const signatureConfig = read('../api/config/signature.php')
const deployWorkflow = read('../.github/workflows/deploy-prod.yml')
const hebrewApiMessages = read('../api/resources/lang/he/messages.php')
const apiConsentLabels = JSON.parse(read('../api/resources/data/forms/sms-consent-labels.json'))

const pageConstant = (name: string) => {
  const match = page.match(new RegExp(`const ${name} = ([^\\n]+)`))
  expect(match, `${name} is declared on the page`).not.toBeNull()
  return match![1].trim()
}

describe('/features/sms-notifications states what the product enforces', () => {
  it('keeps the recipient and length limits equal to the integration', () => {
    expect(Number(pageConstant('SMS_MAX_RECIPIENTS'))).toBe(SMS_MAX_RECIPIENTS)
    expect(Number(pageConstant('SMS_MAX_MESSAGE_LENGTH'))).toBe(SMS_MAX_MESSAGE_LENGTH)
    expect(smsSettingsPhp).toContain(`MAX_RECIPIENTS = ${SMS_MAX_RECIPIENTS};`)
    expect(smsSettingsPhp).toContain(`MAX_MESSAGE_LENGTH = ${SMS_MAX_MESSAGE_LENGTH};`)
  })

  it('quotes the approved consent wording exactly', () => {
    const quoted = pageConstant('consentLabel').replace(/^'|'$/g, '')
    expect(quoted).toBe(consentLabels.he)
    expect(quoted).toBe(apiConsentLabels.he)
  })

  it('names the sender production deploys with', () => {
    const sender = pageConstant('smsSender').replace(/^'|'$/g, '')
    expect(deployWorkflow).toContain(`vars.MICROPAY_SMS_FROM || '${sender}'`)
    expect(read('components/open/integrations/SmsIntegration.vue')).toContain(`>${sender}</bdi>`)
  })

  it('keeps the hourly ceiling, reminder cadence and code lifetime at their configured defaults', () => {
    expect(messagingConfig).toMatch(new RegExp(`'FORMY_MESSAGING_MAX_PER_WORKSPACE_PER_HOUR',\\s*${pageConstant('hourlyCap')}\\s*\\)`))
    expect(signingConfig).toContain(`env('FORMY_SIGNING_REMINDER_AFTER_HOURS', ${pageConstant('reminderAfterHours')})`)
    expect(signingConfig).toContain(`env('FORMY_SIGNING_REMINDER_MAX', ${pageConstant('reminderMax')})`)
    // "הקוד תקף ל-10 דקות" and a 6-digit sample code.
    expect(signatureConfig).toContain("env('FORMY_SIGNATURE_OTP_TTL_SECONDS', 600)")
    expect(signatureConfig).toContain("env('FORMY_SIGNATURE_OTP_LENGTH', 6)")
    expect(page).toContain('123456 הוא קוד האימות שלך. הקוד תקף ל-10 דקות.')
    expect(hebrewApiMessages).toContain("'identity_code' => ':code הוא קוד האימות שלך. הקוד תקף ל-:minutes דקות.'")
  })

  it('shows the signing-request SMS in the wording the product sends', () => {
    expect(hebrewApiMessages).toContain(`'invitation_sign' => 'שלום :name, :sender מבקש/ת את חתימתך על ":document". לחתימה: :url'`)
    expect(page).toContain('שלום דנה, יוסי לוי מבקש/ת את חתימתך על "חוזה שכירות". לחתימה: [קישור אישי]')
  })

  it('reads the plan credits from the live plan matrix', () => {
    expect(page).toContain('usePlanMatrix()')
    expect(page).toMatch(/messagingCredits/)
    expect(page).toMatch(/features\?\.phone_delivery/)
  })
})

describe('/features/sms-notifications says what Formy does not do', () => {
  it('rules out WhatsApp, scheduled reminders and marketing use', () => {
    expect(page).toContain("title: 'לא וואטסאפ'")
    expect(page).toContain("title: 'לא תזכורות מתוזמנות'")
    expect(page).toContain("title: 'לא דיוור ולא שיווק'")
  })

  it('states the recorded-permission condition for SMS in signing rounds', () => {
    expect(page).toContain('SMS בסבב יוצא רק למספר שיש לו הרשאה')
  })

  it('never sells the one-time code as identity verification', () => {
    expect(page).not.toMatch(/אימות זהות|מאמת את זהות(?!ו)/)
    expect(page).toContain('לא מאמת את זהותו')
  })
})

describe('/features/sms-notifications is registered and reachable', () => {
  it('is in the sitemap contract and the HTML sitemap', () => {
    expect(INDEXABLE_STATIC_MARKETING_PATHS).toContain('/features/sms-notifications')
    expect(read('pages/sitemap.vue')).toContain("'/features/sms-notifications': 'התראות SMS לטפסים'")
  })

  it('owns its keyword-map cluster, with live keywords only', () => {
    const cluster = keywordMap.clusters.find((entry) => entry.id === 'sms-notifications')
    expect(cluster?.primaryTarget).toBe('/features/sms-notifications')
    expect(cluster?.keywords.length).toBeGreaterThan(0)
    for (const keyword of cluster!.keywords) {
      expect(keyword.target).toBe('/features/sms-notifications')
      expect(keyword.status).toBe('live')
    }
  })

  it('is linked from at least three other feature pages', () => {
    const linking = readdirSync(resolve(clientRoot, 'pages/features'))
      .filter((file) => file.endsWith('.vue') && file !== 'sms-notifications.vue' && file !== 'index.vue')
      .filter((file) => /to(?::\s*|=)["']\/features\/sms-notifications["']/.test(read(`pages/features/${file}`)))
    expect(linking.length).toBeGreaterThanOrEqual(3)
  })

  it('shows a real capture as the hero, in both formats, at its declared size', () => {
    for (const name of [
      'sms-settings-respondent-he-900',
      'sms-settings-fixed-he-900',
      'sms-catalog-card-he-900',
      'sms-events-not-sent-he-900',
      'sms-consent-public-mobile-he-585',
    ]) {
      for (const ext of ['jpg', 'webp']) {
        const bytes = readFileSync(resolve(clientRoot, `public/img/product/${name}.${ext}`))
        expect(bytes.length, `${name}.${ext}`).toBeGreaterThan(5_000)
        expect(bytes.length, `${name}.${ext}`).toBeLessThan(200_000)
        expect(page, name).toContain(`/img/product/${name}.${ext}`)
      }
    }
    expect(page).toContain("const heroImageWidth = 900")
    expect(page).toContain("const heroImageHeight = 1120")
    // Modern formats ahead of the JPEG, and the JSON-LD names the URL the <img> loads.
    expect(page).toMatch(/<CaptureSources\s+:jpg="heroImage"\s+:webp="heroImageWebp"\s+sizes="[^"]+"\s*\/>\s+<img\s+:src="publicAssetUrl\(heroImage\)"/)
    expect(page).toContain('url: absoluteAsset(heroImage),')
  })

  it('mirrors the visible steps and FAQ in its structured data', () => {
    expect(page.match(/'@type': 'HowTo'/g)).toHaveLength(1)
    expect(page.match(/'@type': 'FAQPage'/g)).toHaveLength(1)
    expect(page.match(/'@type': 'WebPage'/g)).toHaveLength(1)
    expect(page).toContain('step: fixedSetupSteps.map(')
    expect(page).toContain('mainEntity: faqItems.value.map(')
    expect(page).toContain("author: authorPersonJsonLd(author, seoOrigin.value, { image: 'avatar' })")
    expect(page).not.toMatch(/speakable|aggregateRating/)
  })
})
