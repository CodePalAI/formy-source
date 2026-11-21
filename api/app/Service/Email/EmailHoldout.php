<?php

namespace App\Service\Email;

use App\Models\Email\EmailHoldoutAssignment;
use App\Models\Email\EmailMessage;
use App\Models\User;
use Illuminate\Support\Facades\Log;

/**
 * The only honest answer to "is the onboarding journey working?".
 *
 * Attribution cannot answer it. `EmailConversionTracker` can say that 40% of
 * activated users had opened an email first, and that number is true and means
 * nothing: the people most likely to activate are also the people most likely
 * to read their mail. Opens are worse still — Apple's Mail Privacy Protection
 * fetches remote images whether or not anyone looked, so an open is evidence
 * that a proxy exists.
 *
 * A holdout is the one measurement that does not have this problem. Withhold
 * the optional mail from a randomly chosen slice, compare every assigned
 * account against every other, and the difference is caused by the mail because
 * nothing else differs.
 *
 * Three properties this class exists to guarantee:
 *
 * 1. **Essential mail is identical for both arms.** A holdout account still
 *    gets its verification link, its password reset, its failed-payment notice
 *    and the responses to its own forms. Withholding those would measure a
 *    broken product, and would be indefensible besides.
 * 2. **Assignment happens once, at enrolment, before any message.** Deciding
 *    later — or recomputing from a hash — lets the outcome influence the arm.
 * 3. **Off unless deliberately switched on.** A tool that silently stops
 *    onboarding mail for a slice of paying signups is not a default.
 */
class EmailHoldout
{
    /**
     * Anything above this is not an experiment, it is a shutdown with extra
     * steps. A holdout exists to measure a journey, which requires that most
     * people still receive it.
     */
    private const MAX_FRACTION = 0.5;

    /** Resolution of the bucketing. 1 unit = 0.01%. */
    private const BUCKETS = 10000;

    public function __construct(
        private readonly ContactPriority $priority,
    ) {
    }

    public function enabled(): bool
    {
        return (bool) config('email.holdout.enabled', false);
    }

    public function experimentKey(): string
    {
        $key = trim((string) config('email.holdout.experiment_key', ''));

        return $key !== '' ? $key : 'default';
    }

    /**
     * The share of workspaces withheld from, clamped to something defensible.
     */
    public function fraction(): float
    {
        $configured = (float) config('email.holdout.fraction', 0.0);

        return max(0.0, min(self::MAX_FRACTION, $configured));
    }

    /**
     * Should this person be denied this message for measurement?
     *
     * Returns false for every reason it can: the experiment being off, the
     * message being essential, the account having no workspace to randomise by.
     * Erring towards sending is the right error — a message sent to a holdout
     * account costs the experiment a little precision, while a withheld
     * verification link costs somebody their account.
     */
    public function withholds(User $user, ?string $triggerEvent): bool
    {
        if (! $this->enabled()) {
            return false;
        }

        // The line between "optional onboarding mail" and "essential service
        // mail" is the same line the contact ceiling already draws, and it is
        // drawn in one place on purpose. A second, parallel definition here
        // would drift, and the first thing a drifted definition does is
        // swallow a password reset.
        if ($this->priority->initiationFor($triggerEvent) !== EmailMessage::INITIATION_PROACTIVE) {
            return false;
        }

        return $this->assign($user)?->isHoldout() === true;
    }

    /**
     * This account's arm, assigning it if this is the first time we have asked.
     *
     * Null means the account cannot take part — no workspace to randomise by —
     * rather than "treatment". The difference matters at reporting time: an
     * account that was never assigned must not be counted in either arm, or
     * the comparison quietly stops being a comparison.
     */
    public function assign(User $user): ?EmailHoldoutAssignment
    {
        $workspaceId = $this->workspaceIdFor($user);

        if ($workspaceId === null) {
            return null;
        }

        $key = $this->experimentKey();

        try {
            // `createOrFirst` rather than a lookup and a create: two teammates
            // signing up in the same second must not be able to flip the coin
            // twice and land in different arms. The unique index decides.
            return EmailHoldoutAssignment::query()->createOrFirst(
                [
                    'workspace_id' => $workspaceId,
                    'experiment_key' => $key,
                ],
                [
                    'cohort' => $this->rollFor($workspaceId, $key),
                    'assigned_at' => now(),
                ],
            );
        } catch (\Throwable $e) {
            // A measurement apparatus must never be able to stop the thing it
            // measures. If the assignment cannot be written, the account is
            // simply not in the experiment and receives its mail as normal.
            Log::warning('Email holdout assignment failed', [
                'user_id' => $user->id,
                'workspace_id' => $workspaceId,
                'error' => $e->getMessage(),
            ]);

            return null;
        }
    }

    /**
     * The coin, made of the workspace id so the same workspace always lands the
     * same way for a given experiment.
     *
     * Determinism here is about replay, not about storage: a retried job must
     * not be able to produce a second, different answer in the window before
     * the row is committed. The stored row, not this function, is what keeps an
     * account in its arm when the fraction is later changed.
     */
    private function rollFor(int $workspaceId, string $experimentKey): string
    {
        $fraction = $this->fraction();

        if ($fraction <= 0.0) {
            return EmailHoldoutAssignment::COHORT_TREATMENT;
        }

        // Hashed with the experiment key, so a second experiment is a genuinely
        // fresh draw rather than the same workspaces held out twice — which
        // would turn an unlucky slice into a permanently under-served one.
        $digest = hash('sha256', $experimentKey.':'.$workspaceId);
        $bucket = hexdec(substr($digest, 0, 8)) % self::BUCKETS;

        return $bucket < ($fraction * self::BUCKETS)
            ? EmailHoldoutAssignment::COHORT_HOLDOUT
            : EmailHoldoutAssignment::COHORT_TREATMENT;
    }

    /**
     * The workspace the account is randomised by: its oldest, which is the one
     * created with it. Stable for the life of the account, and shared with the
     * teammates whose behaviour would otherwise contaminate both arms.
     */
    private function workspaceIdFor(User $user): ?int
    {
        $id = $user->workspaces()
            ->orderBy('workspaces.id')
            ->value('workspaces.id');

        return $id === null ? null : (int) $id;
    }
}
