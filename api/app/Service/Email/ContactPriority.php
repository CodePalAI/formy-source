<?php

namespace App\Service\Email;

use App\Models\Email\EmailMessage;

/**
 * Which proactive email wins when only one may go out.
 *
 * {@see ContactPolicy} decides *how much* mail somebody may have. It does not
 * decide *which* mail, and on its own it hands the day's one slot to whichever
 * journey happened to be scheduled first. That is worse than it sounds: a
 * monthly promotion enrolled last week outranks, purely by arrival order, the
 * message telling somebody their account is blocked — and then blocks it for
 * the whole cooldown. Adding a ceiling without adding this would have made the
 * most important email in the system the easiest one to crowd out.
 *
 * So the ranking is not about how interesting a message is to us. It is about
 * what unblocks the recipient's current step:
 *
 *   1. An account blocker. They cannot proceed until they act.
 *   2. The stage they are actually stuck on.
 *   3. Education — useful, not urgent.
 *   4. Promotion — ours to want, not theirs to need.
 *
 * Only proactive mail is ranked. Requested and reactive mail never competes for
 * a slot because it never takes one.
 */
class ContactPriority
{
    public const BLOCKER = 1;

    public const STAGE = 2;

    public const EDUCATION = 3;

    public const PROMOTION = 4;

    /**
     * An unrecognised journey ranks last.
     *
     * The same reasoning as {@see EmailAutomationEngine::initiationFor()},
     * pointed the other way: there, an unknown trigger is treated as proactive
     * so a new journey cannot acquire a budget exemption by being unfamiliar.
     * Here, it ranks lowest so a new journey cannot acquire precedence over an
     * account blocker the same way. Precedence is granted on purpose or not at
     * all.
     */
    public const DEFAULT = self::PROMOTION;

    /**
     * Where a journey sits, by the event that starts it.
     *
     * The trigger is used rather than the template's category for the reason
     * the initiation axis exists: category describes what the message is for
     * consent purposes, and two messages in the same category can be an
     * account blocker and a newsletter. What a message unblocks is a property
     * of why it fired.
     */
    public function forTrigger(?string $triggerEvent): int
    {
        if ($triggerEvent === null || $triggerEvent === '') {
            return self::DEFAULT;
        }

        $tiers = (array) config('email.contact_priority.triggers', []);

        foreach ($tiers as $tier => $triggers) {
            if (in_array($triggerEvent, (array) $triggers, true)) {
                return $this->normalise($tier);
            }
        }

        return self::DEFAULT;
    }

    /**
     * How long a losing journey keeps trying before it gives up.
     *
     * Deferral without an end is how a nudge about a draft form arrives three
     * weeks after the person finished it. A run that has been outranked for
     * this long has been outranked by messages that mattered more, every time
     * anybody looked — which is the definition of a message that should not be
     * sent rather than one that should keep waiting.
     */
    public function maxDeferralDays(): int
    {
        $days = (int) config('email.contact_priority.max_deferral_days', 7);

        return max(1, $days);
    }

    /**
     * Whether this kind of mail competes for a slot at all.
     */
    public function competes(?string $initiation): bool
    {
        return $initiation === EmailMessage::INITIATION_PROACTIVE;
    }

    /**
     * Whether a trigger produces mail we chose to send or mail the recipient's
     * own action asked for.
     *
     * The distinction governs three separate things — the contact ceiling, the
     * arbitration queue and the measurement holdout — so it is defined once
     * here. A second copy of this rule elsewhere would drift, and the first
     * thing a drifted copy does is ration a password reset or withhold a
     * failed-payment notice.
     *
     * An unknown or absent trigger is proactive, deliberately. A new journey
     * should arrive inside the budget and be granted an exemption on purpose,
     * not acquire one by being unrecognised.
     */
    public function initiationFor(?string $triggerEvent): string
    {
        $reactive = (array) config('email.reactive_triggers', []);

        return in_array($triggerEvent, $reactive, true)
            ? EmailMessage::INITIATION_REACTIVE
            : EmailMessage::INITIATION_PROACTIVE;
    }

    private function normalise(int|string $tier): int
    {
        $known = [
            'blocker' => self::BLOCKER,
            'stage' => self::STAGE,
            'education' => self::EDUCATION,
            'promotion' => self::PROMOTION,
        ];

        if (is_string($tier)) {
            return $known[$tier] ?? self::DEFAULT;
        }

        return in_array($tier, $known, true) ? $tier : self::DEFAULT;
    }
}
