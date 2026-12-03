<?php

/*
|--------------------------------------------------------------------------
| Annual report (דוח שנתי) remote signing
|--------------------------------------------------------------------------
|
| A representative (an accountant or tax advisor) sends a client's annual
| report PDF for remote signing in one step, under the Israel Tax Authority's
| rules for remote signing of an annual report (18 January 2023). The mode
| adds identity before the document, the representative's attestation, a read
| confirmation, a server-side signing path and event log, and forced copies.
| docs/features/annual-report-signing.mdx describes it.
|
| Dark launch. Who may send is decided here and nowhere else: Formy staff (a
| global admin or moderator), the user ids in `user_ids`, and everyone once
| `customers_enabled` is on. Deliberately not an account feature flag or a
| plan feature: the flag registry and the plans are part of the native
| entitlement seal (NativeEntitlementManifest), and this switch must be
| flippable without a re-seal. The same reasoning as Morning's partner switch.
|
*/

return [

    // Master kill switch. Off: nothing new can be sent and every signing link
    // answers as unavailable, while stored requests, forms, responses and
    // evidence stay readable to their owners.
    'enabled' => (bool) env('ANNUAL_REPORT_SIGNING_ENABLED', true),

    // The customer switch. Off (the default), only staff and the allowlist
    // below can send. Turning it on is a launch decision, not a deploy detail.
    'customers_enabled' => (bool) env('ANNUAL_REPORT_SIGNING_CUSTOMERS_ENABLED', false),

    // Formy user ids who may send while the customer switch is off, besides
    // admins and moderators. Comma-separated.
    'user_ids' => array_values(array_filter(array_map(
        'intval',
        array_filter(explode(',', (string) env('ANNUAL_REPORT_SIGNING_USER_IDS', '')), 'strlen')
    ))),

    // The report PDF. The ordinary original-PDF limits (10 MiB, 30 pages)
    // stay as they are; annual reports with their annexes are longer.
    'max_source_bytes' => 25 * 1024 * 1024,
    'max_pages' => 100,

    // How long a signing link stays usable. A resend issues a new link (the
    // old one stops working) and restarts this window.
    'link_ttl_days' => (int) env('ANNUAL_REPORT_LINK_TTL_DAYS', 30),

    // After a successful code, the signer's browser holds an access token for
    // this long. It lives in session storage only, so a new browser session
    // (or another device holding the same link) needs a new code.
    'access_ttl_seconds' => (int) env('ANNUAL_REPORT_ACCESS_TTL_SECONDS', 3600),

    // A pre-agreed code (for example the ID card's issue date) is low-entropy
    // by nature, so wrong guesses lock the link for a while.
    'passcode' => [
        'min_length' => 4,
        'max_length' => 64,
        'max_failures' => 5,
        'lock_minutes' => 30,
    ],

    // Repeated opens from the same browser within this window are one event.
    'open_event_dedupe_seconds' => 300,

    // Copies of the signed PDF are attached when they fit; above this size the
    // email carries a link to sign in (representative) or to verify and
    // download (signer) instead. Mail providers cap a whole message near 10 MB
    // and base64 adds a third.
    'attachment_max_bytes' => (int) env('ANNUAL_REPORT_ATTACHMENT_MAX_BYTES', 7 * 1024 * 1024),

    // Folder the per-client forms are filed under in the dashboard.
    'folder_name' => 'דוחות שנתיים',

    'throttle' => [
        // Public signing endpoints, per IP.
        'per_ip_per_minute' => (int) env('ANNUAL_REPORT_THROTTLE_PER_IP', 30),
        // Code requests and confirmations, per IP.
        'verify_per_ip_per_minute' => (int) env('ANNUAL_REPORT_VERIFY_THROTTLE_PER_IP', 10),
        // Sending: every request mails (and may text) a client.
        'sends_per_hour' => (int) env('ANNUAL_REPORT_SENDS_PER_HOUR', 120),
    ],
];
