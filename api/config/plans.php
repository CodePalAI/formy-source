<?php

/*
|--------------------------------------------------------------------------
| Formy Plan Matrix
|--------------------------------------------------------------------------
|
| Single source of truth for tier-based product limits and feature gates.
| Anchored to the Israeli market (Free entry, five-tier
| Free → Lite → Basic → Pro → Unlimited ladder) and consumed by the backend Workspace /
| Form / FormPolicy / Request layers as well as by the public feature-flags
| endpoint, so the frontend renders the same numbers it gets enforced
| against. All monetary values are presented in ILS on the marketing surface
| but never used as billing input — Paddle catalog price IDs live in
| `config/pricing.php`.
|
| Numeric limits use `null` to mean "unlimited". Boolean feature flags are
| explicit so a missing key fails closed via PlanPolicy::feature().
|
| Ladder revision — August 2026 (docs/competitive/pricing-proposal-2026-08.md):
| the meter is *signed documents*, so forms and unsigned responses are given
| away without limit above Free. `signed_submissions_limit` is a **monthly**
| allowance on every tier; an annual subscriber receives twelve of them pooled
| across the year (see PlanPolicy::signedSubmissionsAllowance). That is the fix
| for the defect where a monthly subscriber drew a full annual allowance.
|
| One document is one unit however many people sign it. Chain *length* is a
| separate, visible axis (`max_signing_steps`), which is where a multi-party
| workflow is charged — never twice, once through a cap the buyer sees before
| paying and again through a meter they discover by hitting it. This matches
| how the local market meters (2SIGN and easy2sign both count document sends,
| not signers) and is what pricing-proposal-2026-08.md §4 specifies.
|
*/

return [

    'default_tier' => 'free',

    'currency' => env('FORMY_PLAN_CURRENCY', 'ILS'),

    /*
    | Ordinal tier ladder (ascending). Used by PlanPolicy to compare tiers
    | (e.g. "is this workspace at least Basic?") and to render the pricing grid
    | left→right. The top tier keeps the internal key `enterprise` for billing /
    | admin back-compat while it is displayed to users as "Unlimited".
    */
    'tier_order' => ['free', 'lite', 'basic', 'pro', 'enterprise'],

    /*
    |--------------------------------------------------------------------------
    | Seat overage
    |--------------------------------------------------------------------------
    |
    | Members beyond a tier's `included_seats` bundle are billed as `extra_user`
    | Paddle line items. The display price lives here so the pricing surface and
    | the seat-sync job quote the same number; the amount actually charged is
    | whatever the Paddle price id in `config/pricing.php` says.
    |
    | The bundle sizes are what keep the ladder coherent: buying seats must
    | never be cheaper than climbing a tier (Starter + 2 seats = ₪79 > Business
    | ₪74; Business + 7 seats = ₪249 > Pro ₪149).
    |
    */
    'extra_seat_price' => [
        // Priced so that buying seats never undercuts the next tier, which is
        // the whole point of the add-on (proposal §3 "upgrade coherence").
        // At ₪25 monthly a three-person team paid ₪85 on Lite against ₪89 for
        // Basic, so the cheaper choice was to stay put and buy seats.
        //   monthly: 35 + 2×29 = ₪93  > Basic ₪89   ·  89 + 7×29 = ₪292 > Pro ₪179
        //   yearly:  29 + 2×25 = ₪79  > Basic ₪74   ·  74 + 7×25 = ₪249 > Pro ₪149
        'monthly' => (float) env('FORMY_PLAN_EXTRA_SEAT_MONTHLY_DISPLAY', 29),
        'yearly' => (float) env('FORMY_PLAN_EXTRA_SEAT_YEARLY_DISPLAY', 25),
    ],

    /*
    |--------------------------------------------------------------------------
    | Tiers
    |--------------------------------------------------------------------------
    |
    | Each tier exposes a `limits` block (numeric quotas) and a `features`
    | block (boolean Pro/Enterprise gates). The Pro tier is what an active
    | `default` Paddle subscription unlocks; the Enterprise tier is reserved
    | for active Paddle Enterprise contracts and AppSumo/license records that
    | already carry richer limits via `User::activeLicense()`.
    |
    | ## Sizing `ai_generations_per_month`
    |
    | One meter covers every AI action: whole-form generation, add-a-field,
    | and each turn of the form assistant. The allowances were originally sized
    | when generation was the only spender — a handful per month was plenty,
    | because nobody generates thirty forms.
    |
    | The assistant changed the shape of that consumption. Editing a form is a
    | conversation: "add a phone field", "make it required", "move it up" is
    | three turns of one thought, and an author polishing a form spends ten
    | without noticing. Left at the old numbers the feature would have run out
    | precisely where it was meant to delight.
    |
    | The allowances are therefore sized in *edit turns*, not generations. An
    | edit turn is roughly a third of a generation's cost — one model call over
    | a bounded prompt, against generation's two calls (blueprint, then
    | conditional logic) with a whole form as output. Tripling the old figures
    | keeps the underlying spend about where it was while buying a month of
    | real editing: Lite's 100 is ~3 new forms plus ~10 editing sessions.
    |
    | These are still ratios, not a cost model. There is no per-token accounting
    | anywhere in this repo, so if AI spend becomes material the honest fix is
    | to measure it and re-derive these numbers rather than nudge them again.
    |
    */
    'tiers' => [

        'free' => [
            'name' => 'Free',
            'price' => [
                'monthly' => 0,
                'yearly' => 0,
            ],
            'limits' => [
                'workspaces' => 1,
                // Unlimited, like every tier above it. Forms cost nothing to
                // store or serve — the meter is signed documents — so a cap
                // here protected no margin and instead lost the one contest we
                // cannot win on features: a visitor who "just wants a Hebrew
                // form" comparing us against OpnForm, Tally, Fillout and Google
                // Forms, all of which give unlimited forms away. Free stays
                // bounded by the things that do cost money: signed documents,
                // storage, AI, and the branding a paid tier removes.
                'forms' => null,
                'submissions_per_month' => null, // retired: signed-submission meter replaces the monthly cap
                // A *monthly* allowance, not a lifetime one. A lifetime cap
                // converts a prospect into a permanently locked-out non-user;
                // a monthly allowance creates a recurring upgrade moment.
                'signed_submissions_limit' => 5,
                'signed_submissions_window' => 'month', // calendar month — Free has no billing period
                'fields_per_form' => 30,
                'file_size_bytes' => 5_000_000, // 5 MB per upload
                'workspace_storage_bytes' => 50_000_000, // 50 MB stored total
                'custom_domains' => 0,
                'team_seats' => 1,
                'included_seats' => 1,
                // Uniform across every tier, and equal to the deployment
                // ceiling in `AiRequestLimits::MAX_PROMPT_CHARS`.
                //
                // This used to rise with the tier (4K / 6K / 10K / 20K), which
                // metered the same resource twice: `ai_generations_per_month`
                // already caps how much AI an account can buy, and the marginal
                // cost of a longer prompt is a fraction of a cent against a
                // generation that is already paid for. What the length cap
                // actually selected for was care - the authors who arrive with
                // a written specification are the ones who hit it - and it hit
                // them at the moment they were most invested.
                'ai_prompt_chars' => 20_000,
                'ai_generations_per_month' => 10,
                // How many files may ride along with one AI request.
                //
                // Unlike the prompt length, this one does scale, because it
                // meters something real: every attachment is re-read on each
                // call, and a request carrying ten scans costs a multiple of
                // one carrying a sentence. Three is enough for the common
                // case - a form, its second page, and the logo - so the cap is
                // met by the accounts digitising a filing cabinet, which is the
                // work worth charging for. The combined byte ceiling in
                // `AiAttachmentTypes::MAX_TOTAL_KILOBYTES` applies on top.
                'ai_attachments_per_request' => 3,
                // Email delivery only. WhatsApp/SMS is where our marginal cost
                // lives, so it is the one channel Free does not get.
                'messaging_credits_per_month' => 0,
                'max_signing_steps' => 3,
            ],
            'features' => [
                // Available on every tier, metered by `ai_generations_per_month`
                // rather than gated: a free allowance is what makes the entry
                // point demonstrate the product instead of describing it.
                'ai_generation' => true,
                'secret_input' => false,
                'file_upload' => false,
                'seo_meta' => false,
                'redirect_url' => false,
                'database_fields_update' => false,
                'email_appearance' => false,
                'email_advanced_recipients' => false,
                'generated_ids' => false,
                'remove_branding' => false,
                'custom_code' => false,
                'custom_css' => false,
                'custom_smtp' => false,
                'partial_submissions' => false,
                'ip_tracking' => false,
                'protected_questionnaire' => false,
                'activity_log' => false,
                'document_studio' => false,
                'employee_onboarding' => false,
                'editable_submissions' => false,
                'pro_integrations' => false, // Slack, Discord, Telegram
                'morning_integration' => false,
                // Formy for Fireberry. Basic and up, like Morning; Free and Lite
                // workspaces connected from Fireberry run on the partner trial
                // (FireberryEntitlement) and lock softly after it.
                'fireberry_integration' => false,
                'drive_folder_routing' => false,
                'signing_flows' => true,
                // Repeatable field groups ("רשימת פריטים"). Paid from Basic up:
                // one group can fan a single response out into many reporting
                // rows, which is the shape a business needs and a casual form
                // never does.
                'repeatable_groups' => false,
                // Ungated capabilities, declared so they are enforceable and so
                // the entry card can state what the product actually does.
                'identity_verification' => true,
                'evidence_chain' => true,
                'contacts' => true,
                'bulk_send' => false,
                'phone_delivery' => false,
                'team_invites' => false,
                // Aggregation of the owner's *own* submissions, one block per
                // question. Free on every tier, and deliberately split out of
                // `analytics` below: a form with no way to read its answers is
                // not a finished product, and every rival we lose this visitor
                // to - Google Forms above all - shows response counts and
                // per-question charts for nothing. `analytics` remains paid
                // because it is a different thing: form views, completion and
                // drop-off rates, traffic breakdown - numbers about the form
                // rather than the answers.
                'response_summary' => true,
                'analytics' => false,
                'priority_support' => false,
                'sso' => false,
            ],
        ],

        'lite' => [
            'name' => 'Lite',
            'price' => [
                'monthly' => (float) env('FORMY_PLAN_LITE_MONTHLY_DISPLAY', 35),
                'yearly' => (float) env('FORMY_PLAN_LITE_YEARLY_DISPLAY', 29),
            ],
            'limits' => [
                'workspaces' => 1,
                // Unlimited forms is the headline change. The meter is
                // signatures and unsigned responses are already unlimited, so
                // a form cap protects no cost — it only throttles the thing we
                // are better at than every template-count-based rival.
                'forms' => null,
                'submissions_per_month' => null,
                'signed_submissions_limit' => 25, // per month; 300/yr pooled on annual billing
                'signed_submissions_window' => 'period',
                'fields_per_form' => null,
                'file_size_bytes' => 10_000_000, // 10 MB per upload
                'workspace_storage_bytes' => 500_000_000, // 500 MB stored total
                'custom_domains' => 0,
                'team_seats' => 1,
                'included_seats' => 1,
                'ai_prompt_chars' => 20_000, // see the free tier for why this is uniform
                'ai_generations_per_month' => 100,
                'ai_attachments_per_request' => 5, // see the free tier for what this meters
                'messaging_credits_per_month' => 25,
                'max_signing_steps' => 5,
            ],
            'features' => [
                'ai_generation' => true,
                'secret_input' => true,
                'file_upload' => true,
                'seo_meta' => true,
                'redirect_url' => true,
                'database_fields_update' => true,
                'email_appearance' => true,
                'email_advanced_recipients' => true,
                'generated_ids' => true,
                'remove_branding' => true,
                'custom_code' => false,
                'custom_css' => false,
                'custom_smtp' => false,
                'partial_submissions' => false,
                'ip_tracking' => false,
                'protected_questionnaire' => false,
                'activity_log' => false,
                'document_studio' => false,
                'employee_onboarding' => false,
                'editable_submissions' => false,
                'pro_integrations' => false,
                'morning_integration' => false,
                'fireberry_integration' => false,
                'drive_folder_routing' => false,
                'signing_flows' => true,
                'repeatable_groups' => false,
                'identity_verification' => true,
                'evidence_chain' => true,
                'contacts' => true,
                // Sold at the entry paid tier, not held back to Basic. The
                // local incumbent ships file-merge bulk sending on its ₪35
                // STARTER, so gating ours at ₪74 lost the comparison on the
                // tier that decides whether a freelancer converts at all.
                //
                // The old reasoning — "bulk send multiplies both signature and
                // messaging cost" — priced a risk that two meters already
                // cover: a batch cannot exceed `signed_submissions_limit` (25
                // here) and cannot outrun `messaging_credits_per_month` (25).
                // A flag on top of those charged twice for one ceiling, once
                // through a meter the buyer sees and again through a gate.
                'bulk_send' => true,
                'phone_delivery' => true,
                'team_invites' => false,
                'response_summary' => true,
                'analytics' => false,
                'priority_support' => false,
                'sso' => false,
            ],
        ],

        'basic' => [
            'name' => 'Basic',
            'price' => [
                'monthly' => (float) env('FORMY_PLAN_BASIC_MONTHLY_DISPLAY', 89),
                'yearly' => (float) env('FORMY_PLAN_BASIC_YEARLY_DISPLAY', 74),
            ],
            'limits' => [
                'workspaces' => 1,
                'forms' => null,
                'submissions_per_month' => null,
                'signed_submissions_limit' => 150, // per month; 1,800/yr pooled on annual billing
                'signed_submissions_window' => 'period',
                'fields_per_form' => null,
                'file_size_bytes' => 25_000_000, // 25 MB per upload
                'workspace_storage_bytes' => 5_000_000_000, // 5 GB stored total
                // A custom domain is table stakes for anyone sending forms
                // under their own brand, and the form builders sell it around
                // this price point (Tally at ~₪105/mo). Holding it back to Pro
                // priced our equivalent tier at ₪179 against their ₪105 for the
                // same want. It is a DNS record, not a cost centre.
                'custom_domains' => 1,
                // No hard cap: seats above the bundle are billed, not blocked.
                'team_seats' => null,
                'included_seats' => 3,
                'ai_prompt_chars' => 20_000, // see the free tier for why this is uniform
                'ai_generations_per_month' => 400,
                'ai_attachments_per_request' => 8, // see the free tier for what this meters
                'messaging_credits_per_month' => 150,
                'max_signing_steps' => 10,
            ],
            'features' => [
                'ai_generation' => true,
                'secret_input' => true,
                'file_upload' => true,
                'seo_meta' => true,
                'redirect_url' => true,
                'database_fields_update' => true,
                'email_appearance' => true,
                'email_advanced_recipients' => true,
                'generated_ids' => true,
                'remove_branding' => true,
                'custom_code' => false,
                'custom_css' => false,
                'custom_smtp' => false,
                'partial_submissions' => true,
                'ip_tracking' => true,
                'protected_questionnaire' => true,
                'activity_log' => false,
                'document_studio' => false,
                'employee_onboarding' => false,
                'editable_submissions' => true,
                'pro_integrations' => true,
                'morning_integration' => true,
                'fireberry_integration' => true,
                'drive_folder_routing' => true,
                'signing_flows' => true,
                'repeatable_groups' => true,
                'identity_verification' => true,
                'evidence_chain' => true,
                'contacts' => true,
                'bulk_send' => true,
                'phone_delivery' => true,
                // Collaboration starts here, where the 3 included seats live.
                'team_invites' => true,
                'response_summary' => true,
                'analytics' => true,
                'priority_support' => false,
                'sso' => false,
            ],
        ],

        'pro' => [
            'name' => 'Pro',
            'price' => [
                'monthly' => (float) env('FORMY_PLAN_PRO_MONTHLY_DISPLAY', 179),
                'yearly' => (float) env('FORMY_PLAN_PRO_YEARLY_DISPLAY', 149),
            ],
            'limits' => [
                'workspaces' => null,
                'forms' => null,
                'submissions_per_month' => null,
                'signed_submissions_limit' => 500, // per month; 6,000/yr pooled on annual billing
                'signed_submissions_window' => 'period',
                'fields_per_form' => null,
                'file_size_bytes' => 50_000_000, // 50 MB per upload
                'workspace_storage_bytes' => 20_000_000_000, // 20 GB stored total
                'custom_domains' => 1,
                'team_seats' => null, // billed via extra_user metering above the bundle
                'included_seats' => 10,
                'ai_prompt_chars' => 20_000, // see the free tier for why this is uniform
                'ai_generations_per_month' => 1_500,
                'ai_attachments_per_request' => 10, // see the free tier for what this meters
                'messaging_credits_per_month' => 500,
                'max_signing_steps' => null,
            ],
            'features' => [
                'ai_generation' => true,
                'secret_input' => true,
                'file_upload' => true,
                'seo_meta' => true,
                'redirect_url' => true,
                'database_fields_update' => true,
                'email_appearance' => true,
                'email_advanced_recipients' => true,
                'generated_ids' => true,
                'remove_branding' => true,
                'custom_code' => true,
                'custom_css' => true,
                'custom_smtp' => true,
                'partial_submissions' => true,
                'ip_tracking' => true,
                'protected_questionnaire' => true,
                'activity_log' => false,
                'document_studio' => false,
                'employee_onboarding' => false,
                'editable_submissions' => true,
                'pro_integrations' => true,
                'morning_integration' => true,
                'fireberry_integration' => true,
                'drive_folder_routing' => true,
                'signing_flows' => true,
                'repeatable_groups' => true,
                'identity_verification' => true,
                'evidence_chain' => true,
                'contacts' => true,
                'bulk_send' => true,
                'phone_delivery' => true,
                'team_invites' => true,
                'response_summary' => true,
                'analytics' => true,
                'priority_support' => true,
                'sso' => false,
            ],
        ],

        'enterprise' => [
            'name' => 'Unlimited',
            'price' => [
                'monthly' => null, // contact sales
                'yearly' => null,
            ],
            'limits' => [
                'workspaces' => null,
                'forms' => null,
                'submissions_per_month' => null,
                'signed_submissions_limit' => null,
                'signed_submissions_window' => 'period',
                'fields_per_form' => null,
                'file_size_bytes' => 100_000_000, // 100 MB
                'workspace_storage_bytes' => null,
                'custom_domains' => null,
                'team_seats' => null,
                'included_seats' => null,
                'ai_prompt_chars' => 20_000,
                'ai_generations_per_month' => null,
                'ai_attachments_per_request' => 10, // the deployment ceiling in AiAttachmentTypes
                'messaging_credits_per_month' => null,
                'max_signing_steps' => null,
            ],
            'features' => [
                'ai_generation' => true,
                'secret_input' => true,
                'file_upload' => true,
                'seo_meta' => true,
                'redirect_url' => true,
                'database_fields_update' => true,
                'email_appearance' => true,
                'email_advanced_recipients' => true,
                'generated_ids' => true,
                'remove_branding' => true,
                'custom_code' => true,
                'custom_css' => true,
                'custom_smtp' => true,
                'partial_submissions' => true,
                'ip_tracking' => true,
                'protected_questionnaire' => true,
                'activity_log' => false,
                'document_studio' => false,
                'employee_onboarding' => false,
                'editable_submissions' => true,
                'pro_integrations' => true,
                'morning_integration' => true,
                'fireberry_integration' => true,
                'drive_folder_routing' => true,
                'signing_flows' => true,
                'repeatable_groups' => true,
                'identity_verification' => true,
                'evidence_chain' => true,
                'contacts' => true,
                'bulk_send' => true,
                'phone_delivery' => true,
                'team_invites' => true,
                'response_summary' => true,
                'analytics' => true,
                'priority_support' => true,
                // Disabled until Formy ships its own Auth0/WorkOS integration.
                'sso' => false,
            ],
        ],
    ],

    /*
    |--------------------------------------------------------------------------
    | Pro Integration Registry
    |--------------------------------------------------------------------------
    |
    | Server-authoritative list of integrations that require an active Pro (or
    | Enterprise) subscription. Used by FormIntegrationsController to enforce
    | a write-time gate; the FE registry remains discoverable for visibility.
    |
    */
    'pro_integrations' => [
        'slack',
        'discord',
        'telegram',
    ],

    /*
    |--------------------------------------------------------------------------
    | Signed-document balance alerts
    |--------------------------------------------------------------------------
    |
    | Percentages of the signed-submission allowance at which the account owner
    | is warned, consumed by `formy:notify-signature-quota`.
    |
    | Two and only two, deliberately. One warning at 80% gives an owner time to
    | upgrade before a batch fails; one at 100% tells them why the next send
    | refused. A third in between would train people to ignore all of them,
    | which costs us the one at 100%.
    |
    | Each threshold fires at most once per counting window per account.
    |
    */
    'quota_alert_thresholds' => [100, 80],

    /*
    |--------------------------------------------------------------------------
    | Storage alerts
    |--------------------------------------------------------------------------
    |
    | Percentages of a workspace's file storage (`workspace_storage_bytes`) at
    | which its account owner is warned, consumed by
    | `formy:notify-storage-quota` and the same check after each response that
    | stores files or a signature. The same two as the signed documents, for
    | the same reason.
    |
    | Storage has no counting window: each threshold fires once per workspace
    | and stays quiet until usage drops back below it.
    |
    */
    'storage_alert_thresholds' => [100, 80],

];
