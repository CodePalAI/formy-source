<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Mailgun, Postmark, AWS and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'mailgun' => [
        'domain' => env('MAILGUN_DOMAIN'),
        'secret' => env('MAILGUN_SECRET'),
        'endpoint' => env('MAILGUN_ENDPOINT', 'api.mailgun.net'),
    ],

    'postmark' => [
        'token' => env('POSTMARK_TOKEN'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'eu-west-2'),
    ],

    'ses_events' => [
        'region' => env('AWS_DEFAULT_REGION', 'eu-west-2'),
        'event_queue_url' => env('SES_EVENT_QUEUE_URL'),
    ],

    'github' => [
        'client_id' => env('GITHUB_CLIENT_ID'),
        'client_secret' => env('GITHUB_CLIENT_SECRET'),
    ],

    // The site key is public and shared with the client. Falling back to the
    // Nuxt variable lets single-.env deployments configure it once: without a
    // site key the API can verify tokens the respondent has no way to produce.
    'h_captcha' => [
        'site_key' => env('H_CAPTCHA_SITE_KEY', env('NUXT_PUBLIC_H_CAPTCHA_SITE_KEY')),
        'secret_key' => env('H_CAPTCHA_SECRET_KEY'),
    ],

    're_captcha' => [
        'site_key' => env('RE_CAPTCHA_SITE_KEY', env('NUXT_PUBLIC_RE_CAPTCHA_SITE_KEY')),
        'secret_key' => env('RE_CAPTCHA_SECRET_KEY'),
    ],

    'canny' => [
        'api_key' => env('CANNY_API_KEY'),
    ],

    'openai' => [
        'api_key' => env('OPEN_AI_API_KEY'),
        'attachment_retention_days' => (int) env('AI_ATTACHMENT_RETENTION_DAYS', 30),
        /**
         * A tiny scheduled request that finds an account the provider stopped
         * serving (no credit, a spend limit, a revoked key) before an author
         * does. See `App\Service\AI\AiProviderProbe`. Off without a key.
         */
        'provider_probe' => (bool) env('OPEN_AI_PROVIDER_PROBE', true),
        /**
         * Model used to read an uploaded paper form, when it should not be
         * the authoring model (`Prompt::AUTHORING_MODEL`, the default).
         *
         * Overridable without a deploy because it is the one prompt in the
         * product whose quality depends on vision, and the right model for
         * reading a creased, photographed Hebrew contract is the sort of thing
         * that is settled by trying it against real uploads rather than by
         * picking well in advance.
         */
        'document_model' => env('OPEN_AI_DOCUMENT_MODEL'),
        /**
         * How a long attachment is read: in parts of a page or two each, all
         * at once, then joined back together in page order.
         *
         * One call asked to transcribe a twenty-page form runs out of answer
         * before it runs out of document, and what comes back is the first
         * few pages presented as the whole. `max_pages` bounds the cost of one
         * request; pages past it are reported to the author as not imported,
         * never dropped silently. `max_parts` bounds how many calls a document
         * is split into: up to that many pages, every page is a part of its
         * own. `max_concurrent` bounds how many of them are in flight at once,
         * since every AI feature shares one provider account; the rest start
         * as earlier ones finish. qpdf cuts the PDFs; without it every part is
         * sent the whole file and told which pages are its own, which works
         * but costs more.
         */
        'document_reading' => [
            'max_pages' => (int) env('AI_DOCUMENT_MAX_PAGES', 40),
            'max_parts' => (int) env('AI_DOCUMENT_MAX_PARTS', 20),
            'max_concurrent' => (int) env('AI_DOCUMENT_MAX_CONCURRENT', 10),
            'qpdf_binary' => env('AI_QPDF_BINARY', 'qpdf'),
        ],
    ],

    /*
     * The Document Studio's file engine (`services/docs-engine`): a stateless
     * internal service that inspects, matches, edits, converts and renders
     * PDF/DOC/DOCX files. Reached over the private network
     * (`http://docs.<cloudmap-namespace>:8080` in production), never from a
     * browser. Unset means the studio cannot process files; uploads are still
     * stored and their inspection is marked failed.
     */
    'docs_engine' => [
        'url' => env('FORMY_DOCS_ENGINE_URL'),
        // Optional shared secret, sent as X-Docs-Engine-Token. Unset in
        // production for now: the engine is reachable only on the private network.
        'token' => env('FORMY_DOCS_ENGINE_TOKEN'),
        'connect_timeout' => (int) env('FORMY_DOCS_ENGINE_CONNECT_TIMEOUT', 5),
        // Retries after the first attempt, for refused connections, 502 and
        // 503 only, waiting 1, 2, 4, 8 s: an engine redeploy leaves its DNS
        // name unresolvable for about ten seconds.
        'retries' => (int) env('FORMY_DOCS_ENGINE_RETRIES', 4),
        'retry_sleep_ms' => (int) env('FORMY_DOCS_ENGINE_RETRY_SLEEP_MS', 1000),
        // `inline` sends files as base64 in the JSON body and works with any
        // disk. `url` sends presigned GET URLs instead, when the disk can make them.
        'transport' => env('FORMY_DOCS_ENGINE_TRANSPORT', 'inline'),
        // Seconds per call. The engine kills a document after 240 s, so heavy
        // calls wait 270 s for its answer; the jobs that make them allow 290 s
        // under the documents worker's `--timeout=300`.
        'timeouts' => [
            'healthz' => 5,
            'inspect' => (int) env('FORMY_DOCS_ENGINE_INSPECT_TIMEOUT', 270),
            'concordance' => (int) env('FORMY_DOCS_ENGINE_CONCORDANCE_TIMEOUT', 60),
            'match' => (int) env('FORMY_DOCS_ENGINE_MATCH_TIMEOUT', 270),
            'apply' => (int) env('FORMY_DOCS_ENGINE_APPLY_TIMEOUT', 270),
            'convert' => (int) env('FORMY_DOCS_ENGINE_CONVERT_TIMEOUT', 270),
            'render' => (int) env('FORMY_DOCS_ENGINE_RENDER_TIMEOUT', 120),
            'generate' => (int) env('FORMY_DOCS_ENGINE_GENERATE_TIMEOUT', 270),
            'forecast' => (int) env('FORMY_DOCS_ENGINE_FORECAST_TIMEOUT', 60),
            'locate' => (int) env('FORMY_DOCS_ENGINE_LOCATE_TIMEOUT', 60),
            // A Word template read for the template editor (converted to PDF and drawn).
            'template_analyze' => 120,
            // Proposal review (config/review.php): draw pages, cut zoomed crops.
            // They run on the workers Document Studio uses, so each is held to
            // 30 seconds at most, here and in the engine's own deadline.
            'review_prepare' => min(30, (int) env('FORMY_DOCS_ENGINE_REVIEW_PREPARE_TIMEOUT', 30)),
            'review_render' => min(30, (int) env('FORMY_DOCS_ENGINE_REVIEW_RENDER_TIMEOUT', 30)),
            'review_crop' => min(30, (int) env('FORMY_DOCS_ENGINE_REVIEW_CROP_TIMEOUT', 30)),
            'review_whiteout' => 30,
        ],
    ],

    'unsplash' => [
        'access_key' => env('UNSPLASH_ACCESS_KEY'),
        'secret_key' => env('UNSPLASH_SECRET_KEY'),
    ],

    'appsumo' => [
        'client_id' => env('APPSUMO_CLIENT_ID'),
        'client_secret' => env('APPSUMO_CLIENT_SECRET'),
        'api_key' => env('APPSUMO_API_KEY'),
    ],

    'crisp_website_id' => env('CRISP_WEBSITE_ID'),

    'google' => [
        'client_id' => env('GOOGLE_CLIENT_ID'),
        'client_secret' => env('GOOGLE_CLIENT_SECRET'),
        'authentication_namespace_revision' => env('GOOGLE_AUTHENTICATION_NAMESPACE_REVISION'),
        'picker_api_key' => env('GOOGLE_PICKER_API_KEY'),
        'picker_app_id' => env('GOOGLE_PICKER_APP_ID'),
        'redirect' => env('GOOGLE_REDIRECT_URL', front_url('/oauth/google/callback')),
        'fonts_api_key' => env('GOOGLE_FONTS_API_KEY'),
    ],

    // Facebook (Meta) sign-in. Read by Laravel Socialite's built-in `facebook`
    // driver by convention — no extra package, no service provider.
    //
    // Meta matches the redirect URI by exact string, so the value registered
    // under Facebook Login > Settings > Valid OAuth Redirect URIs must equal
    // this one character for character, and must be HTTPS outside localhost.
    'facebook' => [
        'client_id' => env('FACEBOOK_CLIENT_ID'),
        'client_secret' => env('FACEBOOK_CLIENT_SECRET'),
        'authentication_namespace_revision' => env('FACEBOOK_AUTHENTICATION_NAMESPACE_REVISION'),
        'redirect' => env('FACEBOOK_REDIRECT_URL', front_url('/oauth/facebook/callback')),
        // Whether an address returned by Facebook may be treated as proof of
        // inbox control — the thing that decides if a Facebook sign-in can
        // reach an account that already exists under the same address, and
        // whether a new one starts out verified.
        //
        // Defaults to false. Facebook publishes no `email_verified` claim, and
        // a sign-in it vouches for can claim an existing account outright
        // (OAuthUserService), so Formy does not rest that on an inference.
        // Without it a Facebook sign-in still creates a new account (verified
        // by our own email) and still reaches an account it is already linked
        // to; it is refused with a 409 only for an address that already has
        // an account under another sign-in method.
        // See App\Integrations\OAuth\Drivers\OAuthFacebookDriver.
        'trust_email' => (bool) env('FACEBOOK_TRUST_EMAIL', false),
    ],

    // Sign in with Apple. Built by socialiteproviders/apple, registered in
    // AppServiceProvider as App\Integrations\OAuth\Apple\AppleProvider.
    //
    // There is no client secret to configure: Apple's is a short-lived ES256
    // JWT that App\Integrations\OAuth\Apple\AppleClientSecret signs from the
    // team ID, key ID and .p8 key below whenever the cached one runs low, so
    // nobody ever rotates it by hand.
    //
    // Apple POSTs its callback (response_mode=form_post) to `redirect`, which
    // is therefore an API route rather than the front-end callback page. The
    // Services ID's Return URL must equal it exactly, and must be HTTPS.
    'apple' => [
        // The Services ID, e.g. il.co.formy.signin. Not the App ID.
        'client_id' => env('APPLE_CLIENT_ID'),
        // Required by Socialite's provider factory; always null here.
        'client_secret' => null,
        'team_id' => env('APPLE_TEAM_ID'),
        'key_id' => env('APPLE_KEY_ID'),
        // The .p8 key: its PEM text (real or `\n`-escaped newlines), the same
        // text base64-encoded, or a path to the file. Deliberately not named
        // `private_key`, which socialiteproviders/apple would pick up and sign
        // a client secret with itself, bypassing the formats and the cache.
        'signing_key' => env('APPLE_PRIVATE_KEY'),
        'authentication_namespace_revision' => env('APPLE_AUTHENTICATION_NAMESPACE_REVISION'),
        'redirect' => env('APPLE_REDIRECT_URL', rtrim((string) env('APP_URL', 'http://localhost'), '/') . '/api/oauth/apple/bridge'),
        // Tolerance for clock skew when checking the identity token Apple
        // returns. The package's 3s default turns a small drift into "the
        // token was issued in the future" and a failed sign-in.
        'jwt_issued_time_leeway' => 'PT1M',
    ],

    'telegram' => [
        'bot_token' => env('TELEGRAM_BOT_TOKEN'),
    ],

    'meta_conversions' => [
        'pixel_id' => env('META_PIXEL_ID', '2480682755698088'),
        'access_token' => env('META_CONVERSIONS_ACCESS_TOKEN'),
        'api_version' => env('META_CONVERSIONS_API_VERSION', 'v23.0'),
        'test_event_code' => env('META_CONVERSIONS_TEST_EVENT_CODE'),
    ],

    'zapier' => [
        'enabled' => env('ZAPIER_ENABLED', false),

        /*
        | Accounts that may use Formy's Zapier app while `enabled` is off: the
        | private build, Tomer's live test Zaps and Zapier's own review account.
        | A workspace qualifies when one of its admin owners signs in with a
        | listed, verified email (ZapierAvailability).
        |
        | An environment list rather than an account feature flag on purpose.
        | NativeEntitlementManifest fingerprints every flag definition and the
        | live value of its deployment switch, so a flag here would need a
        | re-seal deploy to add, and another for every later ZAPIER_ENABLED
        | flip. This list stays out of the fingerprint, and leaves the public
        | `integrations.zapier` flag - and with it every page that says there is
        | no Formy app on Zapier - exactly as it is until launch.
        */
        'pilot_emails' => array_values(array_unique(array_filter(array_map(
            static fn (string $email): string => strtolower(trim($email)),
            explode(',', (string) env('ZAPIER_PILOT_EMAILS', ''))
        ), 'strlen'))),
    ],

    'stripe' => [
        // `key` and `secret` are read by FeatureFlagsController (to hand the
        // publishable key to Stripe Elements) and FormPaymentController (to
        // create the PaymentIntent), but were never declared here — so both
        // resolved to null and the payment block could not have worked even
        // with a fully configured Connect client. Declaring them is what makes
        // the feature wireable rather than merely present.
        'key' => env('STRIPE_KEY'),
        'secret' => env('STRIPE_SECRET'),
        'client_id' => env('STRIPE_CLIENT_ID'),
        'client_secret' => env('STRIPE_CLIENT_SECRET', env('STRIPE_SECRET')),
        'redirect' => env('STRIPE_REDIRECT_URL', front_url('/oauth/stripe/callback')),
        'export_lookback_days' => env('STRIPE_EXPORT_LOOKBACK_DAYS', 45),
    ],

    'ipinfo' => [
        'token' => env('IPINFO_TOKEN'),
        'cache_ttl_hours' => env('IPINFO_CACHE_TTL_HOURS', 24),
        'request_timeout' => env('IPINFO_REQUEST_TIMEOUT', 5),
    ],
];
