<?php

use App\Models\Email\EmailMessage;

/*
|--------------------------------------------------------------------------
| Formy Email Engine
|--------------------------------------------------------------------------
|
| Configuration for the internal email system: the ledger that records every
| message Formy sends, the categories that decide what may be suppressed, and
| (in later phases) templates, automations and consent.
|
| This replaces the Make.com webhook scenarios. Where a value here has a
| Make.com-era equivalent, it is noted.
|
*/

return [

    'bootstrap' => [
        'enabled' => (bool) env('FORMY_EMAIL_BOOTSTRAP_ENABLED', false),
    ],

    /*
    |--------------------------------------------------------------------------
    | Ledger
    |--------------------------------------------------------------------------
    |
    | One row per outgoing email, including mail this engine did not originate
    | — verification, password resets, signing invites, form notifications.
    |
    | The kill switch exists because the ledger sits on the send path of every
    | email in the product. If recording ever became the reason mail stopped
    | going out, that trade is not worth making, and the fix must not require a
    | deploy.
    |
    */
    'ledger' => [
        'enabled' => (bool) env('FORMY_EMAIL_LEDGER_ENABLED', true),

        /*
        | How long a message row and its events are kept.
        |
        | Just over a year, so year-on-year comparisons work and a "did we ever
        | email this person" question survives an annual review cycle. Pruning
        | is opt-in via the scheduled command; the default is generous because
        | the rows are small and the questions they answer arrive late.
        */
        'retention_days' => (int) env('FORMY_EMAIL_LEDGER_RETENTION_DAYS', 400),

        /*
        | Whether to keep what each message said, not just that it was sent.
        |
        | Support cannot answer "what did we send her?" from a subject line, and
        | for anything whose wording depends on runtime data the source code is
        | not an answer either. Stored in `email_message_bodies`, read only by
        | the admin inspector, and removed with the message row it belongs to.
        |
        | It is a switch rather than a constant because it is the one part of
        | the ledger that holds message contents: a deployment with a stricter
        | data policy, or one watching its database size, turns it off and keeps
        | everything else.
        */
        'store_bodies' => (bool) env('FORMY_EMAIL_LEDGER_STORE_BODIES', true),

        /*
        | Ceiling on a single stored body, in bytes.
        |
        | Emails carrying a large inline image can reach several megabytes, and
        | a preview is worth far less than the database space a few thousand of
        | those would cost. Anything longer is cut and flagged as truncated, so
        | the panel can say so rather than show a message that appears to end
        | mid-sentence.
        */
        'body_max_bytes' => (int) env('FORMY_EMAIL_LEDGER_BODY_MAX_BYTES', 262144),
    ],

    /*
    |--------------------------------------------------------------------------
    | Consent
    |--------------------------------------------------------------------------
    |
    | The kill switch for the send-time suppression gate. It exists for the same
    | reason the ledger's does: this listener can cancel mail, so there has to
    | be a way to turn it off without a deploy if it ever cancels the wrong mail.
    |
    | It is not a way to send to people who unsubscribed. Turning it off stops
    | the *check*; the suppression rows stay, and re-enabling resumes honouring
    | them. Anything sent during that window is still recorded in the ledger.
    |
    */
    'consent' => [
        'enabled' => (bool) env('FORMY_EMAIL_CONSENT_ENABLED', true),
    ],

    /*
    |--------------------------------------------------------------------------
    | Automations
    |--------------------------------------------------------------------------
    |
    | The engine that replaced the Make.com scenarios. The flag exists for the
    | cutover: it turns off enrolment without touching the automations
    | themselves, so a bad journey can be stopped in seconds and the runs
    | already in flight stay readable afterwards.
    |
    */
    'automations' => [
        'enabled' => (bool) env('FORMY_EMAIL_AUTOMATIONS_ENABLED', true),

        // How many due runs one scheduler tick will process. Bounded so a
        // backlog is worked through over several minutes instead of one worker
        // holding a connection for an unbounded time.
        'batch_size' => (int) env('FORMY_EMAIL_AUTOMATIONS_BATCH', 500),
    ],

    /*
    |--------------------------------------------------------------------------
    | Contact ceiling
    |--------------------------------------------------------------------------
    |
    | How much automated lifecycle and marketing mail one person may receive,
    | counted across every journey and broadcast rather than per journey.
    |
    | Every other limit in this file is scoped to one sender: a journey knows
    | its own steps, a recovery stage knows its own allowance. Nothing measured
    | the total until now, and the total is the only number the recipient
    | experiences. A thirty-day drip and a campaign aimed at the same cohort
    | are each defensible and together are not.
    |
    | Transactional mail is exempt and uncounted — verification links and
    | answer notifications are the product working, not volume spent on it.
    | The ceiling holds automated sends and never blocks a broadcast an admin
    | deliberately sent; when the two collide, the robot waits and the human
    | goes first.
    |
    | Defaults leave room for the onboarding ladder (five messages across
    | thirty days, never closer together than two) plus roughly one campaign a
    | month on top.
    |
    */
    'contact_ceiling' => [
        'enabled' => (bool) env('FORMY_EMAIL_CONTACT_CEILING_ENABLED', true),

        // No two governed emails inside this window, whatever the longer
        // budgets still permit. Set to 0 to disable this window alone.
        'cooldown_hours' => (int) env('FORMY_EMAIL_CONTACT_COOLDOWN_HOURS', 24),

        'max_per_week' => (int) env('FORMY_EMAIL_CONTACT_MAX_PER_WEEK', 3),
        'max_per_month' => (int) env('FORMY_EMAIL_CONTACT_MAX_PER_MONTH', 6),
    ],

    /*
    |--------------------------------------------------------------------------
    | Recovery
    |--------------------------------------------------------------------------
    |
    | The nudges for people who signed up and then stopped: never verified,
    | never made a form, made a form nobody has answered.
    |
    | This is the part of the email system most likely to be resented, because
    | it is the only mail we send to somebody who did not ask us for anything.
    | So the defaults are cautious in one direction only — every value here can
    | make it quieter without a deploy, and turning the master switch off stops
    | new enrolment immediately while leaving the history readable.
    |
    | Runtime overrides live in the `email_recovery_policy` setting and win over
    | these values; what is written here is the floor an operator starts from.
    |
    */
    'recovery' => [
        /*
        | The master switch, off until somebody turns it on.
        |
        | Recovery mail is the one category where shipping "on" and discovering
        | the timing was wrong means the apology is already in an inbox. The
        | cohort cutover below exists for the same reason.
        */
        'enabled' => (bool) env('FORMY_EMAIL_RECOVERY_ENABLED', false),

        /*
        | How long after signup we may ask somebody to verify their address.
        |
        | Five minutes. The verification mail itself went out at signup; this
        | is the "it may be in spam" follow-up, and it is only useful while the
        | person is still at their desk wondering why nothing arrived. An hour
        | later they have moved on and it reads as nagging.
        */
        'verification_delay_minutes' => (int) env('FORMY_EMAIL_RECOVERY_VERIFY_DELAY', 5),

        /*
        | How long after *verification* we may ask somebody to build a form.
        |
        | Measured from verification rather than signup on purpose: a person
        | who has not confirmed their address has a different problem, and
        | stacking a second ask on top of the first one halves the chance
        | either gets read.
        */
        'first_form_delay_minutes' => (int) env('FORMY_EMAIL_RECOVERY_FORM_DELAY', 3),

        /*
        | How long a form must sit unshared or unanswered before we say so.
        |
        | Longer than the two above because the user is not stuck in the same
        | way — they have built something, and the next step happens away from
        | Formy. A day is roughly the point where "I will share it later"
        | becomes "I forgot".
        */
        'draft_form_delay_minutes' => (int) env('FORMY_EMAIL_RECOVERY_DRAFT_DELAY', 1440),
        'no_responses_delay_minutes' => (int) env('FORMY_EMAIL_RECOVERY_RESPONSES_DELAY', 2880),

        /*
        | How quiet the account must be before a nudge is allowed out.
        |
        | The single most embarrassing thing this system could do is email
        | somebody "need help getting started?" while they are typing into the
        | editor. Presence is best-effort — a browser tab can close without
        | telling us — so this is a grace period after the last sign of life,
        | not a guarantee.
        */
        'inactivity_grace_minutes' => (int) env('FORMY_EMAIL_RECOVERY_INACTIVITY_GRACE', 3),

        /*
        | How long a defer waits before the decision is reconsidered.
        |
        | Short enough that "they closed the tab" is noticed the same session,
        | long enough that a deferred run is not re-evaluated on every tick.
        */
        'defer_minutes' => (int) env('FORMY_EMAIL_RECOVERY_DEFER_MINUTES', 5),

        /*
        | How many recovery emails one person may receive per stage.
        |
        | Two. The first is help; the second is a reminder; a third is a
        | verdict about the recipient rather than a message to them. A third
        | step can still be authored in the editor for a specific journey —
        | this is the ceiling the engine enforces, not the editor's.
        */
        'messages_per_purpose' => (int) env('FORMY_EMAIL_RECOVERY_PER_PURPOSE', 2),

        /*
        | Ceilings across all recovery mail, whatever stage it came from.
        |
        | The per-stage allowance is not enough on its own: somebody can be
        | unverified, then formless, then unanswered inside a week and collect
        | six emails legitimately. These cap the felt volume.
        */
        'max_per_day' => (int) env('FORMY_EMAIL_RECOVERY_MAX_PER_DAY', 1),
        'max_per_week' => (int) env('FORMY_EMAIL_RECOVERY_MAX_PER_WEEK', 3),

        /*
        | How long automatic recovery stands down after an admin emails
        | somebody by hand.
        |
        | A person who just got a real message from a real human should not
        | receive an automated one the same day. The manual send also consumes
        | the stage's next slot outright — this hold covers the *other* stages,
        | which the slot accounting does not reach.
        */
        'manual_hold_hours' => (int) env('FORMY_EMAIL_RECOVERY_MANUAL_HOLD_HOURS', 24),

        /*
         * How long a "please confirm your address" reminder waits after the
         * person asked for a fresh verification link themselves. Without it,
         * clicking resend in the app and then receiving our reminder a minute
         * later reads as two systems that are not talking to each other.
         *
         * The automatic link sent at signup is deliberately excluded: the
         * verification delay above is measured from exactly that email, so
         * counting it here would postpone every first reminder by this much.
         */
        'verification_resend_grace_minutes' => (int) env('FORMY_EMAIL_RECOVERY_VERIFY_RESEND_GRACE', 30),

        /*
        | How long after signup recovery may operate at all.
        |
        | After two weeks the word for what we are doing stops being onboarding.
        | If somebody comes back on day 40 they are a returning user, and the
        | right message for them is not the one written for day two.
        */
        'onboarding_window_days' => (int) env('FORMY_EMAIL_RECOVERY_WINDOW_DAYS', 14),

        /*
        | Nobody who registered before this instant is enrolled.
        |
        | Without a cutover, switching recovery on means every dormant account
        | in the database becomes eligible in the same minute — a bulk send
        | dressed as onboarding, aimed at the least engaged list we have, which
        | is exactly the shape of send that trips the deliverability guard.
        |
        | An ISO-8601 timestamp. Empty means "from whenever recovery was first
        | enabled", which the policy records the first time it runs.
        */
        'cohort_start' => env('FORMY_EMAIL_RECOVERY_COHORT_START'),

        /*
        | Which email each stage gets, in order.
        |
        | Keyed by purpose, then by the stage the user is actually in when the
        | message goes out, then by position in the sequence. Two entries per
        | stage is the shipped default; a third can be authored and added here
        | without touching code, and removing entries is how a purpose is
        | shortened.
        |
        | The stage layer exists for the two form stages, which share one
        | purpose and one allowance but need opposite advice: somebody with a
        | half-finished draft needs help finishing it, and somebody who has
        | published needs help getting it in front of people. Publishing between
        | the first message and the second changes which email arrives without
        | restarting the sequence.
        |
        | Every variant of a purpose must declare the same trigger as the
        | journey that carries it, since they are rendered from the same
        | context. `email:bootstrap` checks the declared step; the substitution
        | is checked at send time and falls back to the step's own template.
        */
        'templates' => [
            'verify_email' => [
                'unverified' => [
                    'transactional.recovery-verify-email-1',
                    'transactional.recovery-verify-email-2',
                ],
            ],
            'create_form' => [
                'no_form' => [
                    'lifecycle.recovery-create-form-1',
                    'lifecycle.recovery-create-form-2',
                ],
            ],
            'first_response' => [
                'draft_form' => [
                    'lifecycle.recovery-finish-form-1',
                    'lifecycle.recovery-finish-form-2',
                ],
                'published_no_responses' => [
                    'lifecycle.recovery-first-response-1',
                    'lifecycle.recovery-first-response-2',
                ],
            ],
        ],
    ],

    /*
    |--------------------------------------------------------------------------
    | Broadcasts
    |--------------------------------------------------------------------------
    |
    | One-off campaigns. Where automations mail whoever something happened to,
    | these mail a list, once.
    |
    */
    'broadcasts' => [
        'enabled' => (bool) env('FORMY_EMAIL_BROADCASTS_ENABLED', true),

        /*
        | The default rate for a new campaign, in emails per minute.
        |
        | Conservative on purpose. A large send that goes out in one burst
        | looks like a spam run to the receiving side, and it competes for the
        | same queue workers as password resets — so the cost of getting this
        | wrong is not a slow campaign, it is a customer who cannot log in.
        */
        'default_throttle_per_minute' => (int) env('FORMY_EMAIL_BROADCAST_THROTTLE', 60),

        /*
        | How long a claimed recipient may stay claimed before another worker
        | may take it.
        |
        | Long enough that a slow send is never duplicated, short enough that a
        | worker killed mid-campaign does not leave people unmailed.
        */
        'reclaim_after_minutes' => (int) env('FORMY_EMAIL_BROADCAST_RECLAIM_MINUTES', 15),
    ],

    /*
    |--------------------------------------------------------------------------
    | Deliverability guard
    |--------------------------------------------------------------------------
    |
    | The circuit breaker on our own sending reputation.
    |
    | AWS places an account under review at roughly 5% bounces or 0.1%
    | complaints, and may suspend sending outright above that. The failure is
    | not gradual: one campaign to a stale list can cost the sending domain,
    | and a suspended domain takes password resets and signing invitations down
    | with it. So the aggregate rates are not only a dashboard number — they
    | gate sending.
    |
    | Only bulk mail is gated. `transactional` and `operational` keep flowing:
    | the first is what the account cannot function without, and the second
    | goes to our own mailbox, where it cannot damage anything. Pausing those
    | would convert a reputation problem into an outage.
    |
    | Recovery is manual on purpose. A breaker that resumes by itself resumes
    | into the same list that tripped it, and the second trip is the one AWS
    | notices.
    |
    */
    'deliverability' => [
        'enabled' => (bool) env('FORMY_EMAIL_DELIVERABILITY_GUARD', true),

        /*
        | The window the rates are measured over.
        |
        | Shorter than the console's default 30 days, deliberately. A month of
        | healthy sending hides a bad afternoon, and the bad afternoon is the
        | thing worth stopping.
        */
        'window_days' => (int) env('FORMY_EMAIL_DELIVERABILITY_WINDOW_DAYS', 7),

        /*
        | How many attempted sends the window needs before a rate is allowed to
        | mean anything.
        |
        | Without a floor the breaker is nonsense at low volume: one bounce out
        | of three sends is 33%, which trips instantly on a quiet Tuesday and
        | teaches the operator to ignore it.
        */
        'minimum_volume' => (int) env('FORMY_EMAIL_DELIVERABILITY_MIN_VOLUME', 100),

        // Percentages, matching how AWS states its own thresholds.
        'bounce_rate' => (float) env('FORMY_EMAIL_DELIVERABILITY_BOUNCE_RATE', 5.0),
        'complaint_rate' => (float) env('FORMY_EMAIL_DELIVERABILITY_COMPLAINT_RATE', 0.1),

        // Categories the breaker will never hold. See the note above.
        'protected_categories' => [
            EmailMessage::CATEGORY_TRANSACTIONAL,
            EmailMessage::CATEGORY_OPERATIONAL,
        ],

        /*
        | How long the send path may trust a cached "is it tripped" answer.
        |
        | The check sits in front of every bulk send, so it has to be O(1). The
        | expensive aggregate runs once per scheduler tick and writes the
        | verdict down; this is only the read.
        */
        'cache_seconds' => (int) env('FORMY_EMAIL_DELIVERABILITY_CACHE_SECONDS', 30),
    ],

    /*
    |--------------------------------------------------------------------------
    | Send window
    |--------------------------------------------------------------------------
    |
    | When non-transactional mail may go out. Israeli audience, so Shabbat and
    | the festivals are part of the definition of "a reasonable time to email
    | somebody", not an optional nicety.
    |
    | Transactional mail ignores all of it. Somebody locked out of their account
    | at 02:00 on a Saturday needs the reset link at 02:00 on a Saturday.
    |
    */
    'send_window' => [
        'timezone' => env('FORMY_EMAIL_TIMEZONE', 'Asia/Jerusalem'),

        // Which categories are held back. Named rather than "everything except
        // transactional" so adding a category does not silently opt it in.
        'categories' => ['lifecycle', 'marketing'],

        // 21:00–08:00. An email that arrives at midnight is read in the morning
        // anyway, and it costs a notification buzz at a time nobody wanted one.
        'quiet_start' => 21,
        'quiet_end' => 8,

        // Quiet hours exist so we do not wake somebody up, and the person who
        // signed up or received a form response a minute ago is plainly awake.
        // A reactive journey (`reactive_triggers` below) that reaches its send
        // within this many minutes of enrolment answers at once instead of
        // holding until morning; by then "welcome" and "your first response
        // arrived" are stale. Measured from the trigger, not from now, so a run
        // that was itself held past this point falls back to the window.
        //
        // Quiet hours only. Shabbat and the festivals still hold the send, and
        // a journey with its own quiet hours keeps them. 0 turns it off.
        'reactive_fresh_minutes' => (int) env('FORMY_EMAIL_REACTIVE_FRESH_MINUTES', 30),

        'shabbat' => (bool) env('FORMY_EMAIL_RESPECT_SHABBAT', true),
        'holidays' => (bool) env('FORMY_EMAIL_RESPECT_HOLIDAYS', true),

        // How long before sunset Shabbat is treated as having started. 18 is the
        // widespread minhag; Jerusalem keeps 40. Raise it to be safer for a
        // Jerusalem-heavy audience — the cost is a slightly shorter Friday, and
        // held mail goes out on Saturday night regardless.
        'candle_lighting_minutes' => (int) env('FORMY_EMAIL_CANDLE_LIGHTING_MINUTES', 18),
    ],

    /*
    |--------------------------------------------------------------------------
    | Categories
    |--------------------------------------------------------------------------
    |
    | The category is not a label — it decides behaviour:
    |
    |   transactional  Never suppressed by an unsubscribe. No tracking, no
    |                  List-Unsubscribe headers. The user asked for it, or
    |                  cannot use the account without it.
    |   lifecycle      Onboarding and activation nudges. Suppressible, tracked,
    |                  carries unsubscribe headers, respects quiet hours.
    |   marketing      Announcements and broadcasts. As lifecycle, but the first
    |                  thing an unsubscribe stops.
    |   operational    Mail to us, not to customers — abuse reports, integrity
    |                  alerts. Never suppressed, never tracked.
    |
    | An unmapped class falls back to `default_category`, which is deliberately
    | `transactional`: the failure mode of guessing wrong that way is an email
    | that should have been suppressed going out, which is recoverable. Guessing
    | the other way silently blocks password resets, which is not.
    |
    */
    'default_category' => EmailMessage::CATEGORY_TRANSACTIONAL,

    'categories' => [
        // --- Account and auth: the user cannot proceed without these. -------
        \App\Notifications\VerifyEmail::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        \App\Notifications\ResetPassword::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        \App\Mail\EmailVerificationCodeMail::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        \App\Mail\UserInvitationEmail::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        \App\Mail\UserBlockedEmail::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        \App\Mail\UserUnblockedEmail::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        // The owner's own sign-in just claimed an unverified account (FORMY-SEC-1).
        \App\Mail\AccountClaimedEmail::class => EmailMessage::CATEGORY_TRANSACTIONAL,

        // --- Signing: legal workflow the recipient is a party to. -----------
        \App\Mail\Forms\SigningInvitationMail::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        // Formy for Fireberry: a sign-in code someone just asked for, and a
        // form a business sent its customer from a CRM card.
        \App\Mail\Fireberry\FireberryConnectCodeMail::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        \App\Mail\Fireberry\FillLinkInvitationMail::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        // A hire's personal onboarding link, sent by HR (employee onboarding).
        \App\Mail\Employees\EmployeeInvitationMail::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        \App\Mail\Forms\SignerIdentityCodeMail::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        \App\Mail\Forms\SigningOutcomeMail::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        // "שמירה והמשך אחר כך": the link back to a draft the respondent just
        // saved. Asked for on the spot, so an unsubscribe must never withhold it.
        \App\Mail\Forms\ResumeLinkMail::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        \App\Mail\BulkSend\BulkFillInvitationMail::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        // The signer's copy of their own protected evidence. An unsubscribe must
        // never withhold it: the copy is part of what the signer was promised.
        \App\Mail\Evidence\EvidenceCopyMail::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        // Annual report remote signing: the link to sign, and the signed copy
        // each party is owed under the Tax Authority's rules (2.4.2, 2.4.3).
        \App\Mail\AnnualReport\AnnualReportInvitationMail::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        \App\Mail\AnnualReport\AnnualReportSignedCopyMail::class => EmailMessage::CATEGORY_TRANSACTIONAL,

        // --- Form owner notifications: user-configured, so user-requested. --
        \App\Notifications\Forms\FormEmailNotification::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        \App\Mail\Forms\FormIntegrationsEventCreationConfirmationMail::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        // Document Studio: the result of a run the user asked to be emailed about.
        \App\Mail\Studio\StudioRunCompletedMail::class => EmailMessage::CATEGORY_TRANSACTIONAL,

        // --- Billing: money in flight. Suppressing these loses revenue and
        //     leaves the customer unaware their account is about to lapse. ---
        \App\Notifications\Subscription\FailedPaymentNotification::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        \App\Mail\SignatureQuotaWarningMail::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        // The owner's own form is refusing signatures right now.
        \App\Mail\SignerBlockedByQuotaMail::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        // The workspace's storage, the same way: running out, or refusing a
        // respondent's files and signatures right now.
        \App\Mail\StorageQuotaWarningMail::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        \App\Mail\StorageBlockedMail::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        // The answer to a discount request the user sent: what they pay.
        \App\Mail\DiscountRequestApprovedEmail::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        \App\Mail\DiscountRequestRejectedEmail::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        // An enterprise contract's notices: its AI and SMS/WhatsApp pools at
        // 80% and 100%, its hours bank, its renewal and its quarterly report.
        // The contract promises each one, so an unsubscribe must not stop it.
        \App\Mail\Enterprise\EnterpriseNoticeMail::class => EmailMessage::CATEGORY_TRANSACTIONAL,

        // --- Integration health: actionable, account-specific breakage. -----
        \App\Notifications\Morning\MorningConnectionInvalidNotification::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        \App\Notifications\Morning\MorningIssuanceFailingNotification::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        \App\Notifications\Morning\MorningPausedNotification::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        \App\Notifications\Morning\MorningUncertainIssuanceNotification::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        // Security notices: an accounting account was connected or
        // disconnected, whoever clicked.
        \App\Notifications\Morning\MorningAccountConnectedNotification::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        \App\Notifications\Morning\MorningAccountDisconnectedNotification::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        // Payments in forms: the business's Cardcom terminal stopped accepting
        // payments, or money arrived that a person has to look at.
        \App\Notifications\Payments\PaymentConnectionInvalidNotification::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        \App\Notifications\Payments\PaymentAttentionNotification::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        \App\Notifications\Integrations\SheetsDeliveryFailingNotification::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        \App\Notifications\Integrations\SheetsRowsUncertainNotification::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        // A store's after-purchase sends stopped, or its access was withdrawn:
        // customers stop getting their forms until someone acts.
        \App\Notifications\CashCow\CashCowAutomationPausedNotification::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        \App\Notifications\CashCow\CashCowAccessLostNotification::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        // Security notices: a store was linked to or unlinked from the
        // workspace, whoever clicked.
        \App\Notifications\CashCow\CashCowStoreConnectedNotification::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        \App\Notifications\CashCow\CashCowStoreDisconnectedNotification::class => EmailMessage::CATEGORY_TRANSACTIONAL,

        // --- Growth: offers and nudges. Suppressible. -----------------------
        \App\Mail\ProGrantOfferEmail::class => EmailMessage::CATEGORY_LIFECYCLE,
        \App\Mail\ProGrantExpiringSoonEmail::class => EmailMessage::CATEGORY_LIFECYCLE,
        \App\Mail\ProGrantEndedEmail::class => EmailMessage::CATEGORY_LIFECYCLE,
        \App\Mail\PlanTrialStartedEmail::class => EmailMessage::CATEGORY_LIFECYCLE,
        \App\Mail\PlanTrialMidpointEmail::class => EmailMessage::CATEGORY_LIFECYCLE,
        \App\Mail\PlanTrialLastDayEmail::class => EmailMessage::CATEGORY_LIFECYCLE,
        \App\Mail\Fireberry\FireberryTrialRecapMail::class => EmailMessage::CATEGORY_LIFECYCLE,
        // Nothing is refused: responses arrive without files, and it repeats
        // weekly with an offer attached. An unsubscribe has to be able to
        // stop that, so it is not transactional.
        \App\Mail\UploadsUnavailableMail::class => EmailMessage::CATEGORY_LIFECYCLE,
        \App\Notifications\Forms\MobileEditorEmail::class => EmailMessage::CATEGORY_LIFECYCLE,

        // --- Operator mail: goes to us. ------------------------------------
        \App\Mail\AbuseReportMail::class => EmailMessage::CATEGORY_OPERATIONAL,
        \App\Mail\AdminAlertMail::class => EmailMessage::CATEGORY_OPERATIONAL,
        \App\Mail\IntegrationRequestMail::class => EmailMessage::CATEGORY_OPERATIONAL,
        \App\Mail\MorningSetupRequestMail::class => EmailMessage::CATEGORY_OPERATIONAL,
        \App\Mail\MorningEmailOwnershipCodeMail::class => EmailMessage::CATEGORY_TRANSACTIONAL,
        \App\Mail\SalesContactRequestMail::class => EmailMessage::CATEGORY_OPERATIONAL,
        \App\Mail\DiscountRequestReceivedMail::class => EmailMessage::CATEGORY_OPERATIONAL,
        \App\Mail\SalesDigestMail::class => EmailMessage::CATEGORY_OPERATIONAL,
        // To the sales mailbox about a customer, never to the customer.
        \App\Mail\AbandonedCheckoutAlertMail::class => EmailMessage::CATEGORY_OPERATIONAL,
        \App\Mail\SupportContactMail::class => EmailMessage::CATEGORY_OPERATIONAL,
        \App\Mail\SubmissionFileIntegrityAlert::class => EmailMessage::CATEGORY_OPERATIONAL,
        \App\Mail\Evidence\Admin\EvidenceAdminAlertMail::class => EmailMessage::CATEGORY_OPERATIONAL,

        // --- Template-driven mail. -----------------------------------------
        // `RenderedTemplateMail` carries no fixed category: it declares the
        // category of whichever template it is rendering in a header, which the
        // ledger reads in preference to this map. The entry exists so the drift
        // guard stays meaningful, and so a send whose header somehow went
        // missing lands on the conservative default rather than on nothing.
        \App\Mail\Email\RenderedTemplateMail::class => EmailMessage::CATEGORY_TRANSACTIONAL,
    ],

    /*
    |--------------------------------------------------------------------------
    | Initiation
    |--------------------------------------------------------------------------
    |
    | The second axis. `categories` above decides what an unsubscribe stops;
    | this decides what spends budget and what waits out quiet hours.
    |
    |   requested   They asked for it seconds ago. Never held, never counted.
    |   reactive    An answer to something they just did. Never held, never
    |               counted — see the reasoning on the constant.
    |   proactive   We decided to interrupt them. Counted, held, arbitrated.
    |
    | The default is `proactive`, and deliberately the opposite way round from
    | `default_category`. The two defaults are both the cautious answer to their
    | own question: an unmapped class should not have its password reset
    | blocked, and it should not acquire an exemption from the volume budget by
    | being unrecognised either. A new journey arrives inside the budget and is
    | granted an exemption on purpose.
    |
    | Only classes that differ from the default are listed. Mail whose
    | initiation varies per send — the template-driven Mailable, a verification
    | link versus a verification reminder — states it in a header instead, which
    | wins over this map.
    |
    */
    'default_initiation' => EmailMessage::INITIATION_PROACTIVE,

    'initiations' => [
        // --- Requested: they are waiting for this right now. ----------------
        \App\Notifications\VerifyEmail::class => EmailMessage::INITIATION_REQUESTED,
        \App\Notifications\ResetPassword::class => EmailMessage::INITIATION_REQUESTED,
        \App\Mail\EmailVerificationCodeMail::class => EmailMessage::INITIATION_REQUESTED,
        \App\Mail\UserInvitationEmail::class => EmailMessage::INITIATION_REQUESTED,
        \App\Notifications\Forms\MobileEditorEmail::class => EmailMessage::INITIATION_REQUESTED,

        // --- Signing and bulk send: a workflow the recipient is a party to. -
        \App\Mail\Forms\SigningInvitationMail::class => EmailMessage::INITIATION_REQUESTED,
        \App\Mail\Fireberry\FireberryConnectCodeMail::class => EmailMessage::INITIATION_REQUESTED,
        \App\Mail\Fireberry\FillLinkInvitationMail::class => EmailMessage::INITIATION_REQUESTED,
        \App\Mail\Forms\SignerIdentityCodeMail::class => EmailMessage::INITIATION_REQUESTED,
        \App\Mail\Forms\SigningOutcomeMail::class => EmailMessage::INITIATION_REQUESTED,
        \App\Mail\Forms\ResumeLinkMail::class => EmailMessage::INITIATION_REQUESTED,
        \App\Mail\BulkSend\BulkFillInvitationMail::class => EmailMessage::INITIATION_REQUESTED,
        \App\Mail\Evidence\EvidenceCopyMail::class => EmailMessage::INITIATION_REQUESTED,
        \App\Mail\AnnualReport\AnnualReportInvitationMail::class => EmailMessage::INITIATION_REQUESTED,
        \App\Mail\AnnualReport\AnnualReportSignedCopyMail::class => EmailMessage::INITIATION_REQUESTED,
        // Sent only when the person ticked "email me when it finishes".
        \App\Mail\Studio\StudioRunCompletedMail::class => EmailMessage::INITIATION_REQUESTED,

        // --- Reactive: consequences of an action taken moments earlier. -----
        \App\Notifications\Forms\FormEmailNotification::class => EmailMessage::INITIATION_REACTIVE,
        \App\Mail\Forms\FormIntegrationsEventCreationConfirmationMail::class => EmailMessage::INITIATION_REACTIVE,
        \App\Mail\UserBlockedEmail::class => EmailMessage::INITIATION_REACTIVE,
        \App\Mail\UserUnblockedEmail::class => EmailMessage::INITIATION_REACTIVE,
        \App\Mail\AccountClaimedEmail::class => EmailMessage::INITIATION_REACTIVE,
        \App\Notifications\Subscription\FailedPaymentNotification::class => EmailMessage::INITIATION_REACTIVE,
        \App\Mail\SignatureQuotaWarningMail::class => EmailMessage::INITIATION_REACTIVE,
        \App\Mail\SignerBlockedByQuotaMail::class => EmailMessage::INITIATION_REACTIVE,
        \App\Mail\StorageQuotaWarningMail::class => EmailMessage::INITIATION_REACTIVE,
        \App\Mail\StorageBlockedMail::class => EmailMessage::INITIATION_REACTIVE,
        \App\Mail\UploadsUnavailableMail::class => EmailMessage::INITIATION_REACTIVE,
        // A moderator's decision on a request the user sent.
        \App\Mail\DiscountRequestApprovedEmail::class => EmailMessage::INITIATION_REACTIVE,
        \App\Mail\DiscountRequestRejectedEmail::class => EmailMessage::INITIATION_REACTIVE,
        // What an enterprise contract owes its admins: a pool running out as
        // they use it, a renewal date, a report. Never held for a budget.
        \App\Mail\Enterprise\EnterpriseNoticeMail::class => EmailMessage::INITIATION_REACTIVE,
        // The owner's own publish started the trial; this reports that.
        \App\Mail\PlanTrialStartedEmail::class => EmailMessage::INITIATION_REACTIVE,

        // Integration health. Reactive rather than proactive: each one names a
        // specific thing that broke in this account, and the account owner is
        // losing submissions until they act on it. Holding one for a volume
        // budget would be the budget deciding to lose somebody's data.
        \App\Notifications\Morning\MorningConnectionInvalidNotification::class => EmailMessage::INITIATION_REACTIVE,
        \App\Notifications\Morning\MorningIssuanceFailingNotification::class => EmailMessage::INITIATION_REACTIVE,
        \App\Notifications\Morning\MorningPausedNotification::class => EmailMessage::INITIATION_REACTIVE,
        \App\Notifications\Morning\MorningUncertainIssuanceNotification::class => EmailMessage::INITIATION_REACTIVE,
        // The consequence of connecting or disconnecting an accounting account
        // moments earlier, sent to every admin so it cannot happen unseen.
        \App\Notifications\Morning\MorningAccountConnectedNotification::class => EmailMessage::INITIATION_REACTIVE,
        \App\Notifications\Morning\MorningAccountDisconnectedNotification::class => EmailMessage::INITIATION_REACTIVE,
        \App\Notifications\Payments\PaymentConnectionInvalidNotification::class => EmailMessage::INITIATION_REACTIVE,
        \App\Notifications\Payments\PaymentAttentionNotification::class => EmailMessage::INITIATION_REACTIVE,
        \App\Notifications\Integrations\SheetsDeliveryFailingNotification::class => EmailMessage::INITIATION_REACTIVE,
        \App\Notifications\Integrations\SheetsRowsUncertainNotification::class => EmailMessage::INITIATION_REACTIVE,
        \App\Notifications\CashCow\CashCowAutomationPausedNotification::class => EmailMessage::INITIATION_REACTIVE,
        \App\Notifications\CashCow\CashCowAccessLostNotification::class => EmailMessage::INITIATION_REACTIVE,
        \App\Notifications\CashCow\CashCowStoreConnectedNotification::class => EmailMessage::INITIATION_REACTIVE,
        \App\Notifications\CashCow\CashCowStoreDisconnectedNotification::class => EmailMessage::INITIATION_REACTIVE,

        // --- Operator mail: goes to us, not to a customer. ------------------
        \App\Mail\AbuseReportMail::class => EmailMessage::INITIATION_REQUESTED,
        \App\Mail\AdminAlertMail::class => EmailMessage::INITIATION_REQUESTED,
        \App\Mail\IntegrationRequestMail::class => EmailMessage::INITIATION_REQUESTED,
        \App\Mail\MorningSetupRequestMail::class => EmailMessage::INITIATION_REQUESTED,
        \App\Mail\MorningEmailOwnershipCodeMail::class => EmailMessage::INITIATION_REQUESTED,
        \App\Mail\SalesContactRequestMail::class => EmailMessage::INITIATION_REQUESTED,
        \App\Mail\DiscountRequestReceivedMail::class => EmailMessage::INITIATION_REQUESTED,
        \App\Mail\SalesDigestMail::class => EmailMessage::INITIATION_REQUESTED,
        \App\Mail\AbandonedCheckoutAlertMail::class => EmailMessage::INITIATION_REQUESTED,
        \App\Mail\SupportContactMail::class => EmailMessage::INITIATION_REQUESTED,
        \App\Mail\SubmissionFileIntegrityAlert::class => EmailMessage::INITIATION_REQUESTED,
        \App\Mail\Evidence\Admin\EvidenceAdminAlertMail::class => EmailMessage::INITIATION_REQUESTED,

        // --- Proactive, stated rather than inherited. -----------------------
        // These are the default already; naming them documents that the
        // classification was made rather than defaulted into.
        \App\Mail\ProGrantOfferEmail::class => EmailMessage::INITIATION_PROACTIVE,
        \App\Mail\ProGrantExpiringSoonEmail::class => EmailMessage::INITIATION_PROACTIVE,
        \App\Mail\ProGrantEndedEmail::class => EmailMessage::INITIATION_PROACTIVE,
        \App\Mail\PlanTrialMidpointEmail::class => EmailMessage::INITIATION_PROACTIVE,
        \App\Mail\PlanTrialLastDayEmail::class => EmailMessage::INITIATION_PROACTIVE,
        \App\Mail\Fireberry\FireberryTrialRecapMail::class => EmailMessage::INITIATION_PROACTIVE,
    ],

    /*
    |--------------------------------------------------------------------------
    | Reactive triggers
    |--------------------------------------------------------------------------
    |
    | Automation triggers whose mail the recipient earned rather than one we
    | chose to send. A welcome, "your form is live", "you got your first
    | response" — all answers to an action taken seconds earlier.
    |
    | Mail from these is neither held nor counted. Not counting it is the part
    | that matters: a person whose form is going well would otherwise spend
    | their whole budget on congratulations and fall silent afterwards, and the
    | shipped onboarding deliberately sends a welcome and a first-hour nudge
    | within the same morning.
    |
    | Anything not listed here is proactive, including an unrecognised trigger.
    |
    | Billing events are here for a harder reason than congratulation. A card
    | that failed is not a message we chose to send; it is the account telling
    | its owner that it is about to stop working. Governing it by a volume
    | budget means a customer whose payment fails twice in a day is told once,
    | and loses a subscription we had decided not to mention again — breaking
    | the product to spare the inbox, which is the one thing the ceiling must
    | never do.
    |
    */
    'reactive_triggers' => [
        'user.registered',
        'user.activated',
        'user.email_verified',
        'form.created',
        'form.published',
        'form.first_submission',
        'subscription.past_due',
        'subscription.payment_recovered',
        'subscription.started',
        'subscription.cancelled',
    ],

    /*
    |--------------------------------------------------------------------------
    | Contact priority
    |--------------------------------------------------------------------------
    |
    | Which proactive email wins when the ceiling only has room for one.
    |
    | Without this the slot goes to whichever journey was scheduled first,
    | which means a promotion enrolled last week can outrank — and then block
    | for a whole cooldown — the message telling somebody their payment failed.
    | A ceiling without a ranking makes the most important mail in the system
    | the easiest to crowd out, so the two belong together.
    |
    | The ranking is about what unblocks the recipient's current step, not
    | about what we would like them to read. Anything unlisted ranks last, for
    | the same reason an unrecognised trigger is treated as proactive above:
    | precedence is granted on purpose or not at all.
    |
    */
    'contact_priority' => [
        'triggers' => [
            // They cannot proceed until they act. Publishing is gated on a
            // verified address.
            //
            // `subscription.past_due` is not here, and its absence is the
            // point: billing events are reactive, and reactive mail never
            // competes for a slot because it never takes one. Ranking it top
            // would be the same claim made in a place that cannot enforce it,
            // and a reader arriving later would take the entry as proof the
            // dunning notice is governed — which is exactly the belief that
            // let it be silently suppressed in the first place.
            'blocker' => [
                'user.email_unverified',
            ],

            // The step they are actually stuck on.
            'stage' => [
                'user.no_form_created',
                'form.no_responses',
                'form.never_shared',
            ],

            'education' => [],

            'promotion' => [],
        ],

        /*
        | How long a losing journey keeps trying before it gives up.
        |
        | Deferral with no end is how a nudge about an unfinished draft arrives
        | three weeks after the person finished it. A run outranked every time
        | anybody looked, for this long, is a message that should not be sent
        | rather than one that should keep waiting.
        */
        'max_deferral_days' => (int) env('FORMY_EMAIL_CONTACT_MAX_DEFERRAL_DAYS', 7),
    ],

    /*
    |--------------------------------------------------------------------------
    | Contact policy enforcement
    |--------------------------------------------------------------------------
    |
    | The budget and the send window were each enforced in exactly one place:
    | the automation engine. Every direct `notify()` and `Mail::send()` in the
    | product went around both of them, which is how one account could receive
    | four emails in an hour while a ceiling of "one a day" was switched on and
    | working exactly as written.
    |
    | So there is now a second gate at the transport boundary, which nothing can
    | route around because it is the last thing to run before the message
    | leaves. It only ever cancels proactive mail; requested and reactive mail
    | passes untouched.
    |
    | `mode` ships as `log`. A gate that can cancel any email in the product is
    | not something to switch straight to enforcing on the strength of a test
    | suite — run it for a week, read what it says it would have stopped, and
    | promote it when the list is boring.
    |
    */
    'contact_policy' => [
        // 'log'     — record what would have been cancelled, send it anyway.
        // 'enforce' — actually cancel.
        // 'off'     — do not run the gate at all.
        'mode' => env('FORMY_EMAIL_CONTACT_POLICY_MODE', 'log'),
    ],

    /*
    |--------------------------------------------------------------------------
    | Template keys for mail this engine does not own
    |--------------------------------------------------------------------------
    |
    | Stable identifiers for the pre-existing Mailables and Notifications, so
    | the admin log can group and filter them alongside engine-sent mail. A
    | class with no entry gets a key derived from its short name, which is fine
    | for filtering but will drift if the class is ever renamed — hence the
    | explicit map for the ones that matter.
    |
    */
    'system_template_keys' => [
        \App\Notifications\VerifyEmail::class => 'system.verify-email',
        \App\Notifications\ResetPassword::class => 'system.reset-password',
        \App\Mail\EmailVerificationCodeMail::class => 'system.verification-code',
        \App\Mail\UserInvitationEmail::class => 'system.workspace-invitation',
        \App\Notifications\Forms\FormEmailNotification::class => 'system.form-submission',
        \App\Mail\Forms\SigningInvitationMail::class => 'system.signing-invitation',
        \App\Mail\Fireberry\FireberryConnectCodeMail::class => 'system.fireberry-connect-code',
        \App\Mail\Fireberry\FillLinkInvitationMail::class => 'system.fill-link-invitation',
        \App\Mail\Forms\SigningOutcomeMail::class => 'system.signing-outcome',
        \App\Mail\Forms\ResumeLinkMail::class => 'system.resume-link',
        \App\Mail\Forms\SignerIdentityCodeMail::class => 'system.signer-identity-code',
        \App\Mail\MorningEmailOwnershipCodeMail::class => 'system.morning-ownership-code',
        \App\Mail\BulkSend\BulkFillInvitationMail::class => 'system.bulk-fill-invitation',
        \App\Mail\Studio\StudioRunCompletedMail::class => 'system.studio-run-completed',
        \App\Mail\AnnualReport\AnnualReportInvitationMail::class => 'system.annual-report-invitation',
        \App\Mail\AnnualReport\AnnualReportSignedCopyMail::class => 'system.annual-report-signed-copy',
    ],

    /*
    |--------------------------------------------------------------------------
    | Headers
    |--------------------------------------------------------------------------
    |
    | `X-Formy-Message-Id` carries our ledger uuid out to the transport and back
    | on the provider's event, which is what lets a bounce three days later be
    | matched to the exact send that caused it.
    |
    */
    'headers' => [
        'message_id' => 'X-Formy-Message-Id',

        /*
        | How a Mailable declares what it actually is.
        |
        | The ledger normally infers the template and category from the Mailable
        | class, which works because one class means one kind of email. A
        | template-driven send breaks that assumption: every admin-authored
        | email shares a single Mailable, so the class says nothing. These
        | headers let the sender state it directly.
        |
        | Both are stripped before the message leaves, so they never reach a
        | recipient's inbox or a provider's logs.
        */
        'template_key' => 'X-Formy-Template-Key',
        'category' => 'X-Formy-Category',

        /*
        | How a sender declares that it already consulted the contact policy.
        |
        | Two headers, one purpose. `initiation` states which of the three kinds
        | of email this is, for senders whose class cannot say — the
        | template-driven Mailable, or a verification link versus the reminder
        | that chases it. `policy_check` is the receipt: the planner sets it
        | after asking the policy and being told yes.
        |
        | The receipt is what keeps the transport gate from second-guessing a
        | decision that was already made correctly. Without it the gate would
        | re-run the budget against a ledger that now contains the very message
        | being sent, and refuse it.
        |
        | Both are stripped before the message leaves.
        */
        'initiation' => 'X-Formy-Initiation',
        'policy_check' => 'X-Formy-Policy-Check',

        /*
        | Which journey produced this.
        |
        | Same mechanism, different question. It is what lets the automation
        | screen show a per-step funnel — "of the 200 who entered, 180 got step
        | 2, 40 opened it" — instead of only a total send count.
        */
        'automation_run' => 'X-Formy-Automation-Run',

        /*
        | Which broadcast produced this.
        |
        | The campaign equivalent of the header above. Stamped onto the
        | ledger's `source` morph, so a broadcast's open and click rates are a
        | query against the same table as everything else rather than a second
        | set of counters that can drift from it.
        */
        'broadcast' => 'X-Formy-Broadcast',

        /*
        | Which message this one repeats.
        |
        | An operator resend is a new message with its own delivery history, not
        | a revival of the row it came from. This header carries the original's
        | uuid so the two can be shown together — "sent 3 May, bounced; resent 4
        | May, delivered" — instead of appearing as two unrelated emails.
        */
        'resend_of' => 'X-Formy-Resend-Of',
    ],

    /*
    |--------------------------------------------------------------------------
    | Resending
    |--------------------------------------------------------------------------
    |
    | A cap, because "resend" is the one admin action whose cost lands on
    | somebody else's inbox. Three is enough for the real case — a bounce, a
    | fixed address, one more attempt — and low enough that a stuck operator
    | clicking repeatedly cannot turn a support ticket into a spam report.
    |
    | Counted against the first message in a chain, so resending a resend does
    | not reset it.
    */
    'resend' => [
        'max_per_message' => (int) env('FORMY_EMAIL_MAX_RESENDS', 3),
    ],

    /*
    |--------------------------------------------------------------------------
    | Allowed sender domains
    |--------------------------------------------------------------------------
    |
    | The domains Formy's own templates and broadcasts may send From. A From
    | on any other domain is refused when a template is saved and replaced by
    | the platform sender at send time. Empty means the domain of
    | mail.from.address. Comma-separated; exact domains, no wildcards.
    |
    */
    'allowed_sender_domains' => env('FORMY_EMAIL_ALLOWED_SENDER_DOMAINS', ''),

    /*
    |--------------------------------------------------------------------------
    | Sender identity and the advertising label
    |--------------------------------------------------------------------------
    |
    | Israeli law (תיקון 40 לחוק התקשורת) requires a commercial message —
    | דבר פרסומת — to identify the advertiser by name and address, to carry the
    | word "פרסומת" where the reader can see it, and to offer an opt-out in the
    | same channel. The opt-out was already here; this is the rest.
    |
    | The identity block is rendered in the footer of *every* email, not just
    | marketing: it costs nothing on a password reset and it is what most
    | anti-spam guidance (and CAN-SPAM, for any recipient abroad) asks for
    | anyway. Leave `address` empty and the block is omitted rather than
    | rendering an empty line — better a missing footer than a broken one.
    |
    | These are facts about the business, not preferences, so they come from
    | the environment rather than the admin console: an operator should not be
    | able to edit the company's legal address from a template screen.
    |
    */
    'sender_identity' => [
        /*
        | The registered business name. Falls back to the product name, which
        | is right for a sole trader and wrong for a company — set it.
        */
        'name' => env('FORMY_EMAIL_SENDER_NAME'),

        /*
        | A real postal address. The single most-cited missing element in
        | deliverability audits, and a legal requirement for advertising mail.
        */
        'address' => env('FORMY_EMAIL_SENDER_ADDRESS'),

        /*
        | How to reach a human. Shown alongside the address.
        */
        'contact' => env('FORMY_EMAIL_SENDER_CONTACT'),
    ],

    /*
    | The "פרסומת" label.
    |
    | Applied only to advertising mail in the sense the law means: the
    | `marketing` category (campaigns, newsletters, promos). Transactional,
    | lifecycle (account and onboarding) and operational mail are never
    | labelled — `EmailMessage::ADVERTISING_CATEGORIES` caps this list, so a
    | value such as `lifecycle` here is ignored, and a "פרסומת:" typed into a
    | non-advertising subject is removed at render.
    |
    | The label goes in the subject because that is where an Israeli reader
    | expects it and where it survives every client. Set `categories` to an
    | empty value to turn the whole thing off. An individual marketing
    | template may opt out with `advertising_label_enabled=false`; the default
    | is true.
    */
    'advertising_label' => [
        'text' => env('FORMY_EMAIL_ADVERTISING_LABEL', 'פרסומת'),

        'categories' => array_values(array_filter(array_map(
            'trim',
            explode(',', (string) env('FORMY_EMAIL_ADVERTISING_CATEGORIES', EmailMessage::CATEGORY_MARKETING)),
        ))),
    ],

    /*
    |--------------------------------------------------------------------------
    | Holdout
    |--------------------------------------------------------------------------
    |
    | Whether the optional onboarding journey actually causes activation, or
    | whether these people would have activated anyway. Attribution cannot
    | answer that — the people most likely to activate are also the people most
    | likely to read their mail — and opens answer it even less, because Apple
    | fetches remote images whether or not anybody looked.
    |
    | Withholding the optional mail from a randomly chosen slice of workspaces
    | is the one measurement that has no such confound. Randomised by workspace
    | rather than by user because teammates share forms, share the outcome, and
    | talk to each other.
    |
    | Off by default. A switch that silently stops onboarding mail for a share
    | of real signups should be thrown deliberately, by somebody who has decided
    | to run an experiment and knows when it ends.
    |
    | `fraction` is the share held out, and it is clamped to 0.5 in code: above
    | that it is not an experiment, it is a shutdown. Size it from real signup
    | volume and the baseline activation rate rather than picking a round
    | number — too small and the result will never reach significance, too large
    | and the cost is paid by customers for nothing.
    |
    | Changing `fraction` mid-flight does not move anybody: assignments are rows,
    | written once. Changing `experiment_key` starts a genuinely fresh draw.
    |
    */
    'holdout' => [
        'enabled' => (bool) env('FORMY_EMAIL_HOLDOUT_ENABLED', false),
        'experiment_key' => env('FORMY_EMAIL_HOLDOUT_KEY', 'onboarding-2026'),
        'fraction' => (float) env('FORMY_EMAIL_HOLDOUT_FRACTION', 0.1),

        /*
        | Release-blocking, not dashboard decoration. A journey that lifts
        | activation by two points while tripling the complaint rate has not
        | succeeded at anything, and the report exits non-zero so that a
        | pipeline notices rather than a person eventually.
        |
        | Complaint rate is held well under the 0.1% Google and Yahoo treat as
        | the line between a sender and a problem. Unsubscribes are allowed to
        | be higher because an unsubscribe is a working opt-out doing its job,
        | not a reputation event — but a programme people are fleeing is still
        | a programme to stop.
        */
        'guardrails' => [
            'complaint_rate' => (float) env('FORMY_EMAIL_HOLDOUT_MAX_COMPLAINT_RATE', 0.08),
            'unsubscribe_rate' => (float) env('FORMY_EMAIL_HOLDOUT_MAX_UNSUBSCRIBE_RATE', 0.5),
        ],
    ],
];
