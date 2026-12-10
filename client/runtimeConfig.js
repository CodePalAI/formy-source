import { SOCIAL_PROFILE_URLS } from './data/social-profiles.js'
import { GA4_MEASUREMENT_ID } from './lib/analytics/ga4.js'

function parseNumber(value, defaultValue = 0) {
  const parsedValue = parseFloat(value)
  return isNaN(parsedValue) ? defaultValue : parsedValue
}

function resolveAppVersion() {
  return process.env.APP_VERSION || process.env.NUXT_APP_VERSION || 'dev'
}

function resolveSourceCodeUrl() {
  if (process.env.NUXT_PUBLIC_SOURCE_CODE_URL) {
    return process.env.NUXT_PUBLIC_SOURCE_CODE_URL
  }

  const sourceRepoUrl = (process.env.NUXT_PUBLIC_SOURCE_REPO_URL || 'https://github.com/CodePalAI/formy').replace(/\/+$/, '')
  const appVersion = resolveAppVersion()

  if (appVersion && !['dev', 'unknown'].includes(appVersion)) {
    return `${sourceRepoUrl}/archive/${appVersion}.tar.gz`
  }

  return sourceRepoUrl
}

const APP_ENV = process.env.NUXT_PUBLIC_ENV || 'local'

// The baked-in DSN points at the production Sentry project. Only fall back to it
// in production: defaulting everywhere made local dev raise production issues and
// skew production p95. Off-prod, set SENTRY_DSN_PUBLIC to opt in deliberately.
//
// IMPORTANT: this resolver runs at BUILD time, and neither
// docker/Dockerfile.client nor deploy-prod.yml sets NUXT_PUBLIC_ENV — so the
// production image bakes `null` here and the fallback below never applies to a
// deployed environment. Production gets its DSN at RUNTIME from
// NUXT_PUBLIC_SENTRY_DSN_PUBLIC (infra/terraform/service_client.tf), which Nitro
// maps onto `public.SENTRY_DSN_PUBLIC`. That indirection was previously
// undocumented and unset, so the live site served `SENTRY_DSN_PUBLIC:""` next to
// `env:"production"` and the entire frontend reported nothing.
// scripts/check-sentry-wiring.sh now fails CI if that injection is dropped.
const PRODUCTION_SENTRY_DSN = 'https://936e796b4eea3db5d81145676a6694b8@o4504850980732928.ingest.us.sentry.io/4511443775193088'

function resolveSentryDsn() {
  if (process.env.SENTRY_DSN_PUBLIC) {
    return process.env.SENTRY_DSN_PUBLIC
  }

  return APP_ENV === 'production' ? PRODUCTION_SENTRY_DSN : null
}

export default {
  // Keys within public, will be also exposed to the client-side
  public: {
    gtm: {
      // NUXT_PUBLIC_GTM_ID supports Nuxt runtime overrides; the legacy
      // NUXT_PUBLIC_GTM_CODE override is still supported at build time.
      id: process.env.NUXT_PUBLIC_GTM_ID || process.env.NUXT_PUBLIC_GTM_CODE || 'GTM-MDCVFD5G',
      // Loaded conditionally by `plugins/gtm.client.js` (skips iframes and
      // public respondent form pages), so the module itself is disabled at
      // SSR/boot and the plugin calls `gtm.enable(true)` when appropriate.
      enabled: false,
      // The consent-aware plugin emits sanitized page views. Router sync
      // would duplicate them and expose full private URLs to the data layer.
      enableRouterSync: false,
    },
    googleAnalytics: {
      id: process.env.NUXT_PUBLIC_GOOGLE_ANALYTICS_ID || GA4_MEASUREMENT_ID,
    },
    googleAds: {
      id: process.env.NUXT_PUBLIC_GOOGLE_ADS_ID || null,
    },
    metaPixel: {
      id: process.env.NUXT_PUBLIC_META_PIXEL_ID || '2480682755698088',
    },
    audit: {
      // Client-side feed for the admin audit log (plugins/audit-tracker.client.js).
      // Defaults on because page views — especially guest ones — exist nowhere
      // else in the system; set NUXT_PUBLIC_AUDIT_TRACKING=false to silence it
      // without a redeploy of the API.
      tracking: process.env.NUXT_PUBLIC_AUDIT_TRACKING !== 'false',
    },
    journey: {
      enabled: process.env.NUXT_PUBLIC_JOURNEY_ENABLED !== 'false',
      // Replay is opt-in only after the deployment's privacy/performance checks.
      replay: process.env.NUXT_PUBLIC_JOURNEY_REPLAY === 'true',
    },
    apiBase: process.env.NUXT_PUBLIC_API_BASE || '',
    mcp: {
      enabled: process.env.NUXT_PUBLIC_MCP_ENABLED === 'true',
      approvalsEnabled: process.env.NUXT_PUBLIC_MCP_APPROVALS_ENABLED === 'true',
      resource: process.env.NUXT_PUBLIC_MCP_RESOURCE || '',
      issuer: process.env.NUXT_PUBLIC_MCP_ISSUER || '',
    },
    appUrl: process.env.NUXT_PUBLIC_APP_URL || '',
    env: APP_ENV,
    hCaptchaSiteKey: process.env.NUXT_PUBLIC_H_CAPTCHA_SITE_KEY || null,
    reCaptchaSiteKey: process.env.NUXT_PUBLIC_RE_CAPTCHA_SITE_KEY || null,
    amplitudeCode: process.env.NUXT_PUBLIC_AMPLITUDE_CODE || null,
    crispWebsiteId: process.env.NUXT_PUBLIC_CRISP_WEBSITE_ID || null,
    // Tidio chat widget disabled by default; set NUXT_PUBLIC_TIDIO_PUBLIC_KEY to re-enable.
    tidioPublicKey: process.env.NUXT_PUBLIC_TIDIO_PUBLIC_KEY || null,
    rootRedirectUrl: process.env.NUXT_PUBLIC_ROOT_REDIRECT_URL || null,
    defaultLocale: process.env.NUXT_PUBLIC_DEFAULT_LOCALE || 'he',
    defaultDirection: process.env.NUXT_PUBLIC_DEFAULT_DIR || 'rtl',
    richTextEngine: process.env.NUXT_PUBLIC_RICH_TEXT_ENGINE || 'quill',
    // Document Studio's one-panel change flow; only an explicit "false" brings
    // back the request's own page (infra/README.md, FORMY_STUDIO_INLINE_RUN).
    studio: {
      inlineRun: process.env.NUXT_PUBLIC_STUDIO_INLINE_RUN !== 'false',
    },
    authProvider: process.env.NUXT_PUBLIC_AUTH_PROVIDER || 'auth',
    localActorMode: process.env.NUXT_PUBLIC_LOCAL_ACTOR_MODE || 'false',
    mvpMode: process.env.NUXT_PUBLIC_MVP_MODE || 'false',
    dashboardFullMode: process.env.NUXT_PUBLIC_DASHBOARD_FULL_MODE || 'true',
    appName: process.env.NUXT_PUBLIC_APP_NAME || 'Formy',
    appVersion: resolveAppVersion(),
    sourceCodeUrl: resolveSourceCodeUrl(),

    // Shared SEO defaults consumed by useOpnSeoMeta and page-level JSON-LD.
    seo: {
      defaultLocale: process.env.NUXT_PUBLIC_SEO_LOCALE || 'he_IL',
      defaultOgImage: process.env.NUXT_PUBLIC_SEO_OG_IMAGE || '/img/social-preview.jpg',
      ogImageWidth: parseNumber(process.env.NUXT_PUBLIC_SEO_OG_IMAGE_WIDTH, 1200),
      ogImageHeight: parseNumber(process.env.NUXT_PUBLIC_SEO_OG_IMAGE_HEIGHT, 630),
      twitterSite: process.env.NUXT_PUBLIC_SEO_TWITTER_SITE || null,
      twitterCreator: process.env.NUXT_PUBLIC_SEO_TWITTER_CREATOR || null,
      organizationLogo: process.env.NUXT_PUBLIC_SEO_ORG_LOGO || '/img/logo.png',
      // Authoritative external profiles of the Formy brand, fed into the
      // Organization `sameAs` (entity disambiguation / brand defense). Defaults
      // to `data/social-profiles.js` — the same list the site footer renders, so
      // the crawlable links and the structured-data claim always agree. Override
      // with a comma-separated list per environment.
      organizationSameAs:
        process.env.NUXT_PUBLIC_SEO_ORG_SAME_AS || SOCIAL_PROFILE_URLS.join(','),
      // Bing Webmaster Tools `msvalidate.01` token, rendered on the homepage by
      // app.vue. Set at runtime (ECS task env), so verifying needs no code
      // change. Importing the site from Google Search Console needs no token.
      bingSiteVerification: process.env.NUXT_PUBLIC_SEO_BING_SITE_VERIFICATION || null,
    },

    // Where template tutorial videos, posters and covers load from
    // (lib/templates/template-media.js). Unset or empty means the media bucket
    // behind the asset CDN, whose URL lives in templateMediaBase rather than
    // here: Nuxt writes the public config into every page, and Googlebot
    // crawled the bare https://assets.formy.co.il/media/templates/ it found
    // there, which Search Console then reported as "Blocked due to access
    // forbidden (403)". The build stores this null as '' (Nitro's
    // provideFallbackValues). NUXT_PUBLIC_TEMPLATE_MEDIA_BASE_URL=public serves
    // the files from client/public/video/templates instead, for a local
    // preview; an absolute URL is the base itself.
    templateMedia: {
      baseUrl: process.env.NUXT_PUBLIC_TEMPLATE_MEDIA_BASE_URL || null,
    },

    featureBaseOrganization: process.env.NUXT_PUBLIC_FEATURE_BASE_ORGANISATION || null,

    // Config within public will be also exposed to the client
    SENTRY_DSN_PUBLIC: resolveSentryDsn(),
    // Sentry sampling knobs (read by sentry.client.config.ts / sentry.server.config.ts).
    // Defaults keep meaningful visibility on in any environment that loads the
    // Sentry module, and stay tunable per-environment via env without a code change:
    //   - traces 0.1        → 10% of page loads/navigations captured for performance
    //   - replay 0.02       → 2% of all sessions recorded (background coverage; kept
    //                         low because continuous session replay burns quota fast)
    //   - error replay 1.0  → always record a replay when an error occurs (the
    //                         high-value, low-cost signal — every error is explorable).
    SENTRY_TRACES_SAMPLE_RATE: parseNumber(process.env.SENTRY_TRACES_SAMPLE_RATE, 0.1),
    SENTRY_REPLAY_SAMPLE_RATE: parseNumber(process.env.SENTRY_REPLAY_SAMPLE_RATE, 0.02),
    SENTRY_ERROR_REPLAY_SAMPLE_RATE: parseNumber(process.env.SENTRY_ERROR_REPLAY_SAMPLE_RATE, 1),

    clarityProjectId: process.env.NUXT_PUBLIC_CLARITY_PROJECT_ID || null,

    // PostHog product analytics. Loaded client-side by
    // `components/vendor/PostHog.vue` only when a project key is present, so the
    // SDK stays out of the bundle's hot path on environments (and public form
    // pages) that have no key configured. Defaults target PostHog US Cloud;
    // override the host with NUXT_PUBLIC_POSTHOG_HOST for EU Cloud or a
    // reverse-proxy. The `posthogKey` key name is deliberate so Nuxt's runtime
    // override maps NUXT_PUBLIC_POSTHOG_KEY -> public.posthogKey (set as ECS
    // task env in production, no rebuild required).
    posthogKey: process.env.NUXT_PUBLIC_POSTHOG_KEY || null,
    posthogHost: process.env.NUXT_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com',
  },

  /**
   * Used to authenticate that the requests are coming from the server - not from a client.
   */
  apiSecret: process.env.NUXT_API_SECRET || '',
  privateApiBase: process.env.NUXT_PRIVATE_API_BASE || null,
  // Server-only IndexNow key, served at /<key>.txt by
  // server/middleware/indexnow-key.js. Empty disables the key file; the
  // deploy workflow then announces nothing. Never exposed to the browser.
  indexnowKey: process.env.NUXT_INDEXNOW_KEY || '',
  // Formy: build/deploy SHA propagated to the Nitro server. Used by the
  // SSR feature-flag cache to scope its key per-deploy so that the moment
  // a new task starts it can never serve a value cached by a previous
  // image (which used to leave `allow_public_registration=false` glued to
  // SSR HTML for ~10 min after every deploy and 302'd marketing pages).
  appVersion: resolveAppVersion(),
  // Comma-separated list of domains allowed to embed the entire platform (server-only)
  allowedEmbedDomains: process.env.NUXT_ALLOWED_EMBED_DOMAINS || process.env.NUXT_PUBLIC_ALLOWED_EMBED_DOMAINS || '',
  // CSP `frame-ancestors` sources allowed to frame the CashCow settings page
  // (/cashcow/app) and nothing else. Space- or comma-separated (server-only).
  cashcowFrameAncestors: process.env.NUXT_CASHCOW_FRAME_ANCESTORS || 'https://app.cashcow.co.il https://*.cashcow.co.il',
  // Server-only HMAC secret for the Formy server-side PDF render pipeline.
  // Mirrors `pdf.signing_secret` on the Laravel side and authorises calls
  // to the internal-only `/api/__pdf/render` Nitro endpoint. MUST be set
  // (matching) on both ends in production; falls back to a value derived
  // from NUXT_API_SECRET so dev environments work without extra wiring.
  formyPdfSigningSecret: process.env.FORMY_PDF_SIGNING_SECRET
    || (process.env.NUXT_API_SECRET ? `formy-pdf:${process.env.NUXT_API_SECRET}` : ''),

}
