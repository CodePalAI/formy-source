import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { isDeclaredCrawler } from '../../lib/sentry/declaredCrawler.js'

// Copied from the chunk_recovery=exhausted events in FORMY-PHP-34, -35, -7 and -9.
const crawlers = {
  googlebot:
    'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.8010.47 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  'meta-externalagent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36 (compatible; meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler))',
  'meta-externalads': 'meta-externalads/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)',
  bingbot:
    'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/136.0.0.0 Safari/537.36',
  'AdsBot-Google':
    'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.8010.36 Mobile Safari/537.36 (compatible; AdsBot-Google-Mobile; +http://www.google.com/mobile/adsbot.html)',
  applebot:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15 (Applebot/0.1; +http://www.apple.com/go/applebot)',
}

// The two real visitors from those issues, then browsers that must stay reportable.
const visitors = {
  'Chrome on Windows (the Sep 16 visitor from Google)':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0.0.0 Safari/537.36',
  'Safari on iOS 26 (the Sep 22 visitor)':
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.3 Mobile/15E148 Safari/604.1',
  'Chrome on iOS':
    'Mozilla/5.0 (iPhone; CPU iPhone OS 26_6_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/152.0.7977.0 Mobile/15E148 Safari/604.1',
  'Facebook in-app browser':
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/530.0.0.40.97;FBBV/1;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS;FBSV/18.7;FBSS/3;FBCR/;FBID/phone;FBLC/he_IL;FBOP/5]',
  'a Cubot phone':
    'Mozilla/5.0 (Linux; Android 13; CUBOT KINGKONG 9 Build/TP1A.220624.014) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36',
}

describe('declared crawler detection', () => {
  it.each(Object.entries(crawlers))('recognises %s', (_name, userAgent) => {
    expect(isDeclaredCrawler(userAgent)).toBe(true)
  })

  it.each(Object.entries(visitors))('leaves %s reportable', (_name, userAgent) => {
    expect(isDeclaredCrawler(userAgent)).toBe(false)
  })

  it('treats a missing user agent as a visitor', () => {
    expect(isDeclaredCrawler(undefined)).toBe(false)
    expect(isDeclaredCrawler('')).toBe(false)
  })

  it('is consulted only where an unrecoverable chunk failure would be reported', () => {
    const sentry = readFileSync(resolve(__dirname, '../../sentry.client.config.ts'), 'utf8')

    expect(sentry.match(/isDeclaredCrawler\(/g)).toHaveLength(1)
    expect(sentry).toMatch(
      /__formyChunkRecoveryFailed &&\s*!isDeclaredCrawler\(globalThis\.navigator\?\.userAgent\)\s*\) \{\s*event\.tags = \{ \.\.\.event\.tags, chunk_recovery: 'exhausted' \}/,
    )
  })
})
