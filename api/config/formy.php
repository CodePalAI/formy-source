<?php

return [
    'pricing_enabled' => env('PRICING_ENABLED'),

    /*
    |--------------------------------------------------------------------------
    | Signature-form trial
    |--------------------------------------------------------------------------
    |
    | A Free account gets `days` of `tier` the first time it has a public form
    | that collects signatures, then drops back to Free: a reverse trial, no
    | card and nothing to cancel. One per account, ever. The lifecycle runs
    | through the manual-grant machinery; see App\Service\Plans\PlanTrialService.
    |
    | Deliberately not in config/plans.php. The native entitlement manifest
    | fingerprints the whole `plans` config, so adding or changing a key there
    | invalidates the sealed entitlement epoch until an operator re-seals it
    | under maintenance (`native-entitlements:advance`), and every entitlement
    | scope (file reads, signing reminders, new-subscription listeners) throws
    | until then. These settings decide when a grant is written, not how an
    | entitlement is computed, so they live here.
    |
    */
    'plan_trial' => [
        'enabled' => (bool) env('FORMY_PLAN_TRIAL_ENABLED', true),
        'tier' => env('FORMY_PLAN_TRIAL_TIER', 'basic'),
        'days' => (int) env('FORMY_PLAN_TRIAL_DAYS', 14),
        // `hybrid` (default): publishing a public signature form starts the
        // trial by itself, and the plan walls, the sidebar and the quota emails
        // still offer it to every other eligible account. `offer`: nothing
        // starts unasked; the owner starts it from the offer (POST
        // /plan-trial/start). `auto`: publishing starts it and nothing offers
        // it. Any other value means `offer`.
        'start' => env('FORMY_PLAN_TRIAL_START', 'hybrid'),
    ],

    /*
    |--------------------------------------------------------------------------
    | Form Mail Locale
    |--------------------------------------------------------------------------
    |
    | Locale used to render form notification emails and the stored subject /
    | body defaults of the managed submission copy. Deliberately independent
    | of `app.locale`, which middleware rewrites per request: the copy is
    | authored once at configure time and rendered later by a queued job, so
    | both halves must agree on a locale that does not depend on whoever
    | happened to make the request.
    |
    */
    'mail_locale' => env('FORMY_MAIL_LOCALE', 'he'),

    /*
    |--------------------------------------------------------------------------
    | Current Actor Provider
    |--------------------------------------------------------------------------
    |
    | Selects how the current actor is resolved for `resolve.actor` middleware.
    | - auth: use existing JWT/Sanctum-authenticated user context
    | - local: use deterministic seeded local actor (no login flow)
    |
    */
    'actor_provider' => env('FORMY_ACTOR_PROVIDER', 'auth'),

    /*
    |--------------------------------------------------------------------------
    | Legacy MVP Mode Flag
    |--------------------------------------------------------------------------
    |
    | Retained temporarily for backward compatibility with legacy clients.
    | Route-surface gating now always uses the full API surface.
    |
    */
    'mvp_mode' => env('FORMY_MVP_MODE', false),

    /*
    |--------------------------------------------------------------------------
    | Dashboard Full Mode (Phase 5)
    |--------------------------------------------------------------------------
    |
    | Orthogonal to `mvp_mode`. When enabled, the Hebrew OpnForm-parity
    | dashboard exposes its full-product surfaces (workspace creation,
    | account/workspace settings modals, trash, sidebar entries) without
    | flipping `mvp_mode` globally (which gates API routes, homepage routing,
    | and admin visibility). Keep `mvp_mode=true` in MVP deployments and
    | toggle this flag independently to stage dashboard-only enablement.
    |
    */
    'dashboard_full_mode' => env('FORMY_DASHBOARD_FULL_MODE', true),

    /*
    |--------------------------------------------------------------------------
    | MVP Throttle Profile
    |--------------------------------------------------------------------------
    */
    'mvp_throttle' => [
        'forms' => [
            'create_per_minute' => (int) env('FORMY_MVP_THROTTLE_FORMS_CREATE_PER_MINUTE', 10),
            'update_per_minute' => (int) env('FORMY_MVP_THROTTLE_FORMS_UPDATE_PER_MINUTE', 120),
            'duplicate_per_minute' => (int) env('FORMY_MVP_THROTTLE_FORMS_DUPLICATE_PER_MINUTE', 20),
            'delete_per_minute' => (int) env('FORMY_MVP_THROTTLE_FORMS_DELETE_PER_MINUTE', 10),
            'workspace_update_per_minute' => (int) env('FORMY_MVP_THROTTLE_FORMS_WORKSPACE_UPDATE_PER_MINUTE', 10),
        ],
        'dashboard' => [
            'write_per_minute' => (int) env('FORMY_MVP_THROTTLE_DASHBOARD_WRITE_PER_MINUTE', 60),
        ],
        'workspaces' => [
            'create_per_minute' => (int) env('FORMY_MVP_THROTTLE_WORKSPACES_CREATE_PER_MINUTE', 10),
        ],
    ],

    /*
    |--------------------------------------------------------------------------
    | Mobile Editor Nudge
    |--------------------------------------------------------------------------
    |
    | "Carry on editing from a computer", sent when a form editor is opened on a
    | phone. The client requests it on every editor mount, so the window below
    | is what stops one afternoon of phone visits from becoming a thread of
    | identical emails. Per person, per form. Set to 0 to send every time.
    |
    */
    'mobile_editor_email' => [
        'cooldown_hours' => (int) env('FORMY_MOBILE_EDITOR_EMAIL_COOLDOWN_HOURS', 24),
        'per_hour' => (int) env('FORMY_MOBILE_EDITOR_EMAIL_PER_HOUR', 20),
    ],

    /*
    |--------------------------------------------------------------------------
    | Save And Continue Later
    |--------------------------------------------------------------------------
    |
    | "שמירה והמשך אחר כך": a respondent's answers saved on the server, and a
    | link emailed to them that reopens the draft on any device. A link lives
    | `link_ttl_days`, counted from the last save. A draft that exists only
    | because of its link is purged a day after its last link stops working;
    | the link row stays `keep_expired_days` longer, so an old link still says
    | "expired" instead of "no such link".
    |
    | The hourly limits bound how far a public form can be used to send mail,
    | per address, per network address and per form. They count only saves
    | that send a link: saving again to the same address sends nothing.
    | `open_per_minute` is per network address, against guessing tokens.
    |
    */
    'save_for_later' => [
        'link_ttl_days' => (int) env('FORMY_SAVE_FOR_LATER_LINK_TTL_DAYS', 30),
        'keep_expired_days' => (int) env('FORMY_SAVE_FOR_LATER_KEEP_EXPIRED_DAYS', 30),
        'per_email_per_hour' => (int) env('FORMY_SAVE_FOR_LATER_PER_EMAIL_PER_HOUR', 5),
        'per_ip_per_hour' => (int) env('FORMY_SAVE_FOR_LATER_PER_IP_PER_HOUR', 60),
        'per_form_per_hour' => (int) env('FORMY_SAVE_FOR_LATER_PER_FORM_PER_HOUR', 300),
        'open_per_minute' => (int) env('FORMY_SAVE_FOR_LATER_OPEN_PER_MINUTE', 20),
    ],

    /*
    |--------------------------------------------------------------------------
    | Throttle Profile
    |--------------------------------------------------------------------------
    */
    'throttle' => [
        // Per endpoint and principal; independent from tighter action-specific limits.
        'api_authenticated_per_minute' => (int) env('FORMY_THROTTLE_API_AUTHENTICATED_PER_MINUTE', 600),
        'api_guest_per_minute' => (int) env('FORMY_THROTTLE_API_GUEST_PER_MINUTE', 600),
        'admin_per_minute' => (int) env('FORMY_THROTTLE_ADMIN_PER_MINUTE', 600),
        // Per IP, across the whole public /oauth group (redirect, callback and
        // widget callback). Sized so a person retrying a blocked popup, or an
        // office sharing one egress IP, is never the one who hits it.
        'oauth_per_minute' => (int) env('FORMY_THROTTLE_OAUTH_PER_MINUTE', 30),
    ],

    /*
    |--------------------------------------------------------------------------
    | Local Actor Settings
    |--------------------------------------------------------------------------
    */
    'local_actor' => [
        'email' => env('FORMY_LOCAL_ACTOR_EMAIL', 'local@formy.test'),
    ],
    /*
    |--------------------------------------------------------------------------
    | Public Registration Override
    |--------------------------------------------------------------------------
    |
    | OpnForm gates public sign-up on `app.self_hosted` (default true), which
    | also flips ~15 other behaviors (Stripe billing, telemetry, official
    | templates, scheduler command, Google One-Tap, etc.). When operating a
    | self-hosted Formy instance that nonetheless wants open public sign-up
    | (e.g. an internal SaaS), enabling this flag overrides only the
    | registration gates without touching the other self-hosted defaults.
    |
    | When false (default), behavior matches upstream OpnForm: registration
    | in self-hosted mode is restricted to invited users + the first setup
    | user. When true, `/register` is reachable, the API accepts new sign-ups,
    | and the login page exposes a "Sign Up" link.
    |
    */
    'allow_public_registration' => (bool) env('FORMY_ALLOW_PUBLIC_REGISTRATION', false),

    /*
    |--------------------------------------------------------------------------
    | Mobile Number at Registration
    |--------------------------------------------------------------------------
    |
    | `off`: no phone is asked for or stored at sign-up.
    | `optional`: the register form offers the field; leaving it empty is fine.
    | `required`: every new account needs a mobile number. Credentials sign-ups
    |             give it on the form; OAuth sign-ups are held at the phone step
    |             until they do. Accounts that existed before are never held.
    |
    | Read through App\Service\Auth\RegistrationPolicy::phoneMode(), which
    | answers `off` on an instance that does not sign up the public. `optional`
    | is the safety valve if the required step ever needs to come off quickly.
    |
    */
    'registration_phone' => env('FORMY_REGISTRATION_PHONE', 'off'),

    /*
    | Every new form starts with one email to its owner on each new response
    | (App\Service\Forms\DefaultOwnerNotification). Existing forms are never
    | changed. Off only for an install that cannot send mail.
    */
    'forms' => [
        'default_owner_notification' => (bool) env('FORMY_DEFAULT_OWNER_NOTIFICATION', true),
    ],

    /*
    |--------------------------------------------------------------------------
    | Email Verification Code
    |--------------------------------------------------------------------------
    |
    | Publishing a form requires a verified email address. The signed link sent
    | at registration remains the primary way to verify, but it is the wrong
    | shape at the moment of publishing: the author is looking at Formy, and the
    | link asks them to leave, find a mail client, and come back. That round
    | trip is where first forms were lost — the form stayed a draft, the link
    | they shared was dead, and they blamed the product.
    |
    | So the publish gate offers a code instead: six digits they can read and
    | retype without leaving the page. Both paths end at the same place, so a
    | user who ignores the code and clicks the link later is simply verified.
    |
    | Sized like the signer OTP in `config/signature.php`, which solves the same
    | problem — see App\Service\Auth\EmailVerificationCodeService for why the
    | attempt counter and the pinned expiry both matter.
    |
    */
    'email_verification_code' => [
        'length' => (int) env('FORMY_EMAIL_VERIFICATION_CODE_LENGTH', 6),
        'ttl_seconds' => (int) env('FORMY_EMAIL_VERIFICATION_CODE_TTL_SECONDS', 900),
        // The code a verification email carries beside its link lives as long
        // as the link, so the welcome email's code can be typed whenever the
        // author first publishes that day.
        'mail_ttl_seconds' => (int) env('FORMY_EMAIL_VERIFICATION_MAIL_CODE_TTL_SECONDS', 86400),
        // Wrong guesses allowed before the code is destroyed.
        'max_attempts' => (int) env('FORMY_EMAIL_VERIFICATION_CODE_MAX_ATTEMPTS', 5),
        // Cumulative wrong guesses per identity, across however many codes.
        // Requesting a fresh code resets `max_attempts` but never this, so
        // "request, guess five times, repeat" is bounded rather than unbounded.
        'max_failures' => (int) env('FORMY_EMAIL_VERIFICATION_CODE_MAX_FAILURES', 20),
        'failure_window_seconds' => (int) env('FORMY_EMAIL_VERIFICATION_CODE_FAILURE_WINDOW_SECONDS', 3600),
        // Minimum seconds between code requests for the same address.
        'resend_cooldown_seconds' => (int) env('FORMY_EMAIL_VERIFICATION_CODE_RESEND_COOLDOWN_SECONDS', 30),
    ],

    /*
    |--------------------------------------------------------------------------
    | Managed Mail Transport
    |--------------------------------------------------------------------------
    |
    | The hosted formy.co.il runs with SELF_HOSTED=true (see
    | `allow_public_registration` above), but unlike a real self-hosted
    | instance its outbound mail leaves through Formy's own SES account, which
    | may only send as verified identities. Upstream OpnForm lets a form owner
    | set an arbitrary "sender email" on the email integration and uses it as
    | the From verbatim, which is correct when the operator owns the relay and
    | fatal when they do not: SES rejects the whole message with "Email address
    | is not verified", so every notification for that form silently fails.
    |
    | Enable this flag on deployments where tenants share the platform's mail
    | transport. User-supplied From addresses are then only honored when we can
    | actually send as them - i.e. the workspace brought its own SMTP, or the
    | address is on the platform's own sending domain. Off by default so real
    | self-hosted installs keep upstream behavior.
    |
    */
    'managed_mail_transport' => (bool) env('FORMY_MANAGED_MAIL_TRANSPORT', false),

    /*
    |--------------------------------------------------------------------------
    | Scheduler Monitoring
    |--------------------------------------------------------------------------
    |
    | Which scheduled commands get a native Sentry Cron Monitor. Sentry bills
    | these per monitor *seat*, and exceeding the seat count does not degrade
    | gracefully: the surplus monitors are switched to `disabled` and their
    | check-ins are rejected `over_quota`, which looks identical to healthy
    | silence. Wiring `->sentryMonitor()` onto all ten commands left nine of
    | them disabled and unmonitored while the test enforcing monitoring stayed
    | green.
    |
    | So the list is capped at the seats actually owned, and the seat is spent on
    | `scheduler:watchdog` — the command that reports all the others. Monitoring
    | it covers both failure modes at once: a dead scheduler stops its check-ins,
    | and a watchdog that silently stopped being scheduled is no longer invisible.
    | Every other command is covered by the watchdog through the error channel,
    | which is not seat-limited.
    |
    | The seat used to sit on the every-minute SES command for faster detection.
    | That cost ~29,600 check-ins a week against a cron quota shared with six
    | sibling projects, and 26% of them were rejected `over_quota` — the same
    | silent failure described above, plus it starved the siblings. Hourly costs
    | ~336 a week and always lands; the trade is detection latency, up to ~75
    | minutes instead of ~10.
    |
    | Buying more seats is a two-line change: add the command here and it gets a
    | native monitor instead of watchdog coverage.
    |
    */
    'scheduler' => [
        'native_monitors' => array_values(array_filter(array_map(
            'trim',
            explode(',', (string) env('FORMY_SENTRY_CRON_MONITORS', 'scheduler:watchdog'))
        ))),
    ],

    /*
    |--------------------------------------------------------------------------
    | Queue Watchdog
    |--------------------------------------------------------------------------
    |
    | How long a dispatched heartbeat may go unprocessed before the queue is
    | reported as stalled. See App\Service\Observability\QueueWatchdog.
    |
    | 15 minutes against a 5-minute sweep is two full cycles of grace, so a
    | worker restart, a rolling deploy or a long job holding the worker briefly
    | never alerts. It is still well inside the window that matters: every
    | verification email is queued, so this bounds how long sign-ups can go
    | unverified before someone is told.
    |
    */
    'queue_watchdog' => [
        'stall_after_seconds' => (int) env('FORMY_QUEUE_STALL_AFTER_SECONDS', 900),
    ],

    /*
    |--------------------------------------------------------------------------
    | Computed Fields (Phase 5 rollout)
    |--------------------------------------------------------------------------
    |
    | Server-authoritative arithmetic computed fields. Off by default during
    | internal dogfood. When false, `ComputedFieldResolver::resolveForForm()`
    | short-circuits to an empty array so submissions never overwrite client
    | values, the integrity snapshot is not persisted, and payment-intent
    | amount resolution treats `{token}` references against client-only data.
    | The block type and editor textarea remain visible so authors can still
    | shape the form ahead of the flip.
    |
    */
    'computed_fields' => (bool) env('FORMY_COMPUTED_FIELDS', false),

    /*
    |--------------------------------------------------------------------------
    | Guest AI
    |--------------------------------------------------------------------------
    |
    | Deployment intent for the anonymous PDF/photo → form converter. This
    | switch is intentionally insufficient on its own: GuestAiAvailability
    | also requires provider credentials, a verifiable reCAPTCHA and the
    | code-level readiness gate (`CAPABILITY_HANDOFF_READY`), true since the
    | go-live was approved.
    |
    | The rest are the converter's limits. Every one is a default until the
    | token-cost numbers from `formy:ai-usage-report --guest=only` are
    | approved; see App\Service\AI\Guest\GuestAiConversions.
    |
    */
    'guest_ai' => [
        'enabled' => (bool) env('FORMY_GUEST_AI_ENABLED', false),

        // Unset: the authoring model. A cheaper one only after it passes the
        // Hebrew-scan evaluation.
        'model' => env('FORMY_GUEST_AI_MODEL') ?: null,
        'logic_pass' => (bool) env('FORMY_GUEST_AI_LOGIC_PASS', true),

        // The guest reads the result for `preview_minutes`; whoever signs up
        // or logs in may claim it until `claim_minutes` after it was made.
        'preview_minutes' => max(1, (int) env('FORMY_GUEST_AI_PREVIEW_MINUTES', 30)),
        'claim_minutes' => max(1, (int) env('FORMY_GUEST_AI_CLAIM_MINUTES', 60)),

        // An unclaimed conversion's result is wiped when its claim window
        // closes. What is left - that it happened, how it ended and how long
        // it took, with no file, file name, form, IP or device - is deleted
        // after this many days: by default, as long as the usage log keeps
        // what it cost (ai_usage.retention_days).
        'record_retention_days' => max(1, (int) env('FORMY_GUEST_AI_RECORD_RETENTION_DAYS', env('AI_USAGE_RETENTION_DAYS', 395))),

        // One file, PDF/JPG/PNG, read whole or not at all.
        'max_kilobytes' => max(1, (int) env('FORMY_GUEST_AI_MAX_KB', 5120)),
        'max_pages' => max(1, (int) env('FORMY_GUEST_AI_MAX_PAGES', 3)),

        // Per device (a random id the browser keeps) and per IP address (an
        // IPv6 /64), per Israel day; the IP limit is the roomier one because
        // mobile carriers put many people behind one address. The burst limit
        // counts attempts, accepted or not.
        'per_device_daily' => max(1, (int) env('FORMY_GUEST_AI_PER_DEVICE_DAILY', 2)),
        'per_ip_daily' => max(1, (int) env('FORMY_GUEST_AI_PER_IP_DAILY', 10)),
        'per_ip_burst' => max(1, (int) env('FORMY_GUEST_AI_PER_IP_BURST', 3)),
        'burst_minutes' => max(1, (int) env('FORMY_GUEST_AI_BURST_MINUTES', 10)),

        // Across all guests, per Israel day. The dollar budget reads spend
        // from the usage log and holds `reserve_usd` for each conversion that
        // has not finished yet.
        'daily_conversions' => max(0, (int) env('FORMY_GUEST_AI_DAILY_CONVERSIONS', 100)),
        'daily_budget_usd' => max(0.0, (float) env('FORMY_GUEST_AI_DAILY_BUDGET_USD', 15)),
        'reserve_usd' => max(0.0, (float) env('FORMY_GUEST_AI_RESERVE_USD', 0.30)),
        'timezone' => 'Asia/Jerusalem',

        // Waiting guest jobs past which a new conversion is refused, and how
        // many may run at once. Guests queue behind every paying author: the
        // shared worker reads `queue` after `default`.
        'max_pending' => max(1, (int) env('FORMY_GUEST_AI_MAX_PENDING', 10)),
        'concurrency' => max(1, (int) env('FORMY_GUEST_AI_CONCURRENCY', 1)),
        'queue' => env('FORMY_GUEST_AI_QUEUE', 'ai-guest'),

        // The consent text the widget shows. A request must name this version,
        // so a page cached with older wording cannot submit under it.
        'consent_version' => env('FORMY_GUEST_AI_CONSENT_VERSION', '2026-10-17'),

        // Hostnames a reCAPTCHA token may have been solved on. Empty: the
        // host of FRONT_URL.
        'captcha_hostnames' => array_values(array_filter(array_map(
            'trim',
            explode(',', (string) env('FORMY_GUEST_AI_CAPTCHA_HOSTNAMES', ''))
        ))),
    ],

    /*
    |--------------------------------------------------------------------------
    | Imported OpnForm V2 Features
    |--------------------------------------------------------------------------
    |
    | Optional upstream product surfaces remain disabled until each one has
    | completed Formy's Hebrew/RTL, plan, security, and product rollout review.
    |
    */
    'upstream_v2' => [
        'input_masks' => (bool) env('FORMY_V2_INPUT_MASKS', false),
        'select_option_images' => (bool) env('FORMY_V2_SELECT_OPTION_IMAGES', false),
        'sdk_bridge' => (bool) env('FORMY_V2_SDK_BRIDGE', false),
        'auto_next' => (bool) env('FORMY_V2_AUTO_NEXT', false),
        'overlay_scrollbars' => (bool) env('FORMY_V2_OVERLAY_SCROLLBARS', false),
    ],

    /*
    |--------------------------------------------------------------------------
    | Homepage Sales Contact Form
    |--------------------------------------------------------------------------
    |
    | Powers the public "צרו קשר" section on the marketing homepage. Lets
    | prospects submit a brief, optionally with file attachments (specs,
    | screenshots, sample documents). Submissions are emailed to the
    | configured sales mailbox; if unset we fall back to the comma-separated
    | `ADMIN_EMAILS` list so deployments without a dedicated sales mailbox
    | still receive the leads instead of silently dropping them.
    |
    | Hard limits on attachment count and per-file size protect the public
    | endpoint from abuse and keep outbound mail well under common provider
    | size caps (10 MB × 5 ≈ 50 MB worst case before encoding).
    |
    */
    'sales' => [
        'recipient' => env('FORMY_SALES_EMAIL'),
        // Keyed requests fail closed when disabled; legacy callers are unchanged.
        // Replay is bounded to 900 seconds, not durable or exactly-once delivery.
        'retry_enabled' => (bool) env('FORMY_SALES_RETRY_ENABLED', true),
        // An email to the sales mailbox about an hour after a non-paying
        // account opens checkout (or fails to pay) and leaves, so a personal
        // note can go out while they are still deciding. Internal only: the
        // customer is never emailed. See `formy:abandoned-checkout-alerts`.
        'abandoned_checkout_alert' => [
            'enabled' => (bool) env('FORMY_ABANDONED_CHECKOUT_ALERT_ENABLED', true),
            // Counted from the account's last checkout activity, not from the
            // first open, so nobody is reported while still on the page.
            'delay_minutes' => max(1, (int) env('FORMY_ABANDONED_CHECKOUT_ALERT_DELAY_MINUTES', 60)),
        ],
        'max_attachments' => (int) env('FORMY_SALES_MAX_ATTACHMENTS', 5),
        'max_attachment_kb' => (int) env('FORMY_SALES_MAX_ATTACHMENT_KB', 10240),
        'allowed_mime_types' => [
            'application/pdf',
            'application/msword',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/vnd.ms-excel',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'application/vnd.ms-powerpoint',
            'application/vnd.openxmlformats-officedocument.presentationml.presentation',
            'application/zip',
            'application/x-zip-compressed',
            'image/jpeg',
            'image/png',
            'image/gif',
            'image/webp',
            'image/svg+xml',
            'text/plain',
            'text/csv',
        ],
    ],

    /*
    |--------------------------------------------------------------------------
    | Nonprofit / Student Discount Requests
    |--------------------------------------------------------------------------
    |
    | Registered nonprofits and students ask for the 50% discount in the app,
    | with a proof document, before they pay. A moderator approves or rejects
    | the request; once approved, the checkout opens with the Paddle discount
    | (`pricing.discount_id`) already on the transaction. See
    | App\Service\Billing\DiscountEligibility.
    |
    | Kept here rather than in config/pricing.php on purpose: the native
    | entitlement manifest fingerprints the pricing blocks, and nothing about
    | a discount changes what a plan entitles.
    |
    | Proof files are personal data. They are kept for `proof_retention_days`
    | after the decision, and a request nobody decides lapses, with its file,
    | after `pending_expiry_days`. The internal notification goes to the
    | sales mailbox above (falling back to `ADMIN_EMAILS`) and never carries
    | the file.
    |
    */
    'discount_requests' => [
        'proof_retention_days' => (int) env('FORMY_DISCOUNT_PROOF_RETENTION_DAYS', 30),
        'pending_expiry_days' => (int) env('FORMY_DISCOUNT_PENDING_EXPIRY_DAYS', 60),
        'max_proof_kb' => (int) env('FORMY_DISCOUNT_MAX_PROOF_KB', 10240),
        // Submissions per account in a rolling window, withdrawals included,
        // so the queue cannot be flooded with retries.
        'max_submissions' => 3,
        'submission_window_days' => 30,
    ],

    /*
    |--------------------------------------------------------------------------
    | Content Moderation / Abuse Reports
    |--------------------------------------------------------------------------
    |
    | Recipient for the public "report offensive content" form (linked from
    | every public form footer via /report-content and from the site footer
    | via /report-abuse). When unset, AbuseReportController falls back to the
    | comma-separated `ADMIN_EMAILS` list so reports are never silently
    | dropped. Set `FORMY_MODERATION_EMAIL` to route reports to a dedicated
    | mailbox (e.g. support@formy.co.il).
    |
    */
    'moderation' => [
        'recipient' => env('FORMY_MODERATION_EMAIL'),
    ],

    /*
    |--------------------------------------------------------------------------
    | Integration Requests
    |--------------------------------------------------------------------------
    |
    | Recipient for the in-app "we could not find the integration we need"
    | form in the integration catalogue. Product demand, not support traffic,
    | so it defaults to Formy's integration inbox. An explicitly empty value
    | falls back to the comma-separated `ADMIN_EMAILS` list.
    |
    */
    'integrations' => [
        'request_recipient' => env('FORMY_INTEGRATION_REQUESTS_EMAIL', 'tomer@formy.co.il'),
    ],

    /*
    |--------------------------------------------------------------------------
    | Support Mailbox
    |--------------------------------------------------------------------------
    |
    | Human-facing support address. Email uses a valid
    | FORMY_EMAIL_SENDER_CONTACT first, then this address. Managed Formy mail
    | uses a replyable From; other deployments keep their configured sender.
    | The help footer invites replies only when they reach support alone.
    | Matches the address published on /about, /terms-conditions and
    | /refund-policy in the client.
    |
    */
    'support_email' => env('FORMY_SUPPORT_EMAIL', 'support@formy.co.il'),
    'support' => [
        'retry_enabled' => (bool) env('FORMY_SUPPORT_RETRY_ENABLED', true),
    ],

    /*
    |--------------------------------------------------------------------------
    | Repeatable Field Groups ("רשימת פריטים")
    |--------------------------------------------------------------------------
    |
    | Deployment switch for the repeatable-group block: one field that a
    | respondent can add several entries to in a single fill, and that can fan
    | a single response out into one reporting row per entry.
    |
    | Off means the block is not offered in the editor, is not produced by AI
    | generation, and cannot be saved. It deliberately does NOT hide groups
    | that already exist on saved forms: a deployment switch is an authoring
    | control, and silently dropping a field a respondent is mid-way through
    | answering would lose real data. Turning it off stops new ones being
    | created; it does not retroactively break published forms.
    |
    */
    'repeatable_groups' => [
        'enabled' => (bool) env('FORMY_REPEATABLE_GROUPS_ENABLED', true),
    ],

    /*
    |--------------------------------------------------------------------------
    | Item-row spreadsheet delivery
    |--------------------------------------------------------------------------
    |
    | The operational stop switch for writing line items to customers' Google
    | Sheets. Separate from the authoring switch above on purpose: authoring
    | controls whether new groups can be built, this controls whether Formy
    | calls Google at all, and an incident needs the second without the first.
    |
    | Suspending retains work rather than discarding it. Deliveries stay
    | pending with their frozen answers and are sent by the recovery sweep once
    | it is turned back on, because an operator reaching for this during a
    | Google outage is preventing bad writes, not throwing away the responses
    | that arrive during it.
    |
    */
    'sheets_item_rows' => [
        'delivery_suspended' => (bool) env('FORMY_SHEETS_ITEM_ROW_DELIVERY_SUSPENDED', false),
    ],

    /*
    |--------------------------------------------------------------------------
    | Editorial approval
    |--------------------------------------------------------------------------
    |
    | Tomer Gal (CTO) approved publishing Formy's content on 2026-10-16 and
    | asked that everything then waiting for manual review be approved too,
    | including the AI-generated and AI-translated catalog templates. The
    | read-only `formy:template-editorial-inventory` reports this approval for
    | each template. It records an approval for publication, not a manual
    | fact-check, and it never gates publishing. The decision and its limits:
    | docs/seo/decision-log/2026-10-16-tomer-authorship-standing-approval.md
    |
    */
    'editorial' => [
        'standing_approval' => [
            'approved_by' => 'Tomer Gal (CTO)',
            'date' => '2026-10-16',
            'approval' => 'approved by Tomer Gal (CTO) — standing approval, 2026-10-16',
            'decision' => 'docs/seo/decision-log/2026-10-16-tomer-authorship-standing-approval.md',
        ],
    ],
];
