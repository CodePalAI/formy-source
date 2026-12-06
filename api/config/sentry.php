<?php

return [

    'dsn' => env('SENTRY_LARAVEL_DSN', env('SENTRY_DSN')),

    // Capture the deploy release so Sentry can attribute regressions to a
    // specific build and power "resolved in next release". Populated in prod by
    // SENTRY_RELEASE (= the deployed image tag / git SHA, set in
    // infra/terraform/service_common.tf). Matches the frontend release tag
    // (APP_VERSION = git SHA) into the shared Sentry project, so both halves of
    // a commit group under one release. Null in environments that don't set it.
    'release' => env('SENTRY_RELEASE') ?: null,

    // When left empty or `null` the Laravel environment will be used
    'environment' => env('SENTRY_ENVIRONMENT'),

    // Formy: which tier produced the event. All three Laravel task definitions
    // (api / queue / scheduler) run the same image with the same environment
    // block, so without this every event carried a random ECS container
    // hostname and there was no way to ask "is this failing in the web tier or
    // the worker?" in the Sentry UI. Falls back to the hostname so local and
    // self-hosted installs behave exactly as before.
    // @see infra/terraform/service_{api,queue}.tf and scheduler.tf
    'server_name' => env('SENTRY_SERVER_NAME') ?: gethostname(),

    'breadcrumbs' => [
        // Capture Laravel logs in breadcrumbs
        'logs' => true,

        // Capture SQL queries in breadcrumbs
        'sql_queries' => true,

        // Capture bindings on SQL queries logged in breadcrumbs
        //
        // Formy: OFF, and deliberately so. The SDK writes `$query->bindings`
        // into the breadcrumb verbatim (see EventHandler::handleQueryExecuted),
        // with no scrubbing. On a forms product those bindings are respondent
        // answers, e-mail addresses, phone numbers and national ID numbers — so
        // leaving this on shipped exactly the PII that `send_default_pii =>
        // false` below promises we do not send. The statement itself is still
        // captured via `sql_queries`, which is what identifies a slow or broken
        // query; the parameter values are rarely what you need and are never
        // worth the exposure. Smaller breadcrumbs also keep events inside the
        // transport's payload budget.
        //
        // Opt in per-environment (never in production) when debugging locally.
        'sql_bindings' => (bool) env('SENTRY_BREADCRUMBS_SQL_BINDINGS', false),

        // Capture queue job information in breadcrumbs
        'queue_info' => true,

        // Capture command information in breadcrumbs
        'command_info' => true,

        // Formy: the four below are SDK defaults, but this array *replaces*
        // the package's `breadcrumbs` block (mergeConfigFrom is a shallow
        // merge), so stating them keeps the intent explicit and pins it against
        // a future default flip on an SDK upgrade.
        //
        // Outbound HTTP calls — every webhook, Make.com scenario, OpenAI call,
        // Paddle request, Google Sheets write and Telegram message this product
        // makes. Without these an integration failure has no trail at all.
        'http_client_requests' => true,

        // Cache hits/writes/misses, which on this stack also covers the Redis
        // feature-flag and rate-limit paths.
        'cache' => true,

        // Every notification send (submission emails, verification, dunning).
        'notifications' => true,
    ],

    'tracing' => [
        // Trace queue jobs as their own transactions.
        //
        // Formy: upstream ships this off, which left the queue worker as the
        // one tier with no performance visibility at all — a job that failed
        // was reported (via App\Exceptions\Handler) but a job that merely took
        // 90s, hammered the database or silently retried was invisible, and a
        // job dispatched from an HTTP request could not be followed from that
        // request's trace into the worker. Every notification email, webhook,
        // integration call and PDF render in this product runs on the queue,
        // so that was the largest blind spot in the stack.
        //
        // Defaulting to `true` costs nothing where Sentry is off: with no DSN
        // the SDK no-ops, and at the 0.01 `traces_sample_rate` default only 1%
        // of jobs are sampled. Production sets both explicitly (see
        // infra/terraform/service_common.tf).
        'queue_job_transactions' => env('SENTRY_TRACE_QUEUE_ENABLED', true),

        // Capture queue jobs as spans when executed on the sync driver
        'queue_jobs' => true,

        // Capture SQL queries as spans
        'sql_queries' => true,

        // Capture bindings on SQL query spans
        //
        // Formy: OFF for the same reason as `breadcrumbs.sql_bindings` above —
        // the SDK attaches `$query->bindings` to every SQL span verbatim
        // (Tracing\EventHandler::handleQueryExecuted), which on this product
        // means respondent answers and contact details.
        //
        // This one matters more than the breadcrumb switch: it is a *separate*
        // key read from this array, it defaults to `true` when omitted, and
        // transactions are accepted in far greater volume than errors — so it
        // was the higher-throughput leak of the two. Oversized SQL data is also
        // why Sentry was rejecting some transactions outright as `too_large`.
        'sql_bindings' => (bool) env('SENTRY_TRACE_SQL_BINDINGS', false),

        // Try to find out where the SQL query originated from and add it to the query spans
        'sql_origin' => true,

        // Capture views as spans
        'views' => true,

        // Formy: as with `breadcrumbs` above, this array replaces the package's
        // `tracing` block, so every span source we depend on is stated here
        // rather than inherited implicitly.
        //
        // Outbound HTTP as spans. This is what turns "the Google Sheets
        // integration is slow" or "Paddle timed out" from a guess into a
        // measured span on the transaction that caused it.
        'http_client_requests' => true,

        // Cache reads/writes as spans (Redis-backed here).
        'cache' => true,

        // Notification sends as spans — the mail path is the most common
        // source of slow submissions.
        'notifications' => true,

        // Keep the transaction open past the HTTP response so work dispatched
        // with `->afterResponse()` still lands on the trace instead of being
        // dropped when the response is flushed.
        'continue_after_response' => true,

        // Redis command spans stay off: `queue:work` polls Redis continuously
        // and session/cache/queue all share the instance here, so enabling this
        // multiplies span volume for detail the cache spans above already give.
        // Flip SENTRY_TRACE_REDIS_COMMANDS=true for a targeted investigation.
        'redis_commands' => env('SENTRY_TRACE_REDIS_COMMANDS', false),

        // 404s stay off as transactions: public form URLs are widely shared and
        // bot-scanned, so this is mostly crawler noise. The exception handler
        // still reports genuine routing errors.
        'missing_routes' => env('SENTRY_TRACE_MISSING_ROUTES_ENABLED', false),

        // Indicates if the tracing integrations supplied by Sentry should be loaded
        'default_integrations' => true,
    ],

    // @see: https://docs.sentry.io/platforms/php/configuration/options/#send-default-pii
    'send_default_pii' => false,

    // Formy: never attach request bodies. The request integration reads the
    // body for every event *and* every sampled transaction, gated only by this
    // option (default 'medium', 10 KB) and not by `send_default_pii`. On a
    // forms product that body is the respondent's answers on every public
    // submission, and elsewhere a password or a bulk send's recipient list.
    // The url, route and exception identify the failure without it.
    // @see https://docs.sentry.io/platforms/php/configuration/options/#max_request_body_size
    'max_request_body_size' => 'never',

    'traces_sample_rate' => (float) (env('SENTRY_TRACES_SAMPLE_RATE', 0.01)),

    // Formy: profiling sample rate is relative to traces_sample_rate. Requires
    // the Excimer PHP extension to actually emit profiles (see Dockerfile.api).
    // @see https://docs.sentry.io/platforms/php/profiling/
    'profiles_sample_rate' => (float) (env('SENTRY_PROFILES_SAMPLE_RATE', 0.0)),

    // Formy: forward Laravel `Log::*` calls to Sentry Logs. Off by default so
    // we don't double-ship until the destination project quota is sized.
    // @see https://docs.sentry.io/platforms/php/logs/
    'enable_logs' => (bool) env('SENTRY_ENABLE_LOGS', false),

    'controllers_base_namespace' => env('SENTRY_CONTROLLERS_BASE_NAMESPACE', 'App\\Http\\Controllers'),

    /*
    | Formy: strip outbound-request credentials before anything ships.
    |
    | Sentry's HTTP-client integration records the request URL itself, from
    | Laravel's own events, and its `getPartialUri()` keeps the *path*. Almost
    | every outbound call here authenticates with a header, so that has always
    | been safe — GREEN-API is the exception, carrying its token as a path
    | segment. Without these hooks a live WhatsApp credential lands in Sentry on
    | every send (breadcrumb) and on sampled transactions (span), with no
    | exception needed to trigger it.
    |
    | @see \App\Service\Observability\SentryUrlScrubber
    */
    'before_breadcrumb' => [\App\Service\Observability\SentryUrlScrubber::class, 'scrubBreadcrumb'],

    'before_send' => [\App\Service\Observability\SentryUrlScrubber::class, 'scrubEvent'],

    'before_send_log' => [\App\Service\Observability\SentryUrlScrubber::class, 'scrubLog'],

    'before_send_transaction' => [\App\Service\Observability\SentryUrlScrubber::class, 'scrubTransaction'],

];
