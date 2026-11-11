<?php

/*
|--------------------------------------------------------------------------
| Formy for Fireberry
|--------------------------------------------------------------------------
|
| Formy as a private app inside Fireberry CRM. Fireberry hosts the app's
| three components (side panel, record component, "Formy" page) as iframes
| on their own origins, `https://1-<componentId>.apps.fireberry.com`, and the
| components call the API under `fireberry/v1`. Fireberry gives no signed
| identity and no app token, so nothing here trusts what a component says
| about its user or organization: people prove their email with a code (or
| approve in a first-party popup), and background write-back uses a Fireberry
| API token an admin pastes once, encrypted at rest.
|
| Operational guide: docs/fireberry-integration-runbook.md.
|
*/

$csv = static fn (?string $value): array => array_values(array_filter(array_map(
    static fn (string $item): string => strtolower(trim($item)),
    explode(',', (string) $value),
), 'strlen'));

return [

    /*
    | Kill switch. Off by default. Off means: the components say Formy is not
    | available, nothing new is sent, and write-back to Fireberry waits.
    | Customers can still finish forms they already received, so nothing they
    | type is lost; write-back resumes when the switch comes back on.
    | `php artisan fireberry:pause --on` stops it the same way without a
    | deploy (FireberryPause). Neither is a native entitlement fingerprint input.
    */
    'enabled' => (bool) env('FIREBERRY_INTEGRATION_ENABLED', false),

    /*
    | Optional allowlist of Fireberry organization ids (GUIDs, any case).
    | Empty means every organization. Milestone 1 runs as a private app, so
    | production lists the founder's organization only.
    */
    'org_allowlist' => $csv(env('FIREBERRY_ORG_ALLOWLIST', '')),

    /*
    | The exact origins the components are served from. Every component has
    | its own origin, and a marketplace clone gets new component ids, so this
    | is a list, never a wildcard: other apps live on *.apps.fireberry.com too.
    | `FIREBERRY_COMPONENT_IDS` is a shortcut that expands ids to origins.
    */
    'component_origins' => array_values(array_unique(array_merge(
        $csv(env('FIREBERRY_COMPONENT_ORIGINS', '')),
        array_map(
            static fn (string $id): string => 'https://1-' . $id . '.apps.fireberry.com',
            $csv(env('FIREBERRY_COMPONENT_IDS', '')),
        ),
    ))),

    /*
    | Local component dev servers (`fireberry debug <id> localhost:<port>`).
    | Honoured only outside production.
    */
    'dev_origins' => $csv(env('FIREBERRY_DEV_ORIGINS', 'http://localhost:5181,http://localhost:5182,http://localhost:5183')),

    // The only page allowed to host the components.
    'host_origin' => 'https://app.fireberry.com',

    /*
    | Short-lived access token, sent in `X-Formy-Fireberry-Session`. Bound to
    | one Fireberry identity and its session version.
    */
    'session' => [
        'secret' => env('FIREBERRY_SESSION_SECRET')
            ?: hash('sha256', 'formy-fireberry-session:' . ((string) env('APP_KEY', 'app-key-missing'))),
        'ttl_seconds' => (int) env('FIREBERRY_SESSION_TTL', 30 * 60),
    ],

    /*
    | Long-lived refresh credential, in a partitioned cookie on Formy's own
    | domain. Partitioned by the top-level site, so the three components share
    | it and nothing outside Fireberry ever sends it. Rotated on every use.
    */
    'refresh' => [
        'cookie' => '__Host-formy_fb_rt',
        'ttl_days' => (int) env('FIREBERRY_REFRESH_TTL_DAYS', 30),
    ],

    // The emailed sign-in code, as EmailVerificationCodeService.
    'code' => [
        'length' => 6,
        'ttl_seconds' => (int) env('FIREBERRY_CODE_TTL', 15 * 60),
        'resend_cooldown_seconds' => (int) env('FIREBERRY_CODE_COOLDOWN', 30),
        'max_attempts' => 5,
        'max_failures' => 20,
        'failure_window_seconds' => 3600,
    ],

    // The first-party approval popup for people already signed in to Formy.
    'popup' => [
        'ttl_seconds' => (int) env('FIREBERRY_POPUP_TTL', 15 * 60),
    ],

    // One-time sign-in link from a component to formy.co.il (editors only).
    'handoff' => [
        'ttl_seconds' => (int) env('FIREBERRY_HANDOFF_TTL', 60),
    ],

    /*
    | Fireberry's REST API. Fixed, never user-configurable: a user-supplied
    | host would turn the credentialed client into an SSRF primitive.
    */
    'api_base' => 'https://api.fireberry.com',
    'timeout_seconds' => (int) env('FIREBERRY_TIMEOUT_SECONDS', 15),

    /*
    | Fireberry allows 100 API calls a minute per organization on every plan
    | and as few as 500 a day on Free; every call spends the customer's quota.
    | Formy stays well inside both.
    */
    'writeback' => [
        'calls_per_minute' => (int) env('FIREBERRY_WRITEBACK_PER_MINUTE', 40),
        // How long a component's claim holds a return while it writes in the browser.
        'claim_seconds' => 60,
        // How long the background job's claim holds it: every call it makes, with time to spare.
        'job_claim_seconds' => 300,
    ],

    'fill_links' => [
        'ttl_days' => (int) env('FIREBERRY_FILL_LINK_TTL_DAYS', 30),
        'prefill_retention_days' => 30,
    ],

    /*
    | The Fireberry trial: 14 days of Basic, starting at the first real send.
    | It includes a small SMS allowance (WhatsApp from the user's own phone
    | and email cost Formy nothing and stay unlimited). Test completions
    | before the trial — QR and sends to yourself — are free and capped.
    */
    'trial' => [
        'days' => (int) env('FIREBERRY_TRIAL_DAYS', 14),
        'sms_allowance' => (int) env('FIREBERRY_TRIAL_SMS_ALLOWANCE', 20),
        'test_completions_cap' => (int) env('FIREBERRY_TEST_COMPLETIONS_CAP', 5),
    ],

    'throttle' => [
        'public_per_minute' => (int) env('FIREBERRY_PUBLIC_PER_MINUTE', 60),
        'codes_per_hour_per_ip' => (int) env('FIREBERRY_CODES_PER_HOUR', 20),
        'app_requests_per_minute' => (int) env('FIREBERRY_APP_REQUESTS_PER_MINUTE', 240),
        'beacons_per_minute' => (int) env('FIREBERRY_BEACONS_PER_MINUTE', 120),
    ],

];
