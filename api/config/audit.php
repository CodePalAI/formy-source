<?php

use App\Models\AdminAuditLog;

return [

    /*
    |--------------------------------------------------------------------------
    | Master switch
    |--------------------------------------------------------------------------
    |
    | Turning this off stops every write to `admin_audit_logs`, including the
    | admin/moderator trail. It exists for load tests and for the one incident
    | where the audit table is the thing that is on fire; it is not a normal
    | production setting.
    |
    */

    'enabled' => (bool) env('AUDIT_ENABLED', true),

    /*
    |--------------------------------------------------------------------------
    | Per-category switches
    |--------------------------------------------------------------------------
    |
    | The categories differ by orders of magnitude in volume. `admin` is a
    | handful of rows a day and must never be disabled by accident; `navigation`
    | is every page a visitor opens and is the one an operator may reasonably
    | want to turn off. Each is independently gated so a volume problem in one
    | never costs us the others.
    |
    */

    'categories' => [
        AdminAuditLog::CATEGORY_ADMIN => true,
        AdminAuditLog::CATEGORY_AUTH => (bool) env('AUDIT_AUTH', true),
        AdminAuditLog::CATEGORY_FORM => (bool) env('AUDIT_FORM', true),
        AdminAuditLog::CATEGORY_SUBMISSION => (bool) env('AUDIT_SUBMISSION', true),
        AdminAuditLog::CATEGORY_INTEGRATION => (bool) env('AUDIT_INTEGRATION', true),
        AdminAuditLog::CATEGORY_BILLING => (bool) env('AUDIT_BILLING', true),
        AdminAuditLog::CATEGORY_WORKSPACE => (bool) env('AUDIT_WORKSPACE', true),
        AdminAuditLog::CATEGORY_NAVIGATION => (bool) env('AUDIT_NAVIGATION', true),
        AdminAuditLog::CATEGORY_SECURITY => (bool) env('AUDIT_SECURITY', true),
        AdminAuditLog::CATEGORY_SYSTEM => (bool) env('AUDIT_SYSTEM', true),
    ],

    /*
    |--------------------------------------------------------------------------
    | Sampling
    |--------------------------------------------------------------------------
    |
    | Fraction of events kept, per category, as a number in [0, 1]. Only
    | `navigation` is a plausible candidate: it is the only category whose
    | volume is set by traffic rather than by user intent, and it is the only
    | one whose value survives being a sample.
    |
    | Everything absent from this list is kept in full. Sampling an audit
    | category that answers "did this admin do this" would make the log a lie,
    | so those must never be listed here.
    |
    */

    'sample_rates' => [
        AdminAuditLog::CATEGORY_NAVIGATION => (float) env('AUDIT_NAVIGATION_SAMPLE_RATE', 1.0),
    ],

    /*
    |--------------------------------------------------------------------------
    | Retention
    |--------------------------------------------------------------------------
    |
    | Days each category is kept, pruned nightly by `audit:prune`. `null` means
    | "keep forever" and is the correct answer for the admin trail: it is the
    | record we produce when someone asks what a moderator did, and that
    | question arrives long after any retention window we would pick.
    |
    | Page views expire fastest because they are the bulk of the table and the
    | least useful once the incident they explain is closed.
    |
    */

    'retention_days' => [
        AdminAuditLog::CATEGORY_ADMIN => null,
        AdminAuditLog::CATEGORY_SECURITY => (int) env('AUDIT_RETENTION_SECURITY', 730),
        AdminAuditLog::CATEGORY_AUTH => (int) env('AUDIT_RETENTION_AUTH', 365),
        AdminAuditLog::CATEGORY_BILLING => (int) env('AUDIT_RETENTION_BILLING', 730),
        AdminAuditLog::CATEGORY_FORM => (int) env('AUDIT_RETENTION_FORM', 365),
        AdminAuditLog::CATEGORY_INTEGRATION => (int) env('AUDIT_RETENTION_INTEGRATION', 365),
        AdminAuditLog::CATEGORY_WORKSPACE => (int) env('AUDIT_RETENTION_WORKSPACE', 365),
        AdminAuditLog::CATEGORY_SUBMISSION => (int) env('AUDIT_RETENTION_SUBMISSION', 180),
        AdminAuditLog::CATEGORY_SYSTEM => (int) env('AUDIT_RETENTION_SYSTEM', 180),
        AdminAuditLog::CATEGORY_NAVIGATION => (int) env('AUDIT_RETENTION_NAVIGATION', 90),
    ],

    /*
    |--------------------------------------------------------------------------
    | Client-side tracking
    |--------------------------------------------------------------------------
    */

    'tracking' => [
        // The public beacon endpoint. Disabling it leaves the server-side
        // categories untouched — only the browser stops reporting.
        'enabled' => (bool) env('AUDIT_TRACKING_ENABLED', true),

        // Only canonical authoring-v1 navigation can bypass the /forms/ deny,
        // after actor/form policy checks. Older clients stay excluded.
        'authoring_enabled' => (bool) env('AUDIT_AUTHORING_NAVIGATION_ENABLED', true),

        // Per-IP ceiling for the beacon, per minute. A single-page app fires
        // one of these per navigation, so the limit has to clear an operator
        // clicking through the console quickly while still capping a script.
        'rate_limit' => (int) env('AUDIT_TRACKING_RATE_LIMIT', 120),

        // Path prefixes the browser must never report. Public form pages are
        // excluded by default: they are the highest-traffic surface we have
        // and their views are already counted in `form_views`.
        'ignore_paths' => [
            '/forms/',
        ],

        // Routes that carry a live one-time secret as a path segment rather
        // than in the query string. The segment straight after the prefix is
        // replaced, so the log still shows that someone opened a reset link
        // without recording the link itself — the visitor is on these pages
        // precisely while the token still works.
        //
        // Both the SPA route and the API route have to be listed, because this
        // same redaction runs over two different kinds of URL: the page URL a
        // browser beacon reports, and `$request->fullUrl()` for a server-side
        // event. Those spellings differ — the page is `/pro-offer/{token}`
        // while the endpoint is `/pro-offers/{token}` — and matching is by
        // exact prefix, so listing only one silently leaves the other in the
        // clear. Anything added here should be checked against `routes/api.php`
        // *and* `client/pages`.
        //
        // Deliberately not listed: `/settings/tokens/{token}`, whose parameter
        // is a model id rather than a secret. Redacting it would throw away
        // which token was revoked, which is exactly what that row is for.
        'redact_path_prefixes' => [
            'password/reset',
            'pro-offer',
            'pro-offers',
            'email/verify',
            'signing',
            // Annual report remote signing: the page and its API.
            'annual-report',
            'annual-report-signing',
            'evidence/copies',
            'bulk-invites',
        ],

        // Query-string keys that are lifted into the searchable `search_query`
        // column. Anything else stays inside the URL.
        'search_keys' => ['q', 'search', 'query', 'term', 's'],

        // Query-string keys that are stripped from the stored URL. Tokens end
        // up in links more often than anyone would like, and an audit log is
        // exactly the wrong place for a credential to come to rest.
        'redact_query_keys' => [
            'token',
            'access_token',
            'refresh_token',
            'api_token',
            'signature',
            'password',
            'secret',
            'code',
            'code_verifier',
            'code_challenge',
            'client_secret',
            'state',
            'handoff',
            'decision_token',
            'redirect_uri',
            'key',
        ],
    ],

    /*
    |--------------------------------------------------------------------------
    | Payload caps
    |--------------------------------------------------------------------------
    |
    | `meta` is free-form and reaches the table from callers that have no idea
    | how large the thing they are handing over is. These are the last line
    | before a single row costs a megabyte.
    |
    */

    'limits' => [
        'meta_bytes' => (int) env('AUDIT_META_BYTES', 8192),
        'url_chars' => 2048,
        'summary_chars' => 255,
    ],

];
