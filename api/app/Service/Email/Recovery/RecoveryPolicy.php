<?php

namespace App\Service\Email\Recovery;

use App\Enums\SettingsKey;
use App\Models\Setting;
use Illuminate\Support\Carbon;

/**
 * The knobs on the recovery nudges, and the rules for what a valid knob is.
 *
 * Two layers: {@see config('email.recovery')} is the floor an operator starts
 * from, and the `email_recovery_policy` setting is what they change at runtime.
 * The setting wins, which is the point — the whole system exists to email
 * people who did not ask for it, so making it quieter must never require a
 * deploy.
 *
 * Every override is clamped rather than trusted. A bad value here does not
 * cause an exception three layers down at send time; it causes the default to
 * be used, because a policy that fails closed is a policy that stops mailing
 * people, and that is the correct direction to fail in.
 */
class RecoveryPolicy
{
    /**
     * Bumped whenever the meaning of a decision changes.
     *
     * Recorded on every decision we write down, so a journey read six months
     * from now can say "this was skipped under the rules as they stood then"
     * rather than quietly reinterpreting old history under today's rules.
     */
    public const VERSION = 1;

    /**
     * Clamps. Outside these, an override is a typo rather than an intent.
     *
     * Note which floors are zero and which are one. `messages_per_purpose` may
     * be zero because switching off one kind of nudge while keeping the others
     * is a real thing to want, and it says so by name. The daily and weekly
     * ceilings may not, because a zero there stops every recovery email while
     * the feature still reports itself as enabled — an off switch disguised as
     * a volume knob. Turning the whole thing off is what `enabled` is for, and
     * having two ways to do it, one of them silent, is how a feature ends up
     * dark for a month before anyone notices.
     */
    private const LIMITS = [
        'verification_delay_minutes' => [1, 1440],
        'first_form_delay_minutes' => [1, 1440],
        'draft_form_delay_minutes' => [5, 20160],
        'no_responses_delay_minutes' => [5, 20160],
        'inactivity_grace_minutes' => [1, 240],
        'defer_minutes' => [1, 120],
        'messages_per_purpose' => [0, 3],
        'max_per_day' => [1, 5],
        'max_per_week' => [1, 20],
        'manual_hold_hours' => [0, 168],
        'verification_resend_grace_minutes' => [0, 720],
        'onboarding_window_days' => [1, 90],
    ];

    private ?array $resolved = null;

    public function enabled(): bool
    {
        return (bool) $this->value('enabled', false);
    }

    /**
     * How long after the stage began before its first message may go out.
     */
    public function initialDelayFor(RecoveryStage $stage): int
    {
        return match ($stage) {
            RecoveryStage::Unverified => $this->minutes('verification_delay_minutes'),
            RecoveryStage::NoForm => $this->minutes('first_form_delay_minutes'),
            RecoveryStage::DraftForm => $this->minutes('draft_form_delay_minutes'),
            RecoveryStage::PublishedNoResponses => $this->minutes('no_responses_delay_minutes'),
            RecoveryStage::Activated => 0,
        };
    }

    public function inactivityGraceMinutes(): int
    {
        return $this->minutes('inactivity_grace_minutes');
    }

    /**
     * How long to stay quiet after somebody asked for a fresh verification link.
     *
     * Only counts links they asked for. The one sent automatically at signup is
     * what the verification delay is measured from, so counting it here would
     * silently postpone every first reminder by this amount.
     */
    public function verificationResendGraceMinutes(): int
    {
        return $this->minutes('verification_resend_grace_minutes');
    }

    public function deferMinutes(): int
    {
        return $this->minutes('defer_minutes');
    }

    /**
     * How many automatic messages a purpose is allowed, ever.
     *
     * The purpose's own ceiling caps this: a journey author can choose to send
     * fewer than the policy allows, but not more.
     */
    public function allowanceFor(RecoveryPurpose $purpose): int
    {
        return min(
            (int) $this->value('messages_per_purpose', $purpose->defaultMessageAllowance()),
            $purpose->defaultMessageAllowance(),
        );
    }

    public function maxPerDay(): int
    {
        return (int) $this->value('max_per_day', 1);
    }

    public function maxPerWeek(): int
    {
        return (int) $this->value('max_per_week', 3);
    }

    public function manualHoldHours(): int
    {
        return (int) $this->value('manual_hold_hours', 24);
    }

    public function onboardingWindowDays(): int
    {
        return (int) $this->value('onboarding_window_days', 14);
    }

    /**
     * The template a given stage should hear at a given point in the sequence.
     *
     * Ordinals are 1-based and count successful contacts, not attempts. Returns
     * null when the sequence has nothing more to say to this stage, which is a
     * legitimate answer and not an error: shortening a purpose is done by
     * removing entries from the map.
     *
     * Read straight from config rather than a Setting, because changing which
     * email a stage receives is an editorial decision that belongs in a
     * reviewed deploy alongside the template itself.
     */
    public function templateFor(RecoveryPurpose $purpose, RecoveryStage $stage, int $ordinal): ?string
    {
        $sequence = config('email.recovery.templates.'.$purpose->value.'.'.$stage->value);

        if (! is_array($sequence) || $ordinal < 1) {
            return null;
        }

        return $sequence[$ordinal - 1] ?? null;
    }

    /**
     * Every template this purpose can send, in stage order.
     *
     * The admin's send dialog offers these; the stage the user is in picks the
     * default. Flattened rather than grouped because the caller wants a list of
     * offerable messages, and a nudge is worth offering by hand even when the
     * automatic sequence would not currently choose it.
     *
     * @return array<int, string>
     */
    public function templatesFor(RecoveryPurpose $purpose): array
    {
        $stages = config('email.recovery.templates.'.$purpose->value);

        if (! is_array($stages)) {
            return [];
        }

        return array_values(array_unique(array_filter(
            array_merge(...array_map(
                fn ($sequence) => is_array($sequence) ? array_values($sequence) : [],
                array_values($stages),
            )),
            static fn ($key) => is_string($key) && $key !== '',
        )));
    }

    /**
     * When to look again after a defer.
     */
    public function nextAttemptAt(?Carbon $from = null): Carbon
    {
        return ($from?->copy() ?? now())->addMinutes($this->deferMinutes());
    }

    /**
     * Is this account inside the window recovery is allowed to work in?
     */
    public function withinOnboardingWindow(?Carbon $registeredAt): bool
    {
        if ($registeredAt === null) {
            return false;
        }

        return $registeredAt->copy()->addDays($this->onboardingWindowDays())->isFuture();
    }

    /**
     * Nobody who registered before this instant is enrolled.
     *
     * Read from config when pinned there, otherwise from the marker written the
     * first time recovery was switched on. Null means recovery has never been
     * enabled, in which case nobody is in the cohort at all.
     */
    public function cohortStart(): ?Carbon
    {
        $configured = config('email.recovery.cohort_start');

        if (is_string($configured) && trim($configured) !== '') {
            try {
                return Carbon::parse($configured);
            } catch (\Throwable) {
                // Fall through to the recorded marker. A malformed pin should
                // narrow the cohort, never widen it to everybody.
            }
        }

        $recorded = Setting::get(SettingsKey::EMAIL_RECOVERY_COHORT_START);

        if (! is_string($recorded) || trim($recorded) === '') {
            return null;
        }

        try {
            return Carbon::parse($recorded);
        } catch (\Throwable) {
            return null;
        }
    }

    public function withinCohort(?Carbon $registeredAt): bool
    {
        $start = $this->cohortStart();

        if ($start === null || $registeredAt === null) {
            return false;
        }

        return $registeredAt->greaterThanOrEqualTo($start);
    }

    /**
     * Is this account recovery's responsibility rather than the old sweeps'?
     *
     * The single question the legacy producers ask before standing down. Both
     * sides must agree on it exactly, or a user in the handover gets two
     * different systems' opinions on the same problem in the same hour —
     * or, worse, neither.
     *
     * Deliberately does not consider whether the recovery journeys are active.
     * A cohort member whose journeys are paused is still recovery's to serve
     * or to skip; letting the legacy sweep step back in would make the two
     * systems' coverage depend on a status field nobody edits together.
     */
    public function owns(?Carbon $registeredAt): bool
    {
        return $this->enabled()
            && $this->withinCohort($registeredAt)
            && $this->withinOnboardingWindow($registeredAt);
    }

    /**
     * Record the cohort line, once.
     *
     * Called when recovery is enabled. Deliberately never overwrites: moving
     * the line backwards would enrol accounts that were excluded on purpose,
     * and there is no operation in this system that should be able to do that
     * as a side effect.
     */
    public function ensureCohortStart(?Carbon $at = null): Carbon
    {
        $existing = $this->cohortStart();

        if ($existing !== null) {
            return $existing;
        }

        $start = $at?->copy() ?? now();

        Setting::set(SettingsKey::EMAIL_RECOVERY_COHORT_START, $start->toIso8601String());

        return $start;
    }

    /**
     * Apply operator overrides.
     *
     * Returns the values that were actually stored, which is not necessarily
     * what was passed: unknown keys are dropped and out-of-range numbers are
     * clamped, so the caller can show the operator what the system heard.
     *
     * @param  array<string, mixed>  $input
     * @return array<string, mixed>
     */
    public function update(array $input): array
    {
        $current = is_array(Setting::get(SettingsKey::EMAIL_RECOVERY_POLICY))
            ? Setting::get(SettingsKey::EMAIL_RECOVERY_POLICY)
            : [];

        $next = $current;

        if (array_key_exists('enabled', $input)) {
            $next['enabled'] = (bool) $input['enabled'];

            if ($next['enabled']) {
                $this->ensureCohortStart();
            }
        }

        foreach (self::LIMITS as $key => [$min, $max]) {
            if (! array_key_exists($key, $input)) {
                continue;
            }

            if (! is_numeric($input[$key])) {
                continue;
            }

            $next[$key] = max($min, min($max, (int) $input[$key]));
        }

        Setting::set(SettingsKey::EMAIL_RECOVERY_POLICY, $next);

        $this->resolved = null;

        return $next;
    }

    /**
     * The whole effective policy, for the admin console and for tests.
     *
     * @return array<string, mixed>
     */
    public function toArray(): array
    {
        $out = ['enabled' => $this->enabled()];

        foreach (array_keys(self::LIMITS) as $key) {
            $out[$key] = (int) $this->value($key, 0);
        }

        $out['cohort_start'] = $this->cohortStart()?->toIso8601String();
        $out['version'] = self::VERSION;

        return $out;
    }

    /**
     * Forget the memoised policy. For tests and for long-lived workers that
     * changed it mid-process.
     */
    public function flush(): void
    {
        $this->resolved = null;
    }

    private function minutes(string $key): int
    {
        [$min, $max] = self::LIMITS[$key];

        return max($min, min($max, (int) $this->value($key, $min)));
    }

    private function value(string $key, mixed $default): mixed
    {
        if ($this->resolved === null) {
            $stored = Setting::get(SettingsKey::EMAIL_RECOVERY_POLICY);

            $this->resolved = array_merge(
                is_array(config('email.recovery')) ? config('email.recovery') : [],
                is_array($stored) ? $stored : [],
            );
        }

        $value = $this->resolved[$key] ?? $default;

        // Clamped on the way out, not only on the way in. Writes through
        // update() are already bounded, but a value edited straight into the
        // config file or a settings row seeded by hand is not, and those are
        // exactly the paths nobody reviews.
        if (isset(self::LIMITS[$key]) && is_numeric($value)) {
            [$min, $max] = self::LIMITS[$key];

            return max($min, min($max, (int) $value));
        }

        return $value;
    }
}
