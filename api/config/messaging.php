<?php

/*
| Outbound messaging (SMS / WhatsApp).
|
| Israeli recipients answer WhatsApp and ignore email, so a signing link that
| can only travel by mail arrives in the wrong place. This config selects the
| transport for everything that is not email.
|
| The default driver is `log`, not a live provider, and that is deliberate:
| this file mirrors config/signature.php, where the seal driver defaults to
| `null` until a provider is contracted. A deployment that has not configured
| credentials must degrade to "nothing was sent, and we said so" rather than
| throwing mid-chain or, worse, silently appearing to have delivered.
|
| New installations can select and activate SMS and WhatsApp independently.
| Installing credentials alone never activates either new transport.
*/

return [

    /*
    | log     — records the message and reports success. Safe default: no
    |           credentials required, nothing leaves the building.
    | null    — reports "channel unavailable" so callers fall back to email.
    |           Use when you want the UI to stop offering SMS/WhatsApp.
    | twilio  — production. SMS and WhatsApp from a single account.
    | green_api — production WhatsApp only, via a linked WhatsApp account.
    |           No template approval needed, so Hebrew freeform sends today.
    */
    'driver' => env('FORMY_MESSAGING_DRIVER', 'log'),

    'channels' => [
        'sms' => [
            'driver' => env('FORMY_SMS_DRIVER'),
            'enabled' => (bool) env('FORMY_SMS_ENABLED', false),
            'all_workspaces' => (bool) env('FORMY_SMS_ALL_WORKSPACES', false),
        ],
        'whatsapp' => [
            'driver' => env('FORMY_WHATSAPP_DRIVER'),
            'enabled' => (bool) env('FORMY_WHATSAPP_ENABLED', false),
        ],
    ],

    // An empty pilot list admits nobody unless SMS is explicitly released to
    // all workspaces. Paid-plan limits and recipient permission still apply.
    'pilot_workspace_ids' => array_values(array_filter(
        array_map('trim', explode(',', (string) env('FORMY_MESSAGING_PILOT_WORKSPACE_IDS', ''))),
        static fn (string $id): bool => ctype_digit($id) && (int) $id > 0,
    )),

    /*
    | Region used to interpret phone numbers typed without a country code.
    | An Israeli user types 052-1234567 and means +972521234567; parsing that
    | as anything else silently sends to a stranger in another country.
    */
    'default_region' => env('FORMY_MESSAGING_DEFAULT_REGION', 'IL'),

    // Provisioning credentials does not select or activate a messaging driver.
    'micropay' => [
        'api_token' => env('MICROPAY_API_TOKEN'),
        'sender' => env('MICROPAY_SMS_FROM'),
        'sender_approved' => (bool) env('MICROPAY_SENDER_APPROVED', false),
        'timeout_seconds' => (int) env('MICROPAY_TIMEOUT_SECONDS', 10),
    ],

    'meta' => [
        'access_token' => env('META_WHATSAPP_ACCESS_TOKEN'),
        'app_secret' => env('META_WHATSAPP_APP_SECRET'),
        'verify_token' => env('META_WHATSAPP_WEBHOOK_VERIFY_TOKEN'),
        'app_id' => env('META_WHATSAPP_APP_ID'),
        'waba_id' => env('META_WHATSAPP_WABA_ID'),
        'phone_number_id' => env('META_WHATSAPP_PHONE_NUMBER_ID'),
        'sender' => env('META_WHATSAPP_FROM'),
        'sender_ready' => (bool) env('META_WHATSAPP_SENDER_READY', false),
        'graph_version' => env('META_WHATSAPP_GRAPH_VERSION', 'v26.0'),
        'timeout_seconds' => (int) env('META_WHATSAPP_TIMEOUT_SECONDS', 10),
        'invitation_template' => env('META_WHATSAPP_INVITATION_TEMPLATE'),
        'authentication_template' => env('META_WHATSAPP_AUTHENTICATION_TEMPLATE'),
        // The account welcome: a utility template with a VIDEO header, two
        // body parameters and a dynamic URL button. Approved in WhatsApp
        // Manager as formy_account_welcome; see the onboarding doc.
        'welcome_template' => env('META_WHATSAPP_WELCOME_TEMPLATE'),
        'template_language' => env('META_WHATSAPP_TEMPLATE_LANGUAGE', 'he'),
        // Shared-sender authentication requires a separate policy decision.
        'authentication_enabled' => (bool) env('META_WHATSAPP_AUTHENTICATION_ENABLED', false),
        'authentication_ttl_seconds' => (int) env('META_WHATSAPP_AUTHENTICATION_TTL_SECONDS', 60),
        'authentication_ttl_confirmed' => (bool) env('META_WHATSAPP_AUTHENTICATION_TTL_CONFIRMED', false),
    ],

    'twilio' => [
        'account_sid' => env('TWILIO_ACCOUNT_SID'),
        'auth_token' => env('TWILIO_AUTH_TOKEN'),

        // Sender for plain SMS. Either an E.164 number or, for Israeli
        // alphanumeric sender IDs, a short brand string.
        'sms_from' => env('TWILIO_SMS_FROM'),

        // WhatsApp sender, E.164 and WITHOUT the "whatsapp:" prefix — the
        // driver adds it. Storing the prefix here is a common configuration
        // error that produces "whatsapp:whatsapp:+972...".
        'whatsapp_from' => env('TWILIO_WHATSAPP_FROM'),

        // WhatsApp requires a pre-approved template for messages sent outside
        // a 24-hour customer-service window. A signing invitation is always
        // business-initiated, so it always needs one.
        'whatsapp_template_sid' => env('TWILIO_WHATSAPP_TEMPLATE_SID'),

        // A one-time code must be sent under a template in WhatsApp's
        // *authentication* category, not the utility template a signing
        // invitation uses: authentication templates are the only ones Meta
        // lets carry a code, and they forbid the URL the invite template
        // carries. Sending an OTP through the invite template gets the message
        // rejected, so this is a separate SID rather than a reuse.
        //
        // Leaving it unset disables WhatsApp for one-time codes entirely, and
        // that is deliberate. TwilioProvider resolves a null templateSid to
        // `whatsapp_template_sid` above — the invite template, which takes four
        // variables and carries a signing URL — so "no OTP template" must mean
        // "do not use WhatsApp", not "send without a template".
        // SignerIdentityVerifier::phoneChannelUsable() enforces that and falls
        // back to email. SMS is unaffected: it is never templated.
        'whatsapp_otp_template_sid' => env('TWILIO_WHATSAPP_OTP_TEMPLATE_SID'),

        'status_callback_url' => env('TWILIO_STATUS_CALLBACK_URL'),

        'timeout_seconds' => (int) env('TWILIO_TIMEOUT_SECONDS', 10),
    ],

    /*
    | GREEN-API — WhatsApp through a linked WhatsApp account.
    |
    | Retained for legacy installations; new Formy deployments use Meta
    | directly. WhatsApp only; it cannot send SMS, and the driver
    | reports the SMS channel as unsupported rather than pretending otherwise.
    |
    | `api_token` is a live credential AND a path segment of every request URL,
    | so it must come from the environment and must never be written to a log
    | (GreenApiProvider redacts it). Rotate it in the GREEN-API console if it is
    | ever pasted somewhere it should not be.
    |
    | To go live: FORMY_MESSAGING_DRIVER=green_api plus the four values below.
    */
    'green_api' => [
        'api_url' => env('GREEN_API_URL'),
        // Media uploads use a separate host on GREEN-API. Unused today — we
        // send text only — but kept here so the credential set stays whole.
        'media_url' => env('GREEN_API_MEDIA_URL'),
        'instance_id' => env('GREEN_API_INSTANCE_ID'),
        'api_token' => env('GREEN_API_TOKEN'),
        'timeout_seconds' => (int) env('GREEN_API_TIMEOUT_SECONDS', 10),
    ],

    /*
    | Per-workspace hourly ceiling on non-email messages.
    |
    | Separate from, and much tighter than, the email invitation cap: SMS and
    | WhatsApp cost real money per message, so a runaway loop or an abused
    | public form burns budget rather than only reputation.
    */
    'abuse' => [
        'max_messages_per_workspace_per_hour' => (int) env(
            'FORMY_MESSAGING_MAX_PER_WORKSPACE_PER_HOUR',
            100
        ),
    ],

    /*
    | Formy messaging its own account holders (the WhatsApp welcome).
    |
    | No workspace pays for these, so no workspace ceiling applies. This is the
    | platform's own backstop, counted per clock hour before Meta is called,
    | above the hourly and daily caps the admin screen sets for the welcome.
    */
    'account_welcome' => [
        'max_per_hour' => (int) env('FORMY_WHATSAPP_WELCOME_MAX_PER_HOUR', 500),
    ],
];
