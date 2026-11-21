<?php

/*
|--------------------------------------------------------------------------
| Payments in forms
|--------------------------------------------------------------------------
|
| A form can ask its respondent to pay through the business's own payment
| provider. Cardcom (קארדקום) is the first provider: the business connects its
| own terminal, the payer pays on Cardcom's hosted page, and Formy never sees
| card data. A response counts as paid only after Formy has asked Cardcom
| itself (GetLpResult) with the business's credentials.
|
| Every switch here is plain configuration, outside the native entitlement
| seal (NativeEntitlementManifest), so moving any of them is an ordinary
| deploy. See docs/cardcom-payments-runbook.md.
|
*/

$csvInts = static fn (string $value): array => array_values(array_unique(array_filter(
    array_map('intval', array_map('trim', explode(',', $value))),
    static fn (int $id): bool => $id > 0
)));

return [

    // Provider key => provider class. A second provider is a new entry here
    // plus its own folder under App\Service\Payments\Providers.
    'providers' => [
        'cardcom' => \App\Service\Payments\Providers\Cardcom\CardcomProvider::class,
    ],

    'cardcom' => [

        /*
        | Kill switch. Off: no new payment pages are created and the payment
        | block is hidden; forms that already have one stop accepting answers.
        | Verification of money already in flight keeps running either way.
        */
        'enabled' => (bool) env('CARDCOM_PAYMENTS_ENABLED', false),

        /*
        | Customer switch. Off: only workspaces in the allowlist below can use
        | payments. On: every workspace on a plan that includes payments.
        */
        'customers_enabled' => (bool) env('CARDCOM_CUSTOMERS_ENABLED', false),

        // Staff test and pilot workspaces. They bypass the customer switch
        // and the plan, never the kill switch.
        'workspace_allowlist' => $csvInts((string) env('CARDCOM_WORKSPACE_ALLOWLIST', '')),

        // Formy user ids, besides admins and moderators, who may connect a
        // test terminal (see `test_terminals`).
        'test_terminal_user_ids' => $csvInts((string) env('CARDCOM_TEST_TERMINAL_USER_IDS', '')),

        /*
        | Cardcom's API host. Overridable outside production only, for local
        | runs against a fake Cardcom. In production CardcomClient always uses
        | Cardcom's own host, so a stray variable can never send a business's
        | credentials elsewhere.
        */
        'base_url' => rtrim((string) env('CARDCOM_BASE_URL', 'https://secure.cardcom.solutions'), '/'),

        // Laravel answers under /api on the public host (the ALB forwards
        // /api/* and nginx strips the prefix), so the URL Cardcom calls is
        // APP_URL + /api, never a route() URL, which would land on Nuxt.
        'webhook_base_url' => env('CARDCOM_WEBHOOK_BASE_URL')
            ?: rtrim((string) env('APP_URL', ''), '/').'/api',

        // Cardcom's shared public test terminals. Anything sent to them is
        // visible to every Cardcom developer, so they are staff-only and no
        // respondent details are ever sent to them.
        'test_terminals' => [1000],

        // Limits on what a form may ask for. Cardcom allows up to 36
        // installments; 12 covers classes, workshops and clinics.
        'max_installments' => 12,
        'min_amount' => '1.00',
        'max_amount' => '50000.00',

        // How long a respondent can come back to pay, and how long one
        // Cardcom page lives (Cardcom expires it after 24 hours).
        'resume_days' => 14,
        'attempt_ttl_hours' => 24,

        // A disconnected terminal keeps its credentials this long, so pages
        // that were already open can still be verified.
        'revoked_credentials_grace_hours' => 48,

        // Two clicks on "pay" within this window reuse the same page.
        'checkout_reuse_seconds' => 30,
        'max_attempts_per_hour' => 10,
        'max_attempts_total' => 30,

        // Network limits for calls to Cardcom.
        'timeout_seconds' => 10,
        'connect_timeout_seconds' => 5,

        /*
        | Cardcom's partner signup link. Hidden while empty: it arrives only
        | after the partner agreement is signed. The benefit line appears only
        | once Cardcom has approved its wording.
        */
        'partner_url' => (string) env('CARDCOM_PARTNER_URL', ''),
        'partner_benefit_confirmed' => (bool) env('CARDCOM_PARTNER_BENEFIT_CONFIRMED', false),

        // Cardcom's published webhook sources. Logged, never enforced: the
        // published blocks are not aligned to their /29 boundaries, and the
        // webhook is only ever a trigger to ask Cardcom directly.
        'webhook_ip_ranges' => ['82.80.227.17/29', '82.80.222.124/29'],

        'throttle' => [
            'connections_per_minute' => 10,
            'connections_per_hour_per_workspace' => 30,
            'owner_actions_per_minute' => 30,
            'owner_checks_per_minute' => 10,
            'status_per_minute' => 60,
            'checkout_per_minute' => 10,
            'checkout_per_hour_per_ip' => 60,
            'verify_per_minute' => 20,
            'webhook_per_minute_per_ip' => 300,
        ],
    ],
];
