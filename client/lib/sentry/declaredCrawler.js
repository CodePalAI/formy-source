/**
 * Declared-crawler detection for the chunk-recovery report.
 *
 * `chunk_recovery: 'exhausted'` exists to tell us about a person looking at a
 * page that still will not load after a reload. Crawlers reach that state for
 * reasons of their own: a renderer fetches subresources from a private cache
 * that can be older than the HTML it is rendering, and some refuse fetches
 * outright. They filed almost all of FORMY-PHP-34 and -35 (Googlebot 231 of the
 * 296 events Sentry still held), and Meta's crawler was every "Chrome 145"
 * report, including both on /register. A chunk a crawler could not fetch is
 * not a bug to page us about, but it did cost indexing: Google indexes the
 * rendered page, so reacting to it the way we react for a person (reload, error
 * page) is what put "Page with redirect" and noindex on good URLs. The client
 * now keeps the server-rendered page for crawlers instead; see
 * lib/browser/automated-client.js.
 *
 * Matched only on tokens crawlers publish in their own user agent. Bare `bot`
 * is deliberately not one of them: the Cubot phone brand puts `CUBOT` in
 * ordinary Android user agents.
 */
const DECLARED_CRAWLER = new RegExp(
  [
    'googlebot',
    'adsbot-google',
    'mediapartners-google',
    'google-inspectiontool',
    'storebot-google',
    'googleother',
    'bingbot',
    'bingpreview',
    'applebot',
    // meta-externalagent and meta-externalads
    'meta-externala',
    'meta-externalfetcher',
    'facebookexternalhit',
    'yandex\\w*bot',
    'baiduspider',
    'duckduckbot',
    'petalbot',
    'gptbot',
    'oai-searchbot',
    'perplexitybot',
    'claudebot',
    'amazonbot',
    'bytespider',
    'ccbot',
    'ahrefsbot',
    'semrushbot',
  ].join('|'),
  'i',
)

export function isDeclaredCrawler(userAgent) {
  return typeof userAgent === 'string' && DECLARED_CRAWLER.test(userAgent)
}
