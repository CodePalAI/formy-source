import * as Sentry from "@sentry/nuxt";
import { isLocalHostname } from "./lib/sentry/localEnvironment";
import { isInjectedInAppBrowserEvent } from "./lib/sentry/injectedBrowserBridge";
import { isReplayRecorderEvent } from "./lib/sentry/replayRecorder";
import { isBrowserExtensionEvent } from "./lib/sentry/browserExtension";
import { isExclusivelyThirdPartyEvent } from "./lib/sentry/thirdPartyCode";
import { withoutIpAddress } from "./lib/sentry/noIpAddress";
import { isDeclaredCrawler } from "./lib/sentry/declaredCrawler";
import { resolveRuntimeDsn } from "./lib/sentry/dsn";
import { MAX_BREADCRUMBS, trimBreadcrumb } from "./lib/sentry/breadcrumbBudget";
import { isExpectedClientError, isIntentionalDenial } from "./lib/sentry/httpStatus";
import { makeOfflineSafeTransport } from "./lib/sentry/offlineTransport";
import { trimOversizedEvent, MAX_BROWSER_EVENT_BYTES } from "./lib/sentry/eventSize";
import { withAppStartContext } from "./lib/sentry/appStartContext";
import { publicFormUrlCarriesAnswers, scrubCredentialUrls } from "./lib/privacy/scrub-credential-urls";
import { isCredentialPath } from "./lib/privacy/credential-routes";
import { isMcpRequest, mcpTelemetryBlocked } from "./lib/mcp/privacy.js";
import { plannedMaintenance } from "./lib/api-maintenance.js";
import { billingUpdating } from "./lib/billing-updating.js";
import { pathIsIndexableMarketingRoute } from "./lib/seo/indexability-contract.js";

const config = useRuntimeConfig();

// The DSN must arrive as a runtime task variable
// (NUXT_PUBLIC_SENTRY_DSN_PUBLIC): runtimeConfig.js resolves its baked-in
// fallback at build time behind a NUXT_PUBLIC_ENV gate the prod image does not
// satisfy, so the built bundle carries an empty DSN. `resolveRuntimeDsn` turns
// the resulting silent no-op into a loud console error. See lib/sentry/dsn.js.
const dsn = resolveRuntimeDsn(config.public.SENTRY_DSN_PUBLIC, config.public.env, {
  scope: 'sentry/browser',
});

// Associate every event with the deploy commit. `appVersion` is APP_VERSION
// (the git SHA, set by deploy-prod.yml); guarding the dev/unknown sentinels
// keeps non-production builds from collapsing into one bogus "dev" release.
// This powers regression detection, "resolved in next release", and per-deploy
// error-rate diffs. The backend tags the same SHA into the shared Sentry
// project, so a release groups both halves of a commit together.
const appVersion = config.public.appVersion;
const release =
  appVersion && !['dev', 'unknown', 'local', ''].includes(appVersion)
    ? appVersion
    : undefined;

// FE→API distributed tracing: only attach `sentry-trace`/`baggage` headers to
// our own origins so a browser fetch span connects to the Laravel transaction
// it triggers (one end-to-end trace in the shared Sentry project). In prod the
// API is same-origin (`/api` on the app domain), which the SDK already
// propagates to by default — listing the origins explicitly documents the
// intent, survives a future split of the API onto its own subdomain, and keeps
// trace headers off third-party requests (PostHog, etc.). `localhost` + the
// relative-URL regex preserve same-origin/dev behaviour. Guarded so non-prod
// builds (empty origins) fall back to the SDK default instead of an empty
// string, which would match every URL and leak headers cross-origin.
const traceOrigins = [config.public.appUrl, config.public.apiBase].filter(Boolean);

// Sample rates are env-driven (see client/runtimeConfig.js) so ingestion and
// cost can be tuned per environment without a code change:
//   - traces: share of page loads/navigations captured as performance spans
//   - session replay: share of all sessions recorded
//   - error replay: share of sessions recorded *when an error happens*
const tracesSampleRate = Number(config.public.SENTRY_TRACES_SAMPLE_RATE ?? 0);
const replaysSessionSampleRate = Number(config.public.SENTRY_REPLAY_SAMPLE_RATE ?? 0);
const replaysOnErrorSampleRate = Number(config.public.SENTRY_ERROR_REPLAY_SAMPLE_RATE ?? 0);

// Session Replay ships its own rrweb-based DOM recorder — the single heaviest
// piece of the browser SDK — and `replayIntegration()` is a *static* reference,
// so listing it unconditionally welds that recorder into the shared Nuxt entry
// chunk that every page must download and parse before it can render. With
// both replay sample rates at 0 (the default, and what every non-production
// environment runs) it then records nothing at all: pure first-load cost for
// zero observability. Registering it only when a rate is actually non-zero
// lets the bundler drop the recorder from builds that would never use it,
// while a deploy that sets NUXT_PUBLIC_SENTRY_REPLAY_SAMPLE_RATE or
// NUXT_PUBLIC_SENTRY_ERROR_REPLAY_SAMPLE_RATE keeps identical behaviour.
// Error/performance reporting is untouched either way.
const firstPartyReplay = config.public.journey?.enabled !== false && config.public.journey?.replay === true;
// A replay's DOM snapshots and page metadata carry the page URL and link
// targets, and `beforeAddRecordingEvent` never sees them (it only receives the
// SDK's custom events). Pages whose URL holds a bearer token therefore get no
// recorder at all, and neither does a public form opened from a link that
// carries answers in its query, or the key to a saved draft in its fragment
// (an emailed "continue later" link). The whole URL is read: a signed email link
// keeps its credential in the query. Deciding once per document is enough:
// credential routes never share a document with other pages
// (plugins/00.credential-route-isolation).
const documentUrl = typeof window !== 'undefined' ? (window.location?.href || window.location?.pathname || '') : '';
const credentialDocument = isCredentialPath(documentUrl) || publicFormUrlCarriesAnswers(documentUrl);
const replayEnabled = !firstPartyReplay && !credentialDocument && (replaysSessionSampleRate > 0 || replaysOnErrorSampleRate > 0);
// The recorder snapshots the whole page as it starts and then serializes every
// DOM change, and with error replays sampled at 1.0 it runs for every visitor.
// On the public pages people land on from search (the blog, the templates, the
// tools), Lighthouse's mobile runs in November 2026 found 170-400 ms less main
// thread work per load without it, on pages that have no product state to
// replay. A document that opens on an indexable marketing route therefore
// starts without it and adds it on the first page of the app the visitor
// reaches (the editor, the dashboard, a form). Errors are reported from every
// page either way. See docs/seo/decision-log/2026-11-04-page-experience.md.
const marketingLanding = pathIsIndexableMarketingRoute(typeof window !== 'undefined' ? (window.location?.pathname || '') : '');
const replayAtLoad = replayEnabled && !marketingLanding;

const makeReplayIntegration = () => Sentry.replayIntegration({
  beforeAddRecordingEvent: (event) => scrubCredentialUrls(event),
});

Sentry.init({
  dsn,
  enabled: !mcpTelemetryBlocked(),
  defaultIntegrations: mcpTelemetryBlocked() ? false : undefined,

  // The deploy that produced this event (git SHA) — see `release` above.
  release,

  // See `traceOrigins` above. Omitted entirely off-prod to keep the SDK default.
  ...(traceOrigins.length
    ? { tracePropagationTargets: ['localhost', /^\//, ...traceOrigins] }
    : {}),

  // Tag every event with the deploy environment ("production" / "local" / …)
  // so we can separate real user issues from local noise in the Sentry UI.
  environment: config.public.env,

  // Performance tracing + Session Replay. These let us explore the full user
  // journey (navigations, fetches, clicks) that led to an error, not just the
  // stack trace. Replay masks all text and media by default, which is required
  // for a forms product that handles respondent PII.
  integrations: [
    ...(!mcpTelemetryBlocked() ? [Sentry.browserTracingIntegration()] : []),
    ...(replayAtLoad && !mcpTelemetryBlocked() ? [makeReplayIntegration()] : []),
  ],

  tracesSampleRate,
  replaysSessionSampleRate,
  replaysOnErrorSampleRate,

  // Setting this option to true will print useful information to the console while you're setting up Sentry.
  debug: false,

  // Ensure that source maps are properly handled
  attachStacktrace: true,

  // Payload size is a *delivery* concern, not just a cost one. The browser
  // transport only sets `keepalive` while the in-flight body stays under
  // 60,000 bytes; without it, an event sent as the user navigates away is
  // cancelled and lost as a `network_error` client-discard. See
  // lib/sentry/breadcrumbBudget.js for the measurements behind these numbers.
  maxBreadcrumbs: MAX_BREADCRUMBS,
  // Breadcrumbs only leave the browser inside an event or a replay recording;
  // `beforeSend`, `beforeSendTransaction` and `beforeAddRecordingEvent` scrub
  // credential URLs there.
  beforeBreadcrumb(breadcrumb) {
    if (mcpTelemetryBlocked() || isMcpRequest(breadcrumb.data?.url)) return null
    return trimBreadcrumb(breadcrumb)
  },

  // The 9.x transport only releases that in-flight budget when a request
  // *succeeds*, so one cancelled envelope disables `keepalive` permanently and
  // every later event on the page is cancelled too. With error-replay sampling
  // at 1.0 each error travels beside a >60 KB replay segment, which is what
  // made a single failure enough. This is upstream's own 10.x fix, backported.
  // Remove it when the SDK is upgraded. See lib/sentry/keepaliveTransport.js.
  //
  // Wrapped in the offline transport so an envelope that still fails is stored
  // in IndexedDB and resent on a later page load instead of being dropped. The
  // keepalive fix narrows the window in which a send is cancelled; it cannot
  // help an event raised while the tunnel is briefly unreachable (a deploy
  // rolls the Nuxt containers that serve `/_e`) or one cancelled mid-flight by
  // a navigation. Those are exactly the `network_error` client-discards that
  // still dominate the outcome report. See lib/sentry/offlineTransport.js.
  transport: makeOfflineSafeTransport,

  // Route envelopes through our own origin instead of `ingest.us.sentry.io`,
  // which is on every mainstream ad/tracker blocklist. The keepalive fix above
  // addressed cancellation; it could not help an event whose request never
  // leaves the browser. In the seven days before this was added the browser
  // delivered 32 errors and lost 1,222 to `network_error`, and lost every one
  // of 537 sessions, while server-side reporting was unaffected — the signature
  // of a blocked origin rather than a payload problem.
  //
  // The path must stay outside the prefixes the ALB forwards to Laravel
  // (`/api/*` and friends, see infra/terraform/alb.tf) or the browser cannot
  // reach it at all, and bland enough that no filter list matches it. See
  // server/routes/_e.post.js. Keep the two in step, and note the tunnel only
  // carries the browser — Nitro talks to Sentry directly and needs none of this.
  tunnel: '/_e',

  beforeSend (event, hint) {
    if (mcpTelemetryBlocked() || isMcpRequest(event.request?.url)) return null
    // Never let a developer machine raise issues in the production project.
    // The DSN gate in runtimeConfig.js is bypassed by an explicit
    // SENTRY_DSN_PUBLIC and by local production-mode previews, both of which
    // filed real issues from `localhost:3421`. A genuine visitor is never on a
    // loopback / `.local` host, so this can't suppress production reporting.
    if (typeof window !== 'undefined' && isLocalHostname(window.location?.hostname)) {
      return null
    }

    // Before anything else, so every event returned below carries no bearer
    // token from a signing, reset or evidence-copy URL.
    event = scrubCredentialUrls(event)

    // An app-start or module-load error gets the webdriver tag, the failing
    // module and its fetch, and the build the HTML came from, before any filter
    // below sees it. It only adds data. See lib/sentry/appStartContext.js.
    event = withAppStartContext(event, { config, runningModule: import.meta.url })

    if (event.exception?.values?.length) {
      const errorValue = event.exception.values[0]?.value || '';
      // Chained exceptions (e.g. Nuxt wrapping a browser error via showError)
      // can carry the meaningful message on a later value, so scan them all.
      const allValues = event.exception.values
        .map((v) => v?.value || '')
        .join(' | ');

      // An expired token is handled by the token-expiry flow and a 422 is
      // field validation the user already sees inline; neither is a defect.
      //
      // Matched on the actual HTTP status from the thrown FetchError, never on
      // the message text: ofetch puts the request URL in that message, so the
      // old `value.includes('422')` test also silenced genuine 500s on any URL
      // containing those digits. See lib/sentry/httpStatus.js.
      //
      // A required field the *client* never sent is no longer covered by this
      // drop — the API reports that case itself, with the route and the field
      // names attached. See Handler::reportClientContractViolation().
      if (isExpectedClientError(hint?.originalException)) {
        return null
      }

      // A route guard turning a visitor away is the authorization layer doing
      // its job. It reached Sentry as `Error: Forbidden` with the guard in the
      // stack, which reads like a crash in the guard itself. Only denials the
      // app flagged deliberately are dropped — see EXPECTED_DENIAL.
      if (isIntentionalDenial(hint?.originalException)) {
        return null
      }

      // Formy's planned maintenance: during a full writer drain the load
      // balancer answers the API with 503 `maintenance` (lib/api-maintenance.js).
      // Whoever met it was told Formy is being updated; a caller that let the
      // rejection escape has not found a defect.
      if (plannedMaintenance(hint?.originalException)) {
        return null
      }

      // Likewise a re-seal's entitlement write freeze: the API refused a
      // billing or entitlement write with 503 `billing_updating`, changing
      // nothing, and whoever met it was told billing is being updated
      // (lib/billing-updating.js). The fetch breadcrumb still records it.
      if (billingUpdating(hint?.originalException)) {
        return null
      }

      // Filter out chunk loading errors. These are transient stale-deploy
      // failures: a user on an old HTML document requests a JS chunk or build
      // manifest that a newer deploy already replaced. Not actionable — the
      // user recovers on reload. Each browser phrases it differently:
      //   - Chrome/Edge: "Failed to fetch dynamically imported module"
      //   - Safari/iOS:  "Importing a module script failed"
      //   - Firefox:     "error loading dynamically imported module"
      if (
        allValues.includes('Failed to fetch dynamically imported module') ||
        allValues.includes('Importing a module script failed') ||
        allValues.includes('error loading dynamically imported module') ||
        allValues.includes('Loading chunk') ||
        allValues.includes('Failed to load resource') ||
        allValues.includes('Error fetching app manifest')
      ) {
        // ...unless a reload has already been spent on this path and the chunk
        // failed anyway. That is not a stale deploy, it is a chunk that is
        // genuinely not being served, and it leaves someone looking at a form
        // that will not load. Dropping every chunk error unconditionally meant
        // the only failure worth knowing about was the one we never heard.
        // A crawler gets here without anyone waiting on the page; see
        // lib/sentry/declaredCrawler.js.
        if (
          typeof window !== 'undefined' &&
          (window as Record<string, unknown>).__formyChunkRecoveryFailed &&
          !isDeclaredCrawler(globalThis.navigator?.userAgent)
        ) {
          event.tags = { ...event.tags, chunk_recovery: 'exhausted' }
          event.level = 'error'
          // One page load that could not recover is one failure: the rest of its burst is dropped.
          ;(window as Record<string, unknown>).__formyChunkRecoveryFailed = false
          return trimOversizedEvent(event, MAX_BROWSER_EVENT_BYTES)
        }

        return null
      }

      // Filter generic network-layer fetch failures. These are client-side
      // connectivity errors (offline, flaky mobile network, request aborted on
      // navigation, DNS/CORS) where the request never reached us — they carry no
      // app stack trace and aren't actionable on our side. Genuine API failures
      // surface as a FetchError with an HTTP status, not these bare network
      // messages. Browser phrasings:
      //   - Chrome:      "Failed to fetch"
      //   - Safari/iOS:  "Load failed" (also how Safari surfaces a failed
      //                  dynamic chunk import after a stale deploy)
      //   - Firefox:     "NetworkError when attempting to fetch resource"
      //   - iOS:         "The network connection was lost"
      if (
        allValues.includes('Failed to fetch') ||
        allValues.includes('Load failed') ||
        allValues.includes('NetworkError when attempting to fetch') ||
        allValues.includes('The network connection was lost') ||
        allValues.includes('The Internet connection appears to be offline')
      ) {
        return null
      }

      // Drop synthetic "Non-Error promise rejection" noise. This is Sentry's
      // wrapper for `Promise.reject(<non-Error value>)` captured by the global
      // onunhandledrejection handler. Our own code always rejects with Error
      // objects (H3Error via createError, FetchError via $fetch), so these
      // bare-value rejections come from injected third-party scripts and
      // browser extensions. They carry no stack trace and are not actionable.
      if (errorValue.startsWith('Non-Error promise rejection captured with value:')) {
        return null
      }

      // Meta's in-app browsers (Instagram, Facebook) inject a one-line native
      // bridge into our document. When the native side is missing or freed the
      // error surfaces through window.onerror inside our page, so Sentry
      // attributes the injected script to a Formy route. No Formy source frame
      // is involved. See lib/sentry/injectedBrowserBridge.js.
      if (isInjectedInAppBrowserEvent(event)) {
        return null
      }

      // Drop errors thrown from inside Session Replay's recorder. These
      // originate in the SDK's own instrumentation — most often the recorder
      // choking on a cross-origin iframe injected by a third-party widget —
      // not in app logic, so they aren't actionable on our side and shouldn't
      // be attributed as app errors. Replay keeps working for other sessions;
      // this only suppresses the recorder's own internal exceptions.
      //
      // Matched structurally, by the package the throw originated in, never by
      // message: `SecurityError` is also the shape of a real crash class we
      // fixed in the storage helpers. See lib/sentry/replayRecorder.js.
      if (isReplayRecorderEvent(event)) {
        return null
      }

      // Drop errors raised inside a browser extension's injected content
      // script. These run in our JavaScript context, so the browser reports
      // them through our `window.onerror` and Sentry attributes them to a
      // Formy route — `Failed to connect to MetaMask`, raised by MetaMask's
      // own inpage.js on a blog post, is the worked example. No Formy frame is
      // involved and the visitor sees nothing.
      //
      // Matched structurally, on the URL scheme of the frame the throw
      // originated in, never on the message: the message comes from whichever
      // extension the visitor installed. See lib/sentry/browserExtension.js.
      if (isBrowserExtensionEvent(event)) {
        return null
      }

      // Report only errors Formy's own code took part in. A WebView host or
      // other third party that evaluates its own script into our document
      // reports through our window.onerror too, and Sentry files it against a
      // Formy route with every frame `<anonymous>` or foreign. FORMY-PHP-2J,
      // WPS Office's injected script throwing from a timer, is the worked
      // example. Any frame from the page, the asset CDN, the app or API URL,
      // or a `/_nuxt/` chunk keeps the event. See lib/sentry/thirdPartyCode.js.
      if (isExclusivelyThirdPartyEvent(event, {
        ownOrigins: [
          typeof window !== 'undefined' ? (window.location?.origin || window.location?.href) : undefined,
          config.app?.cdnURL,
          config.public.appUrl,
          config.public.apiBase,
        ],
      })) {
        return null
      }
    }

    // Last thing before the event leaves: keep it under the budget that decides
    // whether the browser will *deliver* it at all. In the browser the binding
    // limit is not Sentry's 1 MiB cap but the fetch `keepalive` budget the
    // transport gates on (60,000 bytes) — over that, an event sent while the
    // page is unloading is cancelled and recorded as a `network_error`, which
    // was losing ~99% of browser errors. Trimming to the smaller budget also
    // keeps us under the 1 MiB cap for free. Must stay last — everything above
    // can add to the event. See lib/sentry/eventSize.js.
    return trimOversizedEvent(event, MAX_BROWSER_EVENT_BYTES)
  },

  beforeSendTransaction (event) {
    return mcpTelemetryBlocked() ? null : scrubCredentialUrls(event)
  }
});

// A replay's own event, which lists the URLs it visited, bypasses
// `beforeSend`; event processors still run on it.
//
// Every event, replay or not, also leaves with no IP address. Without that,
// Sentry records the tunnel's address, our own NAT gateway, as every visitor's
// IP. Visitors with no account are counted by a random per-visit id instead
// (plugins/sentry-user.client.js). See lib/sentry/noIpAddress.js.
Sentry.addEventProcessor((event) => withoutIpAddress(event.type === 'replay_event' ? scrubCredentialUrls(event) : event));

// See `marketingLanding` above. A navigation the credential-route isolation
// turns into a full document load arrives here as a failure, and a public form
// opened with answers in its query is skipped like a document opened on one.
if (replayEnabled && marketingLanding && typeof useRouter === 'function') {
  const stopWatching = useRouter()?.afterEach((to, _from, failure) => {
    if (failure || pathIsIndexableMarketingRoute(to.path)) return
    if (isCredentialPath(to.fullPath) || publicFormUrlCarriesAnswers(to.fullPath) || mcpTelemetryBlocked()) return
    stopWatching?.()
    Sentry.addIntegration(makeReplayIntegration())
  })
}
