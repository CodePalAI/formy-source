<?php

/*
|--------------------------------------------------------------------------
| CashCow (קאש קאו) App Market
|--------------------------------------------------------------------------
|
| Formy as an app inside CashCow's App Market ("תוספות" in the merchant
| admin). Three surfaces hang off this file:
|
|  - the settings page CashCow loads in an iframe with `?signed_request=`,
|  - the storefront loader CashCow injects through the `store_loaded` event,
|  - the server events CashCow POSTs to the app's event URLs.
|
| Operational guide: docs/cashcow-integration-runbook.md.
|
*/

return [

    /*
    | Kill switch. Off by default. Off means: the settings page says the
    | service is unavailable, the storefront config is empty (forms leave
    | every store within a minute), and polling, events and sends do nothing.
    | Disconnecting and reading history keep working, so a merchant can always
    | take their store back out.
    */
    'enabled' => (bool) env('CASHCOW_INTEGRATION_ENABLED', false),

    /*
    | Optional allowlist of CashCow store ids (`current_store_id`). Empty means
    | every store. Used while CashCow reviews the app.
    */
    'store_allowlist' => array_values(array_filter(array_map(
        'intval',
        array_filter(explode(',', (string) env('CASHCOW_STORE_ALLOWLIST', '')), 'strlen')
    ))),

    /*
    | The app's identity at CashCow. Both are issued when the app is created at
    | https://api.cashcow.co.il/AppMarket/Account. The token decrypts every
    | signed_request, so it lives in the secret store only.
    */
    'app_id' => env('CASHCOW_APP_ID') !== null && env('CASHCOW_APP_ID') !== ''
        ? (int) env('CASHCOW_APP_ID')
        : null,
    'app_token' => env('CASHCOW_APP_TOKEN'),

    /*
    | `http` talks to CashCow. `fake` serves a seeded store and orders and is
    | refused in production; it exists for local development and screenshots.
    */
    'driver' => env('CASHCOW_DRIVER', 'http'),

    /*
    | Fixed, never user-configurable: a merchant-supplied host would turn the
    | credentialed client into an SSRF primitive.
    */
    'api_base' => 'https://api.cashcow.co.il/Api',
    'timeout_seconds' => (int) env('CASHCOW_TIMEOUT_SECONDS', 10),

    /*
    | How old a signed_request may be. CashCow stamps it with .NET ticks and
    | does not say in which timezone, so a request counts as fresh when it is
    | fresh read either as UTC or as Israel time.
    */
    'signed_request_max_age_seconds' => (int) env('CASHCOW_SIGNED_REQUEST_MAX_AGE', 900),
    'signed_request_max_bytes' => 4096,

    /*
    | The settings page's own credential. HMAC-signed, bound to the store and
    | its session version (bumped on disconnect), kept in memory and
    | sessionStorage inside the iframe — never in a cookie, because CashCow's
    | admin frames us cross-site and browsers block those cookies.
    */
    'session' => [
        // An empty value falls back too, so `CASHCOW_SESSION_SECRET=` in an
        // env file cannot leave sessions unsigned or every launch refused.
        'secret' => env('CASHCOW_SESSION_SECRET')
            ?: hash('sha256', 'formy-cashcow-session:' . ((string) env('APP_KEY', 'app-key-missing'))),
        'ttl_seconds' => (int) env('CASHCOW_SESSION_TTL', 8 * 3600),
    ],

    /*
    | Random path segment of the AppMarket event URL registered at CashCow
    | (…/api/cashcow/events/<secret>/payment-completed). Empty disables the
    | endpoint. It keeps scanners out; it is not what makes an event safe —
    | nothing in an event is trusted beyond the order number.
    */
    'event_secret' => env('CASHCOW_EVENT_SECRET', ''),

    /*
    | Linking a store to a workspace happens in a popup on formy.co.il, where
    | the merchant is signed in first-party. The request it carries is
    | single-use and short-lived.
    */
    'link_request_ttl_seconds' => (int) env('CASHCOW_LINK_REQUEST_TTL', 15 * 60),

    /*
    | Accounts/Info is cheap but not free; a launch refreshes it at most this
    | often unless the account token changed.
    */
    'account_refresh_after_seconds' => (int) env('CASHCOW_ACCOUNT_REFRESH_AFTER', 6 * 3600),

    'throttle' => [
        'launches_per_minute' => (int) env('CASHCOW_LAUNCHES_PER_MINUTE', 30),
        'app_requests_per_minute' => (int) env('CASHCOW_APP_REQUESTS_PER_MINUTE', 120),
        'link_approvals_per_minute' => (int) env('CASHCOW_LINK_APPROVALS_PER_MINUTE', 20),
        'storefront_per_minute' => (int) env('CASHCOW_STOREFRONT_PER_MINUTE', 600),
    ],

];
