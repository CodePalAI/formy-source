import * as Sentry from "@sentry/nuxt";
import { isLocalSentryEvent } from "./lib/sentry/localEnvironment";
import { resolveRuntimeDsn } from "./lib/sentry/dsn";
import { trimOversizedEvent } from "./lib/sentry/eventSize";
import { stripEdgeSecret } from "./lib/sentry/edgeSecret";
import { scrubCredentialUrls, scrubPublicFormRequestQuery } from "./lib/privacy/scrub-credential-urls";

const config = useRuntimeConfig();

// Same runtime-DSN requirement as the browser config; a missing DSN here logs
// to the ECS `client` CloudWatch stream instead of failing silently.
const dsn = resolveRuntimeDsn(config.public.SENTRY_DSN_PUBLIC, config.public.env, {
  scope: 'sentry/nitro',
});

// Tag SSR/Nitro events with the deploy commit (APP_VERSION = git SHA), in
// lockstep with the browser config, so client + SSR + backend events all share
// one release per commit. Guard the dev/unknown sentinels.
const appVersion = config.public.appVersion;
const release =
  appVersion && !['dev', 'unknown', 'local', ''].includes(appVersion)
    ? appVersion
    : undefined;

// SSR→API distributed tracing. Nitro's server-side `$fetch` calls into Laravel
// (private Cloud Map hostname in prod, public API base as a fallback) should
// continue the SSR transaction rather than start an orphan one, so a slow or
// failing server-rendered page can be followed straight into the Laravel
// transaction that caused it. Mirrors the browser config's `traceOrigins`.
// Guarded so non-prod builds (empty list) keep the SDK default instead of an
// empty string, which matches every URL and would leak trace headers to
// third-party hosts.
const traceOrigins = [
  config.public.appUrl,
  config.public.apiBase,
  config.privateApiBase,
].filter(Boolean);

// The browser config's scrub, applied to what Nitro sends: no bearer token from
// a credential URL, and no answer from a public form's query. A prefill or
// bulk-send link puts answers there, and so did a submit pressed before
// hydration. Server events also carry that query apart from the URL, which
// scrubPublicFormRequestQuery covers. Breadcrumbs only leave inside an event.
const scrubServerEvent = <T>(event: T): T => scrubPublicFormRequestQuery(scrubCredentialUrls(event));

Sentry.init({
  dsn,

  // See `traceOrigins` above. Omitted entirely off-prod to keep the SDK default.
  ...(traceOrigins.length
    ? { tracePropagationTargets: ['localhost', /^\//, ...traceOrigins] }
    : {}),

  // The deploy that produced this event (git SHA) — see `release` above.
  release,

  // Keep SSR/Nitro errors separable from client and backend events.
  environment: config.public.env,

  // Capture server-side render + Nitro route handlers as performance spans.
  // Same env-driven knob as the browser so both halves stay in lockstep.
  tracesSampleRate: Number(config.public.SENTRY_TRACES_SAMPLE_RATE ?? 0),

  // Always attach a stack trace so SSR errors are explorable.
  attachStacktrace: true,

  // Setting this option to true will print useful information to the console while you're setting up Sentry.
  debug: false,

  beforeSend (event) {
    // A locally-run Nitro build (`node .output/server/index.mjs`) reports with
    // the production DSN whenever NUXT_PUBLIC_ENV=production or an explicit
    // SENTRY_DSN_PUBLIC is present. Those runs filed production issues for a
    // missing local chunk and an unset local PDF signing key. Deployed
    // instances answer on the app domain and report an EC2 hostname, so
    // dropping loopback / `.local` origins cannot hide a real SSR error.
    if (isLocalSentryEvent(event)) {
      return null
    }

    // See lib/sentry/edgeSecret.js.
    stripEdgeSecret(event)

    // See `scrubServerEvent` above.
    event = scrubServerEvent(event)

    // Sentry rejects an event over 1 MiB outright. SSR events are the more
    // likely half to breach it, since an SSR error carries the request that
    // caused it — a form submission body included. See lib/sentry/eventSize.js.
    return trimOversizedEvent(event)
  },

  // Transactions carry the request headers and URL too. See
  // lib/sentry/edgeSecret.js and `scrubServerEvent` above.
  beforeSendTransaction (event) {
    return scrubServerEvent(stripEdgeSecret(event))
  },
});
