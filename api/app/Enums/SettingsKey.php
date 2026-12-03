<?php

namespace App\Enums;

enum SettingsKey: string
{
    case INSTANCE_ID = 'instance_id';
    case INSTANCE_CREATED_AT = 'instance_created_at';

    /**
     * The deliverability breaker's pause record, or absent when sending is
     * flowing. Written by {@see \App\Service\Email\EmailDeliverabilityGuard}.
     */
    case EMAIL_DELIVERABILITY_PAUSE = 'email_deliverability_pause';

    case EMAIL_SYSTEM_ACTIVATION = 'email_system_activation';

    /**
     * Operator overrides for the recovery nudges — timings, ceilings, the
     * master switch. Defaults live in `config/email.php`; this is what wins
     * over them, so quieting the system never needs a deploy.
     */
    case EMAIL_RECOVERY_POLICY = 'email_recovery_policy';

    /**
     * The instant recovery started enrolling people.
     *
     * Written once, by the system, the first time recovery is switched on, and
     * kept out of {@see self::EMAIL_RECOVERY_POLICY} so that editing the policy
     * cannot accidentally erase the line that protects every pre-existing
     * account from being enrolled retroactively.
     */
    case EMAIL_RECOVERY_COHORT_START = 'email_recovery_cohort_start';

    /**
     * The WhatsApp welcome's operator settings: the off/live mode, delay,
     * caps, dedupe window, allowed countries and quiet hours. Defaults live in
     * {@see \App\Services\Messaging\Welcome\WelcomeSettings}.
     */
    case WHATSAPP_WELCOME = 'whatsapp_welcome';

    /**
     * Whether Document Studio's "describe in words" is offered: on or off,
     * absent meaning off. Switched by `studio:describe --on|--off`, so a
     * real-model check can open it without a deploy. Read by
     * {@see \App\Service\Studio\StudioTemplateDescriber}.
     */
    case STUDIO_DESCRIBE = 'studio_describe';

    /**
     * Document Studio's kill switch for hedging the chat's model calls:
     * `{off: true}` stops asking a slow call again, whatever the config
     * says; absent, the config decides. Switched by `studio:hedge --off|--on`,
     * without a deploy. Read by {@see \App\Service\Studio\StudioChat}.
     */
    case STUDIO_HEDGE = 'studio_hedge';

    /**
     * Whether Document Studio's plans ask the legal question («החלטה לפני
     * שמתחילים»: what to do where a renamed name stands in legal text):
     * `{on: true}` asks it, as before R4; absent or off, legal texts are
     * changed like any other. Switched by `studio:legal-question --on|--off`,
     * without a deploy. Read by {@see \App\Service\Studio\StudioLegalQuestion}.
     */
    case STUDIO_LEGAL_QUESTION = 'studio_legal_question';

    /**
     * Document Studio's power switch: `{mode, set_by_id, set_by_name, set_at,
     * note}`, absent meaning `fixed` (the counts the deploy set). Switched
     * from the admin panel (`/admin/studio-power`), without a deploy. Read by
     * {@see \App\Service\Studio\Power\StudioPowerSettings}.
     */
    case STUDIO_POWER = 'studio_power';

    /**
     * Whether Document Studio's chat asks an understanding the model never
     * answered once more, quietly, before its fallback: `{on: true}` asks
     * it; absent or off, a stall goes to its fallback as before. Read only
     * while `retry.on` of STUDIO_AI_CALLS is not set: `studio:stall-retry
     * --on|--off` now sets that. Read by
     * {@see \App\Service\Studio\StudioAiCalls::retryOn()}.
     */
    case STUDIO_STALL_RETRY = 'studio_stall_retry';

    /**
     * How Document Studio's chat asks the model, tuned without a deploy
     * (`studio:ai-calls`): `{values: {key: value}, by, at}`, each key one of
     * {@see \App\Service\Studio\StudioAiCalls::KEYS} - a leg's model and
     * processing tier, the hedge's times, the quiet once-more after a stall
     * (`retry.on`, which `studio:stall-retry` sets too) and an
     * understanding's bound. A key not set is the config, as before.
     */
    case STUDIO_AI_CALLS = 'studio_ai_calls';

    /**
     * Whether Document Studio looks up the Arabic of a change's Hebrew name
     * that nothing else gives one, in the library's own Arabic forms:
     * `{on: true}` looks it up; absent or off, such a name has no Arabic
     * row, as before. Switched by `studio:arabic-lookup --on|--off`, without
     * a deploy. Read by {@see \App\Service\Studio\StudioArabicLookup}.
     */
    case STUDIO_ARABIC_LOOKUP = 'studio_arabic_lookup';

    /**
     * Whether Document Studio answers «באיזה לוגו?» to a request to replace
     * the logo with the workspace's new logo: `{on: true}` tells call 1 that
     * code has the logo and asks it once more over such a question; absent or
     * off, the chat reads and asks as before. Switched by `studio:own-logo
     * --on|--off`, without a deploy. Read by
     * {@see \App\Service\Studio\StudioOwnLogo}.
     */
    case STUDIO_OWN_LOGO = 'studio_own_logo';

    /**
     * Whether a question's answer says what its request names that the
     * reading searches nothing of («לא נכלל בחיפוש: …»): `{on: true}` says
     * it; absent or off, answers are as before. Switched by
     * `studio:coverage-guard --on|--off`, without a deploy. Read by
     * {@see \App\Service\Studio\StudioCoverage}.
     */
    case STUDIO_COVERAGE_GUARD = 'studio_coverage_guard';

    /**
     * How Document Studio's chat vets the Arabic of a Hebrew name that the
     * workspace's profile does not give it - the model's, or one remembered -
     * before it is a change's Arabic row or remembered: `{mode, by, at}`, the
     * mode `off` (not at all, as before), `trace` (said in the turn's trace,
     * nothing refused) or `enforce` (refused); absent meaning `trace`.
     * Switched by `studio:vet-equivalents`, without a deploy. Read by
     * {@see \App\Service\Studio\StudioEquivalents::vetting()}.
     */
    case STUDIO_VET_EQUIVALENTS = 'studio_vet_equivalents';

    /**
     * Whether Document Studio reads "not" by the narrow patterns of 4(b)
     * (design v10): `{on: true}` reads them; absent or off, the chat reads
     * "not" exactly as before. Switched by `studio:negation-rules --on|--off`,
     * without a deploy. Read by {@see \App\Service\Studio\StudioNegationRules}.
     */
    case STUDIO_NEGATION_RULES = 'studio_negation_rules';

    /**
     * The runtime stop for Formy for Fireberry: `{paused: true, by, at, note}`
     * stops every Fireberry gate at once, exactly like
     * `FIREBERRY_INTEGRATION_ENABLED=false`, without a deploy. Switched by
     * `fireberry:pause --on|--off`. Read by {@see \App\Service\Fireberry\FireberryPause}.
     * Not an input of the native entitlement fingerprint.
     */
    case FIREBERRY_PAUSED = 'fireberry_paused';

    /**
     * The no-signup converter's pause record, or absent while it runs.
     * Written by {@see \App\Service\AI\Guest\GuestAiSwitch}.
     */
    case GUEST_AI_PAUSE = 'guest_ai_pause';

    /**
     * Whether an uncertain spam verdict ("needs review", not abuse) becomes an
     * `/admin/alerts` row and a "Review needed" email: `{enabled, set_by_id,
     * set_by_name, set_at}`, absent meaning off. Switched from `/admin/alerts`.
     * Abuse verdicts alert whatever it says. Read by
     * {@see \App\Service\Moderation\SpamReviewAlerts}.
     */
    case SPAM_REVIEW_ALERTS = 'spam_review_alerts';

    public function value(): string
    {
        return $this->value;
    }
}
