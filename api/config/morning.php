<?php

/*
|--------------------------------------------------------------------------
| Morning (חשבונית ירוקה) Integration
|--------------------------------------------------------------------------
|
| Morning issues real fiscal documents. A document cannot be edited or
| deleted once it is issued, and the provider documents no request
| idempotency key, so every switch here fails closed.
|
| `enabled` is the kill switch and defaults to FALSE on purpose. It is the
| only thing standing between this writer and non-customer installs:
| PlanPolicy::resolveWorkspaceTier() returns `enterprise` for *every*
| workspace whenever pricing_enabled() is false (self-hosted without Paddle
| credentials, plus dev/test), so the `morning_integration` plan feature
| alone would resolve true there. Availability therefore requires this flag
| AND the plan feature — never the tier by itself.
|
*/

return [

    /*
    | Master kill switch. Off by default. Turning this off stops all new
    | Morning writes while leaving stored connections, form configuration and
    | issuance history readable, which is the supported rollback path.
    */
    'enabled' => (bool) env('MORNING_INTEGRATION_ENABLED', false),

    /*
    | Optional pilot allowlist of workspace ids. Empty means "every workspace
    | that passes the plan gate". Populated during the paid pilot so the
    | integration is live for the pilot customer only.
    */
    'workspace_allowlist' => array_values(array_filter(array_map(
        'intval',
        array_filter(explode(',', (string) env('MORNING_WORKSPACE_ALLOWLIST', '')), 'strlen')
    ))),

    /*
    | Fixed provider hosts. These are never user-configurable: a
    | customer-supplied host would turn the credentialed server-side client
    | into an SSRF primitive.
    |
    | Token exchange lives on a *different* host from the resource API. That
    | is not a typo: Morning's documented authentication is OAuth 2.0
    | client-credentials against their IdP (`api.morning.co` /
    | `api.sandbox.morning.dev`), while documents, clients and searches stay
    | on the `greeninvoice.co.il` v1 API. Both are taken verbatim from the
    | published spec at https://developers.morning.co (openapi 2.0.0).
    |
    | The pre-OAuth `POST /api/v1/account/token` endpoint still answers, but
    | it is absent from the spec, so it is exactly the kind of undocumented
    | path that disappears without a deprecation notice — and the thing it
    | would take down is invoicing.
    */
    'environments' => [
        'sandbox' => [
            'token_url' => 'https://api.sandbox.morning.dev/idp/v1/oauth/token',
            'base_url' => 'https://sandbox.d.greeninvoice.co.il/api/v1',
        ],
        'production' => [
            'token_url' => 'https://api.morning.co/idp/v1/oauth/token',
            'base_url' => 'https://api.greeninvoice.co.il/api/v1',
        ],
    ],

    /*
    |--------------------------------------------------------------------------
    | Connecting by approval (Morning Partners API)
    |--------------------------------------------------------------------------
    |
    | The only way a workspace connects Morning. The owner types their Morning
    | login email, Formy asks Morning (`POST /partners/users/connection`) to
    | email them an approval link, and when they approve, Morning POSTs a key
    | it just created for their business to a per-request callback URL. Nobody
    | copies a key anywhere, and a paid Morning plan from Basic up is enough.
    |
    | Morning identifies Formy with one Authorization Code per environment.
    | It is already Base64 of `id:secret`, is sent verbatim as
    | `Authorization: Basic <code>`, and is also the HMAC key Morning signs
    | every approval callback with. Treat it like any other provider secret:
    | it lives in the formy/prod/app bundle, never in git or a log line. An
    | environment without its code does not offer the flow at all.
    |
    | `customers_enabled` is the customer switch. Off, a customer opening the
    | Morning setup sees a calm "ask us to help" state, while Formy staff (and
    | the user ids in `sandbox_user_ids`) can still connect — sandbox always,
    | production once its code exists — so the flow can be proven on the live
    | site before anyone else sees it. See docs/morning-integration-runbook.md.
    */
    'partner' => [
        'auth_codes' => [
            'sandbox' => env('MORNING_PARTNER_AUTH_CODE_SANDBOX'),
            'production' => env('MORNING_PARTNER_AUTH_CODE_PRODUCTION'),
        ],

        'customers_enabled' => (bool) env('MORNING_PARTNER_CUSTOMERS_ENABLED', false),

        // User ids that may use the sandbox environment besides admins and
        // moderators. An env allowlist rather than an account feature flag on
        // purpose: the flag registry is part of the native entitlement seal.
        'sandbox_user_ids' => array_values(array_filter(array_map(
            'intval',
            array_filter(explode(',', (string) env('MORNING_PARTNER_SANDBOX_USER_IDS', '')), 'strlen')
        ))),

        // Morning's approval link lives three days; the request is kept open
        // exactly as long, plus a short grace so an approval clicked in the
        // last minute is not lost to callback latency.
        'approval_ttl_hours' => 72,
        'callback_grace_minutes' => 60,

        // Laravel answers under /api on the public host (the ALB forwards
        // /api/* and nginx strips the prefix), so the URL Morning calls back
        // is APP_URL + /api, never a route() URL, which would land on Nuxt.
        'callback_base_url' => env('MORNING_PARTNER_CALLBACK_BASE_URL')
            ?: rtrim((string) env('APP_URL', ''), '/') . '/api',
        'callback_max_bytes' => 16384,

        // Morning's daily cap on the approval requests a partner sends (3007
        // past it): 30 in production and 10 in the sandbox, per Morning's
        // partner team on 2026-10-18; a re-send counts too. Shared by every
        // customer. MorningPartnerQuota warns in Sentry at two thirds.
        'daily_quota' => [
            'sandbox' => (int) env('MORNING_PARTNER_DAILY_QUOTA_SANDBOX', 10),
            'production' => (int) env('MORNING_PARTNER_DAILY_QUOTA_PRODUCTION', 30),
        ],

        // Asking again for the same address from the same workspace within
        // this many minutes returns the request already sent instead of
        // spending another unit of the daily quota on a second, identical
        // email from Morning.
        'reask_after_minutes' => (int) env('MORNING_PARTNER_REASK_AFTER_MINUTES', 10),


        'throttle' => [
            // Each request sends a real email and spends one unit of Formy's
            // daily partner-connection quota at Morning (error 3007), which
            // is shared by every customer — so customers are bounded tightly.
            // Sending and confirming an email ownership code use the same
            // endpoint, so this leaves room for a code, a typo and a resend.
            'requests_per_hour' => (int) env('MORNING_PARTNER_REQUESTS_PER_HOUR', 10),
            'requests_per_day_per_workspace' => (int) env('MORNING_PARTNER_REQUESTS_PER_DAY', 20),
            // Staff run the scripted live test, which makes a dozen or so
            // deliberate requests in one sitting.
            'staff_requests_per_hour' => (int) env('MORNING_PARTNER_STAFF_REQUESTS_PER_HOUR', 60),
            // Polling while an approval is pending.
            'status_per_minute' => (int) env('MORNING_PARTNER_STATUS_PER_MINUTE', 120),
            'callbacks_per_minute' => (int) env('MORNING_PARTNER_CALLBACKS_PER_MINUTE', 60),
        ],

        /*
        | Proving the requester owns the Morning email before Formy asks
        | Morning for anything. Approving Morning's email is all it takes to
        | connect, and Morning does not say which Formy account asked, so an
        | address other than the requester's own verified login gets a code
        | first. Same properties as the user email-verification code.
        */
        'email_proof' => [
            'length' => 6,
            'ttl_seconds' => (int) env('MORNING_EMAIL_PROOF_TTL_SECONDS', 600),
            'max_attempts' => 5,
            'max_failures' => 20,
            'failure_window_seconds' => 86400,
            'resend_cooldown_seconds' => 30,
            // A proven address stays proven for this requester and workspace
            // for a while, so cancelling and asking again needs no new code.
            'proof_ttl_hours' => 24,
            'sends_per_hour_per_user' => 6,
            'sends_per_hour_per_workspace' => 12,
            // Per target address, across every Formy account: nobody can turn
            // this into a way to flood someone's inbox.
            'sends_per_hour_per_email' => 4,
            'sends_per_day_per_email' => 10,
        ],
    ],

    /*
    | Currency reference feed. Read-only and unauthenticated; used to render
    | the supported-currency picker and to validate a configured currency.
    */
    'currency_url' => 'https://cache.greeninvoice.co.il/currency-exchange/v1/latest?base=ILS',

    /*
    | The authenticated probe run after a successful token exchange, so a
    | stored credential is proven against the resource API and not only
    | against the IdP.
    |
    | `GET /documents/info?type=` is the right call for this: it is
    | documented, read-only, creates nothing, and answers with the business's
    | own document defaults — VAT rate, exemption, permitted VAT types and
    | the next serial number. Those are the facts an admin needs in order to
    | believe a key points at the business they meant.
    |
    | This replaces a `businesses/me` path that was never confirmed against
    | the provider and does not exist: the published API has no business
    | profile endpoint at all, so the old probe could only ever 404 into
    | "verified, business unknown".
    */
    'verify_document_type' => (int) env('MORNING_VERIFY_DOCUMENT_TYPE', 305),

    /*
    | Provider tokens live one hour, and the token response says exactly when
    | the one we hold expires. This is the *ceiling* on how long a token is
    | cached, applied under that stated expiry with a safety margin — never a
    | substitute for reading it. Tokens are never persisted: they are always
    | re-derivable from the encrypted credentials.
    */
    'token_ttl_seconds' => 3000,

    /*
    | Discarded ahead of the provider's stated expiry, so a token cannot be
    | picked out of the cache and then rejected in flight.
    */
    'token_expiry_margin_seconds' => 60,

    'timeouts' => [
        'connect' => 10,
        'request' => 30,
    ],

    /*
    | Endpoint throttles. Credential endpoints are bounded per user because
    | each request handles or exercises a live accounting secret.
    */
    'throttle' => [
        'connections_per_minute' => (int) env('MORNING_CONNECTIONS_THROTTLE', 20),
        'previews_per_minute' => (int) env('MORNING_PREVIEWS_THROTTLE', 30),
        'recovery_per_minute' => (int) env('MORNING_RECOVERY_THROTTLE', 10),
    ],

    /*
    | Document types enabled in V1. 320/400 are deliberately absent: they
    | carry payment rows, and Formy has no server-verified payment facts to
    | back them with. Do not add them without that verification.
    */
    'allowed_document_types' => [10, 300, 305],

    /*
    | VAT types Formy will pass through to Morning. Formy does not interpret
    | these: the value is the accountant's decision, and this list only bounds
    | what can be submitted. Confirm the exact semantics of each code against
    | the provider spec before widening it.
    */
    'allowed_vat_types' => [0, 1, 2],

    /*
    | How many client search results to inspect. The search filters on the
    | email server-side, but the provider does not document it as exact-match,
    | so Formy still decides locally; this bounds how many candidates it will
    | consider before calling the result ambiguous.
    */
    'client_search_page_size' => 50,

    /*
    | Ceiling on the Base64 preview PDF passed through to the editor. Morning
    | answers `documents/preview` with the whole file inline; a preview is a
    | convenience and not a reason to push an unbounded blob into a JSON
    | response, so anything larger is reported as unavailable instead.
    */
    'preview_max_file_bytes' => (int) env('MORNING_PREVIEW_MAX_FILE_BYTES', 2000000),

    /*
    | Bounds for a manually entered or mapped exchange rate. A rate outside
    | this range is far more likely to be a typo or a mis-mapped field than a
    | real quote, and on an issued document that error is permanent.
    */
    'exchange_rate' => [
        'min' => env('MORNING_RATE_MIN', '0.000001'),
        'max' => env('MORNING_RATE_MAX', '1000000'),
    ],

    /*
    | Hard caps on the single income line, so a runaway mapped value cannot
    | produce an absurd document.
    */
    'line_limits' => [
        'max_quantity' => env('MORNING_MAX_QUANTITY', '100000'),
        'max_unit_price' => env('MORNING_MAX_UNIT_PRICE', '10000000'),
        'max_description_length' => 250,
    ],

    /*
    | Prefix for the stable, non-secret reference Formy writes into each
    | document so an ambiguous create can be reconciled by search instead of
    | being retried blindly.
    */
    'reference_prefix' => env('MORNING_REFERENCE_PREFIX', 'FORMY'),

    /*
    | Reconciliation of an uncertain issuance. The window is generous on both
    | sides of the attempt because Morning dates documents by business day, not
    | by request time, and a document created just before midnight in the
    | business's timezone can land on the following date.
    */
    /*
    | Reprocessing plan-paused work. Bounded on purpose: a batch is a person
    | authorising N tax documents, and N must stay small enough to review.
    */
    'reprocess' => [
        'batch_limit' => (int) env('MORNING_REPROCESS_BATCH_LIMIT', 50),
    ],

    'reconcile' => [
        'window_hours' => env('MORNING_RECONCILE_WINDOW_HOURS', 48),
        'page_size' => env('MORNING_RECONCILE_PAGE_SIZE', 100),
    ],
];
