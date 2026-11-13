<?php

use App\Service\Costs\Providers\AwsCostExplorer;
use App\Service\Costs\Providers\AwsSesQuota;
use App\Service\Costs\Providers\IpinfoUsage;
use App\Service\Costs\Providers\ManualOnly;
use App\Service\Costs\Providers\MetaWhatsappCosts;
use App\Service\Costs\Providers\MicropayBalance;
use App\Service\Costs\Providers\OpenAiCosts;
use App\Service\Costs\Providers\SentryUsage;
use App\Service\Costs\Providers\TwilioBalance;
use App\Service\Costs\Providers\UnsplashRateLimit;

/*
|--------------------------------------------------------------------------
| /admin/costs: what Formy spends with its vendors, and when to top up
|--------------------------------------------------------------------------
|
| One entry per paid or quota-limited service Formy calls in production.
| Every check runs server-side, from App\Service\Costs\CostMonitor, on the
| hourly `formy:api-costs-check` schedule and when an admin opens or
| refreshes the page. Results are kept in `api_cost_snapshots`; status,
| burn rate and runway are computed from them by CostEvaluator.
|
| Keys a check needs but production may not hold yet (an OpenAI admin key, a
| Sentry token) are optional: without one the card says "needs setup" and
| nothing else changes. See docs/admin-costs-runbook.md.
|
| Payment processors (Paddle, CashCow, Cardcom, Stripe, AppSumo) are revenue,
| not vendors we top up, and are not listed.
|
*/

return [
    'enabled' => (bool) env('FORMY_COSTS_MONITOR_ENABLED', true),

    // Page loads reuse a provider's latest check while it is younger than this.
    'fresh_minutes' => 15,

    // "Refresh now" runs at most once a minute, whoever presses it.
    'refresh_cooldown_seconds' => 60,

    // Per HTTP call. All providers are asked at once, so a refresh takes as
    // long as the slowest one, never their sum.
    'timeout_seconds' => 8,
    'connect_timeout_seconds' => 4,

    'snapshot_retention_days' => 120,

    // Burn rate: the average daily spend over this many days of snapshots.
    'burn_window_days' => 7,

    // An alert repeats once a day for as long as a provider stays critical.
    'critical_reminder_hours' => 24,

    // A failing check alerts only once it has failed this many times in a row,
    // so one dropped connection is not an email.
    'error_alert_after' => 2,

    /*
    | Defaults for every provider. Each one below may override them, and an
    | admin may override either from the page (stored per provider).
    */
    'thresholds' => [
        'runway_low_days' => 14,
        'runway_critical_days' => 5,
        'quota_low_percent' => 80,
        'quota_critical_percent' => 95,
    ],

    'providers' => [
        'openai' => [
            'name' => 'OpenAI',
            'adapter' => OpenAiCosts::class,
            'billing' => 'prepaid',
            'unit' => 'USD',
            'env' => ['OPEN_AI_API_KEY', 'OPENAI_ADMIN_API_KEY'],
            'manual_balance' => true,
            'thresholds' => ['low_balance' => 25, 'critical_balance' => 5],
            'links' => [
                'top_up' => 'https://platform.openai.com/settings/organization/billing/overview',
                'billing' => 'https://platform.openai.com/settings/organization/billing/overview',
                'usage' => 'https://platform.openai.com/usage',
                'keys' => 'https://platform.openai.com/settings/organization/admin-keys',
            ],
        ],
        'aws' => [
            'name' => 'AWS',
            'adapter' => AwsCostExplorer::class,
            'billing' => 'postpaid',
            'unit' => 'USD',
            'env' => ['IAM: ce:GetCostAndUsage, ce:GetCostForecast'],
            'thresholds' => ['monthly_budget' => (float) env('FORMY_COSTS_AWS_MONTHLY_BUDGET_USD', 250)],
            'links' => [
                'top_up' => 'https://console.aws.amazon.com/billing/home#/paymentpreferences',
                'billing' => 'https://console.aws.amazon.com/billing/home#/bills',
                'usage' => 'https://console.aws.amazon.com/costmanagement/home',
                'keys' => 'https://console.aws.amazon.com/iam/home#/roles',
            ],
        ],
        'aws_ses' => [
            'name' => 'Amazon SES',
            'adapter' => AwsSesQuota::class,
            'billing' => 'quota',
            'unit' => 'emails',
            'env' => ['IAM: ses:GetAccount'],
            'links' => [
                'top_up' => 'https://console.aws.amazon.com/servicequotas/home/services/ses/quotas',
                'billing' => 'https://console.aws.amazon.com/billing/home#/bills',
                'usage' => 'https://console.aws.amazon.com/ses/home?region=us-east-1#/account',
                'keys' => 'https://console.aws.amazon.com/iam/home#/roles',
            ],
        ],
        'micropay' => [
            'name' => 'Micropay SMS',
            'adapter' => MicropayBalance::class,
            'billing' => 'prepaid',
            'unit' => 'sms',
            'env' => ['MICROPAY_API_TOKEN'],
            'thresholds' => ['low_balance' => 500, 'critical_balance' => 100],
            'links' => [
                'top_up' => 'https://site.micropay.co.il/pricing.php',
                'billing' => 'https://www.micropay.co.il/',
                'usage' => 'https://www.micropay.co.il/',
                'keys' => 'https://site.micropay.co.il/api/auth.php',
            ],
        ],
        'meta_whatsapp' => [
            'name' => 'WhatsApp (Meta Cloud API)',
            'adapter' => MetaWhatsappCosts::class,
            'billing' => 'postpaid',
            'unit' => 'USD',
            'env' => ['META_WHATSAPP_ACCESS_TOKEN', 'META_WHATSAPP_WABA_ID', 'META_WHATSAPP_PHONE_NUMBER_ID'],
            'thresholds' => ['monthly_budget' => (float) env('FORMY_COSTS_META_WHATSAPP_MONTHLY_BUDGET_USD', 50)],
            'links' => [
                'top_up' => 'https://business.facebook.com/latest/billing_hub/',
                'billing' => 'https://business.facebook.com/latest/billing_hub/',
                'usage' => 'https://business.facebook.com/wa/manage/home/',
                'keys' => 'https://business.facebook.com/settings/system-users',
            ],
        ],
        'ipinfo' => [
            'name' => 'IPinfo',
            'adapter' => IpinfoUsage::class,
            'billing' => 'free_quota',
            'unit' => 'requests',
            'env' => ['IPINFO_TOKEN'],
            'links' => [
                'top_up' => 'https://ipinfo.io/pricing',
                'billing' => 'https://ipinfo.io/account/billing',
                'usage' => 'https://ipinfo.io/dashboard',
                'keys' => 'https://ipinfo.io/dashboard/token',
            ],
        ],
        'unsplash' => [
            'name' => 'Unsplash',
            'adapter' => UnsplashRateLimit::class,
            'billing' => 'free_quota',
            'unit' => 'requests',
            'env' => ['UNSPLASH_ACCESS_KEY'],
            'links' => [
                'top_up' => 'https://unsplash.com/oauth/applications',
                'billing' => null,
                'usage' => 'https://unsplash.com/oauth/applications',
                'keys' => 'https://unsplash.com/oauth/applications',
            ],
        ],
        'sentry' => [
            'name' => 'Sentry',
            'adapter' => SentryUsage::class,
            'billing' => 'subscription',
            'unit' => 'events',
            'env' => ['SENTRY_COSTS_AUTH_TOKEN'],
            'links' => [
                'top_up' => 'https://sentry.io/orgredirect/organizations/{org}/settings/billing/overview/',
                'billing' => 'https://sentry.io/orgredirect/organizations/{org}/settings/billing/overview/',
                'usage' => 'https://sentry.io/orgredirect/organizations/{org}/stats/',
                'keys' => 'https://sentry.io/orgredirect/organizations/{org}/settings/developer-settings/',
            ],
        ],
        'google_cloud' => [
            'name' => 'Google Cloud APIs',
            'adapter' => ManualOnly::class,
            'billing' => 'free_quota',
            'unit' => 'USD',
            'env' => ['GOOGLE_CLIENT_ID', 'GOOGLE_PICKER_API_KEY', 'RE_CAPTCHA_SECRET_KEY'],
            'in_use' => ['services.google.client_id', 'services.google.picker_api_key', 'services.re_captcha.secret_key'],
            'links' => [
                'top_up' => 'https://console.cloud.google.com/billing',
                'billing' => 'https://console.cloud.google.com/billing',
                'usage' => 'https://console.cloud.google.com/iam-admin/quotas',
                'keys' => 'https://console.cloud.google.com/apis/credentials',
            ],
        ],

        // Wired in code, not used by production today. Listed so the page
        // shows them the day a deployment configures one.
        'twilio' => [
            'name' => 'Twilio',
            'adapter' => TwilioBalance::class,
            'billing' => 'prepaid',
            'unit' => 'USD',
            'env' => ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN'],
            'thresholds' => ['low_balance' => 20, 'critical_balance' => 5],
            'links' => [
                'top_up' => 'https://console.twilio.com/',
                'billing' => 'https://console.twilio.com/',
                'usage' => 'https://console.twilio.com/',
                'keys' => 'https://console.twilio.com/',
            ],
        ],
        'green_api' => [
            'name' => 'GREEN-API',
            'adapter' => ManualOnly::class,
            'billing' => 'subscription',
            'unit' => 'USD',
            'env' => ['GREEN_API_INSTANCE_ID', 'GREEN_API_TOKEN'],
            'in_use' => ['messaging.green_api.api_token'],
            'links' => [
                'top_up' => 'https://console.green-api.com/',
                'billing' => 'https://console.green-api.com/',
                'usage' => 'https://console.green-api.com/',
                'keys' => 'https://console.green-api.com/',
            ],
        ],
        'postmark' => [
            'name' => 'Postmark',
            'adapter' => ManualOnly::class,
            'billing' => 'subscription',
            'unit' => 'USD',
            'env' => ['POSTMARK_TOKEN'],
            'in_use' => ['services.postmark.token'],
            'links' => [
                'top_up' => 'https://account.postmarkapp.com/account/subscription',
                'billing' => 'https://account.postmarkapp.com/account/subscription',
                'usage' => 'https://account.postmarkapp.com/servers',
                'keys' => 'https://account.postmarkapp.com/servers',
            ],
        ],
        'mailgun' => [
            'name' => 'Mailgun',
            'adapter' => ManualOnly::class,
            'billing' => 'subscription',
            'unit' => 'USD',
            'env' => ['MAILGUN_SECRET'],
            'in_use' => ['services.mailgun.secret'],
            'links' => [
                'top_up' => 'https://app.mailgun.com/app/account/billing/payments_and_invoices',
                'billing' => 'https://app.mailgun.com/app/account/billing/payments_and_invoices',
                'usage' => 'https://app.mailgun.com/reporting',
                'keys' => 'https://app.mailgun.com/settings/api_security',
            ],
        ],
    ],

    /*
    | OpenAI. Account balance has no API, so the admin records it on the page
    | and the check subtracts spend since. Spend comes from the organization
    | Costs API (GET /v1/organization/costs) when an admin key is set, which
    | only an organization owner can create; otherwise from Formy's own usage
    | log (config/ai_usage.php), which prices only the calls it can.
    */
    'openai' => [
        'admin_api_key' => env('OPENAI_ADMIN_API_KEY'),
        'base_url' => 'https://api.openai.com/v1',
    ],

    /*
    | AWS. Cost Explorer bills $0.01 per request, so its numbers are refreshed
    | at most every `min_interval_minutes` (twelve hours: twice a day, two
    | requests each) whatever the page or the schedule asks. Cost Explorer
    | itself refreshes its data only a few times a day. The account is shared with other products, so costs are filtered
    | by Formy's cost-allocation tag: `Key=value[,value...]`, any value
    | counting. `formy` is the main stack (the tag the monthly budget in
    | infra/terraform/cost_guardrails.tf uses), `formy-evidence` the evidence
    | plane (infra/evidence-plane). An empty value reads the whole account.
    */
    'aws' => [
        'enabled' => (bool) env('FORMY_COSTS_AWS_ENABLED', env('APP_ENV') === 'production'),
        'cost_tag' => env('FORMY_COSTS_AWS_COST_TAG', 'Project=formy,formy-evidence'),
        'min_interval_minutes' => 720,
    ],

    'sentry' => [
        'auth_token' => env('SENTRY_COSTS_AUTH_TOKEN'),
        'organization' => env('SENTRY_COSTS_ORGANIZATION', 'codepal-lv'),
        'base_url' => env('SENTRY_COSTS_BASE_URL', 'https://sentry.io'),
    ],
];
