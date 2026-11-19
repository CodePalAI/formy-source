<?php

/*
 * Enterprise contracts: organisations that buy Formy on a signed quote with an
 * annual invoice (not Paddle). See App\Service\Enterprise\EnterpriseContracts.
 *
 * These are the defaults a new contract starts from; every value a quote can
 * change lives on the contract row itself. Nothing here is read by the native
 * entitlement manifest, so changing it never needs a re-seal.
 */

$internalHourIls = env('FORMY_ENTERPRISE_INTERNAL_HOUR_ILS');

return [
    // How long a lookup of a workspace's contract is cached. Every contract
    // change clears the keys it touches; this bounds anything missed.
    'cache_seconds' => (int) env('FORMY_ENTERPRISE_CACHE_SECONDS', 300),

    // Dates in contract emails and reports, and the calendar month the
    // responses watch counts, are read in the customer's time zone.
    'timezone' => env('FORMY_ENTERPRISE_TIMEZONE', 'Asia/Jerusalem'),

    // Backoffice changes to what a customer pays or gets, and the ones that
    // cannot be undone, need a security-key step-up. Off only where staff
    // have no keys to step up with (a local stack).
    'require_step_up' => (bool) env('FORMY_ENTERPRISE_REQUIRE_STEP_UP', true),

    // Where contract documents and quarterly reports are kept. Null means
    // `filesystems.default`: the private disk other uploads use.
    'disk' => env('FORMY_ENTERPRISE_DISK'),

    'defaults' => [
        'tier' => 'enterprise',
        'term_months' => 12,
        'renewal_notice_days' => 60,
        'grace_days' => 14,
        'export_days' => 30,
        'vat_bp' => 1800,
        'price_agorot' => 840_000,
        // 30 days after the end of the month in which a valid invoice is
        // received, not 30 days from issue. Existing net_30 records stay as-is.
        'payment_terms' => 'eom_30',
        'ai_overage_policy' => 'pause',
        'ai_pack_units' => 1000,
        'ai_pack_price_agorot' => 100_000,
        'hour_rate_agorot' => 35_000,
        'features' => [
            'document_studio' => true,
            'sms' => false,
            'whatsapp' => false,
            'activity_log' => true,
        ],
        'quotas' => [
            // Weighted AI requests per contract year, pooled across the
            // customer's users and workspaces.
            'ai_units' => 5000,
            // Not included in the quote. Zero is deliberate; null is unlimited.
            'messages' => 0,
            // Public responses a month above which use is coordinated. Watched,
            // never enforced.
            'responses_per_month' => 10_000,
            // Development hours per term.
            'hours' => 20,
            'support_hours' => 12,
        ],
    ],

    // What each AI operation costs, in AI units. A contract may override any
    // of these in its `ai_weights`.
    'ai_weights' => [
        // A question or change request in Studio, a described template.
        'studio_chat' => 1,
        'studio_run' => 1,
        'studio_describe' => 1,
        // The new-form chat in Studio: its first message makes a form.
        'studio_generate_first' => 3,
        'studio_generate_followup' => 1,
        // The online form editor.
        'form_generate' => 3,
        'form_chat_first' => 3,
        'form_chat' => 1,
        'form_fields' => 1,
        'form_formula' => 1,
        // Source-document reading into an online form, not output generation.
        // Legacy "pages" keys price planned/capped reading units: PDF pages,
        // approximate text chunks or image tiles, not printed Word pages or
        // only successfully converted parts. Upload acceptance and the AI
        // reader ceiling are separate.
        // The base covers the included units; each extra unit costs one more.
        'document_base' => 5,
        'document_included_pages' => 5,
        'document_extra_page' => 1,
    ],

    // Usage alerts, as a percentage of the year's limit.
    'thresholds' => [80, 100],

    // Responses-per-month watch: staff are told at these percentages of the
    // contract's threshold. The customer is never blocked.
    'responses_thresholds' => [80, 100],

    // Renewal reminders to staff and the customer's admins, in days before the
    // contract ends. 0 is the day it ends.
    'renewal_reminder_days' => [60, 14, 0],

    // Quarterly usage reports are made once a quarter of the contract year
    // closes. They are emailed to the customer only while the quarter closed
    // this many days ago or fewer, so a late first run does not send a pile
    // of old reports; older ones are still made and kept for download.
    'report_send_window_days' => 14,

    // Profitability inputs for /admin/enterprise. Estimates, never billed.
    'costs' => [
        // Planning assumption, not measured infrastructure expenditure.
        'infra_ils_per_year' => (int) env('FORMY_ENTERPRISE_INFRA_ILS_PER_YEAR', 2800),
        // Missing is unknown; an explicitly supplied zero remains valid.
        'internal_hour_ils' => is_numeric($internalHourIls) ? (float) $internalHourIls : null,
        'usd_ils' => (float) env('FORMY_ENTERPRISE_USD_ILS', 3.7),
        // Per message, before VAT.
        'sms_agorot' => (int) env('FORMY_ENTERPRISE_SMS_AGOROT', 8),
        'whatsapp_agorot' => (int) env('FORMY_ENTERPRISE_WHATSAPP_AGOROT', 20),
    ],
];
